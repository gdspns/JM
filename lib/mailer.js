'use strict';

/**
 * 零依赖邮件发送：
 *  - console：开发环境把验证码打印到服务端控制台（默认）
 *  - webhook：HTTP POST 到指定 URL（适合接入 Resend / SendGrid / 自建发信服务）
 *  - smtp：内置极简 SMTP 客户端（STARTTLS / SSL），无需 nodemailer
 *
 * 配置优先级：后台数据库（jm_settings，通过 configure() 注入）> 环境变量。
 */
const net = require('net');
const tls = require('tls');

const ENV = {
  driver: String(process.env.MAIL_DRIVER || 'console').toLowerCase(),
  from: process.env.MAIL_FROM || '',
  webhookUrl: process.env.MAIL_WEBHOOK_URL || '',
  webhookToken: process.env.MAIL_WEBHOOK_TOKEN || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: parseInt(process.env.SMTP_PORT || '587', 10) || 587,
  smtpSecure: /^(1|true|yes)$/i.test(process.env.SMTP_SECURE || ''),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || ''
};

// 后台数据库里保存的配置（由 server.js 调用 configure() 注入）
let OVERRIDE = {};
let OVERRIDE_ACTIVE = false;

function nonEmpty(v) {
  return v !== undefined && v !== null && String(v).trim() !== '';
}

/** 注入后台配置。未提供或为空的字段回退到环境变量。 */
function configure(patch) {
  OVERRIDE = patch && typeof patch === 'object' ? Object.assign({}, patch) : {};
  OVERRIDE_ACTIVE = Object.keys(OVERRIDE).length > 0;
}

function resolveConfig() {
  const o = OVERRIDE;
  const pick = (k) => (nonEmpty(o[k]) ? String(o[k]).trim() : ENV[k]);
  const driver = nonEmpty(o.driver) ? String(o.driver).trim().toLowerCase() : ENV.driver;
  const portRaw = nonEmpty(o.smtpPort) ? parseInt(o.smtpPort, 10) : ENV.smtpPort;
  const smtpUser = String(pick('smtpUser') || '').trim();
  const smtpDriver = ['console', 'smtp', 'webhook'].includes(driver) ? driver : 'console';
  // 发件人未填写时：SMTP 模式默认用 SMTP 账号本身（QQ/163 等要求 From 与登录账号一致）
  const fromRaw = String(pick('from') || '').trim();
  const from = fromRaw || (smtpDriver === 'smtp' && smtpUser ? `JM <${smtpUser}>` : 'JM <no-reply@jm.local>');
  return {
    driver: smtpDriver,
    from: from.slice(0, 200),
    webhookUrl: String(pick('webhookUrl') || '').trim(),
    webhookToken: String(pick('webhookToken') || '').trim(),
    smtpHost: String(pick('smtpHost') || '').trim(),
    smtpPort: Number.isFinite(portRaw) && portRaw > 0 && portRaw < 65536 ? portRaw : 587,
    smtpSecure: typeof o.smtpSecure === 'boolean' ? o.smtpSecure : ENV.smtpSecure,
    smtpUser,
    smtpPass: String(pick('smtpPass') || '').trim()
  };
}

function cfg() { return resolveConfig(); }
function getConfig() { return cfg(); }

/** 当前配置是否可用于真实发信 */
function ready() {
  const c = cfg();
  if (c.driver === 'console') return true;
  if (c.driver === 'webhook') return Boolean(c.webhookUrl);
  if (c.driver === 'smtp') return Boolean(c.smtpHost && c.smtpUser && c.smtpPass);
  return false;
}

function configStatus() {
  const c = cfg();
  return {
    driver: c.driver,
    from: c.from,
    ready: ready(),
    source: OVERRIDE_ACTIVE ? 'database' : 'env',
    webhookConfigured: Boolean(c.webhookUrl),
    webhookUrl: c.webhookUrl,
    hasWebhookToken: Boolean(c.webhookToken),
    smtpConfigured: Boolean(c.smtpHost && c.smtpUser && c.smtpPass),
    smtpHost: c.smtpHost, smtpPort: c.smtpPort, smtpSecure: Boolean(c.smtpSecure),
    smtpUser: c.smtpUser,
    hasSmtpPass: Boolean(c.smtpPass)
  };
}

function fromAddress() {
  const c = cfg();
  const m = String(c.from).match(/<([^>]+)>/);
  return (m ? m[1] : c.from).trim() || c.smtpUser;
}

function encodeSubject(subject) {
  return /^[\x20-\x7e]*$/.test(subject) ? subject : `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function buildMail({ to, subject, text, html, code }) {
  return {
    to, subject, code: code || '',
    text: text || `你的 JM 验证码是 ${code}，5 分钟内有效。如非本人操作请忽略。`,
    html: html || `<div style="font-family:sans-serif;line-height:1.8"><h2>JM 验证码</h2><p>你的验证码是 <b style="font-size:26px;letter-spacing:4px">${escapeHtml(code || '')}</b></p><p>5 分钟内有效。如非本人操作请忽略。</p></div>`
  };
}

function sendWebhook(mail) {
  const c = cfg();
  return fetch(c.webhookUrl, {
    method: 'POST',
    headers: Object.assign(
      { 'content-type': 'application/json', accept: 'application/json' },
      c.webhookToken ? { authorization: `Bearer ${c.webhookToken}` } : {}
    ),
    body: JSON.stringify(mail),
    signal: AbortSignal.timeout(10000)
  }).then((resp) => {
    if (!resp.ok) throw new Error(`webhook HTTP ${resp.status}`);
  });
}

function sendSmtp(mail) {
  const c = cfg();
  return new Promise((resolve, reject) => {
    let socket = null;
    let buffer = '';
    let waiter = null;
    let done = false;

    const finish = (err) => {
      if (done) return;
      done = true;
      if (waiter) { const w = waiter; waiter = null; w.reject(err || new Error('SMTP closed')); }
      try { socket && socket.destroy(); } catch { /* ignore */ }
      err ? reject(err) : resolve();
    };

    // 从缓冲区提取一个完整 SMTP 响应（支持多行：250-xxx ... 250 yyy）
    const extractReply = () => {
      let pos = 0;
      for (;;) {
        const nl = buffer.indexOf('\r\n', pos);
        if (nl === -1) return null;
        const line = buffer.slice(pos, nl);
        if (!/^\d{3}/.test(line)) { pos = nl + 2; continue; }
        if (line.charAt(3) === '-') { pos = nl + 2; continue; }
        const text = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        return { code: parseInt(line.slice(0, 3), 10), text };
      }
    };
    const lastLine = (text) => String(text || '').split('\r\n').pop() || '';
    const pump = () => {
      if (!waiter) return;
      const reply = extractReply();
      if (!reply) return;
      const w = waiter; waiter = null;
      w.resolve(reply);
    };
    const readReply = () => new Promise((res, rej) => {
      waiter = { resolve: res, reject: rej };
      pump();
    });
    const onData = (chunk) => { buffer += chunk.toString('utf8'); pump(); };
    const onError = (err) => {
      if (done) return;
      const msg = err && err.message ? err.message : String(err);
      finish(new Error('SMTP 连接错误: ' + msg));
    };
    const attach = (s) => {
      socket = s;
      socket.setEncoding('utf8');
      socket.on('data', onData);
      socket.on('error', onError);
      socket.on('timeout', () => finish(new Error('SMTP 超时（请检查端口/加密方式或服务器出站是否被封）')));
      socket.on('close', () => { if (!done) finish(new Error('SMTP 连接被服务器关闭')); });
      socket.setTimeout(15000);
    };
    const send = (line) => socket.write(line + '\r\n');
    const expect = async (step, ...codes) => {
      const r = await readReply();
      if (!codes.includes(r.code)) throw new Error(`SMTP ${step} 失败: ${lastLine(r.text)}`);
      return r;
    };

    (async () => {
      if (c.smtpSecure) {
        attach(tls.connect({ host: c.smtpHost, port: c.smtpPort, servername: c.smtpHost }));
      } else {
        attach(net.connect({ host: c.smtpHost, port: c.smtpPort }));
      }
      await expect('连接问候', 220);
      send(`EHLO ${c.smtpHost || 'localhost'}`);
      let ehlo = await expect('EHLO', 250);

      if (!c.smtpSecure && /STARTTLS/i.test(ehlo.text)) {
        send('STARTTLS');
        await expect('STARTTLS', 220);
        const plain = socket;
        plain.removeListener('data', onData);
        plain.removeListener('error', onError);
        plain.removeAllListeners('data');
        plain.removeAllListeners('error');
        plain.removeAllListeners('timeout');
        plain.removeAllListeners('close');
        buffer = '';
        attach(tls.connect({ socket: plain, servername: c.smtpHost, rejectUnauthorized: true }));
        send(`EHLO ${c.smtpHost || 'localhost'}`);
        await expect('EHLO(TLS)', 250);
      }

      send('AUTH LOGIN');
      await expect('AUTH LOGIN', 334);
      send(Buffer.from(c.smtpUser).toString('base64'));
      await expect('AUTH 账号', 334);
      send(Buffer.from(c.smtpPass).toString('base64'));
      await expect('AUTH 密码（请检查是否为邮箱授权码）', 235);

      send(`MAIL FROM:<${fromAddress()}>`);
      await expect('MAIL FROM（QQ/163 要求发件人与 SMTP 账号一致）', 250);
      send(`RCPT TO:<${mail.to}>`);
      await expect('RCPT TO', 250, 251);
      send('DATA');
      await expect('DATA', 354);

      const headers = [
        `From: ${c.from}`,
        `To: ${mail.to}`,
        `Subject: ${encodeSubject(mail.subject)}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@${(c.smtpHost || 'jm.local')}>`,
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        ''
      ].join('\r\n');
      // 正文使用 base64 传输，避免 8bit / 点号转义 / 行长度问题
      const bodyB64 = Buffer.from(String(mail.html || ''), 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
      socket.write(headers + '\r\n' + bodyB64 + '\r\n.\r\n');
      await expect('发送正文', 250);
      send('QUIT');
      try { await readReply(); } catch { /* ignore */ }
      finish(null);
    })().catch((err) => finish(err));
  });
}

async function send(mail) {
  const c = cfg();
  if (c.driver === 'webhook') {
    if (!c.webhookUrl) throw new Error('邮件 Webhook 地址未配置（请在管理后台「邮件与支付」填写）');
    return sendWebhook(mail);
  }
  if (c.driver === 'smtp') {
    if (!c.smtpHost) throw new Error('SMTP 服务器未配置（请在管理后台「邮件与支付」填写）');
    if (!c.smtpUser || !c.smtpPass) throw new Error('SMTP 账号或密码未配置（请在管理后台「邮件与支付」填写）');
    return sendSmtp(mail);
  }
  console.log(`\n  [JM 邮件-开发模式] 收件人 ${mail.to} | ${mail.subject}\n  验证码: ${mail.code || '(见正文)'}\n`);
  return;
}

module.exports = { getConfig, configStatus, configure, ready, buildMail, send };
