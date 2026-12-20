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
  from: process.env.MAIL_FROM || 'JM <no-reply@jm.local>',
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
  return {
    driver: ['console', 'smtp', 'webhook'].includes(driver) ? driver : 'console',
    from: String(pick('from') || 'JM <no-reply@jm.local>').slice(0, 200),
    webhookUrl: String(pick('webhookUrl') || '').trim(),
    webhookToken: String(pick('webhookToken') || '').trim(),
    smtpHost: String(pick('smtpHost') || '').trim(),
    smtpPort: Number.isFinite(portRaw) && portRaw > 0 && portRaw < 65536 ? portRaw : 587,
    smtpSecure: typeof o.smtpSecure === 'boolean' ? o.smtpSecure : ENV.smtpSecure,
    smtpUser: String(pick('smtpUser') || '').trim(),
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
    to, subject,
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
    let socket;
    let phase = 'connect';
    let buffer = '';
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      try { socket && socket.destroy(); } catch { /* ignore */ }
      err ? reject(err) : resolve();
    };
    const write = (line) => socket.write(line + '\r\n');

    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      let nl;
      while ((nl = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const code = parseInt(line.slice(0, 3), 10);
        if (phase === 'connect') {
          if (code !== 220) return finish(new Error('SMTP greeting: ' + line));
          write(`EHLO ${c.smtpHost || 'localhost'}`);
          phase = 'ehlo';
        } else if (phase === 'ehlo') {
          if (code !== 250) return finish(new Error('SMTP EHLO: ' + line));
          if (!c.smtpSecure) {
            write('STARTTLS');
            phase = 'starttls';
          } else {
            write(`AUTH LOGIN`);
            phase = 'auth-user';
          }
        } else if (phase === 'starttls') {
          if (code !== 220) return finish(new Error('SMTP STARTTLS: ' + line));
          socket.removeListener('data', onData);
          socket = tls.connect({ socket, servername: c.smtpHost, rejectUnauthorized: true });
          socket.setEncoding('utf8');
          buffer = '';
          socket.on('data', onData);
          socket.on('error', finish);
          write(`EHLO ${c.smtpHost || 'localhost'}`);
          phase = 'ehlo-tls';
        } else if (phase === 'ehlo-tls') {
          if (code !== 250) return finish(new Error('SMTP EHLO(TLS): ' + line));
          write('AUTH LOGIN');
          phase = 'auth-user';
        } else if (phase === 'auth-user') {
          if (code !== 334) return finish(new Error('SMTP AUTH user: ' + line));
          write(Buffer.from(c.smtpUser).toString('base64'));
          phase = 'auth-pass';
        } else if (phase === 'auth-pass') {
          if (code !== 334) return finish(new Error('SMTP AUTH pass: ' + line));
          write(Buffer.from(c.smtpPass).toString('base64'));
          phase = 'auth-ok';
        } else if (phase === 'auth-ok') {
          if (code !== 235) return finish(new Error('SMTP AUTH: ' + line));
          write(`MAIL FROM:<${fromAddress()}>`);
          phase = 'mail';
        } else if (phase === 'mail') {
          if (code !== 250) return finish(new Error('SMTP MAIL FROM: ' + line));
          write(`RCPT TO:<${mail.to}>`);
          phase = 'rcpt';
        } else if (phase === 'rcpt') {
          if (code !== 250 && code !== 251) return finish(new Error('SMTP RCPT TO: ' + line));
          write('DATA');
          phase = 'data';
        } else if (phase === 'data') {
          if (code !== 354) return finish(new Error('SMTP DATA: ' + line));
          const headers = [
            `From: ${c.from}`,
            `To: ${mail.to}`,
            `Subject: ${encodeSubject(mail.subject)}`,
            'MIME-Version: 1.0',
            'Content-Type: text/html; charset=UTF-8',
            ''
          ].join('\r\n');
          socket.write(headers + '\r\n' + mail.html + '\r\n.\r\n');
          phase = 'quit';
        } else if (phase === 'quit') {
          write('QUIT');
          finish(code >= 200 && code < 300 ? null : new Error('SMTP send: ' + line));
        }
      }
    };

    const opts = { host: c.smtpHost, port: c.smtpPort };
    socket = c.smtpSecure ? tls.connect(opts) : net.connect(opts);
    socket.setEncoding('utf8');
    socket.on('data', onData);
    socket.on('error', finish);
    socket.on('timeout', () => finish(new Error('SMTP timeout')));
    socket.setTimeout(12000);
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
