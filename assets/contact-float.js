/*!
 * JM 悬浮联系窗：右侧中部 QQ / Telegram 图标，点击展开对应二维码。
 * 自注入样式与 DOM，由各公开页面引入即可；不依赖任何框架。
 */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__jmContactFloat) return;
  window.__jmContactFloat = true;

  var TG_URL = 'https://t.me/zhenghongcheng';
  var TG_HANDLE = '@zhenghongcheng';

  var CSS = [
    '.cf-widget{position:fixed;right:14px;top:0;bottom:0;display:flex;align-items:center;z-index:85;pointer-events:none;font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.5;-webkit-font-smoothing:antialiased}',
    '.cf-widget *{box-sizing:border-box}',
    '.cf-overlay{display:none}',
    '.cf-bar{pointer-events:auto;display:flex;flex-direction:column;gap:10px;padding:7px;border-radius:999px;background:rgba(24,14,7,.86);border:1px solid rgba(230,152,74,.28);box-shadow:0 10px 30px rgba(0,0,0,.45);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}',
    '.cf-ic{position:relative;width:44px;height:44px;border:0;border-radius:50%;cursor:pointer;display:flex;align-items:center;justify-content:center;color:#fff;font:800 15px/1 "Segoe UI",Arial,Helvetica,sans-serif;letter-spacing:.2px;padding:0;transition:transform .18s ease,box-shadow .18s ease,filter .18s ease;-webkit-tap-highlight-color:transparent}',
    '.cf-ic:hover{transform:scale(1.07)}',
    '.cf-ic:active{transform:scale(.96)}',
    '.cf-ic:focus-visible{outline:2px solid #f3c68f;outline-offset:2px}',
    '.cf-ic-qq{background:linear-gradient(145deg,#27c4ff,#0b8fe0);box-shadow:0 6px 16px rgba(18,183,245,.36)}',
    '.cf-ic-tg{background:linear-gradient(145deg,#3fc1f5,#1c93d6);box-shadow:0 6px 16px rgba(42,171,238,.36)}',
    '.cf-ic svg{width:22px;height:22px;display:block;fill:currentColor}',
    '.cf-ic .cf-penguin{width:25px;height:25px}',
    '.cf-ic[aria-expanded="true"]{box-shadow:0 0 0 2px #f3c68f,0 0 18px rgba(243,198,143,.45)}',
    '.cf-ic[aria-expanded="true"]::after{content:"";position:absolute;left:-13px;top:50%;width:7px;height:7px;margin-top:-3.5px;background:#f3c68f;transform:rotate(45deg);border-radius:1px}',
    '.cf-card{pointer-events:none;position:fixed;right:86px;top:50%;width:286px;max-height:calc(100vh - 32px);overflow:auto;padding:18px 18px 16px;border-radius:16px;background:linear-gradient(165deg,#271909,#1a1007 60%,#150d06);border:1px solid rgba(230,152,74,.32);box-shadow:0 18px 50px rgba(0,0,0,.58);color:#f2e6d7;opacity:0;visibility:hidden;transform:translateY(-50%) translateX(10px) scale(.98);transform-origin:right center;transition:opacity .2s ease,transform .2s ease,visibility .2s}',
    '.cf-card.show{pointer-events:auto;opacity:1;visibility:visible;transform:translateY(-50%) translateX(0) scale(1)}',
    '.cf-close{position:absolute;top:10px;right:10px;width:28px;height:28px;border-radius:50%;border:1px solid rgba(230,152,74,.22);background:rgba(255,255,255,.04);color:#d9c3a8;font:400 18px/1 Arial,sans-serif;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;transition:background .15s,color .15s}',
    '.cf-close:hover{background:rgba(230,152,74,.18);color:#fff}',
    '.cf-head{display:flex;align-items:center;gap:10px;padding-right:30px;margin-bottom:12px}',
    '.cf-badge{width:36px;height:36px;border-radius:11px;display:flex;align-items:center;justify-content:center;color:#fff;font:800 13px/1 "Segoe UI",Arial,Helvetica,sans-serif;flex:none}',
    '.cf-badge-qq{background:linear-gradient(145deg,#27c4ff,#0b8fe0)}',
    '.cf-badge-tg{background:linear-gradient(145deg,#3fc1f5,#1c93d6)}',
    '.cf-badge svg{width:19px;height:19px;fill:#fff;display:block}',
    '.cf-badge .cf-penguin{width:24px;height:24px}',
    '.cf-title{font-size:15px;font-weight:700;color:#fff5e8;line-height:1.25}',
    '.cf-sub{font-size:11.5px;color:#b6a08a;margin-top:2px}',
    '.cf-qr{display:flex;justify-content:center;padding:10px;border-radius:14px;background:#fff;box-shadow:inset 0 0 0 1px rgba(0,0,0,.06)}',
    '.cf-qr img{display:block;width:100%;max-width:206px;height:auto;border-radius:6px}',
    '.cf-tip{margin:10px 0 0;font-size:12px;line-height:1.65;color:#b6a08a;text-align:center}',
    '.cf-go{display:flex;align-items:center;justify-content:center;gap:7px;margin-top:12px;padding:10px 12px;border-radius:11px;background:linear-gradient(135deg,#00b0ba,#35cfd9);color:#07262a;font-size:13.5px;font-weight:800;text-decoration:none;letter-spacing:.2px;box-shadow:0 8px 20px rgba(0,176,186,.28);transition:transform .15s ease,filter .15s ease}',
    '.cf-go:hover{filter:brightness(1.07);transform:translateY(-1px);text-decoration:none;color:#07262a}',
    '.cf-go svg{width:16px;height:16px;fill:currentColor;flex:none;display:block}',
    '.cf-handle{margin:7px 0 0;font-size:11.5px;color:#b6a08a;text-align:center;letter-spacing:.2px}',
    '@media (max-width:640px){',
    '.cf-widget{right:10px}',
    '.cf-bar{padding:6px;gap:8px}',
    '.cf-ic{width:42px;height:42px}',
    '.cf-ic[aria-expanded="true"]::after{display:none}',
    '.cf-overlay{position:fixed;inset:0;z-index:0;background:rgba(8,5,3,.62);pointer-events:auto}',
    '.cf-widget.cf-open .cf-overlay{display:block}',
    '.cf-card{right:auto;left:50%;top:50%;z-index:2;width:min(300px,calc(100vw - 36px));transform:translate(-50%,-50%) scale(.96);transform-origin:center}',
    '.cf-card.show{transform:translate(-50%,-50%) scale(1)}',
    '}',
    '@media (prefers-reduced-motion:reduce){.cf-card,.cf-ic,.cf-go{transition:none}}'
  ].join('');

  var PLANE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z"/></svg>';
  var PENGUIN = '<svg class="cf-penguin" viewBox="0 0 64 64" aria-hidden="true">' +
    '<ellipse cx="24.5" cy="56.6" rx="6.2" ry="3" fill="#ff9a00"/>' +
    '<ellipse cx="39.5" cy="56.6" rx="6.2" ry="3" fill="#ff9a00"/>' +
    '<ellipse cx="15.5" cy="39" rx="4.4" ry="10.5" fill="#161616" transform="rotate(24 15.5 39)"/>' +
    '<ellipse cx="48.5" cy="39" rx="4.4" ry="10.5" fill="#161616" transform="rotate(-24 48.5 39)"/>' +
    '<path d="M32 8c-7.6 0-12.6 5.4-12.6 12.4 0 1.5.2 2.9.6 4.2-2.7 3.4-4.4 8-4.6 12.9-.3 9.7 6.6 17 16.6 17s16.9-7.3 16.6-17c-.2-4.9-1.9-9.5-4.6-12.9.4-1.3.6-2.7.6-4.2C44.6 13.4 39.6 8 32 8z" fill="#161616"/>' +
    '<ellipse cx="32" cy="43.5" rx="10.6" ry="12.8" fill="#fff"/>' +
    '<ellipse cx="26.4" cy="24.2" rx="3.5" ry="4.3" fill="#fff"/>' +
    '<ellipse cx="37.6" cy="24.2" rx="3.5" ry="4.3" fill="#fff"/>' +
    '<ellipse cx="27.2" cy="24.8" rx="1.55" ry="2" fill="#161616"/>' +
    '<ellipse cx="36.8" cy="24.8" rx="1.55" ry="2" fill="#161616"/>' +
    '<path d="M27.6 28.2h8.8c.9 0 1.5.8 1.2 1.6-1 2.4-2.8 4-5.6 4s-4.6-1.6-5.6-4c-.3-.8.3-1.6 1.2-1.6z" fill="#ff9a00"/>' +
    '<path d="M18.6 34.4c1.7 2.3 7 3.8 13.4 3.8s11.7-1.5 13.4-3.8c.8.9 1.3 2 1.4 3.2-1.4 2.9-7.2 5-14.8 5s-13.4-2.1-14.8-5c.1-1.2.6-2.3 1.4-3.2z" fill="#e60012"/>' +
  '</svg>';

  function mount() {
    if (document.getElementById('jmContactFloat')) return;
    var style = document.createElement('style');
    style.id = 'jm-contact-float-style';
    style.textContent = CSS;
    document.head.appendChild(style);

    var root = document.createElement('div');
    root.className = 'cf-widget';
    root.id = 'jmContactFloat';
    root.innerHTML =
      '<div class="cf-overlay" data-cf-close></div>' +
      '<div class="cf-bar" role="group" aria-label="联系方式">' +
        '<button type="button" class="cf-ic cf-ic-qq" data-cf-open="qq" aria-expanded="false" aria-controls="cfCard" title="QQ：点击查看二维码" aria-label="QQ 联系（点击查看二维码）">' + PENGUIN + '</button>' +
        '<button type="button" class="cf-ic cf-ic-tg" data-cf-open="tg" aria-expanded="false" aria-controls="cfCard" title="Telegram：点击查看二维码" aria-label="Telegram 联系（点击查看二维码）">' + PLANE + '</button>' +
      '</div>' +
      '<div class="cf-card" id="cfCard" role="dialog" aria-modal="false" aria-label="联系方式二维码">' +
        '<button type="button" class="cf-close" data-cf-close aria-label="关闭">&times;</button>' +
        '<div class="cf-pane" data-cf-pane="qq">' +
          '<div class="cf-head">' +
            '<span class="cf-badge cf-badge-qq">' + PENGUIN + '</span>' +
            '<div><div class="cf-title">QQ 客服</div><div class="cf-sub">扫码添加 QQ 好友</div></div>' +
          '</div>' +
          '<div class="cf-qr"><img src="/assets/contact-qq.webp" alt="QQ 二维码" width="480" height="500" loading="lazy" decoding="async"></div>' +
          '<p class="cf-tip">打开手机 QQ → 右上角「+」→ 扫一扫<br>识别上方二维码添加</p>' +
        '</div>' +
        '<div class="cf-pane" data-cf-pane="tg">' +
          '<div class="cf-head">' +
            '<span class="cf-badge cf-badge-tg">' + PLANE + '</span>' +
            '<div><div class="cf-title">Telegram</div><div class="cf-sub">扫码联系或点击下方按钮</div></div>' +
          '</div>' +
          '<div class="cf-qr"><img src="/assets/contact-telegram.png" alt="Telegram 二维码" width="280" height="293" loading="lazy" decoding="async"></div>' +
          '<a class="cf-go" href="' + TG_URL + '" target="_blank" rel="noopener noreferrer">' + PLANE + '<span>点击前往 Telegram</span></a>' +
          '<p class="cf-handle">' + TG_HANDLE + ' · t.me/zhenghongcheng</p>' +
        '</div>' +
      '</div>';

    document.body.appendChild(root);

    var card = root.querySelector('.cf-card');
    var panes = root.querySelectorAll('[data-cf-pane]');
    var btns = root.querySelectorAll('[data-cf-open]');
    var current = '';

    function render() {
      var open = Boolean(current);
      root.classList.toggle('cf-open', open);
      card.classList.toggle('show', open);
      for (var i = 0; i < panes.length; i++) {
        panes[i].style.display = panes[i].getAttribute('data-cf-pane') === current ? '' : 'none';
      }
      for (var j = 0; j < btns.length; j++) {
        btns[j].setAttribute('aria-expanded', btns[j].getAttribute('data-cf-open') === current ? 'true' : 'false');
      }
    }

    function close() {
      if (!current) return;
      current = '';
      render();
    }

    function toggle(kind) {
      current = current === kind ? '' : kind;
      render();
    }

    root.addEventListener('click', function (e) {
      var t = e.target;
      var openBtn = t && t.closest ? t.closest('[data-cf-open]') : null;
      if (openBtn) {
        e.preventDefault();
        toggle(openBtn.getAttribute('data-cf-open'));
        return;
      }
      if (t && t.closest && t.closest('[data-cf-close]')) {
        e.preventDefault();
        close();
      }
    });

    document.addEventListener('click', function (e) {
      if (!current) return;
      if (root.contains(e.target)) return;
      close();
    }, true);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.key === 'Esc') close();
    });

    render();
  }

  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
