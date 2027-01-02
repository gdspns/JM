(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const state = {
    authed: false,
    email: '',
    section: 'overview',
    modalAction: null,
    pollTimer: null,
    alipayTest: null,
    pricesQuery: '',
    pricesPage: 0,
    pricesChangedOnly: false,
    pricesCountry: '',
    pricesPollTimer: null,
    pricesStatus: null,
    countriesData: null,
    autoRefresh: false,
    autoRefreshMs: 30000,
    autoRefreshTimer: null,
    usersPollTimer: null,
    usersFilter: 'all',
    ordersRange: { preset: 'all', from: '', to: '' },
    ordersUser: '',
    ledgerRange: { preset: 'all', from: '', to: '' },
    ledgerUser: '',
    visitorFilter: 'all',
    pingmeWeb: { captchaId: '', svg: '', email: '' }
  };
  const TITLES = {
    overview: ['总览', '运营数据与系统状态'],
    users: ['用户管理', '创建/删除账号、启停、调整余额，重置密码在用户详情内，按全部/有余额/无余额/已停用分类查看（在线状态每 15 秒自动刷新）'],
    orders: ['充值订单', '订单确认与支付宝官方查单，支持单选/多选删除与按日期统计收入（已删除不计入）'],
    ledger: ['流水对账', '消费与充值流水，支持单选/多选删除、导出 CSV 与日/月/年/总成本收益统计（已删除不计入）'],
    audit: ['审计日志', '关键操作记录'],
    visitors: ['访客记录', '访客 IP、地区、停留时间、访问页面、来源应用与设备，支持单独删除与自动刷新'],
    settings: ['资费与额度', '在不改代码的情况下调整计费参数'],
    prices: ['平台原价', 'PingMe 平台原价库，每天 04:00 按国家轮换自动更新，可管理开放国家/地区'],
    account: ['账号安全', '管理员账号存数据库，支持后台修改密码与多管理员'],
    channels: ['邮件与支付', '验证码邮件通道与支付宝官方网关配置状态']
  };

  function esc(v) {
    return String(v === undefined || v === null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleString('zh-CN', { hour12: false });
  }
  function fmtDuration(ms) {
    const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    if (s < 60) return s + ' 秒';
    const m = Math.floor(s / 60), r = s % 60;
    if (m < 60) return m + ' 分 ' + r + ' 秒';
    return Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分';
  }
  function yuan(fen) { return '¥' + (Number(fen || 0) / 100).toFixed(2); }
  function usdText(v) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    return Number.isFinite(n) ? '$' + n.toFixed(2) : '—';
  }
  function toast(msg, kind) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (kind === 'bad' ? ' bad' : kind === 'good' ? ' good' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 2600);
  }
  function tag(text, kind) { return `<span class="tag ${kind || ''}">${esc(text)}</span>`; }
  function statusTag(s) {
    if (s === 'paid' || s === 'approved' || s === 'active') return tag(s === 'paid' ? '已到账' : s === 'approved' ? '已通过' : '正常', 'ok');
    if (s === 'pending') return tag('待处理', 'warn');
    if (s === 'rejected' || s === 'suspended' || s === 'arrears') return tag(s === 'rejected' ? '已拒绝' : s === 'suspended' ? '已停用' : '欠费', 'bad');
    return tag(s || '—');
  }
  /** 用户在线状态标签：紧跟在账号状态标签后面显示，在线为绿色，离线为灰色（悬停可见最后在线时间，退出/重启后仍保留） */
  function presenceTag(online, lastSeenText) {
    const title = lastSeenText ? '最后在线：' + lastSeenText : (online ? '当前在线' : '暂无在线记录');
    return online
      ? `<span class="tag ok" title="${esc(title)}">在线</span>`
      : `<span class="tag" title="${esc(title)}">离线</span>`;
  }
  function empty(text) { return `<div class="empty">${esc(text)}</div>`; }

  function storeLabel(kind) {
    if (kind === 'supabase') return 'Supabase';
    if (kind === 'sqlite') return 'SQLite';
    return 'JSON';
  }

  async function api(path, opts) {
    const o = opts || {};
    const headers = {};
    if (o.body !== undefined) headers['content-type'] = 'application/json';
    let resp;
    try {
      resp = await fetch(path, {
        method: o.method || 'GET', headers, credentials: 'same-origin',
        body: o.body !== undefined ? JSON.stringify(o.body) : undefined
      });
    } catch (err) { throw new Error('网络异常：' + err.message); }
    const data = await resp.json().catch(() => ({ ok: false, message: '服务端返回格式异常' }));
    if (!resp.ok || !data.ok) {
      if (resp.status === 401 || data.code === 'unauthorized') {
        state.authed = false;
        showLogin();
      }
      throw new Error(data.message || ('HTTP ' + resp.status));
    }
    return data;
  }

  function showLogin() {
    // 未登录时隐藏整个后台界面，只显示登录窗口
    document.body.classList.remove('authed');
    const drawer = $('#drawer');
    if (drawer) drawer.classList.remove('show');
    $('#loginOverlay').classList.add('show');
    setTimeout(() => $('#adminEmail').focus(), 60);
  }
  function hideLogin() { $('#loginOverlay').classList.remove('show'); }

  async function doLogin() {
    const email = $('#adminEmail').value.trim();
    const password = $('#adminPassword').value;
    if (!email || !password) { $('#loginErr').textContent = '请输入账号和密码'; return; }
    $('#loginErr').textContent = '';
    $('#loginBtn').disabled = true;
    try {
      const d = await api('/api/admin/login', { method: 'POST', body: { email, password } });
      state.authed = true;
      state.email = d.email || email;
      $('#adminPassword').value = '';
      document.body.classList.add('authed');
      hideLogin();
      const o = await api('/api/admin/overview');
      $('#storeKind').textContent = '存储：' + storeLabel(o.store);
      toast('登录成功', 'good');
      render();
    } catch (err) {
      $('#loginErr').textContent = '登录失败：' + err.message;
      state.authed = false;
    } finally { $('#loginBtn').disabled = false; }
  }

  /* ---------------- 弹窗 ---------------- */
  function openModal(title, desc, bodyHtml, onOk) {
    $('#modalTitle').textContent = title;
    $('#modalDesc').textContent = desc || '';
    $('#modalBody').innerHTML = bodyHtml || '';
    $('#modalErr').textContent = '';
    state.modalAction = onOk;
    $('#modalOverlay').classList.add('show');
    const first = $('#modalBody input, #modalBody select, #modalBody textarea');
    if (first) setTimeout(() => first.focus(), 60);
  }
  function closeModal() {
    $('#modalOverlay').classList.remove('show');
    state.modalAction = null;
  }
  async function confirmModal() {
    if (!state.modalAction) return closeModal();
    const btn = $('#modalOk');
    btn.disabled = true;
    try { await state.modalAction(); }
    catch (err) { $('#modalErr').textContent = err.message; }
    finally { btn.disabled = false; }
  }

  /* ---------------- 抽屉 ---------------- */
  function openDrawer(html) {
    $('#drawerBody').innerHTML = html;
    $('#drawer').classList.add('show');
  }
  function closeDrawer() { $('#drawer').classList.remove('show'); }

  /* ---------------- 各页面 ---------------- */
  async function renderOverview() {
    const [o, c] = await Promise.all([api('/api/admin/overview'), api('/api/admin/config')]);
    $('#storeKind').textContent = '存储：' + storeLabel(o.store);
    const ready = (ok) => ok ? tag('已配置', 'ok') : tag('未配置', 'bad');
    $('#content').innerHTML = `
      <div class="cards">
        <div class="card"><div class="k">注册用户</div><div class="v">${o.users}</div></div>
        <div class="card"><div class="k">在用号码</div><div class="v">${o.numbers}</div></div>
        <div class="card"><div class="k">累计充值</div><div class="v">${esc(o.totalRechargedText)}</div></div>
        <div class="card"><div class="k">累计消费</div><div class="v">${esc(o.consumedText)}</div></div>
        <div class="card"><div class="k">用户余额合计</div><div class="v">${esc(o.totalBalanceText)}</div></div>
        <div class="card"><div class="k">待处理</div><div class="v small">订单 ${o.pendingOrders}</div></div>
        <div class="card"><div class="k">欠费用户</div><div class="v">${o.arrearsUsers}</div></div>
        <div class="card"><div class="k">短信记录</div><div class="v">${o.messages}</div></div>
      </div>
      <div class="panel">
        <h2>系统接入状态 <button class="btn sm" data-action="goto-channels">前往配置</button></h2>
        <div class="status-grid">
          <div class="status-item"><b>验证码邮件 ${ready(c.mail.ready)}</b><span>通道：${esc(c.mail.driver)}${c.mail.driver === 'console' ? '（验证码打印在控制台，生产请改 SMTP/Webhook）' : ''}<br>发件人：${esc(c.mail.from)}</span></div>
          <div class="status-item"><b>支付宝官方网关 ${ready(c.pay.configured)}</b><span>模式：${c.pay.sandbox ? '沙箱' : '生产'}<br>回调：${esc(c.pay.notifyUrl || '未设置')}</span></div>
          <div class="status-item"><b>虚拟币收款 ${ready(c.crypto && c.crypto.ready)}</b><span>${c.crypto && c.crypto.ready ? '已启用：' + esc(c.crypto.readyMethods.join('、')) : '未启用（可在「邮件与支付」配置 TRX / USDT-TRC20 / USDT-BEP20）'}</span></div>
          <div class="status-item"><b>PingMe 验证码接口 ${ready(c.pingme.configured)}</b><span>接口地址：${esc(c.pingme.base)}<br>回调 Token：${c.pingme.hasCallbackToken ? '已设置' : '未设置'}</span></div>
        </div>
        <p class="hint">生产上线检查项：在「账号安全」修改初始管理员密码 · MAIL_DRIVER 改为 smtp/webhook · 支付宝回调设为公网 HTTPS 地址 · PUBLIC_BASE_URL 与 HOST 正确配置 · 用户协议与隐私政策可访问。</p>
      </div>
      <div class="panel">
        <h2>数据备份与恢复</h2>
        <p class="hint">「备份数据」会把后台全部数据导出为 JSON 文件：资费与额度、邮件 / 支付宝 / 虚拟币 / PingMe 等所有设置，管理员账号，用户、号码、短信记录、充值订单、余额流水、平台原价与备注 / 隐藏设置、审计日志与访客记录（临时登录会话不导出）。备份文件包含账号密码哈希与各类密钥，请妥善保管。<br>「恢复数据」会先校验备份文件，再用它<strong style="color:var(--danger)">覆盖当前全部后台数据且不可撤销</strong>；恢复后所有前台用户与其他管理员需重新登录，当前管理员保持登录，备份中的设置立即生效。</p>
        <div class="toolbar">
          <button class="btn primary" data-action="backup-download">备份数据</button>
          <button class="btn danger" data-action="backup-restore">恢复数据</button>
          <input type="file" id="backupFileInput" accept=".json,application/json" style="display:none">
        </div>
      </div>`;
  }

  async function renderUsers() {
    const flt = state.usersFilter || 'all';
    const qs = new URLSearchParams();
    qs.set('limit', '500');
    if (flt !== 'all') qs.set('filter', flt);
    const d = await api('/api/admin/users?' + qs.toString());
    const cnt = d.counts || {};
    const filterLabel = { all: '全部用户', balance: '有余额', zero: '无余额', suspended: '已停用' }[flt] || '全部用户';
    const fbtn = (f, label, n) => `<button class="btn sm ${flt === f ? 'primary' : ''}" data-action="users-filter" data-filter="${f}">${label} (${Number(n || 0)})</button>`;
    const rows = d.users.map((u) => `<tr>
      <td class="mono">${esc(u.id)}</td><td>${esc(u.email)}</td><td>${esc(u.nickname)}</td>
      <td>${yuan(u.balanceFen)}</td><td>${statusTag(u.status)}<span data-presence-id="${esc(u.id)}"> ${presenceTag(u.online, u.lastSeenText)}</span></td>
      <td>${u.activeNumbers}</td><td>${fmtTime(u.createdAt)}</td>
      <td><button class="btn sm" data-action="user-detail" data-id="${esc(u.id)}">详情</button>
        <button class="btn sm" data-action="user-adjust" data-id="${esc(u.id)}" data-email="${esc(u.email)}">调额</button>
        ${u.status === 'active'
          ? `<button class="btn sm danger" data-action="user-suspend" data-id="${esc(u.id)}">停用</button>`
          : `<button class="btn sm" data-action="user-activate" data-id="${esc(u.id)}">启用</button>`}
        <button class="btn sm danger" data-action="user-delete" data-id="${esc(u.id)}" data-email="${esc(u.email)}" data-balance="${esc(yuan(u.balanceFen))}">删除</button>
      </td></tr>`).join('');
    const emptyText = flt === 'balance' ? '暂无有余额的用户' : flt === 'zero' ? '暂无无余额的用户' : flt === 'suspended' ? '暂无已停用的用户' : '暂无用户';
    $('#content').innerHTML = `
      <div class="panel"><h2>用户列表 <button class="btn primary sm" data-action="create-user">＋ 创建用户</button></h2>
        <p class="hint">创建用户时可设置初始余额，并选择是否发送开通邮件；验证码邮件由注册/验证流程自动发送。状态列的「在线 / 离线」按前台页面心跳判断（30 秒一次，超过 90 秒无心跳即离线），鼠标悬停可看最后活跃时间。余额列标题后的「合计」为全部用户当前余额之和（充值未消费部分，属预收款，不计入网站收益）。点击「删除」会移除账号并清除余额（不可恢复），持有中的号码或待处理订单需先处理；历史充值订单与流水保留用于对账。</p>
        <div class="toolbar">
          ${fbtn('all', '全部用户', cnt.all)}${fbtn('balance', '有余额', cnt.balance)}${fbtn('zero', '无余额', cnt.zero)}${fbtn('suspended', '已停用', cnt.suspended)}
          <span class="hint" style="margin:0 0 0 auto">当前分类：${esc(filterLabel)} · ${d.users.length} 人 · 余额合计 ${esc(d.filteredBalanceText || yuan(0))}（全部用户余额合计 ${esc(d.totalBalanceText || yuan(0))}）</span>
        </div>
        <div class="table-wrap list-scroll"><table><thead><tr><th>ID</th><th>邮箱</th><th>昵称</th><th>余额<span class="th-total">合计 ${esc(d.totalBalanceText || yuan(0))}</span></th><th>状态</th><th>号码</th><th>注册时间</th><th>操作</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="8">${empty(emptyText)}</td></tr>`}</tbody></table></div>
      </div>`;
    clearInterval(state.usersPollTimer);
    state.usersPollTimer = setInterval(() => {
      if (state.section === 'users' && state.authed) refreshUserPresence();
    }, 15000);
  }

  /** 只刷新用户列表「状态」列里的在线/离线标签，不重绘整张表 */
  async function refreshUserPresence() {
    try {
      const d = await api('/api/admin/users?limit=500');
      const map = {};
      (d.users || []).forEach((u) => { map[u.id] = u; });
      document.querySelectorAll('[data-presence-id]').forEach((el) => {
        const u = map[el.dataset.presenceId];
        if (!u) return;
        const html = ' ' + presenceTag(u.online, u.lastSeenText);
        if (el.innerHTML !== html) el.innerHTML = html;
      });
    } catch (e) { /* 后台轮询失败静默忽略 */ }
  }

  function cryptoMethodName(id) {
    if (id === 'trx') return '虚拟币 · TRX（波场）';
    if (id === 'usdt_trc20') return '虚拟币 · USDT-TRC20';
    if (id === 'usdt_bep20') return '虚拟币 · USDT-BEP20';
    return '虚拟币';
  }

  function ymdInput(d) {
    const x = d || new Date();
    const p = (n) => String(n).padStart(2, '0');
    return x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate());
  }
  function rangeByPreset(preset) {
    const now = new Date();
    const today = ymdInput(now);
    if (preset === 'today') return { preset, from: today, to: today };
    if (preset === 'month') return { preset, from: today.slice(0, 8) + '01', to: today };
    if (preset === 'year') return { preset, from: today.slice(0, 5) + '01-01', to: today };
    return { preset: 'all', from: '', to: '' };
  }
  function rangeQuery(rg) {
    const qs = new URLSearchParams();
    if (rg && rg.from) qs.set('from', rg.from);
    if (rg && rg.to) qs.set('to', rg.to);
    return qs;
  }
  function dateFilterBar(prefix, rg, userQ) {
    const btn = (p, label) => `<button class="btn sm ${rg.preset === p ? 'primary' : ''}" data-action="${prefix}-preset" data-preset="${p}">${label}</button>`;
    return `<div class="toolbar">
      ${btn('today', '今日')}${btn('month', '本月')}${btn('year', '今年')}${btn('all', '全部')}
      <span class="hint" style="margin:0 2px">自定义日期：</span>
      <input type="date" id="${prefix}From" value="${esc(rg.from || '')}" style="width:150px">
      <span class="hint" style="margin:0 2px">至</span>
      <input type="date" id="${prefix}To" value="${esc(rg.to || '')}" style="width:150px">
      <span class="hint" style="margin:0 2px">用户：</span>
      <input type="search" id="${prefix}User" value="${esc(userQ || '')}" placeholder="邮箱 / 昵称 / 用户ID" style="width:200px">
      <button class="btn sm" data-action="${prefix}-filter">筛选</button>
      <button class="btn sm danger" data-action="${prefix}-batch-delete">批量删除所选</button>
    </div>`;
  }

  async function renderOrders() {
    const rg = state.ordersRange || { preset: 'all', from: '', to: '' };
    const userQ = state.ordersUser || '';
    const qs = rangeQuery(rg);
    if (userQ) qs.set('user', userQ);
    qs.set('limit', '300');
    const [o, u] = await Promise.all([api('/api/admin/orders?' + qs.toString()), api('/api/admin/users?limit=500')]);
    const st = o.stats || {};
    const emails = {};
    u.users.forEach((x) => { emails[x.id] = x.email; });
    const cards = [['today', '今日收入（日）'], ['month', '本月收入（月）'], ['year', '今年收入（年）'], ['total', '总收入（累计）']].map(([k, label]) => {
      const v = st[k] || {};
      return `<div class="card"><div class="k">${label}${rg.preset === k ? ' · 当前筛选' : ''}</div><div class="v">${esc(v.text || yuan(0))}</div><div class="hint">${Number(v.count || 0)} 笔已到账订单</div></div>`;
    }).join('');
    const rangeLine = (rg.from || rg.to)
      ? `当前筛选：${esc(rg.from || '最早')} 至 ${esc(rg.to || '最新')}，区间已到账收入 <b>${esc((st.range && st.range.text) || yuan(0))}</b>（${Number((st.range && st.range.count) || 0)} 笔）`
      : `当前显示全部订单，已到账收入 <b>${esc((st.range && st.range.text) || yuan(0))}</b>（${Number((st.range && st.range.count) || 0)} 笔）`;
    const userLine = userQ ? `；用户筛选「${esc(userQ)}」匹配 ${Number(st.userMatched || 0)} 个用户，共 ${Number(o.total || 0)} 条记录` : '';
    const rows = o.orders.map((x) => {
      const acts = [];
      if (x.method === 'alipay') {
        acts.push(`<button class="btn sm" data-action="order-query" data-id="${esc(x.id)}">支付宝查单</button>`);
      } else if (x.method === 'crypto') {
        if (x.status === 'pending') {
          acts.push(`<button class="btn sm" data-action="order-query" data-id="${esc(x.id)}">链上查单</button>`);
          acts.push(`<button class="btn sm" data-action="order-confirm" data-id="${esc(x.id)}">确认到账</button>`);
          acts.push(`<button class="btn sm danger" data-action="order-reject" data-id="${esc(x.id)}">拒绝</button>`);
        }
      } else if (x.status === 'pending') {
        acts.push(`<button class="btn sm" data-action="order-confirm" data-id="${esc(x.id)}">确认到账</button>`);
        acts.push(`<button class="btn sm danger" data-action="order-reject" data-id="${esc(x.id)}">拒绝</button>`);
      }
      acts.push(`<button class="btn sm danger" data-action="order-delete" data-id="${esc(x.id)}">删除</button>`);
      const methodText = x.method === 'crypto' ? cryptoMethodName(x.cryptoMethod) : (x.method === 'alipay' ? '支付宝' : '人工充值');
      const cryptoLine = x.method === 'crypto'
        ? `<div class="hint" style="margin-top:3px">${esc(x.coinAmount || '')} ${esc(x.cryptoMethod === 'trx' ? 'TRX' : 'USDT')}（应付 ${yuan(x.payableFen || x.amountFen)}）${x.cryptoPaid && x.cryptoPaid.txHash ? '<br>tx: ' + esc(String(x.cryptoPaid.txHash).slice(0, 22)) + '…' : ''}</div>`
        : '';
      return `<tr>
      <td><input type="checkbox" data-order-check value="${esc(x.id)}"></td>
      <td class="mono">${esc(x.id)}</td><td>${esc(emails[x.userId] || x.userId)}</td>
      <td>${yuan(x.amountFen)}${x.method === 'crypto' && x.payableFen && Number(x.payableFen) !== Number(x.amountFen) ? `<div class="hint">实付 ${yuan(x.payableFen)}</div>` : ''}</td>
      <td>${esc(methodText)}${cryptoLine}</td><td>${statusTag(x.status)}</td>
      <td class="mono">${esc(x.tradeNo || '—')}</td><td>${fmtTime(x.createdAt)}</td>
      <td>${acts.join('')}</td></tr>`;
    }).join('');
    $('#content').innerHTML = `
      <div class="cards">${cards}</div>
      <div class="panel"><h2>充值订单 <span class="hint" style="margin:0">已删除 ${Number(st.deletedExcluded || 0)} 笔（不显示、不计入任何收入统计）</span></h2>
        ${dateFilterBar('orders', rg, userQ)}
        <p class="hint">${rangeLine}${userLine}。可勾选多条订单后点「批量删除所选」。删除仅把订单从列表和收入统计中移除（已到账的测试订单也可删除，不会改动用户余额和充值流水）；待处理订单删除前会先核对支付状态。输入邮箱、昵称或用户ID后点「筛选」可只看该用户订单（清空后点「筛选」恢复全部）。</p>
        <div class="table-wrap list-scroll"><table><thead><tr><th style="width:34px"><input type="checkbox" id="orderCheckAll" title="全选"></th><th>订单号</th><th>用户</th><th>充值金额</th><th>方式</th><th>状态</th><th>交易号</th><th>创建时间</th><th>操作</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9">${empty('暂无订单')}</td></tr>`}</tbody></table></div>
      </div>`;
  }

  async function renderLedger() {
    const rg = state.ledgerRange || { preset: 'all', from: '', to: '' };
    const userQ = state.ledgerUser || '';
    const qs = rangeQuery(rg);
    if (userQ) qs.set('user', userQ);
    qs.set('limit', '400');
    const [d, u] = await Promise.all([api('/api/admin/ledger?' + qs.toString()), api('/api/admin/users?limit=500')]);
    const st = d.stats || {};
    const emails = {};
    (u.users || []).forEach((x) => { emails[x.id] = x.email; });
    const statRow = (label, s, active) => `<tr${active ? ' style="background:rgba(224,170,90,.08)"' : ''}><td>${label}</td><td>${esc(s.consumedText || yuan(0))}</td><td>${esc(s.costText || yuan(0))}</td><td style="color:var(--ok);font-weight:700">${esc(s.profitText || yuan(0))}</td><td>${Number(s.count || 0)}</td></tr>`;
    const periodPart = (st.from || st.to) ? `${esc(st.from || '最早')} ~ ${esc(st.to || '最新')}` : '';
    const rangeLabel = userQ ? `用户「${esc(userQ)}」${periodPart ? ' · ' + periodPart : ''}` : (periodPart ? `当前筛选（${periodPart}）` : '当前显示范围');
    const userLine = userQ ? `；当前仅看用户「${esc(userQ)}」相关流水（匹配 ${Number(st.userMatched || 0)} 个用户，共 ${Number(d.total || 0)} 条）` : '';
    const rows = d.ledger.map((l) => `<tr><td><input type="checkbox" data-ledger-check value="${esc(l.id)}"></td><td class="mono">${esc(l.id)}</td><td class="mono">${esc(l.userId)}${emails[l.userId] ? `<div class="hint" style="margin:0;font-size:11px">${esc(emails[l.userId])}</div>` : ''}</td>
      <td>${esc(l.type)}</td><td style="color:${l.amountFen >= 0 ? 'var(--ok)' : 'var(--danger)'}">${yuan(l.amountFen)}</td>
      <td>${yuan(l.balanceAfterFen)}</td><td>${esc(l.note || l.ref || '')}</td><td>${fmtTime(l.createdAt)}</td>
      <td><button class="btn sm danger" data-action="ledger-delete" data-id="${esc(l.id)}">删除</button></td></tr>`).join('');
    $('#content').innerHTML = `
      <div class="cards">
        <div class="card"><div class="k">用户消费（${rangeLabel}）</div><div class="v">${esc((st.range && st.range.consumedText) || yuan(0))}</div><div class="hint">短信 + 订阅扣费，${Number((st.range && st.range.count) || 0)} 笔</div></div>
        <div class="card"><div class="k">PingMe 原价成本（${rangeLabel}）</div><div class="v">${esc((st.range && st.range.costText) || yuan(0))}</div><div class="hint">按号码原价 × 当前汇率估算</div></div>
        <div class="card"><div class="k">网站收益（${rangeLabel}）</div><div class="v">${esc((st.range && st.range.profitText) || yuan(0))}</div><div class="hint">用户消费 − PingMe 原价成本</div></div>
      </div>
      <div class="panel"><h2>流水明细 <span class="hint" style="margin:0">已删除 ${Number(st.deletedExcluded || 0)} 条（不显示、不计入统计与导出）</span><button class="btn sm" data-action="export-csv">导出对账 CSV</button></h2>
        ${dateFilterBar('ledger', rg, userQ)}
        <p class="hint">日 / 月 / 年 / 总计的 PingMe 原价花费、用户消费与网站收益（已删除记录不计算；PingMe 原价按每条短信/订阅对应号码的首条/后续/月租原价 × 汇率估算，用户消费只统计短信与订阅扣费，收益只按已消费部分计算；用户充值未消费的余额属预收款，不计入网站收益，合计见「用户管理」余额列标题）${userLine}。输入邮箱、昵称或用户ID后点「筛选」可只看该用户流水（清空后点「筛选」恢复全部）。</p>
        <div class="table-wrap" style="margin-bottom:14px"><table><thead><tr><th>周期</th><th>用户消费</th><th>PingMe 原价成本</th><th>网站收益（消费−成本）</th><th>计费笔数</th></tr></thead><tbody>
          ${statRow('今日', st.today || {}, rg.preset === 'today' && !userQ)}
          ${statRow('本月', st.month || {}, rg.preset === 'month' && !userQ)}
          ${statRow('今年', st.year || {}, rg.preset === 'year' && !userQ)}
          ${statRow('总计', st.total || {}, rg.preset === 'all' && !userQ)}
          ${(rg.from || rg.to || userQ) ? statRow(rangeLabel, st.range || {}, true) : ''}
        </tbody></table></div>
        <div class="table-wrap list-scroll"><table><thead><tr><th style="width:34px"><input type="checkbox" id="ledgerCheckAll" title="全选"></th><th>流水号</th><th>用户</th><th>类型</th><th>金额</th><th>余额</th><th>备注</th><th>时间</th><th>操作</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9">${empty('暂无流水')}</td></tr>`}</tbody></table></div>
      </div>`;
  }

  async function renderAudit() {
    const d = await api('/api/admin/audit?limit=400');
    const rows = d.audit.map((a) => `<tr><td>${fmtTime(a.createdAt)}</td><td class="mono">${esc(a.userId || 'system')}</td>
      <td>${esc(a.action)}</td><td>${esc(a.detail)}</td><td>${esc(a.ip)}</td></tr>`).join('');
    $('#content').innerHTML = `
      <div class="panel"><h2>审计日志</h2>
        <div class="table-wrap list-scroll"><table><thead><tr><th>时间</th><th>用户</th><th>动作</th><th>详情</th><th>IP</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="5">${empty('暂无日志')}</td></tr>`}</tbody></table></div>
      </div>`;
  }

  async function loadVisitors() {
    const d = await api('/api/admin/visitors?limit=300&filter=' + encodeURIComponent(state.visitorFilter));
    const st = d.stats || {};
    const stats = $('#visitorStats');
    if (stats) stats.innerHTML = `
      <div class="card"><div class="k">真人访客</div><div class="v">${esc(st.human || 0)}</div><div class="hint">累计 ${esc(st.total || 0)} 条记录</div></div>
      <div class="card"><div class="k">今日真人</div><div class="v">${esc(st.todayHuman || 0)}</div><div class="hint">今日全部 ${esc(st.today || 0)} 条</div></div>
      <div class="card"><div class="k">当前在线</div><div class="v">${esc(st.onlineHuman || 0)}</div><div class="hint">含爬虫 ${esc(st.online || 0)}</div></div>
      <div class="card"><div class="k">爬虫请求</div><div class="v">${esc(st.bots || 0)}</div><div class="hint">今日 ${esc(st.todayBots || 0)} 条</div></div>
      <div class="card"><div class="k">平均停留</div><div class="v small">${fmtDuration(st.avgDurationMs)}</div></div>`;
    const rows = (d.visitors || []).map((v) => {
      const online = !v.leftAt && Date.now() - (v.lastAt || 0) < 60000;
      const page = String(v.page || '/').replace(/^https?:\/\/[^/]+/, '');
      const pages = Array.isArray(v.pages) ? v.pages : [];
      const isBot = Boolean(v.isBot);
      const botName = v.bot || (isBot ? '未知爬虫' : '');
      const osPart = String(v.device || '').replace(/^爬虫\s*·\s*/, '');
      const deviceCell = isBot
        ? `<span class="tag warn">${esc(botName)}</span>${osPart ? `<div class="hint" style="font-size:11px;margin:2px 0 0">${esc(osPart)}</div>` : ''}`
        : esc(v.device || '—');
      const appCell = isBot
        ? `${esc(v.app || '—')} <span class="tag warn" style="margin-left:4px">爬虫</span>${v.source && v.source !== '直接访问' ? `<div class="hint" style="font-size:11px;margin:2px 0 0">来自 ${esc(v.source)}</div>` : ''}`
        : `${esc(v.app || '—')}${v.source && v.source !== '直接访问' ? `<div class="hint" style="font-size:11px;margin:2px 0 0">来自 ${esc(v.source)}</div>` : ''}`;
      return `<tr>
        <td class="mono">${esc(v.ip || '—')}</td>
        <td>${esc(v.region || '未知地区')}</td>
        <td>${fmtTime(v.firstAt)}</td>
        <td>${fmtDuration(v.durationMs)}${online ? ' <span class="tag ok">在线</span>' : ''}</td>
        <td title="${esc(pages.join('\n'))}">${esc(page)}${pages.length > 1 ? ` <span class="hint" style="display:inline">+${pages.length - 1} 页</span>` : ''}</td>
        <td>${appCell}</td>
        <td>${deviceCell}</td>
        <td><button class="btn sm danger" data-action="visitor-delete" data-id="${esc(v.id)}">删除</button></td>
      </tr>`;
    }).join('');
    const tab = state.visitorFilter;
    const filters = [['all', '全部'], ['human', '只看真人访客'], ['bot', '只看爬虫']];
    const filterBar = document.getElementById('visitorFilterBar');
    if (filterBar) filterBar.innerHTML = filters.map(([k, label]) =>
      `<button class="btn sm ${tab === k ? 'primary' : ''}" data-action="visitors-filter" data-filter="${k}">${label}</button>`).join('');
    const wrap = $('#visitorTableWrap');
    if (wrap) wrap.innerHTML = `<table><thead><tr><th>访客 IP</th><th>地区</th><th>访问时间</th><th>停留时间</th><th>访问页面</th><th>来源应用</th><th>设备 / 爬虫来源</th><th>操作</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="8">${empty('暂无符合条件的记录')}</td></tr>`}</tbody></table>`;
    const autoBtn = $('#visitorsAutoBtn');
    if (autoBtn) autoBtn.textContent = '自动刷新：' + (state.autoRefresh ? '开' : '关');
  }

  async function renderVisitors() {
    $('#content').innerHTML = `
      <div class="cards" id="visitorStats"></div>
      <div class="panel"><h2>访客记录
        <span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <button class="btn sm" data-action="visitors-refresh">刷新列表</button>
          <button class="btn sm" id="visitorsAutoBtn" data-action="toggle-auto-refresh">自动刷新：${state.autoRefresh ? '开' : '关'}</button>
        </span></h2>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0" id="visitorFilterBar"></div>
        <div class="hint">按最近活跃倒序；停留时间由页面心跳与离开事件统计，仅记录前台公开页面，不记录后台。爬虫按 UA 与 IP 段识别具体来源，可筛选真人访客；单条记录可独立删除。</div>
        <div class="table-wrap list-scroll" id="visitorTableWrap"><div class="empty">加载中…</div></div>
      </div>`;
    await loadVisitors();
  }

  function syncAutoRefresh() {
    clearInterval(state.autoRefreshTimer);
    state.autoRefreshTimer = null;
    const btn = $('#autoRefreshBtn');
    if (btn) {
      btn.textContent = '自动刷新：' + (state.autoRefresh ? '开' : '关');
      btn.classList.toggle('primary', state.autoRefresh);
    }
    const autoBtn = $('#visitorsAutoBtn');
    if (autoBtn) autoBtn.textContent = '自动刷新：' + (state.autoRefresh ? '开' : '关');
    if (state.autoRefresh && state.authed) {
      state.autoRefreshTimer = setInterval(() => {
        if (state.section === 'visitors' && $('#visitorTableWrap')) loadVisitors().catch(() => {});
        else render().catch(() => {});
      }, state.autoRefreshMs);
    }
  }
  function toggleAutoRefresh() {
    state.autoRefresh = !state.autoRefresh;
    syncAutoRefresh();
    toast(state.autoRefresh ? `已开启自动刷新（每 ${Math.round(state.autoRefreshMs / 1000)} 秒）` : '已关闭自动刷新', 'good');
  }

  async function renderSettings() {
    const c = await api('/api/admin/config');
    const s = c.settings;
    const f = (key, label, hint) => `<div class="field"><label>${label}</label><input type="number" min="0" step="1" id="set_${key}" value="${Number(s[key] || 0)}"><div class="hint">${hint}</div></div>`;
    // 金额类字段后台统一按「元」填写与展示（保存时换算为分存库）
    const y = (key, label, hint) => `<div class="field"><label>${label}</label><input type="number" min="0" step="0.01" id="set_${key}" value="${(Number(s[key] || 0) / 100).toFixed(2)}"><div class="hint">${hint}</div></div>`;
    const r = (key, label, hint) => `<div class="field"><label>${label}</label><input type="number" min="0.01" step="0.0001" id="set_${key}" value="${Number(s[key] || 0)}"><div class="hint">${hint}</div></div>`;
    $('#content').innerHTML = `
      <div class="panel"><h2>资费与额度</h2>
        <div class="grid2">
          ${r('usdRate', '美元汇率（1 美元 = ? 元）', 'PingMe 原价为美元，按此汇率换算成人民币；默认 7.20，可随时调整')}
          ${y('priceSub', '订阅月租加价（元）', '最终月租 = PingMe 月租原价 × 汇率 + 此加价；例如 $0.50×7.20+5.00 = ¥8.60/月')}
          ${y('priceSms', '每条短信加价（元）', '最终每条 = PingMe 短信原价 × 汇率 + 此加价；例如 $0.10×7.20+0.80 = ¥1.52/条')}
          ${f('quotaDailyLock', '每日获取号码上限', '0 表示不限制；获取号码免费，此项用于防止刷号')}
          ${f('quotaMaxNumbers', '同时持有号码上限', '0 表示不限制；同项目重新获取会替换旧号码')}
          ${y('arrearsLimit', '欠费阈值（元）', '余额低于该值视为欠费停用')}
        </div>
        <div class="toolbar"><button class="btn primary" data-action="save-settings">保存设置</button></div>
        <p class="hint">收费公式：站内售价 = PingMe 原价（美元 × 汇率）+ 这里填写的加价（元）。PingMe 原价按每个号码自动读取（短信费率 codeRate 与订阅月租 subRent），不同平台原价不同则售价随之不同；若上游暂未返回某号码的原价，先按 $0.10/条、$0.50/月 估算，等待下次读取后自动修正。金额按「元」填写，支持两位小数。获取号码固定免费；短信按条按号码计费；余额低于该号码一条短信费用时，只返回打码号码（如 +1 ******2836），完整号码和短信内容不会下发到前端。修改后立即对新扣费生效。PingMe 平台原价由系统每天 04:00（北京时间）按国家轮换同步到数据库（后台「平台原价」可查看、搜索、管理开放国家并手动同步），前台报价与计费优先读取库里的原价，加价规则不变。</p>
      </div>`;
  }

  function pricesStatusHtml(d) {
    const st = d.status || {};
    const pr = st.progress || {};
    const last = st.last || {};
    const nextText = st.nextAt ? fmtTime(st.nextAt) : '—';
    const ruleText = st.rule || '每天 04:00（北京时间）检查，按国家轮换更新（每个国家约 7 天一次）';
    const maxRun = Number(st.maxCountriesPerRun || 4);
    if (st.disabled) return '<span class="tag bad">已禁用</span> 自动同步已通过环境变量 JM_PRICE_SYNC_DISABLED 关闭，手动点击「立即同步」仍可用。';
    let html = '';
    if (st.running) {
      if (pr.stage === 'remote') {
        html = `<span class="tag warn">同步中</span> 另一个服务实例正在同步平台原价（共享数据库），完成后会自动刷新。<br><span class="hint" style="margin:0;display:inline-block">下次自动检查：${esc(nextText)}</span>`;
      } else {
        const pct = Math.max(0, Math.min(100, Number(pr.percent || 0)));
        const stageText = pr.stage === 'fetch_apps' ? '正在读取 PingMe 平台列表' : '正在逐个读取 PingMe 官网资费（只查价，不锁号）';
        const cs = Array.isArray(pr.countries) && pr.countries.length ? '本轮国家：' + pr.countries.join('/') + ' · ' : '';
        html = `<span class="tag warn">同步中 ${pct}%</span> ${esc(cs)}已完成 ${Number(pr.done || 0)} / ${Number(pr.total || 0)} 个「平台×国家」组合 · 收录 ${Number(pr.saved || 0)} · 调价 ${Number(pr.changed || 0)} · 暂无可售 ${Number(pr.empty || 0)} · 已合并 ${Number(pr.merged || 0)} · 失败 ${Number(pr.failed || 0)}${pr.currentApp ? ' · 当前：<span class="mono">' + esc(pr.currentApp) + '</span>' : ''}<br><span class="hint" style="margin:0;display:inline-block">${stageText}；${esc(ruleText)}；下次自动检查：${esc(nextText)}</span>`;
      }
    } else if (!last.lastAt) {
      html = `<span class="tag warn">尚未同步</span> 服务启动或下次自动检查（${esc(nextText)}）时按国家轮换执行；规则：${esc(ruleText)}（每轮最多 ${maxRun} 国）。`;
    } else {
      const kind = last.lastStatus === 'ok' ? 'ok' : last.lastStatus === 'partial' ? 'warn' : 'bad';
      const label = last.lastStatus === 'ok' ? '上次成功' : last.lastStatus === 'partial' ? '上次部分成功' : '上次失败';
      const total = Number(last.total || 0);
      const empty = Number(last.empty || 0);
      const merged = Number(last.merged || 0);
      const covered = Number(last.saved || 0) + empty + merged + Number(last.failed || 0);
      const doneCountries = Array.isArray(last.countries) && last.countries.length ? '本轮国家 ' + last.countries.join('/') + ' · ' : '';
      const coverage = total && covered >= total
        ? `已覆盖${doneCountries} ${total} 个「平台×国家」组合（暂无可售＝PingMe 官网该组合暂无可用号码，已合并＝PingMe 已将该平台并入其他条目，均非同步遗漏）。`
        : (doneCountries + (total ? `本轮覆盖 ${covered} / ${total} 个「平台×国家」组合。` : ''));
      html = `<span class="tag ${kind}">${label}</span> 上次同步：${fmtTime(last.lastAt)} · 耗时 ${Math.max(1, Math.round((Number(last.durationMs) || 0) / 1000))} 秒 · 收录 ${Number(last.saved || 0)} 条 · 调价 ${Number(last.changed || 0)} 条 · 暂无可售 ${empty} 条 · 已合并 ${merged} 条 · 失败 ${Number(last.failed || 0)} 条<br><span class="hint" style="margin:0;display:inline-block">${coverage ? esc(coverage) + '<br>' : ''}下次自动检查：${esc(nextText)}（${esc(ruleText)}，每轮最多 ${maxRun} 国）${last.lastError ? '　上次错误：' + esc(last.lastError) : ''}</span>`;
    }
    const by = st.byCountry || {};
    const keys = Object.keys(by).filter((cc) => by[cc] && Number(by[cc].lastAt)).sort((a, b) => Number(by[b].lastAt) - Number(by[a].lastAt));
    if (keys.length) {
      const rows = keys.map((cc) => {
        const c = by[cc];
        const k = c.lastStatus === 'ok' ? 'ok' : c.lastStatus === 'partial' ? 'warn' : 'bad';
        const lb = c.lastStatus === 'ok' ? '成功' : c.lastStatus === 'partial' ? '部分成功' : '失败';
        return `<tr><td><b>${esc(cc)}</b>${c.legacy ? ' <span class="hint">旧记录</span>' : ''}</td><td>${fmtTime(c.lastAt)}</td><td><span class="tag ${k}">${lb}</span></td><td>${Number(c.saved || 0)}</td><td>${Number(c.changed || 0)}</td><td>${Number(c.empty || 0)}</td><td>${Number(c.failed || 0)}${c.error ? '<div class="hint" style="margin:0">' + esc(String(c.error).slice(0, 160)) + '</div>' : ''}</td></tr>`;
      }).join('');
      html += `<details style="margin-top:8px"><summary class="hint" style="cursor:pointer;display:inline-block">各国最近同步（${keys.length} 个国家/地区；越久未更新的会优先轮换）</summary><div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>国家/地区</th><th>最近同步</th><th>结果</th><th>收录</th><th>调价</th><th>暂无可售</th><th>失败</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
    }
    return html;
  }

  function priceChangeHtml(c) {
    const labels = { firstUsd: '首条短信', smsUsd: '后续每条', subUsd: '订阅月租', oneTimeMinUsd: '一次性最低', oneTimeMaxUsd: '一次性最高' };
    const parts = (c.fields || []).map((f) => `${labels[f] || f}: ${usdText(c.prev && c.prev[f])} → ${usdText(c.next && c.next[f])}`).join('；');
    return `<tr><td>${fmtTime(c.at)}</td><td><b>${esc(c.name || c.app)}</b> <span class="mono" style="color:var(--muted)">${esc(c.app)}</span></td><td>${esc(c.countryCode)}</td><td>${esc(parts)}</td></tr>`;
  }

  function schedulePricesPoll() {
    clearTimeout(state.pricesPollTimer);
    state.pricesPollTimer = setTimeout(async () => {
      if (state.section !== 'prices') return;
      try {
        const s = await api('/api/admin/prices/status');
        if (state.section !== 'prices') return;
        if (s.running) {
          const el = $('#pricesStatus');
          if (el) el.innerHTML = pricesStatusHtml({ status: s });
          const btn = document.querySelector('[data-action="prices-sync"]');
          if (btn) { btn.disabled = true; btn.textContent = '同步中…'; }
          schedulePricesPoll();
        } else {
          render();
        }
      } catch (err) {
        schedulePricesPoll();
      }
    }, 2500);
  }

  function countriesPanelHtml(cd, d) {
    const open = (cd && cd.openCountries) || [];
    const list = (cd && cd.countries) || [];
    const maxRun = (cd && cd.maxCountriesPerRun) || 4;
    const chips = list.map((c) => {
      const titleBase = `价格行数 ${c.priceRows || 0}（月度 ${c.monthly || 0} · 一次性 ${c.oneTime || 0}）` +
        (c.lastAt ? ` · 最近同步 ${fmtTime(c.lastAt)}` : ' · 尚未同步') +
        (c.error ? ` · 错误：${String(c.error).slice(0, 80)}` : '');
      if (c.locked) {
        return `<span class="tag ok" title="${esc(titleBase)}">${esc(c.code)} ${esc(c.name)} · API 常开 · ${Number(c.priceRows || 0)}</span>`;
      }
      return `<button class="btn sm${c.enabled ? ' primary' : ''}" type="button" data-action="country-toggle" data-code="${esc(c.code)}" data-enabled="${c.enabled ? '1' : '0'}" title="${esc((c.enabled ? '点击关闭：' : '点击开放并同步价格：') + titleBase)}">${esc(c.code)} ${esc(c.name)} ${c.enabled ? '✓' : '+'}${Number(c.priceRows || 0) ? ' · ' + Number(c.priceRows || 0) : ''}</button>`;
    }).join('');
    return `
      <div class="panel">
        <h2>国家 / 地区开放管理 <span class="hint" style="margin:0">网页端通道已开放 <b>${open.length}</b> 个（另有 US / GB 走官方 API 常开）</span></h2>
        <p class="hint">US / GB 走 PingMe 官方第三方 API（始终开放）；其他国家/地区走后台已登录的 PingMe 网页端接口（取号 / 订阅 / 取消 / 恢复 / 短信补拉）。开放的国家会出现在前台「国家 / 地区」下拉框中，并纳入价格库同步。列表来自 PingMe 网页端官网（当前 ${list.length} 个国家/地区）；「一键开放全部」会把官网可查到的国家全部开放，并按「每轮最多 ${maxRun} 国」分批自动补齐价格库（每天 04:00 继续轮换，越久未同步的优先）。</p>
        <div class="toolbar">
          <button class="btn sm primary" type="button" data-action="countries-enable-all">一键开放全部可查国家</button>
          <button class="btn sm" type="button" data-action="countries-reset">恢复默认（AU/CA/HK/JP）</button>
          <button class="btn sm" type="button" data-action="countries-refresh">刷新官网国家列表</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">${chips || '<span class="hint">暂无国家列表，请点击「刷新官网国家列表」或确认 PingMe 网页端已登录</span>'}</div>
      </div>`;
  }

  async function renderPrices() {
    const limit = 120;
    const q = state.pricesQuery || '';
    const page = Math.max(0, state.pricesPage || 0);
    const cc = state.pricesCountry || '';
    const [d, cd] = await Promise.all([
      api('/api/admin/prices?limit=' + limit + '&offset=' + (page * limit) + '&q=' + encodeURIComponent(q) + (state.pricesChangedOnly ? '&changedOnly=1' : '') + (cc ? '&country=' + encodeURIComponent(cc) : '')),
      api('/api/admin/countries').catch(() => null)
    ]);
    state.pricesStatus = d;
    state.countriesData = cd;
    const st = d.status || {};
    const maxPage = Math.max(0, Math.ceil(d.total / limit) - 1);
    if (page > maxPage) { state.pricesPage = maxPage; return renderPrices(); }
    const countryOpts = '<option value="">全部已开放国家/地区</option>' + (d.countries || []).map((c) => `<option value="${esc(c.code)}"${cc === c.code ? ' selected' : ''}>${esc(c.code)} ${esc(c.name)}（${Number(c.count || 0)} 条${c.channel === 'web' ? ' · 网页端' : ' · API'}）</option>`).join('');
    const appNotes = d.appNotes || {};
    const rows = d.items.map((r) => {
      const note = appNotes[String(r.app || '').toLowerCase()] || '';
      const rawCell = `<div>首条 ${usdText(r.firstUsd)}${r.oneTimeMinUsd !== null && r.oneTimeMinUsd !== undefined ? '　一次性 ' + usdText(r.oneTimeMinUsd) + (r.oneTimeMaxUsd !== null && r.oneTimeMaxUsd !== undefined && r.oneTimeMaxUsd !== r.oneTimeMinUsd ? '~' + usdText(r.oneTimeMaxUsd) : '') : ''}</div><div>后续 ${usdText(r.smsUsd)}/条 · 月租 ${usdText(r.subUsd)}/月</div>`;
      const priceCell = `<div>首条 <b>${r.firstSmsText ? esc(r.firstSmsText) : '—'}</b>${r.oneTimeMinText ? '　一次性 <b>' + esc(r.oneTimeMinText) + (r.oneTimeMaxText && r.oneTimeMaxText !== r.oneTimeMinText ? '~' + esc(r.oneTimeMaxText) : '') + '</b>' : ''}</div><div>后续 ${r.smsText ? esc(r.smsText) + '/条' : '—'} · 月租 ${r.subText ? esc(r.subText) + '/月' : '—'}</div>`;
      const changed = Number(r.changedCount || 0) > 0;
      const changeCell = changed ? tag('调价 ' + r.changedCount + ' 次', 'warn') + `<div class="hint" style="margin:2px 0 0">${fmtTime(r.lastChangedAt)}</div>` : '—';
      const isHidden = !!r.hidden;
      const visCell = (isHidden ? tag('已隐藏', 'bad') : tag('显示中', 'ok')) +
        ` <button class="btn sm" type="button" data-action="price-toggle-hidden" data-app="${esc(r.app)}" data-hidden="${isHidden ? '1' : '0'}">${isHidden ? '启用' : '隐藏'}</button>`;
      const noteCell = (note ? `<div class="app-note-preview" title="${esc(note)}">${esc(note)}</div>` : '') +
        `<div style="margin-top:5px"><button class="btn sm" type="button" data-action="price-edit-note" data-app="${esc(r.app)}" data-name="${esc(r.name || r.app)}">${note ? '编辑备注' : '添加备注'}</button></div>`;
      return `<tr>
        <td><b>${esc(r.name || r.app)}</b><div class="mono" style="color:var(--muted)">${esc(r.app)}</div>${noteCell}</td>
        <td>${visCell}</td>
        <td>${esc(r.countryCode)}</td>
        <td>${rawCell}</td>
        <td>${priceCell}</td>
        <td>${changeCell}</td>
        <td>${fmtTime(r.syncedAt)}</td>
      </tr>`;
    }).join('');
    const changeRows = (d.changes || []).map(priceChangeHtml).join('');
    const syncScope = cc ? cc : '';
    $('#content').innerHTML = `
      ${countriesPanelHtml(cd, d)}
      <div class="panel">
        <h2>同步状态 <button class="btn primary sm" data-action="prices-sync" ${st.running || st.disabled ? 'disabled' : ''}>${st.running ? '同步中…' : (syncScope ? '立即同步 ' + esc(syncScope) : '立即同步')}</button></h2>
        <div id="pricesStatus">${pricesStatusHtml(d)}</div>
        <p class="hint">价格来源：PingMe 官网资费接口（与官网选定项目后显示的价格一致），仅查询价格，不锁号、不扣 PingMe 余额。系统每天 04:00（北京时间）检查并按国家轮换更新（每次最多 ${Number(st.maxCountriesPerRun || 4)} 个国家/地区，越久未同步的优先，每个国家约 7 天同步一次）；US/GB 走官方 API，其他国家走网页端同一官网资费接口。数据库已有价格时，前台「获取号码前资费预览」和号码计费直接读取库里的价格，未收录或同步失败时才实时回查官网。站内售价仍按「PingMe 原价 × 美元汇率 + 后台加价」实时计算（当前汇率 ${esc(d.settings.usdRate)}，短信加价 ${yuan(d.settings.priceSms)}，月租加价 ${yuan(d.settings.priceSub)}，可在「资费与额度」修改，加价规则不变）。</p>
      </div>
      <div class="panel">
        <h2>平台原价库 <span class="hint" style="margin:0">共 ${d.allCount} 条 · ${d.apps} 个平台${d.hiddenCount ? ' · 已隐藏 ' + d.hiddenCount + ' 个平台' : ''} · 当前筛选 ${d.total} 条${cc ? '（' + esc(cc) + '）' : ''}</span></h2>
        <div class="toolbar">
          <input id="pricesQuery" placeholder="搜索平台名称或 app 标识，如 paypal / 贝宝" value="${esc(q)}" style="width:260px">
          <select id="pricesCountryFilter" title="按国家/地区筛选">${countryOpts}</select>
          <button class="btn sm" data-action="prices-search">搜索</button>
          ${q ? '<button class="btn sm" data-action="prices-clear">清空</button>' : ''}
          <button class="btn sm ${state.pricesChangedOnly ? 'primary' : ''}" data-action="prices-toggle-changed">只看调过价的</button>
          ${cc ? '<button class="btn sm" data-action="prices-country-clear">清除国家筛选</button>' : ''}
        </div>
        <p class="hint">「隐藏」按平台生效（该平台所有国家行一起隐藏）：隐藏后，前台「项目列表」搜索不到该平台，也不能新取号（直接调接口同样会被拒绝）；已有号码仍可正常查看短信、取消/恢复。每个平台都有独立的「隐藏 / 启用」按钮，随时可恢复显示。每个平台还可点「添加备注 / 编辑备注」填写说明——按平台生效（同一平台所有国家行共用），前台用户选中该平台后，说明会显示在「国家 / 地区」选择框下方。一次性号码（仅部分国家/平台有）每条短信按该区间最高价计费（保守不亏），不可订阅。</p>
        <div class="table-wrap"><table><thead><tr><th>平台</th><th>前端显示</th><th>国家</th><th>PingMe 原价（美元）</th><th>站内售价（原价×汇率+加价）</th><th>调价标记</th><th>最近同步</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7">${empty(q || cc || state.pricesChangedOnly ? '没有匹配的平台价格' : '暂无平台价格，点击上方「立即同步」或等待自动同步')}</td></tr>`}</tbody></table></div>
        <div class="toolbar" style="margin-top:10px;justify-content:space-between">
          <span class="hint" style="margin:0">第 ${page + 1} / ${maxPage + 1} 页</span>
          <span>
            <button class="btn sm" data-action="prices-prev" ${page <= 0 ? 'disabled' : ''}>上一页</button>
            <button class="btn sm" data-action="prices-next" ${page >= maxPage ? 'disabled' : ''}>下一页</button>
          </span>
        </div>
      </div>
      <div class="panel">
        <h2>最近调价记录 <span class="hint" style="margin:0">同步时与上次价格对比，发现变化自动记录（最多保留 600 条）</span></h2>
        <div class="table-wrap"><table><thead><tr><th>发现时间</th><th>平台</th><th>国家</th><th>变化</th></tr></thead>
        <tbody>${changeRows || `<tr><td colspan="4">${empty('暂无调价记录')}</td></tr>`}</tbody></table></div>
      </div>`;
    if (st.running) schedulePricesPoll();
  }

  function pingmeCallbackHtml(pb, pingme, webPoll) {
    if (!pb) return '';
    const outcomeText = {
      stored: '已入库并匹配到用户号码',
      stored_unmatched: '已入库但未匹配到用户号码',
      duplicate: '重复回调（已忽略）',
      rejected_token: '回调口令（token）不匹配，已拒绝',
      ignored_user: 'userId 不一致',
      empty: '回调内容缺少必要字段'
    };
    const lastOutcome = outcomeText[pb.lastOutcome] || pb.lastOutcome || '';
    const preview = pb.lastPreview || null;
    const hasAny = Number(pb.total || 0) > 0;
    return `
      <div class="panel"><h2>PingMe 短信回调 ${pingme && pingme.configured ? (hasAny ? tag('已收到回调', 'ok') : tag('从未收到回调', 'bad')) : tag('PingMe 未配置', 'bad')}</h2>
        <p class="hint">用户端显示验证码短信的主通道是 PingMe 主动 POST 推送到下面这个地址；官方 API 不提供拉取短信接口，但本站已用后台的 PingMe 网页端登录态开通<b>网页端短信补拉兜底</b>（定时调用网页端 <code>/web/getCodeSmsList</code>，回调失效/漏推时也能入库并扣费）。<br>
        仍建议登录 PingMe 网页端账户 → <b>API 管理栏</b>，把「回调 URL」填成下面这个地址（必须支持 POST，无需登录即可访问），让短信即时到达；如回调状态显示「口令（token）不匹配」，说明 PingMe 后台填的 URL 与这里不一致，请重新完整复制填写。</p>
        <div class="field"><label for="pmCallbackUrl">PingMe 后台应填写的回调 URL</label>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <input id="pmCallbackUrl" readonly style="flex:1;min-width:260px;font-size:12px" value="${esc(pb.url || '')}">
            <button class="btn sm" data-action="copy-pingme-callback">复制地址</button>
            <button class="btn sm" data-action="refresh-pingme-callback">刷新回调状态</button>
          </div>
          <div class="hint">${pb.tokenSet ? '当前已启用回调口令（URL 末尾含 ?token=…），请完整复制整段 URL 填写；' : '当前未启用回调口令，直接填写上面的地址即可；'}${pb.pingmeConfigured ? '' : ' 服务端 PINGME_APP_KEY / PINGME_USER_ID 尚未配置完整。'}</div></div>
        <p class="hint">回调统计：累计收到 <b>${Number(pb.total || 0)}</b> 次（已入库 ${Number(pb.stored || 0)}、重复 ${Number(pb.duplicates || 0)}、未匹配号码 ${Number(pb.unmatched || 0)}、口令错误 ${Number(pb.rejected || 0)}、缺少字段 ${Number(pb.empty || 0)}）　最近收到：<b>${pb.lastAt ? fmtTime(pb.lastAt) : '从未收到'}</b></p>
        ${preview ? `<p class="hint">最近一次回调：${fmtTime(pb.lastAt)}　收信号码 <b>${esc(preview.to || '—')}</b>　项目 ${esc(preview.app || '—')}　来源 ${esc(preview.from || '—')}　用户归属匹配：${preview.ownerMatched ? '是' : '否'}${preview.userIdMismatch ? '（userId 写法与本地配置不一致，已兼容继续处理）' : ''}<br>
        内容：${esc(String(preview.text || '').slice(0, 100))}${preview.text && String(preview.text).length > 100 ? '…' : ''}<br>
        结果：${esc(lastOutcome)}${pb.lastNote ? '（' + esc(pb.lastNote) + '）' : ''}${pb.lastIp ? '　来源 IP：' + esc(pb.lastIp) : ''}</p>` : ''}
        ${hasAny ? '' : '<p class="hint" style="color:var(--bad,#e07a6a)">提示：这里「从未收到」表示 PingMe 服务器没有请求过本站回调地址（不是用户端显示问题），请先到 PingMe 网页端账户的 API 管理栏填写并保存上面的回调 URL；保存后可让用户重新发一条验证码，再点「刷新回调状态」确认。</p>'}
        ${webPoll ? `<p class="hint" style="margin-top:8px">网页端短信补拉兜底：${webPoll.enabled
          ? (webPoll.running ? tag('拉取中', 'warn') : tag('已启用', 'ok')) + ' 每 ' + Math.round(Number(webPoll.intervalMs || 0) / 1000) + ' 秒检查一次活跃号码' +
            (webPoll.lastAt ? '　最近一次：' + fmtTime(webPoll.lastAt) + '，检查 ' + Number(webPoll.lastChecked || 0) + ' 个号码，补入 ' + Number(webPoll.lastNew || 0) + ' 条' + (webPoll.lastError ? '　异常：' + esc(webPoll.lastError) : '') : '　尚未执行首次拉取')
          : '已禁用（环境变量 PINGME_WEB_SMS_POLL_MS=0）'}
          <button class="btn sm" type="button" data-action="pingme-web-poll-now">立即拉取一次</button></p>` : ''}
      </div>`;
  }

  function pingmeWebHtml(pw) {
    const sw = state.pingmeWeb || {};
    if (pw && pw.configured) {
      const check = String(pw.lastCheckStatus || (pw.lastCheckOk === true ? 'ok' : (pw.lastCheckOk === false ? 'invalid' : '')));
      const invalid = check === 'invalid';
      const warn = check === 'error';
      const headTag = invalid ? tag('登录已失效，请重新登录', 'bad') : (warn ? tag('检测异常', 'bad') : tag('已登录', 'ok'));
      const checkText = invalid
        ? `<b style="color:var(--bad,#e07a6a)">已失效</b>${pw.lastError ? '（' + esc(pw.lastError) + '）' : ''}，请点击「重新登录」用 PingMe 主账号重新登录`
        : (warn
          ? `<b style="color:var(--bad,#e07a6a)">异常</b>${pw.lastError ? '（' + esc(pw.lastError) + '）' : ''}，服务端会自动重试；也可点击「立即检测登录状态」手动复查`
          : (pw.lastCheckAt ? '<b style="color:var(--good,#5fb87a)">正常</b>' : '尚未检测'));
      return `<div class="panel"><h2>PingMe 网页端登录（恢复号码） ${headTag}</h2>
        <p class="hint">已登录账号：<b>${esc(pw.email || '—')}</b><br>
        登录 / 最近一次续期：<b>${pw.updatedAt ? fmtTime(pw.updatedAt) : '—'}</b>　Token 签发：<b>${pw.tokenIssuedAt ? fmtTime(pw.tokenIssuedAt) : '—'}</b>　预计有效期至：<b>${pw.tokenExpiresAt ? fmtTime(pw.tokenExpiresAt) : '—'}</b><br>
        最近检测：<b>${pw.lastCheckAt ? fmtTime(pw.lastCheckAt) + ' ' : ''}</b>${checkText}<br>
        服务端每 6 小时自动调用 <code>/web/refreshToken</code> 保活续期（重启服务后 1 分钟也会检查一次），恢复时若遇登录失效还会自动续期重试一次；正常情况下无需重新登录。<br>
        用户在「订阅记录」点「恢复号码」时，服务端调用 PingMe 网页端恢复接口 <code>/web/reSubVerificationCodePhone</code>（与网页端手动点恢复完全一致）。</p>
        <div class="toolbar">
          <button class="btn primary" data-action="pingme-web-check">立即检测登录状态</button>
          <button class="btn sm" data-action="pingme-web-relogin">重新登录</button>
          <button class="btn sm" data-action="pingme-web-logout">退出 PingMe 网页登录</button>
        </div>
        <p class="hint">「立即检测登录状态」会调用续期接口实测当前登录态：有效则顺带刷新 token；失效或异常会如实显示原因。退出/重新登录后恢复号码只会回退用第三方 lockNumber（对已被上游释放的号码会失败，提示「该号码已过期或无法恢复」）。</p>
        <div style="margin-top:14px;padding-top:12px;border-top:1px dashed rgba(255,255,255,.14)">
          <h3>网页端安全验证（取号提示「请输入图形验证码以进行下一步操作」时使用）</h3>
          <p class="hint">PingMe 网页端在短时间内取号过于频繁会触发风控（retcode 100010），要求完成图形验证码。<br>用户端取号遇到时会自动弹出图形验证码，用户自己输入即可继续，无需管理员在线；本面板作为备用：点「获取/刷新验证码」→ 输入图片中字符 → 点「提交安全验证」，通过后用户即可继续取号，无需重新登录。</p>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <input id="pwRiskCaptcha" style="flex:1;min-width:140px" autocomplete="off" placeholder="输入图片中的字符">
            <button class="btn sm" type="button" data-action="pingme-web-risk-captcha">获取/刷新验证码</button>
            <button class="btn primary" type="button" data-action="pingme-web-risk-confirm">提交安全验证</button>
          </div>
          <div style="margin-top:8px">${sw.riskSvg
            ? `<span data-action="pingme-web-risk-captcha" title="点击刷新" style="cursor:pointer;border:1px solid #3a3a3a;border-radius:6px;background:#f5f5f5;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;height:48px;min-width:120px">${sw.riskSvg}</span>`
            : `<span data-action="pingme-web-risk-captcha" title="点击获取" style="cursor:pointer;border:1px dashed #555;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;height:48px;min-width:120px;padding:0 10px;font-size:12px;color:#9aa">点击获取安全验证图片</span>`}</div>
        </div>
      </div>`;
    }
    const captchaBox = sw.svg
      ? `<span data-action="pingme-web-captcha" title="点击刷新" style="cursor:pointer;border:1px solid #3a3a3a;border-radius:6px;background:#f5f5f5;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;height:48px;min-width:120px">${sw.svg}</span>`
      : `<span data-action="pingme-web-captcha" title="点击获取" style="cursor:pointer;border:1px dashed #555;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;height:48px;min-width:120px;font-size:12px;color:#9aa">点击获取图形验证码</span>`;
    return `<div class="panel"><h2>PingMe 网页端登录（用于恢复号码） ${tag('未登录', 'bad')}</h2>
      <p class="hint">PingMe 官方第三方 API 只有「取消订阅 unSubNumber」，<b>没有开放「恢复号码」接口</b>；网页端「恢复」走的是内部接口 <code>/web/reSubVerificationCodePhone</code>，需要网页登录态。<br>
      用 PingMe 主账号在下方登录一次（图形验证码 + 邮箱 4 位验证码），本站「恢复号码」就会同步调用网页端恢复接口并自动续期 token，<b>用户无需自己去 PingMe 网页端</b>。<br>
      token 仅保存在服务端数据库（jm_settings.pingmeWeb），不会下发到任何前台页面。</p>
      <div class="grid2">
        <div class="field"><label for="pwEmail">PingMe 账号邮箱</label><input id="pwEmail" type="email" style="width:100%" placeholder="登录 messages.pingmeapp.net 使用的邮箱" value="${esc(sw.email || '')}"></div>
        <div class="field"><label for="pwCaptcha">图形验证码</label>
          <div style="display:flex;gap:8px;align-items:center">
            <input id="pwCaptcha" style="flex:1;min-width:90px" placeholder="输入右侧字符">
            ${captchaBox}
          </div>
        </div>
      </div>
      <div class="toolbar"><button class="btn primary" data-action="pingme-web-send-code">获取邮箱验证码</button></div>
      <div class="grid2" style="margin-top:6px">
        <div class="field"><label for="pwCode">邮箱验证码（4 位）</label><input id="pwCode" maxlength="4" inputmode="numeric" style="width:100%" placeholder="查看 PingMe 账号邮箱收件箱"></div>
      </div>
      <div class="toolbar"><button class="btn primary" data-action="pingme-web-login">登录并接入网页恢复</button></div>
    </div>`;
  }

  async function renderChannels() {
    const c = await api('/api/admin/config');
    const ready = (ok) => ok ? tag('可用', 'ok') : tag('不可用', 'bad');
    $('#content').innerHTML = `
      ${pingmeWebHtml(c.pingmeWeb)}
      ${pingmeCallbackHtml(c.pingmeCallback, c.pingme, c.pingmeWebPoll)}
      <div class="panel"><h2>验证码邮件 ${ready(c.mail.ready)}</h2>
        <p class="hint">当前通道：<b>${esc(c.mail.driver)}</b>　发件人：<b>${esc(c.mail.from)}</b>　配置来源：${c.mail.source === 'database' ? '后台数据库（jm_settings）' : '环境变量 .env'}<br>
        ${c.mail.driver === 'console'
          ? '开发模式：验证码打印在服务终端，不会真的发到邮箱。正式上线请在下方切换为 SMTP / Resend 并保存。'
          : (c.mail.driver === 'smtp' ? `SMTP：${esc(c.mail.smtpHost || '未填写')}:${esc(String(c.mail.smtpPort || ''))}${c.mail.smtpSecure ? ' (SSL)' : ' (STARTTLS)'}，账号 ${esc(c.mail.smtpUser || '未填写')}，密码${c.mail.hasSmtpPass ? '已保存' : '未填写'}`
            : c.mail.driver === 'resend'
              ? `Resend：API Key ${c.mail.hasResendApiKey ? '已保存' : '未填写'}，发件人应使用 Resend 已验证域名邮箱（在 resend.com → Domains 验证）；当前发件人 ${esc(c.mail.from || '')}`
              : `Webhook：${c.mail.webhookConfigured ? esc(c.mail.webhookUrl) : '未填写地址'}${c.mail.hasWebhookToken ? '，Token 已保存' : ''}`)}
        </p>
        <h3>邮件通道配置（保存后写入数据库，实时生效，无需重启）</h3>
        <div class="grid2">
          <div class="field"><label for="mlDriver">发送通道</label>
            <select id="mlDriver" style="width:100%">
              <option value="console" ${c.mail.driver === 'console' ? 'selected' : ''}>控制台输出（开发测试，不真实发信）</option>
              <option value="resend" ${c.mail.driver === 'resend' ? 'selected' : ''}>Resend（推荐，Gmail 等海外邮箱送达稳定）</option>
              <option value="smtp" ${c.mail.driver === 'smtp' ? 'selected' : ''}>SMTP 邮箱（QQ/163/企业邮箱，Gmail 易被拒收）</option>
              <option value="webhook" ${c.mail.driver === 'webhook' ? 'selected' : ''}>Webhook（自建发信服务）</option>
            </select></div>
          <div class="field"><label for="mlFrom">发件人</label>
            <input id="mlFrom" style="width:100%" value="${esc(c.mail.from || '')}" placeholder="${c.mail.driver === 'resend' ? 'JM &lt;no-reply@911f.top&gt;（需先在 Resend 验证域名）' : 'JM &lt;SMTP账号邮箱&gt;'}">
            <div class="hint" style="margin-top:4px">Resend 通道必须用 Resend 已验证域名的发件人（如 JM &lt;no-reply@911f.top&gt;）；SMTP 通道 QQ/163 要求发件人地址与 SMTP 账号一致。留空则 SMTP 自动使用账号。</div></div>
        </div>
        <h3>SMTP 设置（通道选择 SMTP 时生效）</h3>
        <div class="grid2">
          <div class="field"><label for="mlHost">SMTP 服务器</label><input id="mlHost" style="width:100%" value="${esc(c.mail.smtpHost || '')}" placeholder="smtp.qq.com"></div>
          <div class="field"><label for="mlPort">端口</label><input id="mlPort" type="number" min="1" max="65535" value="${Number(c.mail.smtpPort || 587)}" placeholder="587"></div>
          <div class="field"><label for="mlSecure">加密方式</label>
            <select id="mlSecure" style="width:100%">
              <option value="0" ${c.mail.smtpSecure ? '' : 'selected'}>STARTTLS（常用端口 587）</option>
              <option value="1" ${c.mail.smtpSecure ? 'selected' : ''}>SSL/TLS 直连（常用端口 465）</option>
            </select></div>
          <div class="field"><label for="mlUser">SMTP 账号</label><input id="mlUser" style="width:100%" value="${esc(c.mail.smtpUser || '')}" placeholder="你的邮箱地址"></div>
          <div class="field"><label for="mlPass">SMTP 密码 / 授权码 ${c.mail.smtpPassFromDb ? tag('已存数据库', 'ok') : (c.mail.hasSmtpPass ? tag('来自 .env', 'ok') : '')}</label>
            <input id="mlPass" type="password" autocomplete="new-password" style="width:100%" placeholder="${c.mail.hasSmtpPass ? '已保存，留空表示不修改' : '邮箱授权码（QQ/163 不是登录密码）'}">
            ${c.mail.smtpPassFromDb ? '<label style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="mlClearPass"> 清除已保存的 SMTP 密码</label>' : ''}</div>
        </div>
        <p class="hint">QQ 邮箱：smtp.qq.com + 端口 587 + STARTTLS（密码填「授权码」）；163 邮箱：smtp.163.com + 端口 465 + SSL/TLS；企业邮箱按服务商说明填写。</p>
        <h3>Resend 设置（通道选择 Resend 时生效）</h3>
        <div class="grid2">
          <div class="field"><label for="mlResendKey">Resend API Key ${c.mail.resendKeyFromDb ? tag('已存数据库', 'ok') : (c.mail.hasResendApiKey ? tag('来自 .env', 'ok') : '')}</label>
            <input id="mlResendKey" type="password" autocomplete="new-password" style="width:100%" placeholder="${c.mail.hasResendApiKey ? '已保存，留空表示不修改' : 're_xxxxxxxx（resend.com → API Keys 创建）'}">
            ${c.mail.resendKeyFromDb ? '<label style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="mlClearResendKey"> 清除已保存的 Resend API Key</label>' : ''}</div>
          <div class="field"><label>Resend 发信前置条件</label>
            <div class="hint" style="margin-top:6px;line-height:1.8">1. 在 resend.com → Domains 添加并验证发件域名（如 <b>911f.top</b>，需按提示添加 SPF / DKIM / MX 记录到 DNS）；<br>2. 把上方「发件人」改为已验证域名邮箱，例如 <b>JM &lt;no-reply@911f.top&gt;</b>；<br>3. 域名验证通过后再把通道切到 Resend，未验证就切会导致验证码发送失败。</div></div>
        </div>
        <h3>Webhook 设置（通道选择 Webhook 时生效）</h3>
        <div class="grid2">
          <div class="field"><label for="mlWebhook">Webhook 地址</label><input id="mlWebhook" style="width:100%" value="${esc(c.mail.webhookUrl || '')}" placeholder="https://api.resend.com/emails"></div>
          <div class="field"><label for="mlToken">Webhook Token（可选）${c.mail.webhookTokenFromDb ? tag('已存数据库', 'ok') : ''}</label>
            <input id="mlToken" type="password" autocomplete="new-password" style="width:100%" placeholder="${c.mail.hasWebhookToken ? '已保存，留空表示不修改' : '请求头 Authorization: Bearer <token>'}">
            ${c.mail.webhookTokenFromDb ? '<label style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="mlClearToken"> 清除已保存的 Token</label>' : ''}</div>
        </div>
        <h3>用户充值成功通知（只通知管理员，不影响用户验证码邮件）</h3>
        <div class="grid2">
          <div class="field"><label>通知开关</label>
            <label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="mlNotifyRecharge" ${c.mail.notifyRecharge !== false ? 'checked' : ''}> 用户充值成功时发邮件通知我</label>
            <label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="mlNotifyViaSmtp" ${c.mail.notifyViaSmtp ? 'checked' : ''}> 充值通知单独走 SMTP 发送（不消耗 Resend 额度）</label>
            <div class="hint" style="margin-top:4px">勾选后，充值通知用上方「SMTP 设置」里的服务器和账号发送（发件人自动使用 SMTP 账号，QQ 邮箱也能送达）；用户注册/找回密码验证码仍走当前发信通道（如 Resend），互不影响。当前 SMTP 配置：<b>${c.mail.notifySmtpConfigured ? '已配置完整' : '未配置完整（需服务器、账号、授权码）'}</b>。SMTP 未配好时充值通知不会发送，也不会回退消耗 Resend。</div>
          </div>
          <div class="field"><label for="mlNotifyEmail">通知邮箱（多个用逗号分隔）</label>
            <input id="mlNotifyEmail" style="width:100%" value="${esc(c.mail.notifyEmail || '')}" placeholder="留空则发送到管理员登录邮箱">
            <div class="hint" style="margin-top:4px">当前实际收件人：<b>${esc(c.mail.notifyTo || '未配置（请填写通知邮箱）')}</b>；支付宝到账、虚拟币到账、管理员确认充值都会通知。</div></div>
        </div>
        <div class="toolbar"><button class="btn primary" data-action="save-mail">保存邮件配置</button></div>
        <h3>发送测试邮件</h3>
        <div class="toolbar"><input id="testMailTo" type="email" placeholder="收件邮箱" style="width:220px"><button class="btn sm" data-action="mail-test">发送测试邮件</button></div>
        <p class="hint">保存后立即用新通道发送；建议填自己的邮箱点一次「发送测试邮件」确认能收到。密钥字段留空表示不修改，且不会回传到浏览器。</p>
      </div>
      <div class="panel"><h2>支付宝官方支付 ${ready(c.pay.configured)}</h2>
        <p class="hint">签名算法：RSA2（SHA256withRSA）　当前状态：${c.pay.configured ? '可正常收款' : '等待填写完整商户参数'}　配置来源：${c.pay.source === 'database' ? '后台数据库（jm_settings）' : '环境变量 .env'}<br>
        网关：${esc(c.pay.gateway || '未配置')}　应用 APPID：${esc(c.pay.appId || '未配置')}<br>
        异步通知：${esc(c.pay.notifyUrl || '未配置')}　同步返回：${esc(c.pay.returnUrl || '未配置')}</p>
        <h3>商户参数（保存后写入数据库，实时生效，无需重启）</h3>
        <div class="grid2">
          <div class="field"><label for="apAppId">应用 APPID（商户应用 ID）</label>
            <input id="apAppId" style="width:100%" placeholder="支付宝开放平台创建应用后获得的 16 位 APPID" value="${esc(c.pay.appIdFull || '')}"></div>
          <div class="field"><label for="apMode">运行模式</label>
            <select id="apMode" style="width:100%">
              <option value="0" ${c.pay.sandbox ? '' : 'selected'}>正式环境（openapi.alipay.com）</option>
              <option value="1" ${c.pay.sandbox ? 'selected' : ''}>沙箱环境（openapi-sandbox）</option>
            </select></div>
        </div>
        <div class="field"><label for="apPrivate">应用私钥（RSA2，PEM 或裸 base64 均可）${c.pay.privateKeyFromDb ? ' · ' + tag('已存数据库', 'ok') : (c.pay.hasPrivateKey ? ' · ' + tag('来自 .env', 'ok') : '')}</label>
          <textarea id="apPrivate" rows="4" style="width:100%" placeholder="${c.pay.hasPrivateKey ? '已保存，留空表示不修改；如需更换请粘贴新的应用私钥' : '粘贴应用私钥，例如 MIIEvQIBADANBgkqh... 或 -----BEGIN PRIVATE KEY-----'}"></textarea>
          <div class="hint">在支付宝开放平台「应用 → 开发设置 → 接口加签方式」生成 RSA2 密钥对，这里填<b>应用私钥</b>（不是应用公钥）。仅保存在服务端数据库，不会回传到浏览器。</div></div>
        <div class="field"><label for="apPublic">支付宝公钥${c.pay.publicKeyFromDb ? ' · ' + tag('已存数据库', 'ok') : (c.pay.hasPublicKey ? ' · ' + tag('来自 .env', 'ok') : '')}</label>
          <textarea id="apPublic" rows="4" style="width:100%" placeholder="${c.pay.hasPublicKey ? '已保存，留空表示不修改；如需更换请粘贴新的支付宝公钥' : '粘贴支付宝公钥，例如 MIIBIjANBgkqhkiG9w0... 或 -----BEGIN PUBLIC KEY-----'}"></textarea>
          <div class="hint">填<b>支付宝公钥</b>（上传应用公钥后由支付宝页面给出），不是应用公钥。用于验证支付宝异步通知签名。</div></div>
        <div class="grid2">
          <div class="field"><label for="apNotify">异步通知地址（可选）</label>
            <input id="apNotify" style="width:100%" placeholder="留空自动使用：${esc(c.pay.suggestedBase ? c.pay.suggestedBase + '/api/alipay/notify' : 'https://你的域名/api/alipay/notify')}" value="${esc(c.pay.savedNotifyUrl || '')}"></div>
          <div class="field"><label for="apReturn">同步返回地址（可选）</label>
            <input id="apReturn" style="width:100%" placeholder="留空自动使用：${esc(c.pay.suggestedBase ? c.pay.suggestedBase + '/api/alipay/return' : 'https://你的域名/api/alipay/return')}" value="${esc(c.pay.savedReturnUrl || '')}"></div>
        </div>
        <div class="field"><label for="apGateway">自定义网关（一般留空）</label>
          <input id="apGateway" style="width:100%" placeholder="仅私有化/代理网关时填写，如 https://openapi.alipay.com/gateway.do" value="${esc(c.pay.savedGateway || '')}"></div>
        <div class="toolbar">
          <button class="btn primary" data-action="save-alipay">保存支付宝配置</button>
          <button class="btn sm" data-action="test-alipay">验证签名 / 测试支付宝配置</button>
          ${c.pay.privateKeyFromDb ? '<label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" id="apClearPrivate"> 清除已保存的私钥</label>' : ''}
          ${c.pay.publicKeyFromDb ? '<label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" id="apClearPublic"> 清除已保存的公钥</label>' : ''}
        </div>
        ${state.alipayTest ? `<div class="panel" style="margin:10px 0;border-color:${state.alipayTest.valid ? '#2f7d4f' : '#8a3b2e'}">
          <b>${state.alipayTest.valid ? '签名验证通过' : '签名验证失败'}</b>
          <p class="hint" style="margin-top:6px">${esc(state.alipayTest.message)}</p>
          ${state.alipayTest.detail ? `<p class="hint" style="margin-top:4px;word-break:break-all">网关返回：${esc(state.alipayTest.detail)}</p>` : ''}
        </div>` : ''}
        ${c.pay.derivedPublicKey ? `<div class="field"><label for="apDerived">由当前应用私钥推导出的应用公钥（非敏感，用于核对开放平台登记的公钥）</label>
          <textarea id="apDerived" rows="4" readonly style="width:100%;font-size:11px;word-break:break-all">${esc(c.pay.derivedPublicKey)}</textarea>
          <div class="hint">若点击「验证签名」提示验签失败（invalid-signature），说明保存的应用私钥与支付宝开放平台上该应用登记的「应用公钥」不是同一对。请复制上面这段公钥，到支付宝开放平台 → 应用 → 开发设置 → 接口加签方式 → 应用公钥 中重新上传并保存，再回来点「验证签名」；或者改为填写与该应用公钥配对的应用私钥。</div>
        </div>` : ''}
        <p class="hint">开通流程：支付宝开放平台创建网页/手机应用 → 生成 RSA2 密钥对 → 上传应用公钥并获取支付宝公钥 → 签约「电脑网站支付」/「当面付」→ 把 APPID、应用私钥、支付宝公钥填到上面保存。异步通知地址需公网 HTTPS 可访问（本地测试可先不改，正式上线后请填 https 域名，或在 .env 配置 PUBLIC_BASE_URL）。用户充值走官方收银台，服务端验证异步通知签名并二次查单后才入账。</p>
      </div>
      ${cryptoChannelsHtml(c.crypto || {})}`;
  }

  function cryptoChannelsHtml(cr) {
    const methods = cr.methods || {};
    const last = cr.lastRates || {};
    const ids = ['trx', 'usdt_trc20', 'usdt_bep20'];
    const num = (v, d) => (Number(v) > 0 ? Number(v).toFixed(d) : '—');
    const blocks = ids.map((id) => {
      const m = methods[id];
      if (!m) return '';
      const isBep = id === 'usdt_bep20';
      const noFee = Boolean(m.noFee);
      return `
        <h3>${esc(m.nameZh)} ${m.ready ? tag('已启用', 'ok') : tag('未启用', '')} <span class="hint" style="font-weight:400">网络：${esc(m.networkLabel)}　${noFee ? '网络费由付款方钱包自动扣除' : '提币网络费约 ' + esc(m.feeDefault) + ' ' + esc(m.coin) + '（前端教程自动说明）'}</span></h3>
        <label style="display:flex;gap:8px;align-items:center;margin:4px 0 8px"><input type="checkbox" id="cr_${id}_enabled" ${m.enabled ? 'checked' : ''}> 启用 ${esc(m.nameZh)} 收款</label>
        <div class="grid2">
          <div class="field"><label for="cr_${id}_address">收款地址</label>
            <input id="cr_${id}_address" style="width:100%" value="${esc(m.address || '')}" placeholder="${esc(m.addressHint || '')}">
            <div class="hint">${esc(m.addressHint || '')}；只读查询链上到账，无需填写私钥</div></div>
          <div class="field"><label for="cr_${id}_rateMode">汇率模式</label>
            <select id="cr_${id}_rateMode" style="width:100%">
              <option value="live" ${m.rateMode !== 'manual' ? 'selected' : ''}>币安实时汇率（推荐，失败时自动回退上次实时 → 下方兜底汇率）</option>
              <option value="manual" ${m.rateMode === 'manual' ? 'selected' : ''}>始终使用手动兜底汇率</option>
            </select></div>
          <div class="field"><label for="cr_${id}_manualRate">手动兜底汇率（1 ${esc(m.coin)} = ? 元人民币）</label>
            <input id="cr_${id}_manualRate" type="number" min="0" step="0.0001" style="width:100%" value="${esc(m.manualRate || '')}" placeholder="${id === 'trx' ? '例如 2.10' : '例如 7.25'}">
            <div class="hint">留空保存时会自动填入最后一次成功的币安实时汇率；实时汇率全部获取失败时使用此汇率</div></div>
          ${isBep
            ? `<div class="field"><label for="cr_${id}_rpcUrl">BSC RPC 节点（可选）</label><input id="cr_${id}_rpcUrl" style="width:100%" value="${esc(m.rpcUrl || '')}" placeholder="留空使用默认公共节点 https://bsc-dataseed.binance.org"><div class="hint">公共节点限流时可填自建或第三方 BSC RPC（需 https:// 开头）</div></div>`
            : `<div class="field"><label for="cr_${id}_apiKey">TronGrid API Key（可选）${m.apiKeySet ? ' · ' + tag('已保存', 'ok') : ''}</label><input id="cr_${id}_apiKey" type="password" autocomplete="new-password" style="width:100%" placeholder="${m.apiKeySet ? '已保存，留空表示不修改' : '不填也可用公共节点，仅频率较低'}"><div class="hint">用于查询 TRON 链上交易，Key 只保存在服务端，不会回传浏览器</div></div>`}
        </div>`;
    }).join('');
    return `
      <div class="panel"><h2>虚拟币收款 ${cr.ready ? tag('可用 ' + (cr.readyMethods || []).length + ' 种', 'ok') : tag('未启用', 'bad')}</h2>
        <p class="hint">支持 TRX（波场）、USDT-TRC20、USDT-BEP20；用户扫码或复制地址转账，服务端自动核对链上到账并入账，全程不需要私钥。<br>
        汇率：优先币安实时价（USDT/CNY 取币安 P2P 买一价中位数，TRX 取币安现货 TRX/USDT 后相乘，缓存 10 分钟）；实时获取失败时依次使用「最后一次成功的币安汇率」→「下方手动兜底汇率」。<br>
        最后一次币安汇率：USDT/CNY = <b>${num(last.usdtCny, 4)}</b>　TRX/USDT = <b>${num(last.trxUsdt, 6)}</b>　TRX/CNY = <b>${num(last.trxCny, 4)}</b>　更新时间：${last.at ? fmtTime(last.at) : '—'}
        <button class="btn sm" data-action="crypto-rate-refresh">刷新币安汇率</button></p>
        ${blocks}
        <div class="toolbar">
          <button class="btn primary" data-action="save-crypto">保存虚拟币配置</button>
          <button class="btn sm" data-action="save-crypto-fill">用最后一次实时汇率填入兜底汇率</button>
        </div>
        <p class="hint">① 防撞单：每笔订单先按汇率换算成 2 位小数的币额（XX.XX），再在小数点后第 2 位随机加 0.01~0.09 个币（如 5.00 TRX → 5.07 TRX），并避开未完成订单已占用的金额，便于区分同金额订单；<br>
        ② 到账金额必须与订单应付币额完全一致（2 位小数）才自动入账；TRX / TRC20 约 1 分钟内确认，BEP20 等待 12 个区块确认，后台每 15 秒自动查单一次，用户收银台每 5 秒查询一次；<br>
        ③ 用户收银台二维码下方会按订单金额动态生成「币安购买与提币教程」；页面显示的实际提币数量为不含手续费的实际到账数量，网络手续费（TRC20 约 2 USDT、BEP20 约 0.01 USDT）在教程中说明；TRX 按应付数量转账，网络费由付款方钱包自动扣除。</p>
      </div>`;
  }

  async function renderAccount() {
    const d = await api('/api/admin/admins');
    const rows = d.admins.map((a) => `<tr>
      <td class="mono">${esc(a.id)}</td>
      <td>${esc(a.email)}${a.self ? ' ' + tag('当前登录', 'ok') : ''}</td>
      <td>${esc(a.role)}</td>
      <td>${statusTag(a.status)}</td>
      <td>${fmtTime(a.lastLoginAt)}</td>
      <td>${a.self ? '—' : `<button class="btn sm" data-action="admin-reset" data-id="${esc(a.id)}" data-email="${esc(a.email)}">重置密码</button>
        <button class="btn sm ${a.status === 'active' ? 'danger' : ''}" data-action="admin-toggle" data-id="${esc(a.id)}" data-next="${a.status === 'active' ? 'suspend' : 'activate'}">${a.status === 'active' ? '停用' : '启用'}</button>`}</td>
    </tr>`).join('');
    $('#content').innerHTML = `
      <div class="panel"><h2>修改我的密码</h2>
        <p class="hint">当前登录：<b>${esc(state.email || '—')}</b>。密码以 scrypt 加盐哈希存放在数据库 <span class="mono">jm_admins</span> 表；修改成功后，其他设备上的后台登录会立即失效。</p>
        <div class="grid2">
          <div class="field"><label for="cpCurrent">当前密码</label><input id="cpCurrent" type="password" autocomplete="current-password" style="width:100%"></div>
          <div class="field"><label for="cpNext">新密码（8-128 位）</label><input id="cpNext" type="password" autocomplete="new-password" style="width:100%"></div>
          <div class="field"><label for="cpNext2">确认新密码</label><input id="cpNext2" type="password" autocomplete="new-password" style="width:100%"></div>
        </div>
        <div class="toolbar"><button class="btn primary" data-action="change-password">保存新密码</button></div>
      </div>
      <div class="panel"><h2>管理员账号 <button class="btn primary sm" data-action="create-admin">＋ 新增管理员</button></h2>
        <p class="hint">管理员数据保存在数据库管理员表，可新增多个管理员各自登录；停用后会话立即失效且无法再登录，至少保留一个可用管理员。</p>
        <div class="table-wrap"><table><thead><tr><th>ID</th><th>邮箱</th><th>角色</th><th>状态</th><th>最后登录</th><th>操作</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="6">${empty('暂无管理员')}</td></tr>`}</tbody></table></div>
      </div>`;
  }

  async function render() {
    clearTimeout(state.pricesPollTimer);
    state.pricesPollTimer = null;
    clearInterval(state.usersPollTimer);
    state.usersPollTimer = null;
    syncAutoRefresh();
    const [title, sub] = TITLES[state.section] || TITLES.overview;
    $('#sectionTitle').textContent = title;
    $('#sectionSub').textContent = sub;
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.section === state.section));
    try {
      if (state.section === 'overview') await renderOverview();
      else if (state.section === 'users') await renderUsers();
      else if (state.section === 'orders') await renderOrders();
      else if (state.section === 'ledger') await renderLedger();
      else if (state.section === 'audit') await renderAudit();
      else if (state.section === 'visitors') await renderVisitors();
      else if (state.section === 'settings') await renderSettings();
      else if (state.section === 'prices') await renderPrices();
      else if (state.section === 'account') await renderAccount();
      else if (state.section === 'channels') await renderChannels();
    } catch (err) {
      $('#content').innerHTML = `<div class="panel"><div class="err">加载失败：${esc(err.message)}</div></div>`;
    }
  }

  /* ---------------- 操作 ---------------- */
  function userNumberState(n) {
    if (n.to !== null) {
      if (n.releasedReason === 'validity_expired') return '已释放（到期自动释放）';
      if (n.releasedReason === 'idle_timeout') return '已释放（超时未订阅自动释放）';
      if (n.releasedReason === 'upstream_gone') return '已释放（上游已失效）';
      return '已释放';
    }
    if (n.channel !== 'web') return '持有中';
    if (Number(n.subStatus) === 1) return '持有中 · 已订阅' + (n.nextPaymentDate ? '（下次扣费 ' + n.nextPaymentDate + '）' : '');
    const until = n.expiresText || n.nextPaymentDate || '';
    return '持有中 · 未订阅' + (until ? '（有效期至 ' + until + '）' : '');
  }

  async function userDetail(id) {
    try {
      const d = await api('/api/admin/user/detail?userId=' + encodeURIComponent(id));
      const u = d.user;
      const pr = d.presence || {};
      const block = (title, rows, cols) => `<h3>${title}</h3><div class="table-wrap"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${cols.length}">${empty('无记录')}</td></tr>`}</tbody></table></div>`;
      openDrawer(`<div class="drawer-head"><h2>${esc(u.email)}</h2><button class="close-x" data-action="close-drawer">×</button></div>
        <p class="hint">ID：${esc(u.id)}　余额：${yuan(u.balanceFen)}　状态：${statusTag(u.status)} ${presenceTag(pr.online, pr.lastSeenText)}${pr.lastSeenText ? '（最后在线：' + esc(pr.lastSeenText) + '）' : ''}　注册：${fmtTime(u.createdAt)}</p>
        <div class="toolbar" style="margin:4px 0 12px"><button class="btn sm" data-action="user-reset" data-id="${esc(u.id)}" data-email="${esc(u.email)}">重置密码</button></div>
        ${block('号码', d.numbers.map((n) => `<tr><td>${esc(n.app)}</td><td>${esc(n.number || n.phone || '')}</td><td>${esc(userNumberState(n))}</td></tr>`).join(''), ['平台', '号码', '状态'])}
        ${block('订单', d.orders.map((o) => `<tr><td>${esc(o.id)}</td><td>${yuan(o.amountFen)}</td><td>${esc(o.method)}</td><td>${statusTag(o.status)}</td></tr>`).join(''), ['订单', '金额', '方式', '状态'])}
        ${block('流水', d.ledger.map((l) => `<tr><td>${esc(l.type)}</td><td>${yuan(l.amountFen)}</td><td>${esc(l.note || '')}</td><td>${fmtTime(l.createdAt)}</td></tr>`).join(''), ['类型', '金额', '备注', '时间'])}`);
    } catch (err) { toast(err.message, 'bad'); }
  }

  /** 读取用户选择的备份文件 → 显示恢复确认弹窗 → 校验确认文字后调用恢复接口 */
  async function handleRestoreFile(file) {
    if (file.size > 64 * 1024 * 1024) throw new Error('备份文件超过 64MB 上限');
    let parsed;
    try { parsed = JSON.parse(await file.text()); } catch (_) { throw new Error('文件不是有效的 JSON 备份文件'); }
    if (!parsed || parsed.format !== 'jm-admin-backup' || !parsed.data) throw new Error('不是本系统导出的备份文件');
    const d = parsed.data;
    const cnt = (k) => Array.isArray(d[k]) ? d[k].length : 0;
    const exportedRaw = parsed.exportedAt ? Date.parse(parsed.exportedAt) : 0;
    const exported = exportedRaw ? fmtTime(exportedRaw) : '未知';
    const sizeKb = (file.size / 1024).toFixed(1);
    openModal('恢复数据', '请核对备份文件内容；恢复会覆盖当前全部后台数据，且不可撤销。', `
      <div class="hint" style="margin:0 0 10px">文件：${esc(file.name)}（${esc(sizeKb)} KB）<br>备份时间：${esc(exported)}<br>包含：用户 ${cnt('users')} 人 · 充值订单 ${cnt('orders')} 条 · 余额流水 ${cnt('ledger')} 条 · 号码 ${cnt('numbers')} 个 · 短信 ${cnt('messages')} 条 · 管理员 ${cnt('admins')} 个 · 平台价格 ${cnt('appPrices')} 条</div>
      <p class="hint" style="margin:0 0 10px">恢复后：前台用户与其他管理员需重新登录，当前管理员保持登录；资费、邮件、支付宝、虚拟币、PingMe 等设置立即按备份生效。</p>
      <div class="field"><label>请输入「确认恢复」以继续</label><input id="restoreConfirmInput" style="width:100%" autocomplete="off" placeholder="确认恢复"></div>`, async () => {
      const typed = ($('#restoreConfirmInput') && $('#restoreConfirmInput').value || '').trim();
      if (typed !== '确认恢复') throw new Error('请输入「确认恢复」后再执行');
      const resp = await api('/api/admin/restore', { method: 'POST', body: { confirm: 'RESTORE', backup: parsed } });
      closeModal();
      const c = resp.counts || {};
      toast(`数据已恢复：用户 ${Number(c.users || 0)} 人、订单 ${Number(c.orders || 0)} 条、流水 ${Number(c.ledger || 0)} 条`, 'good');
      await render();
    });
  }

  async function onAction(action, el) {
    const id = el.dataset.id || '';
    try {
      if (action === 'create-user') {        openModal('创建用户', '可直接开通账号并设置初始余额；开通邮件会包含初始密码。', `
          <div class="field"><label>邮箱</label><input id="cuEmail" type="email" style="width:100%" required></div>
          <div class="field"><label>昵称（可选）</label><input id="cuNick" style="width:100%"></div>
          <div class="field"><label>初始密码（留空则随机生成）</label><input id="cuPass" style="width:100%"></div>
          <div class="field"><label>初始余额（元，可选）</label><input id="cuBalance" type="number" min="0" step="0.01" value="0"></div>
          <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="cuMail" checked> 发送开通邮件</label>`, async () => {
          const d = await api('/api/admin/user/create', { method: 'POST', body: {
            email: $('#cuEmail').value.trim(), nickname: $('#cuNick').value.trim(),
            password: $('#cuPass').value.trim() || undefined,
            balanceFen: Math.round(Number($('#cuBalance').value || 0) * 100),
            sendWelcome: $('#cuMail').checked
          } });
          closeModal(); toast('用户已创建，初始密码：' + d.initialPassword, 'good'); render();
        });
      } else if (action === 'users-filter') {
        state.usersFilter = el.dataset.filter || 'all';
        await render();
      } else if (action === 'user-delete') {
        const email = el.dataset.email || id;
        const bal = el.dataset.balance || yuan(0);
        if (!window.confirm(`确定删除用户 ${email} 吗？\n\n删除后：\n· 该账号无法再登录，并从用户列表移除；\n· 余额 ${bal} 一并清除，不可恢复；\n· 历史充值订单和流水保留，不影响对账统计。\n\n若用户还有持有中的号码或待处理充值订单，需先处理后再删除。`)) return;
        await api('/api/admin/user/delete', { method: 'POST', body: { userId: id } });
        toast('用户已删除', 'good');
        await render();
      } else if (action === 'user-detail') { return userDetail(id); }
      else if (action === 'user-suspend' || action === 'user-activate') {
        await api('/api/admin/user/' + (action === 'user-suspend' ? 'suspend' : 'activate'), { method: 'POST', body: { userId: id } });
        toast('操作成功', 'good'); render();
      } else if (action === 'user-adjust') {
        openModal('调整余额', '收件人：' + (el.dataset.email || ''), `
          <div class="field"><label>增减金额（元，负数扣减）</label><input id="adAmount" type="number" step="0.01" style="width:100%" required></div>
          <div class="field"><label>备注</label><input id="adNote" style="width:100%" placeholder="如：客服补偿"></div>`, async () => {
          const v = Number($('#adAmount').value);
          if (!v) throw new Error('请输入非零金额');
          await api('/api/admin/user/adjust', { method: 'POST', body: { userId: id, amountFen: Math.round(v * 100), note: $('#adNote').value.trim() } });
          closeModal(); toast('余额已调整', 'good'); render();
        });
      } else if (action === 'user-reset') {
        openModal('重置密码', '收件人：' + (el.dataset.email || ''), `
          <div class="field"><label>新密码（留空随机生成）</label><input id="rpPass" style="width:100%"></div>
          <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="rpMail" checked> 邮件通知用户</label>`, async () => {
          const d = await api('/api/admin/user/reset-password', { method: 'POST', body: {
            userId: id, password: $('#rpPass').value.trim() || undefined, notify: $('#rpMail').checked
          } });
          closeModal(); toast('新密码：' + d.password, 'good'); render();
        });
      } else if (action === 'order-confirm' || action === 'order-reject') {
        await api('/api/admin/order/' + (action === 'order-confirm' ? 'confirm' : 'reject'), { method: 'POST', body: { orderId: id } });
        toast('订单已处理', 'good'); render();
      } else if (action === 'order-query') {
        const d = await api('/api/admin/order/query', { method: 'POST', body: { orderId: id } });
        if (d.crypto) {
          toast(d.paid ? '链上确认已到账，余额已入账' : (d.error ? '链上查询失败：' + d.error : '链上暂未查到到账（需金额完全一致且达到确认数）'), d.paid ? 'good' : 'bad');
        } else {
          toast(d.paid ? '官方确认已到账，余额已入账' : '未到账（' + (d.tradeStatus || '未知') + '）', d.paid ? 'good' : 'bad');
        }
        render();
      } else if (action === 'order-delete') {
        if (!window.confirm('确定删除这条充值订单吗？\n删除后订单不再显示在后台与用户端，也不再计入任何收入统计（已知到账的测试订单同样适用）；不会改动用户余额和充值流水。')) return;
        const d = await api('/api/admin/orders/delete', { method: 'POST', body: { orderIds: [id] } });
        const skipped = (d.skipped && d.skipped[0] && d.skipped[0].reason) || '';
        toast(d.deletedCount ? '订单已删除，已从收入统计中扣除' : ('未删除：' + (skipped || '订单不存在或已删除')), d.deletedCount ? 'good' : 'bad');
        render();
      } else if (action === 'orders-batch-delete') {
        const ids = Array.from(document.querySelectorAll('[data-order-check]:checked')).map((c) => c.value);
        if (!ids.length) { toast('请先勾选要删除的订单', 'bad'); return; }
        if (!window.confirm(`确定删除选中的 ${ids.length} 条充值订单吗？\n删除后这些订单不再显示，也不再计入日/月/年/总收入统计；不会改动用户余额和充值流水。`)) return;
        const d = await api('/api/admin/orders/delete', { method: 'POST', body: { orderIds: ids } });
        toast(`已删除 ${Number(d.deletedCount || 0)} 条订单${d.skipped && d.skipped.length ? '，' + d.skipped.length + ' 条未删除：' + d.skipped[0].reason : ''}`, d.deletedCount ? 'good' : 'bad');
        render();
      } else if (action === 'orders-preset') {
        state.ordersRange = rangeByPreset(el.dataset.preset || 'all');
        await render();
      } else if (action === 'orders-filter') {
        let from = ($('#ordersFrom') ? $('#ordersFrom').value : '').trim();
        let to = ($('#ordersTo') ? $('#ordersTo').value : '').trim();
        if (from && to && from > to) { const t = from; from = to; to = t; }
        state.ordersUser = ($('#ordersUser') ? $('#ordersUser').value : '').trim();
        state.ordersRange = { preset: (from || to) ? 'custom' : 'all', from, to };
        await render();
      } else if (action === 'ledger-delete') {
        if (!window.confirm('确定删除这条流水记录吗？\n删除后仅从对账明细、统计和导出中移除，不改变用户余额与短信/订阅扣费状态。')) return;
        const d = await api('/api/admin/ledger/delete', { method: 'POST', body: { ids: [id] } });
        toast(d.deletedCount ? '流水已删除，已从统计中排除' : '该流水不存在或已删除', d.deletedCount ? 'good' : 'bad');
        render();
      } else if (action === 'ledger-batch-delete') {
        const ids = Array.from(document.querySelectorAll('[data-ledger-check]:checked')).map((c) => c.value);
        if (!ids.length) { toast('请先勾选要删除的流水', 'bad'); return; }
        if (!window.confirm(`确定删除选中的 ${ids.length} 条流水吗？\n删除后仅从对账明细、统计和导出中移除，不改变用户余额与扣费状态。`)) return;
        const d = await api('/api/admin/ledger/delete', { method: 'POST', body: { ids } });
        toast(`已删除 ${Number(d.deletedCount || 0)} 条流水${d.deletedCount ? '，已从统计中排除' : ''}`, d.deletedCount ? 'good' : 'bad');
        render();
      } else if (action === 'ledger-preset') {
        state.ledgerRange = rangeByPreset(el.dataset.preset || 'all');
        await render();
      } else if (action === 'ledger-filter') {
        let from = ($('#ledgerFrom') ? $('#ledgerFrom').value : '').trim();
        let to = ($('#ledgerTo') ? $('#ledgerTo').value : '').trim();
        if (from && to && from > to) { const t = from; from = to; to = t; }
        state.ledgerUser = ($('#ledgerUser') ? $('#ledgerUser').value : '').trim();
        state.ledgerRange = { preset: (from || to) ? 'custom' : 'all', from, to };
        await render();
      } else if (action === 'export-csv') {
        const resp = await fetch('/api/admin/reconcile?format=csv', { credentials: 'same-origin' });
        if (!resp.ok) throw new Error('导出失败 HTTP ' + resp.status);
        const blob = await resp.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'jm-reconcile.csv';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        toast('已导出', 'good');
      } else if (action === 'save-settings') {
        const body = {};
        ['priceSub', 'priceSms', 'arrearsLimit'].forEach((k) => {
          // 后台按元输入，提交给服务端前换算为分
          body[k] = Math.max(0, Math.round(Number($('#set_' + k).value || 0) * 100));
        });
        ['quotaDailyLock', 'quotaMaxNumbers'].forEach((k) => {
          body[k] = Math.max(0, Math.round(Number($('#set_' + k).value || 0)));
        });
        body.usdRate = Math.max(0, Math.round(Number($('#set_usdRate').value || 0) * 10000) / 10000);
        await api('/api/admin/settings', { method: 'POST', body });
        toast('设置已保存', 'good'); render();
      } else if (action === 'copy-pingme-callback') {
        const input = $('#pmCallbackUrl');
        const text = input ? input.value : '';
        if (!text) throw new Error('没有可复制的回调地址');
        let copied = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); copied = true; }
        } catch (_) { copied = false; }
        if (!copied) {
          try { input.focus(); input.select(); copied = document.execCommand('copy'); } catch (_) { copied = false; }
        }
        toast(copied ? '回调地址已复制，请粘贴到 PingMe 网页端账户的 API 管理栏（回调 URL）并保存' : '复制未成功，请手动选中地址复制', copied ? 'good' : 'bad');
      } else if (action === 'pingme-web-captcha') {
        const emailEl = $('#pwEmail');
        if (emailEl) state.pingmeWeb.email = emailEl.value.trim();
        const d = await api('/api/admin/pingme-web/captcha');
        state.pingmeWeb.captchaId = d.captchaId;
        state.pingmeWeb.svg = d.svg;
        await render();
      } else if (action === 'pingme-web-send-code') {
        const email = ($('#pwEmail') ? $('#pwEmail').value : '').trim();
        const captchaText = ($('#pwCaptcha') ? $('#pwCaptcha').value : '').trim();
        if (!state.pingmeWeb.captchaId) throw new Error('请先点击右侧获取图形验证码');
        if (!email) throw new Error('请输入 PingMe 账号邮箱');
        if (!captchaText) throw new Error('请输入图形验证码');
        state.pingmeWeb.email = email;
        await api('/api/admin/pingme-web/send-code', { method: 'POST', body: { email, captchaId: state.pingmeWeb.captchaId, captchaText } });
        // 图形验证码已使用，自动换一张并保留邮箱
        const d = await api('/api/admin/pingme-web/captcha');
        state.pingmeWeb.captchaId = d.captchaId;
        state.pingmeWeb.svg = d.svg;
        await render();
        toast('邮箱验证码已发送，请查看 PingMe 账号邮箱（4 位数字）', 'good');
      } else if (action === 'pingme-web-login') {
        const email = ($('#pwEmail') ? $('#pwEmail').value : state.pingmeWeb.email || '').trim();
        const code = ($('#pwCode') ? $('#pwCode').value : '').trim();
        if (!email) throw new Error('请输入 PingMe 账号邮箱');
        if (!/^\d{4}$/.test(code)) throw new Error('请输入 4 位邮箱验证码');
        await api('/api/admin/pingme-web/login', { method: 'POST', body: { email, code } });
        state.pingmeWeb = { captchaId: '', svg: '', email };
        await render();
        toast('PingMe 网页端登录成功，恢复号码已接入网页端接口', 'good');
      } else if (action === 'pingme-web-logout') {
        await api('/api/admin/pingme-web/logout', { method: 'POST', body: {} });
        state.pingmeWeb = { captchaId: '', svg: '', email: '' };
        await render();
        toast('已退出 PingMe 网页登录', 'good');
      } else if (action === 'pingme-web-check') {
        const d = await api('/api/admin/pingme-web/check', { method: 'POST', body: {} });
        await render();
        if (d.valid) toast('登录状态正常，已完成一次续期刷新', 'good');
        else toast('登录状态检测：' + (d.error || (d.invalid ? '登录已失效，请重新登录' : '检测异常')), 'bad');
      } else if (action === 'pingme-web-risk-captcha') {
        const d = await api('/api/admin/pingme-web/risk-captcha');
        state.pingmeWeb.riskCaptchaId = d.captchaId;
        state.pingmeWeb.riskSvg = d.svg;
        await render();
      } else if (action === 'pingme-web-risk-confirm') {
        const captchaText = ($('#pwRiskCaptcha') ? $('#pwRiskCaptcha').value : '').trim();
        if (!state.pingmeWeb.riskCaptchaId) throw new Error('请先点击「获取/刷新验证码」');
        if (!captchaText) throw new Error('请输入图片中的图形验证码');
        await api('/api/admin/pingme-web/risk-captcha', { method: 'POST', body: { captchaId: state.pingmeWeb.riskCaptchaId, captchaText } });
        state.pingmeWeb.riskCaptchaId = '';
        state.pingmeWeb.riskSvg = '';
        await render();
        toast('安全验证已通过，请让用户重新点「获取号码」；若仍提示可刷新验证码再试一次', 'good');
      } else if (action === 'pingme-web-relogin') {
        await api('/api/admin/pingme-web/logout', { method: 'POST', body: {} });
        state.pingmeWeb = { captchaId: '', svg: '', email: '' };
        await render();
        toast('已退出旧登录态，请在下方用 PingMe 主账号重新登录', 'good');
      } else if (action === 'refresh-pingme-callback') {
        await render();
        toast('已刷新回调状态', 'good');
      } else if (action === 'pingme-web-poll-now') {
        const d = await api('/api/admin/pingme-web/poll-sms', { method: 'POST', body: {} });
        await render();
        if (d.skipped) toast(d.reason === 'no_token' ? '尚未登录 PingMe 网页端，无法补拉短信' : '正在拉取中，请稍候', d.reason === 'no_token' ? 'bad' : 'warn');
        else if (d.error) toast('已检查 ' + Number(d.checked || 0) + ' 个号码，补入 ' + Number(d.added || 0) + ' 条；异常：' + d.error, d.added ? 'warn' : 'bad');
        else toast('已检查 ' + Number(d.checked || 0) + ' 个活跃号码，补入 ' + Number(d.added || 0) + ' 条短信', 'good');
      } else if (action === 'save-mail') {
        const mail = {
          driver: $('#mlDriver').value,
          from: $('#mlFrom').value.trim(),
          smtpHost: $('#mlHost').value.trim(),
          smtpPort: $('#mlPort').value === '' ? '' : Number($('#mlPort').value),
          smtpSecure: $('#mlSecure').value === '1',
          smtpUser: $('#mlUser').value.trim(),
          smtpPass: $('#mlPass').value.trim(),
          webhookUrl: $('#mlWebhook').value.trim(),
          webhookToken: $('#mlToken').value.trim(),
          resendApiKey: $('#mlResendKey') ? $('#mlResendKey').value.trim() : '',
          clearSmtpPass: Boolean($('#mlClearPass') && $('#mlClearPass').checked),
          clearWebhookToken: Boolean($('#mlClearToken') && $('#mlClearToken').checked),
          clearResendApiKey: Boolean($('#mlClearResendKey') && $('#mlClearResendKey').checked),
          notifyRecharge: Boolean($('#mlNotifyRecharge') && $('#mlNotifyRecharge').checked),
          notifyViaSmtp: Boolean($('#mlNotifyViaSmtp') && $('#mlNotifyViaSmtp').checked),
          notifyEmail: $('#mlNotifyEmail') ? $('#mlNotifyEmail').value.trim() : ''
        };
        const d = await api('/api/admin/settings', { method: 'POST', body: { mail } });
        toast(d.mail && d.mail.ready ? '邮件配置已保存到数据库，通道：' + d.mail.driver : '已保存到数据库，但当前通道配置不完整，请检查', d.mail && d.mail.ready ? 'good' : 'bad');
        render();
      } else if (action === 'save-alipay') {
        const alipay = {
          appId: $('#apAppId').value.trim(),
          sandbox: $('#apMode').value === '1',
          privateKey: $('#apPrivate').value.trim(),
          publicKey: $('#apPublic').value.trim(),
          notifyUrl: $('#apNotify').value.trim(),
          returnUrl: $('#apReturn').value.trim(),
          gateway: $('#apGateway').value.trim(),
          clearPrivateKey: Boolean($('#apClearPrivate') && $('#apClearPrivate').checked),
          clearPublicKey: Boolean($('#apClearPublic') && $('#apClearPublic').checked)
        };
        const d = await api('/api/admin/settings', { method: 'POST', body: { alipay } });
        state.alipayTest = null;
        toast(d.alipay && d.alipay.configured ? '支付宝配置已保存到数据库，支付已生效' : '已保存到数据库，但商户参数仍不完整，支付暂不可用', d.alipay && d.alipay.configured ? 'good' : 'bad');
        render();
      } else if (action === 'test-alipay') {
        const d = await api('/api/admin/alipay/test', { method: 'POST', body: {} });
        state.alipayTest = d;
        toast(d.valid ? '签名验证通过' : '签名验证失败，请查看页面提示', d.valid ? 'good' : 'bad');
        render();
      } else if (action === 'save-crypto') {
        const crypto = {};
        ['trx', 'usdt_trc20', 'usdt_bep20'].forEach((mid) => {
          const g = (suffix) => document.getElementById('cr_' + mid + '_' + suffix);
          const enabledEl = g('enabled'), addrEl = g('address'), modeEl = g('rateMode'), rateEl = g('manualRate');
          if (!enabledEl || !addrEl || !modeEl || !rateEl) return;
          const item = {
            enabled: Boolean(enabledEl.checked),
            address: addrEl.value.trim(),
            rateMode: modeEl.value,
            manualRate: rateEl.value.trim()
          };
          const keyEl = g('apiKey'); if (keyEl && keyEl.value.trim()) item.apiKey = keyEl.value.trim();
          const rpcEl = g('rpcUrl'); if (rpcEl) item.rpcUrl = rpcEl.value.trim();
          crypto[mid] = item;
        });
        const d = await api('/api/admin/settings', { method: 'POST', body: { crypto } });
        const c = d.crypto || {};
        toast(c.ready ? '虚拟币配置已保存，已启用：' + (c.readyMethods || []).join('、') : '已保存，但当前没有可用的虚拟币收款方式（需启用并填写收款地址）', c.ready ? 'good' : 'bad');
        render();
      } else if (action === 'save-crypto-fill') {
        const d = await api('/api/admin/settings', { method: 'POST', body: { cryptoRateFill: true } });
        const lr = (d.crypto && d.crypto.lastRates) || {};
        toast(lr.usdtCny ? '已按最后一次币安汇率填入兜底汇率（USDT/CNY=' + Number(lr.usdtCny).toFixed(4) + (lr.trxCny ? '，TRX/CNY=' + Number(lr.trxCny).toFixed(4) : '') + '）' : '暂无最后一次实时汇率，请先点「刷新币安汇率」', lr.usdtCny ? 'good' : 'bad');
        render();
      } else if (action === 'crypto-rate-refresh') {
        const d = await api('/api/admin/crypto/rate', { method: 'POST', body: {} });
        const r = d.rates || {};
        toast('币安汇率已刷新：USDT/CNY=' + Number(r.usdtCny || 0).toFixed(4) + (r.trxCny ? '，TRX/CNY=' + Number(r.trxCny).toFixed(4) : ''), 'good');
        render();
      } else if (action === 'mail-test') {
        const to = $('#testMailTo').value.trim();
        if (!to) throw new Error('请输入收件邮箱');
        const d = await api('/api/admin/mail/test', { method: 'POST', body: { email: to } });
        toast(d.dev ? '开发模式：验证码/邮件内容打印在服务终端' : '测试邮件已发送', 'good');
      } else if (action === 'change-password') {
        const currentPassword = $('#cpCurrent').value;
        const newPassword = $('#cpNext').value;
        const confirm = $('#cpNext2').value;
        if (!currentPassword || !newPassword) throw new Error('请填写当前密码和新密码');
        if (newPassword.length < 8) throw new Error('新密码至少 8 位');
        if (newPassword !== confirm) throw new Error('两次输入的新密码不一致');
        await api('/api/admin/password', { method: 'POST', body: { currentPassword, newPassword } });
        $('#cpCurrent').value = ''; $('#cpNext').value = ''; $('#cpNext2').value = '';
        toast('密码已修改，其他设备已退出登录', 'good');
      } else if (action === 'create-admin') {
        openModal('新增管理员', '新管理员将写入数据库管理员表，可立即登录后台。', `
          <div class="field"><label>邮箱</label><input id="naEmail" type="email" style="width:100%" required></div>
          <div class="field"><label>初始密码（8-128 位，留空随机生成）</label><input id="naPass" style="width:100%"></div>`, async () => {
          const d = await api('/api/admin/admins', { method: 'POST', body: {
            email: $('#naEmail').value.trim(),
            password: $('#naPass').value.trim() || undefined
          } });
          closeModal(); toast('管理员已创建，初始密码：' + d.initialPassword, 'good'); render();
        });
      } else if (action === 'admin-reset') {
        openModal('重置管理员密码', '目标管理员：' + (el.dataset.email || ''), `
          <div class="field"><label>新密码（8-128 位，留空随机生成）</label><input id="arPass" style="width:100%"></div>`, async () => {
          const d = await api('/api/admin/admins/reset-password', { method: 'POST', body: {
            adminId: id, password: $('#arPass').value.trim() || undefined
          } });
          closeModal(); toast('新密码：' + d.password, 'good'); render();
        });
      } else if (action === 'admin-toggle') {
        const next = el.dataset.next === 'suspend' ? 'suspend' : 'activate';
        await api('/api/admin/admins/status', { method: 'POST', body: { adminId: id, action: next } });
        toast(next === 'suspend' ? '管理员已停用' : '管理员已启用', 'good'); render();
      } else if (action === 'backup-download') {
        const resp = await fetch('/api/admin/backup', { credentials: 'same-origin' });
        if (resp.status === 401) {
          state.authed = false; showLogin();
          throw new Error('登录已失效，请重新登录');
        }
        if (!resp.ok) {
          let msg = '备份失败 HTTP ' + resp.status;
          try { const j = await resp.json(); if (j && j.message) msg = j.message; } catch (_) { /* ignore */ }
          throw new Error(msg);
        }
        const blob = await resp.blob();
        const cd = resp.headers.get('content-disposition') || '';
        const m = /filename="?([^";]+)"?/i.exec(cd);
        const name = (m && m[1]) || ('jm-backup-' + new Date().toISOString().slice(0, 10) + '.json');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        toast('备份文件已下载，请妥善保管', 'good');
      } else if (action === 'backup-restore') {
        const input = $('#backupFileInput');
        if (input) { input.value = ''; input.click(); }
      } else if (action === 'goto-channels') {
        state.section = 'channels'; render();
      } else if (action === 'prices-sync') {
        const ccSync = state.pricesCountry || '';
        const d = await api('/api/admin/prices/sync', { method: 'POST', body: ccSync ? { country: ccSync } : {} });
        toast(d.alreadyRunning ? '同步正在进行中' : (ccSync ? `已开始同步 ${ccSync} 的平台原价` : `已开始同步（按国家轮换，本轮最多 ${Number(d.maxCountriesPerRun || 4)} 个国家/地区）`), 'good');
        await render();
      } else if (action === 'countries-enable-all') {
        if (!window.confirm('确定开放 PingMe 网页端可查到的全部国家/地区吗？\n开放后前台「国家 / 地区」下拉会列出这些国家，系统会按每轮最多 4 国分批同步价格库（越久未同步的优先，其余在后续每天 04:00 自动补齐）。')) return;
        const d = await api('/api/admin/countries', { method: 'POST', body: { action: 'enableAll' } });
        toast(`已开放 ${d.openCountries.length} 个网页端国家/地区${d.queued && d.queued.length ? '，正在优先同步：' + d.queued.join('、') : ''}${d.pending ? '，其余 ' + d.pending + ' 国将自动轮换补齐' : ''}`, 'good');
        await render();
        setTimeout(() => { if (state.section === 'prices') render().catch(() => {}); }, 2500);
      } else if (action === 'countries-reset') {
        if (!window.confirm('确定恢复默认开放国家/地区（AU / CA / HK / JP）吗？\n其他国家会从前台「国家 / 地区」下拉隐藏（价格库数据保留）。')) return;
        const d = await api('/api/admin/countries', { method: 'POST', body: { action: 'reset' } });
        toast('已恢复默认开放国家：' + (d.openCountries || []).join('、'), 'good');
        await render();
      } else if (action === 'countries-refresh') {
        const d = await api('/api/admin/countries?refresh=1');
        toast(`已刷新 PingMe 官网国家列表，共 ${Number(d.total || 0)} 个国家/地区`, 'good');
        await render();
      } else if (action === 'country-toggle') {
        const code = el.dataset.code || '';
        const enabled = el.dataset.enabled !== '1';
        if (!code) return;
        if (!enabled && !window.confirm(`确定关闭「${code}」吗？\n关闭后前台「国家 / 地区」下拉不再显示该地区（已有号码仍可在「我的号码」查看和管理，价格库数据保留）。`)) return;
        const d = await api('/api/admin/countries', { method: 'POST', body: { code, enabled } });
        toast(enabled ? `已开放 ${code}${d.queued && d.queued.length ? '，正在同步该国价格' : ''}` : `已关闭 ${code}`, 'good');
        if (state.pricesCountry === code && !enabled) state.pricesCountry = '';
        await render();
        if (enabled) setTimeout(() => { if (state.section === 'prices') render().catch(() => {}); }, 2500);
      } else if (action === 'prices-country-clear') {
        state.pricesCountry = ''; state.pricesPage = 0; await render();
      } else if (action === 'prices-search') {
        const input = $('#pricesQuery');
        state.pricesQuery = input ? input.value.trim() : '';
        state.pricesPage = 0;
        await render();
        const el = $('#pricesQuery');
        if (el) el.focus();
      } else if (action === 'prices-clear') {
        state.pricesQuery = ''; state.pricesPage = 0; await render();
      } else if (action === 'prices-toggle-changed') {
        state.pricesChangedOnly = !state.pricesChangedOnly; state.pricesPage = 0; await render();
      } else if (action === 'price-toggle-hidden') {
        const app = el.dataset.app || '';
        const nextHidden = el.dataset.hidden !== '1';
        if (!app) return;
        if (nextHidden && !window.confirm('确定在前台隐藏平台「' + app + '」吗？\n隐藏后该平台在前台项目列表搜索不到，也不能新取号（已有号码仍可查看和管理）。')) return;
        const d = await api('/api/admin/apps/visibility', { method: 'POST', body: { app, hidden: nextHidden } });
        toast(nextHidden ? '平台「' + app + '」已隐藏，前台不再显示' : '平台「' + app + '」已启用，前台恢复显示', 'good');
        await renderPrices();
      } else if (action === 'price-edit-note') {
        const app = el.dataset.app || '';
        if (!app) return;
        const notes = (state.pricesStatus && state.pricesStatus.appNotes) || {};
        const existing = notes[app.toLowerCase()] || '';
        const name = el.dataset.name || '';
        const display = name && name !== app ? name + '（' + app + '）' : app;
        openModal('平台备注说明', '备注按平台生效（同一平台所有国家行共用）：前台用户选中该平台后，会在「国家 / 地区」选择框下方显示这段说明。留空保存即清除备注。', `
          <div class="field"><label>平台</label><input value="${esc(display)}" readonly style="width:100%"></div>
          <div class="field"><label>备注说明（最多 500 字，可换行）</label><textarea id="appNoteInput" rows="5" maxlength="500" style="width:100%;resize:vertical;line-height:1.7" placeholder="例如：推荐选择英国 +44 号码，验证码到达更快；请确认平台支持所选国家/地区。">${esc(existing)}</textarea></div>`, async () => {
          const note = $('#appNoteInput').value.trim();
          const d = await api('/api/admin/apps/note', { method: 'POST', body: { app, note } });
          closeModal();
          toast(d.note ? '平台「' + app + '」备注已保存' : '平台「' + app + '」备注已清除', 'good');
          await renderPrices();
        });
      } else if (action === 'prices-prev') {
        state.pricesPage = Math.max(0, (state.pricesPage || 0) - 1); await render();
      } else if (action === 'prices-next') {
        state.pricesPage = (state.pricesPage || 0) + 1; await render();
      } else if (action === 'toggle-auto-refresh') { toggleAutoRefresh(); }
      else if (action === 'visitors-refresh') { await loadVisitors(); toast('访客记录已刷新', 'good'); }
      else if (action === 'visitors-filter') {
        const f = el && el.dataset && el.dataset.filter;
        if (['all', 'human', 'bot'].includes(f)) {
          state.visitorFilter = f;
          await loadVisitors();
        }
      }
      else if (action === 'visitor-delete') {
        if (!window.confirm('确定删除这条访客记录吗？删除后不可恢复。')) return;
        await api('/api/admin/visitor/delete', { method: 'POST', body: { id } });
        toast('该条访客记录已删除', 'good');
        await loadVisitors();
      }
      else if (action === 'close-drawer') { closeDrawer(); }
    } catch (err) { toast(err.message, 'bad'); }
  }

  /* ---------------- 事件绑定 ---------------- */
  document.addEventListener('click', (e) => {
    const nav = e.target.closest('#nav button');
    if (nav) { state.section = nav.dataset.section; render(); return; }
    const btn = e.target.closest('[data-action]');
    if (btn) { onAction(btn.dataset.action, btn); return; }
  });
  $('#refreshBtn').addEventListener('click', () => render());
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'pricesCountryFilter' && state.section === 'prices') {
      state.pricesCountry = e.target.value || '';
      state.pricesPage = 0;
      render();
    }
    if (e.target && e.target.id === 'backupFileInput') {
      const input = e.target;
      const file = input.files && input.files[0];
      input.value = '';
      if (file) handleRestoreFile(file).catch((err) => toast('读取备份文件失败：' + err.message, 'bad'));
    }
    if (e.target && e.target.id === 'orderCheckAll') {
      document.querySelectorAll('[data-order-check]').forEach((c) => { c.checked = e.target.checked; });
    }
    if (e.target && e.target.id === 'ledgerCheckAll') {
      document.querySelectorAll('[data-ledger-check]').forEach((c) => { c.checked = e.target.checked; });
    }
  });
  $('#autoRefreshBtn').addEventListener('click', toggleAutoRefresh);
  $('#autoRefreshInterval').addEventListener('change', (e) => {
    state.autoRefreshMs = Math.max(5, Number(e.target.value) || 30) * 1000;
    syncAutoRefresh();
    if (state.autoRefresh) toast(`自动刷新间隔已调整为 ${Math.round(state.autoRefreshMs / 1000)} 秒`, 'good');
  });
  $('#logoutBtn').addEventListener('click', async () => {
    try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* ignore */ }
    state.authed = false;
    state.autoRefresh = false;
    syncAutoRefresh();
    document.body.classList.remove('authed');
    $('#content').innerHTML = '';
    showLogin();
  });
  $('#loginBtn').addEventListener('click', doLogin);
  $('#adminPassword').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
  $('#modalCancel').addEventListener('click', closeModal);
  $('#modalOk').addEventListener('click', confirmModal);
  $('#modalOverlay').addEventListener('click', (e) => { if (e.target === $('#modalOverlay')) closeModal(); });
  $('#drawer').addEventListener('click', (e) => {
    if (e.target === $('#drawer')) closeDrawer();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.id === 'pricesQuery') {
      onAction('prices-search', e.target);
      return;
    }
    if (e.key === 'Enter' && e.target && /^(orders|ledger)(User|From|To)$/.test(e.target.id)) {
      onAction(e.target.id.indexOf('orders') === 0 ? 'orders-filter' : 'ledger-filter', e.target);
      return;
    }
    if (e.key === 'Escape') { closeModal(); closeDrawer(); }
  });

  api('/api/admin/session').then((d) => {
    state.authed = true;
    state.email = d.email || '';
    document.body.classList.add('authed');
    hideLogin();
    render();
  }).catch(() => showLogin());
})();
