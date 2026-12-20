'use strict';

/**
 * 支付宝开放平台官方网关客户端（零第三方依赖，Node.js 18+）
 *
 * 实现：
 *  - RSA2（SHA256withRSA）签名 / 验签，兼容 PEM 与裸 base64 密钥
 *  - alipay.trade.page.pay  电脑网站支付（跳转支付宝收银台）
 *  - alipay.trade.wap.pay   手机网站支付
 *  - alipay.trade.precreate 当面付扫码
 *  - alipay.trade.query     主动查单（回调后二次确认）
 *  - 异步通知验签（必须用原始 x-www-form-urlencoded body）
 *
 * 配置优先级：后台数据库（jm_settings，通过 configure() 注入）> 环境变量。
 * 所有私钥只在服务端使用，绝不下发浏览器。
 */

const crypto = require('crypto');

const SANDBOX_GATEWAY = 'https://openapi-sandbox.dl.alipaydev.com/gateway.do';
const PROD_GATEWAY = 'https://openapi.alipay.com/gateway.do';

const ENV = {
  appId: String(process.env.ALIPAY_APP_ID || '').trim(),
  privateKey: String(process.env.ALIPAY_PRIVATE_KEY || '').trim(),
  publicKey: String(process.env.ALIPAY_PUBLIC_KEY || '').trim(),
  gateway: String(process.env.ALIPAY_GATEWAY || '').trim(),
  sandbox: /^(1|true|yes)$/i.test(process.env.ALIPAY_SANDBOX || ''),
  notifyUrl: String(process.env.ALIPAY_NOTIFY_URL || '').trim(),
  returnUrl: String(process.env.ALIPAY_RETURN_URL || '').trim(),
  timeoutMs: parseInt(process.env.ALIPAY_TIMEOUT_MS || '15000', 10) || 15000,
  sellerId: String(process.env.ALIPAY_SELLER_ID || '').trim()
};

// 后台数据库里保存的配置（由 server.js 调用 configure() 注入）
let OVERRIDE = {};
let OVERRIDE_ACTIVE = false;

function nonEmpty(v) {
  return v !== undefined && v !== null && String(v).trim() !== '';
}

/**
 * 注入后台配置。未提供或为空的字段回退到环境变量。
 * patch: { appId, privateKey, publicKey, gateway, sandbox, notifyUrl, returnUrl, sellerId }
 */
function configure(patch) {
  OVERRIDE = patch && typeof patch === 'object' ? Object.assign({}, patch) : {};
  OVERRIDE_ACTIVE = Object.keys(OVERRIDE).length > 0;
}

function resolveConfig() {
  const o = OVERRIDE;
  const pick = (k) => (nonEmpty(o[k]) ? String(o[k]).trim() : ENV[k]);
  const sandbox = nonEmpty(o.gateway)
    ? /alipaydev|sandbox/i.test(String(o.gateway))
    : (typeof o.sandbox === 'boolean' ? o.sandbox : ENV.sandbox);
  let gateway;
  if (nonEmpty(o.gateway)) gateway = String(o.gateway).trim();
  else if (typeof o.sandbox === 'boolean') gateway = o.sandbox ? SANDBOX_GATEWAY : (ENV.gateway && !ENV.sandbox ? ENV.gateway : PROD_GATEWAY);
  else gateway = ENV.gateway || (ENV.sandbox ? SANDBOX_GATEWAY : PROD_GATEWAY);
  return {
    appId: String(pick('appId') || '').trim(),
    privateKey: String(pick('privateKey') || '').trim(),
    publicKey: String(pick('publicKey') || '').trim(),
    gateway,
    sandbox,
    notifyUrl: String(pick('notifyUrl') || '').trim(),
    returnUrl: String(pick('returnUrl') || '').trim(),
    timeoutMs: ENV.timeoutMs,
    sellerId: String(pick('sellerId') || '').trim()
  };
}

function cfg() { return resolveConfig(); }

function configured() {
  const c = cfg();
  return Boolean(c.appId && c.privateKey && c.publicKey);
}

function configStatus() {
  const c = cfg();
  return {
    configured: configured(),
    appId: c.appId ? mask(c.appId) : '',
    gateway: configured() ? c.gateway : '',
    sandbox: Boolean(c.sandbox),
    notifyUrl: c.notifyUrl,
    returnUrl: c.returnUrl,
    hasPrivateKey: Boolean(c.privateKey),
    hasPublicKey: Boolean(c.publicKey),
    signType: 'RSA2',
    source: OVERRIDE_ACTIVE ? 'database' : 'env'
  };
}

/** 服务端内部使用：返回完整解析后的配置（含明文密钥，切勿直接下发浏览器） */
function getConfig() { return cfg(); }

function mask(s) { return s.length <= 6 ? s : s.slice(0, 4) + '****' + s.slice(-2); }

function wrapPem(raw, kind) {
  const s = String(raw || '').trim().replace(/\\n/g, '\n');
  if (!s) return '';
  if (s.startsWith('-----BEGIN')) return s;
  const body = s.replace(/\s/g, '').match(/.{1,64}/g);
  if (!body) return '';
  const label = kind === 'public' ? 'PUBLIC KEY' : 'PRIVATE KEY';
  return `-----BEGIN ${label}-----\n${body.join('\n')}\n-----END ${label}-----`;
}

function loadKey(raw, kind) {
  const candidates = [wrapPem(raw, kind)];
  if (kind === 'private') {
    const s = String(raw || '').trim();
    if (!s.startsWith('-----BEGIN')) {
      const body = s.replace(/\s/g, '').match(/.{1,64}/g) || [];
      candidates.push(`-----BEGIN RSA PRIVATE KEY-----\n${body.join('\n')}\n-----END RSA PRIVATE KEY-----`);
    }
  } else {
    const s = String(raw || '').trim();
    if (!s.startsWith('-----BEGIN')) {
      const body = s.replace(/\s/g, '').match(/.{1,64}/g) || [];
      candidates.push(`-----BEGIN RSA PUBLIC KEY-----\n${body.join('\n')}\n-----END RSA PUBLIC KEY-----`);
    }
  }
  let last;
  for (const pem of candidates) {
    try {
      const key = kind === 'private' ? crypto.createPrivateKey(pem) : crypto.createPublicKey(pem);
      if (key) return key;
    } catch (err) { last = err; }
  }
  throw new Error(`支付宝${kind === 'private' ? '应用私钥' : '支付宝公钥'}格式无法识别：${last ? last.message : '空密钥'}`);
}

/** 校验密钥格式（保存到后台前调用），通过返回 true，否则抛错 */
function validateKey(raw, kind) {
  loadKey(raw, kind);
  return true;
}

/**
 * 由当前配置的应用私钥推导出对应的应用公钥（SPKI 裸 base64，不含 PEM 头尾）。
 * 应用公钥不是敏感信息，仅供后台核对「支付宝开放平台上登记的应用公钥」是否与私钥配对。
 */
function derivedPublicKey() {
  const c = cfg();
  if (!c.privateKey) return '';
  try {
    const key = loadKey(c.privateKey, 'private');
    return crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
  } catch (err) {
    return '';
  }
}

/**
 * 支付宝待签名字符串：按 key 字典序、空值不参与、不编码。
 *  - 请求签名（网关调用 / 收银台跳转）：包含 sign_type，只排除 sign。
 *    支付宝网关校验请求签名时生成的待验签串里包含 sign_type=RSA2，
 *    若签名时剔除 sign_type 会稳定报 40002 / isv.invalid-signature。
 *  - 异步通知验签：同时排除 sign 与 sign_type（支付宝通知验签规范）。
 */
function buildSignContent(params, opts) {
  const excludeSignType = Boolean(opts && opts.excludeSignType);
  return Object.keys(params)
    .filter((k) => k !== 'sign' && !(excludeSignType && k === 'sign_type'))
    .filter((k) => params[k] !== undefined && params[k] !== null && String(params[k]) !== '')
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join('&');
}

function sign(params) {
  const key = loadKey(cfg().privateKey, 'private');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(buildSignContent(params), 'utf8');
  return signer.sign(key, 'base64');
}

function verifySign(params, signature) {
  if (!signature) return false;
  try {
    const key = loadKey(cfg().publicKey, 'public');
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(buildSignContent(params, { excludeSignType: true }), 'utf8');
    return verifier.verify(key, String(signature), 'base64');
  } catch (err) {
    console.error('[alipay] 验签失败：', err.message);
    return false;
  }
}

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function commonParams(method, bizContent, extra) {
  const c = cfg();
  const params = {
    app_id: c.appId,
    method,
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: timestamp(),
    version: '1.0',
    biz_content: typeof bizContent === 'string' ? bizContent : JSON.stringify(bizContent || {})
  };
  if (extra && extra.notifyUrl !== false && c.notifyUrl) params.notify_url = c.notifyUrl;
  if (extra && extra.returnUrl && c.returnUrl) params.return_url = c.returnUrl;
  return params;
}

function withSign(params) {
  const out = Object.assign({}, params);
  out.sign = sign(out);
  return out;
}

function toQuery(params) {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && String(params[k]) !== '')
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
    .join('&');
}

function assertConfigured() {
  if (!configured()) {
    throw new Error('支付宝未配置：请在管理后台「邮件与支付」填写应用 APPID、应用私钥与支付宝公钥并保存');
  }
}

/** 电脑网站支付：返回可直接跳转的官方收银台 URL */
function buildPagePayUrl({ outTradeNo, amountFen, subject, returnUrl }) {
  assertConfigured();
  const biz = {
    out_trade_no: String(outTradeNo),
    total_amount: (Number(amountFen) / 100).toFixed(2),
    subject: String(subject || 'JM 余额充值').slice(0, 256),
    product_code: 'FAST_INSTANT_TRADE_PAY',
    timeout_express: '15m'
  };
  const params = withSign(commonParams('alipay.trade.page.pay', biz, { returnUrl: true }));
  if (returnUrl) params.return_url = returnUrl;
  return `${cfg().gateway}?${toQuery(params)}`;
}

/** 手机网站支付 */
function buildWapPayUrl({ outTradeNo, amountFen, subject, returnUrl }) {
  assertConfigured();
  const biz = {
    out_trade_no: String(outTradeNo),
    total_amount: (Number(amountFen) / 100).toFixed(2),
    subject: String(subject || 'JM 余额充值').slice(0, 256),
    product_code: 'QUICK_WAP_WAY',
    timeout_express: '15m'
  };
  const params = withSign(commonParams('alipay.trade.wap.pay', biz, { returnUrl: true }));
  if (returnUrl) params.return_url = returnUrl;
  return `${cfg().gateway}?${toQuery(params)}`;
}

async function request(method, bizContent, extra) {
  assertConfigured();
  const c = cfg();
  const params = withSign(commonParams(method, bizContent, Object.assign({ returnUrl: false }, extra || {})));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), c.timeoutMs);
  let raw;
  try {
    const resp = await fetch(c.gateway, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8', accept: 'application/json' },
      body: toQuery(params),
      signal: controller.signal
    });
    raw = await resp.text();
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('支付宝网关请求超时');
    throw err;
  } finally {
    clearTimeout(timer);
  }
  let json;
  try { json = JSON.parse(raw); } catch { throw new Error('支付宝网关返回格式异常'); }
  const key = Object.keys(json).find((k) => k.endsWith('_response'));
  const result = key ? json[key] : json;
  if (!result || (result.code && result.code !== '10000')) {
    const code = (result && result.code) || '-';
    const subCode = (result && result.sub_code) || '';
    const detail = (result && (result.sub_msg || result.msg)) || '未知错误';
    throw new Error(`支付宝接口失败：${detail} (${code}${subCode ? '/' + subCode : ''})`);
  }
  return result;
}

/** 当面付扫码：返回 qr_code */
function precreate({ outTradeNo, amountFen, subject }) {
  return request('alipay.trade.precreate', {
    out_trade_no: String(outTradeNo),
    total_amount: (Number(amountFen) / 100).toFixed(2),
    subject: String(subject || 'JM 余额充值').slice(0, 256),
    timeout_express: '15m'
  });
}

/** 主动查单 */
function query(outTradeNo) {
  return request('alipay.trade.query', { out_trade_no: String(outTradeNo) }, { notifyUrl: false });
}

/** 关闭未支付订单（可选） */
function close(outTradeNo) {
  return request('alipay.trade.close', { out_trade_no: String(outTradeNo) }, { notifyUrl: false });
}

/**
 * 解析并验证异步通知。rawBody 必须是原始 urlencoded 字符串，
 * 不能先 JSON 化或重排参数，否则验签会失败。
 */
function parseNotify(rawBody) {
  let params;
  try { params = Object.fromEntries(new URLSearchParams(rawBody || '')); }
  catch { return { ok: false, error: '通知格式错误' }; }
  if (!params.sign) return { ok: false, error: '通知缺少签名' };
  const c = cfg();
  if (!configured()) return { ok: false, error: '支付宝未配置' };
  if (c.appId && params.app_id !== c.appId) return { ok: false, error: 'app_id 不匹配' };
  if (!verifySign(params, params.sign)) return { ok: false, error: '签名验证失败' };
  return { ok: true, params };
}

/** 判断查单结果是否为已支付 */
function isPaid(result) {
  if (!result) return false;
  return result.trade_status === 'TRADE_SUCCESS' || result.trade_status === 'TRADE_FINISHED';
}

module.exports = {
  configured, configStatus, getConfig, configure, validateKey, derivedPublicKey, buildSignContent, sign, verifySign,
  buildPagePayUrl, buildWapPayUrl, precreate, query, close, parseNotify, isPaid
};
