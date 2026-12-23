'use strict';

/**
 * JM 持久化层：优先使用 Node 内置 SQLite（node:sqlite，Node 22.5+），
 * 老版本 Node 18+ 自动回退到原子写入的 JSON 文件。
 *
 * 对外 API：load() / save() / mutate(fn)
 * mutate() 在跨进程文件锁内执行「读取 → 修改 → 写回」，保证多实例/并发请求不会丢更新。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function emptyState() {
  return {
    users: [],
    sessions: {},
    numbers: [],
    messages: [],
    ledger: [],
    orders: [],
    codeLog: [],
    kyc: [],
    audit: [],
    visitors: [],
    admins: [],
    adminSessions: {},
    appPrices: [],
    priceChanges: [],
    settings: { priceLock: 0, priceSub: 500, priceSms: 80, quotaDailyLock: 20, quotaMaxNumbers: 10, arrearsLimit: 0, usdRate: 7.2 }
  };
}

function normalize(input) {
  const s = emptyState();
  if (!input || typeof input !== 'object') return s;
  for (const key of ['users', 'numbers', 'messages', 'ledger', 'orders', 'codeLog', 'kyc', 'audit', 'visitors', 'admins', 'appPrices', 'priceChanges']) {
    if (Array.isArray(input[key])) s[key] = input[key];
  }
  if (input.sessions && typeof input.sessions === 'object') s.sessions = input.sessions;
  if (input.adminSessions && typeof input.adminSessions === 'object') s.adminSessions = input.adminSessions;
  if (input.settings && typeof input.settings === 'object') s.settings = Object.assign(s.settings, input.settings);
  return s;
}

class JsonDriver {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  load() {
    try { return normalize(JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch { return emptyState(); }
  }
  save(state) {
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }
}

class SqliteDriver {
  constructor(file) {
    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA synchronous = NORMAL');
    this.db.exec('CREATE TABLE IF NOT EXISTS jm_state (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL)');
    if (!this.db.prepare('SELECT payload FROM jm_state WHERE id = 1').get()) {
      const legacy = path.join(path.dirname(file), 'db.json');
      let state = emptyState();
      if (fs.existsSync(legacy)) {
        try { state = normalize(JSON.parse(fs.readFileSync(legacy, 'utf8'))); } catch { /* ignore */ }
      }
      this.db.prepare('INSERT INTO jm_state (id, payload) VALUES (1, ?)').run(JSON.stringify(state));
    }
  }
  load() {
    const row = this.db.prepare('SELECT payload FROM jm_state WHERE id = 1').get();
    try { return normalize(JSON.parse(row.payload)); } catch { return emptyState(); }
  }
  save(state) {
    this.db.prepare('UPDATE jm_state SET payload = ? WHERE id = 1').run(JSON.stringify(state));
  }
}

const WAIT = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  Atomics.wait(WAIT, 0, 0, ms);
}

class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.driver = null;
    this.kind = 'json';
    this.lockFile = path.join(dataDir, '.write.lock');
    fs.mkdirSync(dataDir, { recursive: true });
  }

  init() {
    const prefer = String(process.env.JM_STORE || 'auto').toLowerCase();
    const supaConfigured = !!(String(process.env.SUPABASE_URL || '').trim() && String(process.env.SUPABASE_SECRET_KEY || '').trim());
    if (prefer === 'supabase' || (prefer === 'auto' && supaConfigured)) {
      // 显式配置了 Supabase 就只用它；连不上时直接报错，避免数据写回本地而误以为已上云。
      const { SupabaseDriver } = require('./supabase-store');
      this.driver = new SupabaseDriver();
      this.kind = 'supabase';
      return this;
    }
    const sqliteFile = path.join(this.dataDir, 'jm.sqlite');
    if (prefer !== 'json') {
      try {
        this.driver = new SqliteDriver(sqliteFile);
        this.kind = 'sqlite';
      } catch (err) {
        if (prefer === 'sqlite') throw err;
        console.warn('[store] SQLite 不可用，回退到 JSON 文件：', err.message);
      }
    }
    if (!this.driver) this.driver = new JsonDriver(path.join(this.dataDir, 'db.json'));
    return this;
  }

  load() { return normalize(this.driver.load()); }
  save(state) { this.driver.save(state); }

  /** 跨进程互斥的读取-修改-写回；fn 收到最新 state，可同步修改并返回任意结果 */
  mutate(fn) {
    let fd = null;
    const deadline = Date.now() + 5000;
    while (!fd) {
      try {
        fd = fs.openSync(this.lockFile, 'wx');
      } catch (err) {
        if (err.code !== 'EEXIST' || Date.now() > deadline) throw err;
        sleepSync(4);
      }
    }
    try {
      const state = this.load();
      const result = fn(state);
      this.save(state);
      return { state, result };
    } finally {
      try { fs.closeSync(fd); fs.unlinkSync(this.lockFile); } catch { /* ignore */ }
    }
  }
}

function token(bytes) { return crypto.randomBytes(bytes).toString('hex'); }
function sha(value) { return crypto.createHash('sha256').update(String(value)).digest('hex'); }

module.exports = { Store, emptyState, token, sha };
