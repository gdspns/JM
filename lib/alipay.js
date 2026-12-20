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
 * 所有私钥只从环境变量读取，绝不下发浏览器。
 */

const crypto = require('crypto');

const CONFIG = {
  appId: String(process.env.ALIPAY_APP_ID || '').trim(),
  privateKey: String(process.env.ALIPAY_PRIVATE_KEY || '').trim(),
  publicKey: String(process.env.ALIPAY_PUBLIC_KEY || '').trim(),
  gateway: String(
    process.env.ALIPAY_GATEWAY ||
    (/^(1|true|yes)$/i.test(process.env.ALIPAY_SANDBOX || '')
      ? 'https://openapi-sandbox.dl.alipaydev.com/gateway.do'
      : 'https://openapi.alipay.com/gateway.do')
  ).trim(),
  notifyUrl: String(process.env.ALIPAY_NOTIFY_URL || '').trim(),
  returnUrl: String(process.env.ALIPAY_RETURN_URL || '').trim(),
  timeoutMs: parseInt(process.env.ALIPAY_TIMEOUT_MS || '15000', 10) || 15000,
  sellerId: String(process.env.ALIPAY_SELLER_ID || '').trim()
};

function configured() { return Boolean(CONFIG.appId && CONFIG.privateKey && CONFIG.publicKey); }

function configStatus() {
  return {
    configured: configured(),
    appId: CONFIG.appId ? mask(CONFIG.appId) : '',
    gateway: configured() ? CONFIG.gateway : '',
    sandbox: /alipaydev|sandbox/i.test(CONFIG.gateway),
    notifyUrl: CONFIG.notifyUrl,
    returnUrl: CONFIG.returnUrl,
    hasPrivateKey: Boolean(CONFIG.privateKey),
    hasPublicKey: Boolean(CONFIG.publicKey),
    signType: 'RSA2'
  };
}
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
  throw new Error(`ALIPAY_${kind.toUpperCase()}_KEY 格式无法识别：${last ? last.message : '空密钥'}`);
}

/** 支付宝待签名字符串：排除 sign/sign_type，按 key 字典序，空值不参与，不编码 */
function buildSignContent(params) {
  return Object.keys(params)
    .filter((k) => k !== 'sign' && k !== 'sign_type')
    .filter((k) => params[k] !== undefined && params[k] !== null && String(params[k]) !== '')
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join('&');
}

function sign(params) {
  const key = loadKey(CONFIG.privateKey, 'private');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(buildSignContent(params), 'utf8');
  return signer.sign(key, 'base64');
}

function verifySign(params, signature) {
  if (!signature) return false;
  try {
    const key = loadKey(CONFIG.publicKey, 'public');
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(buildSignContent(params), 'utf8');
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
  const params = {
    app_id: CONFIG.appId,
    method,
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: timestamp(),
    version: '1.0',
    biz_content: typeof bizContent === 'string' ? bizContent : JSON.stringify(bizContent || {})
  };
  if (extra && extra.notifyUrl !== false && CONFIG.notifyUrl) params.notify_url = CONFIG.notifyUrl;
  if (extra && extra.returnUrl && CONFIG.returnUrl) params.return_url = CONFIG.returnUrl;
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
  if (!configured()) throw new Error('支付宝未配置：请在 .env 填写 ALIPAY_APP_ID / ALIPAY_PRIVATE_KEY / ALIPAY_PUBLIC_KEY');
}

/** 电脑网站支付：返回可直接跳转的官方收银台 URL */
function buildPagePayUrl({ outTradeNo, amountFen, subject, returnUrl }) {
  assertConfigured();
  const biz = {
    out_trade_no: String(outTradeNo),
    total_amount: (Number(amountFen) / 100).toFixed(2),
    subject: String(subject || 'JM 余额充值').slice(0, 256),
    product_code: 'FAST_INSTANT_TRADE_PAY'
  };
  const params = withSign(commonParams('alipay.trade.page.pay', biz, { returnUrl: true }));
  if (returnUrl) params.return_url = returnUrl;
  return `${CONFIG.gateway}?${toQuery(params)}`;
}

/** 手机网站支付 */
function buildWapPayUrl({ outTradeNo, amountFen, subject, returnUrl }) {
  assertConfigured();
  const biz = {
    out_trade_no: String(outTradeNo),
    total_amount: (Number(amountFen) / 100).toFixed(2),
    subject: String(subject || 'JM 余额充值').slice(0, 256),
    product_code: 'QUICK_WAP_WAY'
  };
  const params = withSign(commonParams('alipay.trade.wap.pay', biz, { returnUrl: true }));
  if (returnUrl) params.return_url = returnUrl;
  return `${CONFIG.gateway}?${toQuery(params)}`;
}

async function request(method, bizContent) {
  assertConfigured();
  const params = withSign(commonParams(method, bizContent, { returnUrl: false }));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.timeoutMs);
  let raw;
  try {
    const resp = await fetch(CONFIG.gateway, {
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
    throw new Error(`支付宝接口失败：${(result && (result.sub_msg || result.msg)) || '未知错误'} (${(result && result.code) || '-'})`);
  }
  return result;
}

/** 当面付扫码：返回 qr_code */
function precreate({ outTradeNo, amountFen, subject }) {
  return request('alipay.trade.precreate', {
    out_trade_no: String(outTradeNo),
    total_amount: (Number(amountFen) / 100).toFixed(2),
    subject: String(subject || 'JM 余额充值').slice(0, 256)
  });
}

/** 主动查单 */
function query(outTradeNo) {
  return request('alipay.trade.query', { out_trade_no: String(outTradeNo) });
}

/** 关闭未支付订单（可选） */
function close(outTradeNo) {
  return request('alipay.trade.close', { out_trade_no: String(outTradeNo) });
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
  if (!configStatus().configured) return { ok: false, error: '支付宝未配置' };
  if (CONFIG.appId && params.app_id !== CONFIG.appId) return { ok: false, error: 'app_id 不匹配' };
  if (!verifySign(params, params.sign)) return { ok: false, error: '签名验证失败' };
  return { ok: true, params };
}

/** 判断查单结果是否为已支付 */
function isPaid(result) {
  if (!result) return false;
  return result.trade_status === 'TRADE_SUCCESS' || result.trade_status === 'TRADE_FINISHED';
}

module.exports = {
  CONFIG, configured, configStatus, buildSignContent, sign, verifySign,
  buildPagePayUrl, buildWapPayUrl, precreate, query, close, parseNotify, isPaid
};
