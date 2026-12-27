'use strict';

/**
 * 零依赖邮件发送：
 *  - console：开发环境把验证码打印到服务端控制台（默认）
 *  - resend ：Resend HTTPS API（推荐，海外邮箱 / Gmail 送达稳定）
 *  - webhook：HTTP POST 到指定 URL（适合接入自建发信服务；填 Resend 地址时自动按 Resend 协议发送）
 *  - smtp   ：内置极简 SMTP 客户端（STARTTLS / SSL），无需 nodemailer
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
  resendApiKey: process.env.RESEND_API_KEY || '',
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
  const mailDriver = ['console', 'smtp', 'webhook', 'resend'].includes(driver) ? driver : 'console';
  // 发件人未填写时：SMTP 模式默认用 SMTP 账号本身（QQ/163 等要求 From 与登录账号一致）
  const fromRaw = String(pick('from') || '').trim();
  const from = fromRaw || (mailDriver === 'smtp' && smtpUser ? `JM <${smtpUser}>` : 'JM <no-reply@jm.local>');
  return {
    driver: mailDriver,
    from: from.slice(0, 200),
    webhookUrl: String(pick('webhookUrl') || '').trim(),
    webhookToken: String(pick('webhookToken') || '').trim(),
    resendApiKey: String(pick('resendApiKey') || '').trim(),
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
  if (c.driver === 'resend') return Boolean(c.resendApiKey);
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
    hasResendApiKey: Boolean(c.resendApiKey),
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

const STRICT_SENDER_HOSTS = ['qq.com', 'foxmail.com', '163.com', '126.com', 'yeah.net', 'sina.com', 'sina.cn', 'sohu.com', 'aliyun.com', 'gmail.com'];

/**
 * SMTP 发信用发件人：QQ/163 等服务商要求 From 与登录账号一致；
 * 当主通道是 Resend/Webhook（发件人是域名邮箱）但通知单独走 SMTP 时，自动改用 SMTP 账号本身。
 */
function smtpFromHeader(opts) {
  const c = cfg();
  if (!c.smtpUser) return c.from;
  if (opts && opts.accountSender) return `JM <${c.smtpUser}>`;
  const addr = fromAddress().toLowerCase();
  const user = c.smtpUser.toLowerCase();
  if (addr === user) return c.from;
  const host = String(c.smtpHost || '').toLowerCase();
  const strict = STRICT_SENDER_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  if (!addr || strict) return `JM <${c.smtpUser}>`;
  return c.from;
}

function smtpEnvelopeFrom(opts) {
  const f = smtpFromHeader(opts);
  const m = String(f).match(/<([^>]+)>/);
  return (m ? m[1] : f).trim() || cfg().smtpUser;
}

/** 后台是否已保存完整的 SMTP 配置（与当前发信通道无关，用于单独的充值通知 SMTP） */
function smtpReady() {
  const c = cfg();
  return Boolean(c.smtpHost && c.smtpUser && c.smtpPass);
}

function encodeSubject(subject) {
  return /^[\x20-\x7e]*$/.test(subject) ? subject : `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function siteBase() {
  return String(process.env.PUBLIC_BASE_URL || 'https://www.911f.top').replace(/\/+$/, '');
}

/**
 * 品牌化验证码邮件模板：table 布局 + 全部内联样式，兼容 Gmail / QQ 邮箱 / Outlook / Apple Mail。
 * 主题行与正文含明确验证码与有效期，降低进垃圾箱概率；同时返回纯文本版本。
 */
function renderCodeEmail({ code, purpose, subject, to }) {
  const isReset = purpose === 'reset';
  const heading = isReset ? '重置密码验证码' : '邮箱验证码';
  const actionText = isReset ? '重置密码' : '邮箱验证';
  const intro = isReset
    ? '我们收到了重置你 JM 账号密码的请求。请在重置密码页面输入下面的验证码：'
    : '你正在验证邮箱以完成账号操作。请在页面中输入下面的验证码：';
  const site = siteBase();
  let host = site;
  try { host = new URL(site).host; } catch { /* keep */ }
  const safeCode = escapeHtml(code || '');
  const safeTo = escapeHtml(to || '');
  const preheader = `你的 JM 验证码是 ${code || ''}，5 分钟内有效。请勿转发给他人。`;
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject || 'JM 邮箱验证码')}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#f3f4f6;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
      <tr><td style="background-color:#0f172a;padding:20px 28px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td style="font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:20px;font-weight:700;color:#ffffff;letter-spacing:1px;">JM <span style="font-size:13px;font-weight:500;color:#5eead4;">接码验证服务</span></td>
          <td align="right" style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#94a3b8;">${escapeHtml(host)}</td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:30px 28px 6px;">
        <h1 style="margin:0 0 14px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:22px;line-height:1.4;color:#111827;">${heading}</h1>
        <p style="margin:0 0 22px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:1.75;color:#4b5563;">${intro}</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;">
          <tr><td align="center" style="background-color:#f0fdfa;border:1px dashed #14b8a6;border-radius:12px;padding:18px 10px;">
            <div style="font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:12px;color:#0f766e;letter-spacing:2px;margin-bottom:6px;">验证码 · 5 分钟内有效</div>
            <div style="font-family:Consolas,'Courier New',monospace;font-size:34px;font-weight:700;letter-spacing:8px;color:#0f172a;">${safeCode}</div>
          </td></tr>
        </table>
        <p style="margin:0 0 10px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:13px;line-height:1.75;color:#6b7280;">请在页面中输入此验证码完成${actionText}。验证码 <b style="color:#111827;">5 分钟</b>内有效，逾期请重新获取。</p>
        <p style="margin:0 0 24px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:13px;line-height:1.75;color:#6b7280;">如果这不是你本人的操作，请忽略本邮件，你的账号不会受到影响。请勿将验证码转发或告知他人。</p>
      </td></tr>
      <tr><td style="padding:16px 28px 22px;border-top:1px solid #f0f0f0;">
        <p style="margin:0 0 6px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#9ca3af;">此邮件由系统自动发送，请勿直接回复。</p>
        <p style="margin:0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#9ca3af;">© 2026 JM 接码验证服务 · <a href="${escapeHtml(site)}" style="color:#0f766e;text-decoration:none;">${escapeHtml(host)}</a></p>
      </td></tr>
    </table>
    <p style="margin:14px 0 0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:11px;line-height:1.6;color:#9ca3af;">收件人：${safeTo}　验证码直接输入即可，无需点击任何链接。</p>
  </td></tr>
</table>
</body>
</html>`;
  const text = [
    'JM 接码验证服务',
    '',
    `${heading}`,
    `你的验证码是：${code || ''}`,
    '验证码 5 分钟内有效，请勿转发或告知他人。',
    '',
    `请在页面中输入此验证码完成${actionText}。如果这不是你本人的操作，请忽略本邮件。`,
    '',
    '此邮件由系统自动发送，请勿直接回复。',
    site
  ].join('\n');
  return { html, text };
}

function buildMail({ to, subject, text, html, code, purpose }) {
  // 调用方自带 HTML（充值通知、账号开通、测试邮件等）时保持原样
  if (html || !code) {
    return {
      to, subject, code: code || '',
      text: text || `你的 JM 验证码是 ${code || ''}，5 分钟内有效。如非本人操作请忽略。`,
      html: html || `<div style="font-family:sans-serif;line-height:1.8"><h2>JM 通知</h2><p>${escapeHtml(text || subject || '')}</p></div>`
    };
  }
  const rendered = renderCodeEmail({ code, purpose, subject, to });
  return {
    to, subject, code,
    text: text || rendered.text,
    html: rendered.html
  };
}

/** Resend 发送：POST https://api.resend.com/emails */
function sendResend(mail, opts) {
  const c = cfg();
  const url = (opts && opts.url) || 'https://api.resend.com/emails';
  const apiKey = (opts && opts.apiKey) || c.resendApiKey;
  if (!apiKey) return Promise.reject(new Error('Resend API Key 未配置（请在管理后台「邮件与支付」填写）'));
  const toList = Array.isArray(mail.to) ? mail.to : [mail.to].filter(Boolean);
  const payload = {
    from: c.from,
    to: toList,
    subject: mail.subject || 'JM 通知',
    html: mail.html || `<p>${escapeHtml(mail.text || mail.subject || '')}</p>`
  };
  if (mail.text) payload.text = mail.text;
  return fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  }).then(async (resp) => {
    const raw = await resp.text();
    let j = null;
    try { j = JSON.parse(raw); } catch { /* ignore */ }
    if (!resp.ok) {
      const detail = (j && (j.message || j.error || j.name)) || raw || `HTTP ${resp.status}`;
      const err = new Error(`Resend 发送失败（${resp.status}）：${String(detail).slice(0, 300)}`);
      err.status = resp.status;
      throw err;
    }
    return j || { ok: true };
  }).catch((err) => {
    if (err && err.status) throw err;
    const msg = err && err.message ? err.message : String(err);
    throw new Error(`Resend 网络错误：${msg}`);
  });
}

function sendWebhook(mail) {
  const c = cfg();
  if (/api\.resend\.com/i.test(c.webhookUrl)) {
    return sendResend(mail, { url: c.webhookUrl, apiKey: c.webhookToken });
  }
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

function sendSmtp(mail, opts) {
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

      send(`MAIL FROM:<${smtpEnvelopeFrom(opts)}>`);
      await expect('MAIL FROM（QQ/163 要求发件人与 SMTP 账号一致）', 250);
      send(`RCPT TO:<${mail.to}>`);
      await expect('RCPT TO', 250, 251);
      send('DATA');
      await expect('DATA', 354);

      const headers = [
        `From: ${smtpFromHeader(opts)}`,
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
  if (c.driver === 'resend') {
    if (!c.resendApiKey) throw new Error('Resend API Key 未配置（请在管理后台「邮件与支付」填写）');
    return sendResend(mail);
  }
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

/** 强制走 SMTP 发送（不受当前发信通道影响，用于单独的充值通知 SMTP） */
function sendViaSmtp(mail) {
  const c = cfg();
  if (!c.smtpHost) throw new Error('SMTP 服务器未配置（请在管理后台「邮件与支付」填写）');
  if (!c.smtpUser || !c.smtpPass) throw new Error('SMTP 账号或密码未配置（请在管理后台「邮件与支付」填写）');
  // 独立通知场景（主通道可能是 Resend）：发件人与信封发件人统一使用 SMTP 登录账号，兼容 QQ/163 拒信规则
  return sendSmtp(mail, { accountSender: true });
}

module.exports = { getConfig, configStatus, configure, ready, smtpReady, buildMail, send, sendViaSmtp, renderCodeEmail };
