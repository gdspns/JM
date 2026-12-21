'use strict';

/**
 * 虚拟币收款核心模块（零第三方依赖）
 *
 * 支持三种收款方式：
 *  - trx         TRX 原生币（TRON 波场）
 *  - usdt_trc20  USDT（TRON / TRC20）
 *  - usdt_bep20  USDT（BNB Smart Chain / BEP20）
 *
 * 设计要点（参考 djs-faka / dujiao-next 的 trongrid、bep20rpc、personalqr 实现）：
 *  1. 汇率：优先币安实时行情 USDT/CNY（P2P 买一价中位数，失败回退币安产品汇率接口），
 *     TRX 另取币安现货 TRX/USDT 相乘；缓存 10 分钟。实时获取失败时依次沿用
 *     「最后一次成功的实时汇率」→「后台手填的兜底汇率」。
 *  2. 防撞单：按汇率把充值金额换算成 2 位小数的币额（XX.XX），再在小数点后第 2 位随机加
 *     0.01~0.09 个币（如 5.00 TRX → 5.07 TRX），并避开当前未完成订单已占用的金额；
 *     对应人民币参考金额按「币额 × 汇率」折算展示，余额仍按订单原人民币金额入账。
 *  3. 到账校验：只读查询，不需要私钥。TRON 走 TronGrid 账户交易 / TRC20 转账接口，
 *     BSC 走 JSON-RPC eth_getLogs 扫 USDT Transfer 事件；要求链上到账金额与订单
 *     应付数量完全一致才自动入账。
 *  4. 手续费：TRX 原生转账的网络费由波场从付款方 TRX 余额自动扣除（noFee），
 *     收款方实收全额；TRC20 / BEP20 使用固定默认网络手续费（2 / 0.01 USDT），
 *     后台无需配置，用户端收银台展示「未加手续费的实际到账数量」并在币安教程中说明。
 */

const nodeCrypto = require('crypto');
const { execFile } = require('child_process');

const METHODS = {
  trx: {
    id: 'trx', coin: 'TRX', chain: 'tron', chainLabel: 'TRON',
    networkLabel: 'TRON（波场）', nameZh: 'TRX（波场）', nameEn: 'TRX (TRON)', networkLabelEn: 'TRON',
    decimals: 6, feeDefault: '0', feeDivisor: '1', noFee: true,
    addressPattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
    addressHint: 'TRON 地址（T 开头，34 位）'
  },
  usdt_trc20: {
    id: 'usdt_trc20', coin: 'USDT', chain: 'tron', chainLabel: 'TRON', contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    networkLabel: 'TRON（TRC20）', nameZh: 'USDT（TRC20）', nameEn: 'USDT (TRC20)', networkLabelEn: 'TRON (TRC20)',
    decimals: 6, feeDefault: '2', feeDivisor: '1',
    addressPattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
    addressHint: 'TRON 地址（T 开头，34 位）'
  },
  usdt_bep20: {
    id: 'usdt_bep20', coin: 'USDT', chain: 'bsc', chainLabel: 'BSC', contract: '0x55d398326f99059fF775485246999027B3197955',
    networkLabel: 'BNB Smart Chain（BEP20）', nameZh: 'USDT（BEP20）', nameEn: 'USDT (BEP20)', networkLabelEn: 'BNB Smart Chain (BEP20)',
    decimals: 6, feeDefault: '0.01', feeDivisor: '1',
    addressPattern: /^0x[0-9a-fA-F]{40}$/,
    addressHint: 'BSC 地址（0x 开头，40 位十六进制）'
  }
};
const METHOD_IDS = Object.keys(METHODS);

const USDT_TRC20_CONTRACT = METHODS.usdt_trc20.contract;
const USDT_BEP20_CONTRACT = METHODS.usdt_bep20.contract;
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const RATE_TTL_MS = 10 * 60 * 1000;

const DEFAULT_P2P_URL = 'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search';
const DEFAULT_PRODUCT_URL = 'https://www.binance.com/bapi/asset/v1/public/asset-service/product/currency';
const DEFAULT_SPOT_URL = 'https://data-api.binance.vision/api/v3/ticker/price';
const DEFAULT_SPOT_FALLBACK_URL = 'https://api.binance.com/api/v3/ticker/price';
const DEFAULT_TRON_API = 'https://api.trongrid.io';
const DEFAULT_BSC_RPCS = ['https://bsc-dataseed.binance.org', 'https://bsc-dataseed1.binance.org', 'https://bsc-dataseed1.defibit.io'];

function methodMeta(id) { return METHODS[String(id || '')] || null; }
function isCryptoMethod(id) { return Boolean(METHODS[String(id || '')]); }

/* ----------------------------- 定点小数工具 ----------------------------- */

function pow10(n) { return 10n ** BigInt(n); }

/** 把 "12.345" 这类十进制字符串转成指定小数位的 BigInt（多余位截断，不做四舍五入） */
function decToUnits(value, decimals) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const neg = m[1] === '-';
  const whole = m[2] || '0';
  const frac = ((m[3] || '') + '0'.repeat(decimals)).slice(0, decimals);
  const units = BigInt(whole) * pow10(decimals) + BigInt(frac || '0');
  return neg ? -units : units;
}

/** 把 BigInt 最小单位格式化为固定小数位字符串 */
function unitsToFixed(units, decimals) {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const base = pow10(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, '0');
  return (neg ? '-' : '') + whole.toString() + (decimals > 0 ? '.' + frac : '');
}

/** 去掉多余的尾随 0（保留至少 minDecimals 位）用于界面展示 */
function trimFixed(value, minDecimals) {
  const s = String(value || '');
  if (!s.includes('.')) return s;
  const keep = Math.max(0, Number(minDecimals) || 0);
  const parts = s.split('.');
  const whole = parts[0];
  let frac = (parts[1] || '').replace(/0+$/, '');
  if (frac.length < keep) frac += '0'.repeat(keep - frac.length);
  return frac ? whole + '.' + frac : whole;
}

/** 固定 6 位小数相加（链上金额 + 网络手续费） */
function addCoinAmount(a, b, decimals) {
  const d = decimals === undefined ? 6 : decimals;
  const ua = decToUnits(a, d);
  const ub = decToUnits(b, d);
  if (ua === null || ub === null) return '';
  return unitsToFixed(ua + ub, d);
}

/** 人民币金额（分）按「1 币 = ? 元」换算为链上币数量（指定小数位，截断不四舍五入） */
function fiatFenToCoin(fen, rateCnyPerCoin, decimals) {
  const d = decimals === undefined ? 6 : decimals;
  const rateUnits = decToUnits(rateCnyPerCoin, 8);
  if (rateUnits === null || rateUnits <= 0n) return null;
  const f = BigInt(Math.round(Number(fen)));
  if (f <= 0n) return null;
  // 币数量 = (fen / 100) / rate ；以 10^-d 为单位 → fen * 10^(d+6) / rateUnits
  const units = (f * pow10(d + 6)) / rateUnits;
  if (units <= 0n) return null;
  return unitsToFixed(units, d);
}

/** 币数量（2 位小数）反算对应人民币金额（分，四舍五入），仅用于展示应付人民币参考值 */
function coinAmountToFiatFen(coinAmount, rateCnyPerCoin) {
  const u = decToUnits(coinAmount, 2);
  const rateUnits = decToUnits(rateCnyPerCoin, 8);
  if (u === null || u <= 0n || rateUnits === null || rateUnits <= 0n) return null;
  // u = 币 * 100，rateUnits = 汇率 * 1e8 → u * rateUnits = 币*汇率*1e10 = 分 * 1e8
  const fen = (u * rateUnits + 50000000n) / 100000000n;
  const n = Number(fen);
  return Number.isSafeInteger(n) ? n : null;
}

/** 币数量（订单为 2 位小数，按最多 6 位小数解析）转链上最小单位字符串（TRON 6 位 / BEP20 18 位） */
function coinAmountToChainUnits(coinAmount, decimals) {
  const u6 = decToUnits(coinAmount, 6);
  if (u6 === null) return null;
  if (decimals <= 6) return u6;
  return u6 * pow10(decimals - 6);
}

/** 校验并规范化后台填写的币额/手续费字符串 */
function normalizeDecimalString(value, opts) {
  const o = opts || {};
  const s = String(value === undefined || value === null ? '' : value).trim();
  if (!s) return '';
  if (!/^\d+(\.\d{1,8})?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  if (o.positive && n <= 0) return null;
  if (o.max !== undefined && n > o.max) return null;
  return String(s);
}

/* -------------------------------- HTTP -------------------------------- */

function curlJson(url, options, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const opts = options || {};
    const headers = opts.headers || {};
    const args = ['-sS', '-L', '--max-time', String(Math.max(2, Math.ceil((Number(timeoutMs) || 9000) / 1000)))];
    if (!headers['user-agent'] && !headers['User-Agent']) args.push('-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');
    for (const [k, v] of Object.entries(headers)) {
      if (v === undefined || v === null) continue;
      args.push('-H', k + ': ' + String(v));
    }
    if (opts.method && String(opts.method).toUpperCase() !== 'GET') args.push('-X', String(opts.method).toUpperCase());
    if (opts.body !== undefined && opts.body !== null) args.push('--data-binary', String(opts.body));
    args.push(String(url));
    execFile('curl', args, { timeout: (Number(timeoutMs) || 9000) + 3000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        const detail = String(stderr || err.message || '').replace(/\s+/g, ' ').trim().slice(0, 180);
        reject(new Error((label || '请求') + ' curl 失败：' + detail));
        return;
      }
      const text = String(stdout || '');
      try { resolve(text ? JSON.parse(text) : {}); }
      catch { reject(new Error((label || '请求') + '返回非 JSON')); }
    });
  });
}

async function httpJson(url, options, timeoutMs, label) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 9000));
  let fetchErr = null;
  try {
    const resp = await fetch(url, Object.assign({}, options || {}, { signal: controller.signal }));
    const text = await resp.text();
    if (!resp.ok) throw new Error('HTTP ' + resp.status + (text ? ' ' + text.replace(/\s+/g, ' ').slice(0, 160) : ''));
    try { return text ? JSON.parse(text) : {}; } catch { throw new Error('返回非 JSON'); }
  } catch (err) {
    if (err && err.name === 'AbortError') fetchErr = new Error((label || '请求') + '超时');
    else if (/^HTTP \d+|返回非 JSON/.test(String(err && err.message))) { timer && clearTimeout(timer); throw err; }
    else fetchErr = err instanceof Error ? err : new Error(String(err));
  } finally {
    clearTimeout(timer);
  }
  // 某些服务器/代理下 Node 内置 fetch 会被对端重置（ECONNRESET），改用系统 curl 再试一次
  if (process.env.CRYPTO_HTTP_FALLBACK !== '0') {
    try { return await curlJson(url, options, timeoutMs, label); }
    catch (curlErr) {
      throw new Error((fetchErr && fetchErr.message ? fetchErr.message : 'fetch failed') + '；' + curlErr.message);
    }
  }
  throw fetchErr || new Error((label || '请求') + '失败');
}

/* ------------------------------ 汇率：币安 ------------------------------ */

let rateCache = { at: 0, usdtCny: 0, trxUsdt: 0 };

function resetRateCache() { rateCache = { at: 0, usdtCny: 0, trxUsdt: 0 }; }

function median(values) {
  const list = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (!list.length) return 0;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

async function fetchUsdtCnyFromP2P() {
  const url = process.env.BINANCE_P2P_URL || DEFAULT_P2P_URL;
  const body = JSON.stringify({ fiat: 'CNY', page: 1, rows: 10, tradeType: 'BUY', asset: 'USDT', payTypes: [] });
  const data = await httpJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', accept: 'application/json',
      origin: 'https://p2p.binance.com', referer: 'https://p2p.binance.com/',
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    },
    body
  }, 9000, '币安 P2P 汇率');
  const list = data && Array.isArray(data.data) ? data.data : [];
  const prices = list.map((item) => Number(item && item.adv && item.adv.price));
  const med = median(prices);
  if (!(med > 0)) throw new Error('币安 P2P 未返回有效价格');
  return Math.round(med * 10000) / 10000;
}

async function fetchUsdtCnyFromProduct() {
  const url = process.env.BINANCE_PRODUCT_URL || DEFAULT_PRODUCT_URL;
  const data = await httpJson(url, { headers: { accept: 'application/json' } }, 9000, '币安汇率接口');
  const list = data && Array.isArray(data.data) ? data.data : [];
  const hit = list.find((x) => x && String(x.pair || '').toUpperCase() === 'USDT_CNY');
  const rate = hit ? Number(hit.rate) : 0;
  if (!(rate > 0)) throw new Error('币安产品汇率未找到 USDT_CNY');
  return Math.round(rate * 10000) / 10000;
}

async function fetchUsdtCnyLive() {
  try { return { usdtCny: await fetchUsdtCnyFromP2P(), source: 'binance_p2p' }; }
  catch (p2pErr) {
    try { return { usdtCny: await fetchUsdtCnyFromProduct(), source: 'binance_product' }; }
    catch (productErr) {
      const e = new Error('币安 USDT/CNY 汇率获取失败：' + (p2pErr.message || p2pErr) + '；' + (productErr.message || productErr));
      throw e;
    }
  }
}

async function fetchTrxUsdtLive() {
  const urls = [process.env.BINANCE_SPOT_URL || DEFAULT_SPOT_URL, process.env.BINANCE_SPOT_FALLBACK_URL || DEFAULT_SPOT_FALLBACK_URL]
    .map((u) => String(u || '').trim()).filter(Boolean);
  let lastErr = null;
  for (const base of urls) {
    try {
      const data = await httpJson(String(base).replace(/\/+$/, '') + '?symbol=TRXUSDT', { headers: { accept: 'application/json' } }, 9000, '币安现货 TRX/USDT');
      const price = Number(data && data.price);
      if (!(price > 0)) throw new Error('invalid TRXUSDT price');
      return price;
    } catch (err) { lastErr = err; }
  }
  throw new Error('币安 TRX/USDT 行情获取失败：' + (lastErr && lastErr.message ? lastErr.message : 'unknown'));
}

/** 获取币安实时汇率（带 10 分钟缓存）；needTrx=true 时同时需要 TRX/USDT */
async function getLiveRates(needTrx, force) {
  const now = Date.now();
  if (!force && rateCache.at && now - rateCache.at < RATE_TTL_MS && rateCache.usdtCny > 0 && (!needTrx || rateCache.trxUsdt > 0)) {
    return Object.assign({}, rateCache, { cached: true });
  }
  const usdt = await fetchUsdtCnyLive();
  let trxUsdt = rateCache.trxUsdt || 0;
  if (needTrx) trxUsdt = await fetchTrxUsdtLive();
  rateCache = { at: Date.now(), usdtCny: usdt.usdtCny, trxUsdt, usdtSource: usdt.source };
  return Object.assign({}, rateCache, { cached: false });
}

function round8(n) { return Math.round(Number(n) * 1e8) / 1e8; }

/**
 * 解析某个收款方式当前应采用的人民币汇率（1 币 = ? 元）。
 * @param {string} method
 * @param {object} cfg 该方式后台配置 { rateMode:'live'|'manual', manualRate }
 * @param {object} lastRates 数据库保存的最后一次成功实时汇率 { usdtCny, trxUsdt }
 * @param {{force?: boolean, needLiveResult?: boolean}} opts
 * @returns {Promise<{coinCny:string, source:'binance'|'last_binance'|'manual', sourceLabel:string, usdtCny:number|null, trxUsdt:number|null, live?:object, error?:string}>}
 */
async function resolveCoinRate(method, cfg, lastRates, opts) {
  const meta = methodMeta(method);
  if (!meta) throw new Error('不支持的虚拟币收款方式');
  const o = opts || {};
  const c = cfg || {};
  const rateMode = String(c.rateMode || 'live').toLowerCase() === 'manual' ? 'manual' : 'live';
  const manualRate = Number(c.manualRate) > 0 ? String(c.manualRate) : '';
  const last = lastRates && typeof lastRates === 'object' ? lastRates : {};
  const lastUsdt = Number(last.usdtCny) > 0 ? Number(last.usdtCny) : 0;
  const lastTrx = Number(last.trxUsdt) > 0 ? Number(last.trxUsdt) : 0;
  const needTrx = meta.coin === 'TRX';
  if (rateMode === 'manual') {
    if (!manualRate) throw new Error('已设置为手动汇率，但后台未填写兜底汇率');
    return { coinCny: Number(manualRate).toFixed(8), source: 'manual', sourceLabel: '管理员手动汇率', usdtCny: lastUsdt || null, trxUsdt: lastTrx || null };
  }
  let liveErr = '';
  try {
    const live = await getLiveRates(needTrx, !!o.force);
    const coinCny = needTrx ? round8(live.usdtCny * live.trxUsdt) : round8(live.usdtCny);
    if (!(coinCny > 0)) throw new Error('汇率无效');
    return {
      coinCny: coinCny.toFixed(8), source: 'binance', sourceLabel: '币安实时汇率',
      usdtCny: live.usdtCny, trxUsdt: live.trxUsdt || null,
      live: { usdtCny: live.usdtCny, trxUsdt: live.trxUsdt || 0, usdtSource: live.usdtSource || 'binance', at: live.at }
    };
  } catch (err) {
    liveErr = err && err.message ? err.message : String(err);
  }
  // 实时获取失败：先沿用最后一次成功的实时汇率
  if (lastUsdt > 0 && (!needTrx || lastTrx > 0)) {
    const coinCny = needTrx ? round8(lastUsdt * lastTrx) : round8(lastUsdt);
    if (coinCny > 0) {
      return { coinCny: coinCny.toFixed(8), source: 'last_binance', sourceLabel: '上次币安实时汇率', usdtCny: lastUsdt, trxUsdt: lastTrx || null, error: liveErr };
    }
  }
  // 再回退到管理员手填的兜底汇率
  if (manualRate) {
    return { coinCny: Number(manualRate).toFixed(8), source: 'manual', sourceLabel: '管理员手动汇率', usdtCny: lastUsdt || null, trxUsdt: lastTrx || null, error: liveErr };
  }
  throw new Error('币安实时汇率获取失败，且没有可用的备用汇率：' + liveErr);
}

/** 后台「刷新币安汇率」用：强制实时获取 USDT/CNY 与 TRX/USDT */
async function refreshLiveRates() {
  const usdt = await fetchUsdtCnyLive();
  let trxUsdt = 0;
  let trxErr = '';
  try { trxUsdt = await fetchTrxUsdtLive(); } catch (err) { trxErr = err.message || String(err); }
  rateCache = { at: Date.now(), usdtCny: usdt.usdtCny, trxUsdt: trxUsdt || rateCache.trxUsdt || 0, usdtSource: usdt.source };
  return {
    usdtCny: usdt.usdtCny, usdtSource: usdt.source,
    trxUsdt: trxUsdt || null, trxCny: trxUsdt ? round8(trxUsdt * usdt.usdtCny) : null,
    trxError: trxErr, fetchedAt: rateCache.at
  };
}

/* ------------------------------ 链上到账校验 ------------------------------ */

function isTxUsedCheck(orders, exceptOrderId) {
  const used = new Set();
  for (const o of orders || []) {
    if (!o || o.id === exceptOrderId || o.status !== 'paid') continue;
    if (o.method === 'crypto' && o.tradeNo) used.add(String(o.tradeNo).toLowerCase());
  }
  return (hash) => used.has(String(hash || '').toLowerCase());
}

function tronHeaders(apiKey) {
  const headers = { accept: 'application/json' };
  if (apiKey) headers['TRON-PRO-API-KEY'] = apiKey;
  return headers;
}

async function verifyTronOrder(order, cfg, isTxUsed) {
  const base = String(process.env.TRON_API_BASE || DEFAULT_TRON_API).replace(/\/+$/, '');
  const meta = methodMeta(order.cryptoMethod);
  if (!meta || meta.chain !== 'tron') throw new Error('不是 TRON 收款订单');
  const minTs = Math.max(0, Number(order.createdAt || 0) - 120000);
  const expected6 = decToUnits(order.coinAmount, 6);
  if (expected6 === null || expected6 <= 0n) throw new Error('订单应付数量无效');
  if (order.cryptoMethod === 'trx') {
    const url = base + '/v1/accounts/' + encodeURIComponent(order.address) + '/transactions?only_to=true&min_timestamp=' + minTs + '&limit=200';
    const data = await httpJson(url, { headers: tronHeaders(cfg.apiKey) }, 12000, 'TronGrid 交易查询');
    const list = data && Array.isArray(data.data) ? data.data : [];
    for (const tx of list) {
      const contract = tx && tx.raw_data && Array.isArray(tx.raw_data.contract) ? tx.raw_data.contract[0] : null;
      if (!contract || contract.type !== 'TransferContract') continue;
      const ret = Array.isArray(tx.ret) && tx.ret[0] ? tx.ret[0] : null;
      if (ret && ret.contractRet && String(ret.contractRet).toUpperCase() !== 'SUCCESS') continue;
      const val = contract.parameter && contract.parameter.value ? contract.parameter.value : {};
      if (val.asset_name) continue; // TRC10 等其他资产不计
      const rawAmount = val.amount;
      if (rawAmount === undefined || rawAmount === null || !/^\d+$/.test(String(rawAmount))) continue;
      const amount = BigInt(String(rawAmount));
      if (amount !== expected6) continue;
      const hash = String(tx.txID || '');
      if (!hash || isTxUsed(hash)) continue;
      return { paid: true, txHash: hash, paidAmount: unitsToFixed(amount, 6), chain: 'tron' };
    }
    return { paid: false };
  }
  // USDT TRC20
  const url = base + '/v1/accounts/' + encodeURIComponent(order.address) + '/transactions/trc20?only_to=true&contract_address=' + USDT_TRC20_CONTRACT + '&min_timestamp=' + minTs + '&limit=200';
  const data = await httpJson(url, { headers: tronHeaders(cfg.apiKey) }, 12000, 'TronGrid TRC20 查询');
  const list = data && Array.isArray(data.data) ? data.data : [];
  for (const tx of list) {
    if (!tx) continue;
    if (tx.type && String(tx.type) !== 'Transfer') continue;
    const token = tx.token_info || {};
    if (String(token.address || '').toLowerCase() !== USDT_TRC20_CONTRACT.toLowerCase()) continue;
    if (tx.to && String(tx.to) !== String(order.address)) continue;
    const value = String(tx.value === undefined || tx.value === null ? '' : tx.value);
    if (!/^\d+$/.test(value)) continue;
    if (BigInt(value) !== expected6) continue;
    const hash = String(tx.transaction_id || '');
    if (!hash || isTxUsed(hash)) continue;
    return { paid: true, txHash: hash, paidAmount: unitsToFixed(expected6, 6), chain: 'tron' };
  }
  return { paid: false };
}

function bscRpcUrls(cfg) {
  const custom = cfg && cfg.rpcUrl ? String(cfg.rpcUrl).trim() : '';
  let envList = [];
  if (process.env.BSC_RPC_URLS) envList = String(process.env.BSC_RPC_URLS).split(',').map((s) => s.trim()).filter(Boolean);
  else if (process.env.BSC_RPC_URL) envList = [String(process.env.BSC_RPC_URL).trim()].filter(Boolean);
  const list = [];
  for (const u of [custom, ...envList, ...DEFAULT_BSC_RPCS]) {
    if (u && /^https?:\/\//i.test(u) && !list.includes(u)) list.push(u);
  }
  return list;
}

async function bscRpc(urls, method, params, timeoutMs) {
  let lastErr = null;
  for (const url of urls) {
    try {
      const data = await httpJson(url, {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] })
      }, timeoutMs || 12000, 'BSC RPC');
      if (data && data.error) throw new Error('RPC 错误：' + (data.error.message || JSON.stringify(data.error)).slice(0, 160));
      if (!data || data.result === undefined) throw new Error('RPC 返回缺少 result');
      return { result: data.result, url };
    } catch (err) { lastErr = err; }
  }
  throw lastErr || new Error('BSC RPC 不可用');
}

function hexToBigInt(hex) {
  const s = String(hex || '').trim();
  if (!/^0x[0-9a-fA-F]+$/.test(s)) return null;
  try { return BigInt(s); } catch { return null; }
}

async function verifyBep20Order(order, cfg, isTxUsed) {
  if (order.cryptoMethod !== 'usdt_bep20') throw new Error('不是 BEP20 收款订单');
  const expected18 = coinAmountToChainUnits(order.coinAmount, 18);
  if (expected18 === null || expected18 <= 0n) throw new Error('订单应付数量无效');
  const urls = bscRpcUrls(cfg);
  const latestRes = await bscRpc(urls, 'eth_blockNumber', []);
  const latest = Number(hexToBigInt(latestRes.result));
  if (!Number.isFinite(latest) || latest <= 0) throw new Error('BSC 区块高度无效');
  const confirmations = Math.max(1, Number(process.env.BSC_CONFIRMATIONS) || 12);
  const confirmedHead = latest - confirmations;
  if (confirmedHead < 0) return { paid: false };
  let start = Number(order.cryptoNextBlock);
  if (!Number.isFinite(start) || start <= 0) start = Math.max(0, latest - 2000);
  if (start > confirmedHead) return { paid: false };
  const paddedAddr = '0x' + '0'.repeat(24) + String(order.address || '').replace(/^0x/i, '').toLowerCase();
  const MAX_CHUNKS = 15;
  const CHUNK = 2000;
  let cursor = start;
  let chunks = 0;
  while (cursor <= confirmedHead && chunks < MAX_CHUNKS) {
    const to = Math.min(confirmedHead, cursor + CHUNK - 1);
    const logs = await bscRpc(urls, 'eth_getLogs', [{
      address: USDT_BEP20_CONTRACT,
      fromBlock: '0x' + cursor.toString(16),
      toBlock: '0x' + to.toString(16),
      topics: [TRANSFER_TOPIC, null, paddedAddr]
    }]);
    const list = Array.isArray(logs.result) ? logs.result : [];
    for (const log of list) {
      if (!log || !Array.isArray(log.topics) || log.topics.length < 3) continue;
      if (String(log.topics[0]).toLowerCase() !== TRANSFER_TOPIC) continue;
      if (String(log.topics[2]).toLowerCase() !== paddedAddr) continue;
      const addr = String(log.address || '').toLowerCase();
      if (addr !== USDT_BEP20_CONTRACT.toLowerCase()) continue;
      if (log.removed === true) continue;
      const value = hexToBigInt(log.data);
      if (value === null || value !== expected18) continue;
      const hash = String(log.transactionHash || '');
      if (!hash || isTxUsed(hash)) continue;
      return { paid: true, txHash: hash, paidAmount: order.coinAmount, chain: 'bsc', blockNumber: Number(hexToBigInt(log.blockNumber) || 0n) };
    }
    cursor = to + 1;
    chunks++;
  }
  return { paid: false, cryptoNextBlock: cursor };
}

/**
 * 校验一笔虚拟币订单是否到账（只读查询）
 * @returns {Promise<{paid:boolean, txHash?:string, cryptoNextBlock?:number}>}
 */
async function verifyOrderPayment(order, cfg, allOrders) {
  const meta = methodMeta(order && order.cryptoMethod);
  if (!meta) throw new Error('未知的虚拟币收款方式');
  const isUsed = isTxUsedCheck(allOrders || [], order.id);
  if (meta.chain === 'tron') return verifyTronOrder(order, cfg || {}, isUsed);
  if (meta.chain === 'bsc') return verifyBep20Order(order, cfg || {}, isUsed);
  throw new Error('暂不支持的链');
}

module.exports = {
  METHODS, METHOD_IDS, methodMeta, isCryptoMethod,
  USDT_TRC20_CONTRACT, USDT_BEP20_CONTRACT,
  decToUnits, unitsToFixed, trimFixed, addCoinAmount, fiatFenToCoin, coinAmountToFiatFen, coinAmountToChainUnits, normalizeDecimalString,
  getLiveRates, resolveCoinRate, refreshLiveRates, resetRateCache,
  verifyOrderPayment, verifyTronOrder, verifyBep20Order, isTxUsedCheck
};
