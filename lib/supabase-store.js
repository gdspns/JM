'use strict';

/**
 * Supabase 分表存储驱动（零依赖）。
 *
 * 设计要点：
 *  - 所有业务数据按记录拆分写入独立数据表：管理员 jm_admins、用户 jm_users、
 *    订单 jm_orders、余额流水 jm_ledger、会话 jm_sessions 等（见 supabase/schema.sql）。
 *  - 保持 Store 的同步 API（load/save），内部用子进程完成 HTTPS 请求，
 *    这样 server.js 里所有 mutate() 调用无需改成 async。
 *  - save() 只把发生变化的行 upsert/delete 到数据库，不是整库覆盖。
 *  - 首次启动若新表为空而旧 jm_state 有数据，会自动迁移一次。
 *  - 服务端专用 secret key 只从环境变量读取；未配置或连不上时直接报错，
 *    绝不静默回退到本地文件。
 */

const { execFileSync } = require('child_process');

const SELF = __filename;

const TABLES = [
  ['users', 'jm_users'],
  ['numbers', 'jm_numbers'],
  ['messages', 'jm_messages'],
  ['ledger', 'jm_ledger'],
  ['orders', 'jm_orders'],
  ['codeLog', 'jm_codelog'],
  ['kyc', 'jm_kyc'],
  ['audit', 'jm_audit'],
  ['visitors', 'jm_visitors'],
  ['appPrices', 'jm_app_prices'],
  ['priceChanges', 'jm_price_changes']
];

function configFromEnv() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SECRET_KEY || '').trim();
  const timeout = Math.max(1000, Math.min(60000, Number(process.env.SUPABASE_TIMEOUT_MS) || 15000));
  return { url, key, timeout };
}

function defaultSettings() {
  return { priceLock: 0, priceSub: 500, priceSms: 80, quotaDailyLock: 20, quotaMaxNumbers: 10, arrearsLimit: 0, usdRate: 7.2 };
}

function emptyState() {
  return {
    users: [], sessions: {}, numbers: [], messages: [], ledger: [], orders: [],
    codeLog: [], kyc: [], audit: [], visitors: [], admins: [], adminSessions: {},
    appPrices: [], priceChanges: [],
    settings: defaultSettings()
  };
}

function normalizeState(input) {
  const s = emptyState();
  if (!input || typeof input !== 'object') return s;
  for (const key of ['users', 'numbers', 'messages', 'ledger', 'orders', 'codeLog', 'kyc', 'audit', 'visitors', 'admins', 'appPrices', 'priceChanges']) {
    if (Array.isArray(input[key])) s[key] = input[key].filter((x) => x && typeof x === 'object');
  }
  if (input.sessions && typeof input.sessions === 'object' && !Array.isArray(input.sessions)) s.sessions = input.sessions;
  if (input.adminSessions && typeof input.adminSessions === 'object' && !Array.isArray(input.adminSessions)) s.adminSessions = input.adminSessions;
  if (input.settings && typeof input.settings === 'object') s.settings = Object.assign(s.settings, input.settings);
  return s;
}

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

/* ------------------------- 稳定序列化（用于差异比较） ------------------------- */
function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  const keys = Object.keys(v).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}

function iso(ts) {
  if (!ts) return new Date().toISOString();
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function adminToRow(a) {
  return {
    id: String(a.id),
    email: String(a.email || ''),
    password_hash: String(a.passHash || ''),
    password_salt: String(a.passSalt || ''),
    role: String(a.role || 'admin'),
    status: String(a.status || 'active'),
    created_at: iso(a.createdAt),
    updated_at: iso(a.updatedAt || a.createdAt),
    last_login_at: a.lastLoginAt ? iso(a.lastLoginAt) : null
  };
}

function rowToAdmin(r) {
  return {
    id: r.id,
    email: r.email,
    passSalt: r.password_salt || '',
    passHash: r.password_hash || '',
    role: r.role || 'admin',
    status: r.status || 'active',
    createdAt: r.created_at ? Date.parse(r.created_at) : 0,
    updatedAt: r.updated_at ? Date.parse(r.updated_at) : 0,
    lastLoginAt: r.last_login_at ? Date.parse(r.last_login_at) : 0
  };
}

function diffCollection(prevArr, nextArr) {
  const prev = new Map();
  const next = new Map();
  for (const item of prevArr || []) if (item && item.id !== undefined && item.id !== null) prev.set(String(item.id), item);
  for (const item of nextArr || []) if (item && item.id !== undefined && item.id !== null) next.set(String(item.id), item);
  const upserts = [];
  const deletes = [];
  for (const [id, item] of next) {
    if (!prev.has(id) || stable(prev.get(id)) !== stable(item)) upserts.push(item);
  }
  for (const id of prev.keys()) if (!next.has(id)) deletes.push(id);
  return { upserts, deletes };
}

function diffObjectMap(prevObj, nextObj, toRow) {
  const prev = prevObj && typeof prevObj === 'object' ? prevObj : {};
  const next = nextObj && typeof nextObj === 'object' ? nextObj : {};
  const upserts = [];
  const deletes = [];
  for (const [id, item] of Object.entries(next)) {
    if (!item || typeof item !== 'object') continue;
    const row = toRow(id, item);
    const old = prev[id];
    if (!old || stable(toRow(id, old)) !== stable(row)) upserts.push(row);
  }
  for (const id of Object.keys(prev)) if (!(id in next)) deletes.push(id);
  return { upserts, deletes };
}

function diffState(prevInput, nextInput) {
  const prev = normalizeState(prevInput);
  const next = normalizeState(nextInput);
  const collections = {};
  for (const [key] of TABLES) collections[key] = diffCollection(prev[key], next[key]);
  const sessions = diffObjectMap(prev.sessions, next.sessions, (id, d) => ({
    id, user_id: String(d.userId || ''), data: d, expires_at: Number(d.expiresAt) || 0
  }));
  const adminSessions = diffObjectMap(prev.adminSessions, next.adminSessions, (id, d) => ({
    id, email: String(d.email || ''), data: d, expires_at: Number(d.expiresAt) || 0
  }));
  const prevAdmins = new Map(prev.admins.map((a) => [String(a.id), adminToRow(a)]));
  const nextAdmins = new Map(next.admins.map((a) => [String(a.id), adminToRow(a)]));
  const admins = { upserts: [], deletes: [] };
  for (const [id, row] of nextAdmins) {
    if (!prevAdmins.has(id) || stable(prevAdmins.get(id)) !== stable(row)) admins.upserts.push(row);
  }
  for (const id of prevAdmins.keys()) if (!nextAdmins.has(id)) admins.deletes.push(id);
  const settings = stable(prev.settings) !== stable(next.settings) ? next.settings : null;
  const empty = !settings &&
    sessions.upserts.length === 0 && sessions.deletes.length === 0 &&
    adminSessions.upserts.length === 0 && adminSessions.deletes.length === 0 &&
    admins.upserts.length === 0 && admins.deletes.length === 0 &&
    Object.values(collections).every((d) => d.upserts.length === 0 && d.deletes.length === 0);
  return { empty, collections, sessions, adminSessions, admins, settings };
}

class SupabaseDriver {
  constructor() {
    const cfg = configFromEnv();
    if (!cfg.url || !cfg.key) {
      throw new Error('Supabase 未配置：请在 .env 填写 SUPABASE_URL 与 SUPABASE_SECRET_KEY');
    }
    if (!/^https?:\/\//i.test(cfg.url)) {
      throw new Error('SUPABASE_URL 格式错误，应以 https:// 开头');
    }
    if (!cfg.key.startsWith('sb_secret_') && !/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cfg.key)) {
      throw new Error('SUPABASE_SECRET_KEY 格式错误，应为 sb_secret_ 开头的服务端密钥或 service_role JWT');
    }
    this.cfg = cfg;
    // 启动时读取全部数据表，确认表存在且密钥有权限；失败则拒绝启动，避免静默降级。
    const loaded = this.call('load');
    this.cache = normalizeState(loaded);
  }

  call(cmd, payload) {
    let out;
    try {
      out = execFileSync(process.execPath, [SELF, '--child', cmd], {
        input: payload === undefined ? '' : JSON.stringify(payload),
        encoding: 'utf8',
        timeout: Math.max(45000, this.cfg.timeout * 3 + 8000),
        maxBuffer: 128 * 1024 * 1024,
        env: Object.assign({}, process.env, {
          SUPABASE_URL: this.cfg.url,
          SUPABASE_SECRET_KEY: this.cfg.key,
          SUPABASE_TIMEOUT_MS: String(this.cfg.timeout)
        }),
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch (err) {
      const detail = String(err.stderr || '').trim();
      const meta = [
        err.status !== undefined && err.status !== null ? 'status=' + err.status : '',
        err.signal ? 'signal=' + err.signal : '',
        err.code ? 'code=' + err.code : ''
      ].filter(Boolean).join(' ');
      throw new Error(`Supabase ${cmd} 失败：${detail || err.message}${meta ? '（' + meta + '）' : ''}`);
    }
    try {
      return JSON.parse(out || '{}');
    } catch {
      throw new Error(`Supabase ${cmd} 返回了无法解析的数据`);
    }
  }

  load() {
    // 必须返回深拷贝：server 会直接修改 load() 返回的对象，若与 cache 共享引用，
    // 差异比较会认为「没有变化」从而不写入数据库。
    return cloneState(this.cache);
  }

  save(state) {
    const next = normalizeState(state);
    const diff = diffState(this.cache, next);
    if (!diff.empty) this.call('save', diff);
    this.cache = cloneState(next);
  }
}

/* ------------------------- 子进程：真正的 HTTP 请求 ------------------------- */

function baseHeaders(cfg) {
  return { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` };
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function req(cfg, method, pathAndQuery, options) {
  const opts = options || {};
  const headers = baseHeaders(cfg);
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.prefer) headers.Prefer = opts.prefer;
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(cfg.url + pathAndQuery, {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: AbortSignal.timeout(cfg.timeout)
      });
      if (res.ok) return res;
      let text = '';
      try { text = (await res.text()).slice(0, 500); } catch { /* ignore */ }
      const mapped = (() => {
        if (res.status === 401 || res.status === 403) {
          return new Error(`HTTP ${res.status}：密钥无效或该地址不属于此密钥（${text}）`);
        }
        if (res.status === 404 || res.status === 406) {
          return new Error(`HTTP ${res.status}：数据表不存在或无权限，请先在 Supabase 执行 supabase/schema.sql（${text}）`);
        }
        return new Error(`HTTP ${res.status}：${text}`);
      })();
      mapped.fatal = res.status === 401 || res.status === 403 || res.status === 404 || res.status === 406 ||
        (res.status >= 400 && res.status < 500 && res.status !== 429);
      if (!mapped.fatal && attempt < 2) {
        lastErr = mapped;
        await sleep(700 * (attempt + 1));
        continue;
      }
      throw mapped;
    } catch (err) {
      if (err && err.fatal) throw err;
      lastErr = err;
      if (attempt < 2) await sleep(700 * (attempt + 1));
    }
  }
  throw lastErr || new Error('Supabase 请求失败');
}

async function fetchAll(cfg, table) {
  const out = [];
  const page = 1000;
  for (let offset = 0; offset < 500000; offset += page) {
    const res = await req(cfg, 'GET', `/rest/v1/${table}?select=*&order=id.asc&limit=${page}&offset=${offset}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error(`读取 ${table} 返回格式异常`);
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

async function upsertRows(cfg, table, rows, onConflict) {
  if (!rows.length) return;
  const q = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
  await req(cfg, 'POST', `/rest/v1/${table}${q}`, {
    body: rows,
    prefer: 'resolution=merge-duplicates,return=minimal'
  });
}

async function deleteIds(cfg, table, ids) {
  if (!ids.length) return;
  const chunkSize = 80;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const list = chunk.map((id) => '"' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',');
    await req(cfg, 'DELETE', `/rest/v1/${table}?id=in.(${encodeURIComponent(list)})`);
  }
}

async function applyDiff(cfg, diff) {
  for (const [key, table] of TABLES) {
    const d = diff.collections && diff.collections[key];
    if (!d) continue;
    await deleteIds(cfg, table, d.deletes || []);
    if (d.upserts && d.upserts.length) {
      await upsertRows(cfg, table, d.upserts.map((item) => ({ id: String(item.id), data: item })), 'id');
    }
  }
  if (diff.sessions) {
    await deleteIds(cfg, 'jm_sessions', diff.sessions.deletes || []);
    await upsertRows(cfg, 'jm_sessions', diff.sessions.upserts || [], 'id');
  }
  if (diff.adminSessions) {
    await deleteIds(cfg, 'jm_admin_sessions', diff.adminSessions.deletes || []);
    await upsertRows(cfg, 'jm_admin_sessions', diff.adminSessions.upserts || [], 'id');
  }
  if (diff.admins) {
    await deleteIds(cfg, 'jm_admins', diff.admins.deletes || []);
    await upsertRows(cfg, 'jm_admins', diff.admins.upserts || [], 'id');
  }
  if (diff.settings) {
    await upsertRows(cfg, 'jm_settings', [{ id: 1, data: diff.settings, updated_at: new Date().toISOString() }], 'id');
  }
}

async function loadLegacyState(cfg) {
  try {
    const res = await req(cfg, 'GET', '/rest/v1/jm_state?id=eq.1&select=payload');
    const rows = await res.json();
    const p = Array.isArray(rows) && rows[0] && rows[0].payload;
    if (!p || typeof p !== 'object') return null;
    const meaningful = ['users', 'numbers', 'messages', 'ledger', 'orders', 'codeLog', 'kyc', 'audit']
      .some((k) => Array.isArray(p[k]) && p[k].length) ||
      Object.keys(p.sessions || {}).length > 0 ||
      Object.keys(p.adminSessions || {}).length > 0 ||
      stable(Object.assign(defaultSettings(), p.settings || {})) !== stable(defaultSettings());
    return meaningful ? p : null;
  } catch (err) {
    if (/HTTP 404|HTTP 406/.test(String(err && err.message))) return null;
    throw err;
  }
}

async function childLoad(cfg) {
  const names = TABLES.map(([, table]) => table)
    .concat(['jm_sessions', 'jm_admin_sessions', 'jm_settings', 'jm_admins']);
  // 限制 3 路并发：比全并发更稳，又比完全串行快；失败请求在 req() 内自动重试。
  const results = new Array(names.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < names.length) {
      const idx = cursor++;
      results[idx] = await fetchAll(cfg, names[idx]);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const state = normalizeState({});
  TABLES.forEach(([key], idx) => {
    state[key] = results[idx].map((r) => r.data).filter((x) => x && typeof x === 'object');
  });
  const sessRows = results[TABLES.length] || [];
  for (const row of sessRows) {
    state.sessions[row.id] = row.data || { userId: row.user_id || '', expiresAt: Number(row.expires_at) || 0 };
  }
  const adminSessRows = results[TABLES.length + 1] || [];
  for (const row of adminSessRows) {
    state.adminSessions[row.id] = row.data || { email: row.email || '', expiresAt: Number(row.expires_at) || 0 };
  }
  const settingsRows = results[TABLES.length + 2] || [];
  if (settingsRows[0] && settingsRows[0].data) state.settings = Object.assign(defaultSettings(), settingsRows[0].data);
  const adminRows = results[TABLES.length + 3] || [];
  state.admins = adminRows.map(rowToAdmin);

  const emptyBusiness = TABLES.every(([key]) => state[key].length === 0) &&
    Object.keys(state.sessions).length === 0 &&
    Object.keys(state.adminSessions).length === 0 &&
    state.admins.length === 0;
  if (emptyBusiness) {
    const legacy = await loadLegacyState(cfg);
    if (legacy) {
      const migrated = normalizeState(legacy);
      const diff = diffState(normalizeState({}), migrated);
      if (!diff.empty) await applyDiff(cfg, diff);
      return migrated;
    }
  }
  return state;
}

async function childSave(cfg, diff) {
  if (!diff || diff.empty) return;
  await applyDiff(cfg, diff);
}

async function childMain() {
  const cfg = configFromEnv();
  const cmd = process.argv[3];
  if (!cfg.url || !cfg.key) throw new Error('子进程缺少 SUPABASE_URL / SUPABASE_SECRET_KEY');

  if (cmd === 'load') {
    const state = await childLoad(cfg);
    process.stdout.write(JSON.stringify(state));
    return;
  }
  if (cmd === 'save') {
    let raw = '';
    for await (const chunk of process.stdin) raw += chunk;
    let diff;
    try { diff = JSON.parse(raw); } catch { throw new Error('无法解析待保存的差异数据'); }
    await childSave(cfg, diff);
    process.stdout.write('{"ok":true}');
    return;
  }
  throw new Error(`未知指令：${cmd}`);
}

if (require.main === module && process.argv[2] === '--child') {
  childMain().catch((err) => {
    process.stderr.write(String(err && err.message ? err.message : err));
    process.exit(1);
  });
}

module.exports = { SupabaseDriver, TABLES };
