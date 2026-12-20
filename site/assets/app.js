/* لوحة تحكم الغزالي — v2 (أدوار: مدير / موظف) */
(function () {
  'use strict';

  var S = {
    role: null, name: '', u: '', orders: [], statuses: {}, cat: null, ts: null, last: {},
    view: 'orders', f: { status: 'all', q: '', range: 'all' },
    stockQ: '', sel: {}, setupToken: '', stock: null, stockTs: 0, stockMode: 'all', countMode: false, stockBusy: false,
    returns: null, retTot: {}, retF: { range: '7', u: '' }, retBusy: false, ret: null, pickQ: '',
    perms: {}, shift: null, shifts: null, shiftF: { range: '7' }, coupons: null, couponF: null,
    people: [], picked: null, pin: '', busy: false,
    accounts: [], audit: [], auditF: { u: '', from: '', to: '' }, pinEdit: null
  };

  var ST = {
    new: { ar: 'تم التسجيل', cls: 'b-new' },
    confirmed: { ar: 'جاري التجهيز', cls: 'b-confirmed' },
    shipped: { ar: 'خرج للتوصيل', cls: 'b-shipped' },
    delivered: { ar: 'تم التسليم', cls: 'b-delivered' },
    cancelled: { ar: 'ملغي', cls: 'b-cancelled' }
  };
  var FLOW = ['new', 'confirmed', 'shipped', 'delivered'];
  var ALL_ST = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'];
  var COLMAP = { 'جديد': 'new', 'مؤكد': 'confirmed', 'تم الشحن': 'shipped', 'تم التسليم': 'delivered', 'ملغي': 'cancelled', 'ملغى': 'cancelled' };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var nf = new Intl.NumberFormat('en-US');
  function egp(n) { return '<span class="nw">' + nf.format(Math.round(Number(n) || 0)) + '</span> <span class="cur">ج.م</span>'; }
  function num(n) { return nf.format(Number(n) || 0); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  function parseDate(s) {
    if (!s) return null;
    var m = String(s).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
  }
  function dayKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function fmtDate(d) {
    if (!d) return '—';
    var now = new Date(), t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (dayKey(d) === dayKey(now)) return 'اليوم ' + t;
    var y = new Date(now.getTime() - 86400000);
    if (dayKey(d) === dayKey(y)) return 'أمس ' + t;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' · ' + t;
  }

  function api(path, body) {
    return fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin'
    }).then(function (r) { return r.json().catch(function () { return { ok: false, error: 'json' }; }); });
  }

  function parseItems(raw) {
    if (!raw) return [];
    return raw.split(/\n+/).map(function (line) {
      line = line.trim();
      if (!line) return null;
      var parts = line.split(/\s+[—–-]\s+/);
      var name = parts.shift().replace(/^\d+\)\s*/, '').trim();
      var o = { name: name, size: '', color: '', qty: 1, price: 0 };
      parts.forEach(function (p) {
        var m = p.split(':');
        if (m.length < 2) { var bare = arDigits(p); if (bare) o.price = bare; return; }
        var k = m[0].trim(), v = m.slice(1).join(':').trim();
        if (/المقاس/.test(k)) o.size = v;
        else if (/اللون/.test(k)) o.color = v;
        else if (/الكمية/.test(k)) o.qty = arDigits(v) || 1;
        else if (/ج\.م|السعر/.test(k)) o.price = arDigits(v);
      });
      return o;
    }).filter(Boolean);
  }
  function arDigits(s) {
    return Number(String(s).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/[^\d.]/g, '')) || 0;
  }

  function mapOrder(r) {
    var g = function (k) { var v = r[k]; return v === undefined || v === null ? '' : v; };
    var id = String(g('رقم الأوردر')).trim();
    var ov = S.statuses[id];
    return {
      id: id, at: parseDate(g('التاريخ')), raw: g('التاريخ'),
      name: String(g('الاسم')).trim() || 'بدون اسم',
      phone: String(g('الموبايل')).trim(), phone2: String(g('موبايل 2')).trim(),
      gov: String(g('المحافظة')).trim(), city: String(g('المدينة/المركز')).trim(),
      area: String(g('الحي/المنطقة')).trim(), street: String(g('الشارع')).trim(),
      building: String(g('رقم العمارة')).trim(), floor: String(g('الدور')).trim(),
      apt: String(g('الشقة')).trim(), landmark: String(g('علامة مميزة')).trim(),
      slot: String(g('وقت التوصيل')).trim(),
      itemsRaw: String(g('القطع')), items: parseItems(String(g('القطع'))),
      count: Number(g('عدد القطع')) || 0,
      subtotal: Number(g('المجموع الفرعي')) || 0, discount: Number(g('الخصم')) || 0, extra: Number(g('خصم إضافي')) || 0,
      shipping: Number(g('الشحن')) || 0, total: Number(g('الإجمالي')) || 0,
      hasMoney: r['الإجمالي'] !== undefined,
      pay: String(g('طريقة الدفع')).trim(), lang: String(g('اللغة')).trim(),
      status: (ov && ov.status) || COLMAP[String(g('الحالة')).trim()] || 'new',
      note: String(g('ملاحظات')).trim(),
      statusNote: (ov && ov.note) || '', statusAt: (ov && ov.at) || '',
      last: S.last[id] || null
    };
  }

  function loadData() {
    return api('/api/data').then(function (d) {
      if (!d.ok) throw new Error(d.error || 'data');
      S.role = d.role || S.role;
      S.name = d.name || S.name;
      S.last = d.last || {};
      S.statuses = d.statuses || {};
      S.orders = (d.orders || []).map(mapOrder).filter(function (o) { return o.id; });
      S.orders.sort(function (a, b) { return (b.at ? b.at.getTime() : 0) - (a.at ? a.at.getTime() : 0); });
      S.ts = d.ts;
      if (!S.nInit) notifyInit(); else notifyDiff();
    });
  }
  function loadCat() {
    if (S.cat) return Promise.resolve(S.cat);
    return api('/api/catalogue').then(function (d) { if (d.ok) S.cat = d.catalogue; return S.cat; }).catch(function () { return null; });
  }

  function codeOfProduct(p) { return String((p && p.id) || '').toUpperCase(); }
  var nameToCode = null;
  function buildCodeMap() {
    nameToCode = {};
    var ps = (S.cat && S.cat.products) || [];
    ps.forEach(function (p) { var ar = (p.name && p.name.ar || '').trim(); if (ar) nameToCode[ar] = codeOfProduct(p); });
  }
  function codeForName(name) {
    if (!nameToCode) buildCodeMap();
    return nameToCode[String(name || '').trim()] || '';
  }
  function nameForCode(code) {
    var ps = (S.cat && S.cat.products) || [];
    var up = String(code || '').toUpperCase();
    for (var i = 0; i < ps.length; i++) if (codeOfProduct(ps[i]) === up) return (ps[i].name && ps[i].name.ar) || '';
    return '';
  }
  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast('اتنسخ ' + txt); }, function () { toast(txt); });
    } else { toast(txt); }
  }

  function inRange(o, range) {
    if (range === 'all') return true;
    if (!o.at) return false;
    var now = new Date(), days = range === 'today' ? 0 : range === '7' ? 6 : 29;
    return o.at >= new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  }
  function statusBadge(st) { var s = ST[st] || ST.new; return '<span class="badge ' + s.cls + '">' + s.ar + '</span>'; }
  function colorName(key) {
    if (!key) return '';
    var c = S.cat && S.cat.colours;
    if (Array.isArray(c)) { for (var i = 0; i < c.length; i++) if (c[i] && c[i].key === key && c[i].ar) return c[i].ar; }
    var map = { olive: 'زيتي', tan: 'بني فاتح', brown: 'بني', black: 'أسود', beige: 'بيج', grey: 'رمادي', navy: 'كحلي', lightblue: 'أزرق فاتح', pink: 'وردي', white: 'أبيض', green: 'أخضر', red: 'أحمر', blue: 'أزرق', cream: 'كريمي', maroon: 'نبيتي', mustard: 'أصفر خردلي', purple: 'بنفسجي' };
    return map[key] || key;
  }
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function sum(a, f) { return a.reduce(function (x, y) { return x + (f(y) || 0); }, 0); }

  function showGate(mode) {
    $('#app').hidden = true; $('#gate').hidden = false;
    $('#whoStep').hidden = mode !== 'login';
    $('#pinStep').hidden = true;
    $('#setupForm').hidden = mode !== 'setup';
    $('#gateSub').textContent = mode === 'setup' ? 'أول دخول: اعمل حساب المدير.' : 'اختار اسمك واكتب الرقم السري.';
    if (mode === 'login') loadRoster();
    if (mode === 'setup') setTimeout(function () { var f = $('#setupName'); if (f) f.focus(); }, 60);
  }
  function loadRoster() {
    var g = $('#whoGrid');
    g.innerHTML = '<div class="who-load">بيتحمّل…</div>';
    api('/api/roster').then(function (d) {
      S.people = (d && d.people) || [];
      if (!S.people.length) { g.innerHTML = '<div class="who-load">مفيش حسابات لسه. اكلم المدير.</div>'; return; }
      g.innerHTML = S.people.map(function (p) {
        return '<button class="who-chip" type="button" data-u="' + esc(p.u) + '">' + esc(p.name) + '</button>';
      }).join('');
      $$('.who-chip', g).forEach(function (b) {
        b.onclick = function () { pickWho(b.getAttribute('data-u')); };
      });
    }).catch(function () { g.innerHTML = '<div class="who-load">تعذّر التحميل.</div>'; });
  }
  function pickWho(u) {
    var p = S.people.filter(function (x) { return x.u === u; })[0];
    if (!p) return;
    S.picked = p; S.pin = '';
    $('#whoStep').hidden = true; $('#pinStep').hidden = false;
    $('#pinName').textContent = p.name;
    $('#loginErr').textContent = '';
    var pi = $('#pinInput');
    if (pi) { pi.value = ''; setTimeout(function () { pi.focus(); }, 80); }
  }
  function submitPin() {
    if (S.busy || !S.picked) return;
    var el = $('#pinInput');
    var pin = el ? String(el.value || '') : String(S.pin || '');
    if (!pin) { $('#loginErr').textContent = 'اكتب كلمة السر.'; return; }
    S.busy = true;
    $('#loginErr').textContent = '';
    api('/api/login', { u: S.picked.u, pin: pin }).then(function (r) {
      S.busy = false;
      if (r.ok) { S.role = r.role; S.name = r.name; S.u = r.u || S.u; S.perms = r.perms || {}; S.pin = ''; if (el) el.value = ''; return start(); }
      if (el) { el.value = ''; el.focus(); }
      if (r.error === 'locked') $('#loginErr').textContent = 'كلمة السر غلط كتير. استنى ' + (r.wait >= 60 ? Math.ceil(r.wait / 60) + ' دقيقة' : r.wait + ' ثانية') + ' وجرّب تاني.';
      else if (r.error === 'bad') $('#loginErr').textContent = r.left ? 'كلمة السر غلط. باقي ' + r.left + ' محاولات.' : 'كلمة السر غلط.';
      else if (r.error === 'rate') $('#loginErr').textContent = 'محاولات كتير، استنى دقيقة.';
      else $('#loginErr').textContent = 'حصلت مشكلة، جرّب تاني.';
    }).catch(function () { S.busy = false; $('#loginErr').textContent = 'حصلت مشكلة، جرّب تاني.'; });
  }
  function boot() {
    var qs = new URLSearchParams(location.search);
    if (qs.get('setup')) { S.setupToken = qs.get('setup'); history.replaceState({}, '', location.pathname + location.hash); }
    api('/api/session').then(function (d) {
      if (d.authed) { S.role = d.role; S.name = d.name; S.u = d.u; S.perms = d.perms || {}; return start(); }
      if (S.setupToken) return showGate('setup');
      showGate(d.needsSetup ? 'setup' : 'login');
    }).catch(function () { showGate('login'); });
  }
  /* ---------------- new-order notifications ---------------- */
  var POLL_MS = 45000, pollT = null;
  function nread(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }
  function nwrite(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function nKey(t) { return 'gz:' + t + ':' + (S.u || 'me'); }

  function notifyInit() {
    S.known = nread(nKey('known'), null);
    S.unread = nread(nKey('unread'), []) || [];
    if (!S.known) {
      S.known = S.orders.map(function (o) { return o.id; });
      S.unread = [];
      nwrite(nKey('known'), S.known);
      nwrite(nKey('unread'), S.unread);
    }
    S.nInit = true;
    renderBell();
  }

  function notifyDiff() {
    var fresh = [];
    S.orders.forEach(function (o) {
      if (S.known.indexOf(o.id) < 0) { S.known.push(o.id); fresh.push(o); }
    });
    if (S.known.length > 800) S.known = S.known.slice(-800);
    nwrite(nKey('known'), S.known);
    if (!fresh.length) { renderBell(); return; }
    fresh.forEach(function (o) { if (S.unread.indexOf(o.id) < 0) S.unread.push(o.id); });
    nwrite(nKey('unread'), S.unread);
    renderBell();
    showNewBanner(fresh);
    try { if (navigator.vibrate) navigator.vibrate(70); } catch (e) {}
  }

  function bellOrder(id) { return S.orders.filter(function (o) { return o.id === id; })[0] || null; }

  function markRead(id) {
    var i = (S.unread || []).indexOf(id);
    if (i < 0) return;
    S.unread.splice(i, 1);
    nwrite(nKey('unread'), S.unread);
    renderBell();
  }

  function timeAgo(d) {
    if (!d) return '';
    var m = Math.round((Date.now() - d.getTime()) / 60000);
    if (m < 1) return 'الآن';
    if (m < 60) return 'منذ ' + m + ' دقيقة';
    var hh = Math.round(m / 60);
    if (hh < 24) return 'منذ ' + hh + ' ساعة';
    return 'منذ ' + Math.round(hh / 24) + ' يوم';
  }

  function renderBell() {
    var b = $('#bellCount'); if (!b) return;
    if (S.unread && S.orders) {
      var live = S.unread.filter(function (id) { return S.orders.some(function (o) { return o.id === id; }); });
      if (live.length !== S.unread.length) { S.unread = live; nwrite(nKey('unread'), S.unread); }
    }
    var n = (S.unread || []).length;
    b.hidden = n === 0;
    b.textContent = n > 99 ? '99+' : String(n);
    var p = $('#bellPanel');
    if (p && !p.hidden) paintBell();
  }

  function paintBell() {
    var p = $('#bellPanel'); if (!p) return;
    var items = (S.unread || []).map(bellOrder).filter(Boolean);
    var h = '<div class="bell-h"><span>أوردرات جديدة</span>' +
      (items.length ? '<button class="bell-clear" id="bellAll" type="button">مسح الكل</button>' : '') + '</div>';
    if (!items.length) h += '<div class="bell-empty">لا يوجد جديد</div>';
    else h += '<div class="bell-list">' + items.map(function (o) {
      return '<button class="bell-item" type="button" data-bell="' + esc(o.id) + '">' +
        '<span class="bi-top"><b>' + esc(o.name) + '</b>' +
        (o.hasMoney ? '<em class="bi-money">' + egp(o.total) + '</em>' : '') + '</span>' +
        '<span class="bi-sub">' + esc(o.id) + (o.gov ? ' · ' + esc(o.gov) : '') + ' · ' + timeAgo(o.at) + '</span></button>';
    }).join('') + '</div>';
    p.innerHTML = h;
    var all = $('#bellAll');
    if (all) all.onclick = function (e) { e.stopPropagation(); S.unread = []; nwrite(nKey('unread'), S.unread); renderBell(); paintBell(); };
    $$('[data-bell]').forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute('data-bell');
        markRead(id); p.hidden = true; openOrder(id);
      };
    });
  }

  function showNewBanner(list) {
    var el = $('#newBanner'); if (!el) return;
    var o = list[0];
    var more = list.length > 1 ? ' <i>+' + (list.length - 1) + '</i>' : '';
    el.innerHTML = '<span class="nb-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3a5 5 0 0 0-5 5v3.2c0 .8-.3 1.6-.9 2.2L5 15h14l-1.1-1.6c-.6-.6-.9-1.4-.9-2.2V8a5 5 0 0 0-5-5Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9.6 18a2.4 2.4 0 0 0 4.8 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></span>' +
      '<span class="nb-tx"><b>أوردر جديد' + more + '</b><span>' + esc(o.name) + ' · ' + esc(o.id) + (o.hasMoney ? ' · ' + egp(o.total) : '') + '</span></span>' +
      '<button class="nb-x" type="button" aria-label="إغلاق">✕</button>';
    el.hidden = false;
    clearTimeout(el._h);
    el._h = setTimeout(function () { el.hidden = true; }, 20000);
    el.onclick = function (e) {
      if (e.target.closest('.nb-x')) { el.hidden = true; return; }
      el.hidden = true; markRead(o.id); openOrder(o.id);
    };
  }

  function anTick() {
    if (S.view === 'visitors' && S.u) loadVisitors();
  }
  function syncPerms() {
    if (S.role === 'manager') return;
    api('/api/session').then(function (d) {
      if (!d || !d.authed) return;
      var next = d.perms || {};
      if (JSON.stringify(next) === JSON.stringify(S.perms || {})) return;
      S.perms = next;
      applyRole();
      route();
      toast('صلاحياتك اتحدثت');
    }).catch(function () {});
  }
  function startPolling() {
    if (pollT) return;
    pollT = setInterval(function () {
      if (document.hidden || !S.u) return;
      refresh(true);
      syncPerms();
    }, POLL_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && S.u) refresh(true); });
  }

  function start() {
    $('#gate').hidden = true; $('#app').hidden = false;
    applyRole();
    if (!location.hash) location.hash = S.role === 'manager' ? '#/overview' : '#/orders';
    route();
    refresh(true);
    startPolling();
    shiftLoad();
    loadCat().then(function () { buildCodeMap(); if (S.view !== 'stock') render(); });
  }

  var NAV_ALL = [['overview', 'نظرة عامة'], ['orders', 'الأوردرات'], ['returns', 'المرتجعات'], ['stock', 'المخزون'], ['addproduct', 'إضافة منتج'], ['customers', 'العملاء'], ['employees', 'الموظفين'], ['shifts', 'الشيفتات'], ['coupons', 'الكوبونات'], ['reviews', 'التقييمات'], ['reports', 'التقارير'], ['visitors', 'الزوار'], ['activity', 'سجل التغييرات'], ['settings', 'الإعدادات']];
  var VIEW_PERM = { reports: 'reports', orders: 'ordersView', returns: 'returns', stock: 'stock', addproduct: 'addProduct', customers: 'customersView', employees: 'employeesView', coupons: 'coupons', shifts: 'shiftsView', reviews: 'reviews', visitors: 'analytics', activity: 'auditView' };
  function viewAllowed(v) {
    if (v === 'overview') return S.role === 'manager';
    var need = VIEW_PERM[v];
    return !need || hasPerm(need);
  }
  function applyRole() {
    var nav = NAV_ALL.filter(function (n) { return viewAllowed(n[0]); });
    $('#nav').innerHTML = nav.map(function (n) {
      return '<a class="nav-item" data-view="' + n[0] + '" href="#/' + n[0] + '"><span>' + n[1] + '</span>' +
        (n[0] === 'orders' ? '<b class="nav-badge" id="navOrders">0</b>' : '') + '</a>';
    }).join('');
    $('.side-user').textContent = S.name ? (S.name + (S.role === 'manager' ? ' · مدير' : ' · موظف')) : (S.role === 'manager' ? 'مدير' : 'موظف');
    $('.side-tag').textContent = S.role === 'manager' ? 'لوحة الإدارة' : 'لوحة الموظفين';
  }

  function refresh(silent) {
    var b = $('#refreshBtn'); if (b) b.classList.add('spinning');
    var ae = document.activeElement;
    var keepForm = S.view === 'coupons' && S.couponOpen && ae && ae.closest && ae.closest('#cpForm');
    return loadData().then(function () {
      if (!keepForm) render();
      if (!silent) toast('تم تحديث البيانات');
    }).catch(function (e) {
      if (String(e.message) === 'auth') return showGate('login');
      if (!silent) toast('تعذّر التحديث، جرّب تاني');
    }).then(function () { if (b) setTimeout(function () { b.classList.remove('spinning'); }, 400); });
  }

  var TITLES = {
    overview: ['نظرة عامة', 'ملخص المتجر والأرقام'],
    orders: ['الأوردرات', 'ابحث عن أوردر، غيّر حالته، اطبع البوليسة'],
    customers: ['العملاء', 'العملاء مجمّعين من أوردراتهم'],
    returns: ['المرتجعات', 'سجّل المرتجع ورجّع القطعة للمخزون'],
    stock: ['المخزون', 'أرصدة كل مقاس وجرد سريع'],
    addproduct: ['إضافة منتج', 'منتج جديد يظهر في المتجر'],
    employees: ['الموظفون', 'حساب لكل موظف بكلمة سر من ٤ حروف على الأقل'],
    shifts: ['الشيفتات', 'حضور وانصراف الموظفين وساعات العمل'],
    coupons: ['الكوبونات', 'أكواد خصم بتتحقق في السيرفر'],
    reviews: ['التقييمات', 'راجع تقييمات العملاء وانشرها أو ارد عليها'],
    reports: ['التقارير', 'المبيعات والأرباح وأفضل المنتجات'],
    visitors: ['الزوار', 'كام واحد في المتجر دلوقتي ومن فين جايين'],
    activity: ['سجل التغييرات', 'مين غيّر إيه وامتى'],
    settings: ['الإعدادات', 'الوصول ومصادر البيانات']
  };
  function toggleSide(force) {
    var s = $('#side'), sc = $('#sideScrim');
    var on = force === undefined ? !s.classList.contains('open') : !!force;
    s.classList.toggle('open', on);
    if (sc) sc.classList.toggle('on', on);
    document.body.style.overflow = on ? 'hidden' : '';
  }

  function route() {
    var v = (location.hash || '').replace('#/', '');
    var allowed = NAV_ALL.map(function (n) { return n[0]; }).filter(viewAllowed);
    if (!allowed.length) { S.view = 'none'; render(); return; }
    if (allowed.indexOf(v) < 0) v = allowed[0];
    S.view = v;
    if (v === 'employees') loadAccounts();
    if (v === 'activity') loadAudit();
    if (v === 'returns') { if (!S.accounts.length && S.role === 'manager') loadAccounts(); loadReturns(); }
    if (v === 'stock' || v === 'overview') loadStock();
    if (v === 'shifts') loadShifts();
    if (v === 'coupons') loadCoupons();
    if (v === 'reviews') loadReviews();
    if (v === 'visitors') loadVisitors();
    if (v === 'reports') loadReports();
    $$('.nav-item').forEach(function (a) {
      a.classList.toggle('on', a.getAttribute('data-view') === v);
      a.onclick = function () { toggleSide(false); };
    });
    $('#viewTitle').textContent = TITLES[v][0];
    $('#viewSub').textContent = TITLES[v][1];
    $('#side').classList.remove('open');
    var sc0 = $('#sideScrim'); if (sc0) sc0.classList.remove('on');
    document.body.style.overflow = '';
    render();
  }

  function render() {
    var html = '';
    if (S.view === 'none') {
      $('#viewTitle').textContent = 'الصلاحيات';
      $('#viewSub').textContent = 'محتاج المدير يفعّل لك شاشة';
      $('#content').innerHTML = '<div class="card empty" style="padding:34px"><b>مفيش شاشات مفتوحة لحسابك</b><span>كلم المدير يفعّل الصلاحيات اللي محتاجها من شاشة الموظفين.</span></div>';
      return;
    }
    if (S.view === 'overview') html = viewOverview();
    else if (S.view === 'orders') html = viewOrders();
    else if (S.view === 'customers') html = viewCustomers();
    else if (S.view === 'returns') html = viewReturns();
    else if (S.view === 'shifts') html = viewShifts();
    else if (S.view === 'coupons') html = viewCoupons();
    else if (S.view === 'reviews') html = viewReviews();
    else if (S.view === 'visitors') html = viewVisitors();
    else if (S.view === 'reports') html = viewReports();
    else if (S.view === 'stock') html = viewStock();
    else if (S.view === 'addproduct') html = viewAddProduct();
    else if (S.view === 'employees') html = viewEmployees();
    else if (S.view === 'activity') html = viewActivity();
    else html = viewSettings();
    $('#content').innerHTML = html;
    wire();
    var nb = $('#navOrders'); if (nb) nb.textContent = S.orders.filter(function (o) { return o.status === 'new'; }).length;
    $('#stamp').textContent = S.ts ? 'آخر تحديث ' + fmtDate(parseDate(S.ts)) : '';
    updateSelBar();
  }

  /* ---------------- orders (counter view) ---------------- */
  function viewOrders() {
    var list = filtered();
    var h = '<div class="counter-top">';
    h += '<div class="search big"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm6-2 5 5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>' +
      '<input id="q" type="search" placeholder="اسم، موبايل، رقم أوردر، أو كود منتج" value="' + esc(S.f.q) + '"></div>';
    h += '<select class="sel" id="range"><option value="all"' + (S.f.range === 'all' ? ' selected' : '') + '>كل الفترة</option>' +
      '<option value="today"' + (S.f.range === 'today' ? ' selected' : '') + '>النهارده</option>' +
      '<option value="7"' + (S.f.range === '7' ? ' selected' : '') + '>٧ أيام</option>' +
      '<option value="30"' + (S.f.range === '30' ? ' selected' : '') + '>٣٠ يوم</option></select></div>';

    var base = S.orders.filter(function (o) { return inRange(o, S.f.range) && matchQ(o); });
    h += '<div class="chips big" style="margin:10px 0 14px">';
    h += chip('all', 'الكل', base.length);
    ALL_ST.forEach(function (k) { h += chip(k, ST[k].ar, base.filter(function (o) { return o.status === k; }).length); });
    h += '</div>';

    h += '<div class="olist">';
    if (!list.length) h += '<div class="card empty"><b>مفيش أوردرات</b>مفيش حاجة مطابقة للبحث أو الفلتر ده.</div>';
    else list.forEach(function (o) { h += orderRow(o); });
    h += '</div>';
    h += '<div class="selbar" id="selbar" hidden><span id="selCount"></span>' +
      (hasPerm('print') ? '<button class="btn btn-primary" id="printSel" type="button">طباعة البوليصات</button>' : '') +
      '<button class="btn btn-ghost" id="clearSel" type="button">إلغاء</button></div>';
    return h;
  }
  function chip(k, label, n) {
    return '<button class="chip' + (S.f.status === k ? ' on' : '') + '" data-st="' + k + '">' + label + ' <span class="n">' + n + '</span></button>';
  }
  function matchQ(o) {
    var q = S.f.q.trim().toLowerCase();
    if (!q) return true;
    if ((o.name + ' ' + o.phone + ' ' + o.id + ' ' + o.gov + ' ' + o.city).toLowerCase().indexOf(q) > -1) return true;
    var codeName = nameForCode(q);
    return !!(codeName && o.items.some(function (it) { return it.name === codeName; }));
  }
  function filtered() {
    return S.orders.filter(function (o) {
      if (S.f.status !== 'all' && o.status !== S.f.status) return false;
      if (!inRange(o, S.f.range)) return false;
      return matchQ(o);
    });
  }

  function orderRow(o) {
    var on = !!S.sel[o.id];
    var h = '<div class="orow' + (S.role === 'manager' ? ' mgr' : '') + (on ? ' picked' : '') + '" data-id="' + esc(o.id) + '">';
    h += '<label class="pick"><input type="checkbox" data-sel="' + esc(o.id) + '"' + (on ? ' checked' : '') + '></label>';
    h += '<div class="omain"><div class="oid">' + esc(o.id) + '</div><div class="oname">' + esc(o.name) + '</div>' +
      '<div class="ophone" dir="ltr">' + esc(o.phone) + '</div></div>';
    h += '<div class="ometa"><div class="oarea">' + esc(o.gov || '—') + '<span>' + esc(o.area || o.city || '') + '</span></div>';
    if (S.role === 'manager') h += '<div class="omoney">' + (o.hasMoney ? egp(o.total) : '—') + '</div>';
    h += '</div>';
    if (hasPerm('ordersStatus')) h += '<button class="stbtn ' + ST[o.status].cls + '" data-status="' + esc(o.id) + '" type="button">' + ST[o.status].ar + '</button>';
    else h += '<span class="stbtn ' + ST[o.status].cls + '">' + ST[o.status].ar + '</span>';
    if (hasPerm('print')) h += '<button class="icon-btn prt" data-print="' + esc(o.id) + '" type="button" title="طباعة البوليسة">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M7 14h10v7H7z" stroke="currentColor" stroke-width="1.7" fill="none"/></svg></button>';
    return h + '</div>';
  }

  function updateSelBar() {
    var n = Object.keys(S.sel).filter(function (k) { return S.sel[k]; }).length;
    var bar = $('#selbar'); if (!bar) return;
    bar.hidden = n === 0;
    if (n) $('#selCount').textContent = n + ' أوردر محدد';
  }

  function openStatusSheet(id) {
    var o = S.orders.filter(function (x) { return x.id === id; })[0];
    if (!o) return;
    var h = '<div class="sheet-h"><b>حالة الأوردر ' + esc(o.id) + '</b><button class="icon-btn" id="sheetX" type="button">✕</button></div><div class="sheet-b">';
    ALL_ST.forEach(function (k) {
      h += '<button class="stat-opt ' + ST[k].cls + (k === o.status ? ' cur' : '') + '" data-pick="' + k + '" type="button">' +
        '<span>' + ST[k].ar + '</span>' + (k === o.status ? '<em>الحالة الحالية</em>' : '') + '</button>';
    });
    h += '</div>';
    $('#sheet').innerHTML = h;
    $('#sheetWrap').hidden = false;
    $('#sheetX').onclick = closeSheet;
    $$('[data-pick]', $('#sheet')).forEach(function (b) {
      b.onclick = function () { var st = b.getAttribute('data-pick'); closeSheet(); setStatus(id, st); };
    });
  }
  function closeSheet() { $('#sheetWrap').hidden = true; }

  function setStatus(id, st) {
    var o = S.orders.filter(function (x) { return x.id === id; })[0];
    if (!o) return;
    api('/api/status', { order_id: id, status: st }).then(function (r) {
      if (!r.ok) return toast('مقدرتش أحفظ الحالة');
      o.status = st; o.statusAt = r.at || new Date().toISOString();
      S.statuses[id] = { status: st, at: o.statusAt };
      toast('تم: ' + ST[st].ar);
      render();
    });
  }

  /* ---------------- overview ---------------- */
  function viewOverview() {
    var now = new Date();
    var today = S.orders.filter(function (o) { return o.at && dayKey(o.at) === dayKey(now); });
    var todayRev = sum(today.filter(function (o) { return o.status !== 'cancelled'; }), function (o) { return o.total; });
    var pending = S.orders.filter(function (o) { return o.status === 'new'; });
    var d30 = S.orders.filter(function (o) { return inRange(o, '30') && o.status !== 'cancelled'; });
    var aov = d30.length ? sum(d30, function (o) { return o.total; }) / d30.length : 0;
    var h = '<div class="grid kpis" style="margin-bottom:14px">';
    h += kpi('أوردرات النهارده', num(today.length), today.length ? 'آخر أوردر ' + fmtDate(today[0].at) : 'لا أوردرات لسه', '');
    h += kpi('إيراد النهارده', egp(todayRev), today.length + ' أوردر', 'g');
    h += kpi('مستني تأكيد', num(pending.length), pending.length ? 'محتاجين متابعة' : 'كله متأكد', 'i');
    h += kpi('متوسط الأوردر', egp(aov), 'آخر ٣٠ يوم · ' + egp(sum(d30, function (o) { return o.total; })), 'o');
    h += '</div>';
    h += overviewAlerts();
    h += '<div class="grid two" style="margin-bottom:14px">';
    h += '<section class="card"><div class="card-h"><h3>إيراد آخر ١٤ يوم</h3><span class="hint">' + egp(rev14()) + '</span></div><div class="card-b">' + chart14() + '</div></section>';
    h += '<section class="card"><div class="card-h"><h3>حالة الأوردرات</h3><span class="hint">' + num(S.orders.length) + ' أوردر</span></div><div class="card-b">' + statusList() + '</div></section>';
    h += '</div>';
    h += '<div class="grid three" style="margin-bottom:14px">';
    h += '<section class="card"><div class="card-h"><h3>أكثر المحافظات</h3></div><div class="card-b">' + govList() + '</div></section>';
    h += '<section class="card"><div class="card-h"><h3>أكثر المنتجات</h3></div><div class="card-b">' + productList() + '</div></section>';
    h += '<section class="card"><div class="card-h"><h3>أرقام سريعة</h3></div><div class="card-b">' + quickStats() + '</div></section>';
    h += '</div>';
    return h;
  }
  function kpi(label, val, sub, cls) {
    return '<div class="card kpi ' + cls + '"><span class="lbl">' + label + '</span><span class="val">' + val + '</span><span class="sub">' + sub + '</span></div>';
  }
  function rev14() {
    var out = 0;
    for (var i = 13; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      out += sum(S.orders.filter(function (o) { return o.at && dayKey(o.at) === dayKey(d) && o.status !== 'cancelled'; }), function (o) { return o.total; });
    }
    return out;
  }
  function chart14() {
    var days = [], vals = [];
    for (var i = 13; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      days.push(d);
      vals.push(sum(S.orders.filter(function (o) { return o.at && dayKey(o.at) === dayKey(d) && o.status !== 'cancelled'; }), function (o) { return o.total; }));
    }
    var W = 520, H = 180, pad = 26, max = Math.max.apply(null, vals.concat([1])), step = (W - pad * 2) / (vals.length - 1);
    var pts = vals.map(function (v, i) { return [pad + i * step, H - pad - (v / max) * (H - pad * 2)]; });
    var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    var area = line + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (H - pad) + ' L' + pts[0][0].toFixed(1) + ' ' + (H - pad) + ' Z';
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img"><defs><linearGradient id="gfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#6E2B4A" stop-opacity=".18"/><stop offset="100%" stop-color="#6E2B4A" stop-opacity="0"/></linearGradient></defs>';
    for (var g = 0; g <= 2; g++) svg += '<line class="grid-l" x1="' + pad + '" y1="' + (pad + (g * (H - pad * 2)) / 2) + '" x2="' + (W - pad) + '" y2="' + (pad + (g * (H - pad * 2)) / 2) + '"/>';
    svg += '<path class="area" d="' + area + '"/><path class="line" d="' + line + '"/>';
    pts.forEach(function (p, i) { if (vals[i] > 0) svg += '<circle class="pt" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3"/>'; });
    svg += '<text x="' + pad + '" y="' + (H - 6) + '">' + days[0].getDate() + ' ' + MONTHS[days[0].getMonth()] + '</text>';
    svg += '<text x="' + (W - pad) + '" y="' + (H - 6) + '" text-anchor="end">النهارده</text></svg>';
    return '<div class="chart">' + svg + '</div>';
  }
  function statusList() {
    var total = S.orders.length || 1;
    return ALL_ST.map(function (k) {
      var n = S.orders.filter(function (o) { return o.status === k; }).length, pct = Math.round((n / total) * 100);
      return '<div class="lrow"><span class="n">' + n + '</span><div class="t"><b>' + ST[k].ar + '</b><div class="bar"><i style="width:' + pct + '%"></i></div></div><span class="v muted">' + pct + '%</span></div>';
    }).join('');
  }
  function govList() {
    var m = {};
    S.orders.filter(function (o) { return o.status !== 'cancelled'; }).forEach(function (o) { var k = o.gov || 'غير محدد'; m[k] = m[k] || { n: 0, v: 0 }; m[k].n++; m[k].v += o.total; });
    var rows = Object.keys(m).map(function (k) { return { k: k, v: m[k].v, n: m[k].n }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 5);
    if (!rows.length) return '<div class="empty">لا بيانات لسه</div>';
    var max = rows[0].v || 1;
    return rows.map(function (r, i) {
      return '<div class="lrow"><span class="n">' + (i + 1) + '</span><div class="t"><b>' + esc(r.k) + '</b><div class="bar gold"><i style="width:' + Math.round((r.v / max) * 100) + '%"></i></div></div><span class="v">' + egp(r.v) + '</span></div>';
    }).join('');
  }
  function productList() {
    var m = {};
    S.orders.filter(function (o) { return o.status !== 'cancelled'; }).forEach(function (o) {
      o.items.forEach(function (it) { m[it.name] = m[it.name] || { q: 0, v: 0 }; m[it.name].q += it.qty || 1; m[it.name].v += (it.price || 0) * (it.qty || 1); });
    });
    var rows = Object.keys(m).map(function (k) { return { k: k, q: m[k].q, v: m[k].v }; }).sort(function (a, b) { return b.q - a.q; }).slice(0, 5);
    if (!rows.length) return '<div class="empty">لا مبيعات لسه</div>';
    return rows.map(function (r, i) {
      var code = codeForName(r.k);
      return '<div class="lrow"><span class="n">' + (i + 1) + '</span><div class="t"><b>' + esc(r.k) + '</b><span>' + (code ? esc(code) + ' · ' : '') + egp(r.v) + '</span></div><span class="v">' + r.q + ' قطعة</span></div>';
    }).join('');
  }
  function quickStats() {
    var act = S.orders.filter(function (o) { return o.status !== 'cancelled'; });
    var cities = {}; act.forEach(function (o) { if (o.city) cities[o.city] = 1; });
    return '<div class="kv" style="grid-template-columns:1fr auto">' +
      '<dt>قطع مبيعة</dt><dd>' + num(sum(act, function (o) { return o.count; })) + '</dd>' +
      '<dt>مدن مختلفة</dt><dd>' + num(Object.keys(cities).length) + '</dd>' +
      '<dt>إجمالي الشحن</dt><dd>' + egp(sum(act, function (o) { return o.shipping; })) + '</dd>' +
      '<dt>خصومات</dt><dd>' + egp(sum(act, function (o) { return o.discount; })) + '</dd>' +
      '<dt>أوردرات ملغية</dt><dd>' + num(S.orders.length - act.length) + '</dd></div>';
  }

  /* ---------------- customers ---------------- */
  function viewCustomers() {
    var m = {};
    S.orders.forEach(function (o) {
      var k = o.phone || o.name;
      if (!m[k]) m[k] = { name: o.name, phone: o.phone, gov: o.gov, n: 0, v: 0, last: null };
      var c = m[k]; c.n++; if (o.status !== 'cancelled') c.v += o.total;
      if (!c.last || (o.at && o.at > c.last)) c.last = o.at;
    });
    var rows = Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.v - a.v; });
    var h = '<div class="grid kpis" style="margin-bottom:14px">';
    h += kpi('عدد العملاء', num(rows.length), 'مجمّعين بالموبايل', '');
    h += kpi('عملاء متكررين', num(rows.filter(function (c) { return c.n > 1; }).length), 'أكتر من أوردر', 'g');
    h += kpi('متوسط قيمة العميل', egp(rows.length ? sum(rows, function (c) { return c.v; }) / rows.length : 0), 'الإنفاق ÷ العملاء', 'i');
    h += kpi('إجمالي الإنفاق', egp(sum(rows, function (c) { return c.v; })), 'بدون الملغية', 'o');
    h += '</div><section class="card"><div class="card-h"><h3>العملاء</h3></div>';
    if (!rows.length) return h + '<div class="empty"><b>لا عملاء</b></div></section>';
    h += '<div class="tbl-wrap"><table><thead><tr><th>العميل</th><th>المحافظة</th><th>أوردرات</th><th>الإنفاق</th><th>آخر أوردر</th></tr></thead><tbody>';
    rows.forEach(function (c) {
      h += '<tr data-phone="' + esc(c.phone) + '"><td><div class="cust"><b>' + esc(c.name) + '</b><span>' + esc(c.phone) + '</span></div></td>' +
        '<td>' + esc(c.gov || '—') + '</td><td><b>' + c.n + '</b></td><td class="money">' + egp(c.v) + '</td><td class="muted">' + fmtDate(c.last) + '</td></tr>';
    });
    return h + '</tbody></table></div></section>';
  }

  /* ---------------- stock ---------------- */
  /* ---------------- stock (counts + جرد) ---------------- */
  function loadStock() {
    if (S.stockBusy) return Promise.resolve(S.stock);
    S.stockBusy = true;
    return api('/api/stock').then(function (d) {
      S.stockBusy = false;
      if (d && d.ok) { S.stock = d.products || []; S.stockTs = d.ts || 0; if (S.view === 'stock' || S.view === 'overview') render(); }
      return S.stock;
    }).catch(function () { S.stockBusy = false; return S.stock; });
  }

  function stockState(p) {
    var sizes = p.sizes || [], out = 0, low = 0, unk = 0;
    sizes.forEach(function (s) {
      var q = p.qty ? p.qty[s] : null;
      if (q === null || q === undefined) unk++; else if (q === 0) out++; else if (q <= 2) low++;
    });
    return { out: out, low: low, unk: unk, total: sizes.length };
  }

  function stockChips(p) {
    var h = '';
    (p.sizes || []).forEach(function (s) {
      var q = p.qty ? p.qty[s] : null;
      var known = !(q === null || q === undefined);
      var cls = known ? (q === 0 ? 'out' : (q <= 2 ? 'low' : 'in')) : 'unk';
      if (S.countMode) {
        var mv = p.min ? p.min[s] : null;
        h += '<label class="szq"><span>' + esc(s) + '</span><input type="number" min="0" inputmode="numeric" data-q="' + esc(p.id) + '|' + esc(s) + '" value="' + (known ? q : '') + '" placeholder="—">' +
          (hasPerm('stockMin') ? '<input class="minin" type="number" min="0" inputmode="numeric" data-m="' + esc(p.id) + '|' + esc(s) + '" value="' + (mv === null || mv === undefined ? '' : mv) + '" placeholder="حد" title="الحد الأدنى">' : '') + '</label>';
      } else {
        h += '<span class="sz ' + cls + '"><i>' + esc(s) + '</i><b>' + (known ? num(q) : '—') + '</b></span>';
      }
    });
    return h;
  }

  function viewStock() {
    if (!S.stock) { loadStock(); }
    var ps = S.stock || [];
    var sizes = 0, out = 0, allOut = 0, low = 0, unk = 0;
    ps.forEach(function (p) {
      var st = stockState(p);
      sizes += st.total; out += st.out; unk += st.unk;
      if (st.total && st.out === st.total) allOut++; else if (st.out > 0) low++;
    });
    var mode = S.stockMode || 'all';
    var q = (S.stockQ || '').trim().toLowerCase();
    var list = ps.filter(function (p) {
      var st = stockState(p);
      if (mode === 'out' && !(st.total && st.out === st.total)) return false;
      if (mode === 'low' && !(st.out > 0 || st.low > 0)) return false;
      if (mode === 'unk' && !(st.unk > 0)) return false;
      if (mode === 'below') { var any = false; (p.sizes || []).forEach(function (sz) { var qq = p.qty ? p.qty[sz] : null; var mm = p.min ? p.min[sz] : 2; if (qq !== null && qq !== undefined && qq <= (mm === undefined || mm === null ? 2 : mm)) any = true; }); if (!any) return false; }
      if (!q) return true;
      return String(p.name || '').toLowerCase().indexOf(q) > -1 || String(p.code || '').toLowerCase().indexOf(q) > -1;
    });
    var h = '<div class="grid kpis" style="margin-bottom:14px">';
    h += kpi('منتجات', num(ps.length), 'في كتالوج المتجر', '');
    h += kpi('مقاسات نافدة', num(out) + ' <small>من ' + num(sizes) + '</small>', Math.round((out / (sizes || 1)) * 100) + '%', 'g');
    h += kpi('منتجات نافدة بالكامل', num(allOut), 'كل المقاسات خلصت', 'i');
    h += kpi('مش متجرّدة', num(unk), 'مقاسات محتاجة جرد', 'o');
    h += '</div>';
    var al = stockAlerts();
    if (al.length) {
      h += '<div class="stk-alert"><b>' + num(al.length) + ' منتج تحت الحد الأدنى</b><span>' +
        al.slice(0, 3).map(function (a) { return esc(a.p.name); }).join(' · ') + (al.length > 3 ? ' وغيرهم' : '') +
        '</span><button class="btn btn-ghost btn-sm" id="stkBelow" type="button">اعرضهم</button></div>';
    }
    h += '<section class="card"><div class="card-h"><h3>المخزون</h3><span class="hint">' +
      (S.stockTs ? 'آخر جرد ' + fmtDate(new Date(S.stockTs)) : 'لسه مفيش جرد') + '</span></div>';
    h += '<div class="card-b" style="padding-bottom:0"><div class="stk-tools">' +
      '<div class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm6-2 5 5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>' +
      '<input id="stockQ" type="search" placeholder="اسم المنتج أو الكود" value="' + esc(S.stockQ) + '"></div>' +
      '<button class="btn ' + (S.countMode ? 'btn-primary' : 'btn-ghost') + '" id="countToggle" type="button">' + (S.countMode ? 'قفل الجرد' : 'جرد') + '</button>' +
      '</div><div class="chips stk-chips">' +
      [['all', 'الكل'], ['below', 'تحت الحد'], ['out', 'نافد'], ['low', 'ناقص'], ['unk', 'مش متجرد']].map(function (c) {
        return '<button class="chip' + (mode === c[0] ? ' on' : '') + '" data-stkmode="' + c[0] + '" type="button">' + c[1] + '</button>';
      }).join('') + '</div></div>';
    h += '<div class="stk">';
    if (!ps.length) {
      h += '<div class="empty"><b>بيتحمّل الكتالوج…</b><span>لحظة واحدة</span></div>';
    } else if (!list.length) {
      h += '<div class="empty"><b>مفيش منتجات بالفلتر ده</b><span>جرّب «الكل» أو غيّر البحث</span></div>';
    }
    list.slice(0, 300).forEach(function (p) {
      var st = stockState(p);
      var cls = st.total && st.out === st.total ? 'out' : (st.out > 0 || st.low > 0 ? 'low' : (st.unk === st.total ? 'unk' : 'ok'));
      h += '<div class="stk-row ' + cls + (S.countMode ? ' counting' : '') + '">' +
        '<div class="stk-top"><div class="stk-nm"><b>' + esc(p.name) + '</b>' +
        '<button class="code-chip sm" data-copy="' + esc(p.code) + '" type="button">' + esc(p.code) + '</button></div>' +
        (S.role === 'manager' && p.price ? '<div class="stk-pr">' + egp(p.price) + '</div>' : '') + '</div>' +
        '<div class="stk-sz">' + stockChips(p) + '</div>' +
        (S.countMode ? '<div class="stk-save"><button class="btn btn-primary btn-sm" data-savestock="' + esc(p.id) + '" type="button">حفظ الجرد</button></div>' : '') +
        '</div>';
    });
    h += '</div>' + (list.length > 300 ? '<div class="card-b muted" style="font-size:12px">أول ٣٠٠ منتج — استخدم البحث.</div>' : '') + '</section>';
    return h;
  }

  function saveStockRow(id) {
    var qin = {}, min = {};
    $$('[data-m^="' + id + '|"]').forEach(function (inp) {
      var sz = inp.getAttribute('data-m').split('|')[1];
      if (inp.value === '') return;
      min[sz] = Number(inp.value) || 0;
    });
    $$('[data-q^="' + id + '|"]').forEach(function (inp) {
      var sz = inp.getAttribute('data-q').split('|')[1];
      if (inp.value === '') return;
      qin[sz] = Number(inp.value) || 0;
    });
    if (!Object.keys(qin).length) return toast('اكتب أرقام الأول');
    api('/api/stock', { id: id, qty: qin, min: min }).then(function (r) {
      if (!r || !r.ok) return toast('مقدرتش أحفظ الجرد');
      var p = (S.stock || []).filter(function (x) { return x.id === id; })[0];
      if (p) { p.qty = Object.assign({}, p.qty, r.qty); if (Object.keys(min).length) p.min = Object.assign({}, p.min || {}, min); p.counted = true; }
      S.stockTs = Date.now();
      toast('اتحفظ الجرد');
      render();
    }).catch(function () { toast('حصلت مشكلة'); });
  }

  /* ---------------- returns ---------------- */
  var RET_REASONS = ['مقاس غلط', 'عيب في القطعة', 'العميل غيّر رأيه', 'غيره'];
  var RET_RES = { refund: 'استرداد كاش', exchange: 'استبدال', credit: 'رصيد للعميل' };

  function retFrom(range) {
    var now = new Date();
    if (range === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (range === '7') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
    if (range === '30') return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).getTime();
    return 0;
  }

  function loadReturns() {
    if (S.retBusy) return Promise.resolve();
    S.retBusy = true;
    var q = '/api/returns?from=' + retFrom(S.retF.range) + '&to=' + (Date.now() + 86400000) + (S.retF.u ? '&u=' + encodeURIComponent(S.retF.u) : '');
    return api(q).then(function (d) {
      S.retBusy = false;
      if (d && d.ok) { S.returns = d.returns || []; S.retTot = d.totals || {}; if (S.view === 'returns') render(); }
    }).catch(function () { S.retBusy = false; });
  }

  function viewReturns() {
    if (!S.returns) loadReturns();
    var rs = S.returns || [];
    var t = S.retTot || {};
    var mgr = S.role === 'manager';
    var h = '<div class="grid kpis" style="margin-bottom:14px">';
    if (mgr) h += kpi('إجمالي المسترد', egp(t.amount || 0), 'في الفترة المختارة', 'g');
    h += kpi('مرتجعات', num(t.count || 0), 'عدد العمليات', '');
    h += kpi('قطع راجعة', num(t.pieces || 0), 'قطعة', 'i');
    h += kpi('استرداد / استبدال', num(t.refund || 0) + ' / ' + num(t.exchange || 0), 'ورصيد ' + num(t.credit || 0), 'o');
    h += '</div>';
    h += '<section class="card"><div class="card-h"><h3>المرتجعات</h3><span class="hint">' + num(rs.length) + ' عملية</span></div>';
    h += '<div class="card-b" style="padding-bottom:0"><div class="stk-tools">' +
      '<button class="btn btn-primary" id="retNew" type="button">تسجيل مرتجع</button>' +
      (mgr ? '<select class="sel" id="retWho"><option value="">كل الموظفين</option>' +
        (S.accounts || []).map(function (a) { return '<option value="' + esc(a.u) + '"' + (S.retF.u === a.u ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') +
        '</select>' : '') + '</div><div class="chips">' +
      [['today', 'اليوم'], ['7', '٧ أيام'], ['30', '٣٠ يوم'], ['all', 'الكل']].map(function (c) {
        return '<button class="chip' + (S.retF.range === c[0] ? ' on' : '') + '" data-retrange="' + c[0] + '" type="button">' + c[1] + '</button>';
      }).join('') + '</div></div>';
    h += '<div class="rets">';
    if (!rs.length) {
      h += '<div class="empty"><b>مفيش مرتجعات في الفترة دي</b><span>لما ترجّع قطعة، سجّلها هنا عشان المخزون والحسابات يفضلوا مظبوطين</span>' +
        '<button class="btn btn-primary" id="retNew2" type="button">تسجيل أول مرتجع</button></div>';
    }
    rs.forEach(function (r) {
      var items = (r.items || []).map(function (x) {
        return '<span class="ri">' + esc(x.name) + (x.size ? ' · ' + esc(x.size) : '') + ' × ' + num(x.qty) + '</span>';
      }).join('');
      h += '<div class="ret-card">' +
        '<div class="rc-top"><div class="rc-oid"><b>' + esc(r.oid) + '</b><span>' + esc(r.name) + '</span></div>' +
        (r.amount !== undefined ? '<div class="rc-amt">' + egp(r.amount) + '</div>' : '') + '</div>' +
        '<div class="rc-items">' + items + '</div>' +
        '<div class="rc-meta"><span class="rc-chip">' + esc(r.reason) + '</span>' +
        '<span class="rc-chip ' + esc(r.resolution) + '">' + esc(RET_RES[r.resolution] || r.resolution) + '</span>' +
        '<span class="rc-chip cond">' + (r.condition === 'good' ? 'سليم · رجع للمخزون' : 'تالف · مش بيرجع') + '</span></div>' +
        '<div class="rc-foot"><span>' + esc(r.by) + (r.role === 'manager' ? ' · مدير' : ' · موظف') + '</span><span>' + fmtDate(new Date(r.t)) + '</span></div>' +
        '</div>';
    });
    h += '</div></section>';
    return h;
  }

  /* order picker for a new return */
  function pickOrder() {
    S.pickQ = '';
    paintPick();
  }
  function paintPick() {
    var q = (S.pickQ || '').trim().toLowerCase();
    var list = S.orders.filter(function (o) {
      if (!q) return true;
      return (o.id + ' ' + o.name + ' ' + (o.phone || '')).toLowerCase().indexOf(q) > -1;
    }).slice(0, 30);
    var h = '<div class="sheet-h"><b>اختار الأوردر</b><button class="icon-btn" id="sheetX" type="button">✕</button></div><div class="sheet-b">' +
      '<div class="search" style="margin-bottom:10px"><input id="pickQ" type="search" placeholder="رقم الأوردر أو اسم العميل" value="' + esc(S.pickQ || '') + '"></div>' +
      '<div class="pick-list">' + (list.length ? list.map(function (o) {
        return '<button class="pick-row" type="button" data-pickorder="' + esc(o.id) + '"><span><b>' + esc(o.id) + '</b><i>' + esc(o.name) + '</i></span>' +
          '<em>' + esc(o.gov || '') + '</em></button>';
      }).join('') : '<p class="muted">مفيش نتايج</p>') + '</div></div>';
    $('#sheet').innerHTML = h;
    $('#sheetWrap').hidden = false;
    $('#sheetX').onclick = closeSheet;
    var pq = $('#pickQ');
    pq.oninput = function () { S.pickQ = pq.value; var pos = pq.selectionStart; paintPick(); var n = $('#pickQ'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    $$('[data-pickorder]').forEach(function (b) { b.onclick = function () { closeSheet(); openReturn(b.getAttribute('data-pickorder')); }; });
  }

  function openReturn(id) {
    closeDrawer();
    api('/api/returns/order?id=' + encodeURIComponent(id)).then(function (d) {
      S.ret = { id: id, done: (d && d.returns) || [], qty: {}, reason: RET_REASONS[0], cond: 'good', res: 'refund', pin: '', quote: null, err: '', busy: false };
      paintReturn();
    }).catch(function () { toast('تعذّر فتح المرتجع'); });
  }

  function retRemaining(o, idx) {
    var it = o.items[idx];
    if (!it) return 0;
    var used = 0;
    (S.ret.done || []).forEach(function (r) {
      (r.items || []).forEach(function (x) { if (Number(x.i) === idx && (x.size || '') === (it.size || '')) used += Number(x.qty) || 0; });
    });
    return Math.max(0, it.qty - used);
  }

  function paintReturn() {
    var R = S.ret;
    var o = S.orders.filter(function (x) { return x.id === R.id; })[0];
    if (!o) return;
    var h = '<div class="sheet-h"><b>مرتجع · ' + esc(o.id) + '</b><button class="icon-btn" id="sheetX" type="button">✕</button></div><div class="sheet-b">';
    h += '<div class="sec-t">القطع</div>';
    o.items.forEach(function (it, i) {
      var left = retRemaining(o, i);
      var q = R.qty[i] || 0;
      h += '<div class="ret-line' + (left ? '' : ' off') + '"><div class="rl-nm"><b>' + esc(it.name) + '</b><span>' +
        [it.size && ('مقاس ' + it.size), it.color && colorName(it.color)].filter(Boolean).join(' · ') + '</span></div>' +
        '<div class="rl-q"><button class="qbtn" data-rm="' + i + '" type="button"' + (q <= 0 ? ' disabled' : '') + '>−</button>' +
        '<b>' + num(q) + '</b><button class="qbtn" data-rp="' + i + '" type="button"' + (q >= left ? ' disabled' : '') + '>+</button></div>' +
        '<span class="rl-left">من ' + num(left) + '</span></div>';
    });
    h += '<div class="sec-t">السبب</div><div class="chips">' + RET_REASONS.map(function (r) {
      return '<button class="chip' + (R.reason === r ? ' on' : '') + '" data-reason="' + esc(r) + '" type="button">' + esc(r) + '</button>';
    }).join('') + '</div>';
    h += '<div class="sec-t">حالة القطعة</div><div class="chips">' +
      '<button class="chip' + (R.cond === 'good' ? ' on' : '') + '" data-cond="good" type="button">سليمة · ترجع للمخزون</button>' +
      '<button class="chip' + (R.cond === 'damaged' ? ' on' : '') + '" data-cond="damaged" type="button">تالفة · متترجعش</button></div>';
    h += '<div class="sec-t">التسوية</div><div class="chips">' +
      Object.keys(RET_RES).map(function (k) {
        return '<button class="chip' + (R.res === k ? ' on' : '') + '" data-res="' + k + '" type="button">' + RET_RES[k] + '</button>';
      }).join('') + '</div>';
    h += '<div class="ret-amt" id="retAmt">' + retAmtHtml() + '</div>';
    h += '<div id="retErr" class="ret-err">' + (R.err ? esc(R.err) : '') + '</div>';
    h += '</div><div class="sheet-f"><button class="btn btn-primary big" id="retGo" type="button"' + (R.busy ? ' disabled' : '') + '>تسجيل المرتجع</button></div>';
    $('#sheet').innerHTML = h;
    $('#sheetWrap').hidden = false;
    $('#sheetX').onclick = closeSheet;
    $$('[data-rp]').forEach(function (b) {
      b.onclick = function () { var i = b.getAttribute('data-rp'); R.qty[i] = (R.qty[i] || 0) + 1; quoteReturn(); paintReturn(); };
    });
    $$('[data-rm]').forEach(function (b) {
      b.onclick = function () { var i = b.getAttribute('data-rm'); R.qty[i] = Math.max(0, (R.qty[i] || 0) - 1); quoteReturn(); paintReturn(); };
    });
    $$('[data-reason]').forEach(function (b) { b.onclick = function () { R.reason = b.getAttribute('data-reason'); paintReturn(); }; });
    $$('[data-cond]').forEach(function (b) { b.onclick = function () { R.cond = b.getAttribute('data-cond'); paintReturn(); }; });
    $$('[data-res]').forEach(function (b) { b.onclick = function () { R.res = b.getAttribute('data-res'); quoteReturn(); paintReturn(); }; });
    var go = $('#retGo'); if (go) go.onclick = submitReturn;
  }

  function retAmtHtml() {
    var R = S.ret;
    var q = R.quote;
    if (!q) return '<span class="muted">اختار القطع عشان يتحسب المبلغ</span>';
    var h = '<div class="ra-row"><span>المبلغ المسترد</span><b>' + egp(q.amount) + '</b></div>';
    if (q.needPin) {
      h += '<div class="ra-pin"><span>استرداد كاش أكبر من ' + num(q.limit) + ' ج.م — رقم المدير مطلوب</span>' +
        '<input id="retPin" type="password" inputmode="numeric" maxlength="4" placeholder="••••" value="' + esc(R.pin) + '" autocomplete="off"></div>';
    }
    return h;
  }

  function retPayload() {
    var R = S.ret;
    var items = Object.keys(R.qty).filter(function (k) { return R.qty[k] > 0; }).map(function (k) { return { i: Number(k), qty: R.qty[k] }; });
    return items;
  }

  function quoteReturn() {
    var R = S.ret;
    var items = retPayload();
    if (!items.length) { R.quote = null; return; }
    api('/api/returns/quote', { order_id: R.id, items: items, resolution: R.res }).then(function (d) {
      if (d && d.ok) { R.quote = d; var el = $('#retAmt'); if (el) el.innerHTML = retAmtHtml(); bindRetPin(); }
    }).catch(function () {});
  }

  function bindRetPin() {
    var p = $('#retPin');
    if (p) p.oninput = function () { S.ret.pin = p.value.replace(/[^0-9]/g, ''); };
  }

  function submitReturn() {
    var R = S.ret;
    var items = retPayload();
    if (!items.length) { R.err = 'اختار قطعة واحدة على الأقل'; paintReturn(); return; }
    if (R.quote && R.quote.needPin && String(R.pin || '').length !== 4) { R.err = 'اكتب رقم المدير (٤ أرقام) عشان الاسترداد أكبر من ' + num(R.quote.limit) + ' ج.م'; paintReturn(); bindRetPin(); return; }
    R.busy = true;
    api('/api/returns', { order_id: R.id, items: items, reason: R.reason, condition: R.cond, resolution: R.res, mgrPin: R.pin }).then(function (r) {
      R.busy = false;
      if (!r || !r.ok) {
        R.err = r && r.error === 'mgrpin' ? 'رقم المدير غلط.' : (r && r.error === 'nothing' ? 'مفيش قطع متاحة للارتجاع.' : 'مقدرتش أسجل المرتجع.');
        paintReturn(); bindRetPin(); return;
      }
      toast('اتسجل مرتجع ' + (r.ret && r.ret.amount !== undefined ? r.ret.amount + ' ج.م' : ''));
      closeSheet();
      S.returns = null;
      loadReturns();
      if (S.stock) loadStock();
      var st = S.orders.filter(function (x) { return x.id === R.id; })[0];
      if (st) openOrder(st.id);
    }).catch(function () { R.busy = false; R.err = 'حصلت مشكلة'; paintReturn(); });
  }

  /* ---------------- settings ---------------- */
  function viewSettings() {
    var h = '<div class="grid two">';
    h += '<section class="card"><div class="card-h"><h3>الرقم السري بتاعك</h3></div><div class="card-b" style="display:grid;gap:16px">';
    h += '<div class="note info">كل حساب له رقم سري من ٤ أرقام. المدير بيعمل حسابات الموظفين ويوقفها ويغيّر أرقامها من صفحة «الموظفون».</div>';
    h += '<form id="pwForm2" class="pwform" autocomplete="off"><div class="sec-t">كلمة السر الحالية</div>' +
      '<input id="pwOld" type="password" maxlength="64" placeholder="••••" autocomplete="current-password">' +
      '<div class="sec-t">كلمة السر الجديدة (٤ حروف على الأقل)</div>' +
      '<input id="pwMgr" type="password" maxlength="64" placeholder="••••" autocomplete="new-password">' +
      '<button class="btn btn-ghost btn-sm" type="submit">تغيير كلمة السر</button></form>';
    h += '</div></section>';
    var pst = pushState();
    h += '<section class="card"><div class="card-h"><h3>إشعارات الأوردرات</h3><span class="hint">' +
      (pst === 'on' ? 'شغالة على الجهاز ده' : pst === 'blocked' ? 'مقفولة من المتصفح' : pst === 'unsupported' ? 'المتصفح مش بيدعمها' : 'مقفولة') +
      '</span></div><div class="card-b" style="display:grid;gap:10px">' +
      '<p style="margin:0;font-size:13px">إشعار على المتصفح لكل أوردر جديد — من غير رسايل مدفوعة.</p>' +
      '<button class="btn ' + (pst === 'on' ? 'btn-ghost' : 'btn-primary') + '" id="pushOpen" type="button">' + (pst === 'on' ? 'إدارة الإشعارات' : 'تشغيل الإشعارات') + '</button></div></section>';
    h += '<section class="card"><div class="card-h"><h3>الوصول والبيانات</h3></div><div class="card-b" style="display:grid;gap:12px">';
    h += '<div><div class="sec-t">الأوردرات</div><p style="margin:0;font-size:13px">من شيت «أوردرات الغزالي» — <a href="https://docs.google.com/spreadsheets/d/1VmqCflqMhPv3xKl6QKWQgtuRbvvmmqhYDhHu_PtMsEg/edit" target="_blank" rel="noopener" style="color:var(--brand);font-weight:600">افتح الشيت</a>.</p></div>';
    h += '<div><div class="sec-t">المتجر</div><p style="margin:0;font-size:13px"><a href="https://el-ghazaly.pages.dev" target="_blank" rel="noopener" style="color:var(--brand);font-weight:600">el-ghazaly.pages.dev</a></p></div>';
    h += '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-ghost btn-sm" id="refresh2" type="button">تحديث</button><button class="btn btn-ghost btn-sm" id="logout2" type="button">خروج</button></div>';
    h += '</div></section></div>';
    return h;
  }


  /* ---------------- employees (manager) ---------------- */
  function loadAccounts() {
    api('/api/accounts').then(function (d) {
      if (d && d.ok) { S.accounts = d.accounts || []; if (S.view === 'employees') render(); }
    }).catch(function () {});
  }
  function askConfirm(title, bodyHtml, okLabel, danger) {
    return new Promise(function (resolve) {
      var w = document.createElement('div');
      w.className = 'cf-wrap';
      w.innerHTML = '<div class="cf-scrim"></div>' +
        '<div class="cf" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
        '<div class="cf-ic' + (danger ? ' danger' : '') + '">' + (danger ? '!' : '؟') + '</div>' +
        '<div class="cf-h">' + esc(title) + '</div>' +
        '<div class="cf-b">' + bodyHtml + '</div>' +
        '<div class="cf-f"><button class="btn btn-ghost" data-cf="0" type="button">إلغاء</button>' +
        '<button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-cf="1" type="button">' + esc(okLabel) + '</button></div>' +
        '</div>';
      document.body.appendChild(w);
      function done(v) { if (w.parentNode) document.body.removeChild(w); resolve(v); }
      w.querySelector('.cf-scrim').onclick = function () { done(false); };
      w.querySelectorAll('[data-cf]').forEach(function (b) { b.onclick = function () { done(b.getAttribute('data-cf') === '1'); }; });
      var ok = w.querySelector('[data-cf="1"]'); if (ok) ok.focus();
    });
  }

  function empStats(a) {
    var st = a.stats || {};
    return { moved: Number(st.moved) || 0, returns: Number(st.returns) || 0 };
  }

  function viewEmployees() {
    var f = S.empF || (S.empF = { q: '', st: 'all', add: false });
    var all = S.accounts || [];
    var list = all.filter(function (a) {
      if (f.q && String(a.name || '').indexOf(f.q) < 0) return false;
      if (f.st === 'on' && !a.active) return false;
      if (f.st === 'off' && a.active) return false;
      return true;
    });
    var h = '<div class="emp-head">' +
      '<div class="search emp-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
      '<input id="empQ" type="text" placeholder="ابحث باسم الموظف" value="' + esc(f.q) + '" autocomplete="off"></div>' +
      '<button class="btn btn-primary emp-addbtn" id="empAdd" type="button">+ إضافة موظف</button></div>' +
      '<div class="chips emp-chips">' +
      [['all', 'الكل'], ['on', 'نشط'], ['off', 'موقوف']].map(function (c) {
        return '<button class="chip' + (f.st === c[0] ? ' on' : '') + '" data-empst="' + c[0] + '" type="button">' + c[1] + '</button>';
      }).join('') + '</div>';

    if (f.add) {
      h += '<section class="card emp-add"><div class="card-h"><h3>موظف جديد</h3><button class="icon-btn" id="empCancel" type="button" aria-label="إلغاء">✕</button></div><div class="card-b">' +
        '<form id="addAcct" autocomplete="off">' +
        '<label class="fld"><span>اسم الموظف</span><input id="acName" type="text" maxlength="40" placeholder="مثال: سارة عبد الله"></label>' +
        '<div class="frow"><label class="fld"><span>كلمة السر</span><input id="acPin" type="password" maxlength="64" placeholder="٤ حروف على الأقل"></label>' +
        '<label class="fld"><span>تأكيد كلمة السر</span><input id="acPin2" type="password" maxlength="64" placeholder="نفس كلمة السر"></label></div>' +
        '<label class="fld"><span>الصلاحية</span><select id="acRole"><option value="staff">موظف — الأوردرات والطباعة</option><option value="manager">مدير — كل الصفحات والأرقام</option></select></label>' +
        '<div class="note warn emp-note">سلّم الرقم السري للموظف بنفسك ومتقولهوش لحد تاني. إنت المسؤول عن الرقم ده، ولو حد عرفه غيّره من هنا في ثانية.</div>' +
        '<div class="emp-formact"><button class="btn btn-primary" type="submit">إنشاء الحساب</button>' +
        '<button class="btn btn-ghost" id="empCancel2" type="button">إلغاء</button></div>' +
        '<p class="gate-err" id="acErr" role="alert"></p></form></div></section>';
    }

    if (!all.length) {
      h += '<div class="empty"><div class="empty-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4.5 20c0-3.9 3.4-6.6 7.5-6.6s7.5 2.7 7.5 6.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></div><b>لسه مفيش موظفين</b>' +
        '<p>ابدأ بإضافة أول موظف: اكتب اسمه، واختار رقم سري من ٤ أرقام، وسلّمهوله بنفسك.</p>' +
        '<button class="btn btn-primary" id="empAdd2" type="button">إضافة أول موظف</button></div>';
      return h;
    }

    if (!list.length) {
      h += '<div class="empty"><b>مفيش نتائج</b><p>جرّب اسم تاني أو غيّر الفلتر.</p></div>';
      return h;
    }

    h += '<div class="emp-list">' + list.map(function (a) {
      var s = empStats(a);
      var locked = a.lockUntil && a.lockUntil > Date.now();
      var initial = String(a.name || '؟').trim().charAt(0);
      var me = a.u === S.u;
      var out = '<article class="emp-card' + (a.active ? '' : ' off') + '">' +
        '<div class="emp-top"><div class="emp-av">' + esc(initial) + '</div>' +
        '<div class="emp-id"><b>' + esc(a.name) + (me ? ' <i class="emp-me">(إنت)</i>' : '') + '</b>' +
        '<span class="emp-sub"><em class="pill ' + (a.role === 'manager' ? 'p-mgr' : 'p-staff') + '">' + (a.role === 'manager' ? 'مدير' : 'موظف') + '</em>' +
        '<em class="pill ' + (a.active ? 'p-on' : 'p-off') + '">' + (a.active ? 'نشط' : 'موقوف') + '</em>' +
        (locked ? '<em class="pill p-lock">مقفول مؤقتًا</em>' : '') + '</span></div></div>' +
        '<div class="emp-stats">' +
        '<div><b>' + s.moved + '</b><span>أوردر اتحرك</span></div>' +
        '<div><b>' + s.returns + '</b><span>مرتجع</span></div>' +
        '<div><b>' + (a.lastIn ? timeAgo(new Date(a.lastIn)) : '—') + '</b><span>آخر دخول</span></div>' +
        '</div><div class="emp-act">';
      if (S.renEdit === a.u) {
        out += '<input class="pin-in" id="renEdit" type="text" maxlength="40" placeholder="الاسم الجديد" value="' + esc(a.name) + '">' +
          '<button class="btn btn-primary btn-sm" data-saveren="' + a.u + '" type="button">حفظ</button>' +
          '<button class="btn btn-ghost btn-sm" data-cancelren="1" type="button">إلغاء</button>';
      } else if (S.pinEdit === a.u) {
        out += '<input class="pin-in" id="pinEdit" type="password" inputmode="numeric" maxlength="4" placeholder="الرقم الجديد (٤ أرقام)" autocomplete="off">' +
          '<button class="btn btn-primary btn-sm" data-savepin="' + a.u + '" type="button">حفظ</button>' +
          '<button class="btn btn-ghost btn-sm" data-cancelpin="1" type="button">إلغاء</button>';
      } else {
        if (me || hasPerm('employeesPassword')) out += '<button class="btn btn-ghost btn-sm" data-pin="' + a.u + '" type="button">تغيير الرقم</button>';
        if (hasPerm('auditView') || S.role === 'manager') out += '<button class="btn btn-ghost btn-sm" data-empact="' + a.u + '" type="button">السجل</button>';
        if (!me && hasPerm('employeesEdit')) out += '<button class="btn btn-ghost btn-sm" data-ren="' + a.u + '" type="button">تغيير الاسم</button>';
        if (!me && a.role !== 'manager' && hasPerm('employeesPerms')) out += '<button class="btn btn-ghost btn-sm" data-perms="' + a.u + '" type="button">الصلاحيات</button>';
        if (!me && hasPerm('employeesSuspend')) {
          out += a.active
            ? '<button class="btn btn-ghost btn-sm danger" data-off="' + a.u + '" type="button">إيقاف</button>'
            : '<button class="btn btn-ghost btn-sm" data-on="' + a.u + '" type="button">تفعيل</button>';
        }
      }
      return out + '</div></article>';
    }).join('') + '</div>';
    return h;
  }
  function acctPatch(u, body, okMsg) {
    body.u = u;
    return fetch('/api/accounts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (r) {
        if (!r.ok) { toast(r.error === 'dup' ? 'الاسم مستخدم' : r.error === 'pin' ? 'الرقم لازم ٤ أرقام' : 'مقدرتش أحفظ'); return; }
        toast(okMsg || 'تم'); loadAccounts();
      });
  }

  /* ---------------- one employee: activity + shifts ---------------- */
  function openEmpAct(u) {
    var acc = (S.accounts || []).filter(function (x) { return x.u === u; })[0] || { name: u };
    S.empAct = {};
    function shell(actHtml, shiftHtml, kpis) {
      var h = '<div class="sheet-h"><b>' + esc(acc.name) + '</b><button class="icon-btn" id="sheetX" type="button">✕</button></div><div class="sheet-b">';
      h += kpis;
      h += '<div class="perm-sec">آخر الحركات</div>' + actHtml;
      h += '<div class="perm-sec">الشيفتات (آخر ٧ أيام)</div>' + shiftHtml;
      h += '</div><div class="sheet-f"><button class="btn btn-ghost" id="empActX" type="button">إغلاق</button></div>';
      $('#sheet').innerHTML = h;
      $('#sheetWrap').hidden = false;
      $('#sheetX').onclick = closeSheet;
      var cx = $('#empActX'); if (cx) cx.onclick = closeSheet;
    }
    var loading = '<div class="muted" style="font-size:12.5px;padding:6px 2px">بيتحمّل…</div>';
    shell(loading, loading, '<div class="grid kpis" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:6px">' +
      kpi('شيفتات آخر ٧ أيام', '—', 'بيتحمّل', '') + kpi('صافي الساعات', '—', 'بيتحمّل', 'g') + kpi('حركات مسجلة', '—', 'بيتحمّل', 'o') + '</div>');
    var since = Date.now() - 7 * 86400000;
    var actHtml = loading, shiftHtml = loading;
    var updateKpis = function () {
      var a = S.empAct || {};
      if (a.act === undefined || !a.shifts) return;
      var net = 0, brk = 0;
      a.shifts.forEach(function (x) { net += x.netMins || 0; brk += x.breakMins || 0; });
      var kpis = '<div class="grid kpis" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:6px">' +
        kpi('شيفتات آخر ٧ أيام', num(a.shifts.length), 'شيفت', '') +
        kpi('صافي الساعات', Math.floor(net / 60) + ' س ' + (net % 60) + ' د', 'استراحة ' + Math.round(brk) + ' د', 'g') +
        kpi('حركات مسجلة', num(a.act), 'آخر ٧ أيام', 'o') + '</div>';
      shell(actHtml, shiftHtml, kpis);
    };
    fetch('/api/audit?u=' + encodeURIComponent(u) + '&from=' + since + '&limit=80', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); }).catch(function () { return { ok: false }; })
      .then(function (d) {
        var au = d && d.ok ? (d.entries || []) : [];
        S.empAct = S.empAct || {};
        S.empAct.act = au.length;
        if (!au.length) actHtml = '<div class="empty"><b>مفيش حركات في الفترة دي</b><span>أي تغيير يعمله هيظهر هنا</span></div>';
        else {
          actHtml = '<div class="audit">';
          au.slice(0, 40).forEach(function (e) {
            var line;
            if (e.k === 'acct') line = acctVerb(e.to) + ' حساب <b>' + esc(e.target || '') + '</b>';
            else if (e.k === 'coupon') line = (String(e.to).indexOf('edited') === 0 ? 'عدّل كوبون ' : 'عمل كوبون ') + '<span class="oid">' + esc(String(e.to).replace(/^(edited|created) /, '')) + '</span>' + (e.note ? '<div class="audit-note">' + esc(e.note) + '</div>' : '');
            else if (e.k === 'shift') line = (e.to === 'out' ? 'أنهى شيفته' : e.to === 'break start' ? 'بدأ استراحة' : e.to === 'break end' ? 'خلص استراحة' : 'سجّل شيفت');
            else line = 'غيّر حالة <span class="oid">' + esc(e.o) + '</span> إلى ' + statusBadge(e.to);
            actHtml += '<div class="audit-row"><div class="audit-t">' + fmtDate(new Date(e.t)) + '</div><div class="audit-b">' + line + '</div></div>';
          });
          actHtml += '</div>';
        }
        updateKpis();
      });
    fetch('/api/shifts?from=' + since, { credentials: 'same-origin' })
      .then(function (r) { return r.json(); }).catch(function () { return { ok: false }; })
      .then(function (d) {
        var sh = d && d.ok ? (d.shifts || []).filter(function (x) { return x.u === u; }) : [];
        S.empAct = S.empAct || {};
        S.empAct.shifts = sh;
        if (!sh.length) shiftHtml = '<div class="empty"><b>مفيش شيفتات مسجلة</b><span>آخر ٧ أيام</span></div>';
        else {
          shiftHtml = '<div class="an-list">';
          sh.slice(0, 12).forEach(function (x) {
            var n2 = x.netMins || 0;
            shiftHtml += '<div class="an-row"><span>' + esc(x.day) + ' · ' + fmtTime(x.in) + ' — ' + (x.out ? fmtTime(x.out) : 'مفتوح') + '</span><b>' + Math.floor(n2 / 60) + 'س ' + (n2 % 60) + 'د</b></div>';
          });
          shiftHtml += '</div>';
        }
        updateKpis();
      });
  }

  /* ---------------- activity log (manager) ---------------- */
  function loadAudit() {
    var f = S.auditF, q = [];
    if (f.from) q.push('from=' + new Date(f.from + 'T00:00:00').getTime());
    if (f.to) q.push('to=' + new Date(f.to + 'T23:59:59').getTime());
    if (f.u) q.push('u=' + encodeURIComponent(f.u));
    api('/api/audit' + (q.length ? '?' + q.join('&') : '')).then(function (d) {
      if (d && d.ok) { S.audit = d.entries || []; if (S.view === 'activity') render(); }
    }).catch(function () {});
  }
  function viewActivity() {
    var f = S.auditF;
    var h = '<section class="card"><div class="card-b" style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">';
    h += '<label class="fld"><span>الموظف</span><select id="auWho"><option value="">الكل</option>' +
      S.accounts.map(function (a) { return '<option value="' + esc(a.u) + '"' + (f.u === a.u ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select></label>';
    h += '<label class="fld"><span>من</span><input id="auFrom" type="date" value="' + esc(f.from) + '"></label>';
    h += '<label class="fld"><span>إلى</span><input id="auTo" type="date" value="' + esc(f.to) + '"></label>';
    h += '<button class="btn btn-ghost btn-sm" id="auToday" type="button">النهارده</button>';
    h += '<button class="btn btn-ghost btn-sm" id="au7" type="button">آخر ٧ أيام</button>';
    h += '<button class="btn btn-ghost btn-sm" id="auAll" type="button">الكل</button>';
    h += '</div></section>';

    h += '<section class="card" style="margin-top:16px"><div class="card-h"><h3>السجل</h3><span class="muted" style="font-size:12px">' + S.audit.length + ' حركة</span></div><div class="card-b" style="padding:0">';
    if (!S.audit.length) h += '<p class="muted" style="padding:20px">مفيش حركات في الفترة دي.</p>';
    else {
      h += '<div class="audit">';
      S.audit.forEach(function (e) {
        var line;
        if (e.k === 'acct') {
          line = '<b>' + esc(e.by) + '</b> ' + acctVerb(e.to) + ' حساب <b>' + esc(e.target || '') + '</b>';
        } else if (e.k === 'coupon') {
          var verb = e.to === 'deleted' ? 'مسح كوبون' : (String(e.to).indexOf('edited') === 0 ? 'عدّل كوبون' : 'عمل كوبون');
          line = '<b>' + esc(e.by) + '</b> ' + verb + ' <span class="oid">' + esc(String(e.to).replace(/^(edited|created) /, '')) + '</span>' +
            (e.from && e.from !== String(e.to).replace(/^(edited|created) /, '') ? ' <span class="muted">(كان ' + esc(e.from) + ')</span>' : '') +
            (e.note ? '<div class="audit-note">' + esc(e.note) + '</div>' : '');
        } else if (e.k === 'shift') {
          line = '<b>' + esc(e.by) + '</b> ' + (e.to === 'out' ? 'أنهى شيفته' : e.to === 'break start' ? 'بدأ استراحة' : e.to === 'break end' ? 'خلص استراحة' : 'سجّل شيفت');
        } else {
          line = '<b>' + esc(e.by) + '</b> غيّر حالة <span class="oid">' + esc(e.o) + '</span> من ' + (e.from ? statusBadge(e.from) : '<span class="muted">—</span>') + ' إلى ' + statusBadge(e.to);
        }
        h += '<div class="audit-row"><div class="audit-t">' + fmtDate(new Date(e.t)) + '</div><div class="audit-b">' + line + '</div>' +
          '<div class="audit-u">' + (e.role === 'manager' ? 'مدير' : 'موظف') + '</div></div>';
      });
      h += '</div>';
    }
    h += '</div></section>';
    return h;
  }
  function acctVerb(to) {
    if (to === 'created') return 'أنشأ';
    if (to === 'disable') return 'أوقف';
    if (to === 'enable') return 'شغّل';
    if (to === 'pin') return 'غيّر رقم';
    if (to === 'name') return 'غيّر اسم';
    return 'عدّل';
  }

  /* ---------------- add product (manager) ---------------- */
  var CATS = [['dress', 'فساتين'], ['blouse', 'بلوزات'], ['pants', 'بناطيل'], ['jacket', 'جواكت'], ['coat', 'بالطو'], ['hoodie', 'هودي'], ['abaya', 'عبايات'], ['tunic', 'تونيك'], ['shoes', 'أحذية']];
  var SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
  var AP = { colors: [], stock: {}, gal: {}, busy: false, next: null, done: null, f: { ar: '', en: '', cat: 'dress', price: '', old: '', descAr: '', descEn: '' } };

  function palette() {
    var c = (S.cat && S.cat.colours) || [];
    return c.map(function (x) { return { key: x.key, ar: x.ar || x.key, hex: x.hex || '#ddd' }; });
  }

  function viewAddProduct() {
    if (!S.cat) { loadCat().then(function () { buildCodeMap(); render(); }); return '<div class="loading"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>'; }
    if (AP.next === null) {
      api('/api/products').then(function (d) {
        var max = 2000;
        ((d && d.products) || []).forEach(function (p) { var m = String(p.id || '').match(/([0-9]+)/); if (m) max = Math.max(max, parseInt(m[1], 10)); });
        AP.next = max + 1;
        render();
      });
    }
    var code = AP.next ? 'G' + AP.next : '…';
    var h = '<div class="addp">';
    h += '<div class="note info" style="margin-bottom:14px">المنتج الجديد بيظهر في المتجر خلال دقيقة. الكود بيتولد تلقائي وثابت — مش بيتغير أبدًا، ومطبوع على بوليسة الشحن.</div>';
    h += '<section class="card"><div class="card-h"><h3>بيانات المنتج</h3><span class="code-chip" data-copy="' + code + '">' + code + '</span></div><div class="card-b">';
    h += '<div class="frow"><label class="fld"><span>الاسم بالعربي *</span><input id="apAr" type="text" placeholder="فستان صيفي بأكمام قصيرة" value="' + esc(AP.f.ar) + '"></label>' +
      '<label class="fld"><span>الاسم بالإنجليزي *</span><input id="apEn" type="text" placeholder="Short Sleeve Summer Dress" dir="ltr" value="' + esc(AP.f.en) + '"></label></div>';
    h += '<div class="frow"><label class="fld"><span>القسم *</span><select id="apCat">' +
      CATS.map(function (c) { return '<option value="' + c[0] + '"' + (AP.f.cat === c[0] ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="fld"><span>السعر (ج.م) *</span><input id="apPrice" type="number" min="1" placeholder="749" value="' + esc(AP.f.price) + '"></label>' +
      '<label class="fld"><span>السعر قبل الخصم</span><input id="apOld" type="number" min="0" placeholder="اختياري" value="' + esc(AP.f.old) + '"></label></div>';
    h += '<div class="frow"><label class="fld"><span>الوصف بالعربي</span><textarea id="apDescAr" rows="2">' + esc(AP.f.descAr) + '</textarea></label>' +
      '<label class="fld"><span>الوصف بالإنجليزي</span><textarea id="apDescEn" rows="2" dir="ltr">' + esc(AP.f.descEn) + '</textarea></label></div>';
    h += '</div></section>';

    h += '<section class="card" style="margin-top:14px"><div class="card-h"><h3>الألوان والصور</h3><span class="hint">لكل لون صورة — طولية ٩٠٠×١٢٠٠</span></div><div class="card-b">';
    h += '<div class="pal">' + palette().map(function (c) {
      var on = AP.colors.indexOf(c.key) > -1;
      return '<button class="pcol' + (on ? ' on' : '') + '" data-col="' + c.key + '" type="button"><i style="background:' + c.hex + '"></i>' + c.ar + '</button>';
    }).join('') + '</div>';
    if (AP.colors.length) {
      h += '<div class="gal">';
      AP.colors.forEach(function (k) {
        var pc = palette().filter(function (x) { return x.key === k; })[0] || { ar: k };
        var src = AP.gal[k];
        h += '<div class="gitem"><div class="gprev" style="background-image:' + (src ? 'url(' + src + ')' : 'none') + '">' + (src ? '' : '<span>ارفع صورة</span>') + '</div>' +
          '<div class="gname">' + esc(pc.ar) + '</div>' +
          '<label class="btn btn-ghost btn-sm">اختيار صورة<input type="file" accept="image/*" data-img="' + k + '" hidden></label></div>';
      });
      h += '</div>';
    } else {
      h += '<p class="muted" style="font-size:12.5px;margin:10px 0 0">اختار لون واحد على الأقل، وبعدها ارفع صورة لكل لون.</p>';
    }
    h += '</div></section>';

    h += '<section class="card" style="margin-top:14px"><div class="card-h"><h3>المقاسات</h3><span class="hint">شيل علامة المقاس اللي مش متوفر</span></div><div class="card-b"><div class="sizes big">';
    SIZES.forEach(function (sz) {
      var on = AP.stock[sz] !== false;
      h += '<label class="szpick' + (on ? ' on' : '') + '"><input type="checkbox" data-size="' + sz + '"' + (on ? ' checked' : '') + '>' + sz + '</label>';
    });
    h += '</div></div></section>';

    h += '<div class="apactions"><button class="btn btn-primary big" id="apSave" type="button"' + (AP.busy ? ' disabled' : '') + '>حفظ ونشر المنتج</button>' +
      '<span class="muted" id="apMsg">' + (AP.busy ? 'بيتحفظ…' : '') + '</span></div>';
    if (AP.done) {
      h += '<div class="note" style="margin-top:14px">تم إضافة المنتج <b>' + esc(AP.done.code) + '</b> — هيظهر في المتجر خلال دقيقة. ' +
        '<button class="code-chip" data-copy="' + esc(AP.done.code) + '">' + esc(AP.done.code) + '</button></div>';
    }
    h += '</div>';
    return h;
  }

  function wireAddProduct() {
    var map = { apAr: 'ar', apEn: 'en', apCat: 'cat', apPrice: 'price', apOld: 'old', apDescAr: 'descAr', apDescEn: 'descEn' };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) { el.oninput = function () { AP.f[map[id]] = el.value; }; el.onchange = function () { AP.f[map[id]] = el.value; }; }
    });
    $$('[data-col]').forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-col');
        var i = AP.colors.indexOf(k);
        if (i > -1) { AP.colors.splice(i, 1); delete AP.gal[k]; } else AP.colors.push(k);
        render();
      };
    });
    $$('[data-size]').forEach(function (c) {
      c.onchange = function () { AP.stock[c.getAttribute('data-size')] = c.checked; render(); };
    });
    $$('[data-img]').forEach(function (inp) {
      inp.onchange = function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        resizeImage(f, function (dataUrl) {
          AP.gal[inp.getAttribute('data-img')] = dataUrl;
          render();
        });
      };
    });
    var save = $('#apSave');
    if (save) save.onclick = saveProduct;
  }

  function resizeImage(file, cb) {
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      var W = 900, H = 1200;
      var c = document.createElement('canvas');
      c.width = W; c.height = H;
      var ctx = c.getContext('2d');
      var sc = Math.max(W / img.width, H / img.height);
      var w = img.width * sc, hh = img.height * sc;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, (W - w) / 2, (H - hh) / 2, w, hh);
      URL.revokeObjectURL(url);
      cb(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = function () { URL.revokeObjectURL(url); toast('الصورة مش مقروءة'); };
    img.src = url;
  }

  function saveProduct() {
    var nmAr = AP.f.ar || '';
    var nmEn = AP.f.en || '';
    if (!nmAr.trim()) return toast('اكتب الاسم بالعربي');
    if (!nmEn.trim()) return toast('اكتب الاسم بالإنجليزي');
    var price = Number(AP.f.price || 0);
    if (!price) return toast('اكتب السعر');
    if (!AP.colors.length) return toast('اختار لون واحد على الأقل');
    var missing = AP.colors.filter(function (k) { return !AP.gal[k]; });
    if (missing.length) return toast('محتاج صورة لكل لون');
    var gal = {};
    AP.colors.forEach(function (k) { gal[k] = AP.gal[k]; });
    var payload = {
      product: {
        name: { ar: nmAr, en: nmEn },
        desc: { ar: AP.f.descAr || '', en: AP.f.descEn || '' },
        cat: AP.f.cat,
        price: price,
        old: Number(AP.f.old || 0),
        colors: AP.colors.slice(),
        sizes: SIZES.filter(function (sz) { return AP.stock[sz] !== false; }),
        stock: AP.stock,
        gal: gal
      }
    };
    AP.busy = true;
    var msg = $('#apMsg'); if (msg) msg.textContent = 'بيتحفظ…';
    api('/api/products', payload).then(function (r) {
      AP.busy = false;
      if (!r.ok) { toast('مقدرتش أحفظ: ' + (r.error || '')); render(); return; }
      AP.done = r.product;
      AP.colors = []; AP.gal = {}; AP.stock = {};
      AP.f = { ar: '', en: '', cat: 'dress', price: '', old: '', descAr: '', descEn: '' };
      AP.next = parseInt(String(r.product.id).replace(/\D/g, ''), 10) + 1;
      toast('تم إضافة ' + (r.product.code || r.product.id));
      render();
    }).catch(function () { AP.busy = false; toast('حصلت مشكلة'); render(); });
  }

  /* ---------------- permissions ---------------- */
  var PERM_DEF = {
    ordersView: true, ordersStatus: true, print: true, customerData: true, prices: false, discount: false,
    customersView: false,
    addProduct: true, editProduct: false, deleteProduct: false, stock: true, stockMin: true,
    returns: true, returnsApprove: true, coupons: false,
    employeesView: false, employeesAdd: false, employeesEdit: false, employeesSuspend: false, employeesPassword: false, employeesPerms: false,
    shiftSelf: true, shiftOwn: true, shiftsView: false,
    reviews: false, analytics: false, auditView: false, reports: false
  };
  var PERM_GROUPS = [
    ['الأوردرات', [
      ['ordersView', 'يشوف الأوردرات ويفتح تفاصيلها', 'القائمة وتفاصيل كل أوردر'],
      ['ordersStatus', 'يغيّر حالة الأوردر', 'تم التسليم / خرج للتوصيل / ملغي'],
      ['print', 'يطبع البوليسة', 'بوليسة الشحن من الأوردر'],
      ['customerData', 'يشوف بيانات العميل', 'الموبايل والعنوان']
    ]],
    ['الفلوس', [
      ['prices', 'يشوف الأسعار والمبالغ', 'الإجمالي والخصم والشحن'],
      ['discount', 'يعمل خصم إضافي', 'خصم على الأوردر نفسه — بيكتب في الشيت']
    ]],
    ['العملاء', [
      ['customersView', 'يشوف شاشة العملاء', 'قائمة العملاء وأرقامهم وإجمالي مشترياتهم']
    ]],
    ['المنتجات والمخزون', [
      ['addProduct', 'يضيف منتج جديد', 'منتج جديد بكود وصور'],
      ['editProduct', 'يعدّل منتج موجود', 'السعر والوصف والصور'],
      ['deleteProduct', 'يحذف منتج', 'شيل المنتج من المتجر'],
      ['stock', 'يسجل المخزون', 'الجرد وتعديل الأعداد'],
      ['stockMin', 'يعدّل حد المخزون الأدنى', 'الحد اللي بيطلع عليه التنبيه']
    ]],
    ['المرتجعات والكوبونات', [
      ['returns', 'يسجل مرتجع', 'يستلم القطعة ويسجلها'],
      ['returnsApprove', 'يعتمد المرتجع', 'الموافقة على الاسترداد (فلوس راجعة)'],
      ['coupons', 'يعمل كوبونات ويوقفها', 'شاشة الكوبونات']
    ]],
    ['الموظفين', [
      ['employeesView', 'يشوف الموظفين وحساباتهم', 'شاشة الموظفين وآخر دخول'],
      ['employeesAdd', 'يضيف موظف جديد', 'حساب جديد برقم سري'],
      ['employeesEdit', 'يعدّل اسم موظف', 'تغيير اسم الحساب'],
      ['employeesSuspend', 'يوقف أو يفعّل موظف', 'إيقاف الحساب عن الدخول'],
      ['employeesPassword', 'يغيّر رقم سري لموظف', 'تصفير أو تغيير رقمه السري'],
      ['employeesPerms', 'يعدّل صلاحيات الموظفين', 'الشاشة اللي بتفتحها دلوقتي']
    ]],
    ['الشيفتات', [
      ['shiftSelf', 'يسجّل شيفته', 'بدء الشيفت والاستراحة والإنهاء'],
      ['shiftOwn', 'يشوف شيفتاته وساعاته', 'الكارت بتاعه وساعات النهارده'],
      ['shiftsView', 'يشوف شيفتات كل الموظفين', 'شاشة الشيفتات والتقارير']
    ]],
    ['التقييمات', [
      ['reviews', 'يراجع تقييمات العملاء', 'يعتمد أو يخفي أو يرد على التقييمات']
    ]],
    ['التقارير والسجل', [
      ['reports', 'يشوف تقارير المبيعات', 'مبيعات اليوم والأسبوع والشهر والأرباح'],
      ['analytics', 'يشوف زوار المتجر', 'الزوار الآن وأرقام الزيارات'],
      ['auditView', 'يشوف سجل التغييرات', 'مين عمل إيه وامتى']
    ]]
  ];
  var PERM_LABELS = {};
  PERM_GROUPS.forEach(function (g) { g[1].forEach(function (x) { PERM_LABELS[x[0]] = [x[1], x[2]]; }); });
  function hasPerm(k) { return S.role === 'manager' || (S.perms && S.perms[k] === true); }

  function openPerms(u) {
    var acc = (S.accounts || []).filter(function (x) { return x.u === u; })[0];
    if (!acc) return;
    var p = acc.perms || {};
    var h = '<div class="sheet-h"><b>صلاحيات ' + esc(acc.name) + '</b><button class="icon-btn" id="sheetX" type="button">✕</button></div><div class="sheet-b">';
    h += '<p class="muted" style="font-size:12.5px;margin:0">الصلاحيات دي بتتنفذ على السيرفر، يعني حتى لو الموظف فتح حاجة من بره الشاشة مش هيقدر.</p>';
    PERM_GROUPS.forEach(function (g) {
      h += '<div class="perm-sec">' + g[0] + '</div>';
      g[1].forEach(function (x) {
        var k = x[0], on = p[k] !== undefined ? p[k] !== false : PERM_DEF[k] !== false;
        h += '<label class="perm-row"><span><b>' + x[1] + '</b><i>' + x[2] + '</i></span>' +
          '<input type="checkbox" data-perm="' + k + '"' + (on ? ' checked' : '') + '></label>';
      });
    });
    h += '</div><div class="sheet-f"><button class="btn btn-primary" id="permSave" type="button">حفظ الصلاحيات</button></div>';
    $('#sheet').innerHTML = h;
    $('#sheetWrap').hidden = false;
    $('#sheetX').onclick = closeSheet;
    $('#permSave').onclick = function () {
      var out = {}, btn = $('#permSave');
      $$('[data-perm]').forEach(function (c) { out[c.getAttribute('data-perm')] = c.checked; });
      if (btn) { btn.disabled = true; btn.textContent = 'بيتحفظ…'; }
      fetch('/api/accounts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u: u, action: 'perms', perms: out }), credentials: 'same-origin' })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        .then(function (r) {
          if (btn) { btn.disabled = false; btn.textContent = 'حفظ الصلاحيات'; }
          if (!r || !r.ok) {
            toast(r && r.error === 'manager' ? 'صلاحيات المدير مش بتتغير من هنا' : r && r.error === 'forbidden' ? 'مش مسموح تعدّل الصلاحيات' : 'مقدرتش أحفظ الصلاحيات');
            return;
          }
          acc.perms = (r.account && r.account.perms) ? r.account.perms : out;
          closeSheet(); toast('الصلاحيات اتظبطت'); loadAccounts();
        }).catch(function () {
          if (btn) { btn.disabled = false; btn.textContent = 'حفظ الصلاحيات'; }
          toast('حصلت مشكلة، جرّب تاني');
        });
    };
  }

  /* ---------------- shift ---------------- */
  function shiftLoad() {
    api('/api/shift').then(function (d) {
      if (d && d.ok) { S.shift = d.shift; S.shiftStatus = d.status; S.shiftStats = d.stats; paintShift(); }
    }).catch(function () {});
  }
  function hmBreak(ms) {
    if (ms > 0 && ms < 60000) return 'أقل من دقيقة';
    return hm(Math.round(Math.max(0, ms) / 60000));
  }
  function breakMs(sh) {
    var now = Date.now();
    return ((sh && sh.breaks) || []).reduce(function (a, b) { return a + Math.max(0, (b.e || now) - b.s); }, 0);
  }
  function lastOpenBreak(sh) {
    var open = ((sh && sh.breaks) || []).filter(function (b) { return b.s && !b.e; });
    return open.length ? open[open.length - 1].s : 0;
  }
  function paintShift() {
    var st = $('#shiftState'); if (!st) return;
    var sub = $('#shiftSub'), bBtn = $('#breakBtn'), eBtn = $('#endBtn');
    var sh = S.shift, status = S.shiftStatus || (sh && !sh.out ? 'in' : (sh ? 'out' : 'none'));
    var stats = S.shiftStats || {};
    if ((status === 'in' || status === 'break') && sh) {
      var since = status === 'break' ? (lastOpenBreak(sh) || sh.in) : sh.in;
      st.className = 'sh-state' + (status === 'break' ? ' break' : '');
      st.innerHTML = '<i></i>' + (status === 'break' ? 'في استراحة من ' : 'في الشيفت من ') + fmtTime(since);
      var bms = breakMs(sh);
      sub.textContent = 'شغال ' + hm(stats.netMins || 0) + (bms > 0 ? ' · استراحة ' + hmBreak(bms) : '');
      if (bBtn) { bBtn.hidden = false; bBtn.textContent = status === 'break' ? 'إنهاء الاستراحة' : 'استراحة'; }
      if (eBtn) eBtn.hidden = false;
    } else if (status === 'out' && sh) {
      st.className = 'sh-state out';
      st.innerHTML = '<i></i>خلصت الشيفت ' + fmtTime(sh.out);
      sub.textContent = 'إجمالي ' + hm(stats.mins || 0) + ' · صافي ' + hm(stats.netMins || 0);
      if (bBtn) bBtn.hidden = true;
      if (eBtn) eBtn.hidden = true;
    } else {
      st.className = 'sh-state out';
      st.innerHTML = '<i></i>مفيش شيفت';
      sub.textContent = 'الشيفت بيبدأ أول ما تدخل.';
      if (bBtn) bBtn.hidden = true;
      if (eBtn) eBtn.hidden = true;
    }
  }
  function askPassword(title, bodyHtml, errText) {
    return new Promise(function (resolve) {
      var w = document.createElement('div');
      w.className = 'cf-wrap';
      w.innerHTML = '<div class="cf-scrim"></div>' +
        '<div class="cf" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
        '<div class="cf-ic">🔒</div>' +
        '<div class="cf-h">' + esc(title) + '</div>' +
        '<div class="cf-b">' + bodyHtml +
        '<label class="fld" style="margin-top:10px"><span>كلمة السر</span><input id="cfPw" type="password" maxlength="64" autocomplete="current-password" placeholder="••••"><em class="fld-err" id="cfPwErr">' + esc(errText || '') + '</em></label></div>' +
        '<div class="cf-f"><button class="btn btn-ghost" data-cf="0" type="button">إلغاء</button>' +
        '<button class="btn btn-primary" data-cf="1" type="button">تأكيد</button></div></div>';
      document.body.appendChild(w);
      var inp = w.querySelector('#cfPw'), err = w.querySelector('#cfPwErr');
      if (errText) inp.classList.add('bad');
      setTimeout(function () { inp.focus(); }, 80);
      function done(v) { if (w.parentNode) document.body.removeChild(w); resolve(v); }
      w.querySelector('.cf-scrim').onclick = function () { done(null); };
      w.querySelector('[data-cf="0"]').onclick = function () { done(null); };
      w.querySelector('[data-cf="1"]').onclick = function () {
        if (!inp.value) { err.textContent = 'اكتب كلمة السر'; inp.classList.add('bad'); inp.focus(); return; }
        done(inp.value);
      };
      inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); w.querySelector('[data-cf="1"]').click(); } };
    });
  }
  function hm(mins) {
    var m = Math.max(0, Math.round(mins));
    var h = Math.floor(m / 60), r = m % 60;
    return (h ? h + ' س ' : '') + r + ' د';
  }
  function shiftBreak() {
    api('/api/shift', { action: 'break' }).then(function (r) {
      if (!r || !r.ok) return toast('مقدرتش أسجل الاستراحة');
      S.shift = r.shift; S.shiftStatus = r.status; S.shiftStats = r.stats;
      paintShift();
      toast(r.status === 'break' ? 'بدأت الاستراحة ' + fmtTime(Date.now()) : 'خلصت الاستراحة');
      if (S.view === 'shifts') loadShifts();
    });
  }
  function endShift(errText) {
    var sh = S.shift;
    if (!sh || sh.out) return;
    askPassword('إنهاء الشيفت', 'اكتب كلمة السر بتاعتك عشان يتسجل خروجك. من غيرها الشيفت مش بيتقفل.', errText).then(function (pw) {
      if (!pw) return;
      api('/api/shift', { action: 'out', pw: pw }).then(function (r) {
        if (r && r.ok) {
          S.shift = r.shift; S.shiftStatus = 'out'; S.shiftStats = r.stats;
          paintShift();
          toast('الشيفت خلص ' + fmtTime(r.shift.out));
          if (S.view === 'shifts') loadShifts();
          return;
        }
        if (r && r.error === 'bad') { toast('كلمة السر غلط — الشيفت لسه مفتوح'); return endShift('كلمة السر غلط. جرّب تاني.'); }
        if (r && r.error === 'pw') { return endShift('اكتب كلمة السر.'); }
        toast('مقدرتش أسجل الخروج، جرّب تاني');
      }).catch(function () { toast('حصلت مشكلة، جرّب تاني'); });
    });
  }

  function loadShifts() {
    var from = retFrom(S.shiftF.range);
    api('/api/shifts?from=' + from + '&to=' + (Date.now() + 86400000)).then(function (d) {
      if (d && d.ok) { S.shifts = d.shifts || []; S.shiftTot = d.totals || {}; if (S.view === 'shifts') render(); }
    }).catch(function () {});
  }

  function viewShifts() {
    if (!S.shifts) loadShifts();
    var rows = S.shifts || [];
    var t = S.shiftTot || {};
    var h = '<div class="grid kpis" style="margin-bottom:14px">';
    h += kpi('صافي ساعات العمل', hm(t.net || 0), 'بعد ما نشيل الاستراحات', 'g');
    h += kpi('إجمالي الشيفتات', hm(t.mins || 0), 'من الدخول للخروج', '');
    var anyBreak = rows.some(function (r) { return (r.breaks || []).length > 0; });
    h += kpi('وقت الاستراحات', (!t.breaks && anyBreak) ? 'أقل من دقيقة' : hm(t.breaks || 0), 'مجموع كل الاستراحات', 'o');
    h += kpi('شيفتات مفتوحة', num(t.open || 0), 'من ' + num(t.shifts || 0) + ' شيفت', 'i');
    h += '</div>';
    h += '<section class="card"><div class="card-h"><h3>الشيفتات</h3><span class="hint">' + num(rows.length) + ' شيفت</span></div>';
    h += '<div class="card-b" style="padding-bottom:0"><div class="chips">' +
      [['today', 'اليوم'], ['7', '٧ أيام'], ['30', '٣٠ يوم']].map(function (c) {
        return '<button class="chip' + (S.shiftF.range === c[0] ? ' on' : '') + '" data-shiftrange="' + c[0] + '" type="button">' + c[1] + '</button>';
      }).join('') + '</div></div>';
    h += '<div class="shifts">';
    if (!rows.length) h += '<div class="empty"><b>مفيش شيفتات في الفترة دي</b><span>الشيفت بيبدأ لوحده أول ما الموظف يدخل اللوحة</span></div>';
    rows.forEach(function (r) {
      var brks = (r.breaks || []).map(function (b) {
        var d = Math.max(0, (b.e || Date.now()) - b.s);
        return '<span class="brk"><b>' + fmtTime(b.s) + '</b> → ' + (b.e ? fmtTime(b.e) : 'مفتوحة') + '<i>' + hmBreak(d) + '</i></span>';
      }).join('');
      h += '<div class="shift-card' + (r.open ? ' open' : '') + '">' +
        '<div class="shift-row">' +
          '<div class="sh-who"><b>' + esc(r.name) + '</b><span>' + esc(dayLabel(r.day)) + '</span></div>' +
          '<div class="sh-times"><span>دخول <b>' + fmtTime(r.in) + '</b></span><span>' + (r.out ? 'خروج <b>' + fmtTime(r.out) + '</b>' : (r.onBreak ? 'في استراحة دلوقتي' : 'لسه في الشيفت')) + '</span></div>' +
          '<div class="sh-dur">' + hm(r.mins) + '<i>إجمالي</i></div>' +
          '<div class="sh-dur net">' + hm(r.netMins) + '<i>صافي</i></div>' +
        '</div>' +
        (brks ? '<div class="shift-brks"><span class="sh-brk-t">استراحات · ' + hmBreak(breakMs({ breaks: r.breaks })) + '</span>' + brks + '</div>' : '') +
        '</div>';
    });
    h += '</div></section>';
    return h;
  }
  function dayLabel(day) {
    var today = dayKey(new Date());
    if (day === today) return 'اليوم';
    if (day === dayKey(new Date(Date.now() - 86400000))) return 'أمس';
    var p = String(day).split('-');
    if (p.length === 3) return Number(p[2]) + ' ' + MONTHS[Number(p[1]) - 1];
    return String(day);
  }
  function fmtTime(ms) {
    if (!ms) return '—';
    var d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  /* ---------------- coupons ---------------- */
  function loadCoupons() {
    api('/api/coupons').then(function (d) {
      if (d && d.ok) { S.coupons = d.coupons || []; if (S.view === 'coupons') render(); }
    }).catch(function () {});
  }
  /* ---------------- browser push for new orders ---------------- */
  function b64ToU8(s) {
    var b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    var raw = atob(b), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function pushState() {
    if (!pushSupported()) return 'unsupported';
    if (Notification.permission === 'denied') return 'blocked';
    return S.pushOn ? 'on' : 'off';
  }
  function openPush() {
    var st = pushState();
    var h = '<div class="sheet-h"><b>إشعارات الأوردرات</b><button class="icon-btn" id="sheetX" type="button">✕</button></div><div class="sheet-b">';
    if (st === 'unsupported') {
      h += '<div class="note warn">المتصفح ده مش بيدعم الإشعارات. جرّب Chrome أو Edge على الكمبيوتر، أو أضف اللوحة للشاشة الرئيسية على الموبايل.</div>';
    } else if (st === 'blocked') {
      h += '<div class="note warn"><b>الإشعارات مقفولة من إعدادات المتصفح.</b><span>افتح علامة القفل جنب العنوان ← الإشعارات ← اسمح، وبعدين ارجع هنا.</span></div>';
    } else if (st === 'on') {
      h += '<div class="note ok"><b>الإشعارات شغالة على الجهاز ده</b><span>أي أوردر جديد هيوصلك إشعار على المتصفح حتى لو اللوحة مقفولة.</span></div>' +
        '<button class="btn btn-ghost" id="pushTest" type="button">ابعت إشعار تجريبي</button>' +
        '<button class="btn btn-ghost" id="pushOff" type="button">إيقاف على الجهاز ده</button>';
    } else {
      h += '<div class="note info"><b>شغّل إشعارات الأوردرات</b><span>هنطلب من المتصفح إذن، وبعدها أي أوردر جديد يوصلك إشعار — من غير رسايل مدفوعة.</span></div>' +
        '<button class="btn btn-primary" id="pushOn" type="button">تشغيل الإشعارات</button>';
    }
    if (S.pushLast) h += '<div class="muted" style="font-size:12px;margin-top:8px">آخر إشعار وصل: ' + esc(S.pushLast.title + ' — ' + S.pushLast.body) + '</div>';
    h += '</div>';
    $('#sheet').innerHTML = h;
    $('#sheetWrap').hidden = false;
    $('#sheetX').onclick = closeSheet;
    var on = $('#pushOn'), off = $('#pushOff'), test = $('#pushTest');
    if (on) on.onclick = function () { pushEnable(); };
    if (off) off.onclick = function () { pushDisable(); };
    if (test) test.onclick = function () { pushTest(); };
  }
  function pushEnable() {
    var btn = $('#pushOn'); if (btn) { btn.disabled = true; btn.textContent = 'بيتشغّل…'; }
    Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') { closeSheet(); toast('من غير إذن المتصفح مفيش إشعارات'); return; }
      return navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(function () {
        return navigator.serviceWorker.ready;
      }).then(function (reg) {
        return api('/api/push/key').then(function (k) {
          if (!k || !k.ok || !k.key) throw new Error('nokey');
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(k.key) });
        });
      }).then(function (sub) {
        return api('/api/push/sub', { subscription: sub.toJSON() });
      }).then(function (r) {
        if (!r || !r.ok) throw new Error('sub');
        S.pushOn = true;
        closeSheet(); toast('الإشعارات شغالة على الجهاز ده');
        render();
      });
    }).catch(function () { toast('مقدرتش أشغّل الإشعارات، جرّب تاني'); });
  }
  function pushDisable() {
    navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription();
    }).then(function (sub) {
      if (!sub) return null;
      return api('/api/push/off', { endpoint: sub.endpoint }).then(function () { return sub.unsubscribe(); });
    }).then(function () { S.pushOn = false; closeSheet(); toast('الإشعارات اتقفلت على الجهاز ده'); render(); });
  }
  function pushTest() {
    api('/api/push/test', {}).then(function (r) {
      if (r && r.ok && r.result && r.result.sent) toast('اتبعت — المفروض يظهر دلوقتي');
      else toast('مفيش جهاز مسجل أو الإرسال فشل');
    });
  }
  function pushBoot() {
    if (!pushSupported()) return;
    if (!navigator.serviceWorker.controller) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
    }
    navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.gzPush) { S.pushLast = d.gzPush; if (S.view === 'orders') render(); }
      if (d.gzGo) { location.hash = '#' + String(d.gzGo).replace(/^#?\/?/, '/'); }
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
        if (sub) { S.pushOn = true; render(); }
      }).catch(function () {});
    }
  }

  /* ---------------- sales reports ---------------- */
  function loadReports() {
    api('/api/reports').then(function (d) {
      S.rep = d && d.ok ? d : null;
      S.repErr = d && !d.ok ? (d.error || 'fail') : '';
      if (S.view === 'reports') render();
    }).catch(function () { S.repErr = 'fail'; if (S.view === 'reports') render(); });
  }
  function repPeriod() { return S.repP || 'today'; }
  function stAr(s) {
    var k = String(s || '').toLowerCase();
    if (k.indexOf('deliver') === 0) return 'تم التسليم';
    if (k.indexOf('ship') === 0) return 'تم الشحن';
    if (k.indexOf('confirm') === 0) return 'مؤكد';
    if (k.indexOf('cancel') === 0) return 'ملغي';
    if (k.indexOf('new') === 0) return 'جديد';
    return s;
  }
  function viewReports() {
    var d = S.rep;
    if (!d) {
      if (!S.repErr) loadReports();
      return '<div class="loading"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>';
    }
    var p = repPeriod(), m = d[p] || d.today || {};
    var h = '<div class="segbar" style="margin-bottom:14px">' +
      [['today', 'النهارده'], ['week', 'آخر ٧ أيام'], ['month', 'الشهر']].map(function (x) {
        return '<button class="seg' + (p === x[0] ? ' on' : '') + '" data-repp="' + x[0] + '" type="button">' + x[1] + '</button>';
      }).join('') + '<span class="hint" style="font-size:12px;color:var(--muted)">من أوردرات المتجر الحقيقية</span></div>';
    h += '<div class="grid kpis" style="margin-bottom:14px">';
    h += kpi('المبيعات', egp(m.revenue), m.orders + ' أوردر', 'g');
    h += kpi('الصافي بعد الشحن', egp(m.net), 'بدون الشحن', '');
    h += kpi('الخصومات', egp(m.discounts), 'كوبونات وخصم إضافي', 'o');
    h += kpi('متوسط الأوردر', egp(m.avg), m.items + ' قطعة', '');
    h += '</div>';
    h += '<div class="grid two" style="align-items:start">';
    h += '<section class="card"><div class="card-h"><h3>آخر ١٤ يوم</h3><span class="hint">مبيعات بالجنيه</span></div><div class="card-b">';
    var max = Math.max.apply(null, (d.series || []).map(function (x) { return x.revenue; }).concat([1]));
    h += '<div class="an-bars" style="height:190px">';
    (d.series || []).forEach(function (x) {
      var hh = Math.max(3, Math.round((x.revenue / max) * 100));
      h += '<div class="an-bar" title="' + num(x.orders) + ' أوردر"><b>' + (x.revenue ? num(x.revenue) : '') + '</b><div class="an-col" style="height:' + hh + '%"></div><span>' + dayLabel(x.day).replace('اليوم', 'النهارده') + '</span></div>';
    });
    h += '</div></div></section>';
    h += '<section class="card"><div class="card-h"><h3>أفضل المنتجات</h3><span class="hint">الشهر — بالجنيه</span></div><div class="card-b">';
    if (!(d.top || []).length) h += '<div class="empty"><b>مفيش مبيعات الشهر ده</b><span>أول أوردر يظهر هنا على طول</span></div>';
    else {
      h += '<div class="an-list">';
      d.top.forEach(function (x) {
        h += '<div class="an-row"><span>' + esc(x.name) + ' <em style="color:var(--muted);font-style:normal">×' + num(x.qty) + '</em></span><b>' + egp(x.revenue) + '</b></div>';
      });
      h += '</div>';
    }
    h += '</div></section>';
    h += '</div>';
    h += '<section class="card" style="margin-top:14px"><div class="card-h"><h3>حالة الأوردرات</h3><span class="hint">الشهر</span></div><div class="card-b">';
    var sts = Object.keys(d.statuses || {});
    if (!sts.length) h += '<div class="empty"><b>مفيش أوردرات الشهر ده</b><span></span></div>';
    else {
      h += '<div class="an-list">';
      sts.sort(function (a, b) { return d.statuses[b] - d.statuses[a]; }).forEach(function (k) {
        h += '<div class="an-row"><span>' + esc(stAr(k)) + '</span><b>' + num(d.statuses[k]) + '</b></div>';
      });
      h += '</div>';
    }
    h += '</div></section>';
    h += '<p class="muted" style="font-size:11.5px;margin-top:10px">قيمة المنتجات فوق بسعر القطع قبل الخصم. الأرباح الحقيقية محتاجة سعر التكلفة لكل منتج — مش موجود في بيانات المتجر لحد دلوقتي، فاللي فوق مبيعات بعد الخصم قبل التكلفة.</p>';
    return h;
  }

  /* ---------------- visitors ---------------- */
  var AN_REFRESH = null;
  function loadVisitors() {
    api('/api/analytics/summary').then(function (d) {
      S.an = d && d.ok ? d : null;
      S.anErr = d && !d.ok ? (d.error || 'fail') : '';
      if (S.view === 'visitors') render();
    }).catch(function () { S.anErr = 'fail'; if (S.view === 'visitors') render(); });
  }
  function anRefLabel(r) {
    var k = String(r || '');
    if (!k) return 'مباشر (مفيش مصدر)';
    if (k.indexOf('facebook') > -1 || k.indexOf('fb.') === 0) return 'فيسبوك';
    if (k.indexOf('google') > -1) return 'جوجل';
    if (k.indexOf('instagram') > -1) return 'إنستجرام';
    if (k.indexOf('tiktok') > -1) return 'تيك توك';
    if (k.indexOf('whatsapp') > -1 || k.indexOf('wa.me') > -1) return 'واتساب';
    if (k.indexOf('el-ghazaly') > -1) return 'من المتجر نفسه';
    return k;
  }
  function viewVisitors() {
    var d = S.an;
    if (!d) { if (!S.anErr) loadVisitors(); return '<div class="loading"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>'; }
    var t = d.today || {}, y = d.yesterday || {};
    var diff = (t.visitors || 0) - (y.visitors || 0);
    var h = '<div class="live-card">' +
      '<div class="live-num"><span class="live-dot"></span>' + num(d.live || 0) + '</div>' +
      '<div class="live-lbl">في المتجر الآن</div>' +
      '<div class="live-sub">بيتحدث كل ٣٠ ثانية · آخر قراءة ' + fmtTime(d.ts) + '</div>' +
      '</div>';
    h += '<div class="grid kpis" style="margin:14px 0">';
    h += kpi('زوار النهارده', num(t.visitors || 0), 'أفراد مختلفين', 'g');
    h += kpi('مشاهدات الصفحات', num(t.views || 0), 'النهارده', '');
    h += kpi('امبارح', num(y.visitors || 0) + ' زائر', num(y.views || 0) + ' مشاهدة', 'o');
    h += kpi('الفرق عن امبارح', (diff > 0 ? '+' : '') + num(diff), diff >= 0 ? 'أحسن من امبارح' : 'أقل من امبارح', diff >= 0 ? 'g' : 'i');
    h += '</div>';
    h += '<div class="grid two" style="align-items:start">';
    h += '<section class="card"><div class="card-h"><h3>آخر ٧ أيام</h3><span class="hint">مشاهدات الصفحات</span></div><div class="card-b">';
    var max = Math.max.apply(null, (d.days || []).map(function (x) { return x.views; }).concat([1]));
    h += '<div class="an-bars">';
    (d.days || []).forEach(function (x) {
      var hh = Math.max(3, Math.round((x.views / max) * 100));
      h += '<div class="an-bar"><b>' + num(x.views) + '</b><div class="an-col" style="height:' + hh + '%"></div><span>' + dayLabel(x.day).replace('اليوم', 'النهارده') + '</span></div>';
    });
    h += '</div></div></section>';
    h += '<section class="card"><div class="card-h"><h3>أكتر المنتجات زيارة</h3><span class="hint">النهارده</span></div><div class="card-b">';
    if (!(d.products || []).length) h += '<div class="empty"><b>مفيش زيارات منتجات لسه</b><span>أول ما حد يفتح منتج هيظهر هنا</span></div>';
    else { h += '<div class="an-list">'; d.products.forEach(function (p) { h += '<div class="an-row"><span>' + esc(p.name || p.path) + '</span><b>' + num(p.n) + '</b></div>'; }); h += '</div>'; }
    h += '</div></section>';
    h += '</div>';
    h += '<section class="card" style="margin-top:14px"><div class="card-h"><h3>مصادر الزيارات</h3><span class="hint">النهارده</span></div><div class="card-b">';
    if (!(d.refs || []).length) h += '<div class="empty"><b>مفيش مصادر مسجلة</b><span>الزيارات المباشرة بتتحسب تحت «مباشر»</span></div>';
    else { h += '<div class="an-list">'; d.refs.forEach(function (r) { h += '<div class="an-row"><span>' + esc(anRefLabel(r.ref)) + '</span><b>' + num(r.n) + '</b></div>'; }); h += '</div>'; }
    h += '</div></section>';
    return h;
  }

  /* ---------------- customer reviews ---------------- */
  function loadReviews() {
    var st = (S.revF && S.revF.tab) || 'pending';
    api('/api/reviews?status=' + st).then(function (d) {
      S.reviews = d && d.ok ? (d.reviews || []) : [];
      S.revErr = d && !d.ok ? (d.error || 'fail') : '';
      if (S.view === 'reviews') render();
    }).catch(function () { S.reviews = []; S.revErr = 'fail'; if (S.view === 'reviews') render(); });
  }
  function starStr(n) {
    var s = '';
    for (var i = 1; i <= 5; i++) s += i <= n ? '★' : '☆';
    return s;
  }
  function viewReviews() {
    var f = S.revF || (S.revF = { tab: 'pending' });
    if (!S.reviews) loadReviews();
    if (!S.cat) { loadCat().then(function () { if (S.view === 'reviews') render(); }); }
    var names = {};
    ((S.cat && S.cat.products) || []).forEach(function (p) { if (p && p.id) names[String(p.id).toLowerCase()] = (p.name && p.name.ar) || p.id; });
    var list = S.reviews || [];
    var h = '<div class="grid kpis" style="margin-bottom:14px">';
    h += kpi('مستنية المراجعة', f.tab === 'pending' ? num(list.length) : '—', 'تقييمات لسه مش منشورة', 'o');
    h += kpi('منشورة', f.tab === 'approved' ? num(list.length) : '—', 'ظاهرة في المتجر', 'g');
    h += kpi('مخفية', f.tab === 'hidden' ? num(list.length) : '—', 'متشالة من المتجر', 'i');
    h += '</div>';
    h += '<section class="card"><div class="card-h"><h3>تقييمات العملاء</h3><span class="hint">الرد بيظهر في المتجر تحت التقييم باسم «رد الغزالي»</span></div>';
    h += '<div class="card-b" style="padding-bottom:0"><div class="chips">' +
      [['pending', 'مستنية'], ['approved', 'منشورة'], ['hidden', 'مخفية']].map(function (c) {
        return '<button class="chip' + (f.tab === c[0] ? ' on' : '') + '" data-revtab="' + c[0] + '" type="button">' + c[1] + '</button>';
      }).join('') + '</div></div>';
    if (S.revErr === 'nokey') h += '<div class="card-b"><div class="empty"><b>مفتاح المتجر مش متظبط</b><span>لازم مفتاح مراجعة التقييمات في إعدادات السيرفر عشان الشاشة تشتغل.</span></div></div>';
    else if (S.revErr === 'forbidden') h += '<div class="card-b"><div class="empty"><b>مش مسموح</b><span>مراجعة التقييمات محتاجة صلاحية.</span></div></div>';
    else if (!list.length) h += '<div class="card-b"><div class="empty"><b>مفيش تقييمات هنا</b><span>لسه مفيش تقييمات في الحالة دي.</span></div></div>';
    else {
      h += '<div class="rvlist">';
      list.forEach(function (r) {
        h += '<div class="rvcard">' +
          '<div class="rv-top"><span class="rv-stars">' + starStr(r.rating) + '</span>' +
          '<span class="rv-date">' + (r.date ? fmtDate(parseDate(r.date)) : '—') + '</span></div>' +
          '<div class="rv-meta"><span>' + esc(names[String(r.product || '').toLowerCase()] || r.product || '—') + '</span>' +
          (r.order ? '<span dir="ltr">' + esc(r.order) + '</span>' : '') +
          (r.customer ? '<span>' + esc(r.customer) + '</span>' : '') + '</div>' +
          (r.body ? '<p class="rv-body">' + esc(r.body) + '</p>' : '') +
          (r.reply ? '<div class="rv-reply"><b>رد الغزالي</b>' + esc(r.reply) + '</div>' : '') +
          '<div class="rv-act">' +
            (r.status === 'approved' ? '' : '<button class="btn btn-ghost btn-sm" data-rev="approve" data-id="' + esc(r.id) + '" type="button">اعتماد</button>') +
            (r.status === 'hidden' ? '' : '<button class="btn btn-ghost btn-sm danger" data-rev="hide" data-id="' + esc(r.id) + '" type="button">إخفاء</button>') +
            '<button class="btn btn-ghost btn-sm" data-revreply="' + esc(r.id) + '" type="button">' + (r.reply ? 'تعديل الرد' : 'رد') + '</button>' +
          '</div>' +
          '<div class="rv-replybox" id="rvr-' + esc(r.id) + '" hidden>' +
            '<input type="text" maxlength="600" placeholder="اكتب رد الغزالي…" value="' + esc(r.reply || '') + '" data-rvin="' + esc(r.id) + '">' +
            '<button class="btn btn-primary btn-sm" data-revsend="' + esc(r.id) + '" type="button">حفظ الرد</button>' +
          '</div>' +
        '</div>';
      });
      h += '</div>';
    }
    h += '</section>';
    return h;
  }
  function reviewAct(id, action, reply) {
    var body = { id: id, action: action };
    if (action === 'reply') body.reply = reply;
    api('/api/reviews/moderate', body).then(function (r) {
      if (!r || !r.ok) return toast(r && r.error === 'nokey' ? 'مفتاح المتجر مش متظبط' : 'مقدرتش أحفظ التعديل');
      toast(action === 'approve' ? 'التقييم اتنشر' : action === 'hide' ? 'التقييم اتشال' : 'الرد اتحفظ');
      loadReviews();
    }).catch(function () { toast('حصلت مشكلة، جرّب تاني'); });
  }

  function couponValid(c) {
    if (!c.active) return 'موقوف';
    if (c.expires) { var end = new Date(c.expires + 'T23:59:59'); if (Date.now() > end.getTime()) return 'منتهي'; }
    if (Number(c.maxUses) > 0 && Number(c.uses || 0) >= Number(c.maxUses)) return 'خلص استخدامه';
    return 'شغال';
  }
  function viewCoupons() {
    if (!S.coupons) loadCoupons();
    var list = S.coupons || [];
    var f = S.couponF || (S.couponF = { code: '', type: 'percent', value: '', min: '', expires: '', maxUses: '' });
    var open = !!S.couponOpen;
    var ed = S.couponEdit ? (list.filter(function (c) { return c.code === S.couponEdit; })[0] || null) : null;
    var h = '<div class="stk-tools" style="margin-bottom:12px">' +
      '<button class="btn ' + (open ? 'btn-ghost' : 'btn-primary') + '" id="cpNew" type="button">' + (open ? 'إلغاء' : '+ كوبون جديد') + '</button>' +
      '<span class="hint" style="font-size:12px;color:var(--muted)">الكوبون بيتحسب في السيرفر قبل تأكيد الأوردر</span></div>';
    h += '<div class="grid' + (open ? ' two' : '') + '" style="margin-bottom:14px">';
    if (open) {
    h += '<section class="card" id="cpForm"><div class="card-h"><h3>' + (ed ? 'تعديل كوبون ' + esc(ed.code) : 'كوبون جديد') + '</h3><span class="hint">' + (ed ? 'نفس الكوبون، القيم الجديدة بتشتغل فورًا' : 'بيتطبق على المتجر') + '</span></div><div class="card-b" style="display:grid;gap:10px">';
    h += '<label class="fld"><span>الكود</span><input id="cpCode" type="text" dir="ltr" autocapitalize="characters" autocomplete="off" placeholder="WELCOME10" value="' + esc(f.code) + '" maxlength="24"><em class="fld-err" id="cpErrCode"></em></label>';
    h += '<div class="frow"><label class="fld"><span>النوع</span><select id="cpType"><option value="percent"' + (f.type === 'percent' ? ' selected' : '') + '>نسبة %</option><option value="amount"' + (f.type === 'amount' ? ' selected' : '') + '>مبلغ ثابت</option></select></label>' +
      '<label class="fld"><span>القيمة</span><input id="cpValue" type="text" inputmode="numeric" data-digits="1" autocomplete="off" placeholder="10" value="' + esc(f.value) + '"><em class="fld-err" id="cpErrValue"></em></label></div>';
    h += '<div class="frow"><label class="fld"><span>أقل أوردر (ج.م)</span><input id="cpMin" type="text" inputmode="numeric" data-digits="1" autocomplete="off" placeholder="0" value="' + esc(f.min) + '"><em class="fld-err" id="cpErrMin"></em></label>' +
      '<label class="fld"><span>أقصى استخدامات</span><input id="cpUses" type="text" inputmode="numeric" data-digits="1" autocomplete="off" placeholder="فاضي = بلا حد" value="' + esc(f.maxUses) + '"><em class="fld-err" id="cpErrUses"></em></label></div>';
    h += '<div class="frow"><label class="fld"><span>أقل فاتورة (ج.م)</span><input id="cpMinInv" type="text" inputmode="numeric" data-digits="1" autocomplete="off" placeholder="فاضي = بلا حد" value="' + esc(f.minInvoice) + '"><em class="fld-err" id="cpErrMinInv"></em></label>' +
      '<label class="fld"><span>أقصى فاتورة (ج.م)</span><input id="cpMaxInv" type="text" inputmode="numeric" data-digits="1" autocomplete="off" placeholder="فاضي = بلا حد" value="' + esc(f.maxInvoice) + '"><em class="fld-err" id="cpErrMaxInv"></em></label></div>';
    h += '<label class="fld"><span>أقصى خصم (ج.م)</span><input id="cpMaxDisc" type="text" inputmode="numeric" data-digits="1" autocomplete="off" placeholder="فاضي = بلا حد — بيمنع النسبة إنها تزيد عنه" value="' + esc(f.maxDiscount) + '"><em class="fld-err" id="cpErrMaxDisc"></em></label>';
    h += '<div class="frow"><label class="fld"><span>تاريخ البداية (اختياري)</span><input id="cpStart" type="date" value="' + esc(f.starts || '') + '"><em class="fld-err" id="cpErrStart"></em></label>' +
      '<label class="fld"><span>تاريخ الانتهاء (اختياري)</span><input id="cpExp" type="date" value="' + esc(f.expires) + '"><em class="fld-err" id="cpErrExp"></em></label></div>';
    h += '<label class="fld"><span>مرات لكل عميلة (فاضي = بلا حد)</span><input id="cpPer" type="text" inputmode="numeric" data-digits="1" autocomplete="off" placeholder="1" value="' + esc(f.perCustomer || '') + '"><em class="fld-err" id="cpErrPer"></em></label>';
    h += (ed && ed.code !== f.code ? '<p class="muted" style="font-size:12px;margin:0;color:var(--brand)">الكود اتغيّر من ' + esc(ed.code) + ' لـ ' + esc(f.code) + ' — الكود القديم هيقف فورًا ومش هيتحوّل.</p>' : '');
    h += '<button class="btn btn-primary" id="cpSave" type="button">' + (ed ? 'حفظ التعديل' : 'حفظ الكوبون') + '</button>';
    h += '<p class="muted" style="font-size:12px;margin:0">المتجر بيسأل على الكوبون قبل ما يأكد الأوردر.</p>';
    h += '</div></section>';
    }
    h += '<section class="card"><div class="card-h"><h3>الكوبونات</h3><span class="hint">' + num(list.length) + ' كوبون</span></div><div class="card-b" style="padding-bottom:0">';
    h += '<div class="coupons' + (open ? ' narrow' : '') + '">';
    if (!list.length) h += '<div class="empty"><b>مفيش كوبونات لسه</b><span>اعمل أول كوبون من الزرار اللي فوق</span></div>';
    list.forEach(function (c) {
      var st = couponValid(c);
      h += '<div class="cp-card' + (st === 'شغال' ? '' : ' off') + '">' +
        '<div class="cp-top"><b class="cp-code">' + esc(c.code) + '</b><span class="cp-state ' + (st === 'شغال' ? 'on' : 'off') + '">' + st + '</span></div>' +
        '<div class="cp-val">' + (c.type === 'percent' ? num(c.value) + '%' : egp(c.value)) + '</div>' +
        '<div class="cp-meta">' + (Number(c.min) ? '<span>أقل أوردر ' + egp(c.min) + '</span>' : '') +
        (Number(c.minInvoice) || Number(c.maxInvoice) ? '<span>فاتورة ' + (Number(c.minInvoice) ? egp(c.minInvoice) : '٠') + ' — ' + (Number(c.maxInvoice) ? egp(c.maxInvoice) : 'بلا حد') + '</span>' : '') +
        (Number(c.maxDiscount) ? '<span>أقصى خصم ' + egp(c.maxDiscount) + '</span>' : '') +
        '<span>' + num(c.uses || 0) + (Number(c.maxUses) ? ' / ' + num(c.maxUses) : '') + ' استخدام</span>' +
        (c.expires ? '<span>لحد ' + esc(c.expires) + '</span>' : '<span>بلا تاريخ</span>') + '</div>' +
        '<div class="cp-act"><button class="btn btn-ghost btn-sm" data-cpedit="' + esc(c.code) + '" type="button">تعديل</button>' +
        '<button class="btn btn-ghost btn-sm" data-cptoggle="' + esc(c.code) + '" type="button">' + (c.active ? 'إيقاف' : 'تفعيل') + '</button>' +
        '<button class="btn btn-ghost btn-sm danger" data-cpdel="' + esc(c.code) + '" type="button">حذف</button></div></div>';
    });
    h += '</div></div></section></div>';
    return h;
  }
  function cpEl(id) { return $('#' + id); }
  function cpDigits(id) { var e = cpEl(id); return e ? String(e.value || '').replace(/[^\d]/g, '') : ''; }
  function cpSetErr(id, errId, msg) {
    var e = cpEl(id), s = cpEl(errId);
    if (s) s.textContent = msg || '';
    if (e) { if (msg) e.classList.add('bad'); else e.classList.remove('bad'); }
  }
  function cpClearErrs() {
    [['cpCode', 'cpErrCode'], ['cpValue', 'cpErrValue'], ['cpMin', 'cpErrMin'], ['cpUses', 'cpErrUses'], ['cpExp', 'cpErrExp']].forEach(function (m) { cpSetErr(m[0], m[1], ''); });
  }
  function saveCoupon() {
    var codeEl = cpEl('cpCode'), typeEl = cpEl('cpType'), expEl = cpEl('cpExp');
    var code = String(codeEl ? codeEl.value : '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    var type = typeEl && typeEl.value === 'amount' ? 'amount' : 'percent';
    var value = Number(cpDigits('cpValue')) || 0;
    var min = Number(cpDigits('cpMin')) || 0;
    var maxUses = Number(cpDigits('cpUses')) || 0;
    var minInvoice = Number(cpDigits('cpMinInv')) || 0;
    var maxInvoice = Number(cpDigits('cpMaxInv')) || 0;
    var maxDiscount = Number(cpDigits('cpMaxDisc')) || 0;
    cpClearErrs();
    if (codeEl) codeEl.value = code;
    if (!code) { cpSetErr('cpCode', 'cpErrCode', 'اكتب كود بحروف إنجليزي أو أرقام'); if (codeEl) codeEl.focus(); return; }
    if (!value) { cpSetErr('cpValue', 'cpErrValue', 'اكتب قيمة الخصم بالأرقام'); var ve = cpEl('cpValue'); if (ve) ve.focus(); return; }
    if (type === 'percent' && value > 100) { cpSetErr('cpValue', 'cpErrValue', 'النسبة لازم تكون من ١ لـ ١٠٠'); return; }
    if (maxInvoice && minInvoice && maxInvoice < minInvoice) { cpSetErr('cpMaxInv', 'cpErrMaxInv', 'أقصى فاتورة لازم تكون أكبر من أقل فاتورة'); return; }
    var startsEl = cpEl('cpStart'), perEl = cpEl('cpPer');
    var body = { code: code, type: type, value: value, min: min, maxUses: maxUses, minInvoice: minInvoice, maxInvoice: maxInvoice, maxDiscount: maxDiscount, expires: expEl ? String(expEl.value || '') : '', starts: startsEl ? String(startsEl.value || '') : '', perCustomer: Number(cpDigits('cpPer')) || 0 };
    if (S.couponEdit) body.orig = S.couponEdit;
    var btn = cpEl('cpSave'); if (btn) btn.disabled = true;
    api('/api/coupons', body).then(function (r) {
      if (btn) btn.disabled = false;
      if (!r || !r.ok) {
        if (r && r.error === 'code') cpSetErr('cpCode', 'cpErrCode', 'الكود مش مقبول، جرّب حروف إنجليزي أو أرقام');
        else if (r && r.error === 'value') cpSetErr('cpValue', 'cpErrValue', 'القيمة مش مقبولة');
        else if (r && r.error === 'dup') cpSetErr('cpCode', 'cpErrCode', 'فيه كوبون تاني بنفس الكود');
        else if (r && r.error === 'range') cpSetErr('cpMaxInv', 'cpErrMaxInv', 'أقصى فاتورة لازم تكون أكبر من أقل فاتورة');
        else if (r && r.error === 'big') cpSetErr('cpValue', 'cpErrValue', 'المبلغ أكبر من أقصى فاتورة أو أقصى خصم');
        else if (r && r.error === 'dates') cpSetErr('cpStart', 'cpErrStart', 'تاريخ البداية بعد الانتهاء');
        else if (r && r.error === 'notfound') toast('الكوبون مش موجود، حدّث الصفحة');
        else if (r && r.error === 'forbidden') toast('الكوبونات للمدير بس');
        else toast('مقدرتش أحفظ الكوبون، جرّب تاني');
        return;
      }
      toast(S.couponEdit ? 'الكوبون ' + r.coupon.code + ' اتعدّل والقيم الجديدة شغالة' : 'الكوبون ' + r.coupon.code + ' اتسجل وشغال');
      S.couponF = { code: '', type: 'percent', value: '', min: '', expires: '', maxUses: '' };
      S.couponOpen = false; S.couponEdit = null;
      loadCoupons(); render();
    }).catch(function () { if (btn) btn.disabled = false; toast('حصلت مشكلة، جرّب تاني'); });
  }

  /* ---------------- stock alerts (min per size) ---------------- */
  function stockAlerts() {
    var ps = S.stock || [];
    var out = [];
    ps.forEach(function (p) {
      var low = [];
      (p.sizes || []).forEach(function (s) {
        var q = p.qty ? p.qty[s] : null;
        var m = p.min ? p.min[s] : 2;
        if (q === null || q === undefined) return;
        if (q <= (m === undefined || m === null ? 2 : m)) low.push({ size: s, qty: q, min: m });
      });
      if (low.length) out.push({ p: p, low: low });
    });
    return out;
  }

  /* ---------------- extra discount on an order ---------------- */
  function applyExtra(o) {
    var inp = $('#extraVal');
    if (!inp) return;
    var v = Math.max(0, Math.round(Number(inp.value) || 0));
    askConfirm('خصم إضافي', 'هتحط خصم إضافي <b>' + num(v) + ' ج.م</b> على الأوردر <b>' + esc(o.id) + '</b>؟ بيتكتب في الشيت وبيغيّر الإجمالي اللي المندوب بيحصّله.', 'تطبيق', false)
      .then(function (ok) {
        if (!ok) return;
        api('/api/extra', { order_id: o.id, extra: v }).then(function (r) {
          if (!r || !r.ok) return toast('مقدرتش أطبق الخصم');
          toast('اتطبق — الإجمالي بقى ' + num(r.total) + ' ج.م');
          refresh(true).then(function () { openOrder(o.id); });
        }).catch(function () { toast('حصلت مشكلة'); });
      });
  }

  function overviewAlerts() {
    var alerts = stockAlerts();
    var h = '<section class="card"><div class="card-h"><h3>تنبيهات المخزون</h3><span class="hint">' +
      (alerts.length ? num(alerts.length) + ' منتج تحت الحد' : 'كله فوق الحد') + '</span></div><div class="card-b">';
    if (!alerts.length) {
      h += '<p class="muted" style="font-size:13px;margin:0">مفيش مقاس نزل تحت الحد الأدنى.</p>';
    } else {
      h += '<div class="alerts">' + alerts.slice(0, 5).map(function (a) {
        return '<button class="alert-row" type="button" data-alert="1"><b>' + esc(a.p.name) + '</b><span>' +
          a.low.map(function (l) { return esc(l.size) + ' · ' + num(l.qty) + ' من ' + num(l.min); }).join(' · ') + '</span></button>';
      }).join('') + '</div>';
      if (alerts.length > 5) h += '<p class="muted" style="font-size:12px;margin:8px 0 0">و' + num(alerts.length - 5) + ' منتج كمان — افتح المخزون.</p>';
    }
    h += '</div></section>';
    return h;
  }

  /* ---------------- drawer ---------------- */
  function openOrder(id) {
    markRead(id);
    var o = S.orders.filter(function (x) { return x.id === id; })[0];
    if (!o) return;
    var addr = [o.street, o.building && ('عمارة ' + o.building), o.floor && ('دور ' + o.floor), o.apt && ('شقة ' + o.apt)].filter(Boolean).join('، ');
    var h = '<div class="drawer-h"><div style="flex:1"><h2>' + esc(o.name) + '</h2><div class="sub"><span class="oid">' + esc(o.id) + '</span>' + statusBadge(o.status) + '<span>' + fmtDate(o.at) + '</span></div></div>' +
      '<button class="icon-btn" id="drawerClose" type="button" aria-label="إغلاق">✕</button></div>';
    h += '<div class="drawer-b">';
    h += '<div><div class="sec-t">التوصيل</div><dl class="kv">' +
      '<dt>الموبايل</dt><dd><a href="tel:' + esc(o.phone) + '" style="color:var(--brand);font-weight:700">' + esc(o.phone) + '</a>' + (o.phone2 ? ' / ' + esc(o.phone2) : '') + '</dd>' +
      '<dt>المحافظة</dt><dd>' + esc(o.gov || '—') + '</dd><dt>المدينة</dt><dd>' + esc(o.city || '—') + '</dd>' +
      '<dt>المنطقة</dt><dd>' + esc(o.area || '—') + '</dd><dt>العنوان</dt><dd>' + esc(addr || '—') + '</dd>' +
      (o.landmark ? '<dt>علامة</dt><dd>' + esc(o.landmark) + '</dd>' : '') +
      '<dt>التوقيت</dt><dd>' + esc(o.slot || '—') + '</dd></dl></div>';
    h += '<div><div class="sec-t">القطع</div>';
    if (o.items.length) {
      o.items.forEach(function (it) {
        var code = codeForName(it.name);
        h += '<div class="item-line"><div class="nm"><b>' + esc(it.name) + '</b><span>' +
          [it.size && ('مقاس ' + it.size), it.color && colorName(it.color), '×' + it.qty].filter(Boolean).join(' · ') + '</span></div>' +
          (code ? '<button class="code-chip sm" data-copy="' + esc(code) + '" type="button">' + esc(code) + '</button>' : '') +
          (S.role === 'manager' && it.price ? '<div class="money">' + egp(it.price) + '</div>' : '') + '</div>';
      });
    } else {
      h += '<p class="muted" style="font-size:12.5px;white-space:pre-wrap">' + esc(o.itemsRaw) + '</p>';
    }
    if (S.role === 'manager' && o.hasMoney) {
      h += '<div class="totals" style="margin-top:12px">' +
        '<div><span>المجموع الفرعي</span><span>' + egp(o.subtotal) + '</span></div>' +
        (o.discount ? '<div><span>خصم</span><span>− ' + egp(o.discount) + '</span></div>' : '') +
        '<div><span>الشحن</span><span>' + egp(o.shipping) + '</span></div>' +
        '<div class="grand"><span>الإجمالي</span><span>' + egp(o.total) + '</span></div></div>';
    }
    h += '</div>';
    if (o.note) h += '<div><div class="sec-t">ملاحظات</div><div class="note">' + esc(o.note) + '</div></div>';
    h += '<div><div class="sec-t">المرتجعات</div><div id="ordRet" class="ord-ret"><span class="muted">بيتحمّل…</span></div><button class="btn btn-ghost btn-sm" id="retFromOrder" type="button" style="margin-top:8px">تسجيل مرتجع</button></div>';
    if (hasPerm('discount') && o.hasMoney) {
      h += '<div><div class="sec-t">خصم إضافي</div><div class="extra-box">' +
        '<input id="extraVal" type="number" min="0" inputmode="numeric" placeholder="0" value="' + (Number(o.extra) || 0) + '">' +
        '<button class="btn btn-ghost btn-sm" id="extraGo" type="button">تطبيق على الأوردر</button></div></div>';
    }
    h += '<div><div class="sec-t">سجل التغييرات</div><div id="ordAudit" class="ord-audit"><span class="muted">بيتحمّل…</span></div></div>';
    h += '</div>';
    h += '<div class="drawer-f">' + (hasPerm('print') ? '<button class="btn btn-primary" id="printOne" type="button">طباعة البوليسة</button>' : '') +
      '<a class="btn btn-ghost" href="https://wa.me/2' + esc(o.phone.replace(/^0/, '')) + '" target="_blank" rel="noopener">واتساب</a>' +
      '<a class="btn btn-ghost" href="tel:' + esc(o.phone) + '">اتصال</a></div>';
    $('#drawer').innerHTML = h;
    $('#drawerWrap').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#drawerClose').onclick = closeDrawer;
    $('#printOne').onclick = function () { window.open('/label?order=' + encodeURIComponent(o.id), '_blank'); };
    var rfo = $('#retFromOrder'); if (rfo) rfo.onclick = function () { openReturn(o.id); };
    var eg = $('#extraGo'); if (eg) eg.onclick = function () { applyExtra(o); };
    api('/api/returns/order?id=' + encodeURIComponent(o.id)).then(function (d) {
      var el = $('#ordRet'); if (!el) return;
      var rs = (d && d.returns) || [];
      if (!rs.length) { el.innerHTML = '<p class="muted" style="font-size:12.5px;margin:0">مفيش مرتجعات على الأوردر ده.</p>'; return; }
      el.innerHTML = rs.map(function (r) {
        return '<div class="orow-ret"><div><b>' + (r.items || []).map(function (x) { return esc(x.name) + ' ×' + num(x.qty); }).join(' · ') + '</b>' +
          '<span>' + esc(r.reason) + ' · ' + esc(RET_RES[r.resolution] || r.resolution) + '</span></div>' +
          (r.amount !== undefined ? '<div class="money">' + egp(r.amount) + '</div>' : '') + '</div>';
      }).join('');
    }).catch(function () { var el = $('#ordRet'); if (el) el.innerHTML = '<span class="muted">تعذّر التحميل.</span>'; });
    wireCopy($('#drawer'));
    api('/api/audit/order?id=' + encodeURIComponent(o.id)).then(function (d) {
      var el = $('#ordAudit');
      if (!el) return;
      var es = (d && d.entries) || [];
      if (!es.length) { el.innerHTML = '<p class="muted" style="font-size:12.5px;margin:0">مفيش تغييرات مسجّلة على الأوردر ده لسه.</p>'; return; }
      el.innerHTML = es.map(function (e) {
        return '<div class="oa-row"><div class="oa-who">' + esc(e.by) + '<span class="oa-role">' + (e.role === 'manager' ? 'مدير' : 'موظف') + '</span></div>' +
          '<div class="oa-move">' + (e.from ? statusBadge(e.from) + ' ← ' : '') + statusBadge(e.to) + '</div>' +
          '<div class="oa-t">' + fmtDate(new Date(e.t)) + '</div></div>';
      }).join('');
    }).catch(function () { var el = $('#ordAudit'); if (el) el.innerHTML = '<span class="muted">تعذّر تحميل السجل.</span>'; });
  }
  function closeDrawer() { $('#drawerWrap').hidden = true; document.body.style.overflow = ''; }
  function wireCopy(root) {
    $$('[data-copy]', root || document).forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); copyText(b.getAttribute('data-copy')); };
    });
  }

  /* ---------------- events ---------------- */
  function wire() {
    var q = $('#q');
    if (q) q.oninput = function () {
      S.f.q = q.value; var pos = q.selectionStart; render();
      var n = $('#q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} }
    };
    var r = $('#range'); if (r) r.onchange = function () { S.f.range = r.value; render(); };
    $$('.chip[data-st]').forEach(function (c) { c.onclick = function () { S.f.status = c.getAttribute('data-st'); render(); }; });
    $$('.orow').forEach(function (row) {
      row.onclick = function (e) {
        if (e.target.closest('[data-status],[data-print],[data-sel],[data-copy]')) return;
        openOrder(row.getAttribute('data-id'));
      };
    });
    $$('[data-status]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); openStatusSheet(b.getAttribute('data-status')); }; });
    $$('[data-print]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); window.open('/label?order=' + encodeURIComponent(b.getAttribute('data-print')), '_blank'); }; });
    $$('[data-sel]').forEach(function (c) { c.onchange = function () { S.sel[c.getAttribute('data-sel')] = c.checked; render(); }; });
    var psb = $('#printSel');
    if (psb) psb.onclick = function () {
      var ids = Object.keys(S.sel).filter(function (k) { return S.sel[k]; });
      if (ids.length) window.open('/labels?ids=' + ids.map(encodeURIComponent).join(','), '_blank');
    };
    var cs = $('#clearSel'); if (cs) cs.onclick = function () { S.sel = {}; render(); };
    var sq = $('#stockQ');
    if (sq) sq.oninput = function () {
      S.stockQ = sq.value; var pos = sq.selectionStart; render();
      var n = $('#stockQ'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} }
    };
    $$('[data-stkmode]').forEach(function (b) { b.onclick = function () { S.stockMode = b.getAttribute('data-stkmode'); render(); }; });
    var ct = $('#countToggle'); if (ct) ct.onclick = function () { S.countMode = !S.countMode; render(); };
    var sb = $('#stkBelow'); if (sb) sb.onclick = function () { S.stockMode = 'below'; render(); };
    $$('[data-alert]').forEach(function (b) { b.onclick = function () { location.hash = '#/stock'; }; });
    $$('[data-savestock]').forEach(function (b) { b.onclick = function () { saveStockRow(b.getAttribute('data-savestock')); }; });
    $$('[data-retrange]').forEach(function (b) { b.onclick = function () { S.retF.range = b.getAttribute('data-retrange'); S.returns = null; loadReturns(); render(); }; });
    var rw = $('#retWho'); if (rw) rw.onchange = function () { S.retF.u = rw.value; S.returns = null; loadReturns(); };
    ['retNew', 'retNew2'].forEach(function (id) { var b = $('#' + id); if (b) b.onclick = pickOrder; });
    $$('[data-perms]').forEach(function (b) { b.onclick = function () { openPerms(b.getAttribute('data-perms')); }; });
    $$('[data-shiftrange]').forEach(function (b) { b.onclick = function () { S.shiftF.range = b.getAttribute('data-shiftrange'); S.shifts = null; loadShifts(); render(); }; });
    var brb = $('#breakBtn'); if (brb) brb.onclick = shiftBreak;
    var enb = $('#endBtn'); if (enb) enb.onclick = function () { endShift(); };
    $$('[data-revtab]').forEach(function (b) { b.onclick = function () { S.revF.tab = b.getAttribute('data-revtab'); S.reviews = null; S.revErr = ''; loadReviews(); }; });
    $$('[data-rev]').forEach(function (b) { b.onclick = function () { reviewAct(b.getAttribute('data-id'), b.getAttribute('data-rev')); }; });
    $$('[data-revreply]').forEach(function (b) {
      b.onclick = function () { var box = $('#rvr-' + b.getAttribute('data-revreply')); if (box) { box.hidden = !box.hidden; var i = box.querySelector('input'); if (i) i.focus(); } };
    });
    $$('[data-revsend]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-revsend');
        var inp = document.querySelector('[data-rvin="' + id + '"]');
        var v = inp ? String(inp.value || '').trim() : '';
        if (!v) return toast('اكتب الرد الأول');
        if (v.length > 600) return toast('الرد أطول من ٦٠٠ حرف');
        reviewAct(id, 'reply', v);
      };
    });
    $$('[data-repp]').forEach(function (b) { b.onclick = function () { S.repP = b.getAttribute('data-repp'); render(); }; });
    var po = $('#pushOpen'); if (po) po.onclick = openPush;
    var cpN = $('#cpNew'); if (cpN) cpN.onclick = function () { S.couponOpen = !S.couponOpen; S.couponEdit = null; S.couponF = { code: '', type: 'percent', value: '', min: '', expires: '', maxUses: '' }; render(); };
    $$('[data-cpedit]').forEach(function (b) {
      b.onclick = function () {
        var code = b.getAttribute('data-cpedit');
        var c = (S.coupons || []).filter(function (x) { return x.code === code; })[0];
        if (!c) return;
        S.couponEdit = code;
        S.couponOpen = true;
        S.couponF = { code: c.code, type: c.type === 'amount' ? 'amount' : 'percent', value: String(c.value || ''), min: String(c.min || ''), expires: c.expires || '', maxUses: c.maxUses ? String(c.maxUses) : '', minInvoice: c.minInvoice ? String(c.minInvoice) : '', maxInvoice: c.maxInvoice ? String(c.maxInvoice) : '', maxDiscount: c.maxDiscount ? String(c.maxDiscount) : '', starts: c.starts || '', perCustomer: c.perCustomer ? String(c.perCustomer) : '' };
        render();
        var f = $('#cpForm'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    });
    var cpS = $('#cpSave'); if (cpS) cpS.onclick = saveCoupon;
    [['cpCode', 'code', 'cpErrCode'], ['cpValue', 'value', 'cpErrValue'], ['cpMin', 'min', 'cpErrMin'], ['cpExp', 'expires', 'cpErrExp'], ['cpUses', 'maxUses', 'cpErrUses'], ['cpMinInv', 'minInvoice', 'cpErrMinInv'], ['cpMaxInv', 'maxInvoice', 'cpErrMaxInv'], ['cpMaxDisc', 'maxDiscount', 'cpErrMaxDisc']].forEach(function (m) {
      var el = $('#' + m[0]);
      if (!el) return;
      var handler = function () {
        if (el.hasAttribute('data-digits')) {
          var clean = String(el.value || '').replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/[^\d]/g, '');
          if (clean !== el.value) el.value = clean;
        }
        S.couponF[m[1]] = el.value;
        cpSetErr(m[0], m[2], '');
      };
      el.oninput = handler;
      el.onchange = handler;
      el.onblur = handler;
      el.onpaste = function () { setTimeout(handler, 0); };
    });
    var cpT = $('#cpType'); if (cpT) cpT.onchange = function () { S.couponF.type = cpT.value; };
    $$('[data-cptoggle]').forEach(function (b) {
      b.onclick = function () {
        var code = b.getAttribute('data-cptoggle');
        var c = (S.coupons || []).filter(function (x) { return x.code === code; })[0];
        if (!c) return;
        api('/api/coupons', { code: code, type: c.type, value: c.value, min: c.min, expires: c.expires, maxUses: c.maxUses, active: !c.active })
          .then(function () { loadCoupons(); });
      };
    });
    $$('[data-cpdel]').forEach(function (b) {
      b.onclick = function () {
        var code = b.getAttribute('data-cpdel');
        askConfirm('حذف الكوبون', 'هتحذف الكوبون <b>' + esc(code) + '</b>؟ لو حد معاه الكود مش هيشتغل بعد كده.', 'حذف', true)
          .then(function (ok) { if (ok) api('/api/coupons', { code: code, remove: true }).then(function () { loadCoupons(); }); });
      };
    });
    var l2 = $('#logout2'); if (l2) l2.onclick = doLogout;
    var r2 = $('#refresh2'); if (r2) r2.onclick = function () { refresh(false); };
    var f2 = $('#pwForm2'); if (f2) f2.onsubmit = function (e) { e.preventDefault(); savePw('manager', $('#pwMgr').value); };

    var addA = $('#addAcct');
    if (addA) addA.onsubmit = function (e) {
      e.preventDefault();
      var nm = $('#acName').value.trim();
      var pin = String($('#acPin').value || '');
      var pin2 = String($('#acPin2').value || '');
      var role = $('#acRole').value;
      $('#acErr').textContent = '';
      if (!nm) { $('#acErr').textContent = 'اكتب الاسم.'; return; }
      if (pin.length < 4) { $('#acErr').textContent = 'كلمة السر ٤ حروف على الأقل.'; return; }
      if (pin.length > 64) { $('#acErr').textContent = 'كلمة السر طويلة أوي، ٦٤ حرف بحد أقصى.'; return; }
      if (pin !== pin2) { $('#acErr').textContent = 'كلمتين السر مش زي بعض.'; return; }
      api('/api/accounts', { name: nm, pin: pin, role: role }).then(function (r) {
        if (!r.ok) { $('#acErr').textContent = r.error === 'dup' ? 'في حساب بالاسم ده.' : 'مقدرتش أنشئ الحساب.'; return; }
        toast('اتعمل حساب ' + nm);
        S.empF.add = false;
        loadAccounts();
      });
    };
    var eq = $('#empQ');
    if (eq) {
      eq.oninput = function () { S.empF.q = eq.value; S.empFocus = true; render(); };
      if (S.empFocus) { eq.focus(); eq.setSelectionRange(eq.value.length, eq.value.length); S.empFocus = false; }
    }
    $$('[data-empst]').forEach(function (b) { b.onclick = function () { S.empF.st = b.getAttribute('data-empst'); render(); }; });
    ['empAdd', 'empAdd2'].forEach(function (id) { var b = $('#' + id); if (b) b.onclick = function () { S.empF.add = true; render(); var i = $('#acName'); if (i) i.focus(); }; });
    ['empCancel', 'empCancel2'].forEach(function (id) { var b = $('#' + id); if (b) b.onclick = function () { S.empF.add = false; render(); }; });
    $$('[data-pin]').forEach(function (b) {
      b.onclick = function () {
        var u = b.getAttribute('data-pin'), acc = (S.accounts || []).filter(function (x) { return x.u === u; })[0];
        var nm = acc ? acc.name : '';
        askConfirm('تغيير الرقم السري', 'هتغيّر الرقم السري بتاع <b>' + esc(nm) + '</b>. الرقم القديم مش هيفضل شغال.', 'كمّل', false)
          .then(function (ok) { if (!ok) return; S.pinEdit = u; render(); var i = $('#pinEdit'); if (i) i.focus(); });
      };
    });
    $$('[data-cancelpin]').forEach(function (b) { b.onclick = function () { S.pinEdit = null; render(); }; });
    $$('[data-empact]').forEach(function (b) { b.onclick = function () { openEmpAct(b.getAttribute('data-empact')); }; });
    $$('[data-ren]').forEach(function (b) {
      b.onclick = function () { S.renEdit = b.getAttribute('data-ren'); render(); var i = $('#renEdit'); if (i) { i.focus(); i.select(); } };
    });
    $$('[data-cancelren]').forEach(function (b) { b.onclick = function () { S.renEdit = null; render(); }; });
    $$('[data-saveren]').forEach(function (b) {
      b.onclick = function () {
        var v = ($('#renEdit').value || '').trim();
        if (!v) return toast('اكتب الاسم');
        S.renEdit = null;
        acctPatch(b.getAttribute('data-saveren'), { action: 'name', name: v }, 'الاسم اتغير');
      };
    });
    $$('[data-savepin]').forEach(function (b) {
      b.onclick = function () {
        var v = ($('#pinEdit').value || '').replace(/[^0-9]/g, '');
        if (v.length !== 4) return toast('الرقم لازم ٤ أرقام');
        S.pinEdit = null;
        acctPatch(b.getAttribute('data-savepin'), { action: 'pin', pin: v }, 'الرقم اتغير');
      };
    });
    $$('[data-off]').forEach(function (b) {
      b.onclick = function () {
        var u = b.getAttribute('data-off'), acc = (S.accounts || []).filter(function (x) { return x.u === u; })[0];
        var nm = acc ? acc.name : '';
        askConfirm('إيقاف الحساب', 'هتوقف حساب <b>' + esc(nm) + '</b>؟ مش هيقدر يدخل للنظام ولا يغيّر أوردرات لحد ما تفعّله تاني.', 'إيقاف الحساب', true)
          .then(function (ok) { if (ok) acctPatch(u, { action: 'disable' }, 'اتوقف حساب ' + nm); });
      };
    });
    $$('[data-on]').forEach(function (b) {
      b.onclick = function () {
        var u = b.getAttribute('data-on'), acc = (S.accounts || []).filter(function (x) { return x.u === u; })[0];
        var nm = acc ? acc.name : '';
        askConfirm('تفعيل الحساب', 'هترجّع حساب <b>' + esc(nm) + '</b> يشتغل تاني بنفس الرقم السري القديم.', 'تفعيل', false)
          .then(function (ok) { if (ok) acctPatch(u, { action: 'enable' }, 'اشتغل حساب ' + nm); });
      };
    });

    var auWho = $('#auWho'); if (auWho) auWho.onchange = function () { S.auditF.u = auWho.value; loadAudit(); };
    var auFrom = $('#auFrom'); if (auFrom) auFrom.onchange = function () { S.auditF.from = auFrom.value; loadAudit(); };
    var auTo = $('#auTo'); if (auTo) auTo.onchange = function () { S.auditF.to = auTo.value; loadAudit(); };
    var auT = $('#auToday'); if (auT) auT.onclick = function () { var d = dayKey(new Date()); S.auditF.from = d; S.auditF.to = d; loadAudit(); };
    var au7 = $('#au7'); if (au7) au7.onclick = function () { var d = new Date(); S.auditF.from = dayKey(new Date(d.getTime() - 6 * 86400000)); S.auditF.to = dayKey(d); loadAudit(); };
    var auAll = $('#auAll'); if (auAll) auAll.onclick = function () { S.auditF = { u: '', from: '', to: '' }; loadAudit(); };
    if (S.view === 'addproduct') wireAddProduct();
    wireCopy(document);
  }
  function savePw(role, pw) {
    var oldPin = String($('#pwOld').value || '');
    var pin = String(pw || '');
    if (!oldPin) return toast('اكتب كلمة السر الحالية');
    if (pin.length < 4) return toast('كلمة السر الجديدة ٤ حروف على الأقل');
    if (pin.length > 64) return toast('كلمة السر طويلة أوي، ٦٤ حرف بحد أقصى');
    acctPatch(S.u, { action: 'pin', old: oldPin, pin: pin }, 'كلمة السر اتغيرت');
    $('#pwOld').value = ''; $('#pwMgr').value = '';
  }
  function doLogout() { api('/api/logout', {}).then(function () { location.reload(); }); }

  document.addEventListener('DOMContentLoaded', function () {
    var back = $('#whoBack');
    if (back) back.onclick = function () { S.pin = ''; S.picked = null; $('#pinStep').hidden = true; $('#whoStep').hidden = false; };
    if (!AN_REFRESH) AN_REFRESH = setInterval(anTick, 30000);
    pushBoot();
    var pf = $('#pinForm');
    if (pf) pf.onsubmit = function (e) { e.preventDefault(); submitPin(); };
    $('#setupForm').onsubmit = function (e) {
      e.preventDefault();
      var nm = $('#setupName').value.trim();
      var a = String($('#setupPin').value || '');
      var b = String($('#setupPin2').value || '');
      $('#setupErr').textContent = '';
      if (!nm) { $('#setupErr').textContent = 'اكتب اسمك.'; return; }
      if (a.length < 4) { $('#setupErr').textContent = 'كلمة السر ٤ حروف على الأقل.'; return; }
      if (a.length > 64) { $('#setupErr').textContent = 'كلمة السر طويلة أوي، ٦٤ حرف بحد أقصى.'; return; }
      if (a !== b) { $('#setupErr').textContent = 'كلمتين السر مش متطابقين.'; return; }
      api('/api/setup', { token: S.setupToken, name: nm, pin: a }).then(function (r) {
        if (r.ok) { S.role = 'manager'; S.name = r.name; return start(); }
        if (r.error === 'token') $('#setupErr').textContent = 'لينك الإعداد مش صالح.';
        else if (r.error === 'exists') $('#setupErr').textContent = 'في حساب مدير بالفعل.';
        else $('#setupErr').textContent = 'حصلت مشكلة، جرّب تاني.';
      });
    };
    $('#logoutBtn').onclick = doLogout;
    $('#refreshBtn').onclick = function () { refresh(false); };
    $('#bellBtn').onclick = function (e) {
      e.stopPropagation();
      var p = $('#bellPanel'); if (!p) return;
      p.hidden = !p.hidden;
      if (!p.hidden) paintBell();
    };
    document.addEventListener('click', function (e) {
      var p = $('#bellPanel');
      if (p && !p.hidden && !e.target.closest('.bell-wrap')) p.hidden = true;
    });
    $('#menuBtn').onclick = function () { toggleSide(); };
    var scl = $('#sideClose'); if (scl) scl.onclick = function () { toggleSide(false); };
    $$('.nav-item').forEach(function (a) { a.addEventListener('click', function () { toggleSide(false); }); });
    $('#drawerScrim').onclick = closeDrawer;
    var ssc = $('#sideScrim'); if (ssc) ssc.onclick = function () { toggleSide(false); };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggleSide(false); });
    $('#sheetScrim').onclick = closeSheet;
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeDrawer(); closeSheet(); } });
    window.addEventListener('hashchange', route);
    boot();
  });
})();
