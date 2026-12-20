'use strict';

/**
 * 零依赖邮件发送：
 *  - console：开发环境把验证码打印到服务端控制台（默认）
 *  - webhook：HTTP POST 到指定 URL（适合接入 Resend / SendGrid / 自建发信服务）
 *  - smtp：内置极简 SMTP 客户端（STARTTLS / SSL），无需 nodemailer
 */
const net = require('net');
const tls = require('tls');

const CONFIG = {
  driver: String(process.env.MAIL_DRIVER || 'console').toLowerCase(),
  from: process.env.MAIL_FROM || 'JM <no-reply@jm.local>',
  webhookUrl: process.env.MAIL_WEBHOOK_URL || '',
  webhookToken: process.env.MAIL_WEBHOOK_TOKEN || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
  smtpSecure: /^(1|true|yes)$/i.test(process.env.SMTP_SECURE || ''),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || ''
};

function fromAddress() {
  const m = String(CONFIG.from).match(/<([^>]+)>/);
  return (m ? m[1] : CONFIG.from).trim() || CONFIG.smtpUser;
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
  return fetch(CONFIG.webhookUrl, {
    method: 'POST',
    headers: Object.assign(
      { 'content-type': 'application/json', accept: 'application/json' },
      CONFIG.webhookToken ? { authorization: `Bearer ${CONFIG.webhookToken}` } : {}
    ),
    body: JSON.stringify(mail),
    signal: AbortSignal.timeout(10000)
  }).then((resp) => {
    if (!resp.ok) throw new Error(`webhook HTTP ${resp.status}`);
  });
}

function sendSmtp(mail) {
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
          write(`EHLO ${CONFIG.smtpHost || 'localhost'}`);
          phase = 'ehlo';
        } else if (phase === 'ehlo') {
          if (code !== 250) return finish(new Error('SMTP EHLO: ' + line));
          if (!CONFIG.smtpSecure) {
            write('STARTTLS');
            phase = 'starttls';
          } else {
            write(`AUTH LOGIN`);
            phase = 'auth-user';
          }
        } else if (phase === 'starttls') {
          if (code !== 220) return finish(new Error('SMTP STARTTLS: ' + line));
          socket.removeListener('data', onData);
          socket = tls.connect({ socket, servername: CONFIG.smtpHost, rejectUnauthorized: true });
          socket.setEncoding('utf8');
          buffer = '';
          socket.on('data', onData);
          socket.on('error', finish);
          write(`EHLO ${CONFIG.smtpHost || 'localhost'}`);
          phase = 'ehlo-tls';
        } else if (phase === 'ehlo-tls') {
          if (code !== 250) return finish(new Error('SMTP EHLO(TLS): ' + line));
          write('AUTH LOGIN');
          phase = 'auth-user';
        } else if (phase === 'auth-user') {
          if (code !== 334) return finish(new Error('SMTP AUTH user: ' + line));
          write(Buffer.from(CONFIG.smtpUser).toString('base64'));
          phase = 'auth-pass';
        } else if (phase === 'auth-pass') {
          if (code !== 334) return finish(new Error('SMTP AUTH pass: ' + line));
          write(Buffer.from(CONFIG.smtpPass).toString('base64'));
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
            `From: ${CONFIG.from}`,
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

    const opts = { host: CONFIG.smtpHost, port: CONFIG.smtpPort };
    socket = CONFIG.smtpSecure ? tls.connect(opts) : net.connect(opts);
    socket.setEncoding('utf8');
    socket.on('data', onData);
    socket.on('error', finish);
    socket.on('timeout', () => finish(new Error('SMTP timeout')));
    socket.setTimeout(12000);
  });
}

async function send(mail) {
  if (CONFIG.driver === 'webhook') {
    if (!CONFIG.webhookUrl) throw new Error('MAIL_WEBHOOK_URL 未配置');
    return sendWebhook(mail);
  }
  if (CONFIG.driver === 'smtp') {
    if (!CONFIG.smtpHost) throw new Error('SMTP_HOST 未配置');
    return sendSmtp(mail);
  }
  console.log(`\n  [JM 邮件-开发模式] 收件人 ${mail.to} | ${mail.subject}\n  验证码: ${mail.code || '(见正文)'}\n`);
  return;
}

module.exports = { CONFIG, buildMail, send };
