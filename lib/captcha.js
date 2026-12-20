'use strict';

/** 零依赖 SVG 图形验证码：数字+字母扭曲文本 + 干扰线，答案只存内存，5 分钟有效 */
const crypto = require('crypto');

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const store = new Map();
const TTL = 5 * 60 * 1000;

function prune() {
  const now = Date.now();
  for (const [id, rec] of store) if (rec.expiresAt <= now) store.delete(id);
}

function create() {
  prune();
  const id = crypto.randomBytes(12).toString('hex');
  let answer = '';
  for (let i = 0; i < 4; i++) answer += CHARS[crypto.randomInt(0, CHARS.length)];
  const expiresAt = Date.now() + TTL;
  store.set(id, { answer, expiresAt, attempts: 0 });

  const glyphs = answer.split('').map((ch, i) => {
    const x = 18 + i * 30;
    const y = 34 + (crypto.randomInt(0, 9) - 4);
    const rot = crypto.randomInt(-18, 18);
    return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="Verdana,Arial,sans-serif" font-size="26" font-weight="bold" fill="#1b4b52">${ch}</text>`;
  }).join('');
  let lines = '';
  for (let i = 0; i < 4; i++) {
    const x1 = crypto.randomInt(0, 140), y1 = crypto.randomInt(4, 44);
    const x2 = crypto.randomInt(0, 140), y2 = crypto.randomInt(4, 44);
    lines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#7aa9ad" stroke-width="1" opacity=".55"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="48" viewBox="0 0 140 48"><rect width="140" height="48" rx="7" fill="#e8f6f5"/>${lines}${glyphs}</svg>`;
  return { id, svg, answer };
}

/** 校验后即作废；返回 true/false */
function verify(id, text) {
  prune();
  const rec = store.get(String(id || ''));
  if (!rec) return false;
  store.delete(id);
  if (rec.attempts >= 5) return false;
  return String(text || '').trim().toUpperCase() === rec.answer;
}

/** 校验失败时保留同一张图继续尝试（用于登录失败后的验证） */
function checkOnly(id, text) {
  prune();
  const rec = store.get(String(id || ''));
  if (!rec) return false;
  return String(text || '').trim().toUpperCase() === rec.answer;
}

module.exports = { create, verify, checkOnly };
