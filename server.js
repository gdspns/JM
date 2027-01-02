#!/usr/bin/env node
'use strict';

/**
 * JM 网站后端（零第三方依赖，Node.js 18+）
 *
 * 能力：
 *  1. 静态托管 index.html / helper.js / assets/* / 协议页
 *  2. 用户注册、登录、退出、会话查询、邮箱验证、找回密码、审计日志
 *  3. 计费体系：余额、订单、扣费流水、额度、欠费停用、对账
 *  4. 支付宝官方网关：RSA2 签名、电脑/手机网站支付、扫码、异步通知验签、主动查单
 *  5. PingMe 验证码小助手 API 代理（x-app-key / userId 只从环境变量读取，绝不下发到浏览器）
 *  6. 短信回调接收与验证码记录存储（含内容合规过滤）
 *  7. 管理端接口（管理员会话 / ADMIN_TOKEN）：用户/订单/流水/对账/配置/邮件/支付
 *
 * 存储：node:sqlite（Node 22.5+）优先，旧版 Node 回退到原子写入的 JSON 文件。
 * 启动：node server.js
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;

/* ------------------------------------------------------------------ *
 * 配置：优先读取进程环境变量，其次读取项目根目录的 .env 文件。
 * 必须在 require 各 lib 与计算 DATA_DIR 之前加载：
 * lib/mailer.js、lib/alipay.js 在模块顶层就会快照 process.env。
 * ------------------------------------------------------------------ */
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadEnvFile(path.join(ROOT, '.env'));

const DATA_DIR = process.env.JM_DATA_DIR ? path.resolve(process.env.JM_DATA_DIR) : path.join(ROOT, 'data');
const Store = require('./lib/store').Store;
const sha = require('./lib/store').sha;
const rand = require('./lib/store').token;
const captcha = require('./lib/captcha');
const mailer = require('./lib/mailer');
const alipay = require('./lib/alipay');
const cryptoPay = require('./lib/crypto');

/* ------------------------------------------------------------------ *
 * 运行时配置（.env 已在上方加载完毕）
 * ------------------------------------------------------------------ */

const CONFIG = {
  port: parseInt(process.env.PORT || '3000', 10) || 3000,
  host: process.env.HOST || '127.0.0.1',
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, ''),
  adminToken: (process.env.ADMIN_TOKEN || '').trim(),
  adminLogin: {
    email: String(process.env.ADMIN_LOGIN_EMAIL || '').trim().toLowerCase(),
    salt: String(process.env.ADMIN_LOGIN_SALT || '').trim(),
    hash: String(process.env.ADMIN_LOGIN_HASH || '').trim()
  },
  trustProxy: /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || ''),
  pingme: {
    base: (process.env.PINGME_API_BASE || 'https://api.pingmeapp.net').trim().replace(/\/+$/, ''),
    appKey: (process.env.PINGME_APP_KEY || '').trim(),
    userId: (process.env.PINGME_USER_ID || '').trim(),
    callbackToken: (process.env.PINGME_CALLBACK_TOKEN || '').trim(),
    timeoutMs: parseInt(process.env.PINGME_TIMEOUT_MS || '15000', 10) || 15000
  },
  compliance: {
    // 登录后的二次邮箱验证已取消：注册时已校验邮箱验证码，注册成功即视为已验证
    requireEmailVerify: false,
    captchaRequired: /^(1|true|yes)$/i.test(process.env.CAPTCHA_REQUIRED || '1'),
    bannedApps: String(process.env.BANNED_APPS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    bannedWords: String(process.env.COMPLIANCE_KEYWORDS || '博彩,赌博,色情,诈骗,洗钱,贷款,刷单').split(',').map((s) => s.trim()).filter(Boolean),
    agreementVersion: (process.env.AGREEMENT_VERSION || '2026-12-20').trim()
  }
};

const SESSION_COOKIE = 'jm_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/* 用户在线状态：内存记录最近活跃（心跳每 30 秒一次，90 秒内有活动视为在线）；最后活跃时间另存用户记录 lastSeenAt，离线/退出/重启后仍可显示 */
const PRESENCE_ONLINE_MS = 90 * 1000;
const PRESENCE_PERSIST_MS = 2 * 60 * 1000; // 最后活跃时间写库节流：同一用户最多每 2 分钟写一次
const presenceLastSeen = new Map(); // userId -> 最近活跃毫秒（内存，判断在线）
const presencePersistAt = new Map(); // userId -> 最近写库毫秒（节流用）
function persistUserLastSeen(userId, at) {
  const id = String(userId || '');
  const t = Number(at) || 0;
  if (!id || !t) return;
  const u = (db.users || []).find((x) => x && x.id === id);
  if (!u || Number(u.lastSeenAt || 0) >= t) return;
  try {
    mutate((s) => {
      const hit = (s.users || []).find((x) => x && x.id === id);
      if (hit && Number(hit.lastSeenAt || 0) < t) hit.lastSeenAt = t;
    });
    presencePersistAt.set(id, Date.now());
  } catch (err) {
    console.warn('[presence] 保存最后在线时间失败：', err && err.message ? err.message : err);
  }
}
function markUserPresence(userId) {
  if (!userId) return;
  const id = String(userId);
  const now = Date.now();
  presenceLastSeen.set(id, now);
  const u = (db.users || []).find((x) => x && x.id === id);
  const persisted = Number((u && u.lastSeenAt) || 0);
  if (now - persisted >= PRESENCE_PERSIST_MS) persistUserLastSeen(id, now);
  if (presenceLastSeen.size > 20000) {
    for (const [k, v] of presenceLastSeen) if (now - Number(v || 0) > PRESENCE_ONLINE_MS * 10) presenceLastSeen.delete(k);
  }
}
function userPresence(userId) {
  const id = String(userId || '');
  const mem = Number(presenceLastSeen.get(id) || 0);
  const u = (db.users || []).find((x) => x && x.id === id);
  const persisted = Number((u && u.lastSeenAt) || 0);
  const last = Math.max(mem, persisted);
  const online = mem > 0 && Date.now() - mem <= PRESENCE_ONLINE_MS;
  return { online, lastSeenAt: last, lastSeenText: last ? formatDateTimeCN(last) : '' };
}
/** 结束在线状态（登出/停用/重置密码）：先把最后活跃时间落库，再清内存在线标记 */
function clearUserPresence(userId) {
  const id = String(userId || '');
  if (!id) return;
  const t = Number(presenceLastSeen.get(id) || 0);
  if (t > 0) persistUserLastSeen(id, t);
  presenceLastSeen.delete(id);
}
function clearPresenceIfNoSessions(userId) {
  if (!userId) return;
  const still = Object.values(db.sessions || {}).some((sess) => sess && sess.userId === userId);
  if (!still) clearUserPresence(userId);
}
const ADMIN_SESSION_COOKIE = 'jm_admin_session';
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const adminLoginFailures = new Map();
const MAX_BODY = 64 * 1024;
const MAX_RESTORE_BODY = 64 * 1024 * 1024;
const MAX_CALLBACK_BODY = 256 * 1024;
const MAX_MESSAGES_PER_OWNER = 200;
const MAX_MESSAGES_TOTAL = 20000;
const CODE_TTL_MS = 5 * 60 * 1000;
// 站内售价 = PingMe 原价（美元 × 汇率）+ 后台加价；上游未返回某号码原价时的兜底估算
const DEFAULT_USD_RATE = 7.2;
const DEFAULT_FIRST_SMS_USD = 0.5; // lockNumber 返回的首条短信价（未记录过时参考 PingMe 文档示例 0.5）
const DEFAULT_CODE_RATE_USD = 0.1; // getNumberList.codeRate：后续每条短信价
const DEFAULT_SUB_RENT_USD = 0.5;  // getNumberList.subRent：续订月费
// PingMe 官网（messages.pingmeapp.net）选项目后展示的实时资费接口，用于锁号前报价
const OFFICIAL_FEE_WEB_VERSION = (process.env.PINGME_WEB_VERSION || '202612211000').trim();
const OFFICIAL_QUOTE_TTL_MS = 10 * 60 * 1000;
const OFFICIAL_QUOTE_FAIL_TTL_MS = 60 * 1000;
const officialQuoteCache = new Map();
const officialQuoteInflight = new Map();
// 地区通道：US/GB 走 PingMe 官方第三方 API（支持回调+取号+取消）；其他国家走 PingMe 网页端接口（后台已登录网页端）
const API_COUNTRIES = ['US', 'GB'];
const DEFAULT_OPEN_WEB_COUNTRIES = ['AU', 'CA', 'HK', 'JP']; // 网页端默认开放的国家（美国/英国始终开放）
const DEFAULT_COUNTRY_META = {
  US: { name: '美国', telCode: '1' }, GB: { name: '英国', telCode: '44' },
  AU: { name: '澳大利亚', telCode: '61' }, CA: { name: '加拿大', telCode: '1' },
  HK: { name: '中国香港', telCode: '852' }, JP: { name: '日本', telCode: '81' }
};
const COUNTRY_LIST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const WEB_COUNTRY_ORDER = ['AU', 'CA', 'HK', 'JP'];
// 平台原价库：每天 04:00（北京时间）检查，按国家轮换同步（每个国家约 7 天更新一次）
const PRICE_SYNC_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const PRICE_SYNC_CONCURRENCY = Math.max(1, Math.min(4, Number(process.env.PRICE_SYNC_CONCURRENCY) || 2));
const PRICE_SYNC_DELAY_MS = Math.max(0, Number(process.env.PRICE_SYNC_DELAY_MS) || 250);
const PRICE_SYNC_LIMIT = Math.max(0, Number(process.env.PRICE_SYNC_LIMIT) || 0); // 仅调试用：限制同步平台数量
const PRICE_SYNC_MAX_COUNTRIES_PER_RUN = Math.max(1, Math.min(20, Number(process.env.PRICE_SYNC_MAX_COUNTRIES_PER_RUN) || 4)); // 定时/轮换每次最多同步几个国家
const PRICE_SYNC_MANUAL_MAX_COUNTRIES = Math.max(PRICE_SYNC_MAX_COUNTRIES_PER_RUN, Math.min(20, Number(process.env.PRICE_SYNC_MANUAL_MAX_COUNTRIES) || 8));
const PRICE_CHANGES_MAX = 600;
const PRICE_SYNC_STALE_MS = 60 * 60 * 1000; // 数据库里的「同步中」标记超过 1 小时视为上次异常中断
const PRICE_SYNC_DISABLED = /^(1|true|yes)$/i.test(process.env.JM_PRICE_SYNC_DISABLED || '');
let priceSyncRunning = false;
let priceSyncTimer = null;
let priceSyncProgress = { running: false, stage: 'idle', trigger: '', startedAt: 0, total: 0, done: 0, saved: 0, changed: 0, failed: 0, empty: 0, merged: 0, percent: 0, currentApp: '', lastError: '', countries: [] };

/* ------------------------------------------------------------------ *
 * 工具
 * ------------------------------------------------------------------ */
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, payload, extraHeaders) {
  if (res.writableEnded) return;
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'SAMEORIGIN'
  }, extraHeaders || {});
  if (isHttps(res._jmRequest)) headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  res.writeHead(status, headers);
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text, contentType) {
  if (res.writableEnded) return;
  res.writeHead(status, { 'Content-Type': contentType || 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
  res.end(text);
}

function isHttps(req) {
  if (!req) return false;
  if (CONFIG.trustProxy) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    if (proto === 'https') return true;
  }
  return false;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let finished = false;
    req.on('data', (chunk) => {
      if (finished) return;
      total += chunk.length;
      if (total > limit) {
        finished = true;
        reject(new ApiError(413, 'payload_too_large', '请求内容过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!finished) resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', (err) => { if (!finished) { finished = true; reject(err); } });
  });
}

async function readJsonBody(req, limit) {
  const raw = await readBody(req, limit || MAX_BODY);
  if (!raw) return {};
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new ApiError(400, 'invalid_json', '请求格式错误'); }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

function sessionCookie(token, req, maxAgeSec) {
  const parts = [
    `${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`
  ];
  if (isHttps(req) || CONFIG.publicBaseUrl.startsWith('https://')) parts.push('Secure');
  return parts.join('; ');
}

/* ------------------------------------------------------------------ *
 * 存储层
 * ------------------------------------------------------------------ */
const store = new Store(DATA_DIR).init();
let db = store.load();

function mutate(fn) {
  const out = store.mutate(fn);
  db = out.state;
  syncAlipayFromDb();
  syncMailFromDb();
  return out.result;
}
function saveDb() { store.save(db); }
function reloadDb() { db = store.load(); syncAlipayFromDb(); syncMailFromDb(); }

/**
 * 把数据库里保存的支付宝商户配置注入网关模块。
 * 数据库优先，未填写的字段自动回退到 .env 环境变量。
 * 回调地址未显式填写时，用 PUBLIC_BASE_URL 自动拼出。
 */
function syncAlipayFromDb() {
  const a = (db.settings && db.settings.alipay && typeof db.settings.alipay === 'object') ? db.settings.alipay : {};
  const patch = {};
  if (a.appId) patch.appId = String(a.appId).trim();
  if (a.privateKey) patch.privateKey = String(a.privateKey).trim();
  if (a.publicKey) patch.publicKey = String(a.publicKey).trim();
  if (a.gateway) patch.gateway = String(a.gateway).trim();
  if (typeof a.sandbox === 'boolean') patch.sandbox = a.sandbox;
  if (a.sellerId) patch.sellerId = String(a.sellerId).trim();
  if (a.notifyUrl) patch.notifyUrl = String(a.notifyUrl).trim();
  else if (CONFIG.publicBaseUrl && a.appId) patch.notifyUrl = CONFIG.publicBaseUrl + '/api/alipay/notify';
  if (a.returnUrl) patch.returnUrl = String(a.returnUrl).trim();
  else if (CONFIG.publicBaseUrl && a.appId) patch.returnUrl = CONFIG.publicBaseUrl + '/api/alipay/return';
  alipay.configure(patch);
}

/** 把数据库里保存的邮件通道配置注入邮件模块；未填写的字段回退到 .env。 */
function syncMailFromDb() {
  const m = (db.settings && db.settings.mail && typeof db.settings.mail === 'object') ? db.settings.mail : {};
  const patch = {};
  if (m.driver) patch.driver = m.driver;
  if (m.from) patch.from = m.from;
  if (m.webhookUrl) patch.webhookUrl = m.webhookUrl;
  if (m.webhookToken) patch.webhookToken = m.webhookToken;
  if (m.resendApiKey) patch.resendApiKey = m.resendApiKey;
  if (m.smtpHost) patch.smtpHost = m.smtpHost;
  if (m.smtpPort) patch.smtpPort = m.smtpPort;
  if (typeof m.smtpSecure === 'boolean') patch.smtpSecure = m.smtpSecure;
  if (m.smtpUser) patch.smtpUser = m.smtpUser;
  if (m.smtpPass) patch.smtpPass = m.smtpPass;
  mailer.configure(patch);
}
syncAlipayFromDb();
syncMailFromDb();

/**
 * 计费模型升级（v2）：获取号码固定免费（代码不再收取 priceLock），按短信扣费。
 * 旧库里的每日 5 次 / 持有 3 个号码会让「号码不好用重新获取」变得不现实，
 * 这里只迁移一次（pricingVersion 标记），之后管理后台仍可调整额度与短信价。
 * 注意：不改写旧的 priceLock 字段，避免滚动发布时旧版本线上服务因 priceLock<=0 暂无法获取号码。
 */
function migratePricingV2() {
  const cur = db.settings || {};
  if (Number(cur.pricingVersion) >= 2) return;
  mutate((s) => {
    const set = s.settings;
    if (Number(set.pricingVersion) >= 2) return;
    if (!(Number(set.priceSms) > 0)) set.priceSms = 80;
    set.quotaDailyLock = Math.max(Number(set.quotaDailyLock) || 0, 20);
    set.quotaMaxNumbers = Math.max(Number(set.quotaMaxNumbers) || 0, 10);
    set.pricingVersion = 2;
  });
}
migratePricingV2();

/**
 * 计费模型升级（v3）：priceSub / priceSms 改为「在 PingMe 原价基础上的加价（分）」，
 * 新增 usdRate（1 美元兑人民币，默认 7.20）。PingMe 原价按号码从 getNumberList 的
 * codeRate / subRent 读取；最终售价 = 原价(USD) × usdRate + 加价。
 */
function migratePricingV3() {
  const cur = db.settings || {};
  if (Number(cur.pricingVersion) >= 3 && Number(cur.usdRate) > 0) return;
  mutate((s) => {
    const set = s.settings;
    if (!(Number(set.usdRate) > 0)) set.usdRate = DEFAULT_USD_RATE;
    set.pricingVersion = Math.max(3, Number(set.pricingVersion) || 0);
  });
}
migratePricingV3();

function emptyDb() { return store.load(); }

/* ------------------------------------------------------------------ *
 * 审计
 * ------------------------------------------------------------------ */
function audit(userId, action, detail, req) {
  mutate((s) => {
    s.audit.push({
      id: 'a_' + rand(6), userId: userId || '', action,
      detail: String(detail || '').slice(0, 300),
      ip: req ? clientIp(req) : '', createdAt: Date.now()
    });
    if (s.audit.length > 5000) {
      s.audit.sort((a, b) => adminSortTimeMs(a.createdAt) - adminSortTimeMs(b.createdAt));
      s.audit = s.audit.slice(-5000);
    }
  });
}

/* ------------------------------------------------------------------ *
 * 访客记录：埋点采集、UA/地区解析、停留时间统计
 * ------------------------------------------------------------------ */
const VISITOR_SESSION_MS = 30 * 60 * 1000;
const VISITOR_ONLINE_MS = 60 * 1000;
const MAX_VISITORS = 3000;
const GEO_CACHE = new Map();
const COUNTRY_CN = {
  CN: '中国', HK: '中国香港', MO: '中国澳门', TW: '中国台湾',
  US: '美国', JP: '日本', KR: '韩国', SG: '新加坡', GB: '英国',
  CA: '加拿大', AU: '澳大利亚', DE: '德国', FR: '法国', RU: '俄罗斯',
  IN: '印度', ID: '印度尼西亚', TH: '泰国', VN: '越南', MY: '马来西亚',
  PH: '菲律宾', BR: '巴西', NL: '荷兰', IT: '意大利', ES: '西班牙'
};
const UA_APPS = [
  [/MicroMessenger\//i, '微信'],
  [/AlipayClient\//i, '支付宝'],
  [/Baiduspider/i, '百度蜘蛛'],
  [/Googlebot/i, 'Google 蜘蛛'],
  [/bingbot/i, 'Bing 蜘蛛'],
  [/Sogou/i, '搜狗蜘蛛'],
  [/YisouSpider/i, '神马蜘蛛'],
  [/Bytespider/i, '字节蜘蛛'],
  [/Google-InspectionTool/i, 'Google 检查工具'],
  [/curl\//i, 'curl'],
  [/PostmanRuntime/i, 'Postman'],
  [/Edg\//i, 'Edge'],
  [/OPR\//i, 'Opera'],
  [/Firefox\//i, 'Firefox'],
  [/Chrome\//i, 'Chrome'],
  [/Safari\//i, 'Safari']
];
const BOT_RULES = [
  [/facebookexternalhit|meta-webindexer|Meta-ExternalAgent|Meta-ExternalFetcher|FacebookBot|Instagram\s/i, 'Meta / Facebook 爬虫'],
  [/Google-InspectionTool/i, 'Google 检查工具'],
  [/Baiduspider|baidu\.com\/spider/i, '百度蜘蛛'],
  [/Googlebot|AdsBot-Google|GoogleOther|Mediapartners-Google|Google-HTTP-HTML-Crawler/i, 'Google 蜘蛛'],
  [/bingbot|BingPreview/i, 'Bing 蜘蛛'],
  [/Sogou/i, '搜狗蜘蛛'],
  [/YisouSpider/i, '神马蜘蛛'],
  [/Bytespider/i, '字节蜘蛛'],
  [/360Spider|Haosouspider/i, '360 蜘蛛'],
  [/YandexBot/i, 'Yandex 蜘蛛'],
  [/DuckDuckBot/i, 'DuckDuckGo 蜘蛛'],
  [/Applebot/i, 'Apple 蜘蛛'],
  [/AhrefsBot/i, 'Ahrefs 蜘蛛'],
  [/SemrushBot/i, 'Semrush 蜘蛛'],
  [/MJ12bot/i, 'MJ12bot'],
  [/DotBot/i, 'DotBot'],
  [/PetalBot/i, 'PetalBot'],
  [/GPTBot|ChatGPT-User|OAI-SearchBot/i, 'OpenAI 爬虫'],
  [/ClaudeBot|Claude-User|anthropic-ai/i, 'Anthropic 爬虫'],
  [/PerplexityBot/i, 'Perplexity 爬虫'],
  [/CCBot/i, 'Common Crawl'],
  [/Twitterbot|Xbot/i, 'X / Twitter 爬虫'],
  [/LinkedInBot/i, 'LinkedIn 爬虫'],
  [/Slackbot/i, 'Slack 爬虫'],
  [/Discordbot/i, 'Discord 爬虫'],
  [/TelegramBot/i, 'Telegram 爬虫'],
  [/WhatsApp/i, 'WhatsApp 爬虫'],
  [/curl\/|Wget\/|python-requests|PostmanRuntime|Go-http-client|node-fetch|axios\//i, '脚本 / 接口探测']
];
const BOT_UA_FALLBACK = /bot|spider|crawler|slurp|InspectionTool/i;
const BOT_IP_RULES = [
  [/^2a03:2880:/i, 'Meta / Facebook 爬虫'],
  [/^(31\.13\.|66\.220\.|69\.63\.|69\.171\.|179\.60\.192\.|185\.89\.218\.|185\.89\.219\.)/, 'Meta / Facebook 爬虫'],
  [/^66\.249\./, 'Google 蜘蛛'],
  [/^(40\.77\.|157\.55\.)/, 'Bing 蜘蛛'],
  [/^180\.76\./, '百度蜘蛛']
];
function detectVisitorBot(ua, ip) {
  const s = String(ua || '');
  for (const [re, name] of BOT_RULES) if (re.test(s)) return name;
  const addr = String(ip || '');
  for (const [re, name] of BOT_IP_RULES) if (re.test(addr)) return name;
  if (BOT_UA_FALLBACK.test(s)) return '未知爬虫';
  return '';
}
function classifyVisitor(v) {
  if (!v) return { bot: '', isBot: false };
  const detected = detectVisitorBot(v.ua, v.ip);
  const saved = v.bot && v.bot !== '未知爬虫' ? v.bot : '';
  const legacyBot = (v.isBot || /爬虫/.test(String(v.device || ''))) ? '未知爬虫' : '';
  const bot = saved || detected || legacyBot;
  return { bot, isBot: Boolean(bot || v.isBot || legacyBot) };
}

function normalizeVisitorIp(ip) {
  let s = String(ip || '').trim();
  if (s.startsWith('::ffff:')) s = s.slice(7);
  if (s === '::1') return '127.0.0.1';
  return s.slice(0, 64) || 'unknown';
}

function visitorIp(req) {
  const cf = String(req.headers['cf-connecting-ip'] || '').split(',')[0].trim();
  if (cf) return normalizeVisitorIp(cf);
  const remote = String((req.socket && req.socket.remoteAddress) || '');
  if (CONFIG.trustProxy || /^127\.|^::1$|^::ffff:127\./.test(remote)) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xff) return normalizeVisitorIp(xff);
  }
  return normalizeVisitorIp(remote);
}

function parseVisitorUa(ua) {
  const s = String(ua || '');
  let app = '其他客户端';
  for (const [re, name] of UA_APPS) {
    if (re.test(s)) { app = name; break; }
  }
  let device = /bot|spider|crawler|InspectionTool/i.test(s) ? '爬虫'
    : /iPad|Tablet/i.test(s) ? '平板'
    : /Mobile|Android|iPhone|iPod/i.test(s) ? '手机'
    : '桌面端';
  const os = /iPhone|iPad|iPod/i.test(s) ? 'iOS'
    : /Android/i.test(s) ? 'Android'
    : /Windows NT/i.test(s) ? 'Windows'
    : /Mac OS X/i.test(s) ? 'macOS'
    : /Linux/i.test(s) ? 'Linux'
    : '';
  return { app, device: os ? `${device} · ${os}` : device };
}

function visitorSource(ref, req) {
  const s = String(ref || '').trim();
  if (!s) return '直接访问';
  try {
    const host = new URL(s).hostname.replace(/^www\./i, '');
    const self = String(req.headers.host || '').split(':')[0].replace(/^www\./i, '');
    if (host === self || host === '911f.top') return '站内访问';
    return host.slice(0, 120);
  } catch {
    return '直接访问';
  }
}

function resolveVisitorRegion(req, ip) {
  const cc = String(req.headers['cf-ipcountry'] || '').trim().toUpperCase();
  if (cc && cc !== 'XX' && cc !== 'T1') return COUNTRY_CN[cc] || cc;
  if (ip === '127.0.0.1' || ip === 'unknown' || /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return '本地/内网';
  const hit = GEO_CACHE.get(ip);
  if (hit && Date.now() - hit.at < 86400000 && hit.region && hit.region !== '查询中') return hit.region;
  if (!hit) {
    GEO_CACHE.set(ip, { at: 0, region: '查询中' });
    setImmediate(() => {
      const url = `http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN&fields=status,country,regionName,city`;
      const r = http.get(url, { timeout: 2500 }, (resp) => {
        let raw = '';
        resp.on('data', (c) => { raw += c; if (raw.length > 4096) resp.destroy(); });
        resp.on('end', () => {
          try {
            const j = JSON.parse(raw);
            const parts = j.status === 'success' ? [j.country, j.regionName, j.city].filter((x, i, arr) => x && arr.indexOf(x) === i) : [];
            const region = parts.length ? parts.join(' · ').slice(0, 100) : '未知地区';
            GEO_CACHE.set(ip, { at: Date.now(), region });
            if (region !== '未知地区') {
              mutate((s) => {
                for (const v of (s.visitors || [])) if (v.ip === ip && (!v.region || v.region === '未知地区' || v.region === '查询中')) v.region = region;
              });
            }
          } catch { GEO_CACHE.set(ip, { at: Date.now() - 86400000 + 60000, region: '未知地区' }); }
        });
      });
      r.on('error', () => GEO_CACHE.set(ip, { at: Date.now() - 86400000 + 60000, region: '未知地区' }));
      r.on('timeout', () => { try { r.destroy(); } catch {} GEO_CACHE.set(ip, { at: Date.now() - 86400000 + 60000, region: '未知地区' }); });
    });
  }
  return (hit && hit.region && hit.region !== '查询中') ? hit.region : '未知地区';
}

function handleVisitorTrack(req, res, body) {
  const type = ['visit', 'ping', 'leave'].includes(body.type) ? body.type : 'visit';
  const sid = String(body.sid || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  if (!sid) return sendJson(res, 200, { ok: true });
  const page = (String(body.page || '/').replace(/\s+/g, ' ').slice(0, 300) || '/');
  const ip = visitorIp(req);
  const ua = String(req.headers['user-agent'] || '').slice(0, 400);
  const { app, device } = parseVisitorUa(ua);
  const detectedBot = detectVisitorBot(ua, ip);
  const isBot = Boolean(detectedBot || /爬虫/.test(device));
  const bot = isBot ? (detectedBot || '未知爬虫') : '';
  const source = visitorSource(body.ref, req);
  const region = resolveVisitorRegion(req, ip);
  const now = Date.now();
  let id = '';
  mutate((s) => {
    if (!Array.isArray(s.visitors)) s.visitors = [];
    let v = s.visitors.find((x) => x.sid === sid && x.ip === ip && now - (x.lastAt || x.firstAt || 0) < VISITOR_SESSION_MS);
    if (!v) {
      v = {
        id: 'v_' + rand(8), sid, ip, region, firstAt: now, lastAt: now,
        durationMs: 0, page, pages: [page], hits: 1, app, device, source,
        isBot, bot, ua, leftAt: type === 'leave' ? now : 0
      };
      s.visitors.push(v);
    } else {
      const delta = Math.max(0, Math.min(60000, now - (v.lastAt || now)));
      if (type === 'ping' && delta < 15000) { id = v.id; return; }
      v.lastAt = now;
      v.durationMs = Math.min(86400000, (Number(v.durationMs) || 0) + delta);
      v.page = page;
      if (!Array.isArray(v.pages)) v.pages = [];
      if (v.pages.length < 30 && !v.pages.includes(page)) v.pages.push(page);
      if (type === 'visit') v.hits = (Number(v.hits) || 0) + 1;
      if (type === 'leave') v.leftAt = now;
      else v.leftAt = 0;
      if (source && source !== '直接访问' && (!v.source || v.source === '直接访问')) v.source = source;
      if (region && region !== '未知地区' && region !== '查询中') v.region = region;
      if (isBot && (!v.bot || v.bot === '未知爬虫')) { v.isBot = true; v.bot = bot; }
    }
    id = v.id;
    if (s.visitors.length > MAX_VISITORS) s.visitors = s.visitors.slice(-MAX_VISITORS);
  });
  sendJson(res, 200, { ok: true, id });
}

function handleAdminVisitors(req, res, url) {
  requireAdmin(req);
  const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '200', 10) || 200));
  const filterParam = url.searchParams.get('filter') || 'all';
  const filter = ['all', 'human', 'bot'].includes(filterParam) ? filterParam : 'all';
  const all = (Array.isArray(db.visitors) ? db.visitors : []).map((v) => Object.assign({}, v, classifyVisitor(v)));
  const now = Date.now();
  const dayStart = Math.floor((now + 8 * 3600000) / 86400000) * 86400000 - 8 * 3600000;
  const humans = all.filter((v) => !v.isBot);
  const bots = all.filter((v) => v.isBot);
  const scoped = filter === 'human' ? humans : filter === 'bot' ? bots : all;
  const online = all.filter((v) => !v.leftAt && now - (v.lastAt || 0) < VISITOR_ONLINE_MS).length;
  const onlineHuman = humans.filter((v) => !v.leftAt && now - (v.lastAt || 0) < VISITOR_ONLINE_MS).length;
  const totalDuration = all.reduce((n, v) => n + (Number(v.durationMs) || 0), 0);
  const list = scoped.slice().sort((a, b) => Number(b.lastAt || b.firstAt || 0) - Number(a.lastAt || a.firstAt || 0)).slice(0, limit);
  sendJson(res, 200, {
    ok: true, visitors: list, filter,
    stats: {
      total: all.length,
      human: humans.length,
      bots: bots.length,
      today: all.filter((v) => (v.firstAt || 0) >= dayStart).length,
      todayHuman: humans.filter((v) => (v.firstAt || 0) >= dayStart).length,
      todayBots: bots.filter((v) => (v.firstAt || 0) >= dayStart).length,
      online,
      onlineHuman,
      avgDurationMs: all.length ? Math.round(totalDuration / all.length) : 0
    }
  });
}

function handleAdminDeleteVisitor(req, res, body) {
  const auth = requireAdmin(req);
  const id = String(body.id || '');
  if (!id) throw new ApiError(400, 'invalid_id', '缺少记录 ID');
  let removed = null;
  mutate((s) => {
    if (!Array.isArray(s.visitors)) return;
    const idx = s.visitors.findIndex((v) => v.id === id);
    if (idx >= 0) removed = s.visitors.splice(idx, 1)[0];
  });
  if (!removed) throw new ApiError(404, 'not_found', '访客记录不存在');
  audit(auth.adminId || '', 'visitor_delete', `删除访客记录 ${removed.ip}（${removed.region || '未知地区'}）`, req);
  sendJson(res, 200, { ok: true });
}

/* ------------------------------------------------------------------ *
 * 认证：scrypt 密码哈希 + 服务端会话 + 邮箱验证 + 找回密码
 * ------------------------------------------------------------------ */
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64, SCRYPT_OPTS).toString('hex');
}
function verifyPassword(password, salt, expectedHex) {
  try {
    const actual = Buffer.from(hashPassword(password, salt), 'hex');
    const expected = Buffer.from(String(expectedHex || ''), 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}
function normalizeEmail(value) { return String(value || '').trim().toLowerCase(); }
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

function sanitizeNickname(value, fallback) {
  const cleaned = String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned) return cleaned.slice(0, 30);
  return String(fallback || 'JM 用户').slice(0, 30);
}

function publicUser(user) {
  return {
    id: user.id, email: user.email, nickname: user.nickname, createdAt: user.createdAt,
    emailVerified: !!user.emailVerified,
    balanceFen: Number(user.balanceFen || 0),
    arrears: !!user.arrears,
    status: user.status || 'active'
  };
}

function createSession(userId) {
  const token = rand(32);
  mutate((s) => {
    s.sessions[sha(token)] = { userId, expiresAt: Date.now() + SESSION_TTL_MS };
    pruneSessionsIn(s);
  });
  markUserPresence(userId);
  return token;
}
function pruneSessionsIn(s) {
  const now = Date.now();
  for (const [key, session] of Object.entries(s.sessions)) {
    if (!session || typeof session.expiresAt !== 'number' || session.expiresAt <= now) delete s.sessions[key];
  }
}
function getSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const key = sha(token);
  const session = db.sessions[key];
  if (!session) return null;
  if (typeof session.expiresAt !== 'number' || session.expiresAt <= Date.now()) {
    mutate((s) => { delete s.sessions[key]; });
    return null;
  }
  const user = db.users.find((u) => u.id === session.userId);
  if (!user) {
    mutate((s) => { delete s.sessions[key]; });
    return null;
  }
  if (user.status !== 'suspended') markUserPresence(user.id);
  return { token, key, session, user };
}
function requireUser(req) {
  const ctx = getSession(req);
  if (!ctx) throw new ApiError(401, 'unauthorized', '请先登录');
  if (ctx.user.status === 'suspended') throw new ApiError(403, 'account_suspended', '账号已被停用，请联系客服');
  return ctx.user;
}
function destroySession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return;
  const key = sha(token);
  if (db.sessions[key]) mutate((s) => { delete s.sessions[key]; });
}

/* 登录失败限流 + 注册限流 */
const loginFailures = new Map();
const registerCounts = new Map();
const codeCounts = new Map();
const MAX_FAILURES = 8;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

function clientIp(req) {
  if (CONFIG.trustProxy) {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded) return forwarded;
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}
function failureKey(req, email) { return `${clientIp(req)}|${email}`; }
function checkLoginBlocked(key) {
  const rec = loginFailures.get(key);
  if (!rec) return false;
  if (rec.resetAt <= Date.now()) { loginFailures.delete(key); return false; }
  return rec.count >= MAX_FAILURES;
}
function recordLoginFailure(key) {
  const now = Date.now();
  const rec = loginFailures.get(key);
  if (!rec || rec.resetAt <= now) loginFailures.set(key, { count: 1, resetAt: now + FAILURE_WINDOW_MS });
  else rec.count += 1;
  if (loginFailures.size > 5000) for (const [k, v] of loginFailures) if (v.resetAt <= now) loginFailures.delete(k);
}
function checkRate(map, key, max, windowMs) {
  const now = Date.now();
  const rec = map.get(key);
  if (!rec || rec.resetAt <= now) { map.set(key, { count: 1, resetAt: now + windowMs }); return true; }
  if (rec.count >= max) return false;
  rec.count += 1;
  return true;
}

/* 验证码（邮箱） */
function makeCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }
function issueCode(email, purpose, req) {
  if (!checkRate(codeCounts, `${email}|${purpose}`, 6, 60 * 60 * 1000)) {
    throw new ApiError(429, 'too_many_codes', '验证码发送过于频繁，请 1 小时后再试');
  }
  const code = makeCode();
  const rec = {
    id: 'c_' + rand(6), email, purpose, hash: sha(code + '|' + email),
    expiresAt: Date.now() + CODE_TTL_MS, attempts: 0, consumed: false,
    createdAt: Date.now(), ip: req ? clientIp(req) : ''
  };
  mutate((s) => {
    s.codeLog.push(rec);
    if (s.codeLog.length > 1000) s.codeLog = s.codeLog.slice(-1000);
  });
  const subject = purpose === 'reset' ? 'JM 重置密码验证码' : 'JM 邮箱验证验证码';
  const mail = mailer.buildMail({ to: email, subject, code, purpose });
  return mailer.send(mail).then(() => true).catch((err) => {
    console.error('[mail] 发送失败：', err.message);
    throw new ApiError(502, 'mail_failed', '验证码发送失败，请稍后再试或联系管理员');
  });
}
function consumeCode(email, code, purpose) {
  const key = sha(String(code || '') + '|' + email);
  let candidate = null;
  for (let i = db.codeLog.length - 1; i >= 0; i--) {
    const rec = db.codeLog[i];
    if (rec.email === email && rec.purpose === purpose && !rec.consumed) { candidate = rec; break; }
  }
  if (!candidate) throw new ApiError(400, 'invalid_code', '验证码不正确或已过期');
  if (candidate.expiresAt <= Date.now()) throw new ApiError(400, 'invalid_code', '验证码已过期，请重新获取');
  if (candidate.attempts >= 5) throw new ApiError(429, 'too_many_attempts', '尝试次数过多，请重新获取验证码');
  if (candidate.hash !== key) {
    let attempts = 0;
    mutate((s) => {
      const rec = s.codeLog.find((r) => r.id === candidate.id);
      if (rec) { rec.attempts = Number(rec.attempts || 0) + 1; attempts = rec.attempts; }
    });
    if (attempts >= 5) throw new ApiError(429, 'too_many_attempts', '尝试次数过多，请重新获取验证码');
    throw new ApiError(400, 'invalid_code', '验证码不正确或已过期');
  }
  mutate((s) => {
    const rec = s.codeLog.find((r) => r.id === candidate.id);
    if (rec) { rec.consumed = true; rec.attempts += 1; }
  });
  return true;
}

async function requireCaptcha(body, req) {
  if (!CONFIG.compliance.captchaRequired) return;
  if (!body.captchaId || !body.captchaText) throw new ApiError(400, 'captcha_required', '请输入图形验证码');
  const ok = captcha.verify(body.captchaId, body.captchaText);
  if (!ok) throw new ApiError(400, 'captcha_invalid', '图形验证码不正确');
}

async function handleCaptcha(req, res) {
  const { id, svg } = captcha.create();
  sendJson(res, 200, { ok: true, id, svg });
}

async function handleRegister(req, res) {
  const body = await readJsonBody(req);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!EMAIL_RE.test(email) || email.length > 254) throw new ApiError(400, 'invalid_email', '请输入有效的邮箱地址');
  if (password.length < 6 || password.length > 128) throw new ApiError(400, 'invalid_password', '密码长度需为 6-128 位');
  if (db.users.some((u) => u.email === email)) throw new ApiError(409, 'email_taken', '该邮箱已注册，请直接登录');
  if (!checkRate(registerCounts, clientIp(req), 10, 60 * 60 * 1000)) throw new ApiError(429, 'too_many_registers', '注册过于频繁，请 1 小时后再试');
  await requireCaptcha(body, req);
  // 注册始终需要邮箱验证码（注册表单自带），验证通过即视为邮箱已验证
  if (!body.emailCode) throw new ApiError(400, 'email_code_required', '请先获取并填写邮箱验证码');
  consumeCode(email, body.emailCode, 'register');
  if (body.agreementVersion !== CONFIG.compliance.agreementVersion || body.acceptAgreement !== true) {
    throw new ApiError(400, 'agreement_required', '请先阅读并同意用户协议与隐私政策');
  }

  const salt = rand(16);
  const user = {
    id: 'u_' + rand(6), email,
    nickname: sanitizeNickname(body.nickname, email.split('@')[0]),
    passSalt: salt, passHash: hashPassword(password, salt),
    createdAt: new Date().toISOString(),
    emailVerified: true,
    balanceFen: 0, arrears: false, status: 'active',
    agreement: { version: CONFIG.compliance.agreementVersion, acceptedAt: Date.now() }
  };
  mutate((s) => { s.users.push(user); });
  const token = createSession(user.id);
  audit(user.id, 'register', `注册 ${email}`, req);
  sendJson(res, 201, { ok: true, user: publicUser(user) }, { 'Set-Cookie': sessionCookie(token, req, Math.floor(SESSION_TTL_MS / 1000)) });
}

async function handleLogin(req, res) {
  const body = await readJsonBody(req);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) throw new ApiError(400, 'missing_credentials', '请输入邮箱和密码');

  const key = failureKey(req, email);
  if (checkLoginBlocked(key)) throw new ApiError(429, 'too_many_attempts', '尝试次数过多，请 15 分钟后再试');
  const failures = loginFailures.get(key);
  if (failures && failures.count >= 2) await requireCaptcha(body, req);

  const user = db.users.find((u) => u.email === email);
  const ok = user ? verifyPassword(password, user.passSalt, user.passHash) : false;
  if (!ok) {
    recordLoginFailure(key);
    throw new ApiError(401, 'invalid_credentials', '邮箱或密码不正确');
  }
  loginFailures.delete(key);
  const token = createSession(user.id);
  audit(user.id, 'login', `登录 ${email}`, req);
  sendJson(res, 200, { ok: true, user: publicUser(user) }, { 'Set-Cookie': sessionCookie(token, req, Math.floor(SESSION_TTL_MS / 1000)) });
}

function handleLogout(req, res) {
  const ctx = getSession(req);
  if (ctx) audit(ctx.user.id, 'logout', '退出登录', req);
  destroySession(req);
  if (ctx) clearPresenceIfNoSessions(ctx.user.id);
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', req, 0) });
}
/** 前台在线心跳：登录后的页面每 30 秒调用一次；requireUser 内的 getSession 也会刷新最近活跃时间 */
function handlePresenceHeartbeat(req, res) {
  const user = requireUser(req);
  markUserPresence(user.id);
  sendJson(res, 200, { ok: true, online: true });
}

function handleMe(req, res) {
  const ctx = getSession(req);
  if (!ctx) throw new ApiError(401, 'unauthorized', '未登录');
  sendJson(res, 200, { ok: true, user: publicUser(ctx.user) });
}

async function handleSendCode(req, res) {
  const body = await readJsonBody(req);
  const email = normalizeEmail(body.email);
  const purpose = body.purpose === 'register' ? 'register' : body.purpose === 'verify' ? 'verify' : 'reset';
  if (purpose === 'verify') {
    const ctx = getSession(req);
    if (!ctx) throw new ApiError(401, 'unauthorized', '请先登录');
    if (ctx.user.email !== email) throw new ApiError(400, 'invalid_email', '邮箱与当前账号不一致');
    await issueCode(email, 'verify', req);
    return sendJson(res, 200, { ok: true, dev: mailer.getConfig().driver === 'console' });
  }
  await requireCaptcha(body, req);
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'invalid_email', '请输入有效的邮箱地址');
  if (purpose === 'register' && db.users.some((u) => u.email === email)) {
    throw new ApiError(409, 'email_taken', '该邮箱已注册，请直接登录');
  }
  if (purpose === 'reset' && !db.users.some((u) => u.email === email)) {
    return sendJson(res, 200, { ok: true, dev: mailer.getConfig().driver === 'console' }); // 不泄露邮箱是否存在
  }
  await issueCode(email, purpose, req);
  sendJson(res, 200, { ok: true, dev: mailer.getConfig().driver === 'console' });
}

async function handleVerifyEmail(req, res) {
  const user = requireUser(req);
  const body = await readJsonBody(req);
  if (!body.code) throw new ApiError(400, 'invalid_code', '请输入验证码');
  consumeCode(user.email, body.code, 'verify');
  mutate((s) => {
    const u = s.users.find((x) => x.id === user.id);
    if (u) u.emailVerified = true;
  });
  audit(user.id, 'verify_email', '邮箱验证通过', req);
  sendJson(res, 200, { ok: true, user: publicUser(db.users.find((u) => u.id === user.id)) });
}

async function handleResetPassword(req, res) {
  const body = await readJsonBody(req);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'invalid_email', '请输入有效的邮箱地址');
  if (password.length < 6 || password.length > 128) throw new ApiError(400, 'invalid_password', '密码长度需为 6-128 位');
  await requireCaptcha(body, req);
  consumeCode(email, body.code, 'reset');
  const salt = rand(16);
  let userId = '';
  mutate((s) => {
    const u = s.users.find((x) => x.email === email);
    if (!u) throw new ApiError(404, 'user_not_found', '账号不存在');
    u.passSalt = salt;
    u.passHash = hashPassword(password, salt);
    userId = u.id;
    for (const [k, sess] of Object.entries(s.sessions)) if (sess.userId === u.id) delete s.sessions[k];
  });
  clearUserPresence(userId);
  audit(userId, 'reset_password', '通过邮箱重置密码', req);
  sendJson(res, 200, { ok: true });
}

/* ------------------------------------------------------------------ *
 * 计费体系：余额 / 订单 / 流水 / 额度 / 欠费停用 / 对账
 * ------------------------------------------------------------------ */
function walletOf(userId) {
  const u = db.users.find((x) => x.id === userId);
  return u || null;
}
function assertBillingActive(user, costFen) {
  if (user.status !== 'active') throw new ApiError(403, 'account_suspended', '账号已被停用');
  if (user.arrears) throw new ApiError(402, 'arrears', '账号欠费已停用，请先充值');
  if (costFen > 0 && Number(user.balanceFen || 0) < costFen) {
    throw new ApiError(402, 'insufficient_balance', '余额不足，请先充值');
  }
}
function charge(userId, type, amountFen, ref, note) {
  if (!amountFen) return;
  let balanceAfter = 0;
  mutate((s) => {
    const u = s.users.find((x) => x.id === userId);
    if (!u) throw new ApiError(404, 'user_not_found', '用户不存在');
    const next = Number(u.balanceFen || 0) - amountFen;
    u.balanceFen = next;
    if (next < 0) u.arrears = true;
    balanceAfter = next;
    s.ledger.push({
      id: 'l_' + rand(6), userId, type,
      amountFen: -amountFen, balanceAfterFen: next,
      ref: String(ref || ''), note: String(note || '').slice(0, 120), createdAt: Date.now()
    });
    if (s.ledger.length > 20000) s.ledger = s.ledger.slice(-20000);
  });
}
function credit(userId, amountFen, type, ref, note) {
  let balanceAfter = 0;
  mutate((s) => {
    const u = s.users.find((x) => x.id === userId);
    if (!u) throw new ApiError(404, 'user_not_found', '用户不存在');
    const next = Number(u.balanceFen || 0) + amountFen;
    u.balanceFen = next;
    if (next >= 0 && Number(s.settings.arrearsLimit || 0) >= 0) u.arrears = next < Number(s.settings.arrearsLimit || 0);
    balanceAfter = next;
    s.ledger.push({
      id: 'l_' + rand(6), userId, type,
      amountFen, balanceAfterFen: next,
      ref: String(ref || ''), note: String(note || '').slice(0, 120), createdAt: Date.now()
    });
  });
  return balanceAfter;
}
function activeOwnerCount(userId) {
  return db.numbers.filter((n) => n.ownerId === userId && n.to === null).length;
}
function activeOwnedForApp(userId, app) {
  const a = String(app || '').toLowerCase();
  if (!a) return 0;
  return db.numbers.filter((n) => n.ownerId === userId && n.to === null && String(n.app || '').toLowerCase() === a).length;
}
function lockCountToday(userId) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const from = start.getTime();
  let count = 0;
  for (const n of db.numbers) {
    if (n.ownerId !== userId || !Array.isArray(n.lockTimes)) continue;
    for (const ts of n.lockTimes) if (Number(ts) >= from) count++;
  }
  return count;
}
function recordLockUse(recId) {
  if (!recId) return;
  mutate((s) => {
    const rec = s.numbers.find((n) => n.id === recId);
    if (!rec) return;
    if (!Array.isArray(rec.lockTimes)) rec.lockTimes = [];
    rec.lockTimes.push(Date.now());
    if (rec.lockTimes.length > 100) rec.lockTimes = rec.lockTimes.slice(-100);
  });
}
function checkQuota(user, app) {
  sweepWebNumbersLifecycle();
  const max = Number(db.settings.quotaMaxNumbers || 0);
  if (max > 0) {
    // 同项目重新获取会替换旧号码，因此同项目下已有号码不占新的持有名额
    const replaceable = app ? activeOwnedForApp(user.id, app) : 0;
    const after = activeOwnerCount(user.id) - replaceable + 1;
    if (after > max) {
      throw new ApiError(429, 'quota_exceeded', `当前最多持有 ${max} 个号码，请先取消订阅/等待过期后再获取`);
    }
  }
  const daily = Number(db.settings.quotaDailyLock || 0);
  if (daily > 0 && lockCountToday(user.id) >= daily) {
    throw new ApiError(429, 'quota_exceeded', `今日获取号码额度已用完（${daily} 个/天），请明天再试`);
  }
}
function fenYuan(fen) { return '¥' + (Number(fen || 0) / 100).toFixed(2); }

/* ------------------------------------------------------------------ *
 * 资费计算：PingMe 原价（USD）× 汇率 + 后台加价（分）
 * ------------------------------------------------------------------ */
/** 解析 PingMe 价格：支持数字（如 lockNumber 的 price: 0.5）或字符串（如 "$0.1 / SMS"） */
function parseUsdPrice(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const m = String(value == null ? '' : value).replace(/,/g, '').match(/([0-9]+(?:\.[0-9]+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}
function usdRate() {
  const r = Number(db.settings && db.settings.usdRate);
  return r > 0 ? r : DEFAULT_USD_RATE;
}
function usdToFen(usd) {
  return Math.max(0, Math.round(Number(usd || 0) * usdRate() * 100));
}
function numberBaseUsd(rec, keys, fallback) {
  if (rec) {
    for (const k of keys) {
      const v = rec[k];
      if (v === null || v === undefined || v === '') continue;
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }
  return fallback;
}
/** 某号码「首条短信」的站内售价（分）= PingMe lockNumber.price 原价 × 汇率 + priceSms 加价 */
function firstSmsFeeForRecord(rec) {
  const baseUsd = numberBaseUsd(rec, ['lockPriceUsd'], DEFAULT_FIRST_SMS_USD);
  return usdToFen(baseUsd) + Math.max(0, Math.round(Number(db.settings.priceSms || 0)));
}
/** 某号码「后续每条短信」的站内售价（分）= codeRate 原价 × 汇率 + priceSms 加价 */
function smsFeeForRecord(rec) {
  const baseUsd = numberBaseUsd(rec, ['codeRateUsd'], DEFAULT_CODE_RATE_USD);
  return usdToFen(baseUsd) + Math.max(0, Math.round(Number(db.settings.priceSms || 0)));
}
/** 某号码订阅月租的站内售价（分）= subRent 原价 × 汇率 + priceSub 加价 */
function subFeeForRecord(rec) {
  const baseUsd = numberBaseUsd(rec, ['subRentUsd', 'monthRentUsd'], DEFAULT_SUB_RENT_USD);
  return usdToFen(baseUsd) + Math.max(0, Math.round(Number(db.settings.priceSub || 0)));
}
/** 给前端展示的参考资费：用户当前持有号码的最低售价；没有号码时按兜底原价计算 */
function displayFeesForUser(userId) {
  const recs = userId ? db.numbers.filter((n) => n.ownerId === userId && n.to === null) : [];
  if (!recs.length) return { firstSmsFen: firstSmsFeeForRecord(null), smsFen: smsFeeForRecord(null), subFen: subFeeForRecord(null) };
  return {
    firstSmsFen: Math.min.apply(null, recs.map((n) => firstSmsFeeForRecord(n))),
    smsFen: Math.min.apply(null, recs.map((n) => smsFeeForRecord(n))),
    subFen: Math.min.apply(null, recs.map((n) => subFeeForRecord(n)))
  };
}
const PINGME_TZ_OFFSET_MS = 8 * 3600 * 1000;
/** 解析上游日期文本（如 "2027-01-21 (Expiry Date)"）为北京时间当天 23:59:59.999 的时间戳 */
function parseUpstreamDateMs(text) {
  const m = String(text || '').match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const t = Date.UTC(y, mo - 1, d + 1, 0, 0, 0) - PINGME_TZ_OFFSET_MS - 1;
  return Number.isFinite(t) ? t : null;
}
/** 时间戳格式化为北京时间 YYYY-MM-DD（用于展示到期日） */
function formatDateCN(ms) {
  const t = Number(ms);
  if (!Number.isFinite(t) || t <= 0) return '';
  const d = new Date(t + PINGME_TZ_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}
/** 按时间戳解析 PingMe 网页端日期时间（"2026-12-21 11:14:44"，北京时间） */
function parsePingmeDateTimeMs(text) {
  const m = String(text || '').match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const hh = m[4] === undefined ? 0 : Number(m[4]);
  const mm = m[5] === undefined ? 0 : Number(m[5]);
  const ss = m[6] === undefined ? 0 : Number(m[6]);
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const t = Date.UTC(y, mo - 1, d, hh, mm, ss) - PINGME_TZ_OFFSET_MS;
  return Number.isFinite(t) ? t : null;
}
/** 当前北京时间所在月份 YYYY-MM */
function currentMonthCN() {
  const d = new Date(Date.now() + PINGME_TZ_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1);
}
/** 月份字符串 YYYY-MM 前后平移 */
function shiftMonthCN(ym, delta) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  if (!m) return currentMonthCN();
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + delta, 1));
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1);
}
/** 时间戳格式化为北京时间 YYYY-MM-DD HH:mm:ss */
function formatDateTimeCN(ms) {
  const t = Number(ms);
  if (!Number.isFinite(t) || t <= 0) return '';
  const d = new Date(t + PINGME_TZ_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
}
/** 把上游号码条目的订阅状态 / 下次扣费日 / 到期日写回本地号码记录 */
function applyUpstreamMeta(rec, item) {
  if (!rec || !item || typeof item !== 'object') return;
  const status = Number(item.subStatus);
  const hasStatus = item.subStatus !== undefined && item.subStatus !== null && Number.isFinite(status);
  if (hasStatus) rec.subStatus = status === 1 ? 1 : 0;
  const text = item.nextPaymentDate !== undefined && item.nextPaymentDate !== null ? String(item.nextPaymentDate).trim() : '';
  if (text) {
    rec.nextPaymentDate = text;
    const at = parseUpstreamDateMs(text);
    if (at) rec.nextPaymentAt = at;
    const isExpiry = /expiry|expire|到期|过期/i.test(text) || (hasStatus && status !== 1);
    if (isExpiry && at) {
      rec.expiresAt = at;
      rec.expiresText = formatDateCN(at);
    } else if (hasStatus && status === 1) {
      // 重新订阅后清除取消订阅期间记录的到期日
      delete rec.expiresAt;
      delete rec.expiresText;
      delete rec.unsubscribedAt;
    }
  } else if (hasStatus && status === 1) {
    delete rec.expiresAt;
    delete rec.expiresText;
    delete rec.unsubscribedAt;
  }
}
/** 把 PingMe getNumberList 的价格字段记到号码记录，供后续按号码计费 */
function applyUpstreamPricing(rec, item) {
  if (!rec || !item || typeof item !== 'object') return;
  applyUpstreamMeta(rec, item);
  const codeRate = parseUsdPrice(item.codeRate);
  if (codeRate !== null) { rec.codeRateUsd = codeRate; rec.codeRateText = String(item.codeRate); }
  const subRent = parseUsdPrice(item.subRent);
  if (subRent !== null) { rec.subRentUsd = subRent; rec.subRentText = String(item.subRent); }
  const monthRent = parseUsdPrice(item.monthRent);
  if (monthRent !== null) { rec.monthRentUsd = monthRent; rec.monthRentText = String(item.monthRent); }
  rec.pricingAt = Date.now();
}
function normalizeNumberList(result) {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.numbers)) return result.numbers;
  if (result && Array.isArray(result.list)) return result.list;
  return [];
}
/** 在一次 mutate 中把上游价格写进当前用户仍有效的对应号码记录 */
function rememberUpstreamPricing(numbers, ownerId, app) {
  if (!Array.isArray(numbers) || !numbers.length) return;
  const scope = String(app || '').trim().toLowerCase();
  mutate((s) => {
    for (const item of numbers) {
      if (!item || typeof item !== 'object') continue;
      const p = normPhone(item.phone !== undefined ? item.phone : item.number);
      if (!p) continue;
      const rec = s.numbers.find((n) => n.phone === p && n.ownerId === ownerId && n.to === null && (!scope || String(n.app || '').toLowerCase() === scope));
      if (rec) applyUpstreamPricing(rec, item);
    }
  });
}
function hasUpstreamPricing(rec) {
  return !!(rec && (rec.codeRateUsd !== undefined || rec.subRentUsd !== undefined || rec.monthRentUsd !== undefined));
}
/**
 * 锁定新号码后回查 getNumberList，拿到该号码真实的 codeRate / subRent。
 * 上游刚锁号时列表可能尚未包含新号码，支持重试并返回是否已拿到价格。
 */
async function hydrateNumberPricing(rec, app, opts) {
  if (!rec || !pingmeConfigured()) return false;
  const tries = Math.max(1, Number(opts && opts.retries) || 1);
  const delayMs = Math.max(0, Number(opts && opts.delay) || 0);
  const scope = app || rec.app || '';
  for (let i = 0; i < tries; i++) {
    try {
      const result = await pingmeRequest('/thirdparty/getNumberList', { method: 'GET', query: { userId: CONFIG.pingme.userId, app: scope } });
      const numbers = normalizeNumberList(result);
      if (numbers.length) {
        syncOwnedNumbers(numbers, scope);
        rememberUpstreamPricing(numbers, rec.ownerId, scope);
      }
      const fresh = db.numbers.find((n) => n.id === rec.id);
      if (hasUpstreamPricing(fresh)) return true;
    } catch (err) {
      console.warn('[pricing] 读取 PingMe 原价失败：', err && err.message ? err.message : err);
    }
    if (i < tries - 1 && delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return false;
}

/** 调用 PingMe 网页端接口（与 messages.pingmeapp.net 前端相同的请求方式），用于读取官方实时资费 */
async function pingmeWebRequest(path, query) {
  const { base, timeoutMs } = CONFIG.pingme;
  const params = Object.assign({ t: Date.now(), webVersion: OFFICIAL_FEE_WEB_VERSION, languagecode: 'zh_cn' }, query || {});
  const url = base + '/web' + path + '?' + new URLSearchParams(params).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs || 15000, 8000));
  let resp, raw;
  try {
    resp = await fetch(url, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'accept-language': 'zh-CN,zh;q=0.9',
        origin: 'https://messages.pingmeapp.net',
        referer: 'https://messages.pingmeapp.net/',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      },
      signal: controller.signal
    });
    raw = await resp.text();
  } catch (err) {
    throw new Error(err && err.name === 'AbortError' ? 'web timeout' : 'web unreachable');
  } finally {
    clearTimeout(timer);
  }
  if (!resp.ok) {
    // 附带 PingMe 返回的业务码/说明，供调用方区分「平台已合并到其他条目」与真正的网络/服务异常
    let bcode = null;
    let bmsg = '';
    try {
      const j = raw ? JSON.parse(raw) : null;
      if (j) {
        if (j.retcode !== undefined && j.retcode !== null && Number.isFinite(Number(j.retcode))) bcode = Number(j.retcode);
        bmsg = String(j.retmsg || '');
      }
    } catch {}
    const err = new Error('web http ' + resp.status + (bcode !== null ? ' retcode ' + bcode : ''));
    err.webStatus = resp.status;
    err.retcode = bcode;
    err.retmsg = bmsg;
    throw err;
  }
  let data = null;
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error('web bad json'); }
  return data;
}

/** 解析 PingMe 官网「一个月时长，可续订」资费文案，如：新号码首条短信$3.5，后续$0.1/条。月租$0.5/月，首月免月租。 */
function parseOfficialMonthlyTip(tip) {
  const s = String(tip || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const grab = (patterns) => {
    for (const re of patterns) {
      const m = s.match(re);
      if (!m) continue;
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return null;
  };
  const usd = '([0-9]+(?:\\.[0-9]+)?)';
  const firstUsd = grab([
    new RegExp('首条短信\\s*\\$?\\s*' + usd),
    new RegExp('\\$' + usd + '\\s*for\\s*the\\s*1st\\s*SMS', 'i'),
    new RegExp(usd + '\\s*for\\s*the\\s*1st\\s*SMS', 'i')
  ]);
  const smsUsd = grab([
    new RegExp('后续(?:每条)?\\s*\\$?\\s*' + usd),
    new RegExp('\\$?' + usd + '\\s*/\\s*SMS\\s*after', 'i'),
    new RegExp('\\$' + usd + '\\s*per\\s*SMS\\s*after', 'i')
  ]);
  const subUsd = grab([
    new RegExp('月租\\s*\\$?\\s*' + usd),
    new RegExp('\\$' + usd + '\\s*/\\s*month\\s*after', 'i'),
    new RegExp('\\$' + usd + '\\s*per\\s*month\\s*after', 'i')
  ]);
  if (firstUsd === null && smsUsd === null && subUsd === null) return null;
  return { firstUsd, smsUsd, subUsd };
}

/** 解析 PingMe 官网价格接口返回的 numbers 数组（月度订阅 + 一次性号码） */
function parseOfficialAppNumbers(numbers) {
  const list = Array.isArray(numbers) ? numbers : [];
  const monthly = list.find((n) => Number(n && n.numberType) === 1)
    || list.find((n) => /续订|Renewable/i.test(String(n && n.phone || '')))
    || null;
  const parsed = parseOfficialMonthlyTip(monthly && monthly.tip);
  const oneTime = list.find((n) => Number(n && n.numberType) === 2) || null;
  let oneTimeMinUsd = null;
  let oneTimeMaxUsd = null;
  if (oneTime && oneTime.canGetNumber !== false) {
    const m = String(oneTime.tip || '').match(/\$([0-9]+(?:\.[0-9]+)?)(?:\s*~\s*\$?([0-9]+(?:\.[0-9]+)?))?/);
    if (m) {
      oneTimeMinUsd = Number(m[1]);
      oneTimeMaxUsd = m[2] !== undefined ? Number(m[2]) : oneTimeMinUsd;
    }
  }
  const hasOneTime = Number.isFinite(oneTimeMinUsd);
  // 只有一次性号码可售（可续订号码显示“暂无可用号码”）时也保留记录，方便后台展示一次性价格
  if ((!parsed || (parsed.firstUsd === null && parsed.smsUsd === null && parsed.subUsd === null)) && !hasOneTime) return null;
  return {
    firstUsd: parsed ? parsed.firstUsd : null,
    smsUsd: parsed ? parsed.smsUsd : null,
    subUsd: parsed ? parsed.subUsd : null,
    rawTip: String((parsed && monthly && monthly.tip) || (oneTime && oneTime.tip) || ''),
    oneTimeMinUsd: hasOneTime ? oneTimeMinUsd : null,
    oneTimeMaxUsd: hasOneTime ? (Number.isFinite(oneTimeMaxUsd) ? oneTimeMaxUsd : oneTimeMinUsd) : null
  };
}

/** 读取 PingMe 官网某个项目/国家的实时资费（带缓存；失败时短缓存并回落历史价/基础价） */
async function fetchOfficialAppQuote(app, countryCode) {
  const appKey = String(app || '').trim();
  const cc = String(countryCode || 'US').trim().toUpperCase();
  if (!appKey || !pingmeConfigured()) return null;
  const key = appKey.toLowerCase() + '|' + cc;
  const hit = officialQuoteCache.get(key);
  if (hit && Date.now() - hit.at < (hit.data ? OFFICIAL_QUOTE_TTL_MS : OFFICIAL_QUOTE_FAIL_TTL_MS)) return hit.data;
  if (officialQuoteInflight.has(key)) return officialQuoteInflight.get(key);
  const task = (async () => {
    try {
      const data = await pingmeWebRequest('/getCodeNumberFeeByAppV2', { app: appKey, code: cc });
      const out = parseOfficialAppNumbers(data && data.numbers);
      if (officialQuoteCache.size > 500) officialQuoteCache.clear();
      officialQuoteCache.set(key, { at: Date.now(), data: out });
      return out;
    } catch (err) {
      console.warn('[pricing] 读取 PingMe 官方资费失败：', err && err.message ? err.message : err);
      if (officialQuoteCache.size > 500) officialQuoteCache.clear();
      officialQuoteCache.set(key, { at: Date.now(), data: null });
      return null;
    } finally {
      officialQuoteInflight.delete(key);
    }
  })();
  officialQuoteInflight.set(key, task);
  return task;
}

function priceUsdOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10000) / 10000 : null;
}

/** 从平台原价库读取某项目/国家的最新原价（同步任务写入 jm_app_prices） */
function lookupStoredAppPrice(app, countryCode) {
  const key = String(app || '').trim().toLowerCase();
  const cc = String(countryCode || 'US').trim().toUpperCase();
  if (!key || !Array.isArray(db.appPrices)) return null;
  const rec = db.appPrices.find((r) => r && r.id === key + '|' + cc);
  if (!rec) return null;
  const out = {
    firstUsd: priceUsdOrNull(rec.firstUsd),
    smsUsd: priceUsdOrNull(rec.smsUsd),
    subUsd: priceUsdOrNull(rec.subUsd),
    oneTimeMinUsd: priceUsdOrNull(rec.oneTimeMinUsd),
    oneTimeMaxUsd: priceUsdOrNull(rec.oneTimeMaxUsd),
    rawTip: String(rec.rawTip || ''),
    syncedAt: Number(rec.syncedAt || 0),
    fromDb: true
  };
  if (out.firstUsd === null && out.smsUsd === null && out.subUsd === null && out.oneTimeMinUsd === null) return null;
  return out;
}

/** 官方报价统一入口：优先用每周同步到数据库的价格；库里没有时才实时回查官网 */
async function getOfficialQuote(app, countryCode) {
  return lookupStoredAppPrice(app, countryCode) || fetchOfficialAppQuote(app, countryCode);
}

/* ------------------------- 国家/地区（US/GB 官方 API 通道 + 其他地区网页端通道） ------------------------- */
function normCountryCode(v) { return String(v || '').trim().toUpperCase(); }
function isApiCountry(cc) { return API_COUNTRIES.includes(normCountryCode(cc)); }
function openWebCountries() {
  const raw = (db.settings && Array.isArray(db.settings.openCountries)) ? db.settings.openCountries : DEFAULT_OPEN_WEB_COUNTRIES;
  const out = [];
  for (const x of raw) {
    const cc = normCountryCode(x);
    if (!/^[A-Z]{2}$/.test(cc) || API_COUNTRIES.includes(cc) || out.includes(cc)) continue;
    out.push(cc);
  }
  return out;
}
/** 已开放的全部国家：US/GB 始终在前，其后是后台启用的网页端国家（默认 AU/CA/HK/JP） */
function enabledCountries() { return API_COUNTRIES.concat(openWebCountries()); }
function isCountryEnabled(cc) { return isApiCountry(cc) || openWebCountries().includes(normCountryCode(cc)); }
function countryChannel(cc) { return isApiCountry(cc) ? 'api' : 'web'; }
function cleanCountryName(name, code) {
  if (code === 'HK') return '中国香港';
  if (code === 'MO') return '中国澳门';
  if (code === 'TW') return '中国台湾';
  const s = String(name || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').trim();
  return s || code || '';
}
function normalizeCountryList(list) {
  const seen = new Set();
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c !== 'object') continue;
    const code = normCountryCode(c.code || c.countryCode || c.countrycode || c.value);
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, name: cleanCountryName(c.name, code), telCode: String(c.telCode || c.telcode || '').trim(), hot: Boolean(c.hot) });
  }
  return out;
}
let countriesFetchInflight = null;
/** 读取 PingMe 官方国家列表（/web/getAppList 的 countrys，83 个国家/地区；缓存 7 天） */
async function fetchOfficialCountries(opts) {
  const force = !!(opts && opts.force);
  const cached = Array.isArray(db.settings && db.settings.countries) ? db.settings.countries : [];
  const at = Number((db.settings && db.settings.countriesAt) || 0);
  if (!force && cached.length && at && Date.now() - at < COUNTRY_LIST_TTL_MS) return cached;
  if (countriesFetchInflight) return countriesFetchInflight;
  countriesFetchInflight = (async () => {
    try {
      const data = await pingmeWebRequest('/getAppList', {});
      const list = normalizeCountryList(data && (data.countrys || data.countries));
      if (list.length) {
        mutate((s) => { s.settings.countries = list; s.settings.countriesAt = Date.now(); });
        return list;
      }
    } catch (err) {
      console.warn('[countries] 读取 PingMe 国家列表失败：', err && err.message ? err.message : err);
    }
    return cached;
  })().finally(() => { countriesFetchInflight = null; });
  return countriesFetchInflight;
}
function countryMeta(cc) {
  const code = normCountryCode(cc);
  const list = Array.isArray(db.settings && db.settings.countries) ? db.settings.countries : [];
  const hit = list.find((c) => c && normCountryCode(c.code) === code);
  const def = DEFAULT_COUNTRY_META[code] || { name: code, telCode: '' };
  return { code, name: (hit && hit.name) || def.name, telCode: String((hit && hit.telCode) || def.telCode || ''), hot: Boolean(hit && hit.hot) };
}
function countryName(cc) { return countryMeta(cc).name; }
/** 号码展示用：按号码记录/国家补全国际区号，如 +61 ******0405 */
function telCodeForRecord(rec) {
  if (!rec) return '';
  const t = String(rec.telCode || '').trim();
  if (t) return t;
  const cc = normCountryCode(rec.countryCode || inferCountryCode(rec));
  if (cc && DEFAULT_COUNTRY_META[cc]) return DEFAULT_COUNTRY_META[cc].telCode;
  const list = Array.isArray(db.settings && db.settings.countries) ? db.settings.countries : [];
  const hit = list.find((c) => c && normCountryCode(c.code) === cc);
  return hit ? String(hit.telCode || '') : '';
}

/* ------------------------- 平台原价库：每周同步 PingMe 官网资费 ------------------------- */
function priceSyncSleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

/** 拉取 PingMe 官网全部有效平台（排除停用/下线条目） */
async function fetchOfficialAppList() {
  const data = await pingmeWebRequest('/getAppList', {});
  const list = data && Array.isArray(data.appList) ? data.appList : [];
  const seen = new Set();
  const out = [];
  for (const a of list) {
    const app = String((a && a.app) || '').trim().toLowerCase();
    if (!app || seen.has(app)) continue;
    const st = a && a.status;
    if (st !== undefined && st !== null && Number(st) !== 0) continue;
    seen.add(app);
    out.push({ app, name: String((a && a.name) || app).trim() });
  }
  return out;
}

/** 把一批同步得到的原价写入数据库：新平台直接收录，已有平台对比价格并记录调价 */
function applyPriceResults(items) {
  let saved = 0;
  let changed = 0;
  const byCountry = {};
  const now = Date.now();
  const stat = (cc) => {
    const k = normCountryCode(cc);
    if (!byCountry[k]) byCountry[k] = { saved: 0, changed: 0 };
    return byCountry[k];
  };
  mutate((s) => {
    if (!Array.isArray(s.appPrices)) s.appPrices = [];
    if (!Array.isArray(s.priceChanges)) s.priceChanges = [];
    const idx = new Map();
    s.appPrices.forEach((r, i) => { if (r && r.id) idx.set(r.id, i); });
    const newChanges = [];
    for (const item of items) {
      if (!item || !item.id) continue;
      const existing = idx.has(item.id) ? s.appPrices[idx.get(item.id)] : null;
      const next = {
        id: item.id,
        app: item.app,
        name: item.name || (existing && existing.name) || item.app,
        countryCode: item.countryCode,
        firstUsd: priceUsdOrNull(item.firstUsd),
        smsUsd: priceUsdOrNull(item.smsUsd),
        subUsd: priceUsdOrNull(item.subUsd),
        oneTimeMinUsd: priceUsdOrNull(item.oneTimeMinUsd),
        oneTimeMaxUsd: priceUsdOrNull(item.oneTimeMaxUsd),
        rawTip: String(item.rawTip || ''),
        syncedAt: Number(item.syncedAt) || now,
        lastChangedAt: 0,
        changedCount: 0
      };
      if (existing) {
        next.lastChangedAt = Number(existing.lastChangedAt) || 0;
        next.changedCount = Number(existing.changedCount) || 0;
        const fields = ['firstUsd', 'smsUsd', 'subUsd', 'oneTimeMinUsd', 'oneTimeMaxUsd'];
        const diffs = fields.filter((f) => priceUsdOrNull(existing[f]) !== next[f]);
        if (diffs.length) {
          const prev = {};
          const changedNow = {};
          for (const f of diffs) { prev[f] = priceUsdOrNull(existing[f]); changedNow[f] = next[f]; }
          next.lastChangedAt = now;
          next.changedCount += 1;
          newChanges.push({
            id: 'pc_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 7),
            app: next.app, name: next.name, countryCode: next.countryCode,
            at: now, fields: diffs, prev, next: changedNow
          });
          changed++;
          stat(item.countryCode).changed++;
        }
        s.appPrices[idx.get(item.id)] = next;
      } else {
        idx.set(item.id, s.appPrices.length);
        s.appPrices.push(next);
      }
      stat(item.countryCode).saved++;
      saved++;
    }
    if (newChanges.length) {
      s.priceChanges = s.priceChanges.concat(newChanges).slice(-PRICE_CHANGES_MAX);
    }
  });
  return { saved, changed, byCountry };
}

/** 每个国家最近一次原价同步结果（jm_settings.priceSyncByCountry） */
function priceSyncCountryStats() {
  const raw = (db.settings && db.settings.priceSyncByCountry && typeof db.settings.priceSyncByCountry === 'object') ? db.settings.priceSyncByCountry : {};
  const out = {};
  for (const cc of enabledCountries()) {
    const st = raw[cc];
    if (st && typeof st === 'object') out[cc] = st;
    else if (API_COUNTRIES.includes(cc) && db.settings.priceSync && Number(db.settings.priceSync.lastAt)) {
      // 兼容旧版数据：旧版只记录 US/GB 总体同步时间
      out[cc] = { lastAt: Number(db.settings.priceSync.lastAt) || 0, lastStatus: String(db.settings.priceSync.lastStatus || ''), saved: Number(db.settings.priceSync.saved || 0), legacy: true };
    }
  }
  return out;
}
function priceCountryLastAt(cc, stats) {
  const st = (stats || priceSyncCountryStats())[cc];
  return st ? Number(st.lastAt || 0) : 0;
}
/** 选出本轮要同步的国家：显式 only；forceAll（手动）取最久未同步的若干启用国家；否则取已到期的启用国家（每次最多 N 个） */
function pickPriceSyncCountries(opts, stats) {
  const o = opts || {};
  const now = Date.now();
  const enabled = enabledCountries();
  if (Array.isArray(o.only) && o.only.length) {
    const out = [];
    for (const x of o.only) {
      const cc = normCountryCode(x);
      if (enabled.includes(cc) && !out.includes(cc)) out.push(cc);
    }
    return out;
  }
  const sorted = enabled.slice().sort((a, b) => priceCountryLastAt(a, stats) - priceCountryLastAt(b, stats));
  if (o.forceAll) return sorted.slice(0, Number(o.limit) > 0 ? Number(o.limit) : PRICE_SYNC_MANUAL_MAX_COUNTRIES);
  const due = sorted.filter((cc) => { const at = priceCountryLastAt(cc, stats); return !at || now - at >= PRICE_SYNC_INTERVAL_MS; });
  return due.slice(0, PRICE_SYNC_MAX_COUNTRIES_PER_RUN);
}

function priceSyncStatusView() {
  const last = (db.settings && db.settings.priceSync && typeof db.settings.priceSync === 'object') ? db.settings.priceSync : {};
  const dbActive = !!(last.running && Number(last.activeStartedAt) > 0 && Date.now() - Number(last.activeStartedAt) < PRICE_SYNC_STALE_MS);
  const running = priceSyncRunning || dbActive;
  const progress = priceSyncRunning
    ? Object.assign({}, priceSyncProgress)
    : (dbActive ? { running: true, stage: 'remote', trigger: last.activeTrigger || '', startedAt: Number(last.activeStartedAt) || 0, total: 0, done: 0, saved: 0, changed: 0, failed: 0, empty: 0, merged: 0, percent: 0, currentApp: '', lastError: '', countries: Array.isArray(last.countries) ? last.countries : [] } : Object.assign({}, priceSyncProgress, { running: false }));
  return {
    running,
    disabled: PRICE_SYNC_DISABLED,
    progress,
    last,
    nextAt: PRICE_SYNC_DISABLED ? 0 : nextPriceSyncAt(Date.now()),
    countries: enabledCountries(),
    byCountry: priceSyncCountryStats(),
    maxCountriesPerRun: PRICE_SYNC_MAX_COUNTRIES_PER_RUN,
    rule: '每天 04:00（北京时间）检查，按国家轮换更新（每个国家约 7 天一次）'
  };
}

/** 计算下一次「每天 04:00（北京时间）」的时间戳（不依赖服务器时区） */
function nextPriceSyncAt(nowMs) {
  const BJ_OFFSET = 8 * 60 * 60 * 1000;
  const now = Number(nowMs) || Date.now();
  const bj = new Date(now + BJ_OFFSET);
  const targetFor = (extraDays) => Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate() + extraDays, 4, 0, 0, 0) - BJ_OFFSET;
  let target = targetFor(0);
  if (target <= now) target = targetFor(1);
  return target;
}

/**
 * 执行一轮平台原价同步：平台列表 × 本轮选中的国家（US/GB 及后台已开放的网页端国家），
 * 逐个读取 PingMe 官网资费并写入数据库。不锁号、不消耗 PingMe 余额；并发默认 2 且带间隔。
 * trigger: 'startup' | 'schedule' | 'manual' | 'country-open'；opts: { countries?: string[], forceAll?: boolean }
 */
async function runPriceSync(trigger, opts) {
  if (priceSyncRunning) return priceSyncProgress;
  if (PRICE_SYNC_DISABLED) return priceSyncProgress;
  const stats = priceSyncCountryStats();
  const o = opts || {};
  const countries = pickPriceSyncCountries({ only: o.countries, forceAll: o.forceAll || trigger === 'manual', limit: o.limit }, stats);
  if (!countries.length) {
    console.log('[price-sync] 本轮没有到期的国家（全部在 7 天有效期内），跳过同步');
    return { ok: true, skipped: true, countries: [], total: 0, done: 0, saved: 0, changed: 0, failed: 0, empty: 0, merged: 0 };
  }
  priceSyncRunning = true;
  const startedAt = Date.now();
  priceSyncProgress = {
    running: true, stage: 'fetch_apps', trigger: trigger || 'manual',
    startedAt, total: 0, done: 0, saved: 0, changed: 0, failed: 0, empty: 0, merged: 0,
    percent: 0, currentApp: '', lastError: '', countries: countries.slice()
  };
  const cAcc = {};
  for (const cc of countries) cAcc[cc] = { saved: 0, changed: 0, empty: 0, merged: 0, failed: 0, error: '' };
  // 在数据库写入「同步中」标记，避免其他实例（如本地与线上共用同一个库）重复启动同步
  try {
    mutate((s) => {
      s.settings.priceSync = Object.assign({}, s.settings.priceSync || {}, {
        running: true, activeStartedAt: startedAt, activeTrigger: trigger || 'manual', activeCountries: countries.slice()
      });
    });
  } catch (err) {
    console.warn('[price-sync] 写入同步标记失败：', err && err.message ? err.message : err);
  }
  let summary = { ok: false, error: '' };
  try {
    const apps = await fetchOfficialAppList();
    if (!apps.length) throw new Error('PingMe 项目列表为空');
    if (PRICE_SYNC_LIMIT > 0) apps.splice(PRICE_SYNC_LIMIT);
    const tasks = [];
    for (const a of apps) for (const cc of countries) tasks.push({ app: a.app, name: a.name, cc });
    priceSyncProgress.total = tasks.length;
    priceSyncProgress.stage = 'fetch_prices';
    let cursor = 0;
    const pending = [];
    const flush = () => {
      if (!pending.length) return;
      const batch = pending.splice(0, pending.length);
      const res = applyPriceResults(batch);
      priceSyncProgress.saved += res.saved;
      priceSyncProgress.changed += res.changed;
      for (const cc of Object.keys(res.byCountry || {})) {
        if (!cAcc[cc]) continue;
        cAcc[cc].saved += Number(res.byCountry[cc].saved || 0);
        cAcc[cc].changed += Number(res.byCountry[cc].changed || 0);
      }
    };
    const worker = async () => {
      while (true) {
        const i = cursor++;
        if (i >= tasks.length) break;
        const task = tasks[i];
        priceSyncProgress.currentApp = task.app + ' ' + task.cc;
        let attempt = 0;
        while (attempt < 2) {
          try {
            const data = await pingmeWebRequest('/getCodeNumberFeeByAppV2', { app: task.app, code: task.cc });
            const parsed = parseOfficialAppNumbers(data && data.numbers);
            if (parsed && (parsed.firstUsd !== null || parsed.smsUsd !== null || parsed.subUsd !== null || parsed.oneTimeMinUsd !== null)) {
              pending.push({
                id: task.app + '|' + task.cc, app: task.app, name: task.name, countryCode: task.cc,
                firstUsd: parsed.firstUsd, smsUsd: parsed.smsUsd, subUsd: parsed.subUsd,
                oneTimeMinUsd: parsed.oneTimeMinUsd, oneTimeMaxUsd: parsed.oneTimeMaxUsd,
                rawTip: parsed.rawTip, syncedAt: Date.now()
              });
            } else {
              priceSyncProgress.empty++;
              cAcc[task.cc].empty++;
            }
            break;
          } catch (err) {
            attempt++;
            // PingMe 对已合并的旧平台条目返回 400 + 指定合并后的平台名（如 MyPoints/Swag → InboxDollars/Swagbucks/...），
            // 属于官方已收录但无独立报价，不计为同步失败
            const movedTo = err && Number(err.webStatus) === 400 && (/请在列表中选择/.test(String(err.retmsg || '')) || Number(err.retcode) === 500003 || Number(err.retcode) === 500005);
            if (movedTo) { priceSyncProgress.merged++; cAcc[task.cc].merged++; break; }
            if (attempt < 2) { await priceSyncSleep(1200); continue; }
            priceSyncProgress.failed++;
            cAcc[task.cc].failed++;
            const msg = err && err.message ? err.message : String(err);
            if (!cAcc[task.cc].error) cAcc[task.cc].error = task.app + ': ' + msg;
            if (!priceSyncProgress.lastError) {
              priceSyncProgress.lastError = task.app + ' ' + task.cc + ': ' + msg;
            }
          }
        }
        priceSyncProgress.done++;
        priceSyncProgress.percent = priceSyncProgress.total ? Math.min(100, Math.round(priceSyncProgress.done * 100 / priceSyncProgress.total)) : 100;
        if (pending.length >= 150) flush();
        if (PRICE_SYNC_DELAY_MS > 0) await priceSyncSleep(PRICE_SYNC_DELAY_MS);
      }
    };
    await Promise.all(Array.from({ length: PRICE_SYNC_CONCURRENCY }, () => worker()));
    flush();
    summary.ok = true;
  } catch (err) {
    summary.error = err && err.message ? err.message : String(err);
    priceSyncProgress.lastError = summary.error;
    for (const cc of countries) if (!cAcc[cc].error) cAcc[cc].error = summary.error;
    console.warn('[price-sync] 平台原价同步失败：', summary.error);
  }
  const finishedAt = Date.now();
  const finals = {
    running: false,
    activeStartedAt: 0,
    activeTrigger: '',
    activeCountries: [],
    lastAt: startedAt,
    lastFinishedAt: finishedAt,
    lastStatus: summary.ok ? (priceSyncProgress.failed > 0 ? 'partial' : 'ok') : 'error',
    lastError: summary.error || priceSyncProgress.lastError || '',
    durationMs: finishedAt - startedAt,
    total: priceSyncProgress.total,
    done: priceSyncProgress.done,
    saved: priceSyncProgress.saved,
    changed: priceSyncProgress.changed,
    failed: priceSyncProgress.failed,
    empty: priceSyncProgress.empty,
    merged: priceSyncProgress.merged,
    countries: countries.slice(),
    trigger: priceSyncProgress.trigger
  };
  try {
    mutate((s) => {
      s.settings.priceSync = finals;
      const map = Object.assign({}, s.settings.priceSyncByCountry || {});
      for (const cc of countries) {
        const a = cAcc[cc];
        const totalC = a.saved + a.empty + a.merged + a.failed;
        const status = a.failed > 0 ? (a.saved + a.empty + a.merged > 0 ? 'partial' : 'error') : (totalC > 0 ? 'ok' : 'error');
        map[cc] = {
          lastAt: startedAt, lastFinishedAt: finishedAt, lastStatus: status, status,
          saved: a.saved, changed: a.changed, empty: a.empty, merged: a.merged, failed: a.failed,
          error: a.error || ''
        };
      }
      s.settings.priceSyncByCountry = map;
    });
  } catch (err) {
    console.warn('[price-sync] 保存同步摘要失败：', err && err.message ? err.message : err);
  }
  priceSyncRunning = false;
  priceSyncProgress = Object.assign({}, priceSyncProgress, { running: false, stage: 'done', percent: 100, currentApp: '', finishedAt });
  if (summary.ok) console.log(`[price-sync] 同步完成（${countries.join('/')}）：收录 ${finals.saved} 条，调价 ${finals.changed} 条，暂无可售 ${finals.empty} 条，已合并 ${finals.merged} 条，失败 ${finals.failed} 条，耗时 ${Math.round(finals.durationMs / 1000)} 秒`);
  return finals;
}

function scheduleNextPriceSync() {
  if (PRICE_SYNC_DISABLED) return 0;
  if (priceSyncTimer) { clearTimeout(priceSyncTimer); priceSyncTimer = null; }
  const next = nextPriceSyncAt(Date.now());
  const delay = Math.max(1000, Math.min(next - Date.now(), 2147000000));
  priceSyncTimer = setTimeout(() => {
    priceSyncTimer = null;
    Promise.resolve(runPriceSync('schedule')).catch((err) => {
      console.warn('[price-sync] 定时同步异常：', err && err.message ? err.message : err);
    }).finally(() => { scheduleNextPriceSync(); });
  }, delay);
  if (priceSyncTimer.unref) priceSyncTimer.unref();
  return next;
}

/** 启动时调用：安排下一次每天 04:00 的检查；若从未同步/库为空/有已开放国家尚未同步过则立即补跑一轮 */
function initPriceScheduler() {
  if (PRICE_SYNC_DISABLED) {
    console.log('  平台原价同步:  已禁用（JM_PRICE_SYNC_DISABLED）');
    return;
  }
  const next = scheduleNextPriceSync();
  const last = (db.settings && db.settings.priceSync) || {};
  const otherActive = !priceSyncRunning && !!(last.running && Number(last.activeStartedAt) > 0 && Date.now() - Number(last.activeStartedAt) < PRICE_SYNC_STALE_MS);
  const stats = priceSyncCountryStats();
  const pendingCountries = enabledCountries().filter((cc) => !priceCountryLastAt(cc, stats));
  const due = !otherActive && (!Array.isArray(db.appPrices) || db.appPrices.length === 0 || !last.lastAt || (Date.now() - Number(last.lastAt) > PRICE_SYNC_INTERVAL_MS) || pendingCountries.length > 0);
  const pendingNote = pendingCountries.length ? '；未同步过的已开放国家：' + pendingCountries.join('/') : '';
  console.log(`  平台原价同步:  ${enabledCountries().join('/')} 全部平台，每天 04:00（北京时间）按国家轮换更新（每次最多 ${PRICE_SYNC_MAX_COUNTRIES_PER_RUN} 国，每国约 7 天一次），下次 ${new Date(next).toLocaleString('zh-CN', { hour12: false })}${otherActive ? '；检测到另一实例正在同步，本次跳过启动补跑' : (due ? '；当前启动将先执行一次同步' + pendingNote : '')}`);
  if (due) {
    setTimeout(() => {
      Promise.resolve(runPriceSync('startup')).catch((err) => {
        console.warn('[price-sync] 启动同步异常：', err && err.message ? err.message : err);
      });
    }, 2500);
  }
}

/** 锁号后用官方实时资费补齐记录里缺失的原价（getNumberList 延迟或尚未返回时兜底） */
async function seedPricingFromOfficial(rec, app, countryCode) {
  if (!rec || !pingmeConfigured()) return;
  const official = await getOfficialQuote(app || rec.app, countryCode || inferCountryCode(rec) || 'US');
  if (!official) return;
  mutate((s) => {
    const r = s.numbers.find((n) => n.id === rec.id);
    if (!r) return;
    let changed = false;
    if ((r.lockPriceUsd === undefined || r.lockPriceUsd === null) && official.firstUsd !== null) {
      r.lockPriceUsd = official.firstUsd; r.lockPriceText = '$' + official.firstUsd; changed = true;
    }
    if ((r.codeRateUsd === undefined || r.codeRateUsd === null) && official.smsUsd !== null) {
      r.codeRateUsd = official.smsUsd; r.codeRateText = '$' + official.smsUsd; changed = true;
    }
    if ((r.subRentUsd === undefined || r.subRentUsd === null) && official.subUsd !== null) {
      r.subRentUsd = official.subUsd; r.subRentText = '$' + official.subUsd; changed = true;
    }
    if (changed) r.pricingAt = Date.now();
  });
}

function handleBillingSummary(req, res) {
  const user = requireUser(req);
  const fees = displayFeesForUser(user.id);
  const gate = smsGate(user, fees.smsFen);
  sendJson(res, 200, {
    ok: true,
    balanceFen: Number(user.balanceFen || 0),
    balanceText: fenYuan(user.balanceFen),
    arrears: !!user.arrears,
    prices: {
      lockFen: 0, lockText: fenYuan(0),
      firstSmsFen: fees.firstSmsFen, firstSmsText: fenYuan(fees.firstSmsFen),
      subFen: fees.subFen, subText: fenYuan(fees.subFen),
      smsFen: fees.smsFen, smsText: fenYuan(fees.smsFen)
    },
    quota: { dailyLock: Number(db.settings.quotaDailyLock || 0), maxNumbers: Number(db.settings.quotaMaxNumbers || 0) },
    usage: { lockedToday: lockCountToday(user.id), activeNumbers: activeOwnerCount(user.id) },
    canReceiveSms: !gate.gated,
    smsFeeFen: fees.smsFen,
    usdRate: usdRate(),
    markups: { smsFen: Number(db.settings.priceSms || 0), subFen: Number(db.settings.priceSub || 0) }
  });
}
function handleLedger(req, res, url) {
  const user = requireUser(req);
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
  const list = db.ledger.filter((l) => l.userId === user.id && !isDeletedLedger(l)).slice()
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0) || String(b.id || '').localeCompare(String(a.id || '')))
    .slice(0, limit).map((l) => ({
      id: l.id, type: l.type, amountFen: l.amountFen, amountText: fenYuan(Math.abs(l.amountFen)),
      direction: l.amountFen >= 0 ? 'in' : 'out', balanceAfterFen: l.balanceAfterFen,
      ref: l.ref, note: l.note, createdAt: l.createdAt
    }));
  sendJson(res, 200, { ok: true, ledger: list });
}
function handleOrders(req, res) {
  const user = requireUser(req);
  const list = db.orders.filter((o) => o.userId === user.id && !isDeletedOrder(o)).slice()
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0) || String(b.id || '').localeCompare(String(a.id || '')))
    .map(decorateOrder);
  sendJson(res, 200, { ok: true, orders: list });
}
/* ------------------------------------------------------------------ *
 * 虚拟币收款（TRX / USDT-TRC20 / USDT-BEP20）
 * 汇率：币安实时 → 上次成功实时 → 后台手动兜底；金额：人民币分位随机 x.xx 防撞单
 * ------------------------------------------------------------------ */
const CRYPTO_METHODS = cryptoPay.METHOD_IDS;

function cryptoConfigRaw() {
  return (db.settings && db.settings.crypto && typeof db.settings.crypto === 'object') ? db.settings.crypto : {};
}

function cryptoLastRates() {
  const r = db.settings && db.settings.cryptoLastRates;
  return (r && typeof r === 'object') ? r : {};
}

function cryptoMethodCfg(id) {
  const meta = cryptoPay.methodMeta(id);
  const raw = cryptoConfigRaw()[id];
  const r = (raw && typeof raw === 'object') ? raw : {};
  const noFee = Boolean(meta && meta.noFee);
  return {
    enabled: Boolean(r.enabled),
    address: String(r.address || '').trim(),
    rateMode: String(r.rateMode || 'live').toLowerCase() === 'manual' ? 'manual' : 'live',
    manualRate: String(r.manualRate || '').trim(),
    // 网络手续费固定使用默认值：TRX 由波场从付款方钱包自动扣除（0），TRC20 / BEP20 由前端提币教程说明
    fee: noFee ? '0' : (meta ? meta.feeDefault : '0'),
    apiKey: String(r.apiKey || '').trim(),
    rpcUrl: String(r.rpcUrl || '').trim()
  };
}

function cryptoMethodReady(id) {
  const meta = cryptoPay.methodMeta(id);
  if (!meta) return false;
  const cfg = cryptoMethodCfg(id);
  return Boolean(cfg.enabled && meta.addressPattern.test(cfg.address));
}

function cryptoRateSourceLabel(src) {
  if (src === 'binance') return '币安实时汇率';
  if (src === 'last_binance') return '上次币安实时汇率';
  if (src === 'manual') return '管理员手动汇率';
  return '';
}

function persistCryptoLastRates(live) {
  if (!live || !(Number(live.usdtCny) > 0)) return;
  const cur = cryptoLastRates();
  const usdtCny = Number(live.usdtCny);
  const trxUsdt = Number(live.trxUsdt) > 0 ? Number(live.trxUsdt) : (Number(cur.trxUsdt) || 0);
  const trxCny = trxUsdt > 0 ? Math.round(trxUsdt * usdtCny * 1e8) / 1e8 : (Number(cur.trxCny) || 0);
  if (Number(cur.usdtCny) === usdtCny && Number(cur.trxUsdt) === trxUsdt && Number(cur.trxCny) === trxCny) return;
  try {
    mutate((s) => {
      s.settings.cryptoLastRates = { usdtCny, trxUsdt, trxCny, at: Number(live.at) || Date.now() };
    });
  } catch (err) {
    console.warn('[crypto] 保存最后汇率失败：', err && err.message ? err.message : err);
  }
}

function randomInt(n) {
  try { return crypto.randomInt(n); } catch { return Math.floor(Math.random() * n); }
}

/**
 * 生成订单的防撞单金额：先按汇率把用户充值金额换算成 2 位小数的币额（XX.XX），
 * 再在小数点后第 2 位随机加 0.01~0.09 个币（如 5.00 TRX → 5.07 TRX），换算回对应
 * 人民币参考金额并避开未完成订单已占用的金额；用户余额仍按订单原人民币金额入账。
 */
function allocateCryptoAmount(method, baseFen, rateCny, decimals) {
  const d = 2;
  const cutoff = Date.now() - 48 * 3600 * 1000;
  const active = (db.orders || []).filter((o) => o && !isDeletedOrder(o) && o.method === 'crypto' && o.cryptoMethod === method && o.status === 'pending' && Number(o.createdAt || 0) > cutoff);
  const usedCoin = new Set(active.map((o) => String(o.coinAmount || '')));
  const usedFen = new Set(active.map((o) => Number(o.payableFen || 0)));
  const baseCoin = cryptoPay.fiatFenToCoin(baseFen, rateCny, d);
  const baseUnits = cryptoPay.decToUnits(baseCoin || '', d);
  if (baseUnits === null || baseUnits <= 0n) return null;
  const tryOnce = (tailUnits) => {
    const coinAmount = cryptoPay.unitsToFixed(baseUnits + BigInt(tailUnits), d);
    const payableFen = cryptoPay.coinAmountToFiatFen(coinAmount, rateCny);
    if (payableFen === null || payableFen <= 0) return null;
    if (usedCoin.has(coinAmount) || usedFen.has(payableFen)) return null;
    return { payableFen, coinAmount };
  };
  for (let i = 0; i < 40; i++) { const r = tryOnce(1 + randomInt(9)); if (r) return r; }
  for (let i = 0; i < 60; i++) { const r = tryOnce(10 + randomInt(90)); if (r) return r; }
  for (let c = 100; c <= 999; c++) { const r = tryOnce(c); if (r) return r; }
  return null;
}

function cryptoOrderView(order) {
  if (!order || order.method !== 'crypto') return null;
  const meta = cryptoPay.methodMeta(order.cryptoMethod);
  if (!meta) return null;
  const payableFen = Number(order.payableFen || order.amountFen || 0);
  const coinAmount = String(order.coinAmount || '');
  const noFee = Boolean(meta.noFee);
  const feeCoin = noFee ? '0' : String(order.feeCoin === undefined || order.feeCoin === null ? meta.feeDefault : order.feeCoin);
  const sendAmount = noFee ? coinAmount : String(order.sendAmount || cryptoPay.addCoinAmount(coinAmount, feeCoin, 6));
  const rate = Number(order.rateCnyPerCoin || 0);
  return {
    method: order.cryptoMethod, id: order.cryptoMethod, coin: meta.coin, chain: meta.chain, chainLabel: meta.chainLabel,
    networkLabel: meta.networkLabel, networkLabelEn: meta.networkLabelEn || meta.networkLabel,
    nameZh: meta.nameZh, nameEn: meta.nameEn,
    address: String(order.address || ''),
    coinAmount, coinAmountText: cryptoPay.trimFixed(coinAmount, 2),
    feeCoin, feeCoinText: cryptoPay.trimFixed(feeCoin, 0),
    sendAmount, sendAmountText: cryptoPay.trimFixed(sendAmount, 2),
    payableFen, payableCnyText: fenYuan(payableFen),
    baseFen: Number(order.amountFen || 0), baseText: fenYuan(Number(order.amountFen || 0)),
    rateCnyPerCoin: rate, rateText: rate > 0 ? '1 ' + meta.coin + ' ≈ ¥' + rate.toFixed(4) : '',
    rateSource: String(order.rateSource || ''), rateSourceText: cryptoRateSourceLabel(order.rateSource),
    decimals: 6, createdAt: Number(order.createdAt || 0)
  };
}

function decorateOrder(o) {
  if (!o || typeof o !== 'object') return o;
  if (o.method !== 'crypto') return o;
  return Object.assign({}, o, { qrCode: o.address || o.qrCode || '', crypto: cryptoOrderView(o) });
}

function cryptoMethodStatus(id) {
  const meta = cryptoPay.methodMeta(id);
  const cfg = cryptoMethodCfg(id);
  return {
    id, nameZh: meta.nameZh, nameEn: meta.nameEn, coin: meta.coin, networkLabel: meta.networkLabel,
    address: cfg.address, addressHint: meta.addressHint,
    enabled: cfg.enabled, rateMode: cfg.rateMode, manualRate: cfg.manualRate,
    fee: cfg.fee, feeDefault: meta.feeDefault, noFee: Boolean(meta.noFee),
    apiKeySet: Boolean(cfg.apiKey), rpcUrl: cfg.rpcUrl,
    ready: cryptoMethodReady(id)
  };
}

/** 管理后台：虚拟币收款配置状态（不返回 API Key 明文） */
function adminCryptoStatus() {
  const methods = {};
  for (const id of CRYPTO_METHODS) methods[id] = cryptoMethodStatus(id);
  const last = cryptoLastRates();
  const ready = CRYPTO_METHODS.filter((id) => cryptoMethodReady(id));
  return {
    methods,
    lastRates: {
      usdtCny: Number(last.usdtCny) || 0, trxUsdt: Number(last.trxUsdt) || 0,
      trxCny: Number(last.trxCny) || 0, at: Number(last.at) || 0
    },
    readyMethods: ready, ready: ready.length > 0
  };
}

function normalizeCryptoInput(input) {
  if (!input || typeof input !== 'object') throw new ApiError(400, 'invalid_crypto', '虚拟币收款配置格式错误');
  const cur = cryptoConfigRaw();
  const next = {};
  for (const id of CRYPTO_METHODS) {
    const meta = cryptoPay.methodMeta(id);
    const oldRaw = cur[id] && typeof cur[id] === 'object' ? cur[id] : {};
    const m = Object.assign(cryptoMethodCfg(id), oldRaw);
    const raw = input[id] && typeof input[id] === 'object' ? input[id] : null;
    if (raw) {
      if (raw.enabled !== undefined) m.enabled = Boolean(raw.enabled);
      if (raw.address !== undefined) {
        const addr = String(raw.address || '').trim().slice(0, 100);
        if (addr && !meta.addressPattern.test(addr)) throw new ApiError(400, 'invalid_crypto_address', `${meta.nameZh} 收款地址格式不正确：${meta.addressHint}`);
        m.address = addr;
      }
      if (raw.rateMode !== undefined) m.rateMode = String(raw.rateMode).toLowerCase() === 'manual' ? 'manual' : 'live';
      if (raw.manualRate !== undefined) {
        const s = String(raw.manualRate || '').trim();
        if (s) {
          const norm = cryptoPay.normalizeDecimalString(s, { positive: true, max: 1000000 });
          if (norm === null) throw new ApiError(400, 'invalid_crypto_rate', `${meta.nameZh} 兜底汇率格式不正确（需为大于 0 的数字，例如 7.20）`);
          m.manualRate = norm;
        } else m.manualRate = '';
      }
      if (raw.apiKey !== undefined) {
        const k = String(raw.apiKey || '').trim().slice(0, 200);
        if (k) m.apiKey = k; // 留空表示保留已保存的 Key
      }
      if (raw.clearApiKey) m.apiKey = '';
      if (raw.rpcUrl !== undefined) {
        const u = String(raw.rpcUrl || '').trim().slice(0, 300);
        if (u && !/^https:\/\/[^\s]+$/i.test(u)) throw new ApiError(400, 'invalid_crypto_rpc', `${meta.nameZh} RPC 地址需以 https:// 开头`);
        m.rpcUrl = u;
      }
    }
    m.rateMode = m.rateMode === 'manual' ? 'manual' : 'live';
    m.fee = meta.noFee ? '0' : meta.feeDefault;
    // 兜底汇率留空时自动填入最后一次成功的实时汇率（1 币 = ? 元）
    if (!m.manualRate) {
      const last = cryptoLastRates();
      const auto = id === 'trx' ? Number(last.trxCny) : Number(last.usdtCny);
      if (auto > 0) m.manualRate = String(Math.round(auto * 10000) / 10000);
    }
    if (m.enabled && !m.address) throw new ApiError(400, 'invalid_crypto_address', `${meta.nameZh} 已启用但未填写收款地址`);
    if (m.rateMode === 'manual' && !m.manualRate) throw new ApiError(400, 'invalid_crypto_rate', `${meta.nameZh} 选择了手动汇率，请填写兜底汇率`);
    next[id] = {
      enabled: Boolean(m.enabled), address: String(m.address || ''),
      rateMode: m.rateMode, manualRate: String(m.manualRate || ''), fee: meta.noFee ? '0' : meta.feeDefault,
      apiKey: String(m.apiKey || ''), rpcUrl: String(m.rpcUrl || '')
    };
  }
  return next;
}

/** 虚拟币到账入账（与订单状态同一次 mutate，幂等；同一笔链上交易不能给多单入账） */
function settleCryptoOrder(order, result) {
  const txHash = String((result && result.txHash) || '').trim().slice(0, 128);
  if (!order || !txHash || isDeletedOrder(order)) return false;
  let done = false;
  mutate((s) => {
    const o = s.orders.find((x) => x.id === order.id);
    if (!o || isDeletedOrder(o) || o.status !== 'pending') return;
    const lower = txHash.toLowerCase();
    if (s.orders.some((x) => x && x.id !== o.id && x.status === 'paid' && x.method === 'crypto' && String(x.tradeNo || '').toLowerCase() === lower)) return;
    const u = s.users.find((x) => x.id === o.userId);
    if (!u) return;
    const next = Number(u.balanceFen || 0) + Number(o.amountFen);
    u.balanceFen = next;
    u.arrears = next < Number(s.settings.arrearsLimit || 0);
    o.status = 'paid'; o.paidAt = Date.now(); o.handledBy = 'crypto'; o.tradeNo = txHash;
    o.cryptoPaid = {
      txHash, chain: String((result && result.chain) || o.chain || ''),
      paidAmount: String((result && result.paidAmount) || o.coinAmount || ''), at: Date.now()
    };
    const meta = cryptoPay.methodMeta(o.cryptoMethod);
    s.ledger.push({
      id: 'l_' + rand(6), userId: u.id, type: 'recharge',
      amountFen: Number(o.amountFen), balanceAfterFen: next, ref: o.id,
      note: `${meta ? meta.nameZh : '虚拟币'}充值 ${txHash.slice(0, 20)}${txHash.length > 20 ? '…' : ''}`,
      createdAt: Date.now()
    });
    done = true;
  });
  if (done) {
    audit(order.userId, 'crypto_paid', `订单 ${order.id} ${order.cryptoMethod} 链上到账 ${fenYuan(order.amountFen)} tx=${txHash}`);
    sendRechargeNotify(order.id, '').catch((err) => console.error('[mail] 充值通知异常：', err && err.message ? err.message : err));
  }
  return done;
}

/** 立即校验一笔虚拟币订单是否到账（只读链上查询，命中则入账） */
async function checkCryptoOrderPaid(order) {
  if (!order || isDeletedOrder(order) || order.method !== 'crypto' || order.status !== 'pending') return { paid: Boolean(order && order.status === 'paid' && !isDeletedOrder(order)), error: '' };
  const cfg = cryptoMethodCfg(order.cryptoMethod);
  let res;
  try {
    res = await cryptoPay.verifyOrderPayment(order, cfg, db.orders);
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    console.warn('[crypto] 查单失败', order.id, order.cryptoMethod, msg);
    return { paid: false, error: msg };
  }
  if (res && res.paid) {
    const done = settleCryptoOrder(order, res);
    if (!done) console.warn('[crypto] 匹配到交易但入账未完成（订单已处理或交易号已被占用）', order.id, res.txHash);
    return { paid: true, txHash: res.txHash, settled: done, error: '' };
  }
  if (res && res.cryptoNextBlock && Number(res.cryptoNextBlock) !== Number(order.cryptoNextBlock)) {
    try {
      mutate((s) => {
        const o = s.orders.find((x) => x.id === order.id);
        if (o && o.status === 'pending') o.cryptoNextBlock = Number(res.cryptoNextBlock);
      });
    } catch (err) { /* 游标写入失败不影响下次扫描 */ }
  }
  return { paid: false, error: '' };
}

let cryptoPollerTimer = null;
let cryptoPolling = false;
async function pollCryptoOrders() {
  if (cryptoPolling) return;
  cryptoPolling = true;
  try {
    const now = Date.now();
    const list = (db.orders || []).filter((o) => o && !isDeletedOrder(o) && o.method === 'crypto' && o.status === 'pending' && now - Number(o.createdAt || 0) < 48 * 3600 * 1000).slice(-20);
    for (const o of list) {
      await checkCryptoOrderPaid(o);
    }
  } catch (err) {
    console.warn('[crypto] 轮询异常：', err && err.message ? err.message : err);
  } finally {
    cryptoPolling = false;
  }
}

function initCryptoPoller() {
  if (cryptoPollerTimer) return;
  cryptoPollerTimer = setInterval(() => { pollCryptoOrders().catch(() => {}); }, 15000);
  if (cryptoPollerTimer.unref) cryptoPollerTimer.unref();
}

async function handleAdminCryptoRate(req, res) {
  requireAdmin(req);
  let r;
  try { r = await cryptoPay.refreshLiveRates(); }
  catch (err) { throw new ApiError(502, 'crypto_rate_failed', '币安汇率获取失败：' + (err && err.message ? err.message : String(err))); }
  persistCryptoLastRates({ usdtCny: r.usdtCny, trxUsdt: r.trxUsdt || 0, at: r.fetchedAt });
  audit('', 'crypto_rate_refresh', `刷新币安汇率 USDT/CNY=${r.usdtCny}${r.trxCny ? ' TRX/CNY=' + r.trxCny : ''}`, req);
  sendJson(res, 200, { ok: true, rates: r, crypto: adminCryptoStatus() });
}

function isAlipaySignatureError(message) {
  return /invalid-signature|验签出错|签名.*不匹配/i.test(String(message || ''));
}
function friendlyAlipayError(err) {
  const msg = String((err && err.message) || err || '');
  if (isAlipaySignatureError(msg)) {
    return '支付宝验签失败：当前保存的应用私钥与支付宝开放平台登记的「应用公钥」不匹配，请管理员到后台「邮件与支付」核对密钥（可把后台显示的「由应用私钥推导出的应用公钥」上传到开放平台）';
  }
  return `支付宝下单失败：${msg}`;
}
async function handleCreateOrder(req, res) {
  const user = requireUser(req);
  const body = await readJsonBody(req);
  const amountFen = Math.round(Number(body.amountFen));
  if (!Number.isFinite(amountFen) || amountFen < 100 || amountFen > 10000000) {
    throw new ApiError(400, 'invalid_amount', '充值金额需在 ¥1.00 - ¥100,000.00 之间');
  }
  const rawMethod = String(body.method || '').trim().toLowerCase();
  const cryptoMethod = cryptoPay.isCryptoMethod(body.cryptoMethod) ? String(body.cryptoMethod) : (cryptoPay.isCryptoMethod(rawMethod) ? rawMethod : '');
  const method = cryptoMethod ? 'crypto' : (rawMethod === 'alipay' ? 'alipay' : '');
  if (!method) throw new ApiError(400, 'manual_recharge_disabled', '人工充值已下线，请选择支付宝或虚拟币支付');
  const wantQr = body.channel === 'qr';
  const orderId = 'o_' + rand(8);
  const subject = `JM 余额充值 ${orderId}`;
  let payUrl = '';
  let qrCode = '';
  let payChannel = 'page';
  let cryptoFields = null;
  if (method === 'crypto') {
    const meta = cryptoPay.methodMeta(cryptoMethod);
    if (!cryptoMethodReady(cryptoMethod)) {
      throw new ApiError(503, 'crypto_not_configured', `${meta.nameZh} 收款尚未开通，请选择其他支付方式`);
    }
    let rateRes;
    try {
      rateRes = await cryptoPay.resolveCoinRate(cryptoMethod, cryptoMethodCfg(cryptoMethod), cryptoLastRates(), {});
    } catch (err) {
      console.error('[crypto] 汇率获取失败：', err && err.message ? err.message : err);
      throw new ApiError(503, 'crypto_rate_unavailable', '实时汇率暂时不可用，请稍后再试或选择其他支付方式');
    }
    if (rateRes.live) persistCryptoLastRates(rateRes.live);
  const alloc = allocateCryptoAmount(cryptoMethod, amountFen, rateRes.coinCny, 2);
    if (!alloc) throw new ApiError(500, 'crypto_amount_failed', '无法生成本次应付金额，请稍后重试');
    const cfg = cryptoMethodCfg(cryptoMethod);
    const feeCoin = meta.noFee ? '0' : meta.feeDefault;
    const sendAmount = meta.noFee ? alloc.coinAmount : cryptoPay.addCoinAmount(alloc.coinAmount, feeCoin, 6);
    payChannel = 'crypto';
    qrCode = cfg.address;
    cryptoFields = {
      cryptoMethod, address: cfg.address, coin: meta.coin, chain: meta.chain,
      payableFen: alloc.payableFen, coinAmount: alloc.coinAmount,
      feeCoin, sendAmount,
      rateCnyPerCoin: Number(rateRes.coinCny), rateSource: rateRes.source,
      cryptoNextBlock: null, cryptoPaid: null
    };
  }
  if (method === 'alipay') {
    if (!alipay.configured()) {
      throw new ApiError(503, 'alipay_not_configured', '支付宝尚未开通：请管理员在后台「邮件与支付」填写商户参数并保存');
    }
    const ua = String(req.headers['user-agent'] || '');
    const mobile = /android|iphone|ipad|ipod|mobile|harmonyos|micromessenger/i.test(ua);
    try {
      if (wantQr) {
        let precreateOk = false;
        try {
          const result = await alipay.precreate({ outTradeNo: orderId, amountFen, subject });
          qrCode = String((result && result.qr_code) || '');
          if (qrCode) { precreateOk = true; payChannel = 'qr'; }
        } catch (err) {
          // 密钥/签名错误必须直接暴露，不能静默降级；其他（如未签约当面付）则改用网页支付链接生成二维码
          if (isAlipaySignatureError(err.message)) throw err;
          console.warn('[alipay] 当面付预下单不可用，改用网页支付链接生成二维码：', err.message);
        }
        // 统一使用手机网站支付（wap）收银台链接：电脑/手机浏览器均可打开；
        // 电脑网站支付（page.pay）需单独签约，未签约时会报 insufficient-isv-permissions。
        payUrl = alipay.buildWapPayUrl({ outTradeNo: orderId, amountFen, subject });
        if (!precreateOk) {
          qrCode = payUrl;
          payChannel = 'qr-url';
        }
      } else {
        payUrl = alipay.buildWapPayUrl({ outTradeNo: orderId, amountFen, subject });
      }
    } catch (err) {
      console.error('[alipay] 下单失败：', err.message);
      throw new ApiError(502, 'alipay_order_failed', friendlyAlipayError(err));
    }
  }
  const order = Object.assign({
    id: orderId, userId: user.id, amountFen,
    status: 'pending', method,
    remark: String(body.remark || '').slice(0, 120),
    createdAt: Date.now(), paidAt: 0, handledBy: '', tradeNo: '',
    qrCode: String(qrCode || '').slice(0, 4096),
    payUrl: String(payUrl || '').slice(0, 4096)
  }, cryptoFields || {});
  mutate((s) => { s.orders.push(order); });
  const methodLabel = method === 'crypto' ? `虚拟币-${cryptoMethod}` : method;
  audit(user.id, 'recharge_order', `创建充值订单 ${order.id} ${fenYuan(amountFen)}（${methodLabel}${cryptoFields ? ` 应付 ${fenYuan(cryptoFields.payableFen)} ≈ ${cryptoFields.coinAmount}` : ''}）`, req);
  sendJson(res, 201, { ok: true, order: decorateOrder(order), payUrl, qrCode, payChannel });
}

function handlePayMethods(req, res) {
  requireUser(req);
  sendJson(res, 200, {
    ok: true,
    methods: [
      { id: 'alipay', name: '支付宝', available: alipay.configured(), note: alipay.configured() ? '' : '尚未配置支付宝商户凭证' },
      ...CRYPTO_METHODS.filter((id) => cryptoMethodReady(id)).map((id) => {
        const meta = cryptoPay.methodMeta(id);
        const cfg = cryptoMethodCfg(id);
        const autoFee = Number(cfg.fee) > 0 ? ` · 提币另需网络手续费约 ${cfg.fee} ${meta.coin}` : '';
        return { id, name: meta.nameZh, available: true, note: `${meta.networkLabel} · 链上自动到账${autoFee}`, group: 'crypto' };
      })
    ],
    alipay: alipay.configStatus()
  });
}

/** 支付宝入账：订单状态与余额在同一把锁内完成，天然幂等 */
function settleAlipayOrder(order, tradeNo) {
  let done = false;
  mutate((s) => {
    const o = s.orders.find((x) => x.id === order.id);
    if (!o || isDeletedOrder(o) || o.status !== 'pending') return;
    const u = s.users.find((x) => x.id === o.userId);
    if (!u) return;
    const next = Number(u.balanceFen || 0) + Number(o.amountFen);
    u.balanceFen = next;
    // 欠费标记与欠费阈值一致：余额低于阈值才算欠费，充值到账后应解除停用
    u.arrears = next < Number(s.settings.arrearsLimit || 0);
    o.status = 'paid';
    o.paidAt = Date.now();
    o.handledBy = 'alipay';
    o.tradeNo = String(tradeNo || '').slice(0, 64);
    s.ledger.push({
      id: 'l_' + rand(6), userId: u.id, type: 'recharge',
      amountFen: Number(o.amountFen), balanceAfterFen: next,
      ref: o.id, note: `支付宝充值${o.tradeNo ? ' ' + o.tradeNo : ''}`, createdAt: Date.now()
    });
    done = true;
  });
  if (done) {
    audit(order.userId, 'alipay_paid', `订单 ${order.id} 支付宝到账 ${fenYuan(order.amountFen)}`);
    sendRechargeNotify(order.id, '支付宝').catch((err) => console.error('[mail] 充值通知异常：', err && err.message ? err.message : err));
  }
  return done;
}

async function handleOrderQuery(req, res, body) {
  const user = requireUser(req);
  const order = db.orders.find((o) => o.id === body.orderId && o.userId === user.id && !isDeletedOrder(o));
  if (!order) throw new ApiError(404, 'order_not_found', '订单不存在');
  if (order.method === 'crypto') {
    const r = await checkCryptoOrderPaid(order);
    const fresh = db.orders.find((o) => o.id === order.id) || order;
    sendJson(res, 200, {
      ok: true, paid: Boolean(r.paid || fresh.status === 'paid'),
      tradeStatus: fresh.status === 'paid' ? 'TRADE_SUCCESS' : 'WAIT_BUYER_PAY',
      order: decorateOrder(fresh), crypto: cryptoOrderView(fresh), error: r.error || ''
    });
    return;
  }
  if (order.method !== 'alipay') throw new ApiError(400, 'not_alipay_order', '该订单不是支付宝订单');
  if (!alipay.configured()) throw new ApiError(503, 'alipay_not_configured', '支付宝尚未配置');
  let result;
  try { result = await alipay.query(order.id); }
  catch (err) {
    if (isAlipaySignatureError(err.message)) throw new ApiError(502, 'alipay_query_failed', '支付宝验签失败：应用私钥与开放平台登记的应用公钥不匹配，请管理员在后台「邮件与支付」核对密钥');
    throw new ApiError(502, 'alipay_query_failed', `查单失败：${err.message}`);
  }
  const amountOk = Math.abs(Number(result.total_amount || 0) * 100 - Number(order.amountFen)) < 1;
  const paid = alipay.isPaid(result) && amountOk;
  if (paid) settleAlipayOrder(order, String(result.trade_no || ''));
  const fresh = db.orders.find((o) => o.id === order.id);
  sendJson(res, 200, { ok: true, paid, tradeStatus: result.trade_status || '', order: fresh });
}

/**
 * 删除未完成的充值订单（用户端/管理后台共用核心逻辑）。
 * 仅允许删除未到账订单；支付宝待支付订单先向官方查单，若已付款则立即入账并拒绝删除，
 * 未付款则尽力关闭支付宝交易后再从数据库移除（用户端与管理端看到的是同一条记录）。
 */
async function removeUnfinishedOrder(order) {
  if (!order) throw new ApiError(404, 'order_not_found', '订单不存在');
  if (order.status === 'paid') throw new ApiError(400, 'order_cannot_delete', '该订单已到账，无法删除');
  if (order.method === 'crypto' && order.status === 'pending') {
    const r = await checkCryptoOrderPaid(order);
    const fresh = db.orders.find((o) => o.id === order.id);
    if (r.paid || (fresh && fresh.status === 'paid')) {
      throw new ApiError(409, 'order_already_paid', '该虚拟币订单链上已到账，余额已自动入账，无需删除');
    }
    if (r.error && cryptoMethodReady(order.cryptoMethod)) {
      throw new ApiError(502, 'order_delete_failed', '暂时无法确认该虚拟币订单链上状态，请稍后再试');
    }
  }
  if (order.method === 'alipay' && order.status === 'pending' && alipay.configured()) {
    let result = null;
    try {
      result = await alipay.query(order.id);
    } catch (err) {
      const msg = String(err.message || '');
      if (!/TRADE_NOT_EXIST|交易不存在/i.test(msg)) {
        throw new ApiError(502, 'order_delete_failed', '暂时无法确认该支付宝订单状态，请稍后再试');
      }
    }
    if (result) {
      const amountOk = Math.abs(Number(result.total_amount || 0) * 100 - Number(order.amountFen)) < 1;
      if (alipay.isPaid(result) && amountOk) {
        settleAlipayOrder(order, String(result.trade_no || ''));
        throw new ApiError(409, 'order_already_paid', '该订单已支付，余额已自动到账，无需删除');
      }
      try { await alipay.close(order.id); } catch (_) { /* 订单未创建或已关闭，忽略 */ }
    }
  }
  const snap = { id: order.id, userId: order.userId, amountFen: order.amountFen, method: order.method };
  mutate((s) => { s.orders = s.orders.filter((o) => !(o.id === snap.id && o.userId === snap.userId)); });
  return snap;
}

/** 用户删除自己未完成的充值订单 */
async function handleDeleteOrder(req, res, body) {
  const user = requireUser(req);
  const order = db.orders.find((o) => o.id === String(body.orderId || '') && o.userId === user.id && !isDeletedOrder(o));
  if (!order) throw new ApiError(404, 'order_not_found', '订单不存在');
  const removed = await removeUnfinishedOrder(order);
  audit(user.id, 'recharge_order_delete', `删除未完成充值订单 ${removed.id} ${fenYuan(removed.amountFen)}（${removed.method}）`, req);
  sendJson(res, 200, { ok: true, deleted: removed.id });
}

/** 管理员删除未完成充值订单：删除的是同一条订单记录，用户端订单列表随即消失且无法再对该订单付款 */
/** 管理员删除充值订单（支持单条/批量，含已到账订单）：只做软删除（保留记录用于审计），不再展示且不计入任何收入统计；不改变用户余额与流水 */
async function adminDeleteOrders(rawIds, req) {
  const auth = requireAdmin(req);
  const actor = auth.email || 'admin-token';
  const list = Array.isArray(rawIds) ? rawIds : [rawIds];
  const ids = Array.from(new Set(list.map((x) => String(x || '').trim()).filter(Boolean)));
  if (!ids.length) throw new ApiError(400, 'order_ids_required', '请选择要删除的订单');
  if (ids.length > 500) throw new ApiError(400, 'too_many_orders', '单次最多删除 500 条订单');
  const deleted = [], skipped = [];
  for (const id of ids) {
    const order = db.orders.find((o) => o && o.id === id);
    if (!order || isDeletedOrder(order)) { skipped.push({ id, reason: '订单不存在或已删除' }); continue; }
    if (order.status === 'pending') {
      // 待处理订单删除前仍尽力确认支付状态，避免漏掉刚支付成功的订单（已到账后也允许管理员移除记录）
      if (order.method === 'crypto') {
        let r = { paid: false, error: '' };
        try { r = await checkCryptoOrderPaid(order); } catch (err) { r = { paid: false, error: err.message || '查询异常' }; }
        const fresh = db.orders.find((o) => o && o.id === id) || order;
        if (!(r.paid || fresh.status === 'paid') && r.error && cryptoMethodReady(order.cryptoMethod)) {
          skipped.push({ id, reason: '暂时无法确认链上状态，请稍后再试' });
          continue;
        }
      } else if (order.method === 'alipay' && alipay.configured()) {
        let result = null;
        try { result = await alipay.query(id); } catch (err) {
          const msg = String(err.message || '');
          if (!/TRADE_NOT_EXIST|交易不存在/i.test(msg)) { skipped.push({ id, reason: '暂时无法确认支付宝订单状态，请稍后再试' }); continue; }
        }
        if (result) {
          const amountOk = Math.abs(Number(result.total_amount || 0) * 100 - Number(order.amountFen)) < 1;
          if (alipay.isPaid(result) && amountOk) settleAlipayOrder(order, String(result.trade_no || ''));
          else { try { await alipay.close(id); } catch (_) { /* 订单未创建或已关闭，忽略 */ } }
        }
      }
    }
    const now = Date.now();
    let removed = null;
    mutate((s) => {
      const o = s.orders.find((x) => x && x.id === id);
      if (!o || isDeletedOrder(o)) return;
      o.deleted = true; o.deletedAt = now; o.deletedBy = actor;
      removed = { userId: o.userId, amountFen: o.amountFen, method: o.method, status: o.status };
    });
    if (!removed) { skipped.push({ id, reason: '订单不存在或已删除' }); continue; }
    audit(removed.userId, 'recharge_order_delete_admin', `管理员 ${actor} 删除充值订单 ${id} ${fenYuan(removed.amountFen)}（${removed.method}${removed.status === 'paid' ? '，已到账仅移除记录不计入收入' : ''}）`, req);
    deleted.push(id);
  }
  return { deleted, skipped };
}
async function handleAdminDeleteOrder(req, res, body) {
  const r = await adminDeleteOrders(body.orderId || [], req);
  if (!r.deleted.length) {
    const reason = (r.skipped[0] && r.skipped[0].reason) || '该订单无法删除';
    throw new ApiError(400, 'order_delete_failed', reason);
  }
  sendJson(res, 200, { ok: true, deleted: r.deleted[0], deletedIds: r.deleted, skipped: r.skipped });
}
async function handleAdminDeleteOrders(req, res, body) {
  const raw = Array.isArray(body.orderIds) ? body.orderIds : (Array.isArray(body.ids) ? body.ids : (body.orderId ? [body.orderId] : []));
  const r = await adminDeleteOrders(raw, req);
  sendJson(res, 200, { ok: true, deleted: r.deleted, deletedIds: r.deleted, deletedCount: r.deleted.length, skipped: r.skipped });
}
/** 管理员删除流水记录（支持单条/批量）：只做软删除，仅从对账明细/统计/导出中移除，不改变用户余额与短信扣费状态 */
async function handleAdminDeleteLedger(req, res, body) {
  const auth = requireAdmin(req);
  const actor = auth.email || 'admin-token';
  const raw = Array.isArray(body.ids) ? body.ids : (Array.isArray(body.ledgerIds) ? body.ledgerIds : (body.id ? [body.id] : []));
  const ids = Array.from(new Set(raw.map((x) => String(x || '').trim()).filter(Boolean)));
  if (!ids.length) throw new ApiError(400, 'ledger_ids_required', '请选择要删除的流水');
  if (ids.length > 500) throw new ApiError(400, 'too_many_ledger', '单次最多删除 500 条流水');
  const idSet = new Set(ids);
  const deleted = [];
  const now = Date.now();
  mutate((s) => {
    for (const l of s.ledger) {
      if (!l || !idSet.has(l.id) || isDeletedLedger(l)) continue;
      l.deleted = true; l.deletedAt = now; l.deletedBy = actor;
      deleted.push({ id: l.id, userId: l.userId, type: l.type, amountFen: l.amountFen });
    }
  });
  for (const d of deleted) {
    audit(d.userId, 'ledger_delete_admin', `管理员 ${actor} 删除流水 ${d.id}（${d.type} ${fenYuan(d.amountFen)}），仅从对账统计移除，不改变余额`, req);
  }
  const deletedIds = deleted.map((d) => d.id);
  const skipped = ids.filter((id) => !deletedIds.includes(id)).map((id) => ({ id, reason: '流水不存在或已删除' }));
  sendJson(res, 200, { ok: true, deleted: deletedIds, deletedCount: deletedIds.length, skipped });
}

/** 支付宝异步通知：必须用原始 body 验签，校验金额并二次查单后入账 */
async function handleAlipayNotify(req, res) {
  const raw = await readBody(req, MAX_CALLBACK_BODY);
  const parsed = alipay.parseNotify(raw);
  if (!parsed.ok) {
    console.error('[alipay] 通知验签失败：', parsed.error);
    return sendText(res, 200, 'failure');
  }
  const p = parsed.params;
  const order = db.orders.find((o) => o.id === p.out_trade_no && !isDeletedOrder(o));
  if (!order || order.method !== 'alipay') return sendText(res, 200, 'failure');
  if (order.status === 'paid') return sendText(res, 200, 'success');
  if (!alipay.isPaid(p)) return sendText(res, 200, 'success');
  if (Math.abs(Number(p.total_amount || 0) * 100 - Number(order.amountFen)) >= 1) {
    console.error('[alipay] 通知金额不匹配：', order.id, p.total_amount);
    return sendText(res, 200, 'failure');
  }
  try {
    const result = await alipay.query(order.id);
    const amountOk = Math.abs(Number(result.total_amount || 0) * 100 - Number(order.amountFen)) < 1;
    if (!alipay.isPaid(result) || !amountOk) return sendText(res, 200, 'failure');
    settleAlipayOrder(order, String(p.trade_no || result.trade_no || ''));
  } catch (err) {
    console.error('[alipay] 回调查单失败：', err.message);
    return sendText(res, 200, 'failure');
  }
  sendText(res, 200, 'success');
}

/** 同步返回页：仅展示结果，真正到账只认异步通知 / 主动查单 */
function handleAlipayReturn(req, res, url) {
  const params = Object.fromEntries(url.searchParams);
  const verified = alipay.configured() && params.sign ? alipay.verifySign(params, params.sign) : false;
  const order = verified ? db.orders.find((o) => o.id === params.out_trade_no) : null;
  const status = order ? order.status : 'unknown';
  const home = CONFIG.publicBaseUrl || '/';
  const html = [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>支付宝充值返回 - JM</title><style>',
    'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#130c05;color:#f7e8cf;font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif}',
    '.box{max-width:480px;padding:36px;border:1px solid rgba(224,170,90,.32);border-radius:18px;background:#1c1209;text-align:center}',
    'h1{font-size:20px;margin:0 0 12px}p{color:#c6ad8c;line-height:1.8;font-size:14px}',
    'a{display:inline-block;margin-top:18px;padding:10px 22px;border-radius:10px;background:#e0aa5a;color:#241506;text-decoration:none;font-weight:700}',
    '</style></head><body><div class="box"><h1>支付宝支付已提交</h1>',
    `<p>订单号：${escapeHtmlText(params.out_trade_no || '-')}<br>签名校验：${verified ? '通过' : '未通过（请以站内订单状态为准）'}<br>当前状态：${status === 'paid' ? '已到账' : '待确认'}</p>`,
    '<p>到账以支付宝异步通知或主动查单结果为准，刷新站内钱包页即可查看余额。</p>',
    `<a href="${escapeHtmlText(home)}">返回 JM 首页</a></div></body></html>`
  ].join('');
  sendText(res, 200, html, 'text/html; charset=utf-8');
}
function escapeHtmlText(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------------------------------------------ *
 * 管理员接口（管理员账号存数据库 jm_admins，兼容 ADMIN_TOKEN）
 * ------------------------------------------------------------------ */
function adminLoginConfigured() {
  return !!(CONFIG.adminLogin.email && CONFIG.adminLogin.salt && CONFIG.adminLogin.hash);
}
function adminAccountsCount() { return Array.isArray(db.admins) ? db.admins.length : 0; }
function adminAuthAvailable() { return !!CONFIG.adminToken || adminAccountsCount() > 0; }

/** 首次启动时把 .env 里的初始管理员写入数据库管理员表（仅当该邮箱不存在时） */
function ensureAdminSeed() {
  if (!adminLoginConfigured()) return;
  if (db.admins.some((a) => a.email === CONFIG.adminLogin.email)) return;
  const now = Date.now();
  mutate((s) => {
    if (s.admins.some((a) => a.email === CONFIG.adminLogin.email)) return;
    s.admins.push({
      id: 'adm_' + rand(6),
      email: CONFIG.adminLogin.email,
      passSalt: CONFIG.adminLogin.salt,
      passHash: CONFIG.adminLogin.hash,
      role: 'owner',
      status: 'active',
      createdAt: now, updatedAt: now, lastLoginAt: 0
    });
  });
  const created = db.admins.find((a) => a.email === CONFIG.adminLogin.email);
  if (created) audit(created.id, 'admin_seed', `从环境变量初始化管理员 ${created.email}`);
  console.log(`[admin] 已将初始管理员 ${CONFIG.adminLogin.email} 写入数据库管理员表 jm_admins`);
}
function adminSessionCookie(token, req, maxAgeSec) {
  const parts = [
    `${ADMIN_SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`
  ];
  if (isHttps(req) || CONFIG.publicBaseUrl.startsWith('https://')) parts.push('Secure');
  return parts.join('; ');
}
function publicAdmin(a, selfId) {
  return {
    id: a.id, email: a.email, role: a.role || 'admin', status: a.status || 'active',
    createdAt: a.createdAt || 0, updatedAt: a.updatedAt || 0, lastLoginAt: a.lastLoginAt || 0,
    self: !!selfId && a.id === selfId
  };
}
function getAdminSession(req) {
  const token = parseCookies(req)[ADMIN_SESSION_COOKIE];
  if (!token) return null;
  const key = sha(token);
  const rec = db.adminSessions[key];
  if (!rec || typeof rec.expiresAt !== 'number' || rec.expiresAt <= Date.now()) {
    if (rec) mutate((s) => { delete s.adminSessions[key]; });
    return null;
  }
  const admin = db.admins.find((a) => a.id === rec.adminId) || db.admins.find((a) => a.email === rec.email);
  if (!admin || admin.status !== 'active') {
    mutate((s) => { delete s.adminSessions[key]; });
    return null;
  }
  return { key, email: admin.email, adminId: admin.id, admin, expiresAt: rec.expiresAt };
}
function requireAdmin(req) {
  if (!adminAuthAvailable()) {
    throw new ApiError(503, 'admin_disabled', '管理接口未启用：请配置 ADMIN_TOKEN 或管理员账号');
  }
  const given = String(req.headers['x-admin-token'] || '');
  if (CONFIG.adminToken && given === CONFIG.adminToken) return { via: 'token' };
  const sess = getAdminSession(req);
  if (sess) return { via: 'session', email: sess.email, adminId: sess.adminId, admin: sess.admin, key: sess.key };
  throw new ApiError(401, 'unauthorized', '管理员未登录或口令不正确');
}
function requireAdminAccount(req) {
  const auth = requireAdmin(req);
  if (auth.via !== 'session') throw new ApiError(403, 'admin_session_required', '该操作需要管理员账号登录后执行');
  return auth;
}
function isAdminLoginBlocked(key) {
  const rec = adminLoginFailures.get(key);
  if (!rec) return false;
  if (rec.resetAt <= Date.now()) { adminLoginFailures.delete(key); return false; }
  return rec.count >= 8;
}
function recordAdminLoginFailure(key) {
  const now = Date.now();
  const rec = adminLoginFailures.get(key);
  if (!rec || rec.resetAt <= now) adminLoginFailures.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
  else rec.count += 1;
}
async function handleAdminLogin(req, res) {
  if (adminAccountsCount() === 0) {
    throw new ApiError(503, 'admin_disabled', '管理员账号尚未初始化：请在 .env 配置 ADMIN_LOGIN_EMAIL / SALT / HASH 后重启，系统会自动写入数据库管理员表');
  }
  const body = await readJsonBody(req);
  const email = normalizeEmail(body.email);
  const password = String(body.password || '');
  const key = `${clientIp(req)}|${email}`;
  if (isAdminLoginBlocked(key)) {
    throw new ApiError(429, 'too_many_attempts', '尝试次数过多，请 15 分钟后再试');
  }
  const admin = db.admins.find((a) => a.email === email) || null;
  const matched = !!admin && !!password && verifyPassword(password, admin.passSalt, admin.passHash);
  if (!matched) {
    recordAdminLoginFailure(key);
    throw new ApiError(401, 'unauthorized', '账号或密码不正确');
  }
  if (admin.status !== 'active') throw new ApiError(403, 'admin_suspended', '管理员账号已停用，请联系其他管理员');
  adminLoginFailures.delete(key);
  const token = rand(32);
  const tokenHash = sha(token);
  mutate((s) => {
    const now = Date.now();
    for (const [k, v] of Object.entries(s.adminSessions)) {
      if (!v || typeof v.expiresAt !== 'number' || v.expiresAt <= now) delete s.adminSessions[k];
    }
    s.adminSessions[tokenHash] = { adminId: admin.id, email: admin.email, expiresAt: now + ADMIN_SESSION_TTL_MS };
    const a = s.admins.find((x) => x.id === admin.id);
    if (a) { a.lastLoginAt = now; a.updatedAt = now; }
  });
  audit(admin.id, 'admin_login', `管理员 ${email} 登录`, req);
  const fresh = db.admins.find((a) => a.id === admin.id) || admin;
  sendJson(res, 200, { ok: true, email: admin.email, admin: publicAdmin(fresh, admin.id) }, {
    'Set-Cookie': adminSessionCookie(token, req, Math.floor(ADMIN_SESSION_TTL_MS / 1000))
  });
}
function handleAdminSession(req, res) {
  const s = getAdminSession(req);
  if (!s) throw new ApiError(401, 'unauthorized', '管理员未登录');
  sendJson(res, 200, { ok: true, email: s.email, admin: publicAdmin(s.admin, s.adminId) });
}
function handleAdminLogout(req, res) {
  const token = parseCookies(req)[ADMIN_SESSION_COOKIE];
  if (token) {
    const key = sha(token);
    if (db.adminSessions[key]) mutate((s) => { delete s.adminSessions[key]; });
  }
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': `${ADMIN_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
}
async function handleAdminChangePassword(req, res) {
  const auth = requireAdminAccount(req);
  const body = await readJsonBody(req);
  const current = String(body.currentPassword || '');
  const next = String(body.newPassword || '');
  if (!verifyPassword(current, auth.admin.passSalt, auth.admin.passHash)) {
    throw new ApiError(400, 'wrong_password', '当前密码不正确');
  }
  if (next.length < 8 || next.length > 128) throw new ApiError(400, 'invalid_password', '新密码长度需为 8-128 位');
  if (next === current) throw new ApiError(400, 'same_password', '新密码不能与当前密码相同');
  const salt = rand(16);
  const hash = hashPassword(next, salt);
  mutate((s) => {
    const a = s.admins.find((x) => x.id === auth.adminId);
    if (!a) throw new ApiError(404, 'admin_not_found', '管理员不存在');
    a.passSalt = salt;
    a.passHash = hash;
    a.updatedAt = Date.now();
    for (const [k, ses] of Object.entries(s.adminSessions)) {
      if ((ses.adminId === a.id || ses.email === a.email) && k !== auth.key) delete s.adminSessions[k];
    }
  });
  audit(auth.adminId, 'admin_password_change', '管理员修改自己的登录密码', req);
  sendJson(res, 200, { ok: true });
}
function handleAdminAdmins(req, res) {
  const auth = requireAdmin(req);
  const selfId = auth.adminId || '';
  sendJson(res, 200, { ok: true, admins: db.admins.map((a) => publicAdmin(a, selfId)) });
}
async function handleAdminCreateAdmin(req, res) {
  const auth = requireAdminAccount(req);
  const body = await readJsonBody(req);
  const email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'invalid_email', '请输入有效的邮箱地址');
  if (db.admins.some((a) => a.email === email)) throw new ApiError(409, 'admin_exists', '该邮箱已经是管理员');
  const password = String(body.password || rand(9));
  if (password.length < 8 || password.length > 128) throw new ApiError(400, 'invalid_password', '密码长度需为 8-128 位');
  const salt = rand(16);
  const now = Date.now();
  const admin = {
    id: 'adm_' + rand(6), email, passSalt: salt, passHash: hashPassword(password, salt),
    role: 'admin', status: 'active', createdAt: now, updatedAt: now, lastLoginAt: 0
  };
  mutate((s) => { s.admins.push(admin); });
  audit(auth.adminId, 'admin_create', `新增管理员 ${email}`, req);
  sendJson(res, 201, { ok: true, admin: publicAdmin(admin, auth.adminId), initialPassword: password });
}
async function handleAdminResetAdminPassword(req, res) {
  const auth = requireAdminAccount(req);
  const body = await readJsonBody(req);
  const target = db.admins.find((a) => a.id === body.adminId) ||
    db.admins.find((a) => a.email === normalizeEmail(body.email));
  if (!target) throw new ApiError(404, 'admin_not_found', '管理员不存在');
  const password = String(body.password || rand(9));
  if (password.length < 8 || password.length > 128) throw new ApiError(400, 'invalid_password', '密码长度需为 8-128 位');
  const salt = rand(16);
  const hash = hashPassword(password, salt);
  const isSelf = target.id === auth.adminId;
  mutate((s) => {
    const a = s.admins.find((x) => x.id === target.id);
    if (!a) throw new ApiError(404, 'admin_not_found', '管理员不存在');
    a.passSalt = salt;
    a.passHash = hash;
    a.updatedAt = Date.now();
    for (const [k, ses] of Object.entries(s.adminSessions)) {
      if ((ses.adminId === a.id || ses.email === a.email) && !(isSelf && k === auth.key)) delete s.adminSessions[k];
    }
  });
  audit(auth.adminId, 'admin_reset_password', `重置管理员 ${target.email} 的密码`, req);
  sendJson(res, 200, { ok: true, password });
}
async function handleAdminSetAdminStatus(req, res) {
  const auth = requireAdminAccount(req);
  const body = await readJsonBody(req);
  const target = db.admins.find((a) => a.id === body.adminId);
  if (!target) throw new ApiError(404, 'admin_not_found', '管理员不存在');
  if (target.id === auth.adminId) throw new ApiError(400, 'cannot_disable_self', '不能停用当前登录的管理员账号');
  const status = body.action === 'suspend' ? 'suspended' : 'active';
  if (status === 'suspended' && db.admins.filter((a) => (a.status || 'active') === 'active').length <= 1) {
    throw new ApiError(400, 'last_admin', '至少需要保留一个可用管理员');
  }
  mutate((s) => {
    const a = s.admins.find((x) => x.id === target.id);
    if (!a) return;
    a.status = status;
    a.updatedAt = Date.now();
    if (status === 'suspended') {
      for (const [k, ses] of Object.entries(s.adminSessions)) {
        if (ses.adminId === a.id || ses.email === a.email) delete s.adminSessions[k];
      }
    }
  });
  audit(auth.adminId, status === 'suspended' ? 'admin_suspend' : 'admin_activate', `${status === 'suspended' ? '停用' : '启用'}管理员 ${target.email}`, req);
  sendJson(res, 200, { ok: true });
}
function handleAdminOverview(req, res) {
  requireAdmin(req);
  const totalBalance = db.users.reduce((n, u) => n + Number(u.balanceFen || 0), 0);
  const paidOrders = db.orders.filter((o) => o && o.status === 'paid' && !isDeletedOrder(o));
  const totalRecharged = paidOrders.reduce((n, o) => n + o.amountFen, 0);
  const consumed = db.ledger.filter((l) => l && !isDeletedLedger(l) && l.amountFen < 0).reduce((n, l) => n + Math.abs(l.amountFen), 0);
  sendJson(res, 200, {
    ok: true,
    users: db.users.length,
    numbers: db.numbers.filter((n) => n.to === null).length,
    messages: db.messages.length,
    totalBalanceFen: totalBalance, totalBalanceText: fenYuan(totalBalance),
    totalRechargedFen: totalRecharged, totalRechargedText: fenYuan(totalRecharged),
    consumedFen: consumed, consumedText: fenYuan(consumed),
    pendingOrders: db.orders.filter((o) => o && o.status === 'pending' && !isDeletedOrder(o)).length,
    arrearsUsers: db.users.filter((u) => u.arrears).length,
    store: store.kind
  });
}
/* ------------------------------------------------------------------ *
 * 后台数据备份与恢复：导出/导入数据库内的全部业务数据与设置
 *  - 备份内容：用户、号码、短信、余额流水、充值订单、验证码记录、KYC、审计、
 *    访客、管理员账号、平台原价、调价记录、settings（资费/额度/邮件/支付宝/
 *    虚拟币/PingMe/平台备注与隐藏设置等所有后台配置）。
 *  - 不包含 sessions / adminSessions（临时登录态）：恢复时清空全部用户会话，
 *    后台只保留当前操作管理员的登录态，避免把旧会话写回数据库。
 * ------------------------------------------------------------------ */
const BACKUP_FORMAT = 'jm-admin-backup';
const BACKUP_VERSION = 1;
const BACKUP_COLLECTIONS = ['users', 'numbers', 'messages', 'ledger', 'orders', 'codeLog', 'kyc', 'audit', 'visitors', 'admins', 'appPrices', 'priceChanges'];
function adminBackupCounts(data) {
  const counts = {};
  for (const key of BACKUP_COLLECTIONS) counts[key] = Array.isArray(data && data[key]) ? data[key].length : 0;
  return counts;
}
function adminBackupFileName() {
  const d = new Date(Date.now() + ADMIN_TZ_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `jm-backup-${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}.json`;
}
function buildAdminBackup() {
  const data = {};
  for (const key of BACKUP_COLLECTIONS) data[key] = Array.isArray(db[key]) ? db[key] : [];
  data.settings = (db.settings && typeof db.settings === 'object' && !Array.isArray(db.settings)) ? db.settings : {};
  const doc = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    store: store.kind,
    counts: adminBackupCounts(data),
    data
  };
  return JSON.parse(JSON.stringify(doc));
}
/** GET /api/admin/backup：下载当前后台全量数据备份（需要管理员账号登录） */
function handleAdminBackupExport(req, res) {
  const auth = requireAdminAccount(req);
  const doc = buildAdminBackup();
  audit(auth.adminId, 'admin_backup', `导出后台数据备份（用户 ${doc.counts.users}、订单 ${doc.counts.orders}、流水 ${doc.counts.ledger}、号码 ${doc.counts.numbers}）`, req);
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="${adminBackupFileName()}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify(doc));
}
/** 校验备份文件结构与各集合记录（返回 data 引用） */
function validateAdminBackup(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ApiError(400, 'invalid_backup', '备份文件内容不是有效的备份数据');
  if (doc.format !== BACKUP_FORMAT) throw new ApiError(400, 'invalid_backup', '备份文件格式不匹配：不是本系统导出的备份文件');
  if (Number(doc.version) !== BACKUP_VERSION) throw new ApiError(400, 'invalid_backup', `不支持的备份版本：${String(doc.version || '未知')}`);
  const data = doc.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ApiError(400, 'invalid_backup', '备份文件缺少数据内容');
  for (const key of BACKUP_COLLECTIONS) {
    if (!Array.isArray(data[key])) throw new ApiError(400, 'invalid_backup', `备份文件缺少数据集合：${key}`);
    for (const item of data[key]) {
      if (!item || typeof item !== 'object' || Array.isArray(item) || item.id === undefined || item.id === null || String(item.id) === '') {
        throw new ApiError(400, 'invalid_backup', `备份文件中的 ${key} 记录格式不正确（缺少 id）`);
      }
    }
  }
  if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
    throw new ApiError(400, 'invalid_backup', '备份文件缺少设置内容（settings）');
  }
  return data;
}
/** POST /api/admin/restore：用备份文件覆盖当前全部后台数据（不可撤销） */
async function handleAdminRestore(req, res) {
  const auth = requireAdminAccount(req);
  const body = await readJsonBody(req, MAX_RESTORE_BODY);
  if (String(body.confirm || '') !== 'RESTORE') throw new ApiError(400, 'restore_confirm_required', '缺少恢复确认标记，请在后台确认后再恢复');
  const data = validateAdminBackup(body.backup);
  const snapshot = JSON.parse(JSON.stringify(data));
  const currentAdmin = auth.admin;
  const exportedAt = String((body.backup && body.backup.exportedAt) || '');
  let preservedAdmin = false;
  mutate((s) => {
    for (const key of BACKUP_COLLECTIONS) s[key] = snapshot[key];
    s.settings = snapshot.settings;
    // 恢复后所有前台用户会话失效；后台只保留当前正在操作的管理员的会话
    s.sessions = {};
    const currentSess = s.adminSessions && auth.key ? s.adminSessions[auth.key] : null;
    s.adminSessions = {};
    if (currentSess) s.adminSessions[auth.key] = currentSess;
    // 防止恢复旧备份后无法进入后台：备份里没有当前管理员或该账号已被停用时，保留/启用当前管理员账号
    const idx = s.admins.findIndex((a) => a && (a.id === currentAdmin.id || a.email === currentAdmin.email));
    if (idx === -1) {
      s.admins.push(Object.assign({}, currentAdmin));
      preservedAdmin = true;
    } else if (s.admins[idx].status !== 'active') {
      s.admins[idx].status = 'active';
      s.admins[idx].updatedAt = Date.now();
      preservedAdmin = true;
    }
  });
  const counts = adminBackupCounts(snapshot);
  audit(auth.adminId, 'admin_restore', `从备份恢复后台数据（备份时间 ${exportedAt || '未知'}；用户 ${counts.users}、订单 ${counts.orders}、流水 ${counts.ledger}、号码 ${counts.numbers}）`, req);
  sendJson(res, 200, {
    ok: true,
    restoredAt: new Date().toISOString(),
    exportedAt,
    counts,
    preservedAdmin,
    store: store.kind
  });
}
/** 把注册时间等字段统一成毫秒时间戳（用户 createdAt 可能是 ISO 字符串，订单/流水是数字） */
function adminSortTimeMs(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const t = Date.parse(String(v || ''));
  return Number.isFinite(t) ? t : 0;
}
const ADMIN_TZ_OFFSET_MS = 8 * 3600 * 1000;
/** 北京时间下某时间戳所在「日/月/年」的起始毫秒（unit: day | month | year） */
function adminPeriodStartMs(ts, unit) {
  const d = new Date((Number(ts) || Date.now()) + ADMIN_TZ_OFFSET_MS);
  let y = d.getUTCFullYear(), m = d.getUTCMonth(), day = 1;
  if (unit === 'day') day = d.getUTCDate();
  else if (unit === 'year') m = 0;
  return Date.UTC(y, m, day) - ADMIN_TZ_OFFSET_MS;
}
/** 解析后台日期筛选参数 YYYY-MM-DD（按北京时间计算，endOfDay=true 取当天 23:59:59.999） */
function parseAdminDateParam(text, endOfDay) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(text || '').trim());
  if (!m) return 0;
  const y = Number(m[1]), mo = Number(m[2]), day = Number(m[3]);
  if (!y || mo < 1 || mo > 12 || day < 1 || day > 31) return 0;
  const base = Date.UTC(y, mo - 1, day) - ADMIN_TZ_OFFSET_MS;
  return { start: base, end: base + 24 * 3600 * 1000 - 1 }[endOfDay ? 'end' : 'start'];
}
function isDeletedOrder(o) { return !!(o && (o.deleted === true || o.deletedAt)); }
function isDeletedLedger(l) { return !!(l && (l.deleted === true || l.deletedAt)); }
/** 后台订单/流水按用户搜索：返回匹配的 userId 集合（按邮箱、昵称、用户ID 模糊匹配，大小写不敏感）；空查询返回 null */
function adminUserMatchIds(raw) {
  const q = String(raw || '').trim().toLowerCase();
  if (!q) return null;
  const ids = new Set();
  for (const u of (db.users || [])) {
    if (!u) continue;
    if (String(u.id || '').toLowerCase().includes(q) || String(u.email || '').toLowerCase().includes(q) || String(u.nickname || '').toLowerCase().includes(q)) {
      ids.add(String(u.id));
    }
  }
  return ids;
}
/** 后台充值订单列表 + 日/月/年/总收入统计（已删除订单不参与统计，列表也不显示） */
function handleAdminOrdersList(req, res, url) {
  requireAdmin(req);
  const fromMs = parseAdminDateParam(url.searchParams.get('from'), false);
  const toMs = parseAdminDateParam(url.searchParams.get('to'), true);
  const userQuery = String(url.searchParams.get('user') || '').trim();
  const userMatched = adminUserMatchIds(userQuery);
  const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '200', 10) || 200));
  const now = Date.now();
  const live = db.orders.filter((o) => o && !isDeletedOrder(o));
  const timeOf = (o) => adminSortTimeMs(o.paidAt || o.createdAt);
  const maxTs = Number.MAX_SAFE_INTEGER;
  const sum = (a, b) => {
    let fen = 0, count = 0;
    for (const o of live) {
      if (o.status !== 'paid') continue;
      const t = timeOf(o);
      if (t < a || t > b) continue;
      fen += Number(o.amountFen || 0);
      count++;
    }
    return { fen, text: fenYuan(fen), count };
  };
  const stats = {
    today: sum(adminPeriodStartMs(now, 'day'), maxTs),
    month: sum(adminPeriodStartMs(now, 'month'), maxTs),
    year: sum(adminPeriodStartMs(now, 'year'), maxTs),
    total: sum(0, maxTs)
  };
  const filtered = live.filter((o) => {
    const t = timeOf(o);
    if (fromMs && t < fromMs) return false;
    if (toMs && t > toMs) return false;
    if (userMatched && !userMatched.has(String(o.userId || ''))) return false;
    return true;
  });
  // 当前筛选区间只统计区间内订单
  const rangeInFiltered = (() => {
    let fen = 0, count = 0;
    for (const o of filtered) {
      if (o.status !== 'paid') continue;
      const t = timeOf(o);
      if (fromMs && t < fromMs) continue;
      if (toMs && t > toMs) continue;
      fen += Number(o.amountFen || 0); count++;
    }
    return { fen, text: fenYuan(fen), count };
  })();
  stats.range = rangeInFiltered;
  stats.from = fromMs ? formatDateCN(fromMs) : '';
  stats.to = toMs ? formatDateCN(toMs) : '';
  stats.deletedExcluded = db.orders.filter(isDeletedOrder).length;
  stats.userQuery = userQuery;
  stats.userMatched = userMatched ? userMatched.size : 0;
  const list = filtered.slice()
    .sort((a, b) => adminSortTimeMs(b.createdAt) - adminSortTimeMs(a.createdAt) || String(b.id || '').localeCompare(String(a.id || '')))
    .slice(0, limit);
  sendJson(res, 200, { ok: true, orders: list.map(decorateOrder), stats, total: filtered.length });
}

/** 流水对账里一条扣费流水对应的 PingMe 原价成本（分）：短信按所属号码首条/后续原价、订阅按月租原价估算 */
function adminLedgerCostFen(row, ctx) {
  const type = String((row && row.type) || '');
  if (type !== 'sms' && type !== 'sub') return 0;
  const amount = Math.abs(Number(row.amountFen || 0));
  const cacheKey = type + '|' + String(row.userId || '') + '|' + String(row.ref || '') + '|' + String(row.note || '');
  if (ctx.cache.has(cacheKey)) return ctx.cache.get(cacheKey);
  let cost = 0;
  if (type === 'sms') {
    const msg = ctx.msgById.get(String(row.ref || ''));
    const rec = msg ? ownerNumberRecordForMessage(msg, row.userId) : null;
    if (rec) {
      const first = isFirstMessageForRecord(msg, rec);
      const usd = numberBaseUsd(rec, [first ? 'lockPriceUsd' : 'codeRateUsd'], first ? DEFAULT_FIRST_SMS_USD : DEFAULT_CODE_RATE_USD);
      cost = usdToFen(usd);
    } else {
      const markup = Math.max(0, Number((db.settings && db.settings.priceSms) || 0));
      cost = Math.max(0, amount - markup);
    }
  } else {
    const phone = normPhone(row.ref || '');
    const appFromNote = String(row.note || '').replace(/^订阅\s*/, '').trim().toLowerCase();
    const t = Number(row.createdAt || 0);
    const list = ctx.numsByOwnerPhone.get(String(row.userId || '') + '|' + phone) || [];
    let candidates = list.filter((n) => !appFromNote || String(n.app || '').toLowerCase() === appFromNote);
    if (!candidates.length) candidates = list;
    // 优先取扣费当时有效的号码记录（from <= t 且 to 为空或 t < to），否则取最近一条
    let rec = candidates.find((n) => Number(n.from || 0) <= t && (n.to === null || n.to === undefined || t < Number(n.to || 0)));
    if (!rec && candidates.length) rec = candidates.slice().sort((a, b) => Number(b.from || 0) - Number(a.from || 0))[0];
    if (rec) {
      const usd = numberBaseUsd(rec, ['subRentUsd', 'monthRentUsd'], DEFAULT_SUB_RENT_USD);
      cost = usdToFen(usd);
    } else {
      const markup = Math.max(0, Number((db.settings && db.settings.priceSub) || 0));
      cost = Math.max(0, amount - markup);
    }
  }
  ctx.cache.set(cacheKey, cost);
  return cost;
}
/** 后台流水对账列表 + 日/月/年/总 的 PingMe 原价成本、消费收入、网站收益与用户预存余额（预收款，不计入收益；已删除流水不计算） */
function handleAdminLedgerList(req, res, url) {
  requireAdmin(req);
  const fromMs = parseAdminDateParam(url.searchParams.get('from'), false);
  const toMs = parseAdminDateParam(url.searchParams.get('to'), true);
  const userQuery = String(url.searchParams.get('user') || '').trim();
  const userMatched = adminUserMatchIds(userQuery);
  const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '400', 10) || 400));
  const live = db.ledger.filter((l) => l && !isDeletedLedger(l));
  const ctx = { msgById: new Map(), numsByOwnerPhone: new Map(), cache: new Map() };
  for (const m of (db.messages || [])) if (m && m.id) ctx.msgById.set(String(m.id), m);
  for (const n of (db.numbers || [])) {
    if (!n) continue;
    const key = String(n.ownerId || '') + '|' + normPhone(n.phone);
    if (!ctx.numsByOwnerPhone.has(key)) ctx.numsByOwnerPhone.set(key, []);
    ctx.numsByOwnerPhone.get(key).push(n);
  }
  const now = Date.now();
  const maxTs = Number.MAX_SAFE_INTEGER;
  const agg = (a, b) => {
    let consumedFen = 0, costFen = 0, count = 0;
    for (const l of live) {
      const t = Number(l.createdAt || 0);
      if (t < a || t > b) continue;
      const type = String(l.type || '');
      if ((type !== 'sms' && type !== 'sub') || !(Number(l.amountFen) < 0)) continue;
      consumedFen += Math.abs(Number(l.amountFen) || 0);
      costFen += adminLedgerCostFen(l, ctx);
      count++;
    }
    const profitFen = consumedFen - costFen;
    return {
      consumedFen, consumedText: fenYuan(consumedFen),
      costFen, costText: fenYuan(costFen),
      profitFen, profitText: fenYuan(profitFen),
      count
    };
  };
  const stats = {
    today: agg(adminPeriodStartMs(now, 'day'), maxTs),
    month: agg(adminPeriodStartMs(now, 'month'), maxTs),
    year: agg(adminPeriodStartMs(now, 'year'), maxTs),
    total: agg(0, maxTs)
  };
  const filtered = live.filter((l) => {
    const t = Number(l.createdAt || 0);
    if (fromMs && t < fromMs) return false;
    if (toMs && t > toMs) return false;
    if (userMatched && !userMatched.has(String(l.userId || ''))) return false;
    return true;
  });
  const rangeStats = (() => {
    let consumedFen = 0, costFen = 0, count = 0;
    for (const l of filtered) {
      const t = Number(l.createdAt || 0);
      if (fromMs && t < fromMs) continue;
      if (toMs && t > toMs) continue;
      const type = String(l.type || '');
      if ((type !== 'sms' && type !== 'sub') || !(Number(l.amountFen) < 0)) continue;
      consumedFen += Math.abs(Number(l.amountFen) || 0);
      costFen += adminLedgerCostFen(l, ctx);
      count++;
    }
    const profitFen = consumedFen - costFen;
    return { consumedFen, consumedText: fenYuan(consumedFen), costFen, costText: fenYuan(costFen), profitFen, profitText: fenYuan(profitFen), count };
  })();
  stats.range = rangeStats;
  stats.from = fromMs ? formatDateCN(fromMs) : '';
  stats.to = toMs ? formatDateCN(toMs) : '';
  const userBalanceFen = db.users.reduce((n, u) => n + Number((u && u.balanceFen) || 0), 0);
  stats.userBalanceFen = userBalanceFen;
  stats.userBalanceText = fenYuan(userBalanceFen);
  stats.deletedExcluded = db.ledger.filter(isDeletedLedger).length;
  stats.userQuery = userQuery;
  stats.userMatched = userMatched ? userMatched.size : 0;
  const list = filtered.slice()
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0) || String(b.id || '').localeCompare(String(a.id || '')))
    .slice(0, limit);
  sendJson(res, 200, { ok: true, ledger: list, stats, total: filtered.length });
}
function handleAdminList(req, res, url, kind) {
  requireAdmin(req);
  let list = [];
  let extra = {};
  if (kind === 'users') {
    const all = (db.users || []).filter(Boolean);
    const balOf = (u) => Number((u && u.balanceFen) || 0);
    const filterRaw = String(url.searchParams.get('filter') || 'all').trim();
    let filter = filterRaw;
    if (['all', 'balance', 'zero', 'suspended'].indexOf(filter) === -1) filter = 'all';
    const counts = {
      all: all.length,
      balance: all.filter((u) => balOf(u) > 0).length,
      zero: all.filter((u) => balOf(u) <= 0).length,
      suspended: all.filter((u) => u.status === 'suspended').length
    };
    const picked = filter === 'balance' ? all.filter((u) => balOf(u) > 0)
      : filter === 'zero' ? all.filter((u) => balOf(u) <= 0)
      : filter === 'suspended' ? all.filter((u) => u.status === 'suspended')
      : all;
    const totalBalanceFen = all.reduce((n, u) => n + balOf(u), 0);
    const filteredBalanceFen = picked.reduce((n, u) => n + balOf(u), 0);
    extra = {
      total: all.length, filter, counts,
      totalBalanceFen, totalBalanceText: fenYuan(totalBalanceFen),
      filteredBalanceFen, filteredBalanceText: fenYuan(filteredBalanceFen)
    };
    list = picked.map((u) => {
      const p = userPresence(u.id);
      return Object.assign(publicUser(u), { activeNumbers: activeOwnerCount(u.id), online: p.online, lastSeenAt: p.lastSeenAt, lastSeenText: p.lastSeenText });
    }).sort((a, b) => adminSortTimeMs(b.createdAt) - adminSortTimeMs(a.createdAt));
  }
  else if (kind === 'orders') list = db.orders.filter((o) => o && !isDeletedOrder(o)).slice().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  else if (kind === 'ledger') list = db.ledger.filter((l) => l && !isDeletedLedger(l)).slice().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  else if (kind === 'audit') list = db.audit.filter(Boolean).slice().sort((a, b) => adminSortTimeMs(b.createdAt) - adminSortTimeMs(a.createdAt));
  const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10) || 100));
  sendJson(res, 200, Object.assign({ ok: true, [kind]: list.slice(0, limit) }, extra));
}
async function handleAdminOrder(req, res, body, action) {
  requireAdmin(req);
  const order = db.orders.find((o) => o.id === body.orderId && !isDeletedOrder(o));
  if (!order) throw new ApiError(404, 'order_not_found', '订单不存在');
  if (order.status !== 'pending') throw new ApiError(409, 'order_closed', '订单已处理');
  if (order.method === 'alipay') {
    throw new ApiError(409, 'alipay_order', '支付宝订单不能人工确认，请使用「支付宝查单」由官方网关确认到账');
  }
  if (order.method === 'crypto' && action === 'confirm') {
    // 人工确认前先查一次链上：命中则按链上交易入账（记录 txHash），未命中再由管理员人工确认
    const r = await checkCryptoOrderPaid(order);
    const fresh = db.orders.find((o) => o.id === order.id);
    if (fresh && fresh.status === 'paid') {
      audit(order.userId, 'order_confirm', `订单 ${order.id} 链上已到账${r.txHash ? ' tx=' + r.txHash : ''}`, req);
      sendJson(res, 200, { ok: true, paid: true, order: decorateOrder(fresh) });
      return;
    }
  }
  if (action === 'confirm') {
    credit(order.userId, order.amountFen, 'recharge', order.id, '管理员确认充值');
    mutate((s) => {
      const o = s.orders.find((x) => x.id === order.id);
      o.status = 'paid'; o.paidAt = Date.now(); o.handledBy = 'admin';
    });
    sendRechargeNotify(order.id, '管理员确认充值').catch((err) => console.error('[mail] 充值通知异常：', err && err.message ? err.message : err));
  } else {
    mutate((s) => {
      const o = s.orders.find((x) => x.id === order.id);
      o.status = 'rejected'; o.paidAt = Date.now(); o.handledBy = 'admin';
    });
  }
  audit(order.userId, 'order_' + action, `订单 ${order.id} ${action}`, req);
  sendJson(res, 200, { ok: true });
}
/** 后台删除用户：有持有中的号码或待处理充值订单时禁止删除；删除后历史订单/流水保留用于对账 */
function handleAdminUserDelete(req, res, body) {
  requireAdmin(req);
  const userId = String((body && body.userId) || '').trim();
  const user = db.users.find((u) => u && u.id === userId);
  if (!user) throw new ApiError(404, 'user_not_found', '用户不存在');
  const activeNumbers = activeOwnerCount(user.id);
  if (activeNumbers > 0) throw new ApiError(409, 'user_has_active_numbers', `该用户还有 ${activeNumbers} 个持有中的号码，请等待号码释放后再删除`);
  const pendingOrders = db.orders.filter((o) => o && o.userId === user.id && o.status === 'pending' && !isDeletedOrder(o)).length;
  if (pendingOrders > 0) throw new ApiError(409, 'user_has_pending_orders', `该用户还有 ${pendingOrders} 笔待处理充值订单，请先处理后再删除`);
  clearUserPresence(user.id);
  mutate((s) => {
    s.users = (s.users || []).filter((u) => u && u.id !== user.id);
    for (const [k, sess] of Object.entries(s.sessions || {})) if (sess && sess.userId === user.id) delete s.sessions[k];
  });
  audit(user.id, 'admin_delete_user', `管理员删除用户 ${user.email}（${user.id}），余额 ${fenYuan(Number(user.balanceFen || 0))} 一并清除；历史订单与流水保留`, req);
  sendJson(res, 200, { ok: true, deleted: user.id });
}
function handleAdminUser(req, res, body, action) {
  requireAdmin(req);
  const user = db.users.find((u) => u.id === body.userId);
  if (!user) throw new ApiError(404, 'user_not_found', '用户不存在');
  if (action === 'suspend' || action === 'activate') {
    mutate((s) => {
      const u = s.users.find((x) => x.id === user.id);
      u.status = action === 'suspend' ? 'suspended' : 'active';
    });
    if (action === 'suspend') clearUserPresence(user.id);
  } else if (action === 'adjust') {
    const delta = Math.round(Number(body.amountFen));
    if (!Number.isFinite(delta) || delta === 0) throw new ApiError(400, 'invalid_amount', '调整金额不能为 0');
    if (delta > 0) credit(user.id, delta, 'adjust', body.ref || 'admin', body.note || '管理员调整');
    else charge(user.id, 'adjust', -delta, body.ref || 'admin', body.note || '管理员调整');
  } else throw new ApiError(404, 'not_found', '操作不存在');
  audit(user.id, 'admin_' + action, String(body.note || ''), req);
  sendJson(res, 200, { ok: true });
}
function normalizeAlipayInput(input) {
  if (!input || typeof input !== 'object') throw new ApiError(400, 'invalid_alipay', '支付宝配置格式错误');
  const cur = (db.settings.alipay && typeof db.settings.alipay === 'object') ? db.settings.alipay : {};
  const next = Object.assign({}, cur);

  const cleanUrl = (value, label) => {
    const s = String(value || '').trim().slice(0, 500);
    if (!s) return '';
    let parsed;
    try { parsed = new URL(s); } catch { throw new ApiError(400, 'invalid_url', `${label}格式不正确，需以 http:// 或 https:// 开头`); }
    if (!/^https?:$/.test(parsed.protocol)) throw new ApiError(400, 'invalid_url', `${label}仅支持 http/https 地址`);
    return s;
  };

  if (input.appId !== undefined) {
    const v = String(input.appId || '').trim();
    if (v && !/^[0-9A-Za-z_-]{6,64}$/.test(v)) throw new ApiError(400, 'invalid_appid', '应用 APPID 格式不正确（应为支付宝开放平台的应用 ID）');
    if (v) next.appId = v;
    else delete next.appId;
  }
  if (input.sandbox !== undefined) next.sandbox = Boolean(input.sandbox);
  if (input.gateway !== undefined) {
    const v = cleanUrl(input.gateway, '自定义网关');
    if (v) next.gateway = v; else delete next.gateway;
  }
  if (input.notifyUrl !== undefined) {
    const v = cleanUrl(input.notifyUrl, '异步通知地址');
    if (v) next.notifyUrl = v; else delete next.notifyUrl;
  }
  if (input.returnUrl !== undefined) {
    const v = cleanUrl(input.returnUrl, '同步返回地址');
    if (v) next.returnUrl = v; else delete next.returnUrl;
  }
  if (input.sellerId !== undefined) {
    const v = String(input.sellerId || '').trim().slice(0, 64);
    if (v) next.sellerId = v; else delete next.sellerId;
  }
  if (input.privateKey) {
    const v = String(input.privateKey).trim().slice(0, 8192);
    try { alipay.validateKey(v, 'private'); }
    catch (err) { throw new ApiError(400, 'invalid_private_key', `应用私钥无法解析：${err.message}`); }
    next.privateKey = v;
  }
  if (input.publicKey) {
    const v = String(input.publicKey).trim().slice(0, 8192);
    try { alipay.validateKey(v, 'public'); }
    catch (err) { throw new ApiError(400, 'invalid_public_key', `支付宝公钥无法解析：${err.message}`); }
    next.publicKey = v;
  }
  if (input.clearPrivateKey) delete next.privateKey;
  if (input.clearPublicKey) delete next.publicKey;
  return next;
}

function normalizeMailInput(input) {
  if (!input || typeof input !== 'object') throw new ApiError(400, 'invalid_mail', '邮件配置格式错误');
  const cur = (db.settings.mail && typeof db.settings.mail === 'object') ? db.settings.mail : {};
  const next = Object.assign({}, cur);
  const cleanUrl = (value, label) => {
    const s = String(value || '').trim().slice(0, 500);
    if (!s) return '';
    let parsed;
    try { parsed = new URL(s); } catch { throw new ApiError(400, 'invalid_url', `${label}格式不正确，需以 http:// 或 https:// 开头`); }
    if (!/^https?:$/.test(parsed.protocol)) throw new ApiError(400, 'invalid_url', `${label}仅支持 http/https 地址`);
    return s;
  };

  if (input.driver !== undefined) {
    const v = String(input.driver || '').trim().toLowerCase();
    if (!['console', 'smtp', 'webhook', 'resend'].includes(v)) throw new ApiError(400, 'invalid_driver', '邮件通道只支持 console / smtp / webhook / resend');
    next.driver = v;
  }
  if (input.from !== undefined) {
    const v = String(input.from || '').trim().slice(0, 200);
    if (v && !/^[^\s@<>]+@[^\s@<>]+$/.test((v.match(/<([^>]+)>/) || [null, v])[1])) {
      throw new ApiError(400, 'invalid_from', '发件人格式不正确，例如：JM <no-reply@example.com>');
    }
    if (v) next.from = v; else delete next.from;
  }
  if (input.smtpHost !== undefined) {
    const v = String(input.smtpHost || '').trim().slice(0, 200);
    if (v && /\s/.test(v)) throw new ApiError(400, 'invalid_smtp_host', 'SMTP 服务器地址不能包含空格');
    if (v) next.smtpHost = v; else delete next.smtpHost;
  }
  if (input.smtpPort !== undefined) {
    if (input.smtpPort === '' || input.smtpPort === null) delete next.smtpPort;
    else {
      const v = Math.round(Number(input.smtpPort));
      if (!Number.isFinite(v) || v < 1 || v > 65535) throw new ApiError(400, 'invalid_smtp_port', 'SMTP 端口需为 1-65535');
      next.smtpPort = v;
    }
  }
  if (input.smtpSecure !== undefined) next.smtpSecure = Boolean(input.smtpSecure);
  if (input.smtpUser !== undefined) {
    const v = String(input.smtpUser || '').trim().slice(0, 200);
    if (v) next.smtpUser = v; else delete next.smtpUser;
  }
  if (input.smtpPass) next.smtpPass = String(input.smtpPass).trim().slice(0, 500);
  if (input.clearSmtpPass) delete next.smtpPass;
  if (input.webhookUrl !== undefined) {
    const v = cleanUrl(input.webhookUrl, 'Webhook 地址');
    if (v) next.webhookUrl = v; else delete next.webhookUrl;
  }
  if (input.webhookToken) next.webhookToken = String(input.webhookToken).trim().slice(0, 500);
  if (input.clearWebhookToken) delete next.webhookToken;
  if (input.resendApiKey) {
    const v = String(input.resendApiKey).trim().slice(0, 300);
    if (v && !/^re_/.test(v)) throw new ApiError(400, 'invalid_resend_key', 'Resend API Key 格式不正确（应以 re_ 开头）');
    if (v) next.resendApiKey = v;
  }
  if (input.clearResendApiKey) delete next.resendApiKey;
  if (input.notifyEmail !== undefined) {
    const raw = String(input.notifyEmail || '').trim();
    if (raw) {
      const list = raw.split(/[,;，；\s]+/).map(normalizeEmail).filter(Boolean);
      if (!list.length || list.length > 5 || list.some((e) => !EMAIL_RE.test(e) || e.length > 254)) {
        throw new ApiError(400, 'invalid_notify_email', '充值通知邮箱格式不正确，可填多个并用逗号分隔（最多 5 个）');
      }
      next.notifyEmail = Array.from(new Set(list)).join(', ');
    } else delete next.notifyEmail;
  }
  if (input.notifyRecharge !== undefined) next.notifyRecharge = Boolean(input.notifyRecharge);
  if (input.notifyViaSmtp !== undefined) next.notifyViaSmtp = Boolean(input.notifyViaSmtp);
  // QQ/163 等邮箱服务商要求信封发件人（MAIL FROM）与登录账号一致，保存前拦截并给出明确提示
  const mailHost = String(next.smtpHost || '').toLowerCase();
  const strictHosts = ['qq.com', 'foxmail.com', '163.com', '126.com', 'yeah.net', 'sina.com', 'sina.cn', 'sohu.com', 'aliyun.com', 'gmail.com'];
  if (next.driver === 'smtp' && next.smtpUser && next.from && strictHosts.some((h) => mailHost === h || mailHost.endsWith('.' + h))) {
    const fromAddr = String((String(next.from).match(/<([^>]+)>/) || [null, next.from])[1]).trim().toLowerCase();
    const smtpUser = String(next.smtpUser).trim().toLowerCase();
    if (fromAddr !== smtpUser) {
      throw new ApiError(400, 'from_must_match_smtp_user', `发件人邮箱（${fromAddr}）与 SMTP 账号（${smtpUser}）不一致：${mailHost} 要求两者相同，否则会拒信。请把「发件人」改成 JM <${smtpUser}>，或留空自动使用 SMTP 账号`);
    }
  }
  // Resend：必须配置 API Key，且发件人必须是 Resend 已验证域名的邮箱（公共邮箱域名无法通过验证）
  if (next.driver === 'resend') {
    const hasKey = Boolean((next.resendApiKey && String(next.resendApiKey).trim()) || String(process.env.RESEND_API_KEY || '').trim());
    if (!hasKey) throw new ApiError(400, 'resend_key_required', '选择 Resend 通道时必须填写 Resend API Key（在 resend.com → API Keys 创建）');
    const fromAddr = String((String(next.from || '').match(/<([^>]+)>/) || [null, next.from || ''])[1] || '').trim().toLowerCase();
    if (!fromAddr) throw new ApiError(400, 'resend_from_required', '选择 Resend 通道时必须填写发件人（使用 Resend 已验证域名，例如 JM <no-reply@911f.top>）');
    if (/@(qq|foxmail|163|126|yeah|sina|sohu|gmail|outlook|hotmail|live|icloud)\./.test(fromAddr)) {
      throw new ApiError(400, 'resend_from_domain', `Resend 发件人必须使用已验证的域名邮箱（例如 JM <no-reply@911f.top>），不能使用公共邮箱域名 ${fromAddr.split('@')[1]}；请先在 resend.com/domains 验证域名`);
    }
  }
  return next;
}

function handleAdminSettings(req, res, body) {
  requireAdmin(req);
  const allowed = ['priceLock', 'priceSub', 'priceSms', 'quotaDailyLock', 'quotaMaxNumbers', 'arrearsLimit'];
  const patch = {};
  for (const k of allowed) {
    if (body[k] !== undefined) {
      const v = Math.round(Number(body[k]));
      if (!Number.isFinite(v) || v < 0 || v > 100000000) throw new ApiError(400, 'invalid_value', `${k} 数值不合法`);
      patch[k] = v;
    }
  }
  if (body.usdRate !== undefined) {
    const r = Number(body.usdRate);
    if (!Number.isFinite(r) || r <= 0 || r > 1000) throw new ApiError(400, 'invalid_value', 'usdRate 美元汇率不合法（需为 0~1000 之间的正数）');
    patch.usdRate = Math.round(r * 10000) / 10000;
  }
  let alipayNext = null;
  if (body.alipay !== undefined) alipayNext = normalizeAlipayInput(body.alipay);
  let mailNext = null;
  if (body.mail !== undefined) mailNext = normalizeMailInput(body.mail);
  let cryptoNext = null;
  if (body.crypto !== undefined) cryptoNext = normalizeCryptoInput(body.crypto);
  mutate((s) => {
    s.settings = Object.assign(s.settings, patch);
    if (alipayNext) {
      // 未填写回调地址时，按当前后台访问域名自动生成，保证异步通知可用
      const origin = CONFIG.publicBaseUrl || requestOrigin(req);
      if (!alipayNext.notifyUrl && origin) alipayNext.notifyUrl = origin + '/api/alipay/notify';
      if (!alipayNext.returnUrl && origin) alipayNext.returnUrl = origin + '/api/alipay/return';
      s.settings.alipay = alipayNext;
    }
    if (mailNext) s.settings.mail = mailNext;
    if (cryptoNext) s.settings.crypto = cryptoNext;
  });
  if (alipayNext) audit('', 'alipay_config', '更新支付宝商户配置（存数据库 jm_settings）', req);
  if (mailNext) audit('', 'mail_config', `更新邮件通道配置为 ${mailNext.driver || '未指定'}（存数据库 jm_settings）`, req);
  if (cryptoNext) {
    const on = CRYPTO_METHODS.filter((id) => cryptoNext[id] && cryptoNext[id].enabled);
    audit('', 'crypto_config', `更新虚拟币收款配置（已启用：${on.length ? on.join('、') : '无'}）`, req);
  } else if (body.cryptoRateFill !== undefined) {
    // 仅把最后一次成功的实时汇率填入兜底汇率字段（未启用/未配置字段时使用）
    const filled = normalizeCryptoInput({});
    mutate((s) => { s.settings.crypto = filled; });
    audit('', 'crypto_config', '按最后一次币安实时汇率自动填入兜底汇率', req);
  }
  sendJson(res, 200, { ok: true, settings: publicSettings(db.settings), alipay: adminAlipayStatus(), mail: mailConfigStatus(), crypto: adminCryptoStatus(), pingmeCallback: adminPingmeCallbackStatus(req) });
}

/** 前台/接口可见的设置（剔除支付、邮件密钥等敏感字段） */
function publicSettings(settings) {
  const s = Object.assign({}, settings);
  delete s.alipay;
  delete s.mail;
  delete s.crypto;
  delete s.cryptoLastRates;
  delete s.pingmeCallback;
  delete s.pingmeWeb;
  return s;
}

function requestOrigin(req) {
  if (!req) return '';
  const host = String((CONFIG.trustProxy && req.headers['x-forwarded-host']) || req.headers.host || '').split(',')[0].trim();
  if (!host) return '';
  const proto = CONFIG.trustProxy ? String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() : '';
  return `${proto === 'https' ? 'https' : 'http'}://${host}`;
}

/** 管理后台专用支付宝状态：包含完整 APPID（非敏感）与保存来源，但绝不返回明文密钥 */
function adminAlipayStatus() {
  const st = alipay.configStatus();
  const c = alipay.getConfig();
  const saved = (db.settings && db.settings.alipay && typeof db.settings.alipay === 'object') ? db.settings.alipay : {};
  return Object.assign({}, st, {
    appIdFull: c.appId,
    gateway: c.gateway,
    sandbox: Boolean(c.sandbox),
    savedInDatabase: Boolean(saved && (saved.appId || saved.privateKey || saved.publicKey)),
    privateKeyFromDb: Boolean(saved.privateKey),
    publicKeyFromDb: Boolean(saved.publicKey),
    derivedPublicKey: alipay.derivedPublicKey()
  });
}
/**
 * 管理端：实际调用一次支付宝网关做签名诊断（用不存在的订单号查单，不会产生任何交易）。
 * 若返回「交易不存在」说明 APPID 与签名已被支付宝接受；若返回 invalid-signature 说明
 * 本地保存的应用私钥与开放平台上登记的应用公钥不配对。
 */
async function handleAdminAlipayTest(req, res) {
  requireAdmin(req);
  if (!alipay.configured()) throw new ApiError(503, 'alipay_not_configured', '支付宝商户参数不完整，请先填写 APPID、应用私钥与支付宝公钥并保存');
  const derived = alipay.derivedPublicKey();
  let result;
  try {
    result = await alipay.query('JM_VERIFY_' + Date.now());
    result = { valid: true, code: 'ok', message: '签名校验通过：支付宝已接受当前 APPID 与签名', detail: '' };
  } catch (err) {
    const msg = String(err.message || '');
    if (/TRADE_NOT_EXIST/i.test(msg)) {
      result = { valid: true, code: 'ok', message: '连接与签名校验通过：支付宝已识别当前 APPID 与签名（测试订单不存在属正常现象）', detail: msg };
    } else if (isAlipaySignatureError(msg) || /40002/.test(msg)) {
      result = {
        valid: false, code: 'key_mismatch',
        message: '验签失败：当前保存的「应用私钥」与支付宝开放平台上该应用登记的「应用公钥」不是同一对。请把下方「由应用私钥推导出的应用公钥」上传到支付宝开放平台（或改填与平台一致的应用私钥），保存后重新测试。',
        detail: msg
      };
    } else {
      result = { valid: false, code: 'alipay_error', message: `支付宝返回错误：${msg}`, detail: msg };
    }
  }
  sendJson(res, 200, {
    ok: true,
    valid: !!result.valid,
    code: result.code,
    message: result.message,
    detail: String(result.detail || '').slice(0, 500),
    derivedPublicKey: derived,
    appId: alipay.getConfig().appId,
    gateway: alipay.getConfig().gateway
  });
}
/* -------- 管理端：账号 / 邮件 / 支付配置 / 支付宝查单 -------- */
function mailConfigStatus() {
  const st = mailer.configStatus();
  const saved = (db.settings && db.settings.mail && typeof db.settings.mail === 'object') ? db.settings.mail : {};
  return Object.assign({}, st, {
    savedInDatabase: Boolean(saved && (saved.driver || saved.smtpHost || saved.webhookUrl || saved.from)),
    smtpPassFromDb: Boolean(saved.smtpPass),
    webhookTokenFromDb: Boolean(saved.webhookToken),
    resendKeyFromDb: Boolean(saved.resendApiKey),
    notifyRecharge: saved.notifyRecharge !== false,
    notifyViaSmtp: saved.notifyViaSmtp === true,
    notifySmtpConfigured: mailer.smtpReady(),
    notifyEmail: String(saved.notifyEmail || ''),
    notifyTo: rechargeNotifyRecipients().join(', ')
  });
}

/** 充值成功通知邮件的收件人：后台配置的通知邮箱，留空时回退到管理员登录邮箱 */
function rechargeNotifyRecipients() {
  const m = (db.settings && db.settings.mail && typeof db.settings.mail === 'object') ? db.settings.mail : {};
  if (m.notifyRecharge === false) return [];
  let list = [];
  const raw = String(m.notifyEmail || '').trim();
  if (raw) list = raw.split(/[,;，；\s]+/).map(normalizeEmail).filter(Boolean);
  if (!list.length) {
    const admins = Array.isArray(db.admins) ? db.admins : [];
    const owner = admins.find((a) => a && a.status === 'active' && a.email) || admins.find((a) => a && a.email);
    const fallback = normalizeEmail(CONFIG.adminLogin.email) || normalizeEmail(owner && owner.email);
    if (fallback) list = [fallback];
  }
  return Array.from(new Set(list.filter((e) => EMAIL_RE.test(e)))).slice(0, 5);
}

/** 用户充值/订单到账成功后，异步发邮件通知管理员（失败只记日志，不影响入账） */
async function sendRechargeNotify(orderId, channelLabel) {
  const to = rechargeNotifyRecipients();
  if (!to.length) return;
  const order = (db.orders || []).find((o) => o.id === orderId);
  if (!order || isDeletedOrder(order) || order.status !== 'paid') return;
  const user = (db.users || []).find((u) => u.id === order.userId);
  const userEmail = user ? user.email : (order.userId || '未知用户');
  const amountText = fenYuan(order.amountFen);
  let methodText = String(channelLabel || '');
  if (!methodText) {
    if (order.method === 'alipay') methodText = '支付宝';
    else if (order.method === 'crypto') {
      const meta = cryptoPay.methodMeta(order.cryptoMethod);
      methodText = meta ? meta.nameZh : '虚拟币';
    } else methodText = order.method || '未知方式';
  }
  const tx = String(order.tradeNo || (order.cryptoPaid && order.cryptoPaid.txHash) || '').trim();
  const paidAt = Number(order.paidAt || Date.now());
  const timeText = formatDateTimeCN(paidAt) || new Date(paidAt).toISOString();
  const balanceText = user ? fenYuan(user.balanceFen) : '未知';
  const base = String(CONFIG.publicBaseUrl || '').replace(/\/+$/, '');
  const adminUrl = base ? `${base}/admin` : '';
  const subject = `【JM】用户充值成功 ${amountText} - ${userEmail}`;
  const lines = [
    `用户：${userEmail}`,
    `充值金额：${amountText}`,
    `支付方式：${methodText}`,
    `订单号：${order.id}`,
    tx ? `交易号：${tx}` : '',
    `到账后余额：${balanceText}`,
    `到账时间：${timeText}（北京时间）`,
    adminUrl ? `管理后台：${adminUrl}` : ''
  ].filter(Boolean);
  const esc = (s) => escapeHtmlText(s);
  const html = `<div style="font-family:sans-serif;line-height:1.8;color:#222">` +
    `<h2 style="margin:0 0 12px">用户充值成功</h2>` +
    `<p style="margin:0 0 14px"><b style="font-size:22px;color:#c0392b">+${esc(amountText)}</b>　${esc(methodText)}</p>` +
    `<table style="border-collapse:collapse;font-size:14px">` +
    `<tr><td style="padding:4px 12px 4px 0;color:#666">用户邮箱</td><td><b>${esc(userEmail)}</b></td></tr>` +
    `<tr><td style="padding:4px 12px 4px 0;color:#666">订单号</td><td>${esc(order.id)}</td></tr>` +
    (tx ? `<tr><td style="padding:4px 12px 4px 0;color:#666">交易号</td><td>${esc(tx)}</td></tr>` : '') +
    `<tr><td style="padding:4px 12px 4px 0;color:#666">到账后余额</td><td>${esc(balanceText)}</td></tr>` +
    `<tr><td style="padding:4px 12px 4px 0;color:#666">到账时间</td><td>${esc(timeText)}（北京时间）</td></tr>` +
    `</table>` +
    (adminUrl ? `<p style="margin-top:16px"><a href="${esc(adminUrl)}">打开管理后台</a></p>` : '') +
    `<p style="color:#999;font-size:12px">此邮件由 JM 系统在充值到账时自动发送，可在后台「邮件与支付」关闭或修改通知邮箱。</p>` +
    `</div>`;
  const savedMail = (db.settings && db.settings.mail && typeof db.settings.mail === 'object') ? db.settings.mail : {};
  // 后台可让「充值成功通知」单独走 SMTP（QQ 邮箱等），不消耗 Resend 额度；验证码邮件仍走主通道
  const viaSmtp = savedMail.notifyViaSmtp === true;
  if (viaSmtp && !mailer.smtpReady()) {
    console.error('[mail] 充值通知设置为 SMTP 发送，但 SMTP 配置不完整（需服务器、账号、授权码），本次通知未发送，也不会回退消耗 Resend');
    return;
  }
  const results = await Promise.allSettled(to.map((email) => {
    const built = mailer.buildMail({ to: email, subject, text: lines.join('\n'), html });
    return viaSmtp ? mailer.sendViaSmtp(built) : mailer.send(built);
  }));
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`[mail] 充值通知发送失败${viaSmtp ? '（SMTP）' : ''}：`, to[i], r.reason && r.reason.message ? r.reason.message : r.reason);
  });
}
function handleAdminPrices(req, res, url) {
  requireAdmin(req);
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
  const changedOnly = /^(1|true|yes)$/i.test(url.searchParams.get('changedOnly') || '');
  const countryFilter = normCountryCode(url.searchParams.get('country') || '');
  const limit = Math.max(1, Math.min(300, Number(url.searchParams.get('limit')) || 120));
  const offset = Math.max(0, Math.round(Number(url.searchParams.get('offset')) || 0));
  const all = Array.isArray(db.appPrices) ? db.appPrices : [];
  const hiddenSet = hiddenAppsSet();
  const appsSet = new Set();
  const countryCounts = {};
  for (const r of all) {
    if (!r) continue;
    if (r.app) appsSet.add(r.app);
    const cc = normCountryCode(r.countryCode);
    if (cc) countryCounts[cc] = (countryCounts[cc] || 0) + 1;
  }
  const filtered = all.filter((r) => {
    if (!r) return false;
    if (countryFilter && normCountryCode(r.countryCode) !== countryFilter) return false;
    if (changedOnly && !Number(r.changedCount)) return false;
    if (!q) return true;
    return String(r.app || '').toLowerCase().includes(q) || String(r.name || '').toLowerCase().includes(q);
  }).sort((a, b) => String(a.app || '').localeCompare(String(b.app || '')) || String(a.countryCode || '').localeCompare(String(b.countryCode || '')));
  const items = filtered.slice(offset, offset + limit).map((r) => {
    const first = priceUsdOrNull(r.firstUsd);
    const sms = priceUsdOrNull(r.smsUsd);
    const sub = priceUsdOrNull(r.subUsd);
    const rec = { lockPriceUsd: first === null ? undefined : first, codeRateUsd: sms === null ? undefined : sms, subRentUsd: sub === null ? undefined : sub };
    const view = {
      id: r.id, app: r.app, name: r.name || r.app, countryCode: r.countryCode,
      hidden: hiddenSet.has(String(r.app || '').trim().toLowerCase()),
      firstUsd: first, smsUsd: sms, subUsd: sub,
      oneTimeMinUsd: priceUsdOrNull(r.oneTimeMinUsd), oneTimeMaxUsd: priceUsdOrNull(r.oneTimeMaxUsd),
      syncedAt: Number(r.syncedAt || 0), lastChangedAt: Number(r.lastChangedAt || 0), changedCount: Number(r.changedCount || 0),
      firstSmsText: first === null ? null : fenYuan(firstSmsFeeForRecord(rec)),
      smsText: sms === null ? null : fenYuan(smsFeeForRecord(rec)),
      subText: sub === null ? null : fenYuan(subFeeForRecord(rec))
    };
    const oneMin = priceUsdOrNull(r.oneTimeMinUsd);
    const oneMax = priceUsdOrNull(r.oneTimeMaxUsd);
    if (oneMin !== null) {
      const addon = Math.max(0, Math.round(Number(db.settings.priceSms || 0)));
      view.oneTimeMinText = fenYuan(usdToFen(oneMin) + addon);
      view.oneTimeMaxText = fenYuan(usdToFen(oneMax === null ? oneMin : oneMax) + addon);
    } else {
      view.oneTimeMinText = null;
      view.oneTimeMaxText = null;
    }
    return view;
  });
  const changes = (Array.isArray(db.priceChanges) ? db.priceChanges : []).slice(-40).reverse();
  const status = priceSyncStatusView();
  sendJson(res, 200, {
    ok: true, total: filtered.length, allCount: all.length, apps: appsSet.size,
    hiddenApps: Array.from(hiddenSet).sort(),
    hiddenCount: hiddenSet.size,
    appNotes: appNotesMap(),
    countryFilter,
    countries: enabledCountries().map((cc) => ({ code: cc, name: countryName(cc), channel: countryChannel(cc), count: countryCounts[cc] || 0 })),
    offset, limit, items, changes,
    settings: {
      usdRate: Number(db.settings.usdRate || DEFAULT_USD_RATE),
      priceSms: Number(db.settings.priceSms || 0),
      priceSub: Number(db.settings.priceSub || 0)
    },
    status
  });
}

function handleAdminPricesStatus(req, res) {
  requireAdmin(req);
  const all = Array.isArray(db.appPrices) ? db.appPrices : [];
  const appsSet = new Set();
  for (const r of all) if (r && r.app) appsSet.add(r.app);
  sendJson(res, 200, Object.assign({ ok: true, savedTotal: all.length, apps: appsSet.size }, priceSyncStatusView()));
}

async function handleAdminPricesSync(req, res, url, body) {
  requireAdmin(req);
  if (PRICE_SYNC_DISABLED) throw new ApiError(503, 'price_sync_disabled', '平台原价自动同步已通过 JM_PRICE_SYNC_DISABLED 禁用');
  if (priceSyncStatusView().running) {
    sendJson(res, 200, Object.assign({ ok: true, alreadyRunning: true }, priceSyncStatusView()));
    return;
  }
  const cc = normCountryCode((body && body.country) || (url && url.searchParams.get('country')) || '');
  let opts = {};
  if (cc) {
    if (!isCountryEnabled(cc)) throw new ApiError(400, 'invalid_country', '该地区尚未开放，请先在上方开启后再同步');
    opts = { countries: [cc] };
  }
  const statusBefore = priceSyncStatusView();
  audit('', 'price_sync_start', cc ? `手动触发平台原价同步（${cc}）` : '手动触发平台原价同步', req);
  Promise.resolve(runPriceSync('manual', opts)).catch((err) => {
    console.warn('[price-sync] 手动同步异常：', err && err.message ? err.message : err);
  });
  sendJson(res, 200, Object.assign({ ok: true, started: true, country: cc || '' }, Object.assign({}, statusBefore, { running: true })));
}

/** 后台：国家/地区开放管理列表（PingMe 网页端 83 个国家 + 价格库统计 + 最近同步情况） */
async function handleAdminCountries(req, res, url) {
  requireAdmin(req);
  const refresh = /^(1|true|yes)$/i.test(url.searchParams.get('refresh') || '');
  let list = [];
  try { list = await fetchOfficialCountries({ force: refresh }); } catch (err) { list = []; }
  if (!Array.isArray(list)) list = [];
  const byCode = new Map();
  for (const c of list) if (c && c.code) byCode.set(c.code, c);
  for (const code of Object.keys(DEFAULT_COUNTRY_META)) {
    if (!byCode.has(code)) byCode.set(code, { code, name: DEFAULT_COUNTRY_META[code].name, telCode: DEFAULT_COUNTRY_META[code].telCode, hot: false });
  }
  for (const cc of openWebCountries()) {
    if (!byCode.has(cc)) byCode.set(cc, { code: cc, name: countryName(cc), telCode: countryMeta(cc).telCode, hot: false });
  }
  const rows = Array.isArray(db.appPrices) ? db.appPrices : [];
  const stats = priceSyncCountryStats();
  const open = openWebCountries();
  const out = [];
  for (const c of byCode.values()) {
    const cc = c.code;
    const isApi = isApiCountry(cc);
    const enabled = isApi || open.includes(cc);
    let monthly = 0, oneTime = 0;
    for (const r of rows) {
      if (!r || normCountryCode(r.countryCode) !== cc) continue;
      const m = (r.firstUsd !== null && r.firstUsd !== undefined) || (r.smsUsd !== null && r.smsUsd !== undefined) || (r.subUsd !== null && r.subUsd !== undefined);
      const o = r.oneTimeMinUsd !== null && r.oneTimeMinUsd !== undefined;
      if (m) monthly++;
      if (o) oneTime++;
    }
    const st = stats[cc] || null;
    out.push({
      code: cc, name: c.name || countryName(cc), telCode: String(c.telCode || countryMeta(cc).telCode || ''), hot: Boolean(c.hot),
      channel: isApi ? 'api' : 'web', enabled, locked: isApi,
      priceRows: monthly + oneTime > 0 ? rows.filter((r) => r && normCountryCode(r.countryCode) === cc).length : 0,
      monthly, oneTime,
      lastAt: st ? Number(st.lastAt || 0) : 0, lastStatus: st ? String(st.lastStatus || st.status || '') : '',
      saved: st ? Number(st.saved || 0) : 0, error: st ? String(st.error || '') : ''
    });
  }
  out.sort((a, b) => (Number(b.enabled) - Number(a.enabled)) || (Number(b.hot) - Number(a.hot)) || String(a.name).localeCompare(String(b.name), 'zh-CN'));
  sendJson(res, 200, { ok: true, total: out.length, openCountries: open, maxCountriesPerRun: PRICE_SYNC_MAX_COUNTRIES_PER_RUN, countries: out });
}

/** 后台：开启/关闭网页端国家（非 US/GB）；支持 {code, enabled} / {action:'enableAll'|'reset'} */
async function handleAdminSetCountry(req, res, body) {
  requireAdmin(req);
  const action = String((body && body.action) || '').trim();
  const before = openWebCountries();
  let next = before.slice();
  let queued = [];
  if (action === 'enableAll') {
    let list = [];
    try { list = await fetchOfficialCountries({}); } catch (err) { list = []; }
    const codes = new Set(before);
    for (const c of Array.isArray(list) ? list : []) if (c && /^[A-Z]{2}$/.test(c.code) && !API_COUNTRIES.includes(c.code)) codes.add(c.code);
    const addedAll = Array.from(codes).filter((cc) => !before.includes(cc));
    queued = addedAll.slice(0, PRICE_SYNC_MAX_COUNTRIES_PER_RUN);
    next = Array.from(codes);
    mutate((s) => { s.settings.openCountries = next; });
    audit('', 'country_open', `一键开放全部网页端国家（共 ${next.length} 个，本轮优先同步 ${queued.join('/') || '无'}）`, req);
    if (queued.length) Promise.resolve(runPriceSync('country-open', { countries: queued })).catch((err) => console.warn('[countries] 新开放国家同步异常：', err && err.message ? err.message : err));
    sendJson(res, 200, { ok: true, openCountries: next, queued, added: addedAll, removed: before.filter((cc) => !next.includes(cc)), pending: Math.max(0, addedAll.length - queued.length) });
    return;
  }
  if (action === 'reset') {
    next = DEFAULT_OPEN_WEB_COUNTRIES.slice();
  } else {
    const code = normCountryCode(body && body.code);
    if (!/^[A-Z]{2}$/.test(code)) throw new ApiError(400, 'invalid_country', '国家/地区代码不正确');
    if (API_COUNTRIES.includes(code)) throw new ApiError(400, 'api_country_locked', '美国/英国走官方 API 通道，始终开放（如需屏蔽具体项目请在平台原价里隐藏该平台）');
    const enabled = body && (body.enabled === true || body.enabled === 1 || body.enabled === '1' || body.enabled === 'true');
    if (enabled) next = before.includes(code) ? before : before.concat(code);
    else next = before.filter((x) => x !== code);
  }
  mutate((s) => { s.settings.openCountries = next; });
  const added = next.filter((cc) => !before.includes(cc));
  const removed = before.filter((cc) => !next.includes(cc));
  audit('', 'country_open', `更新开放国家：开放 ${next.join('/') || '无'}${added.length ? '（新增 ' + added.join('/') + '）' : ''}${removed.length ? '（关闭 ' + removed.join('/') + '）' : ''}`, req);
  queued = added.slice(0, PRICE_SYNC_MAX_COUNTRIES_PER_RUN);
  if (queued.length) Promise.resolve(runPriceSync('country-open', { countries: queued })).catch((err) => console.warn('[countries] 新开放国家同步异常：', err && err.message ? err.message : err));
  sendJson(res, 200, { ok: true, openCountries: next, queued, added, removed, pending: Math.max(0, added.length - queued.length) });
}

function handleAdminConfig(req, res) {
  requireAdmin(req);
  sendJson(res, 200, {
    ok: true,
    mail: mailConfigStatus(),
    pay: Object.assign(adminAlipayStatus(), {
      savedNotifyUrl: (db.settings.alipay && db.settings.alipay.notifyUrl) || '',
      savedReturnUrl: (db.settings.alipay && db.settings.alipay.returnUrl) || '',
      savedGateway: (db.settings.alipay && db.settings.alipay.gateway) || '',
      suggestedBase: CONFIG.publicBaseUrl || requestOrigin(req)
    }),
    pingme: {
      configured: pingmeConfigured(),
      base: CONFIG.pingme.base,
      hasCallbackToken: Boolean(CONFIG.pingme.callbackToken)
    },
    pingmeCallback: adminPingmeCallbackStatus(req),
    pingmeWebPoll: pingmeWebSmsPollStatus(),
    pingmeWeb: pingmeWebStatus(),
    compliance: CONFIG.compliance,
    crypto: adminCryptoStatus(),
    countries: { enabled: pingmeCountryStatusList(), openWeb: openWebCountries(), defaultWeb: DEFAULT_OPEN_WEB_COUNTRIES },
    settings: publicSettings(db.settings),
    store: store.kind
  });
}
/* ---------------- PingMe 网页端登录（用于恢复号码） ---------------- */
async function handleAdminPingmeWebCaptcha(req, res) {
  requireAdmin(req);
  const captchaId = 'jm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const r = await pingmeWebFetch('/captcha', { method: 'GET', params: { captchaId } });
  const svg = (r.text && r.text.trim().startsWith('<svg')) ? r.text.trim() : (r.data && typeof r.data === 'string' && r.data.trim().startsWith('<svg') ? r.data.trim() : '');
  if (!svg) throw new ApiError(502, 'captcha_failed', r.retmsg || '获取 PingMe 图形验证码失败');
  sendJson(res, 200, { ok: true, captchaId, svg });
}
/** 管理后台完成 PingMe 网页端风控图形验证码（取号接口返回 retcode 100010 时使用） */
async function handleAdminPingmeWebRiskCaptcha(req, res) {
  requireAdmin(req);
  if (!pingmeWebToken()) throw new ApiError(400, 'web_login_required', '请先登录 PingMe 网页端');
  const captchaId = 'jm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // 风控图形验证码必须绑定当前网页端登录态（x-auth-token），否则上游确认通过也不会解除风控
  const r = await pingmeWebCall('/genCaptcha', { method: 'GET', params: { captchaId } });
  const svg = extractCaptchaSvg(r);
  if (!svg) throw new ApiError(502, 'captcha_failed', r.retmsg || '获取 PingMe 安全验证图片失败');
  sendJson(res, 200, { ok: true, captchaId, svg });
}
async function handleAdminPingmeWebRiskConfirm(req, res, body) {
  requireAdmin(req);
  if (!pingmeWebToken()) throw new ApiError(400, 'web_login_required', '请先登录 PingMe 网页端');
  const captchaId = String(body.captchaId || '').trim();
  const captchaText = String(body.captchaText || '').trim();
  if (!captchaId || !captchaText) throw new ApiError(400, 'invalid_captcha', '请先输入图形验证码');
  const r = await pingmeWebCall('/confirmCaptcha', { method: 'GET', params: { captchaId, inputCaptcha: captchaText } });
  if (!webCaptchaConfirmOk(r)) throw new ApiError(400, 'captcha_invalid', r.retmsg || '图形验证码不正确，请刷新后重试');
  audit('', 'pingme_web_risk_captcha', '完成 PingMe 网页端图形安全验证', req);
  sendJson(res, 200, { ok: true });
}
async function handleAdminPingmeWebSendCode(req, res, body) {
  requireAdmin(req);
  const email = normalizeEmail(body.email);
  const captchaId = String(body.captchaId || '').trim();
  const captchaText = String(body.captchaText || '').trim();
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'invalid_email', '请输入 PingMe 账号的有效邮箱');
  if (!captchaId || !captchaText) throw new ApiError(400, 'invalid_captcha', '请先输入图形验证码');
  const r = await pingmeWebFetch('/preLogin', { method: 'POST', body: { captchaId, captchaText, email, type: 0 } });
  if (r.status === 601) throw new ApiError(400, 'captcha_invalid', '图形验证码错误，请点击图片刷新后重试');
  if (!r.ok) throw new ApiError(400, 'pingme_web_error', r.retmsg || `PingMe 网页接口返回异常（HTTP ${r.status}）`);
  audit('', 'pingme_web_send_code', `发送 PingMe 网页登录验证码到 ${email}`, req);
  sendJson(res, 200, { ok: true });
}
async function handleAdminPingmeWebLogin(req, res, body) {
  requireAdmin(req);
  const email = normalizeEmail(body.email);
  const code = String(body.code || '').trim();
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'invalid_email', '请输入 PingMe 账号的有效邮箱');
  if (!/^\d{4}$/.test(code)) throw new ApiError(400, 'invalid_code', '请输入 4 位邮箱验证码');
  const r = await pingmeWebFetch('/login', {
    method: 'POST',
    body: {
      email, code, appName: 'pingme',
      browserName: 'Chrome', browserVersion: '131.0.0.0', osName: 'Windows', osVersion: '10'
    }
  });
  const token = r.ok && r.data && r.data.token ? String(r.data.token) : '';
  if (!token) throw new ApiError(400, 'pingme_web_login_failed', r.retmsg || 'PingMe 网页登录失败，请确认邮箱验证码正确且未过期');
  savePingmeWebToken(token, email);
  audit('', 'pingme_web_login', `PingMe 网页端登录成功（${email}），恢复号码已接入网页端接口`, req);
  sendJson(res, 200, { ok: true, pingmeWeb: pingmeWebStatus() });
}
function handleAdminPingmeWebLogout(req, res) {
  requireAdmin(req);
  clearPingmeWebToken();
  audit('', 'pingme_web_logout', '清除 PingMe 网页登录态', req);
  sendJson(res, 200, { ok: true, pingmeWeb: pingmeWebStatus() });
}
async function handleAdminPingmeWebCheck(req, res) {
  requireAdmin(req);
  const rf = await pingmeWebRefreshNow();
  audit('', 'pingme_web_check', rf.ok
    ? 'PingMe 网页登录状态检测：有效（已自动续期 token）'
    : `PingMe 网页登录状态检测：${rf.invalid ? '已失效，需重新登录' : '异常'}（${rf.error}）`, req);
  sendJson(res, 200, { ok: true, valid: Boolean(rf.ok), invalid: Boolean(rf.invalid), error: rf.error || '', pingmeWeb: pingmeWebStatus() });
}
async function handleAdminMailTest(req, res, body) {
  requireAdmin(req);
  const email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'invalid_email', '请输入有效的收件邮箱');
  const subject = String(body.subject || 'JM 邮件发送测试').slice(0, 120);
  const text = String(body.text || '这是一封来自 JM 管理后台的测试邮件，收到即表示邮件通道可用。').slice(0, 1000);
  try {
    await mailer.send(mailer.buildMail({
      to: email, subject, text,
      html: `<div style="font-family:sans-serif;line-height:1.8"><h2>JM 邮件测试</h2><p>${escapeHtmlText(text)}</p></div>`
    }));
  } catch (err) {
    throw new ApiError(502, 'mail_failed', `发送失败：${err.message}`);
  }
  audit('', 'mail_test', `测试邮件发送至 ${email}`, req);
  sendJson(res, 200, { ok: true, dev: mailer.getConfig().driver === 'console' });
}
async function handleAdminUserCreate(req, res, body) {
  requireAdmin(req);
  const email = normalizeEmail(body.email);
  const password = String(body.password || rand(9));
  if (!EMAIL_RE.test(email)) throw new ApiError(400, 'invalid_email', '请输入有效的邮箱地址');
  if (password.length < 6 || password.length > 128) throw new ApiError(400, 'invalid_password', '密码长度需为 6-128 位');
  if (db.users.some((u) => u.email === email)) throw new ApiError(409, 'email_taken', '该邮箱已注册');
  const user = {
    id: 'u_' + rand(6), email,
    nickname: sanitizeNickname(body.nickname, email.split('@')[0]),
    passSalt: rand(16), passHash: '', // 下方计算哈希后填入
    createdAt: new Date().toISOString(),
    emailVerified: true, balanceFen: Math.max(0, Math.round(Number(body.balanceFen) || 0)),
    arrears: false, status: 'active',
    agreement: { version: CONFIG.compliance.agreementVersion, acceptedAt: Date.now(), byAdmin: true }
  };
  user.passHash = hashPassword(password, user.passSalt);
  mutate((s) => { s.users.push(user); });
  audit(user.id, 'admin_create_user', `管理员创建账号 ${email}`, req);
  let mailSent = false;
  if (body.sendWelcome !== false) {
    try {
      const html = `<div style="font-family:sans-serif;line-height:1.8"><h2>JM 账号已开通</h2>` +
        `<p>邮箱：<b>${escapeHtmlText(email)}</b><br>初始密码：<b style="font-size:20px">${escapeHtmlText(password)}</b></p>` +
        `<p>请尽快登录并修改密码。此邮件由管理员创建账号时发出。</p></div>`;
      await mailer.send(mailer.buildMail({
        to: email, subject: 'JM 账号已开通',
        text: `你的 JM 账号已开通，邮箱 ${email}，初始密码 ${password}。请尽快登录并修改密码。`,
        html
      }));
      mailSent = true;
    } catch (err) { console.error('[mail] 欢迎邮件发送失败：', err.message); }
  }
  sendJson(res, 201, { ok: true, user: publicUser(user), initialPassword: password, mailSent, dev: mailer.getConfig().driver === 'console' });
}
function handleAdminUserDetail(req, res, url) {
  requireAdmin(req);
  sweepWebNumbersLifecycle();
  const user = db.users.find((u) => u.id === url.searchParams.get('userId'));
  if (!user) throw new ApiError(404, 'user_not_found', '用户不存在');
  sendJson(res, 200, {
    ok: true,
    user: publicUser(user),
    presence: userPresence(user.id),
    numbers: db.numbers.filter((n) => n && n.ownerId === user.id && n.to === null).slice(-30).reverse(),
    orders: db.orders.filter((o) => o.userId === user.id && !isDeletedOrder(o)).slice().reverse().slice(0, 30),
    ledger: db.ledger.filter((l) => l.userId === user.id && !isDeletedLedger(l)).slice().reverse().slice(0, 30),
    messages: db.messages.filter((m) => m.ownerId === user.id).slice().reverse().slice(0, 30)
  });
}
async function handleAdminUserResetPassword(req, res, body) {
  requireAdmin(req);
  const user = db.users.find((u) => u.id === body.userId);
  if (!user) throw new ApiError(404, 'user_not_found', '用户不存在');
  const password = String(body.password || rand(9));
  if (password.length < 6 || password.length > 128) throw new ApiError(400, 'invalid_password', '密码长度需为 6-128 位');
  const salt = rand(16);
  const hash = hashPassword(password, salt);
  mutate((s) => {
    const u = s.users.find((x) => x.id === user.id);
    u.passSalt = salt; u.passHash = hash;
    for (const [k, sess] of Object.entries(s.sessions)) if (sess.userId === u.id) delete s.sessions[k];
  });
  clearUserPresence(user.id);
  audit(user.id, 'admin_reset_password', '管理员重置密码', req);
  let mailSent = false;
  if (body.notify !== false) {
    try {
      await mailer.send(mailer.buildMail({
        to: user.email, subject: 'JM 密码已被重置',
        text: `你的 JM 账号密码已被管理员重置为 ${password}，请尽快登录并修改。`,
        html: `<div style="font-family:sans-serif;line-height:1.8"><p>你的 JM 账号密码已被管理员重置为 <b>${escapeHtmlText(password)}</b>，请尽快登录并修改。</p></div>`
      }));
      mailSent = true;
    } catch (err) { console.error('[mail] 重置通知发送失败：', err.message); }
  }
  sendJson(res, 200, { ok: true, password, mailSent, dev: mailer.getConfig().driver === 'console' });
}
async function handleAdminOrderQuery(req, res, body) {
  requireAdmin(req);
  const order = db.orders.find((o) => o.id === body.orderId && !isDeletedOrder(o));
  if (!order) throw new ApiError(404, 'order_not_found', '订单不存在');
  if (order.method === 'crypto') {
    const r = await checkCryptoOrderPaid(order);
    const fresh = db.orders.find((o) => o.id === order.id) || order;
    audit(order.userId, 'admin_order_query', `查单 ${order.id}（虚拟币 ${order.cryptoMethod || ''}）→ ${r.paid || fresh.status === 'paid' ? '已到账' : '未到账'}${r.error ? ' 查询异常：' + r.error : ''}`, req);
    sendJson(res, 200, {
      ok: true, paid: Boolean(r.paid || fresh.status === 'paid'),
      tradeStatus: fresh.status === 'paid' ? 'TRADE_SUCCESS' : 'WAIT_BUYER_PAY',
      order: decorateOrder(fresh), crypto: cryptoOrderView(fresh), error: r.error || ''
    });
    return;
  }
  if (order.method !== 'alipay') throw new ApiError(400, 'not_alipay_order', '该订单不是支付宝订单');
  if (!alipay.configured()) throw new ApiError(503, 'alipay_not_configured', '支付宝尚未配置');
  let result;
  try { result = await alipay.query(order.id); }
  catch (err) {
    if (isAlipaySignatureError(err.message)) throw new ApiError(502, 'alipay_query_failed', '支付宝验签失败：应用私钥与开放平台登记的应用公钥不匹配，请管理员在后台「邮件与支付」核对密钥');
    throw new ApiError(502, 'alipay_query_failed', `查单失败：${err.message}`);
  }
  const amountOk = Math.abs(Number(result.total_amount || 0) * 100 - Number(order.amountFen)) < 1;
  const paid = alipay.isPaid(result) && amountOk;
  if (paid) settleAlipayOrder(order, String(result.trade_no || ''));
  audit(order.userId, 'admin_order_query', `查单 ${order.id} → ${result.trade_status || '-'}`, req);
  sendJson(res, 200, { ok: true, paid, tradeStatus: result.trade_status || '', order: db.orders.find((o) => o.id === order.id) });
}

function handleAdminReconcile(req, res, url) {
  requireAdmin(req);
  const from = Date.parse(url.searchParams.get('from') || '') || 0;
  const to = Date.parse(url.searchParams.get('to') || '') || Date.now() + 86400000;
  const rows = db.ledger.filter((l) => l && !isDeletedLedger(l) && l.createdAt >= from && l.createdAt <= to);
  const byUser = {};
  for (const u of db.users) byUser[u.id] = { email: u.email, rechargeFen: 0, spentFen: 0, balanceFen: Number(u.balanceFen || 0) };
  for (const l of rows) {
    const r = byUser[l.userId];
    if (!r) continue;
    if (l.amountFen > 0) r.rechargeFen += l.amountFen; else r.spentFen += Math.abs(l.amountFen);
  }
  const summary = {
    from: new Date(from).toISOString(), to: new Date(to).toISOString(),
    totalRechargeFen: rows.filter((l) => l.amountFen > 0).reduce((n, l) => n + l.amountFen, 0),
    totalSpentFen: rows.filter((l) => l.amountFen < 0).reduce((n, l) => n + Math.abs(l.amountFen), 0),
    users: db.users.length, ledgerRows: rows.length
  };
  if (url.searchParams.get('format') === 'csv') {
    const esc = (v) => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
    const lines = ['用户ID,邮箱,充值(元),消费(元),余额(元)'];
    for (const r of Object.values(byUser)) {
      lines.push([r.email, (r.rechargeFen / 100).toFixed(2), (r.spentFen / 100).toFixed(2), (r.balanceFen / 100).toFixed(2)].map(esc).join(','));
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="jm-reconcile.csv"',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.end('\ufeff' + lines.join('\r\n'));
  }
  sendJson(res, 200, { ok: true, summary, byUser });
}

/* ------------------------------------------------------------------ *
 * PingMe 验证码小助手 API 客户端（服务端代理，Key 绝不下发）
 * ------------------------------------------------------------------ */
const RETCODE_MESSAGES = {
  100000: '接口内部错误，请稍后重试', 100004: '缺少必要参数', 300002: '平台号码服务额度不足（接码平台账户余额不足），暂时无法获取号码，请联系管理员',
  500000: '暂时没有可用号码', 500001: '锁定号码过多，请先释放部分号码', 500002: '号码不存在或已过期'
};
function pingmeConfigured() { return Boolean(CONFIG.pingme.appKey && CONFIG.pingme.userId); }
async function pingmeRequest(endpoint, options) {
  const opts = options || {};
  const method = opts.method || 'POST';
  const { base, appKey, timeoutMs } = CONFIG.pingme;
  if (!pingmeConfigured()) throw new ApiError(503, 'not_configured', '服务暂未完成配置，请联系管理员处理');
  let url = base + endpoint;
  if (opts.query) url += '?' + new URLSearchParams(opts.query).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let resp, raw;
  try {
    resp = await fetch(url, {
      method,
      headers: { accept: 'application/json', 'x-app-key': appKey, 'content-type': 'application/json' },
      body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(opts.body || {}),
      signal: controller.signal
    });
    raw = await resp.text();
  } catch (err) {
    if (err && err.name === 'AbortError') throw new ApiError(504, 'upstream_timeout', '接口请求超时，请稍后重试');
    throw new ApiError(502, 'upstream_unreachable', '无法连接验证码服务接口，请检查服务器网络或 PINGME_API_BASE');
  } finally { clearTimeout(timer); }
  let data = null;
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = null; }
  if (resp.status === 403) throw new ApiError(403, 'upstream_forbidden', '接口拒绝访问（403）：请确认 x-app-key 正确且已开通 API 权限');
  if (!resp.ok) throw new ApiError(502, 'upstream_http_' + resp.status, `接口返回异常状态（HTTP ${resp.status}）`);
  if (!data || typeof data !== 'object') throw new ApiError(502, 'upstream_bad_response', '接口返回了无法解析的内容');
  if (data.retcode !== undefined && Number(data.retcode) !== 0) {
    const code = Number(data.retcode);
    console.warn(`[pingme] ${endpoint} retcode=${data.retcode} retmsg=${String(data.retmsg || '').slice(0, 160)}`);
    const msg = RETCODE_MESSAGES[code] || (data.retmsg ? String(data.retmsg) : `接口错误（retcode ${data.retcode}）`);
    throw new ApiError(400, Number.isFinite(code) ? 'retcode_' + code : 'retcode_unknown', msg);
  }
  return data.result !== undefined ? data.result : data;
}

/* ------------------------------------------------------------------ *
 * PingMe 网页端（messages.pingmeapp.net）内部接口
 * 官方第三方 API 只有「取消订阅 unSubNumber」，没有「恢复号码」接口；
 * 网页端的「恢复」走私有接口 POST /web/reSubVerificationCodePhone（需要网页登录态 x-auth-token）。
 * 这里用主账号在网页端登录一次拿到 token（存服务端 jm_settings.pingmeWeb），
 * 之后恢复号码与 token 续期全部由服务端自动完成，token 不下发到任何前端页面。
 * ------------------------------------------------------------------ */
const PINGME_WEB_VERSION = '202612211000';
const PINGME_WEB_ORIGIN = 'https://messages.pingmeapp.net';
const PINGME_WEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PINGME_WEB_TOKEN_TTL_MS = 12 * 3600 * 1000; // 网页端 token 超过 12 小时会续期
const PINGME_WEB_KEEPALIVE_AGE_MS = 6 * 3600 * 1000; // 后台定时保活：token 签发满 6 小时即主动续期
const PINGME_WEB_KEEPALIVE_TICK_MS = 60 * 60 * 1000; // 保活检查间隔：每小时检查一次
// 网页端短信补拉：PingMe 回调偶发失效/漏推时，用网页登录态主动拉取活跃号码的短信（0 表示关闭）
const PINGME_WEB_SMS_POLL_MS = (() => {
  const raw = process.env.PINGME_WEB_SMS_POLL_MS;
  if (raw === undefined || raw === '') return 20000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 20000;
})();
const PINGME_WEB_SMS_POLL_MAX_NUMBERS = 40;
function pingmeWebState() {
  const w = db.settings && db.settings.pingmeWeb;
  return (w && typeof w === 'object') ? w : {};
}
function pingmeWebToken() { return String(pingmeWebState().token || ''); }
function pingmeWebStatus() {
  const w = pingmeWebState();
  const token = String(w.token || '');
  const iatMs = decodeJwtIat(token) * 1000;
  const checkStatus = String(w.lastCheckStatus || (w.lastCheckOk === true ? 'ok' : (w.lastCheckOk === false ? 'invalid' : '')));
  return {
    configured: Boolean(token),
    email: String(w.email || ''),
    updatedAt: Number(w.updatedAt || 0),
    tokenIssuedAt: iatMs,
    tokenExpiresAt: iatMs ? iatMs + PINGME_WEB_TOKEN_TTL_MS : 0,
    lastCheckAt: Number(w.lastCheckAt || 0),
    lastCheckStatus: checkStatus,
    lastCheckOk: checkStatus === 'ok',
    lastError: String(w.lastError || '')
  };
}
function savePingmeWebToken(token, email) {
  const cur = pingmeWebState();
  const now = Date.now();
  const next = Object.assign({}, cur, {
    token: String(token || ''), email: String(email || cur.email || ''),
    updatedAt: now, lastCheckAt: now, lastCheckStatus: 'ok', lastCheckOk: true, lastError: ''
  });
  mutate((s) => { s.settings.pingmeWeb = next; });
  return next;
}
function markPingmeWebCheck(status, error) {
  const cur = pingmeWebState();
  if (!cur.token) return;
  const st = status === 'ok' ? 'ok' : (status === 'invalid' ? 'invalid' : 'error');
  const next = Object.assign({}, cur, {
    lastCheckAt: Date.now(), lastCheckStatus: st, lastCheckOk: st === 'ok',
    lastError: st === 'ok' ? '' : String(error || (st === 'invalid' ? '网页登录态已失效' : '登录状态检测失败'))
  });
  mutate((s) => { s.settings.pingmeWeb = next; });
}
function clearPingmeWebToken() {
  mutate((s) => { delete s.settings.pingmeWeb; });
}
function decodeJwtIat(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return 0;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    return Number(payload && payload.iat) || 0;
  } catch { return 0; }
}
/** 调用 PingMe 网页端接口；不抛业务错误，返回 {status, ok, retcode, retmsg, data, text} 由调用方判断 */
async function pingmeWebFetch(pathname, opts) {
  const o = opts || {};
  const method = String(o.method || 'GET').toUpperCase();
  const qs = new URLSearchParams(Object.assign({}, o.params || {}, {
    t: String(Date.now()),
    webVersion: PINGME_WEB_VERSION,
    languagecode: o.languagecode || 'zh_cn'
  }));
  const url = `${CONFIG.pingme.base}/web${pathname}?${qs.toString()}`;
  const headers = {
    accept: 'application/json, text/plain, */*',
    origin: PINGME_WEB_ORIGIN,
    referer: PINGME_WEB_ORIGIN + '/',
    'user-agent': PINGME_WEB_UA
  };
  let body;
  if (o.body !== undefined && method !== 'GET' && method !== 'HEAD') {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(Object.assign({ platform: 'pingme' }, o.body)); // 网页端 eo() 会为 POST/PUT 自动附带 platform
  }
  if (o.token) headers['x-auth-token'] = o.token;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.pingme.timeoutMs);
  let resp, text;
  try {
    resp = await fetch(url, { method, headers, body, signal: controller.signal });
    text = await resp.text();
  } catch (err) {
    if (err && err.name === 'AbortError') throw new ApiError(504, 'upstream_timeout', 'PingMe 网页接口请求超时，请稍后重试');
    throw new ApiError(502, 'upstream_unreachable', '无法连接 PingMe 网页接口，请检查服务器网络');
  } finally { clearTimeout(timer); }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  const retcode = json && json.retcode !== undefined ? Number(json.retcode) : (json ? 0 : undefined);
  const retmsg = json && json.retmsg ? String(json.retmsg) : (json && json.message ? String(json.message) : '');
  const data = json && typeof json === 'object' ? (json.result !== undefined ? json.result : json) : null;
  return { status: resp.status, ok: resp.status >= 200 && resp.status < 300, retcode, retmsg, data, text, json };
}
/**
 * 立即调用 /web/refreshToken 续期网页登录态并写回数据库。
 * 返回 { ok, invalid, token, error }：invalid=true 表示 PingMe 明确判定登录态已失效（需要管理员重新登录）；
 * 网络/接口临时异常时 invalid=false，保留登录态待下次重试。
 */
async function pingmeWebRefreshNow() {
  const token = pingmeWebToken();
  if (!token) return { ok: false, invalid: true, token: '', error: '尚未登录 PingMe 网页端' };
  let r;
  try {
    r = await pingmeWebFetch('/refreshToken', { method: 'GET', token });
  } catch (err) {
    const msg = (err && err.message) || 'PingMe 网页接口请求失败';
    markPingmeWebCheck('error', msg);
    return { ok: false, invalid: false, token: '', error: msg };
  }
  const nt = r.ok && r.data && r.data.token ? String(r.data.token) : '';
  if (nt) {
    savePingmeWebToken(nt, pingmeWebState().email || '');
    return { ok: true, invalid: false, token: nt, error: '' };
  }
  const invalid = r.status === 401 || r.retcode === 100012;
  const msg = r.retmsg || (invalid ? '网页登录态已失效，请管理员在后台重新登录' : `PingMe 续期接口返回异常（HTTP ${r.status}）`);
  markPingmeWebCheck(invalid ? 'invalid' : 'error', msg);
  return { ok: false, invalid, token: '', error: msg };
}
/** token 超过 12 小时则调用 /web/refreshToken 续期并写回数据库；失败时返回原 token 由调用方处理 100012 */
async function ensurePingmeWebToken() {
  const token = pingmeWebToken();
  if (!token) return '';
  const iat = decodeJwtIat(token);
  if (iat && Date.now() - iat * 1000 < PINGME_WEB_TOKEN_TTL_MS) return token;
  const rf = await pingmeWebRefreshNow();
  return rf.ok ? rf.token : token;
}

/* ------------------------- 网页端通道（非 US/GB 地区取号 / 号码列表 / 订阅 / 取消 / 恢复） ------------------------- */
/** 带网页登录态的调用：无 token/过期自动续期，遇 401/100012 续期后重试一次；网络错误按 ApiError 抛出 */
async function pingmeWebCall(pathname, opts) {
  const o = opts || {};
  let token = await ensurePingmeWebToken();
  if (!token) throw new ApiError(400, 'web_login_required', 'PingMe 网页端尚未登录，请联系管理员在后台登录后重试');
  let r;
  for (let attempt = 0; attempt < 2; attempt++) {
    r = await pingmeWebFetch(pathname, Object.assign({}, o, { token }));
    if (r.status === 401 || r.retcode === 100012) {
      if (attempt === 0) {
        const rf = await pingmeWebRefreshNow();
        if (rf.ok && rf.token) { token = rf.token; continue; }
      }
      throw new ApiError(400, 'web_login_expired', 'PingMe 网页端登录已失效，请联系管理员在后台重新登录');
    }
    break;
  }
  return r;
}
/** 网页端风控：取号/订阅等操作过于频繁时 PingMe 返回 retcode 100010，要求完成图形验证码校验 */
function isWebRiskCaptcha(r) {
  if (!r) return false;
  const msg = String(r.retmsg || (r.data && r.data.retmsg) || '');
  return Number(r.retcode) === 100010 || /图形验证码/.test(msg);
}
function webRiskCaptchaError() {
  return new ApiError(400, 'web_captcha_required', '操作过于频繁，需要完成图形验证码校验后继续');
}
/* ---- 前台用户自行完成 PingMe 网页端风控图形验证码（无需管理员在线） ---- */
const webRiskCaptchas = new Map(); // captchaId -> { userId, expiresAt, used }
const webRiskCaptchaRates = new Map();
const WEB_RISK_CAPTCHA_TTL_MS = 5 * 60 * 1000;
function pruneWebRiskCaptchas() {
  const now = Date.now();
  for (const [k, v] of webRiskCaptchas) if (v.expiresAt <= now) webRiskCaptchas.delete(k);
  if (webRiskCaptchaRates.size > 5000) for (const [k, v] of webRiskCaptchaRates) if (v.resetAt <= now) webRiskCaptchaRates.delete(k);
}
function extractCaptchaSvg(r) {
  const t = r && typeof r.text === 'string' ? r.text.trim() : '';
  if (t.startsWith('<svg')) return t;
  const d = r && r.data;
  if (typeof d === 'string' && d.trim().startsWith('<svg')) return d.trim();
  return '';
}
function webCaptchaConfirmOk(r) {
  if (!r || !r.ok) return false;
  const rc = r.retcode;
  if (rc === undefined || rc === null || rc === '') return true;
  const n = Number(rc);
  return n === 0 || n === 100000;
}
/** GET /api/pingme/captcha：向 PingMe 申请一张风控图形验证码（SVG），仅登录用户可用 */
async function handlePingmeCaptcha(req, res) {
  const user = requireUser(req);
  if (!pingmeWebToken()) throw new ApiError(400, 'web_login_required', 'PingMe 网页端尚未登录，请联系管理员在后台登录后重试');
  pruneWebRiskCaptchas();
  if (!checkRate(webRiskCaptchaRates, 'gen|' + user.id, 20, 10 * 60 * 1000) || !checkRate(webRiskCaptchaRates, 'genip|' + clientIp(req), 80, 10 * 60 * 1000)) {
    throw new ApiError(429, 'too_many_attempts', '验证码获取过于频繁，请稍后再试');
  }
  const captchaId = 'jm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const r = await pingmeWebCall('/genCaptcha', { method: 'GET', params: { captchaId } });
  const svg = extractCaptchaSvg(r);
  if (!svg) throw new ApiError(502, 'captcha_failed', '获取安全验证图片失败，请稍后重试');
  const expiresAt = Date.now() + WEB_RISK_CAPTCHA_TTL_MS;
  webRiskCaptchas.set(captchaId, { userId: user.id, expiresAt, used: false });
  sendJson(res, 200, { ok: true, captchaId, svg, expiresAt });
}
/** POST /api/pingme/captcha：提交用户输入的图形验证码，通过后原请求即可重试成功 */
async function handlePingmeCaptchaConfirm(req, res, body) {
  const user = requireUser(req);
  if (!pingmeWebToken()) throw new ApiError(400, 'web_login_required', 'PingMe 网页端尚未登录，请联系管理员在后台登录后重试');
  pruneWebRiskCaptchas();
  if (!checkRate(webRiskCaptchaRates, 'cfm|' + user.id, 40, 10 * 60 * 1000) || !checkRate(webRiskCaptchaRates, 'cfmip|' + clientIp(req), 150, 10 * 60 * 1000)) {
    throw new ApiError(429, 'too_many_attempts', '验证尝试过于频繁，请稍后再试');
  }
  const captchaId = String(body.captchaId || '').trim();
  const captchaText = String(body.captchaText || body.inputCaptcha || '').trim();
  if (!captchaId || !captchaText) throw new ApiError(400, 'invalid_captcha', '请输入图形验证码');
  if (!/^[A-Za-z0-9]{2,8}$/.test(captchaText)) throw new ApiError(400, 'invalid_captcha', '请输入图片中的字母或数字');
  const rec = webRiskCaptchas.get(captchaId);
  if (!rec || rec.userId !== user.id || rec.expiresAt <= Date.now()) throw new ApiError(400, 'captcha_expired', '图形验证码已过期，请刷新后重试');
  if (rec.used) throw new ApiError(400, 'captcha_expired', '图形验证码已使用，请刷新后重试');
  rec.used = true; // 一次一用，无论对错都需刷新
  const r = await pingmeWebCall('/confirmCaptcha', { method: 'GET', params: { captchaId, inputCaptcha: captchaText } });
  if (!webCaptchaConfirmOk(r)) throw new ApiError(400, 'captcha_invalid', r.retmsg || '图形验证码不正确，请刷新后重试');
  audit(user.id, 'pingme_web_risk_captcha', '用户完成 PingMe 网页端图形安全验证', req);
  sendJson(res, 200, { ok: true });
}
/** 网页端账户下已保留/已订阅的号码列表（/web/getCodeNumberListByAccount） */
async function webAccountNumbers(app) {
  const a = String(app || '').trim();
  if (!a) return [];
  const r = await pingmeWebCall('/getCodeNumberListByAccount', { method: 'GET', params: { app: a } });
  if (!r.ok || !r.data) {
    if (Number(r.retcode) === 100000) return [];
    throw new ApiError(400, 'web_list_failed', r.retmsg || '读取 PingMe 网页端号码列表失败');
  }
  return Array.isArray(r.data.numbers) ? r.data.numbers.filter((x) => x && typeof x === 'object') : [];
}
/** 网页端未订阅号码的有效期时间戳（0 表示无有效期或不适用）；到期后应自动释放 */
function webNumberValidUntil(rec) {
  if (!rec || rec.channel !== 'web') return 0;
  if (Number(rec.subStatus) === 1) return 0; // 已订阅号码按月续费，不按临时有效期释放
  const t = Number(rec.expiresAt) || Number(rec.nextPaymentAt) || parseUpstreamDateMs(rec.nextPaymentDate) || 0;
  return t > 0 ? t : 0;
}
const WEB_NUMBER_EXPIRE_MAX_PER_SWEEP = 50;
/**
 * 自动释放到期的网页端未订阅号码：
 * 取号时上游返回的 nextPaymentDate 即「有效期至」（未订阅临时号）；到期后关闭本地记录（不再显示持有中、不占持有名额），
 * 并尽力通知 PingMe 网页端释放该临时号（未订阅号上游多返回 100000，忽略即可）。
 */
function sweepExpiredWebNumbers() {
  const now = Date.now();
  const due = [];
  for (const n of db.numbers) {
    if (!n || n.to !== null || n.channel !== 'web') continue;
    const until = webNumberValidUntil(n);
    if (until > 0 && until <= now) due.push(n);
    if (due.length >= WEB_NUMBER_EXPIRE_MAX_PER_SWEEP) break;
  }
  if (!due.length) return 0;
  const ids = new Set(due.map((n) => n.id));
  const released = [];
  mutate((s) => {
    for (const r of s.numbers) {
      if (!ids.has(r.id) || r.to !== null) continue;
      r.to = now;
      r.subStatus = 0;
      r.releasedReason = 'validity_expired';
      r.expiredAt = now;
      released.push({ ownerId: r.ownerId, app: r.app, phone: r.phone });
    }
  });
  for (const o of released) {
    audit(o.ownerId, 'web_number_expired', `网页端号码到期自动释放 ${o.phone} / ${o.app}`);
    notifyUpstreamWebDelete(o.phone, o.app, o.ownerId, 'validity_expired');
  }
  return released.length;
}
/** 通知上游删除网页端号码（与 PingMe 网页端未订阅号的「删除」/已订阅号的「取消订阅」同一接口）；失败只记录不阻塞本地释放 */
function notifyUpstreamWebDelete(phone, app, ownerId, tag) {
  if (!pingmeWebToken()) return;
  pingmeWebCall('/unSubVerificationCodePhone', { method: 'GET', params: { app: app || '', number: phone } })
    .then((ur) => {
      if (!ur || ur.ok || Number(ur.retcode) === 100000) return; // 100000：上游已无需删除（未订阅临时号等），忽略
      const note = isWebRiskCaptcha(ur) ? '上游需要图形验证码校验' : `${ur.retcode || '?'} ${ur.retmsg || ''}`.trim();
      audit(ownerId || '', 'web_number_upstream_delete_failed', `上游删除网页端号码失败 ${phone} / ${app || ''}（${tag}）：${note}`);
    })
    .catch((err) => {
      audit(ownerId || '', 'web_number_upstream_delete_failed', `上游删除网页端号码异常 ${phone} / ${app || ''}（${tag}）：${(err && err.message) || err}`);
    });
}
/** 网页端「未订阅且未收到短信」号码的闲置保留时长：默认 30 分钟，可用 WEB_IDLE_RELEASE_MS 覆盖（毫秒，仅测试/运维用） */
const WEB_IDLE_RELEASE_MS = (() => {
  const raw = process.env.WEB_IDLE_RELEASE_MS;
  if (raw === undefined || raw === '') return 30 * 60 * 1000;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 30 * 60 * 1000;
})();
const WEB_NUMBER_IDLE_MAX_PER_SWEEP = 50;
/** 闲置时长的中文描述（用于审计文案，如「30 分钟」/「8 秒」） */
function webIdleDurationLabel() {
  return WEB_IDLE_RELEASE_MS >= 60000 ? `${Math.round(WEB_IDLE_RELEASE_MS / 60000)} 分钟` : `${Math.round(WEB_IDLE_RELEASE_MS / 1000)} 秒`;
}
/**
 * 网页端未订阅且从未收到短信的号码的闲置释放时间戳（0 表示不适用）：
 * 已订阅号码（按月续费）、收到过短信的号码、非网页端号码都不走闲置释放。
 */
function webNumberIdleReleaseAt(rec) {
  if (!rec || rec.channel !== 'web' || rec.to !== null) return 0;
  if (Number(rec.subStatus) === 1) return 0;
  if (recordHasMessages(rec)) return 0;
  const from = Number(rec.from) || 0;
  return from > 0 ? from + WEB_IDLE_RELEASE_MS : 0;
}
/**
 * 自动释放「未订阅且未收到短信」的网页端号码：
 * 取号后 30 分钟内既未订阅也未收到任何短信的网页端号码，自动关闭本地记录（不再显示持有中、不占持有名额），
 * 并按上游网页端「删除」逻辑通知 /web/unSubVerificationCodePhone 释放该未订阅临时号。
 * 已订阅号码、收到过短信的号码、非网页端号码不受影响。
 */
function sweepIdleUnsubscribedWebNumbers() {
  const now = Date.now();
  const due = [];
  for (const n of db.numbers) {
    const at = webNumberIdleReleaseAt(n);
    if (at > 0 && at <= now) due.push(n);
    if (due.length >= WEB_NUMBER_IDLE_MAX_PER_SWEEP) break;
  }
  if (!due.length) return 0;
  const ids = new Set(due.map((n) => n.id));
  const released = [];
  mutate((s) => {
    for (const r of s.numbers) {
      if (!ids.has(r.id) || r.to !== null) continue;
      r.to = now;
      r.subStatus = 0;
      r.releasedReason = 'idle_timeout';
      r.expiredAt = now;
      r.releasedAt = now;
      released.push({ ownerId: r.ownerId, app: r.app, phone: r.phone });
    }
  });
  for (const o of released) {
    audit(o.ownerId, 'web_number_idle_released', `网页端未订阅且未收到短信超过 ${webIdleDurationLabel()}，自动释放 ${o.phone} / ${o.app}`);
    notifyUpstreamWebDelete(o.phone, o.app, o.ownerId, 'idle_timeout');
  }
  return released.length;
}
/** 已释放号码自动清理的保留时长：默认 24 小时，可用 RELEASED_NUMBER_RETENTION_MS 覆盖（毫秒，仅测试/运维用） */
const RELEASED_NUMBER_RETENTION_MS = (() => {
  const raw = process.env.RELEASED_NUMBER_RETENTION_MS;
  if (raw === undefined || raw === '') return 24 * 60 * 60 * 1000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 24 * 60 * 60 * 1000;
})();
const RELEASED_NUMBER_PURGE_MAX = 200;
/** 记录被释放的时间（取 to / releasedAt / expiredAt / unsubscribedAt 中最晚的有效值） */
function releasedNumberAt(rec) {
  const vals = [rec.to, rec.releasedAt, rec.expiredAt, rec.unsubscribedAt]
    .map((v) => Number(v || 0)).filter((v) => Number.isFinite(v) && v > 0);
  return vals.length ? Math.max.apply(null, vals) : 0;
}
/** 是否仍处于可恢复有效期（取消订阅后未到期的号码可从「订阅记录」恢复，需保留原记录，不能清理） */
function releasedNumberRestorable(rec, now) {
  if (rec.releasedReason) return false; // 到期/闲置/上游失效等自动释放记录不可恢复
  const exp = Math.max(Number(rec.expiresAt || 0), Number(rec.nextPaymentAt || 0));
  return exp > now;
}
/**
 * 自动清理已释放的号码记录（to !== null），保留：
 *  - 所有持有中的号码（to === null）—— 无论何时都绝不清理；
 *  - 同号码仍有其他持有中记录（任何用户）的旧记录；
 *  - 取消订阅后仍在有效期内、可从「订阅记录」恢复的号码；
 *  - 释放未满保留时长的记录（默认 24 小时，便于排查）。
 */
function purgeReleasedNumbers() {
  const now = Date.now();
  const cut = now - RELEASED_NUMBER_RETENTION_MS;
  const due = [];
  for (const n of db.numbers) {
    if (!n || n.id === undefined || n.to === null) continue;
    const at = releasedNumberAt(n);
    if (!at || at > cut) continue;
    if (releasedNumberRestorable(n, now)) continue;
    due.push(n.id);
    if (due.length >= RELEASED_NUMBER_PURGE_MAX) break;
  }
  if (!due.length) return 0;
  const ids = new Set(due);
  let removed = 0;
  mutate((s) => {
    // 在最新状态中再次确认：只清理已释放记录，且该号码当前没有任何持有中的记录（任何用户）
    const activePhones = new Set();
    for (const n of s.numbers) if (n && n.to === null && n.phone) activePhones.add(normPhone(n.phone));
    s.numbers = s.numbers.filter((n) => {
      if (!n || !ids.has(n.id)) return true;
      if (n.to === null) return true;
      if (activePhones.has(normPhone(n.phone))) return true;
      if (releasedNumberRestorable(n, now)) return true;
      removed++;
      return false;
    });
  });
  return removed;
}
/** 网页端号码生命周期清理：到期自动释放 + 未订阅且未收到短信的闲置自动释放 + 清理已释放的旧记录 */
function sweepWebNumbersLifecycle() {
  sweepExpiredWebNumbers();
  sweepIdleUnsubscribedWebNumbers();
  purgeReleasedNumbers();
}
/**
 * 接口通道（US/GB 第三方 API 号）与上游持有列表对账：
 * 这类号码由 PingMe 上游管理，可能已在上游自动失效/被释放，但本地记录若一直没人再请求「我的号码」就会残留「持有中」。
 * 每 5 分钟（以及服务启动时）拉一次 getNumberList，把上游已不存在的本地活跃 API 号码按 syncOwnedNumbers 的 10 分钟宽限关闭。
 */
const API_NUMBER_SYNC_INTERVAL_MS = 5 * 60 * 1000;
let apiNumberSyncTimer = null;
let apiNumberSyncRunning = false;
let apiNumberSyncLastAt = 0;
async function syncApiNumbersFromUpstream(opts) {
  const force = !!(opts && opts.force);
  if (apiNumberSyncRunning || !pingmeConfigured()) return 0;
  const now = Date.now();
  if (!force && now - apiNumberSyncLastAt < API_NUMBER_SYNC_INTERVAL_MS) return 0;
  const active = db.numbers.filter((n) => n && n.to === null && n.channel !== 'web');
  if (!active.length) return 0;
  apiNumberSyncRunning = true;
  apiNumberSyncLastAt = now;
  try {
    const result = await pingmeRequest('/thirdparty/getNumberList', { method: 'GET', query: { userId: CONFIG.pingme.userId } });
    syncOwnedNumbers(normalizeNumberList(result), '');
    const closed = [];
    for (const a of active) {
      const cur = db.numbers.find((x) => x.id === a.id);
      if (cur && cur.to !== null) closed.push(cur);
    }
    for (const c of closed) {
      audit(c.ownerId, 'api_number_upstream_gone', `接口通道号码 ${c.phone} / ${c.app || ''} 已不在上游持有列表，自动释放本地记录`);
    }
    return closed.length;
  } catch (err) {
    console.warn('[api-number-sync] 同步上游号码列表失败：', err && err.message ? err.message : err);
    return 0;
  } finally { apiNumberSyncRunning = false; }
}
function initApiNumberReconciler() {
  syncApiNumbersFromUpstream({ force: true }).catch(() => {});
  if (apiNumberSyncTimer) return;
  apiNumberSyncTimer = setInterval(() => { syncApiNumbersFromUpstream().catch(() => {}); }, API_NUMBER_SYNC_INTERVAL_MS);
  if (apiNumberSyncTimer.unref) apiNumberSyncTimer.unref();
}
const WEB_NUMBER_EXPIRY_TICK_MS = 60 * 1000;
let webNumberExpiryTimer = null;
/** 定时清理网页端号码：服务启动先跑一次，此后每分钟一次（到期未订阅号 + 闲置未订阅且无短信号） */
function initWebNumberExpirySweeper() {
  if (webNumberExpiryTimer) return;
  try { sweepWebNumbersLifecycle(); } catch (err) { console.warn('[web-number-expiry] 启动清理异常：', err && err.message ? err.message : err); }
  webNumberExpiryTimer = setInterval(() => {
    try { sweepWebNumbersLifecycle(); } catch (err) { console.warn('[web-number-expiry] 定时清理异常：', err && err.message ? err.message : err); }
  }, WEB_NUMBER_EXPIRY_TICK_MS);
  if (webNumberExpiryTimer.unref) webNumberExpiryTimer.unref();
}
/** 网页端订阅/删除记录（按月，/web/getSubCodeNumberList；结构同第三方 getSubHistory：type=1 订阅 / 100 删除） */
async function webSubHistoryList(ym) {
  const out = [];
  let nextPage = '';
  for (let page = 0; page < 8; page++) {
    const r = await pingmeWebCall('/getSubCodeNumberList', { method: 'GET', params: { pageSize: 200, nextPage, ym: ym || currentMonthCN() } });
    if (!r.ok || !r.data) break;
    const list = Array.isArray(r.data.list) ? r.data.list : [];
    out.push(...list.filter((x) => x && typeof x === 'object'));
    nextPage = r.data.nextPage ? String(r.data.nextPage) : '';
    if (!nextPage || !list.length) break;
  }
  return out;
}
/** 合并官方第三方与网页端的订阅/删除记录（供「订阅记录」与恢复使用） */
async function pingmeMergedSubHistoryList(ym) {
  let apiList = [];
  let webList = [];
  try { apiList = (await pingmeSubHistoryList(ym)).list; } catch (err) { /* 第三方暂时不可用不影响网页端记录 */ }
  try { webList = await webSubHistoryList(ym); } catch (err) { /* 网页端未登录/异常时仍展示第三方记录 */ }
  const seen = new Set();
  const out = [];
  for (const h of apiList.concat(webList)) {
    if (!h || typeof h !== 'object') continue;
    const key = String(h._id || '') + '|' + normPhone(h.phone) + '|' + String(h.type) + '|' + String(h.date || '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h);
  }
  return { list: out, nextPage: '' };
}
/** 恢复号码后等待其出现在网页端账户号码列表（已订阅且未过期） */
async function waitPingmeWebNumberRestored(app, phone, maxTries, delayMs) {
  const tries = Number(maxTries) > 0 ? Number(maxTries) : 5;
  const gap = Number(delayMs) >= 0 ? Number(delayMs) : 800;
  const now = Date.now();
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, gap));
    try {
      const list = await webAccountNumbers(app);
      const hit = list.find((x) => x && normPhone(x.phone) === phone);
      if (hit) {
        const npdText = String(hit.nextPaymentDate || '');
        const npd = parseUpstreamDateMs(npdText);
        const looksExpired = /\bexpir|到期|过期/i.test(npdText) || (npd && npd <= now);
        if (!looksExpired) return hit;
      }
    } catch (err) { /* retry */ }
  }
  return null;
}
/** 决定网页端取号类型：1=可订阅月租号码；2=一次性号码（每条短信计费）。库中无记录时默认 1，由上游返回判定 */
function webNumberTypeFor(app, cc, requested) {
  const want = Number(requested);
  if (want === 1 || want === 2) return want;
  const id = String(app || '').trim().toLowerCase() + '|' + normCountryCode(cc);
  const row = (Array.isArray(db.appPrices) ? db.appPrices : []).find((r) => r && r.id === id);
  if (row) {
    const monthly = (row.firstUsd !== null && row.firstUsd !== undefined) || (row.smsUsd !== null && row.smsUsd !== undefined) || (row.subUsd !== null && row.subUsd !== undefined);
    if (monthly) return 1;
    if (row.oneTimeMinUsd !== null && row.oneTimeMinUsd !== undefined) return 2;
    return 0;
  }
  return 1;
}
/** 用官网该「项目 + 国家」资费补齐/刷新网页端号码记录的原价（月度：首条/后续/月租；一次性：每条短信按区间最高价记账，保守不亏） */
async function applyWebOfficialPricing(rec, app, cc, numberType) {
  if (!rec) return false;
  let official = null;
  try { official = await getOfficialQuote(app || rec.app, cc || rec.countryCode || 'AU'); } catch (err) { official = null; }
  if (!official) return false;
  const isOneTime = Number(numberType) === 2;
  mutate((s) => {
    const r = s.numbers.find((n) => n.id === rec.id);
    if (!r) return;
    const now = Date.now();
    let changed = false;
    if (isOneTime) {
      if (official.oneTimeMinUsd !== null && official.oneTimeMinUsd !== undefined || official.oneTimeMaxUsd !== null && official.oneTimeMaxUsd !== undefined) {
        const usd = official.oneTimeMaxUsd !== null && official.oneTimeMaxUsd !== undefined ? official.oneTimeMaxUsd : official.oneTimeMinUsd;
        r.lockPriceUsd = usd; r.lockPriceText = '$' + usd;
        r.codeRateUsd = usd; r.codeRateText = '$' + usd;
        r.subRentUsd = 0; r.subRentText = '$0';
        changed = true;
      }
    } else {
      if (official.firstUsd !== null && official.firstUsd !== undefined) { r.lockPriceUsd = official.firstUsd; r.lockPriceText = '$' + official.firstUsd; changed = true; }
      if (official.smsUsd !== null && official.smsUsd !== undefined) { r.codeRateUsd = official.smsUsd; r.codeRateText = '$' + official.smsUsd; changed = true; }
      if (official.subUsd !== null && official.subUsd !== undefined) { r.subRentUsd = official.subUsd; r.subRentText = '$' + official.subUsd; changed = true; }
    }
    if (changed) r.pricingAt = now;
  });
  return true;
}
/** 通过 PingMe 网页端取号（非 US/GB 地区）：返回 { rec, type }；失败按原因抛出可读 ApiError */
async function lockWebChannelNumber(user, app, cc, requestedType) {
  const type = webNumberTypeFor(app, cc, requestedType);
  if (!type) throw new ApiError(400, 'no_number_available', '该地区该项目暂无可用号码，请选择其他国家或项目');
  const r = await pingmeWebCall('/lockVerificationCodePhone', {
    method: 'GET',
    params: { app, code: cc, number: 'Get a New Number', needLog: 0, lastApp: '', lastNumber: '', numberType: type }
  });
  const num = (r.ok && r.data && r.data.number && typeof r.data.number === 'object') ? r.data.number : null;
  if (!num || !num.phone) {
    const msg = String(r.retmsg || (r.data && r.data.retmsg) || '').trim();
    if (isWebRiskCaptcha(r)) throw webRiskCaptchaError();
    if (Number(r.retcode) === 500000 || /暂无|没有可用|无可选/.test(msg)) {
      throw new ApiError(400, 'no_number_available', '该地区该项目暂无可用号码，请选择其他国家或项目');
    }
    if (Number(r.retcode) === 100023) {
      throw new ApiError(400, 'web_phone_required', 'PingMe 网页端需要先绑定手机号，请联系管理员在后台处理后重试');
    }
    throw new ApiError(400, 'lock_failed', msg || '获取号码失败，请稍后重试或更换地区');
  }
  const phone = normPhone(num.phone);
  if (!phone) throw new ApiError(502, 'upstream_no_number', '接口未返回号码，请稍后重试');
  const actualType = Number(num.numberType) === 2 ? 2 : type;
  const rec = bindNumber(phone, app, user.id, cc);
  mutate((s) => {
    const row = s.numbers.find((n) => n.id === rec.id);
    if (!row) return;
    row.channel = 'web';
    row.countryCode = cc;
    row.numberType = actualType;
    row.telCode = String(num.telCode || countryMeta(cc).telCode || '');
    row.subStatus = Number(num.subStatus) === 1 ? 1 : 0;
    if (num.nextPaymentDate) {
      row.nextPaymentDate = String(num.nextPaymentDate);
      const at = parseUpstreamDateMs(String(num.nextPaymentDate));
      if (at) row.nextPaymentAt = at;
    }
    delete row.expiresAt;
    delete row.expiresText;
  });
  await applyWebOfficialPricing(rec, app, cc, actualType);
  return { rec: db.numbers.find((n) => n.id === rec.id) || rec, type: actualType, num };
}
/** 后台定时保活：token 签发满 6 小时主动续期；若上次检测失效/异常，每个检查周期重试一次 */
async function pingmeWebKeepAliveTick() {
  if (pingmeWebKeepAliveRunning) return;
  const token = pingmeWebToken();
  if (!token) return;
  const w = pingmeWebState();
  const last = String(w.lastCheckStatus || (w.lastCheckOk === false ? 'invalid' : ''));
  const iat = decodeJwtIat(token);
  const age = iat ? Date.now() - iat * 1000 : PINGME_WEB_TOKEN_TTL_MS;
  const retryFailed = last === 'invalid' || last === 'error';
  if (age < PINGME_WEB_KEEPALIVE_AGE_MS && !retryFailed) return;
  pingmeWebKeepAliveRunning = true;
  try {
    const rf = await pingmeWebRefreshNow();
    if (rf.ok) console.log(`[pingme-web] 网页登录自动续期成功（${pingmeWebState().email || '-'}）`);
    else if (rf.invalid) console.warn(`[pingme-web] 网页登录已失效，请管理员在后台重新登录：${rf.error}`);
    else console.warn(`[pingme-web] 网页登录自动续期失败（下个周期重试）：${rf.error}`);
  } catch (err) {
    console.warn('[pingme-web] 自动续期异常：', err && err.message ? err.message : err);
  } finally {
    pingmeWebKeepAliveRunning = false;
  }
}
let pingmeWebKeepAliveTimer = null;
let pingmeWebKeepAliveKickoff = null;
let pingmeWebKeepAliveRunning = false;
function initPingmeWebKeepAlive() {
  if (pingmeWebKeepAliveTimer) return;
  pingmeWebKeepAliveTimer = setInterval(() => { pingmeWebKeepAliveTick().catch(() => {}); }, PINGME_WEB_KEEPALIVE_TICK_MS);
  if (pingmeWebKeepAliveTimer.unref) pingmeWebKeepAliveTimer.unref();
  // 启动 1 分钟后先检查一次（服务重启后若 token 已到龄会立即续期）
  pingmeWebKeepAliveKickoff = setTimeout(() => { pingmeWebKeepAliveTick().catch(() => {}); }, 60 * 1000);
  if (pingmeWebKeepAliveKickoff.unref) pingmeWebKeepAliveKickoff.unref();
}
/** 等待号码重新出现在上游有效列表（恢复后 getNumberList 回查） */
async function waitPingmeNumberRestored(phone, maxTries, delayMs) {
  const tries = Number(maxTries) > 0 ? Number(maxTries) : 5;
  const gap = Number(delayMs) >= 0 ? Number(delayMs) : 800;
  const now = Date.now();
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, gap));
    try {
      const result = await pingmeRequest('/thirdparty/getNumberList', { method: 'GET', query: { userId: CONFIG.pingme.userId } });
      const list = normalizeNumberList(result);
      const hit = list.find((x) => x && normPhone(x.phone !== undefined ? x.phone : x.number) === phone);
      if (hit) {
        const npdText = String(hit.nextPaymentDate || '');
        const npd = parseUpstreamDateMs(npdText);
        const looksExpired = /\bexpir/i.test(npdText) || (npd && npd <= now);
        if (!looksExpired) return hit;
      }
    } catch (err) { /* retry */ }
  }
  return null;
}
async function pingmeGetAppList() {
  const userId = CONFIG.pingme.userId;
  try {
    return await pingmeRequest('/thirdparty/getAppList', { method: 'POST', body: { userId } });
  } catch (err) {
    if (err instanceof ApiError && (err.code === 'upstream_http_405' || err.code === 'upstream_http_404')) {
      return await pingmeRequest('/thirdparty/getAppList', { method: 'GET', query: { userId } });
    }
    throw err;
  }
}
function normalizeAppList(result) {
  let list = result;
  if (list && !Array.isArray(list)) {
    list = list.list ?? list.apps ?? list.appList ?? list.items ?? list.data ?? list.records ?? null;
  }
  if (!Array.isArray(list) && result && typeof result === 'object') {
    const entries = Object.entries(result).filter(([, v]) => typeof v === 'string' || (v && typeof v === 'object'));
    if (entries.length) list = entries.map(([k, v]) => ({ app: k, name: typeof v === 'string' ? v : (v.name || v.appName || k) }));
  }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (typeof item === 'string') { const v = item.trim(); if (v) out.push({ app: v, name: v }); continue; }
    if (!item || typeof item !== 'object') continue;
    const app = String(item.app ?? item.appKey ?? item.appName ?? item.id ?? item.value ?? item.package ?? item.name ?? '').trim();
    const name = String(item.name ?? item.appName ?? item.title ?? item.label ?? item.desc ?? app).trim();
    const keyword = String(item.keyword ?? '').trim();
    if (app) out.push(keyword ? { app, name: name || app, keyword } : { app, name: name || app });
  }
  return out;
}
function extractCode(text) {
  const matches = String(text || '').match(/(?<!\d)\d{4,8}(?!\d)/g);
  return matches && matches.length ? matches[matches.length - 1] : '';
}

/* ------------------------------------------------------------------ *
 * 号码归属与短信归属（多用户隔离）
 * ------------------------------------------------------------------ */
function normPhone(value) { return String(value || '').replace(/\D/g, ''); }

/* ------------------------------------------------------------------ *
 * 短信计费网关：获取号码免费，短信按条按号码计价。
 * fee 省略时按兜底原价计算；对具体号码请传 smsFeeForRecord(rec)。
 * 余额低于该号码一条短信费用时只返回打码号码，完整号码与短信内容仅保存在服务端，
 * 所有展示接口一律不返回完整号码，避免只在前端打码被直接调接口绕过。
 * ------------------------------------------------------------------ */
function smsGate(user, fee) {
  const f = fee === undefined ? smsFeeForRecord(null) : Math.max(0, Math.round(Number(fee) || 0));
  const balance = Number(user && user.balanceFen !== undefined ? user.balanceFen : 0) || 0;
  return { fee: f, balance, gated: f > 0 && balance < f };
}
function maskPhoneNumber(phone, telCode) {
  const digits = normPhone(phone);
  if (!digits) return '';
  let cc = '', local = digits;
  const tel = String(telCode || '').replace(/\D/g, '');
  if (tel && digits.startsWith(tel) && digits.length > tel.length) {
    cc = '+' + tel; local = digits.slice(tel.length);
  } else if (digits.length === 11 && digits.charAt(0) === '1') { cc = '+1'; local = digits.slice(1); }
  else if (digits.length === 12 && digits.slice(0, 2) === '44') { cc = '+44'; local = digits.slice(2); }
  // 只保留后 4 位（如 +1 ******2836），其余每一位都打码，避免多账号并行猜号
  const stars = local.length > 4 ? local.length - 4 : 4;
  const tail = local.length > 4 ? local.slice(-4) : '';
  const maskedLocal = '*'.repeat(stars) + tail;
  return cc ? cc + ' ' + maskedLocal : maskedLocal;
}
/** 按号码记录打码：使用记录里保存的区号（网页端其他国家号码），避免只显示本地位数 */
function maskPhoneForRecord(rec) {
  const phone = rec && rec.phone !== undefined ? rec.phone : '';
  return maskPhoneNumber(phone, telCodeForRecord(rec));
}
function insufficientSmsError(gate) {
  const g = gate || smsGate(null);
  return new ApiError(402, 'insufficient_balance_for_sms',
    `余额不足，无法接收短信：每条短信 ${fenYuan(g.fee)}，当前余额 ${fenYuan(g.balance)}，请先充值后重试`);
}

/* 号码猜测防爆破：复用/订阅/取消订阅时输入错误号码会计入失败次数，超限锁定 15 分钟 */
const numberGuessState = new Map();
const GUESS_WINDOW_MS = 15 * 60 * 1000;
const GUESS_MAX_FAIL = 6;
function assertGuessAllowed(userId) {
  const st = numberGuessState.get(userId);
  if (st && st.blockedUntil && st.blockedUntil > Date.now()) {
    throw new ApiError(429, 'too_many_attempts', '号码尝试次数过多，请 15 分钟后再试');
  }
}
function recordGuessFailure(userId) {
  const now = Date.now();
  let st = numberGuessState.get(userId);
  if (!st) { st = { ts: [] }; numberGuessState.set(userId, st); }
  st.ts = (st.ts || []).filter((t) => now - t < GUESS_WINDOW_MS);
  st.ts.push(now);
  if (st.ts.length >= GUESS_MAX_FAIL) st.blockedUntil = now + GUESS_WINDOW_MS;
  if (numberGuessState.size > 5000) {
    for (const [k, v] of numberGuessState) {
      if (v.blockedUntil && v.blockedUntil <= now) numberGuessState.delete(k);
    }
  }
}

/** 推断号码所属国家：记录有 countryCode 时直接用，否则按区号（+44 / +1）判断 */
function inferCountryCode(rec) {
  if (rec && rec.countryCode) return String(rec.countryCode).trim().toUpperCase();
  const d = normPhone(rec && rec.phone);
  if (d.startsWith('44')) return 'GB';
  if (d.startsWith('1')) return 'US';
  return '';
}
/**
 * 获取号码前的资费报价：优先读取 PingMe 官网实时资费（按项目 + 国家），
 * 失败时回落到历史号码记录里同步到的原价（codeRate / lockPriceUsd / subRent），
 * 都没有时按基础参考价估算，再套用「原价 × 汇率 + 后台加价」。
 */
async function quoteForApp(app, countryCode) {
  const key = String(app || '').trim().toLowerCase();
  const cc = String(countryCode || '').trim().toUpperCase();
  const hasPricing = (n) => n && (
    (n.lockPriceUsd !== undefined && n.lockPriceUsd !== null) ||
    (n.codeRateUsd !== undefined && n.codeRateUsd !== null) ||
    (n.subRentUsd !== undefined && n.subRentUsd !== null) ||
    (n.monthRentUsd !== undefined && n.monthRentUsd !== null)
  );
  const byRecent = (arr) => arr.slice().sort((a, b) => Number(b.pricingAt || b.from || 0) - Number(a.pricingAt || a.from || 0));
  const mine = db.numbers.filter((n) => String(n.app || '').trim().toLowerCase() === key && hasPricing(n));
  const exact = cc ? byRecent(mine.filter((n) => inferCountryCode(n) === cc)) : [];
  const rest = byRecent(mine);
  const pick = (list, keys) => {
    for (const n of list) {
      for (const k of keys) {
        const v = n[k];
        if (v === undefined || v === null || v === '') continue;
        const num = Number(v);
        if (Number.isFinite(num) && num >= 0) return { v: num, n };
      }
    }
    return null;
  };
  const firstPick = pick(exact, ['lockPriceUsd']) || pick(rest, ['lockPriceUsd']);
  const smsPick = pick(exact, ['codeRateUsd']) || pick(rest, ['codeRateUsd']);
  const subPick = pick(exact, ['subRentUsd', 'monthRentUsd']) || pick(rest, ['subRentUsd', 'monthRentUsd']);
  const picks = [firstPick, smsPick, subPick].filter(Boolean);
  const official = await getOfficialQuote(key, cc);
  const choose = (officialVal, histPick) => {
    if (officialVal !== null && officialVal !== undefined && Number.isFinite(Number(officialVal))) return Number(officialVal);
    return histPick ? histPick.v : undefined;
  };
  const firstVal = choose(official && official.firstUsd, firstPick);
  const smsVal = choose(official && official.smsUsd, smsPick);
  const subVal = choose(official && official.subUsd, subPick);
  const merged = {};
  if (firstVal !== undefined) merged.lockPriceUsd = firstVal;
  if (smsVal !== undefined) merged.codeRateUsd = smsVal;
  if (subVal !== undefined) merged.subRentUsd = subVal;
  const firstSmsFen = firstSmsFeeForRecord(merged);
  const smsFen = smsFeeForRecord(merged);
  const subFen = subFeeForRecord(merged);
  const officialHas = !!(official && (
    (official.firstUsd !== null && official.firstUsd !== undefined) ||
    (official.smsUsd !== null && official.smsUsd !== undefined) ||
    (official.subUsd !== null && official.subUsd !== undefined) ||
    (official.oneTimeMinUsd !== null && official.oneTimeMinUsd !== undefined)
  ));
  let source = 'default';
  if (picks.length) source = 'app';
  if (picks.some((p) => exact.includes(p.n))) source = 'exact';
  if (officialHas) source = 'official';
  const pricedAt = Math.max.apply(null, [0].concat(picks.map((p) => Number(p.n.pricingAt || p.n.from || 0))));
  const out = {
    ok: true, app: String(app || '').trim(), countryCode: cc,
    channel: countryChannel(cc),
    lockFen: 0, lockText: fenYuan(0),
    firstSmsFen, firstSmsText: fenYuan(firstSmsFen),
    smsFen, smsText: fenYuan(smsFen),
    subFen, subText: fenYuan(subFen),
    hasFirst: firstVal !== undefined, hasSms: smsVal !== undefined, hasSub: subVal !== undefined,
    hasOneTime: false,
    source, official: officialHas, pricedAt,
    priceUpdatedAt: official && official.syncedAt ? official.syncedAt : 0
  };
  if (official && official.oneTimeMinUsd !== null && official.oneTimeMinUsd !== undefined) {
    const oneMin = usdToFen(official.oneTimeMinUsd) + Math.max(0, Math.round(Number(db.settings.priceSms || 0)));
    const oneMax = usdToFen(official.oneTimeMaxUsd !== null && official.oneTimeMaxUsd !== undefined ? official.oneTimeMaxUsd : official.oneTimeMinUsd) + Math.max(0, Math.round(Number(db.settings.priceSms || 0)));
    out.oneTimeMinFen = oneMin;
    out.oneTimeMaxFen = oneMax;
    out.oneTimeMinText = fenYuan(oneMin);
    out.oneTimeMaxText = fenYuan(oneMax);
    out.hasOneTime = true;
  }
  return out;
}
async function handleQuote(req, res, url) {
  requireUser(req);
  const rawApp = String(url.searchParams.get('app') || '').trim();
  const app = resolveAppKey(rawApp);
  const countryCode = String(url.searchParams.get('countryCode') || 'US').trim().toUpperCase();
  if (!app || app.length > 64) throw new ApiError(400, 'invalid_app', '请填写项目/应用标识');
  if (!isCountryEnabled(countryCode)) throw new ApiError(400, 'invalid_country', '该地区暂未开放，请选择其他地区');
  if (isAppHidden(app)) throw new ApiError(400, 'app_hidden', '暂时未支持该平台验证码');
  let q;
  try {
    q = await quoteForApp(app, countryCode);
  } catch (err) {
    if (isUnsupportedUpstreamErr(err)) throw appUnsupportedError();
    throw err;
  }
  // 网页端其他国家：只按官网该「项目 + 国家」真实资费报价，不回落默认价，避免把无号地区当成有号
  if (countryChannel(countryCode) === 'web' && !q.official) {
    throw new ApiError(400, 'country_unavailable', '该地区该项目暂无可用号码，请选择其他国家或项目');
  }
  sendJson(res, 200, Object.assign({}, q, { appNote: appNoteFor(app) }));
}
function activeOwnerRecord(phone) {
  const p = normPhone(phone);
  return p ? db.numbers.find((n) => n.phone === p && n.to === null) || null : null;
}
function closeOwnerRecord(rec, at) {
  if (!rec || rec.to !== null) return false;
  rec.to = typeof at === 'number' ? at : Date.now();
  return true;
}
function bindNumber(phone, app, ownerId, countryCode) {
  const p = normPhone(phone);
  if (!p) return null;
  let out = null;
  mutate((s) => {
    const active = s.numbers.find((n) => n.phone === p && n.to === null);
    if (active) {
      if (active.ownerId === ownerId) {
        if (app && active.app !== app) active.app = app;
        if (countryCode && !active.countryCode) active.countryCode = countryCode;
        active.seenAt = Date.now();
        out = active;
        return;
      }
      active.to = Date.now();
    }
    const now = Date.now();
    const rec = { id: 'n_' + rand(6), phone: p, app: String(app || ''), ownerId, from: now, to: null, seenAt: now };
    if (countryCode) rec.countryCode = countryCode;
    s.numbers.push(rec);
    out = rec;
  });
  return out;
}
/** 结合当前余额生成「获取号码」返回体：余额不足只给打码号码，绝不返回完整号码 */
function buildLockView(rec, user, extra) {
  const isWeb = !!(rec && rec.channel === 'web');
  const isOneTime = isWeb && Number(rec && rec.numberType) === 2;
  const firstFee = firstSmsFeeForRecord(rec);
  const smsFee = smsFeeForRecord(rec);
  const nextFee = nextSmsFeeForRecord(rec);
  const gate = smsGate(user, nextFee);
  const subFee = isOneTime ? 0 : subFeeForRecord(rec);
  const lockFee = 0; // 获取号码固定免费（号码不好用可重新获取）
  const view = {
    ok: true,
    id: rec.id,
    app: rec.app || '',
    channel: isWeb ? 'web' : 'api',
    countryCode: normCountryCode(rec.countryCode || inferCountryCode(rec)),
    numberType: isWeb ? (isOneTime ? 2 : 1) : undefined,
    oneTime: isOneTime,
    canSub: !isOneTime,
    masked: gate.gated,
    canReceive: !gate.gated,
    maskedNumber: maskPhoneForRecord(rec),
    number: gate.gated ? null : ('+' + rec.phone),
    firstSmsFeeFen: firstFee,
    firstSmsFeeText: fenYuan(firstFee),
    smsFeeFen: smsFee,
    smsFeeText: fenYuan(smsFee),
    subFeeFen: subFee,
    subFeeText: fenYuan(subFee),
    subscribed: Number(rec.subStatus) === 1,
    balanceFen: gate.balance,
    lockFeeFen: lockFee,
    lockFeeText: fenYuan(lockFee),
    chargedFen: lockFee
  };
  const idleAt = webNumberIdleReleaseAt(rec);
  if (idleAt) { view.idleReleaseAt = idleAt; view.idleReleaseText = formatDateTimeCN(idleAt); }
  if (gate.gated) {
    const feeLabel = rec && recordHasMessages(rec) ? `每条短信 ${fenYuan(gate.fee)}` : `首条短信 ${fenYuan(gate.fee)}`;
    view.message = `余额不足，无法接收短信：${feeLabel}，当前余额 ${fenYuan(gate.balance)}，充值后即可查看完整号码并接收短信`;
  }
  return Object.assign(view, extra || {});
}
/** 同项目重新获取新号码后，关闭并释放该用户在本项目下的旧号码，避免占额度与继续产生上游费用 */
function releaseSupersededNumbers(userId, app, keepPhone) {
  const a = String(app || '').toLowerCase();
  if (!a) return;
  const old = db.numbers.filter((n) => n.ownerId === userId && n.to === null && n.phone !== keepPhone && String(n.app || '').toLowerCase() === a);
  if (!old.length) return;
  mutate((s) => {
    const now = Date.now();
    for (const o of old) {
      const hit = s.numbers.find((n) => n.id === o.id);
      if (hit && hit.to === null) hit.to = now;
    }
  });
  for (const o of old) {
    // 尽力通知上游释放旧号码；失败不影响本地替换。网页端旧号调 unSubVerificationCodePhone（临时未订阅号上游会返回 100000，忽略）
    if (o.channel === 'web') {
      pingmeWebCall('/unSubVerificationCodePhone', { method: 'GET', params: { app: o.app || app, number: o.phone } }).catch(() => {});
    } else {
      pingmeRequest('/thirdparty/unLockNumber', { method: 'POST', body: { userId: CONFIG.pingme.userId, app: o.app || app, number: o.phone } }).catch(() => {});
    }
  }
}
function syncOwnedNumbers(upstreamNumbers, appFilter) {
  const present = new Set();
  for (const n of upstreamNumbers) {
    const p = normPhone(n && n.phone !== undefined ? n.phone : n && n.number);
    if (p) present.add(p);
  }
  const scope = String(appFilter || '').trim().toLowerCase();
  const GRACE = 10 * 60 * 1000; // 上游列表有延迟/短暂缺失，10 分钟内不判定号码已失效
  mutate((s) => {
    const now = Date.now();
    for (const rec of s.numbers) {
      if (rec.to !== null) continue;
      // 网页端号码不在第三方 getNumberList 里，由网页端通道单独管理有效期，绝不能被这里误关
      if (rec.channel === 'web') continue;
      if (scope && String(rec.app || '').toLowerCase() !== scope) continue;
      if (present.has(rec.phone)) { rec.seenAt = now; continue; }
      const lastSeen = Number(rec.seenAt || rec.from || 0);
      if (!lastSeen || now - lastSeen >= GRACE) {
        rec.to = now;
        if (!rec.releasedReason) rec.releasedReason = 'upstream_gone';
        if (!rec.releasedAt) rec.releasedAt = now;
      }
    }
  });
}
/**
 * 上游号码已恢复为有效订阅（subStatus=1 且未过期）时，把本地该用户已关闭的同号记录重新激活。
 * 典型场景：用户在 PingMe 网页端/后台手动恢复了号码，getNumberList 已能看到该号码，
 * 但本地记录仍是关闭状态（to!=null），导致「我的号码」看不到、订阅记录误显示为过期。
 * 只激活明确处于订阅中、非过期日，且当前未被任何活动记录占用的号码，避免误激活已释放/被他人占用的号码。
 * 返回被重新激活的记录数。
 */
function reactivateUpstreamOwnedNumbers(numbers, ownerId, scope) {
  if (!Array.isArray(numbers) || !numbers.length || !ownerId) return 0;
  const now = Date.now();
  const s_ = String(scope || '').trim().toLowerCase();
  let changed = 0;
  mutate((s) => {
    for (const item of numbers) {
      if (!item || typeof item !== 'object') continue;
      if (Number(item.subStatus) !== 1) continue; // 只认上游明确处于订阅中
      const npdText = String(item.nextPaymentDate || '');
      const npd = parseUpstreamDateMs(npdText);
      if (/\bexpir|expire|到期|过期/i.test(npdText) || (npd && npd <= now)) continue; // 跳过明确过期
      const p = normPhone(item.phone !== undefined ? item.phone : item.number);
      if (!p) continue;
      if (s.numbers.some((n) => n.phone === p && n.to === null)) continue; // 已有活动记录（本人或他人）则不动
      const cand = s.numbers
        .filter((n) => n.phone === p && n.ownerId === ownerId && n.to !== null && (!s_ || String(n.app || '').toLowerCase() === s_))
        .sort((a, b) => Number(b.to || b.from || 0) - Number(a.to || a.from || 0))[0];
      if (!cand) continue;
      cand.to = null;
      cand.seenAt = now;
      cand.restoredAt = now;
      cand.subStatus = 1;
      delete cand.expiresAt;
      delete cand.expiresText;
      delete cand.unsubscribedAt;
      if (npdText) cand.nextPaymentDate = npdText;
      if (npd) cand.nextPaymentAt = npd;
      applyUpstreamMeta(cand, item);
      changed++;
    }
  });
  return changed;
}
function requireOwnedNumber(user, app, number) {
  const rec = activeOwnerRecord(number);
  if (!rec || rec.ownerId !== user.id) throw new ApiError(404, 'number_not_owned', '号码不可用或不属于你，请重新获取');
  if (rec.app && app && rec.app.toLowerCase() !== String(app).trim().toLowerCase()) throw new ApiError(400, 'app_mismatch', '号码与所选项目不匹配');
  return rec;
}
function findNumberRecords(phone) {
  const p = normPhone(phone);
  if (!p) return [];
  let recs = db.numbers.filter((n) => n.phone === p);
  if (!recs.length && p.length >= 8) {
    // 兼容上游回调里带/不带国家码（+1 / +44）的号码写法
    const tail = p.slice(-9);
    recs = db.numbers.filter((n) => {
      const np = String(n.phone || '').replace(/\D/g, '');
      if (!np || np.length < 8) return false;
      return np.endsWith(tail) || p.endsWith(np) || np.endsWith(p);
    });
  }
  return recs;
}
/** 找一条短信所属号码的记录（用于按号码读取 PingMe 原价计算短信费） */
function ownerNumberRecordForMessage(m, userId) {
  const recs = findNumberRecords(m && m.to).filter((n) => n.ownerId === userId);
  if (!recs.length) return null;
  return recs.find((n) => n.to === null) || recs.slice().sort((a, b) => (b.from || 0) - (a.from || 0))[0];
}
function messageTs(m) {
  const t = Number(m && m.receivedAt);
  if (t > 0) return t;
  const p = Date.parse(String((m && m.time) || ''));
  return Number.isFinite(p) ? p : 0;
}
function messageToRecord(m, rec) {
  const to = normPhone(m && m.to), p = normPhone(rec && rec.phone);
  if (!to || !p) return false;
  if (to === p) return true;
  return (p.length >= 8 && to.endsWith(p)) || (to.length >= 8 && p.endsWith(to)) || (p.length >= 9 && to.endsWith(p.slice(-9)));
}
/** 短信是否属于「该用户这个号码」：同一持有人同一号码跨取消订阅/恢复/重新获取的多次记录共享短信历史 */
function messageBelongsToRecord(m, rec) {
  return !!m && !!rec && m.ownerId === rec.ownerId && messageToRecord(m, rec);
}
/** 该号码在这段使用期内是否已收到过短信（用于判断下一条短信是首条还是后续；跨恢复记录也不重置） */
function recordHasMessages(rec) {
  if (!rec) return false;
  return db.messages.some((m) => messageBelongsToRecord(m, rec));
}
/** 一条短信是否是「该用户这个号码」的第一条短信（按时间最早判断，与扣费先后无关；恢复同号码不重置首条计数） */
function isFirstMessageForRecord(m, rec) {
  if (!m || !rec) return false;
  let earliest = null, earliestTs = Infinity;
  for (const x of db.messages) {
    if (!messageBelongsToRecord(x, rec)) continue;
    const ts = messageTs(x);
    if (ts < earliestTs || (ts === earliestTs && (!earliest || String(x.id) < String(earliest.id)))) {
      earliest = x; earliestTs = ts;
    }
  }
  return !earliest || earliest.id === m.id;
}
/** 一条短信的售价：所属号码的首条短信与后续每条分别计价 */
function smsFeeForMessage(m, userId) {
  const rec = ownerNumberRecordForMessage(m, userId);
  if (!rec) return smsFeeForRecord(null);
  return isFirstMessageForRecord(m, rec) ? firstSmsFeeForRecord(rec) : smsFeeForRecord(rec);
}
/** 该号码下一条短信的售价：还没收到过短信按首条价，收到过按后续每条价 */
function nextSmsFeeForRecord(rec) {
  if (!rec) return firstSmsFeeForRecord(null);
  return recordHasMessages(rec) ? smsFeeForRecord(rec) : firstSmsFeeForRecord(rec);
}
/**
 * 解析 PingMe 回调时间：上游回调 time 常为无时区的 UTC 文本（如 "2026-12-21 15:22:03"，对应北京时间 23:22:03），
 * 不能按服务器本地时区解析；纯数字按秒/毫秒时间戳处理。
 */
function parseCallbackTimeMs(value) {
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  const s = String(value).trim();
  if (/^\d{10,13}$/.test(s)) { const n = Number(s); return n < 1e12 ? n * 1000 : n; }
  const bare = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/);
  if (bare) {
    return Date.UTC(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3]), Number(bare[4]), Number(bare[5]), Number(bare[6] || 0), Number((bare[7] || '0').padEnd(3, '0')));
  }
  return Date.parse(s);
}
/** 把回调里的无时区时间文本补成 UTC ISO（带 Z），供前端按浏览器本地时区正确显示 */
function normalizeCallbackTimeText(value) {
  if (value === null || value === undefined || value === '') return '';
  const s = String(value).trim();
  const bare = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/);
  if (bare) {
    const p = (n, w) => String(n).padStart(w, '0');
    const ms = bare[7] ? '.' + String(bare[7]).padEnd(3, '0') : '';
    return `${p(bare[1], 4)}-${p(bare[2], 2)}-${p(bare[3], 2)}T${p(bare[4], 2)}:${p(bare[5], 2)}:${p(bare[6] || 0, 2)}${ms}Z`;
  }
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    const d = new Date(n < 1e12 ? n * 1000 : n);
    return isNaN(d.getTime()) ? s : d.toISOString();
  }
  return s;
}
function resolveMessageOwner(phone, time) {
  const recs = findNumberRecords(phone);
  if (!recs.length) return null;
  let ts = parseCallbackTimeMs(time);
  if (!Number.isFinite(ts)) ts = NaN;
  if (Number.isFinite(ts)) {
    const hit = recs.find((n) => ts >= (n.from || 0) && (n.to === null || ts < n.to));
    if (hit) return hit.ownerId;
  }
  const active = recs.find((n) => n.to === null);
  if (active) return active.ownerId;
  // 记录已关闭（过期/释放），若短信在关闭后 24 小时内到达，仍归属最近一次持有人
  const latest = recs.slice().sort((a, b) => (b.from || 0) - (a.from || 0))[0];
  if (latest) {
    const ref = Number.isFinite(ts) ? ts : Date.now();
    if (!latest.to || ref - latest.to < 24 * 3600 * 1000) return latest.ownerId;
  }
  return null;
}
function trimMessages() {
  const counts = new Map();
  const kept = [];
  for (let i = db.messages.length - 1; i >= 0; i--) {
    const m = db.messages[i];
    const key = m.ownerId || '_unowned';
    const count = counts.get(key) || 0;
    if (count >= MAX_MESSAGES_PER_OWNER) continue;
    counts.set(key, count + 1);
    kept.push(m);
    if (kept.length >= MAX_MESSAGES_TOTAL) break;
  }
  db.messages = kept.reverse();
}

/* ------------------------------------------------------------------ *
 * 静态资源
 * ------------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8'
};
// 允许搜索引擎站点所有权验证文件（Google / 百度 / Bing / 搜狗 / 360 / Yandex）
const SEO_VERIFY_FILE = /^\/(?:google[A-Za-z0-9_-]+\.html|baidu_verify_[A-Za-z0-9_-]+\.html|BingSiteAuth\.xml|(?:sogou|so\.com|360|yandex)_[A-Za-z0-9_-]+\.html)$/;
const STATIC_ALLOW = /^\/(?:index\.html|admin\.html|helper\.js|admin\.js|terms\.html|privacy\.html|assets\/[A-Za-z0-9._-]+\.(?:png|svg|webp|jpg|jpeg|gif|css|js)|(?:guides|numbers|solutions)\/(?:[a-z0-9-]+\.html|)|en\/(?:index\.html|(?:guides|numbers|solutions)\/(?:[a-z0-9-]+\.html|))?)$/;
function publicSiteBase(req) {
  return String(CONFIG.publicBaseUrl || requestOrigin(req) || 'https://www.911f.top').replace(/\/+$/, '');
}
function serveStatic(req, res, rawPath) {
  let pathname;
  try { pathname = decodeURIComponent(rawPath); } catch { return sendText(res, 400, 'Bad Request'); }
  if (pathname === '/') pathname = '/index.html';
  // 后台入口：/admin 与 /admin/ 都指向同一个登录页 admin.html
  if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html';
  if (pathname === '/en' || pathname === '/en/') pathname = '/en/index.html';
  if (/^\/(?:guides|numbers|solutions|en\/guides|en\/numbers|en\/solutions)\/$/.test(pathname)) pathname += 'index.html';
  if (pathname === '/favicon.ico') {
    res.writeHead(301, { Location: '/assets/favicon.svg', 'Cache-Control': 'public, max-age=86400' });
    return res.end();
  }
  if (pathname === '/robots.txt') {
    const base = publicSiteBase(req);
    const text = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /admin.html',
      'Disallow: /api/',
      'Disallow: /.well-known/acme-challenge/',
      '',
      'Sitemap: ' + base + '/sitemap.xml',
      ''
    ].join('\n');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    return res.end(req.method === 'HEAD' ? undefined : text);
  }
  if (pathname === '/sitemap.xml') {
    const base = publicSiteBase(req);
    fs.readFile(path.join(ROOT, 'sitemap.xml'), 'utf8', (err, content) => {
      if (err) return sendText(res, 404, 'Not Found');
      const xml = base === 'https://www.911f.top' ? content : content.replace(/https:\/\/www\.911f\.top/g, base);
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : xml);
    });
    return;
  }
  const isVerifyFile = SEO_VERIFY_FILE.test(pathname);
  if (!STATIC_ALLOW.test(pathname) && !isVerifyFile) return sendText(res, 404, 'Not Found');
  const filePath = path.join(ROOT, pathname);
  if (!filePath.startsWith(ROOT + path.sep)) return sendText(res, 404, 'Not Found');
  fs.readFile(filePath, (err, content) => {
    if (err) return sendText(res, 404, 'Not Found');
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ext === '.png' || ext === '.webp' || ext === '.svg' || ext === '.jpg' ? 'public, max-age=3600' : 'no-cache'
    };
    if (pathname === '/admin.html') headers['X-Robots-Tag'] = 'noindex, nofollow';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    res.end(content);
  });
}

/* ------------------------------------------------------------------ *
 * PingMe 代理接口（均需登录）
 * ------------------------------------------------------------------ */
function pingmeCountryStatusList() {
  return enabledCountries().map((cc) => {
    const meta = countryMeta(cc);
    return { code: cc, name: meta.name, telCode: meta.telCode, channel: countryChannel(cc) };
  });
}
function handleStatus(req, res) {
  const user = requireUser(req);
  const fees = displayFeesForUser(user.id);
  const notes = appNotesMap();
  for (const h of hiddenAppsSet()) delete notes[h];
  sendJson(res, 200, {
    ok: true, configured: pingmeConfigured(), apiBase: CONFIG.pingme.base,
    requireEmailVerify: CONFIG.compliance.requireEmailVerify,
    captchaRequired: CONFIG.compliance.captchaRequired,
    mailDriver: mailer.getConfig().driver,
    countries: pingmeCountryStatusList(),
    appNotes: notes,
    prices: {
      lockText: fenYuan(0), firstSmsText: fenYuan(fees.firstSmsFen), subText: fenYuan(fees.subFen), smsText: fenYuan(fees.smsFen)
    }
  });
}
/* ---------------- 前台隐藏项目（后台「平台原价」逐平台隐藏，隐藏后前台搜索不到、不能新取号） ---------------- */
function hiddenAppsSet() {
  const raw = db.settings && Array.isArray(db.settings.hiddenApps) ? db.settings.hiddenApps : [];
  const set = new Set();
  for (const a of raw) {
    const k = String(a || '').trim().toLowerCase();
    if (k) set.add(k);
  }
  return set;
}
function isAppHidden(app) {
  const k = String(app || '').trim().toLowerCase();
  return Boolean(k && hiddenAppsSet().has(k));
}
/* ---------------- 前台项目（平台）备注说明：后台「平台原价」逐平台维护，按 app 标识全局生效 ---------------- */
const APP_NOTE_MAX = 500;
function appNotesMap() {
  const raw = db.settings && db.settings.appNotes;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const k of Object.keys(raw)) {
    const key = normalizeAppToken(k);
    const text = String(raw[k] === null || raw[k] === undefined ? '' : raw[k]).replace(/\r\n?/g, '\n').trim();
    if (key && text) out[key] = text.slice(0, APP_NOTE_MAX);
  }
  return out;
}
function appNoteFor(app) {
  const key = normalizeAppToken(app);
  return key ? (appNotesMap()[key] || '') : '';
}
function handleAdminAppNote(req, res, body) {
  requireAdmin(req);
  const app = resolveAppKey(String((body && body.app) || '').trim());
  if (!app || app.length > 64) throw new ApiError(400, 'invalid_app', '项目标识不正确');
  const note = String((body && body.note) === undefined || (body && body.note) === null ? '' : body.note).replace(/\r\n?/g, '\n').trim();
  if (note.length > APP_NOTE_MAX) throw new ApiError(400, 'note_too_long', `备注说明最多 ${APP_NOTE_MAX} 个字符`);
  const key = app.toLowerCase();
  mutate((s) => {
    if (!s.settings.appNotes || typeof s.settings.appNotes !== 'object' || Array.isArray(s.settings.appNotes)) s.settings.appNotes = {};
    if (note) s.settings.appNotes[key] = note;
    else delete s.settings.appNotes[key];
  });
  audit('', 'app_note', `${note ? '设置' : '清除'}平台备注 ${app}${note ? '：' + note.slice(0, 80) : ''}`, req);
  sendJson(res, 200, { ok: true, app, note, appNotes: appNotesMap() });
}
/** 把用户输入的项目写法（app 标识、平台名称、带括号说明的名称，如 "ChatGPT (推荐选英国+44)"）归一为 app 标识 */
function normalizeAppToken(v) {
  return String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
}
function stripAppNameNote(v) {
  return normalizeAppToken(v).replace(/\s*[（(][^()（）]*[)）]\s*$/g, '').trim();
}
function resolveAppKey(raw) {
  const rawTrim = String(raw || '').trim();
  const key = normalizeAppToken(rawTrim);
  if (!key) return '';
  const stripped = stripAppNameNote(rawTrim);
  const rows = Array.isArray(db.appPrices) ? db.appPrices : [];
  // 1) 完全匹配 app 标识（保留原库内的大小写写法）
  let hit = rows.find((r) => r && r.app && normalizeAppToken(r.app) === key);
  if (hit) return String(hit.app).trim();
  // 2) 用户填的是平台展示名（可能带括号备注）
  hit = rows.find((r) => {
    if (!r) return false;
    const n = normalizeAppToken(r.name || r.app);
    return n === key || (stripped && stripAppNameNote(r.name || r.app) === stripped);
  });
  if (hit) return String(hit.app).trim();
  // 3) 去括号后的写法匹配 app 标识
  if (stripped && stripped !== key) {
    hit = rows.find((r) => r && normalizeAppToken(r.app) === stripped);
    if (hit) return String(hit.app).trim();
  }
  // 4) 隐藏列表里的别名
  for (const h of hiddenAppsSet()) {
    if (h === key || (stripped && h === stripped)) return h;
  }
  return rawTrim;
}
function appUnsupportedError() {
  return new ApiError(400, 'app_unsupported', '暂时未支持该平台验证码');
}
function isUnsupportedUpstreamErr(err) {
  const msg = String((err && err.message) || '');
  const code = Number(err && err.code === 'retcode_100000' ? 100000 : NaN);
  return code === 100000 || /接口内部错误/.test(msg);
}
function handleAdminAppVisibility(req, res, body) {
  requireAdmin(req);
  const app = String((body && body.app) || '').trim();
  if (!app || app.length > 64) throw new ApiError(400, 'invalid_app', '项目标识不正确');
  const hidden = body && (body.hidden === true || body.hidden === 1 || body.hidden === '1' || body.hidden === 'true');
  const key = app.toLowerCase();
  mutate((s) => {
    if (!Array.isArray(s.settings.hiddenApps)) s.settings.hiddenApps = [];
    const set = new Set(s.settings.hiddenApps.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean));
    if (hidden) set.add(key); else set.delete(key);
    s.settings.hiddenApps = Array.from(set);
  });
  audit('', 'app_visibility', `${hidden ? '隐藏' : '启用'}平台 ${app}（前台${hidden ? '不显示' : '显示'}）`, req);
  sendJson(res, 200, { ok: true, app, hidden, hiddenApps: Array.from(hiddenAppsSet()) });
}
/** 用官网原价库（jm_app_prices）补齐第三方 getAppList 里缺失的项目，如 openai/codex（Codex） */
function appsFromPriceLibrary() {
  const banned = new Set((CONFIG.compliance.bannedApps || []).map((x) => String(x).toLowerCase()));
  const seen = new Set();
  const out = [];
  const rows = Array.isArray(db.appPrices) ? db.appPrices : [];
  for (const r of rows) {
    const app = String((r && r.app) || '').trim();
    const key = app.toLowerCase();
    if (!app || seen.has(key) || banned.has(key)) continue;
    seen.add(key);
    out.push({ app, name: String((r && r.name) || app).trim() || app });
  }
  return out;
}
function mergePriceApps(apps) {
  const banned = new Set((CONFIG.compliance.bannedApps || []).map((x) => String(x).toLowerCase()));
  const seen = new Set();
  const merged = [];
  for (const a of apps || []) {
    const key = String((a && a.app) || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(a);
  }
  for (const a of appsFromPriceLibrary()) {
    const key = a.app.toLowerCase();
    if (seen.has(key) || banned.has(key)) continue;
    seen.add(key);
    merged.push(a);
  }
  return merged;
}
async function handleApps(req, res) {
  requireUser(req);
  let result = null;
  let upstreamError = null;
  try {
    result = await pingmeGetAppList();
  } catch (err) {
    upstreamError = err;
  }
  const rawList = normalizeAppList(result);
  const apps = mergePriceApps(rawList).filter((a) => !hiddenAppsSet().has(String((a && a.app) || '').trim().toLowerCase()));
  if (!apps.length) {
    if (upstreamError) throw upstreamError;
    const payload = { ok: true, apps: [], raw: result };
    sendJson(res, 200, payload);
    return;
  }
  const payload = { ok: true, apps };
  if (!rawList.length) payload.raw = result;
  sendJson(res, 200, payload);
}
async function handleLock(req, res) {
  const user = requireUser(req);
  const body = await readJsonBody(req);
  const app = resolveAppKey(body.app);
  const number = String(body.number || '').trim();
  const countryCode = String(body.countryCode || 'US').trim().toUpperCase();
  if (!app || app.length > 64) throw new ApiError(400, 'invalid_app', '请填写项目/应用标识');
  if (CONFIG.compliance.bannedApps.includes(app.toLowerCase())) throw new ApiError(403, 'app_banned', '该项目不在允许接码范围内');
  if (isAppHidden(app)) throw new ApiError(400, 'app_hidden', '暂时未支持该平台验证码');
  if (!isCountryEnabled(countryCode)) throw new ApiError(400, 'invalid_country', '该地区暂未开放，请选择其他地区');
  if (number && !/^[0-9+*#]{1,32}$/.test(number)) throw new ApiError(400, 'invalid_number', '号码格式不正确');
  // 网页端通道（AU/CA/HK/JP 等非 US/GB 地区）：取号/订阅/取消/恢复/拉短信全部走后台已登录的 PingMe 网页端接口
  if (countryChannel(countryCode) === 'web') {
    if (number) throw new ApiError(400, 'reuse_unsupported', '该地区暂不支持复用旧号码，请留空重新获取新号码');
    assertBillingActive(user, 0);
    checkQuota(user, app);
    let locked;
    try {
      locked = await lockWebChannelNumber(user, app, countryCode, body.numberType);
    } catch (err) {
      if (isUnsupportedUpstreamErr(err)) throw appUnsupportedError();
      throw err;
    }
    const rec = locked.rec;
    recordLockUse(rec && rec.id);
    releaseSupersededNumbers(user.id, app, rec.phone);
    audit(user.id, 'lock', `获取号码 ${rec.phone} / ${app} / ${countryCode}（网页端${locked.type === 2 ? '一次性' : '月度'}）`, req);
    const pricedRec = db.numbers.find((n) => n.id === rec.id) || rec;
    const fresh = walletOf(user.id) || user;
    sendJson(res, 200, buildLockView(pricedRec, fresh, { price: null }));
    return;
  }
  assertBillingActive(user, 0); // 获取号码固定免费，不再校验/扣除锁号费
  if (number) {
    // 复用旧号码必须带完整号码；余额不足该号码的短信费时直接拦截，既提示充值也避免被用来试探号码
    const reusePhone = normPhone(number);
    const reuseRec = activeOwnerRecord(reusePhone);
    const gate = smsGate(user, nextSmsFeeForRecord(reuseRec && reuseRec.ownerId === user.id ? reuseRec : null));
    if (gate.gated) throw insufficientSmsError(gate);
    assertGuessAllowed(user.id);
    const phone = reusePhone;
    const everOwned = db.numbers.some((n) => n.phone === phone && n.ownerId === user.id);
    if (!everOwned || (reuseRec && reuseRec.ownerId !== user.id)) {
      recordGuessFailure(user.id);
      throw new ApiError(404, 'number_not_owned', '号码不可用或不属于你，请留空获取新号码');
    }
  }
  if (!number) checkQuota(user, app);
  let result;
  try {
    result = await pingmeRequest('/thirdparty/lockNumber', {
      method: 'POST', body: { userId: CONFIG.pingme.userId, app, number, countryCode }
    });
  } catch (err) {
    if (isUnsupportedUpstreamErr(err)) throw appUnsupportedError();
    throw err;
  }
  const rawNumber = result && result.number !== undefined ? result.number : (number ? normPhone(number) : '');
  const phone = normPhone(rawNumber);
  if (!phone) throw new ApiError(502, 'upstream_no_number', '接口未返回号码，请稍后重试');
  const rec = bindNumber(phone, app, user.id, number ? '' : countryCode);
  if (!number) {
    recordLockUse(rec && rec.id);
    releaseSupersededNumbers(user.id, app, phone);
  }
  // 记录 PingMe 首条短信原价（lockNumber.price）：新号码写入；复用旧号码保留首次记录
  const lockPriceUsd = result ? parseUsdPrice(result.price) : null;
  if (lockPriceUsd !== null) {
    mutate((s) => {
      const r = s.numbers.find((n) => n.id === rec.id);
      if (!r) return;
      if (!number || r.lockPriceUsd === undefined || r.lockPriceUsd === null) {
        r.lockPriceUsd = lockPriceUsd;
        r.lockPriceText = String(result.price);
      }
    });
  }
  // 回查该号码在 PingMe 的 codeRate / subRent，按号码计算最终售价；刚锁号列表可能延迟，后台再补查
  const pricedOk = await hydrateNumberPricing(rec, app);
  const curPricing = db.numbers.find((n) => n.id === rec.id);
  if (!curPricing || curPricing.lockPriceUsd == null || curPricing.codeRateUsd == null || curPricing.subRentUsd == null) {
    await seedPricingFromOfficial(rec, app, inferCountryCode(rec) || countryCode || 'US');
  }
  if (!pricedOk) {
    const timer = setTimeout(() => {
      const latest = db.numbers.find((n) => n.id === rec.id);
      if (latest && latest.to === null) hydrateNumberPricing(latest, app, { retries: 3, delay: 900 });
    }, 1200);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
  const pricedRec = db.numbers.find((n) => n.id === rec.id) || rec;
  audit(user.id, 'lock', `获取号码 ${phone} / ${app}`, req);
  const fresh = walletOf(user.id) || user;
  sendJson(res, 200, buildLockView(pricedRec, fresh, { price: null }));
}
function handleLockStatus(req, res, url) {
  const user = requireUser(req);
  sweepWebNumbersLifecycle();
  const id = String(url.searchParams.get('id') || '').trim();
  const rec = id ? db.numbers.find((n) => n.id === id && n.ownerId === user.id) : null;
  if (!rec || rec.to !== null) throw new ApiError(404, 'number_expired', '该号码已失效，请重新获取');
  sendJson(res, 200, buildLockView(rec, user, { active: true }));
}
async function handleNumbers(req, res, url) {
  const user = requireUser(req);
  sweepWebNumbersLifecycle();
  const app = String(url.searchParams.get('app') || '').trim();
  let numbers = [];
  let apiError = null;
  try {
    const result = await pingmeRequest('/thirdparty/getNumberList', { method: 'GET', query: { userId: CONFIG.pingme.userId, app } });
    numbers = normalizeNumberList(result);
    // 上游已重新生效的号码（如用户在 PingMe 后台手动恢复）先重新激活本地关闭记录，
    // 否则 activeOwnerRecord 找不到、前端「我的号码」看不到该号码
    reactivateUpstreamOwnedNumbers(numbers, user.id, app);
    syncOwnedNumbers(numbers, app); // 内部跳过 channel='web' 的网页端号码
    // 同步 PingMe 当前的 codeRate / subRent / 订阅与到期信息到号码记录
    rememberUpstreamPricing(numbers, user.id, app);
  } catch (err) {
    apiError = err;
  }
  // 网页端通道：同步网页端账户下已订阅/保留的号码（仅更新本地记录的订阅状态/费率；不会用账户列表关闭临时未订阅号）
  const webRecs = db.numbers.filter((n) => n && n.to === null && n.ownerId === user.id && n.channel === 'web' && (!app || String(n.app || '').toLowerCase() === app.toLowerCase()));
  if (webRecs.length && pingmeWebToken()) {
    const webApps = Array.from(new Set(webRecs.map((n) => String(n.app || '').trim()).filter(Boolean)));
    for (const wa of webApps) {
      try {
        const acc = await webAccountNumbers(wa);
        if (!acc.length) continue;
        reactivateUpstreamOwnedNumbers(acc, user.id, wa);
        for (const item of acc) {
          const p = normPhone(item.phone);
          const rec = p ? activeOwnerRecord(p) : null;
          if (!rec || rec.ownerId !== user.id || rec.channel !== 'web' || String(rec.app || '').toLowerCase() !== wa.toLowerCase()) continue;
          mutate((s) => {
            const r = s.numbers.find((n) => n.id === rec.id);
            if (r) applyUpstreamPricing(r, item);
          });
        }
      } catch (err) { /* 网页端列表读取失败不影响本地已有网页端号码展示 */ }
    }
  }
  if (apiError && !webRecs.length) throw apiError;
  // 合并列表：第三方 getNumberList 返回的 API 号码 + 本地活跃的网页端号码
  const items = numbers.slice();
  for (const rec of webRecs) {
    if (items.some((x) => x && normPhone(x.phone !== undefined ? x.phone : x.number) === rec.phone)) continue;
    items.push({
      phone: rec.phone, app: rec.app, subStatus: Number(rec.subStatus) === 1 ? 1 : 0,
      nextPaymentDate: Number(rec.subStatus) === 1 ? (rec.nextPaymentDate || '') : '',
      numberType: Number(rec.numberType) === 2 ? 2 : 1, channel: 'web', countryCode: rec.countryCode || ''
    });
  }
  const out = [];
  let minSms = null;
  let minSub = null;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const p = normPhone(item.phone !== undefined ? item.phone : item.number);
    const rec = p ? activeOwnerRecord(p) : null;
    if (!rec || rec.ownerId !== user.id) continue;
    const isWeb = rec.channel === 'web';
    const isOneTime = isWeb && Number(rec.numberType) === 2;
    const fee = smsFeeForRecord(rec);
    const firstFee = firstSmsFeeForRecord(rec);
    const subFee = isOneTime ? 0 : subFeeForRecord(rec);
    const gate = smsGate(user, nextSmsFeeForRecord(rec));
    const copy = Object.assign({}, item);
    const maskedText = maskPhoneForRecord(rec);
    const subscribedNow = Number(rec.subStatus) === 1;
    copy.id = rec.id;
    copy.app = copy.app || rec.app || '';
    copy.channel = isWeb ? 'web' : 'api';
    copy.countryCode = normCountryCode(rec.countryCode || copy.countryCode || '');
    copy.oneTime = isOneTime;
    copy.canSub = !isOneTime;
    copy.subStatus = subscribedNow ? 1 : 0;
    copy.firstSmsFeeFen = firstFee;
    copy.firstSmsFeeText = fenYuan(firstFee);
    copy.smsFeeFen = fee;
    copy.smsFeeText = fenYuan(fee);
    copy.subFeeFen = subFee;
    copy.subFeeText = fenYuan(subFee);
    copy.masked = gate.gated;
    copy.canReceive = !gate.gated;
    const expireDate = formatDateCN(rec.expiresAt);
    if (expireDate) { copy.expireDate = expireDate; copy.expireText = expireDate; }
    const idleAt = webNumberIdleReleaseAt(rec);
    if (idleAt) { copy.idleReleaseAt = idleAt; copy.idleReleaseText = formatDateTimeCN(idleAt); }
    if (subscribedNow) {
      if (!copy.nextPaymentDate && rec.nextPaymentDate) copy.nextPaymentDate = rec.nextPaymentDate;
    } else {
      copy.nextPaymentDate = '';
    }
    if (gate.gated) {
      copy.phone = maskedText;
      if (copy.number !== undefined) copy.number = maskedText;
      // 兜底：上游若返回了其他包含完整号码的字段，也一并替换成打码号码
      for (const k of Object.keys(copy)) {
        const v = copy[k];
        if (typeof v === 'string' && v.length >= 8 && normPhone(v).includes(p)) {
          copy[k] = v.split(p).join(maskedText).replace(/\+?\d[\d\s-]{6,}/, (m) => (normPhone(m) === p ? maskedText : m));
        }
      }
    } else if (copy.phone === undefined || copy.phone === null || copy.phone === '') {
      copy.phone = p;
    }
    out.push(copy);
    minSms = minSms === null ? fee : Math.min(minSms, fee);
    if (!isOneTime) minSub = minSub === null ? subFee : Math.min(minSub, subFee);
  }
  const topFee = minSms === null ? smsFeeForRecord(null) : minSms;
  const topGate = smsGate(user, topFee);
  sendJson(res, 200, {
    ok: true, numbers: out,
    masked: out.length ? out.every((o) => o.masked) : topGate.gated,
    canReceive: out.length ? out.some((o) => o.canReceive) : !topGate.gated,
    smsFeeFen: topFee, smsFeeText: fenYuan(topFee),
    subFeeFen: minSub === null ? subFeeForRecord(null) : minSub,
    balanceFen: topGate.balance
  });
}
function readSubParams(body) {
  const app = String(body.app || '').trim();
  const number = String(body.number || '').trim();
  if (!app || app.length > 64) throw new ApiError(400, 'invalid_app', '项目/应用标识不能为空');
  if (!number || number.length > 40) throw new ApiError(400, 'invalid_number', '号码不能为空');
  return { app, number };
}
async function handleSub(req, res) {
  const user = requireUser(req);
  const { app, number } = readSubParams(await readJsonBody(req));
  // 先按兜底月租校验余额再校验号码归属：余额不足时不暴露号码是否存在，避免被当作号码猜测接口
  const prePrice = subFeeForRecord(null);
  if (!(prePrice > 0)) throw new ApiError(503, 'pricing_missing', '订阅资费尚未配置，暂不能订阅，请联系管理员在后台设置价格');
  assertBillingActive(user, prePrice);
  assertGuessAllowed(user.id);
  let rec;
  try { rec = requireOwnedNumber(user, app, number); }
  catch (err) { if (err && err.code === 'number_not_owned') recordGuessFailure(user.id); throw err; }
  // 网页端通道号码（非 US/GB 地区）：订阅走 /web/subVerificationCodePhone；一次性号码不支持订阅
  if (rec.channel === 'web') {
    if (Number(rec.numberType) === 2) throw new ApiError(400, 'one_time_no_sub', '一次性号码无需订阅，收到验证码后会自动失效');
    if (rec.subRentUsd === undefined || rec.subRentUsd === null) {
      await applyWebOfficialPricing(rec, app, rec.countryCode || '', 1);
      rec = db.numbers.find((n) => n.id === rec.id) || rec;
    }
    const webPrice = subFeeForRecord(rec);
    assertBillingActive(walletOf(user.id) || user, webPrice);
    const sr = await pingmeWebCall('/subVerificationCodePhone', { method: 'GET', params: { app, number: rec.phone } });
    if (isWebRiskCaptcha(sr)) throw webRiskCaptchaError();
    if (!sr.ok) throw new ApiError(400, 'sub_failed', sr.retmsg || '订阅失败，请稍后重试');
    charge(user.id, 'sub', webPrice, rec.phone, `订阅 ${app}`);
    mutate((s) => {
      const r = s.numbers.find((n) => n.id === rec.id);
      if (!r || r.to !== null) return;
      r.subStatus = 1;
      r.subscribedAt = Date.now();
      delete r.expiresAt;
      delete r.expiresText;
      delete r.unsubscribedAt;
    });
    // 回查网页端账户列表，同步下次扣费日与当前费率
    try {
      const acc = await webAccountNumbers(app);
      const hit = acc.find((x) => normPhone(x.phone) === normPhone(rec.phone));
      if (hit) mutate((s) => { const r2 = s.numbers.find((n) => n.id === rec.id); if (r2) applyUpstreamPricing(r2, hit); });
    } catch (err) { /* 回查失败不影响订阅结果 */ }
    audit(user.id, 'sub', `订阅号码 ${rec.phone}`, req);
    sendJson(res, 200, { ok: true, chargedFen: webPrice, chargedText: fenYuan(webPrice) });
    return;
  }
  // 缺少该号码的 PingMe 月租原价时，先回查 getNumberList 补全再计算最终售价
  if (rec.subRentUsd === undefined || rec.subRentUsd === null) {
    await hydrateNumberPricing(rec, app);
    rec = db.numbers.find((n) => n.id === rec.id) || rec;
  }
  const price = subFeeForRecord(rec);
  assertBillingActive(walletOf(user.id) || user, price);
  await pingmeRequest('/thirdparty/subNumber', { method: 'POST', body: { userId: CONFIG.pingme.userId, app, number: rec.phone } });
  charge(user.id, 'sub', price, rec.phone, `订阅 ${app}`);
  mutate((s) => {
    const r = s.numbers.find((n) => n.id === rec.id);
    if (!r || r.to !== null) return;
    r.subStatus = 1;
    r.subscribedAt = Date.now();
    delete r.expiresAt;
    delete r.expiresText;
    delete r.unsubscribedAt;
  });
  audit(user.id, 'sub', `订阅号码 ${rec.phone}`, req);
  sendJson(res, 200, { ok: true, chargedFen: price, chargedText: fenYuan(price) });
}
/** 读取 PingMe 订阅记录（按月，ym = YYYY-MM） */
async function pingmeSubHistoryList(ym) {
  const result = await pingmeRequest('/thirdparty/getSubHistory', { method: 'GET', query: { userId: CONFIG.pingme.userId, ym: ym || currentMonthCN() } });
  const raw = result && typeof result === 'object' ? result : {};
  const list = Array.isArray(result) ? result : (Array.isArray(raw.list) ? raw.list : []);
  return { list: list.filter((x) => x && typeof x === 'object'), nextPage: raw.nextPage ? String(raw.nextPage) : '' };
}
async function handleUnsub(req, res) {
  const user = requireUser(req);
  const { app, number } = readSubParams(await readJsonBody(req));
  assertGuessAllowed(user.id);
  let rec;
  try { rec = requireOwnedNumber(user, app, number); }
  catch (err) { if (err && err.code === 'number_not_owned') recordGuessFailure(user.id); throw err; }
  // 网页端通道号码（非 US/GB 地区）：已订阅的调 /web/unSubVerificationCodePhone（可恢复）；未订阅的临时号直接本地释放
  if (rec.channel === 'web') {
    const subscribed = Number(rec.subStatus) === 1;
    let expiresAt = 0;
    if (subscribed) {
      const ur = await pingmeWebCall('/unSubVerificationCodePhone', { method: 'GET', params: { app, number: rec.phone } });
      if (isWebRiskCaptcha(ur)) throw webRiskCaptchaError();
      if (!ur.ok && Number(ur.retcode) !== 100000) throw new ApiError(400, 'unsub_failed', ur.retmsg || '取消订阅失败，请稍后重试');
      try {
        const list = await webSubHistoryList(currentMonthCN());
        const hits = list
          .filter((x) => Number(x.type) === 100 && normPhone(x.phone) === rec.phone)
          .sort((a, b) => (parsePingmeDateTimeMs(b.date) || 0) - (parsePingmeDateTimeMs(a.date) || 0));
        for (const h of hits) {
          const at = parseUpstreamDateMs(h.nextPaymentDate);
          if (at && at > Date.now()) { expiresAt = at; break; }
        }
      } catch (err) { /* 到期日回查失败不影响取消结果 */ }
    }
    const now = Date.now();
    mutate((s) => {
      const r = s.numbers.find((n) => n.id === rec.id);
      if (!r) return;
      if (subscribed && !expiresAt) {
        if (Number(r.expiresAt) > now) expiresAt = Number(r.expiresAt);
        else if (Number(r.nextPaymentAt) > now) expiresAt = Number(r.nextPaymentAt);
      }
      r.subStatus = 0;
      r.unsubscribedAt = now;
      if (expiresAt) { r.expiresAt = expiresAt; r.expiresText = formatDateCN(expiresAt); }
      if (r.to === null) r.to = now;
    });
    audit(user.id, 'unsub', `取消订阅 ${rec.phone}`, req);
    sendJson(res, 200, { ok: true, expireDate: expiresAt ? formatDateCN(expiresAt) : '' });
    return;
  }
  await pingmeRequest('/thirdparty/unSubNumber', { method: 'POST', body: { userId: CONFIG.pingme.userId, app, number: rec.phone } });
  // PingMe 的取消订阅 = 停止使用该号码：号码从「我的号码」移出并进入「订阅记录」（未到期前可恢复）。
  // 先尽力取回本次删除记录的到期日（订阅记录里 type=100 的 nextPaymentDate），取不到则沿用上次同步到的下次扣费日/到期日。
  let expiresAt = 0;
  try {
    const hist = await pingmeSubHistoryList(currentMonthCN());
    const hits = hist.list
      .filter((x) => Number(x.type) === 100 && normPhone(x.phone) === rec.phone)
      .sort((a, b) => (parsePingmeDateTimeMs(b.date) || 0) - (parsePingmeDateTimeMs(a.date) || 0));
    for (const h of hits) {
      const at = parseUpstreamDateMs(h.nextPaymentDate);
      if (at && at > Date.now()) { expiresAt = at; break; }
    }
  } catch (err) { /* 忽略：到期日回查失败不影响取消订阅结果 */ }
  const now = Date.now();
  mutate((s) => {
    const r = s.numbers.find((n) => n.id === rec.id);
    if (!r) return;
    if (!expiresAt) {
      if (Number(r.expiresAt) > now) expiresAt = Number(r.expiresAt);
      else if (Number(r.nextPaymentAt) > now) expiresAt = Number(r.nextPaymentAt);
    }
    r.subStatus = 0;
    r.unsubscribedAt = now;
    if (expiresAt) { r.expiresAt = expiresAt; r.expiresText = formatDateCN(expiresAt); }
    if (r.to === null) r.to = now;
  });
  audit(user.id, 'unsub', `取消订阅 ${rec.phone}`, req);
  sendJson(res, 200, { ok: true, expireDate: expiresAt ? formatDateCN(expiresAt) : '' });
}
/** 我的号码 → 订阅记录：只展示当前用户名下号码的订阅/删除记录，未到期的删除记录可恢复 */
async function handleSubHistory(req, res, url) {
  const user = requireUser(req);
  sweepWebNumbersLifecycle();
  let ym = String(url.searchParams.get('ym') || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) ym = currentMonthCN();
  // 用户可能停留在「订阅记录」tab 而不请求 /api/numbers，此时若号码在 PingMe 网页端已恢复，
  // 本地关闭记录不会被 reactivateUpstreamOwnedNumbers 激活，导致「我的号码」看不到、订阅记录
  // 也因恢复记录被判有效而拿不到恢复按钮。这里先按上游有效列表同步激活一次再展示记录。
  try {
    const freshList = normalizeNumberList(await pingmeRequest('/thirdparty/getNumberList', { method: 'GET', query: { userId: CONFIG.pingme.userId } }));
    if (freshList.length) reactivateUpstreamOwnedNumbers(freshList, user.id, '');
  } catch (err) { /* 上游暂时不可用不影响订阅记录展示 */ }
  // 网页端通道：已订阅的网页端号码若在网页端已恢复/续订，也同步激活本地关闭记录
  if (pingmeWebToken()) {
    const webApps = Array.from(new Set(db.numbers.filter((n) => n && n.ownerId === user.id && n.channel === 'web' && n.app).map((n) => String(n.app))));
    for (const wa of webApps.slice(0, 10)) {
      try {
        const acc = await webAccountNumbers(wa);
        if (acc.length) reactivateUpstreamOwnedNumbers(acc, user.id, wa);
      } catch (err) { /* ignore */ }
    }
  }
  const hist = await pingmeMergedSubHistoryList(ym);
  const ownedPhones = new Set();
  for (const n of db.numbers) {
    if (n.ownerId === user.id) ownedPhones.add(normPhone(n.phone));
  }
  const activeByPhone = new Map();
  for (const n of db.numbers) {
    if (n.to === null) activeByPhone.set(normPhone(n.phone), n);
  }
  const now = Date.now();
  const mineByPhone = new Map();
  for (const n of db.numbers) {
    if (n.ownerId !== user.id) continue;
    const p = normPhone(n.phone);
    if (!mineByPhone.has(p)) mineByPhone.set(p, []);
    mineByPhone.get(p).push(n);
  }
  const rows = [];
  for (const h of hist.list) {
    const phone = normPhone(h.phone);
    if (!phone || !ownedPhones.has(phone)) continue;
    const type = Number(h.type);
    const at = parsePingmeDateTimeMs(h.date) || 0;
    const active = activeByPhone.get(phone) || null;
    const activeMine = !!(active && active.ownerId === user.id);
    const activeOther = !!(active && active.ownerId !== user.id);
    let expiresAt = parseUpstreamDateMs(h.nextPaymentDate) || 0;
    if (!expiresAt) {
      for (const m of (mineByPhone.get(phone) || [])) {
        if (Number(m.expiresAt) > expiresAt) expiresAt = Number(m.expiresAt);
      }
    }
    rows.push({
      id: String(h._id || ''),
      app: String(h.app || ''),
      name: String(h.name || ''),
      phone: phone,
      type: type,
      typeText: type === 1 ? '订阅号码' : (type === 100 ? '删除号码' : String(h.type === undefined ? '' : h.type)),
      charge: Number(h.charge) || 0,
      dateTs: at,
      date: at ? formatDateTimeCN(at) : String(h.date || ''),
      nextPaymentDate: String(h.nextPaymentDate || ''),
      expireDate: expiresAt ? formatDateCN(expiresAt) : '',
      active: activeMine,
      activeOther: activeOther,
      expired: !!(expiresAt && expiresAt <= now),
      canRestore: false
    });
  }
  rows.sort((a, b) => (b.dateTs || 0) - (a.dateTs || 0));
  // 判断可恢复不能简单看「最新一条记录是不是删除号码」：
  // 调用 subNumber 恢复已删除号码时，PingMe 会生成一条 nextPaymentDate 为过期日的 type=1 订阅垃圾记录，
  // 它虽排在最新，却并不代表号码真的重新订阅成功（getNumberList 里查不到该号码）。
  // 这类过期日订阅记录必须视为无效，否则真正未到期的删除记录就永远拿不到恢复按钮。
  const genuineSubAfter = new Map(); // phone -> 最近一条「有效订阅」记录时间戳
  for (const r of rows) {
    if (r.type !== 1 || r.expired) continue;
    const prev = genuineSubAfter.get(r.phone) || 0;
    if ((r.dateTs || 0) > prev) genuineSubAfter.set(r.phone, r.dateTs || 0);
  }
  // 每个号码只保留最新一条「未到期、当前无人使用、且之后没有有效订阅」的删除记录显示恢复按钮
  const eligibleByPhone = new Map(); // phone -> record
  for (const r of rows) {
    if (r.type !== 100 || r.active || r.activeOther || r.expired) continue;
    if ((r.dateTs || 0) <= (genuineSubAfter.get(r.phone) || 0)) continue;
    const prev = eligibleByPhone.get(r.phone);
    if (!prev || (r.dateTs || 0) > (prev.dateTs || 0)) eligibleByPhone.set(r.phone, r);
  }
  for (const r of rows) {
    r.canRestore = eligibleByPhone.get(r.phone) === r;
    // 到期时间不直接下发时间戳也无妨，下发便于前端提示
    delete r.dateTs;
  }
  sendJson(res, 200, { ok: true, ym: ym, currentYm: currentMonthCN(), records: rows });
}
/** 从订阅记录恢复未到期的号码（用官方 lockNumber 带原号码真正恢复，见下方说明） */
async function handleRestore(req, res) {
  const user = requireUser(req);
  const body = await readJsonBody(req);
  const phone = normPhone(body.number);
  if (!phone) throw new ApiError(400, 'invalid_number', '号码不能为空');
  assertGuessAllowed(user.id);
  const mine = db.numbers.filter((n) => n.ownerId === user.id && normPhone(n.phone) === phone);
  if (!mine.length) {
    recordGuessFailure(user.id);
    throw new ApiError(404, 'number_not_owned', '该号码不在你的订阅记录中');
  }
  const active = db.numbers.find((n) => n.to === null && normPhone(n.phone) === phone);
  if (active) {
    if (active.ownerId === user.id) return sendJson(res, 200, { ok: true, alreadyActive: true, number: phone });
    throw new ApiError(409, 'number_taken', '该号码正在被其他用户使用，无法恢复');
  }
  // 先回查上游：号码可能已在 PingMe 网页端/后台手动恢复为有效订阅。
  // 若上游已处于订阅中，直接重新激活本地记录，无需再调用 lockNumber。
  let upstreamHit = null;
  try {
    const list = normalizeNumberList(await pingmeRequest('/thirdparty/getNumberList', { method: 'GET', query: { userId: CONFIG.pingme.userId } }));
    upstreamHit = list.find((x) => x && normPhone(x.phone !== undefined ? x.phone : x.number) === phone) || null;
  } catch (err) { /* 回查失败则继续走 lockNumber 恢复流程 */ }
  if (upstreamHit && Number(upstreamHit.subStatus) === 1) {
    const npdText = String(upstreamHit.nextPaymentDate || '');
    const npd = parseUpstreamDateMs(npdText);
    if (!/\bexpir|expire|到期|过期/i.test(npdText) && !(npd && npd <= Date.now())) {
      reactivateUpstreamOwnedNumbers([upstreamHit], user.id, '');
      audit(user.id, 'restore', `恢复号码 ${phone}（上游已生效）`, req);
      return sendJson(res, 200, { ok: true, number: phone, alreadyActive: true });
    }
  }
  const latest = mine.slice().sort((a, b) => Number(b.unsubscribedAt || b.to || b.from || 0) - Number(a.unsubscribedAt || a.to || a.from || 0))[0];
  const appUse = String(latest.app || body.app || '').trim();
  if (!appUse) throw new ApiError(400, 'invalid_app', '号码缺少项目信息，无法恢复');
  // 网页端通道号码（非 US/GB 地区）：恢复前检查网页端账户是否已生效；否则查网页端/第三方的删除记录并调 /web/reSubVerificationCodePhone
  if (latest.channel === 'web') {
    const nowW = Date.now();
    const expW = Number(latest.expiresAt || latest.nextPaymentAt || 0);
    if (expW && expW <= nowW) throw new ApiError(400, 'number_expired', '该号码已过期，无法恢复');
    const maxW = Number(db.settings.quotaMaxNumbers || 0);
    if (maxW > 0 && activeOwnerCount(user.id) + 1 > maxW) {
      throw new ApiError(429, 'quota_exceeded', `当前最多持有 ${maxW} 个号码，请先取消订阅/等待过期后再获取`);
    }
    // 1) 已在网页端账户生效（例如管理员在 PingMe 网页端手动续订/恢复）
    try {
      const acc = await webAccountNumbers(appUse);
      const hit = acc.find((x) => x && normPhone(x.phone) === phone && Number(x.subStatus) === 1);
      if (hit) {
        const npdText = String(hit.nextPaymentDate || '');
        const npd = parseUpstreamDateMs(npdText);
        if (!/\bexpir|到期|过期/i.test(npdText) && !(npd && npd <= nowW)) {
          reactivateUpstreamOwnedNumbers([hit], user.id, appUse);
          audit(user.id, 'restore', `恢复号码 ${phone}（网页端已生效）`, req);
          return sendJson(res, 200, { ok: true, number: phone, alreadyActive: true });
        }
      }
    } catch (err) { /* 回查失败继续走恢复接口 */ }
    // 2) 查找删除记录（合并第三方 + 网页端订阅记录）
    let delRecW = null;
    try {
      for (const ym of [currentMonthCN(), shiftMonthCN(currentMonthCN(), -1)]) {
        const hist = await pingmeMergedSubHistoryList(ym);
        const hits = hist.list
          .filter((h) => Number(h.type) === 100 && h._id && normPhone(h.phone) === phone && (!h.app || String(h.app).toLowerCase() === appUse.toLowerCase()))
          .sort((a, b) => (parsePingmeDateTimeMs(b.date) || 0) - (parsePingmeDateTimeMs(a.date) || 0));
        if (hits.length) { delRecW = hits[0]; break; }
      }
    } catch (err) { /* 查记录失败则直接报错 */ }
    let restoredW = null;
    let failMsgW = '';
    if (!delRecW) failMsgW = '未找到该号码的删除记录';
    else {
      let r = null;
      try {
        r = await pingmeWebCall('/reSubVerificationCodePhone', { method: 'POST', body: { historyId: String(delRecW._id), date: String(delRecW.date || '') } });
      } catch (err) { failMsgW = (err && err.message) || 'PingMe 网页恢复接口请求失败'; }
      if (r && isWebRiskCaptcha(r)) throw webRiskCaptchaError();
      else if (r && !r.ok) failMsgW = r.retmsg || `PingMe 网页恢复接口返回异常（HTTP ${r.status}）`;
      if (r && r.ok) {
        restoredW = await waitPingmeWebNumberRestored(appUse, phone);
        if (!restoredW) failMsgW = '网页恢复接口已受理，但号码暂未出现在网页端号码列表';
      }
    }
    if (!restoredW) {
      audit(user.id, 'restore_failed', `恢复号码未生效 ${phone}（网页端：${failMsgW || '未知原因'}）`, req);
      throw new ApiError(400, 'restore_failed', '恢复失败：' + (failMsgW || '请稍后重试') + '；如仍无法恢复请联系客服');
    }
    const recW = bindNumber(phone, appUse, user.id, latest.countryCode || '');
    mutate((s) => {
      const r = s.numbers.find((n) => n.id === recW.id);
      const src = s.numbers.find((n) => n.id === latest.id) || latest;
      if (!r) return;
      for (const k of ['codeRateUsd', 'codeRateText', 'subRentUsd', 'subRentText', 'monthRentUsd', 'monthRentText', 'lockPriceUsd', 'lockPriceText', 'countryCode', 'numberType', 'telCode']) {
        if ((r[k] === undefined || r[k] === null) && src && src[k] !== undefined) r[k] = src[k];
      }
      r.channel = 'web';
      r.subStatus = 1;
      r.subscribedAt = nowW;
      r.restoredAt = nowW;
      r.pricingAt = (src && src.pricingAt) || nowW;
      delete r.expiresAt;
      delete r.expiresText;
      delete r.unsubscribedAt;
      applyUpstreamPricing(r, restoredW);
    });
    audit(user.id, 'restore', `恢复号码 ${phone}`, req);
    sendJson(res, 200, { ok: true, number: phone });
    return;
  }
  const now = Date.now();
  const expiresAt = Number(latest.expiresAt || latest.nextPaymentAt || 0);
  if (expiresAt && expiresAt <= now) throw new ApiError(400, 'number_expired', '该号码已过期，无法恢复');
  const max = Number(db.settings.quotaMaxNumbers || 0);
  if (max > 0 && activeOwnerCount(user.id) + 1 > max) {
    throw new ApiError(429, 'quota_exceeded', `当前最多持有 ${max} 个号码，请先取消订阅/等待过期后再获取`);
  }
  // 恢复号码的优先级：
  // 1) PingMe 网页端私有接口 POST /web/reSubVerificationCodePhone（与网页端「恢复」按钮完全一致，
  //    能真正恢复已被取消订阅/释放的号码）——使用后台保存的网页登录 token，过期自动 /web/refreshToken 续期。
  // 2) 回退：官方第三方 lockNumber 带原号码「复用以前用过的号码」——仅对上游仍保留的号码有效，
  //    对已被 unSubNumber 释放的号码上游会返回 500002（这就是之前「该号码已过期或无法恢复」的原因）。
  const webToken = await ensurePingmeWebToken();
  let restoredItem = null;
  let webExpired = false;
  let webFailMsg = '';
  if (webToken) {
    let delRec = null;
    try {
      for (const ym of [currentMonthCN(), shiftMonthCN(currentMonthCN(), -1)]) {
        const hist = await pingmeSubHistoryList(ym);
        const hits = hist.list
          .filter((h) => Number(h.type) === 100 && h._id && normPhone(h.phone) === phone && (!h.app || !appUse || String(h.app).toLowerCase() === appUse.toLowerCase()))
          .sort((a, b) => (parsePingmeDateTimeMs(b.date) || 0) - (parsePingmeDateTimeMs(a.date) || 0));
        if (hits.length) { delRec = hits[0]; break; }
      }
    } catch (err) { /* 查删除记录失败则回退 lockNumber */ }
    if (delRec) {
      let tokenNow = webToken;
      for (let attempt = 0; attempt < 2 && !restoredItem; attempt++) {
        let r = null;
        try {
          r = await pingmeWebFetch('/reSubVerificationCodePhone', {
            method: 'POST', token: tokenNow,
            body: { historyId: String(delRec._id), date: String(delRec.date || '') }
          });
        } catch (err) { webFailMsg = (err && err.message) || 'PingMe 网页恢复接口请求失败'; break; }
        if (r.status === 401 || r.retcode === 100012) {
          webExpired = true;
          if (attempt === 0) {
            const rf = await pingmeWebRefreshNow();
            if (rf.ok && rf.token) { tokenNow = rf.token; webExpired = false; continue; }
          }
          break;
        }
        if (isWebRiskCaptcha(r)) throw webRiskCaptchaError();
        if (!r.ok) { webFailMsg = r.retmsg || `PingMe 网页恢复接口返回异常（HTTP ${r.status}）`; break; }
        // 接口返回成功：回查有效列表确认已生效（网页恢复通常立即生效）
        restoredItem = await waitPingmeNumberRestored(phone);
        if (!restoredItem) webFailMsg = 'PingMe 网页恢复接口已受理，但号码暂未出现在有效列表';
        break;
      }
    }
  }
  if (!restoredItem) {
    // 回退：lockNumber 带原号码复用旧号。复用旧号码前先做短信余额门槛校验，避免余额不足时误触发锁定。
    const reuseRec = activeOwnerRecord(phone);
    const gate = smsGate(user, nextSmsFeeForRecord(reuseRec && reuseRec.ownerId === user.id ? reuseRec : null));
    if (gate.gated) throw insufficientSmsError(gate);
    let lockErr = null;
    try {
      await pingmeRequest('/thirdparty/lockNumber', {
        method: 'POST', body: { userId: CONFIG.pingme.userId, app: appUse, number: phone }
      });
    } catch (err) { lockErr = err; }
    if (!lockErr) restoredItem = await waitPingmeNumberRestored(phone);
    if (!restoredItem) {
      audit(user.id, 'restore_failed', `恢复号码未生效 ${phone}${webFailMsg ? '（网页恢复：' + webFailMsg + '）' : ''}${webExpired ? '（网页登录已过期）' : ''}`, req);
      if (webExpired) throw new ApiError(400, 'restore_failed', '恢复失败：PingMe 网页登录已过期，请管理员在后台重新登录后重试');
      if (lockErr) {
        if (lockErr.code === 'retcode_100000') throw new ApiError(400, 'restore_failed', '恢复失败：上游暂时无法恢复该号码（可能已过期）');
        if (lockErr.code === 'retcode_500002' || /过期|不存在/.test(String(lockErr.message || ''))) {
          throw new ApiError(400, 'number_expired', '该号码已过期或无法恢复');
        }
        throw lockErr;
      }
      // 本地记录显示未到期却没查到，多半是上游同步延迟或 app 归属变化，而不是号码过期
      throw new ApiError(400, 'restore_failed', '恢复请求已提交，但号码暂时未生效，请稍后刷新「我的号码」查看；若仍未出现请联系客服');
    }
  }
  const rec = bindNumber(phone, appUse, user.id, latest.countryCode || '');
  mutate((s) => {
    const r = s.numbers.find((n) => n.id === rec.id);
    const src = s.numbers.find((n) => n.id === latest.id) || latest;
    if (!r) return;
    for (const k of ['codeRateUsd', 'codeRateText', 'subRentUsd', 'subRentText', 'monthRentUsd', 'monthRentText', 'lockPriceUsd', 'lockPriceText', 'countryCode']) {
      if (r[k] === undefined && src && src[k] !== undefined) r[k] = src[k];
    }
    r.subStatus = 1;
    r.subscribedAt = now;
    r.restoredAt = now;
    r.pricingAt = (src && src.pricingAt) || now;
    delete r.expiresAt;
    delete r.expiresText;
    delete r.unsubscribedAt;
  });
  // 用恢复后上游返回的号码信息同步下次扣费日与当前资费
  rememberUpstreamPricing([restoredItem], user.id, appUse);
  audit(user.id, 'restore', `恢复号码 ${phone}`, req);
  sendJson(res, 200, { ok: true, number: phone });
}
function normalizeMessage(m) {
  return {
    id: m.id, app: m.app || '', from: m.from || '', to: m.to || '',
    text: m.text || '', time: normalizeCallbackTimeText(m.time) || '', code: m.code || extractCode(m.text),
    risk: !!m.risk, receivedAt: m.receivedAt || 0
  };
}
/**
 * 对指定用户的未付费短信按给定顺序幂等扣费并写入消费流水（首条短信 / 后续每条分别计价）。
 * items: [{ id, fee }]；遇到余额不足即停止后续扣费（保持未付费，等充值后查看时再试）。
 * 若历史数据已有该短信的负向 sms 流水则只补 charged 标记，不重复扣款。
 * 返回 { charged, chargedFen, stoppedForBalance }
 */
function chargePendingMessages(userId, items) {
  const list = Array.isArray(items) ? items : [];
  const out = { charged: 0, chargedFen: 0, stoppedForBalance: false };
  if (!list.length) return out;
  mutate((s) => {
    const u = s.users.find((x) => x.id === userId);
    if (!u) return;
    let bal = Number(u.balanceFen || 0);
    const paidRefs = new Set(
      s.ledger.filter((l) => l.userId === userId && l.type === 'sms' && l.amountFen < 0).map((l) => String(l.ref))
    );
    for (const p of list) {
      const fee = Math.max(0, Math.round(Number(p.fee) || 0));
      if (fee > 0 && bal < fee) { out.stoppedForBalance = true; break; }
      const msg = s.messages.find((x) => x.id === p.id && x.ownerId === userId);
      if (!msg || msg.charged === true) continue;
      if (paidRefs.has(String(p.id))) { msg.charged = true; continue; }
      bal -= fee;
      u.balanceFen = bal;
      if (bal < 0) u.arrears = true;
      msg.charged = true;
      msg.chargedFen = fee;
      if (fee > 0) {
        s.ledger.push({
          id: 'l_' + rand(6), userId: userId, type: 'sms',
          amountFen: -fee, balanceAfterFen: bal, ref: String(p.id),
          note: `短信 ${msg.app || ''}`.slice(0, 120), createdAt: Date.now()
        });
        if (s.ledger.length > 20000) s.ledger = s.ledger.slice(-20000);
        paidRefs.add(String(p.id));
      }
      out.charged += 1;
      out.chargedFen += fee;
    }
  });
  return out;
}
function handleMessages(req, res, url) {
  const user = requireUser(req);
  const to = String(url.searchParams.get('to') || '').trim();
  const app = String(url.searchParams.get('app') || '').trim();
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
  const digits = normPhone(to), tail = digits.slice(-6);
  const match = (m) => {
    if (m.ownerId !== user.id || m.risk) return false;
    if (to) {
      const mt = normPhone(m.to);
      if (!(mt === digits || (tail ? mt.endsWith(tail) || String(m.to || '').includes(to) : String(m.to || '').includes(to)))) return false;
    }
    if (app && String(m.app || '') !== app) return false;
    return true;
  };
  // 短信按所属号码计价：首条短信按 lockNumber.price 原价，后续每条按 codeRate 原价，均叠加 priceSms 加价
  const feeCache = new Map();
  const feeOf = (m) => {
    const key = String(m.id);
    if (!feeCache.has(key)) feeCache.set(key, smsFeeForMessage(m, user.id));
    return feeCache.get(key);
  };
  // 已付费凭证：新模型为 m.charged；旧模型在回调时已扣费但没有标记，用流水 ref 兼容识别，避免重复扣费
  const paidByLedger = new Set();
  for (const l of db.ledger) {
    if (l.userId === user.id && l.type === 'sms' && l.amountFen < 0) paidByLedger.add(String(l.ref));
  }
  const isPaid = (m) => m.charged === true || paidByLedger.has(String(m.id));
  // 只对本次会展示的最新 limit 条里尚未付费的短信扣费：最新优先，逐条按各自号码的价格判断余额，不足即停
  const pending = db.messages.filter(match)
    .sort((a, b) => (b.receivedAt || 0) - (a.receivedAt || 0))
    .slice(0, limit)
    .filter((m) => !isPaid(m))
    .map((m) => ({ id: m.id, fee: feeOf(m) }));
  if (pending.length) {
    // 正常情况短信到达回调时已自动扣费；这里兜底处理回调时余额不足/未归属等仍未付费的短信
    chargePendingMessages(user.id, pending);
  }
  // 重新读取最新数据，只返回已付费（含刚扣费成功）的短信
  const freshUser = walletOf(user.id) || user;
  const freshBalance = Number(freshUser.balanceFen || 0);
  const freshPaid = new Set();
  for (const l of db.ledger) {
    if (l.userId === user.id && l.type === 'sms' && l.amountFen < 0) freshPaid.add(String(l.ref));
  }
  const all = db.messages.filter(match);
  const isPaidNow = (m) => m.charged === true || freshPaid.has(String(m.id));
  const revealed = all
    .filter(isPaidNow)
    .sort((a, b) => (b.receivedAt || 0) - (a.receivedAt || 0));
  const unpaid = all
    .filter((m) => !isPaidNow(m))
    .sort((a, b) => (b.receivedAt || 0) - (a.receivedAt || 0));
  const newestUnpaidFee = unpaid.length ? feeOf(unpaid[0]) : 0;
  // 已付费的短信始终可看；余额不足只拦截「未付费的新短信」，并给出充值提示
  if (unpaid.length && revealed.length === 0 && freshBalance < newestUnpaidFee) {
    throw insufficientSmsError(smsGate(freshUser, newestUnpaidFee));
  }
  const limited = unpaid.some((m) => freshBalance < feeOf(m));
  const displayFee = unpaid.length
    ? newestUnpaidFee
    : (revealed.length ? feeOf(revealed[0]) : smsFeeForRecord(null));
  sendJson(res, 200, {
    ok: true,
    messages: revealed.slice(0, limit).map(normalizeMessage),
    limited,
    needRecharge: limited,
    smsFeeFen: displayFee,
    smsFeeText: fenYuan(displayFee),
    balanceFen: freshBalance
  });
}
/* ---------------- PingMe 短信回调诊断（后台可见，便于确认回调地址是否生效） ---------------- */
const PINGME_CB_HISTORY_MAX = 12;
function pingmeCallbackIp(req) {
  const h = req && req.headers ? req.headers : {};
  const raw = String(h['cf-connecting-ip'] || h['x-real-ip'] || (h['x-forwarded-for'] || '').split(',')[0] || (req && req.socket && req.socket.remoteAddress) || '').trim();
  return raw.slice(0, 80);
}
function recordPingmeCallback(entry) {
  const at = Date.now();
  const outcome = String((entry && entry.outcome) || 'empty');
  const note = String((entry && entry.note) || '').slice(0, 200);
  const payload = (entry && entry.payload) || null;
  try {
    mutate((s) => {
      const prev = (s.settings && s.settings.pingmeCallback && typeof s.settings.pingmeCallback === 'object') ? s.settings.pingmeCallback : {};
      const next = Object.assign({
        total: 0, stored: 0, duplicates: 0, unmatched: 0, rejected: 0, ignored: 0, empty: 0, recent: []
      }, prev);
      next.total = Number(next.total || 0) + 1;
      if (outcome === 'stored' || outcome === 'stored_unmatched') {
        next.stored = Number(next.stored || 0) + 1;
        if (outcome === 'stored_unmatched') next.unmatched = Number(next.unmatched || 0) + 1;
      } else if (outcome === 'duplicate') next.duplicates = Number(next.duplicates || 0) + 1;
      else if (outcome === 'rejected_token') next.rejected = Number(next.rejected || 0) + 1;
      else if (outcome === 'ignored_user') next.ignored = Number(next.ignored || 0) + 1;
      else next.empty = Number(next.empty || 0) + 1;
      next.lastAt = at;
      next.lastOutcome = outcome;
      next.lastNote = note;
      next.lastIp = String((entry && entry.ip) || '').slice(0, 80);
      if (payload) {
        next.lastPreview = {
          app: String(payload.app || '').slice(0, 80),
          from: String(payload.from || '').slice(0, 80),
          to: String(payload.to || '').slice(0, 80),
          text: String(payload.text || '').slice(0, 160),
          time: String(payload.time || '').slice(0, 80),
          ownerMatched: Boolean(payload.ownerMatched),
          userIdMismatch: Boolean(payload.userIdMismatch)
        };
      }
      const recent = Array.isArray(next.recent) ? next.recent.slice(-(PINGME_CB_HISTORY_MAX - 1)) : [];
      recent.push({ at, outcome, note, to: String((payload && payload.to) || '').slice(0, 40), app: String((payload && payload.app) || '').slice(0, 40) });
      next.recent = recent;
      s.settings.pingmeCallback = next;
    });
  } catch (err) {
    console.warn('[pingme/callback] 诊断信息写入失败：', err && err.message);
  }
}
function adminPingmeCallbackStatus(req) {
  const raw = (db.settings && db.settings.pingmeCallback && typeof db.settings.pingmeCallback === 'object') ? db.settings.pingmeCallback : {};
  const base = String(CONFIG.publicBaseUrl || requestOrigin(req) || '').replace(/\/+$/, '');
  const qs = CONFIG.pingme.callbackToken ? ('?token=' + encodeURIComponent(CONFIG.pingme.callbackToken)) : '';
  return {
    url: base ? base + '/api/pingme/callback' + qs : '/api/pingme/callback' + qs,
    tokenSet: Boolean(CONFIG.pingme.callbackToken),
    pingmeConfigured: pingmeConfigured(),
    total: Number(raw.total || 0),
    stored: Number(raw.stored || 0),
    duplicates: Number(raw.duplicates || 0),
    unmatched: Number(raw.unmatched || 0),
    rejected: Number(raw.rejected || 0),
    ignored: Number(raw.ignored || 0),
    empty: Number(raw.empty || 0),
    lastAt: Number(raw.lastAt || 0),
    lastOutcome: String(raw.lastOutcome || ''),
    lastNote: String(raw.lastNote || ''),
    lastIp: String(raw.lastIp || ''),
    lastPreview: raw.lastPreview || null,
    recent: Array.isArray(raw.recent) ? raw.recent.slice(-PINGME_CB_HISTORY_MAX) : []
  };
}

/* ---------------- 短信统一入库（回调 + 网页端补拉共用；按内容/时间/SMS ID 去重，避免重复扣费） ---------------- */
function findExistingMessage(input) {
  const app = String((input && input.app) || '').trim();
  const text = String((input && input.text) || '');
  const toDigits = normPhone(input && input.to);
  const smsId = String((input && input.smsId) || '').trim();
  const tMs = parseCallbackTimeMs(input && input.time);
  for (const m of db.messages) {
    if (!m) continue;
    if (smsId && m.smsId && String(m.smsId) === smsId) return m;
    if (String(m.app || '') !== app) continue;
    if (normPhone(m.to) !== toDigits) continue;
    if (String(m.text || '') !== text) continue;
    const mMs = parseCallbackTimeMs(m.time);
    if (Number.isFinite(tMs) && Number.isFinite(mMs)) {
      if (Math.abs(tMs - mMs) <= 180000) return m;
    } else if (String(m.time || '') === String((input && input.time) || '')) {
      return m;
    }
  }
  return null;
}
function ingestSmsMessage(input) {
  const app = String((input && input.app) || '').trim();
  const from = String((input && input.from) || '').trim();
  const to = String((input && input.to) || '').trim();
  const text = String((input && input.text) || '').trim();
  const time = String((input && input.time) || '').trim();
  const userId = String((input && input.userId) || '').trim();
  const smsId = String((input && input.smsId) || '').trim();
  const source = String((input && input.source) || '').trim();
  const dup = findExistingMessage({ app, to, text, time, smsId });
  if (dup) return { outcome: 'duplicate', id: dup.id, ownerId: dup.ownerId || null, note: '重复短信（同一内容已入库）' };
  const sig = [app, from, to, text, time].join('|');
  let id = crypto.createHash('sha1').update(sig).digest('hex').slice(0, 16);
  if (db.messages.some((m) => m.id === id)) {
    id = crypto.createHash('sha1').update(sig + '|' + source + '|' + smsId).digest('hex').slice(0, 16);
  }
  const ownerId = resolveMessageOwner(to, time) || null;
  const risk = CONFIG.compliance.bannedWords.some((w) => text.includes(w));
  const receivedAt = Number(input && input.receivedAt) || Date.now();
  mutate((s) => {
    if (!s.messages.some((m) => m.id === id)) {
      const rec = {
        id, app, from, to, text, time, userId, ownerId,
        code: risk ? '' : extractCode(text),
        charged: false,
        risk, receivedAt
      };
      if (smsId) rec.smsId = smsId;
      if (source) rec.source = source;
      s.messages.push(rec);
      trimMessagesIn(s);
    }
  });
  if (!ownerId) {
    return { outcome: 'stored_unmatched', id, ownerId: null, note: '已入库，但未匹配到任何用户号码（号码记录里没有该号码，或短信时间不在归属区间）' };
  }
  // 短信到达即按首条/后续计价自动扣费并写入消费流水（幂等：同一条短信只扣一次）；
  // 余额不足则保持未付费，等用户查看短信时再由 handleMessages 兜底提示充值。
  let chargeNote = '';
  if (!risk) {
    try {
      const msg = db.messages.find((m) => m.id === id);
      const fee = smsFeeForMessage(msg, ownerId);
      const charged = chargePendingMessages(ownerId, [{ id, fee }]);
      if (charged.charged > 0) chargeNote = `，已自动扣费 ${fenYuan(charged.chargedFen)} 并记入消费流水`;
      else if (charged.stoppedForBalance) chargeNote = '，余额不足暂未扣费（查看短信时会提示充值）';
    } catch (err) {
      console.warn('[sms] 自动扣费失败（保留未付费，查看时重试）:', err && err.message ? err.message : err);
    }
  }
  return { outcome: 'stored', id, ownerId, note: '已入库并匹配到用户号码' + chargeNote };
}

/* ---------------- 网页端短信补拉（回调失效/漏推兜底） ---------------- */
let pingmeWebSmsPollTimer = null;
let pingmeWebSmsPollRunning = false;
let pingmeWebSmsPollKickoff = null;
const pingmeWebSmsPollStats = { lastAt: 0, lastChecked: 0, lastNew: 0, lastError: '' };
function pingmeWebSmsPollStatus() {
  return {
    enabled: PINGME_WEB_SMS_POLL_MS > 0,
    intervalMs: PINGME_WEB_SMS_POLL_MS,
    running: pingmeWebSmsPollRunning,
    lastAt: pingmeWebSmsPollStats.lastAt,
    lastChecked: pingmeWebSmsPollStats.lastChecked,
    lastNew: pingmeWebSmsPollStats.lastNew,
    lastError: pingmeWebSmsPollStats.lastError
  };
}
async function pingmeWebSmsPollOnce() {
  if (pingmeWebSmsPollRunning) return { skipped: true, reason: 'running' };
  const token = await ensurePingmeWebToken();
  if (!token) return { skipped: true, reason: 'no_token' };
  pingmeWebSmsPollRunning = true;
  try {
    const active = [];
    const seen = new Set();
    for (const n of db.numbers) {
      if (!n || n.to !== null || !n.phone || !n.app) continue;
      const phone = normPhone(n.phone);
      if (!phone) continue;
      const key = String(n.app).toLowerCase() + '|' + phone;
      if (seen.has(key)) continue;
      seen.add(key);
      active.push({ app: String(n.app), phone });
      if (active.length >= PINGME_WEB_SMS_POLL_MAX_NUMBERS) break;
    }
    let checked = 0;
    let added = 0;
    let errMsg = '';
    let tokenNow = token;
    for (const item of active) {
      let r = null;
      try {
        r = await pingmeWebFetch('/getCodeSmsList', {
          method: 'GET', token: tokenNow,
          params: { app: item.app, number: item.phone, pageSize: 20, ym: currentMonthCN(), nextPage: '' }
        });
      } catch (err) { errMsg = (err && err.message) || 'web poll fetch failed'; continue; }
      if (r.status === 401 || r.retcode === 100012) {
        const rf = await pingmeWebRefreshNow();
        if (!rf.ok || !rf.token) { errMsg = '网页登录态已失效，请管理员重新登录 PingMe 网页端'; break; }
        tokenNow = rf.token;
        try {
          r = await pingmeWebFetch('/getCodeSmsList', {
            method: 'GET', token: tokenNow,
            params: { app: item.app, number: item.phone, pageSize: 20, ym: currentMonthCN(), nextPage: '' }
          });
        } catch (err) { errMsg = (err && err.message) || 'web poll fetch failed'; continue; }
      }
      checked += 1;
      if (!r || !r.ok || !r.data) { if (r && r.retmsg) errMsg = r.retmsg; continue; }
      const list = Array.isArray(r.data.list) ? r.data.list : [];
      list.slice().sort((a, b) => (parseCallbackTimeMs(a && a.date) || 0) - (parseCallbackTimeMs(b && b.date) || 0)).forEach((sms) => {
        if (!sms || !sms.text) return;
        const res = ingestSmsMessage({
          app: item.app, from: '', to: item.phone, text: String(sms.text || '').trim(),
          time: String(sms.date || ''), userId: '', smsId: sms.smsId || sms.id || '',
          source: 'webPoll', receivedAt: Date.now()
        });
        if (res.outcome === 'stored' || res.outcome === 'stored_unmatched') added += 1;
      });
    }
    pingmeWebSmsPollStats.lastAt = Date.now();
    pingmeWebSmsPollStats.lastChecked = checked;
    pingmeWebSmsPollStats.lastNew = added;
    pingmeWebSmsPollStats.lastError = errMsg;
    if (added > 0) console.log(`[pingme-web-sms] 网页端补拉短信：检查 ${checked} 个活跃号码，补入 ${added} 条`);
    else if (errMsg) console.warn('[pingme-web-sms] 补拉异常：', errMsg);
    return { checked, added, error: errMsg };
  } finally {
    pingmeWebSmsPollRunning = false;
  }
}
function initPingmeWebSmsPoller() {
  if (!PINGME_WEB_SMS_POLL_MS) { console.log('  网页端短信补拉: 已禁用（PINGME_WEB_SMS_POLL_MS=0）'); return; }
  if (pingmeWebSmsPollTimer) return;
  pingmeWebSmsPollKickoff = setTimeout(() => { pingmeWebSmsPollOnce().catch(() => {}); }, Math.min(5000, PINGME_WEB_SMS_POLL_MS));
  if (pingmeWebSmsPollKickoff.unref) pingmeWebSmsPollKickoff.unref();
  pingmeWebSmsPollTimer = setInterval(() => { pingmeWebSmsPollOnce().catch(() => {}); }, PINGME_WEB_SMS_POLL_MS);
  if (pingmeWebSmsPollTimer.unref) pingmeWebSmsPollTimer.unref();
  console.log(`  网页端短信补拉: 每 ${Math.round(PINGME_WEB_SMS_POLL_MS / 1000)} 秒检查活跃号码（短信回调失效时兜底）`);
}
async function handleAdminPingmeWebPollSms(req, res) {
  requireAdmin(req);
  const r = await pingmeWebSmsPollOnce();
  audit('', 'pingme_web_poll_sms', '手动从 PingMe 网页端补拉短信', req);
  sendJson(res, 200, Object.assign({ ok: true }, r, { status: pingmeWebSmsPollStatus() }));
}

async function handleCallback(req, res, url) {
  const token = CONFIG.pingme.callbackToken;
  const got = url.searchParams.get('token') || String(req.headers['x-callback-token'] || '');
  const ip = pingmeCallbackIp(req);
  if (!token) {
    console.error('[pingme/callback] PINGME_CALLBACK_TOKEN 未配置，已拒绝公网回调');
    recordPingmeCallback({ outcome: 'rejected_token', note: '服务端未配置 PINGME_CALLBACK_TOKEN，回调已拒绝', ip });
    return sendJson(res, 503, { retcode: 503, retmsg: 'callback token is not configured' });
  }
  if (got !== token) {
    console.warn('[pingme/callback] token mismatch, ip=', ip.slice(0, 60));
    recordPingmeCallback({ outcome: 'rejected_token', note: '回调地址 token 不匹配，请核对 PingMe 后台回调地址是否与本站一致', ip });
    return sendJson(res, 401, { retcode: 403, retmsg: 'invalid token' });
  }
  let body;
  try {
    body = await readJsonBody(req, MAX_CALLBACK_BODY);
  } catch (err) {
    recordPingmeCallback({ outcome: 'empty', note: '回调请求体不是合法 JSON：' + String((err && err.message) || '').slice(0, 80), ip });
    throw err;
  }
  // 兼容部分中转/代理把字段放在 data 对象里的写法
  const data = (body.data && typeof body.data === 'object' && !Array.isArray(body.data)) ? Object.assign({}, body.data, body) : body;
  const text = String(data.text !== undefined ? data.text : (data.content !== undefined ? data.content : (data.msg !== undefined ? data.msg : (data.message || '')))).trim();
  const app = String(data.app || data.appName || '').trim();
  const to = String(data.to !== undefined ? data.to : (data.receiver !== undefined ? data.receiver : (data.phone !== undefined ? data.phone : (data.number || '')))).trim();
  const from = String(data.from !== undefined ? data.from : (data.sender !== undefined ? data.sender : (data.msisdn || ''))).trim();
  const time = String(data.time || data.date || data.timestamp || '').trim();
  const userId = String(data.userId || data.user_id || '').trim();
  // 注意：userId 不一致不再丢弃（仍按号码归属校验），只在诊断信息里标记，避免账号 userId 写法差异导致所有短信被静默丢弃
  const userIdMismatch = Boolean(CONFIG.pingme.userId && userId && userId !== CONFIG.pingme.userId);
  if (userIdMismatch) console.warn('[pingme/callback] userId 不一致（仍继续按号码归属处理）:', userId);
  const payload = { app, from, to, text, time, userIdMismatch };
  if (!(text || to)) {
    recordPingmeCallback({ outcome: 'empty', note: '回调缺少 text 与 to 字段，无法入库', ip, payload });
    return sendJson(res, 200, { retcode: 0, retmsg: 'success' });
  }
  const ingested = ingestSmsMessage({ app, from, to, text, time, userId, source: 'callback' });
  const outcome = ingested.outcome;
  const ownerId = ingested.ownerId;
  const note = ingested.note;
  if (outcome === 'stored_unmatched') console.warn('[pingme/callback] no owner matched, to=', to, 'app=', app);
  payload.ownerMatched = Boolean(ownerId);
  recordPingmeCallback({ outcome, note, ip, payload });
  sendJson(res, 200, { retcode: 0, retmsg: 'success' });
}
function trimMessagesIn(s) {
  const counts = new Map();
  const kept = [];
  for (let i = s.messages.length - 1; i >= 0; i--) {
    const m = s.messages[i];
    const key = m.ownerId || '_unowned';
    const count = counts.get(key) || 0;
    if (count >= MAX_MESSAGES_PER_OWNER) continue;
    counts.set(key, count + 1);
    kept.push(m);
    if (kept.length >= MAX_MESSAGES_TOTAL) break;
  }
  s.messages = kept.reverse();
}

/* ------------------------------------------------------------------ *
 * API 路由
 * ------------------------------------------------------------------ */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method || 'GET';
  const bodyFor = () => readJsonBody(req);
  const routes = {
    'GET /api/auth/captcha': () => handleCaptcha(req, res),
    'POST /api/auth/send-code': () => handleSendCode(req, res),
    'POST /api/auth/verify-email': () => handleVerifyEmail(req, res),
    'POST /api/auth/reset-password': () => handleResetPassword(req, res),
    'POST /api/auth/register': () => handleRegister(req, res),
    'POST /api/auth/login': () => handleLogin(req, res),
    'POST /api/auth/logout': () => handleLogout(req, res),
    'GET /api/auth/me': () => handleMe(req, res),
    'POST /api/presence/heartbeat': () => handlePresenceHeartbeat(req, res),

    'GET /api/billing/summary': () => handleBillingSummary(req, res),
    'GET /api/billing/ledger': () => handleLedger(req, res, url),
    'GET /api/billing/orders': () => handleOrders(req, res),
    'POST /api/billing/orders': () => handleCreateOrder(req, res),
    'GET /api/billing/pay-methods': () => handlePayMethods(req, res),
    'POST /api/billing/order/query': async () => handleOrderQuery(req, res, await bodyFor()),
    'POST /api/billing/orders/delete': async () => handleDeleteOrder(req, res, await bodyFor()),

    'POST /api/alipay/notify': () => handleAlipayNotify(req, res),
    'GET /api/alipay/return': () => handleAlipayReturn(req, res, url),

    'POST /api/admin/login': async () => handleAdminLogin(req, res),
    'GET /api/admin/session': () => handleAdminSession(req, res),
    'POST /api/admin/logout': () => handleAdminLogout(req, res),
    'GET /api/admin/overview': () => handleAdminOverview(req, res),
    'GET /api/admin/backup': () => handleAdminBackupExport(req, res),
    'POST /api/admin/restore': async () => handleAdminRestore(req, res),
    'GET /api/admin/config': () => handleAdminConfig(req, res),
    'GET /api/admin/prices': () => handleAdminPrices(req, res, url),
    'GET /api/admin/prices/status': () => handleAdminPricesStatus(req, res),
    'POST /api/admin/prices/sync': async () => handleAdminPricesSync(req, res, url, await bodyFor()),
    'GET /api/admin/countries': () => handleAdminCountries(req, res, url),
    'POST /api/admin/countries': async () => handleAdminSetCountry(req, res, await bodyFor()),
    'POST /api/admin/apps/visibility': async () => handleAdminAppVisibility(req, res, await bodyFor()),
    'POST /api/admin/apps/note': async () => handleAdminAppNote(req, res, await bodyFor()),
    'GET /api/admin/users': () => handleAdminList(req, res, url, 'users'),
    'GET /api/admin/orders': () => handleAdminOrdersList(req, res, url),
    'GET /api/admin/ledger': () => handleAdminLedgerList(req, res, url),
    'GET /api/admin/audit': () => handleAdminList(req, res, url, 'audit'),
    'GET /api/admin/visitors': () => handleAdminVisitors(req, res, url),
    'POST /api/admin/visitor/delete': async () => handleAdminDeleteVisitor(req, res, await bodyFor()),
    'POST /api/track': async () => handleVisitorTrack(req, res, await bodyFor()),
    'GET /api/admin/reconcile': () => handleAdminReconcile(req, res, url),
    'POST /api/admin/order/confirm': async () => handleAdminOrder(req, res, await bodyFor(), 'confirm'),
    'POST /api/admin/order/reject': async () => handleAdminOrder(req, res, await bodyFor(), 'reject'),
    'POST /api/admin/order/delete': async () => handleAdminDeleteOrder(req, res, await bodyFor()),
    'POST /api/admin/orders/delete': async () => handleAdminDeleteOrders(req, res, await bodyFor()),
    'POST /api/admin/ledger/delete': async () => handleAdminDeleteLedger(req, res, await bodyFor()),
    'POST /api/admin/user/suspend': async () => handleAdminUser(req, res, await bodyFor(), 'suspend'),
    'POST /api/admin/user/activate': async () => handleAdminUser(req, res, await bodyFor(), 'activate'),
    'POST /api/admin/user/adjust': async () => handleAdminUser(req, res, await bodyFor(), 'adjust'),
    'POST /api/admin/user/create': async () => handleAdminUserCreate(req, res, await bodyFor()),
    'POST /api/admin/user/delete': async () => handleAdminUserDelete(req, res, await bodyFor()),
    'GET /api/admin/user/detail': () => handleAdminUserDetail(req, res, url),
    'POST /api/admin/user/reset-password': async () => handleAdminUserResetPassword(req, res, await bodyFor()),
    'POST /api/admin/order/query': async () => handleAdminOrderQuery(req, res, await bodyFor()),
    'POST /api/admin/mail/test': async () => handleAdminMailTest(req, res, await bodyFor()),
    'GET /api/admin/pingme-web/captcha': async () => handleAdminPingmeWebCaptcha(req, res),
    'GET /api/admin/pingme-web/risk-captcha': async () => handleAdminPingmeWebRiskCaptcha(req, res),
    'POST /api/admin/pingme-web/risk-captcha': async () => handleAdminPingmeWebRiskConfirm(req, res, await bodyFor()),
    'POST /api/admin/pingme-web/send-code': async () => handleAdminPingmeWebSendCode(req, res, await bodyFor()),
    'POST /api/admin/pingme-web/login': async () => handleAdminPingmeWebLogin(req, res, await bodyFor()),
    'POST /api/admin/pingme-web/logout': async () => handleAdminPingmeWebLogout(req, res),
    'POST /api/admin/pingme-web/check': async () => handleAdminPingmeWebCheck(req, res),
    'POST /api/admin/pingme-web/poll-sms': async () => handleAdminPingmeWebPollSms(req, res),
    'POST /api/admin/alipay/test': () => handleAdminAlipayTest(req, res),
    'POST /api/admin/settings': async () => handleAdminSettings(req, res, await bodyFor()),
    'POST /api/admin/crypto/rate': async () => handleAdminCryptoRate(req, res),
    'POST /api/admin/password': async () => handleAdminChangePassword(req, res),
    'GET /api/admin/admins': () => handleAdminAdmins(req, res),
    'POST /api/admin/admins': async () => handleAdminCreateAdmin(req, res),
    'POST /api/admin/admins/reset-password': async () => handleAdminResetAdminPassword(req, res),
    'POST /api/admin/admins/status': async () => handleAdminSetAdminStatus(req, res),

    'GET /api/pingme/status': () => handleStatus(req, res),
    'GET /api/pingme/quote': () => handleQuote(req, res, url),
    'POST /api/pingme/apps': () => handleApps(req, res),
    'POST /api/pingme/lock': () => handleLock(req, res),
    'GET /api/pingme/lock-status': () => handleLockStatus(req, res, url),
    'GET /api/pingme/captcha': () => handlePingmeCaptcha(req, res),
    'POST /api/pingme/captcha': async () => handlePingmeCaptchaConfirm(req, res, await bodyFor()),
    'GET /api/pingme/numbers': () => handleNumbers(req, res, url),
    'POST /api/pingme/sub': () => handleSub(req, res),
    'POST /api/pingme/unsub': () => handleUnsub(req, res),
    'GET /api/pingme/sub-history': () => handleSubHistory(req, res, url),
    'POST /api/pingme/restore': () => handleRestore(req, res),
    'GET /api/pingme/messages': () => handleMessages(req, res, url),
    'POST /api/pingme/callback': () => handleCallback(req, res, url),
    'GET /api/pingme/callback': () => sendJson(res, 200, { ok: true, message: 'callback endpoint ready (POST only)' }),
    'GET /api/health': () => sendJson(res, 200, { ok: true, time: Date.now(), store: store.kind })
  };
  const handler = routes[`${method} ${p}`];
  if (!handler) {
    if (Object.keys(routes).some((k) => k.endsWith(' ' + p))) throw new ApiError(405, 'method_not_allowed', '请求方法不支持');
    throw new ApiError(404, 'not_found', '接口不存在');
  }
  await handler();
}

/* ------------------------------------------------------------------ *
 * 启动
 * ------------------------------------------------------------------ */
const server = http.createServer(async (req, res) => {
  // 把请求与它自己的响应关联，避免并发请求共用全局 req 导致 HTTPS 判断串扰。
  res._jmRequest = req;
  const url = (() => { try { return new URL(req.url || '/', 'http://localhost'); } catch { return null; } })();
  if (!url) return sendText(res, 400, 'Bad Request');
  try {
    if (url.pathname.startsWith('/api/')) { await handleApi(req, res, url); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'Method Not Allowed');
    serveStatic(req, res, url.pathname);
  } catch (err) {
    if (res.headersSent || res.writableEnded) { try { res.end(); } catch { /* ignore */ } return; }
    if (err instanceof ApiError) {
      sendJson(res, err.status, { ok: false, code: err.code, message: err.message });
      return;
    }
    console.error('[server error]', err);
    sendJson(res, 500, { ok: false, code: 'server_error', message: '服务器内部错误' });
  }
});

const allowPortShift = /^(1|true|yes)$/i.test(process.env.JM_ALLOW_PORT_SHIFT || '');

function listenOn(port, attempt) {
  const onError = (err) => {
    if (err && err.code === 'EADDRINUSE' && allowPortShift && attempt < 10) {
      console.warn(`端口 ${port} 已被占用，尝试使用端口 ${port + 1}`);
      setTimeout(() => listenOn(port + 1, attempt + 1), 30);
      return;
    }
    if (err && err.code === 'EADDRINUSE') {
      console.error(`服务启动失败：端口 ${port} 已被占用。反代端口必须固定，请释放该端口后重启（如确需自动顺延端口请设置 JM_ALLOW_PORT_SHIFT=1）。`);
      process.exit(1);
    }
    console.error('服务启动失败：', err);
    process.exit(1);
  };
  server.once('error', onError);
  server.listen(port, CONFIG.host, () => {
    server.removeListener('error', onError);
    server.on('error', (err) => console.error('[server error]', err));
    const shownHost = CONFIG.host === '0.0.0.0' || CONFIG.host === '::' ? '127.0.0.1' : CONFIG.host;
    const base = CONFIG.publicBaseUrl || `http://${shownHost}:${port}`;
    console.log('');
    console.log('  JM 网站服务已启动');
    console.log(`  页面地址:      ${base}/`);
    console.log(`  管理后台:      ${base}/admin`);
    console.log(`  存储引擎:      ${store.kind === 'supabase' ? 'Supabase PostgreSQL（分表：jm_admins / jm_users / jm_orders / jm_ledger 等）' : store.kind === 'sqlite' ? 'SQLite (WAL)' : 'JSON 文件（建议切换 Supabase）'}`);
    console.log(`  验证码接口 Key: ${pingmeConfigured() ? '已配置（来自环境变量）' : '未配置（请在 .env 填写 PINGME_APP_KEY / PINGME_USER_ID）'}`);
    console.log(`  管理后台:      ${adminAccountsCount() ? '管理员 ' + adminAccountsCount() + ' 个（存储于数据库 jm_admins 表）' : '无管理员账号（请配置 ADMIN_LOGIN_* 作为初始管理员）'}${CONFIG.adminToken ? '，兼容 ADMIN_TOKEN' : ''}`);
    console.log(`  邮件发送:      ${mailer.getConfig().driver}${mailer.getConfig().driver === 'console' ? '（验证码打印在控制台）' : ''}，来源：${mailer.configStatus().source === 'database' ? '后台数据库' : '环境变量'}`);
    console.log(`  支付宝支付:    ${alipay.configured() ? '已配置（' + (alipay.configStatus().source === 'database' ? '后台数据库' : '环境变量') + '，' + alipay.getConfig().gateway + '）' : '未配置（可在管理后台「邮件与支付」填写并保存）'}`);
    console.log(`  支付宝回调:    ${CONFIG.publicBaseUrl ? CONFIG.publicBaseUrl + '/api/alipay/notify' : '需配置 PUBLIC_BASE_URL 后提供给支付宝'}`);
    console.log(`  短信回调地址:  ${base}/api/pingme/callback${CONFIG.pingme.callbackToken ? '?token=***' : ''}`);
    console.log(`  虚拟币收款:    ${CRYPTO_METHODS.map((id) => `${cryptoPay.methodMeta(id).nameZh}${cryptoMethodReady(id) ? '✓' : '✗'}`).join(' ')}（后台「邮件与支付」可配置收款地址/汇率）`);
    console.log('');
    initPriceScheduler();
    initCryptoPoller();
    initPingmeWebKeepAlive();
    initPingmeWebSmsPoller();
    initWebNumberExpirySweeper();
    initApiNumberReconciler();
  });
}
ensureAdminSeed();
listenOn(CONFIG.port, 0);

process.on('SIGINT', () => { try { saveDb(); } catch { /* ignore */ } process.exit(0); });
process.on('SIGTERM', () => { try { saveDb(); } catch { /* ignore */ } process.exit(0); });
