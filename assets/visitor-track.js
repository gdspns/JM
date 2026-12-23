/* JM 访客埋点：上报访问页面、停留心跳与离开事件（不记录管理员后台） */
(() => {
  'use strict';
  if (location.pathname === '/admin' || location.pathname.startsWith('/admin/') || location.pathname === '/admin.html') return;

  const KEY = 'jm_visitor_sid';
  let sid = '';
  try { sid = sessionStorage.getItem(KEY) || ''; } catch { /* ignore */ }
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(sid)) {
    sid = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    try { sessionStorage.setItem(KEY, sid); } catch { /* ignore */ }
  }

  const pageNow = () => (location.pathname || '/') + (location.search || '') + (location.hash || '');
  let lastPage = pageNow();

  function send(type, page, ref) {
    const payload = JSON.stringify({
      type,
      sid,
      page: (page || pageNow()).slice(0, 300),
      ref: ref === undefined ? String(document.referrer || '') : ref
    });
    try {
      if (type === 'leave' && navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        if (navigator.sendBeacon('/api/track', blob)) return;
      }
    } catch { /* fallback below */ }
    try {
      fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
        credentials: 'same-origin'
      }).catch(() => {});
    } catch { /* ignore */ }
  }

  send('visit', lastPage);
  let timer = setInterval(() => {
    if (document.visibilityState === 'visible') send('ping', pageNow(), '');
  }, 20000);

  window.addEventListener('hashchange', () => {
    const p = pageNow();
    if (p !== lastPage) { lastPage = p; send('visit', p, ''); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      send('leave', lastPage, '');
      clearInterval(timer);
      timer = null;
    } else {
      lastPage = pageNow();
      send('visit', lastPage, '');
      if (!timer) timer = setInterval(() => {
        if (document.visibilityState === 'visible') send('ping', pageNow(), '');
      }, 20000);
    }
  });
  window.addEventListener('pagehide', () => send('leave', lastPage, ''));
})();
