// El-Ghazaly admin dashboard — Cloudflare Pages advanced-mode worker.
// Roles: manager (all data) and staff (orders, status, labels — no money in any
// list or analytics payload). All data is fetched server-side.

const UPSTREAM = 'https://script.google.com/macros/s/AKfycbxKEQ2pfKKnJBMD_ObAl5scxsvd1Lvc1Usi5BcZ8_kEfUfFEot-tIoRcYkJMpx9mHwY/exec';
const STORE = 'https://el-ghazaly.pages.dev';
const COOKIE = 'gzadm';
const SESSION_HOURS = 12;
const MONEY_KEYS = ['المجموع الفرعي', 'الخصم', 'خصم إضافي', 'الشحن', 'الإجمالي'];

const SEC = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https://el-ghazaly.pages.dev; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

function json(obj, status, extra) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SEC, extra || {})
  });
}
function html(body, status) {
  return new Response(body, {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, SEC)
  });
}

const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function hmac(key, s) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(s)));
}
function rand(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function timingSafe(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
/* ---------- accounts, PINs, audit ---------- */
const LOCK_STEPS = [30, 60, 120, 300, 900, 1800];
function bytesFromHex(h) {
  const a = new Uint8Array(h.length / 2);
  for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16);
  return a;
}
async function pinHash(pin, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: bytesFromHex(saltHex), iterations: 100000, hash: 'SHA-256' }, key, 256);
  return hex(bits);
}
const getAcct = async (env, u) => (u ? await env.IMAGES.get('acct/' + u, 'json') : null);
const putAcct = async (env, a) => { await env.IMAGES.put('acct/' + a.u, JSON.stringify(a)); };
async function acctIndex(env) {
  const r = await env.IMAGES.get('acctidx', 'json');
  return Array.isArray(r) ? r : [];
}
const setAcctIndex = async (env, list) => { await env.IMAGES.put('acctidx', JSON.stringify(list)); };
async function allAccts(env) {
  const idx = await acctIndex(env);
  const out = [];
  for (const u of idx) { const a = await getAcct(env, u); if (a) out.push(a); }
  return out;
}
const newUid = () => 'u' + Date.now().toString(36) + rand(2);
const digits = (v) => String(v == null ? '' : v).replace(/[^0-9]/g, '');
const PW_MIN = 4, PW_MAX = 64;
const pwOf = (v) => String(v == null ? '' : v);
const pwOk = (v) => pwOf(v).length >= PW_MIN && pwOf(v).length <= PW_MAX;

async function auditWrite(env, e) {
  const stamp = String(e.t).padStart(14, '0');
  const v = JSON.stringify(e);
  const key = 'audit/' + stamp + '/' + rand(3);
  await env.IMAGES.put(key, v);
  if (e.o) {
    await env.IMAGES.put('audit-order/' + e.o + '/' + stamp, v);
    await env.IMAGES.put('audit-last/' + e.o, v);
  }
  return key;
}

function getCookie(req, name) {
  const raw = req.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}
function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
async function makeSession(env, acct) {
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000;
  const sig = await hmac(env.SESSION_SECRET, exp + '.' + acct.role + '.' + acct.u);
  return { value: exp + '.' + acct.role + '.' + acct.u + '.' + sig, maxAge: SESSION_HOURS * 3600 };
}
async function session(req, env) {
  const v = getCookie(req, COOKIE);
  if (!v) return null;
  const [exp, role, u, sig] = v.split('.');
  if (!exp || !role || !u || !sig) return null;
  if (Number(exp) < Date.now()) return null;
  const good = await hmac(env.SESSION_SECRET, exp + '.' + role + '.' + u);
  if (!timingSafe(sig, good)) return null;
  const a = await getAcct(env, u);
  if (!a || !a.active || a.role !== role) return null;
  return { role: role, u: u, name: a.name, acct: a };
}

async function upstream(env, action, payload, method) {
  const body = Object.assign({ action: action, token: env.UPSTREAM_TOKEN }, payload || {});
  const useGet = (method || 'POST') === 'GET';
  const qs = new URLSearchParams();
  if (useGet) Object.keys(body).forEach((k) => qs.set(k, String(body[k])));
  const res = await fetch(useGet ? UPSTREAM + '?' + qs.toString() : UPSTREAM, {
    method: useGet ? 'GET' : 'POST',
    headers: useGet ? {} : { 'Content-Type': 'text/plain;charset=utf-8' },
    body: useGet ? undefined : JSON.stringify(body),
    redirect: 'follow'
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { return { ok: false, error: 'upstream' }; }
}

const lastCache = { t: 0, map: null };
const attempts = new Map();
const trackHits = new Map();
function limited(ip) {
  const now = Date.now();
  const rec = attempts.get(ip) || { n: 0, t: now };
  if (now - rec.t > 10 * 60 * 1000) { rec.n = 0; rec.t = now; }
  rec.n++;
  attempts.set(ip, rec);
  return rec.n > 20;
}

let cat = { at: 0, data: null };
async function catalogue() {
  if (!cat.data || Date.now() - cat.at > 10 * 60 * 1000) {
    const r = await fetch(STORE + '/data/products.json', { cf: { cacheTtl: 600 } });
    cat = { at: Date.now(), data: await r.json() };
  }
  return cat.data;
}

const CUSTOMER_KEYS = ['الموبايل', 'موبايل 2', 'المحافظة', 'المدينة/المركز', 'الحي/المنطقة', 'الشارع', 'رقم العمارة', 'الدور', 'الشقة', 'علامة مميزة', 'الاسم'];
function normReview(r) {
  const v = (k) => (r && r[k] !== undefined && r[k] !== null ? r[k] : '');
  return {
    id: String(v('id')),
    product: String(v('product_id')),
    rating: Number(v('rating')) || 0,
    body: String(v('body') || ''),
    reply: String(v('reply') || ''),
    status: String(v('status') || 'pending'),
    order: String(v('order_id')),
    phone: String(v('phone')),
    date: v('created_at') || '',
    repliedAt: v('replied_at') || '',
    moderatedAt: v('moderated_at') || ''
  };
}

function staffView(order, showCustomer) {
  const o = Object.assign({}, order);
  MONEY_KEYS.forEach((k) => { delete o[k]; });
  if (!showCustomer) CUSTOMER_KEYS.forEach((k) => { delete o[k]; });
  return o;
}

/* ---------------- stock + returns ---------------- */
const REFUND_PIN_LIMIT = 500;
const ARD = (s) => String(s == null ? '' : s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d.]/g, '');

function orderItems(order) {
  const raw = String(order['القطع'] == null ? '' : order['القطع']);
  return raw.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const parts = line.split(/\s+[—–-]\s+/);
    const name = parts.shift().replace(/^\d+\)\s*/, '').trim();
    const o = { name: name, size: '', color: '', qty: 1, price: 0 };
    parts.forEach((p) => {
      const m = p.split(':');
      if (m.length < 2) { const b = Number(ARD(p)); if (b) o.price = b; return; }
      const k = m[0].trim(), v = m.slice(1).join(':').trim();
      if (/المقاس/.test(k)) o.size = v;
      else if (/اللون/.test(k)) o.color = v;
      else if (/الكمية/.test(k)) o.qty = Math.max(1, parseInt(ARD(v), 10) || 1);
      else if (/ج\.م|السعر/.test(k)) o.price = Number(ARD(v)) || 0;
    });
    return o;
  });
}

async function productIndex() {
  const c = await catalogue();
  const byName = {}, byId = {}, list = (c && c.products) || [];
  list.forEach((p) => {
    byId[p.id] = p;
    const ar = ((p.name && p.name.ar) || '').trim();
    if (ar) byName[ar] = p;
  });
  return { byName: byName, byId: byId, list: list };
}

async function stockLoad(env) {
  try { const v = await env.IMAGES.get('qtyall', 'json'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
}
async function stockSave(env, obj) {
  await env.IMAGES.put('qtyall', JSON.stringify(obj));
  await env.IMAGES.put('qtyts', String(Date.now()));
}
function qtyOf(all, p, size) {
  const rec = all[p.id];
  if (rec && rec[size] !== undefined && rec[size] !== null) return Number(rec[size]);
  const st = p.stock || {};
  return st[size] === false ? 0 : null;
}

/* dir -1 = sale (confirm), +1 = undo (cancel) */
async function stockMove(env, order, dir) {
  const oid = String(order['رقم الأوردر'] == null ? '' : order['رقم الأوردر']).trim();
  if (!oid) return { moved: 0 };
  const key = 'moved/' + oid;
  const prev = await env.IMAGES.get(key, 'json');
  const items = orderItems(order);
  const idx = await productIndex();
  const all = await stockLoad(env);
  if (dir < 0) {
    if (prev) return { moved: 0, already: true };
    const log = [];
    for (const it of items) {
      const p = idx.byName[it.name];
      if (!p || !it.size) continue;
      const cur = qtyOf(all, p, it.size);
      if (cur === null) { log.push({ id: p.id, size: it.size, qty: it.qty, unknown: true }); continue; }
      if (!all[p.id]) all[p.id] = {};
      all[p.id][it.size] = Math.max(0, cur - it.qty);
      log.push({ id: p.id, size: it.size, qty: it.qty });
    }
    await stockSave(env, all);
    await env.IMAGES.put(key, JSON.stringify(log));
    return { moved: log.length };
  }
  if (!prev || !Array.isArray(prev)) return { moved: 0 };
  for (const l of prev) {
    if (l.unknown) continue;
    if (!all[l.id]) all[l.id] = {};
    all[l.id][l.size] = (Number(all[l.id][l.size]) || 0) + (Number(l.qty) || 0);
  }
  await stockSave(env, all);
  await env.IMAGES.delete(key);
  return { moved: prev.length };
}

function unitPrice(order, it, idx, items) {
  if (it.price) return it.price;
  const p = idx.byName[it.name];
  if (p && Number(p.price)) return Number(p.price);
  const sub = Number(order['المجموع الفرعي']) || 0;
  const n = items.reduce((a, x) => a + x.qty, 0) || 1;
  return sub ? sub / n : 0;
}

async function computeReturn(env, order, want) {
  const items = orderItems(order);
  const idx = await productIndex();
  const oid = String(order['رقم الأوردر'] == null ? '' : order['رقم الأوردر']).trim();
  const prev = await returnsList(env, 0, Date.now() + 86400000, '', 5000);
  const used = {};
  prev.forEach((r) => {
    if (r.oid !== oid) return;
    (r.items || []).forEach((x) => { const k = x.i + '|' + (x.size || ''); used[k] = (used[k] || 0) + (Number(x.qty) || 0); });
  });
  const lines = [];
  let gross = 0;
  (want || []).forEach((w) => {
    const i = Number(w.i);
    const it = items[i];
    if (!it) return;
    const k = i + '|' + (it.size || '');
    const left = it.qty - (used[k] || 0);
    const q = Math.min(Math.max(0, left), Math.max(0, Math.round(Number(w.qty) || 0)));
    if (!q) return;
    const up = unitPrice(order, it, idx, items);
    gross += up * q;
    lines.push({ i: i, name: it.name, size: it.size, color: it.color, qty: q, unit: Math.round(up) });
  });
  const sub = Number(order['المجموع الفرعي']) || 0, disc = Number(order['الخصم']) || 0;
  const net = sub > 0 ? Math.max(0, (sub - disc) / sub) : 1;
  return { items: items, idx: idx, lines: lines, amount: Math.round(gross * net) };
}

async function managerPinOk(env, pin) {
  const d = digits(pin);
  if (d.length !== 4) return false;
  const roster = await allAccts(env);
  for (const a of roster) {
    if (a.role !== 'manager' || !a.active) continue;
    try { if (timingSafe(await pinHash(d, a.salt), a.hash)) return true; } catch (e) {}
  }
  return false;
}

async function returnsList(env, from, to, who, cap) {
  const ix = await env.IMAGES.get('retidx', 'json');
  const keys = (Array.isArray(ix) ? ix : []).slice().reverse();
  const out = [];
  for (const k of keys) {
    const t = Number(String(k).split('/')[1]);
    if (!t || t < from || t > to) continue;
    const r = await env.IMAGES.get(k, 'json').catch(() => null);
    if (r && (!who || r.u === who)) out.push(r);
    if (out.length >= (cap || 300)) break;
  }
  return out;
}

function stripRet(r) {
  const o = Object.assign({}, r);
  delete o.amount;
  o.items = (r.items || []).map((x) => { const y = Object.assign({}, x); delete y.unit; return y; });
  return o;
}

/* ---------------- permissions ---------------- */
const PERM_KEYS = ['ordersView', 'ordersStatus', 'print', 'customerData', 'prices', 'discount',
  'customersView',
  'addProduct', 'editProduct', 'deleteProduct', 'stock', 'stockMin',
  'returns', 'returnsApprove', 'coupons',
  'employeesView', 'employeesAdd', 'employeesEdit', 'employeesSuspend', 'employeesPassword', 'employeesPerms',
  'shiftSelf', 'shiftOwn', 'shiftsView',
  'reviews', 'analytics', 'auditView', 'reports'];
/* defaults follow what a staff account could already do before these keys existed:
   anything staff could do = on, anything that was manager-only = off */
const PERM_DEFAULT = {
  ordersView: true, ordersStatus: true, print: true, customerData: true,
  prices: false, discount: false,
  customersView: false,
  addProduct: true, editProduct: false, deleteProduct: false,
  stock: true, stockMin: true,
  returns: true, returnsApprove: true,
  coupons: false,
  employeesView: false, employeesAdd: false, employeesEdit: false,
  employeesSuspend: false, employeesPassword: false, employeesPerms: false,
  shiftSelf: true, shiftOwn: true, shiftsView: false,
  reviews: false, analytics: false, auditView: false, reports: false
};
function permsOf(acct) {
  if (!acct) return { prices: false, discount: false, returns: false, stock: false, addProduct: false };
  if (acct.role === 'manager') { const all = {}; PERM_KEYS.forEach((k) => { all[k] = true; }); return all; }
  const p = Object.assign({}, PERM_DEFAULT, acct.perms || {});
  const out = {};
  PERM_KEYS.forEach((k) => { out[k] = p[k] !== false; });
  return out;
}
function can(sess, key) {
  if (!sess) return false;
  if (sess.role === 'manager') return true;
  return permsOf(sess.acct)[key] === true;
}

/* ---------------- shifts ---------------- */
const dayKeyCairo = (t) => {
  const d = new Date((t || Date.now()) + 2 * 3600000);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
};
async function shiftGet(env, u, day) {
  let v = null;
  try { v = await env.IMAGES.get('shift/' + u + '/' + day, 'json'); } catch (e) { v = null; }
  if (!v) return { list: [] };
  if (Array.isArray(v.list)) return v;
  if (v.in) return { list: [{ id: 's' + v.in, in: v.in, out: v.out || 0, breaks: [] }] };
  return { list: [] };
}
async function shiftPut(env, u, day, rec) { await env.IMAGES.put('shift/' + u + '/' + day, JSON.stringify(rec)); }
function shiftOpen(rec) { return ((rec && rec.list) || []).filter((x) => x.in && !x.out).slice(-1)[0] || null; }
function shiftOnBreak(sh) { return !!(sh && (sh.breaks || []).some((b) => b.s && !b.e)); }
function shiftStats(sh, now) {
  const end = sh.out || now || Date.now();
  const total = Math.max(0, Math.round((end - sh.in) / 60000));
  const brk = (sh.breaks || []).reduce((a, b) => a + Math.max(0, Math.round(((b.e || end) - b.s) / 60000)), 0);
  return { mins: total, breakMins: brk, netMins: Math.max(0, total - brk) };
}
/* signing in IS the shift start */
async function shiftStart(env, u) {
  const day = dayKeyCairo();
  const rec = await shiftGet(env, u, day);
  if (shiftOpen(rec)) return rec;
  rec.list.push({ id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), in: Date.now(), out: 0, breaks: [] });
  await shiftPut(env, u, day, rec);
  return rec;
}

/* ---------------- stock minimums ---------------- */
async function minLoad(env) {
  try { const v = await env.IMAGES.get('minall', 'json'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
}
async function minSave(env, obj) { await env.IMAGES.put('minall', JSON.stringify(obj)); }
async function minDef(env) {
  try { const v = await env.IMAGES.get('minset', 'json'); return v && typeof v.def === 'number' ? v.def : 2; } catch (e) { return 2; }
}
function minOf(all, def, id, size) {
  const rec = all[id];
  if (rec && rec[size] !== undefined && rec[size] !== null) return Number(rec[size]);
  return def;
}

/* ---------------- coupons ---------------- */
const COUPON_CODES = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
async function couponsLoad(env) {
  try { const v = await env.IMAGES.get('coupons', 'json'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
async function couponsSave(env, list) { await env.IMAGES.put('coupons', JSON.stringify(list)); }

/* ---------------- web push for the dashboard (VAPID, RFC 8291) ---------------- */
function b64uToBytes(s) {
  const b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = b.length % 4 ? '='.repeat(4 - (b.length % 4)) : '';
  const bin = atob(b + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64u(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function concatBytes() {
  const parts = Array.prototype.slice.call(arguments);
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  parts.forEach((p) => { out.set(p, o); o += p.length; });
  return out;
}
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: info }, key, len * 8);
  return new Uint8Array(bits);
}
async function vapidAuth(env, endpoint) {
  const priv = String(env.VAPID_PRIV || '');
  const pub = String(env.VAPID_PUB || '');
  if (!priv || !pub) return null;
  const u = new URL(endpoint);
  const aud = u.origin;
  const sub = String(env.VAPID_SUB || 'mailto:admin@el-ghazaly.pages.dev');
  const head = bytesToB64u(new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = bytesToB64u(new TextEncoder().encode(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: sub })));
  const signing = head + '.' + body;
  const d = b64uToBytes(priv), p = b64uToBytes(pub);
  const jwk = { kty: 'EC', crv: 'P-256', d: bytesToB64u(d), x: bytesToB64u(p.slice(1, 33)), y: bytesToB64u(p.slice(33)) };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(signing));
  return 'vapid t=' + signing + '.' + bytesToB64u(sig) + ', k=' + pub;
}
async function encryptPush(sub, payload) {
  const uaPub = b64uToBytes((sub.keys || {}).p256dh);
  const auth = b64uToBytes((sub.keys || {}).auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const keyInfo = concatBytes(new TextEncoder().encode('WebPush: info\0'), uaPub, asPub);
  const ikm = await hkdf(auth, shared, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, new TextEncoder().encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, new TextEncoder().encode('Content-Encoding: nonce\0'), 12);
  const plain = concatBytes(new TextEncoder().encode(JSON.stringify(payload)), new Uint8Array([2]));
  const ck = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, ck, plain));
  const rs = new Uint8Array([0, 0, 0x10, 0]);
  const idlen = new Uint8Array([asPub.length]);
  return concatBytes(salt, rs, idlen, asPub, ct);
}
async function pushSend(env, sub, payload) {
  try {
    const auth = await vapidAuth(env, sub.endpoint);
    if (!auth) return { ok: false, error: 'novapid' };
    const body = await encryptPush(sub, payload);
    const r = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        'Authorization': auth,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        'TTL': '900',
        'Urgency': 'high'
      },
      body: body
    });
    return { ok: r.status >= 200 && r.status < 300, status: r.status };
  } catch (e) { return { ok: false, error: 'send' }; }
}
async function pushSubs(env) {
  try { const v = await env.IMAGES.get('push/subs', 'json'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
async function pushSave(env, list) { await env.IMAGES.put('push/subs', JSON.stringify(list.slice(0, 20))); }
async function pushAll(env, payload) {
  const subs = await pushSubs(env);
  let sent = 0, dead = [];
  for (const s of subs) {
    const r = await pushSend(env, s, payload);
    if (r.ok) sent++;
    else if (r.status === 404 || r.status === 410) dead.push(s.endpoint);
  }
  if (dead.length) await pushSave(env, subs.filter((s) => dead.indexOf(s.endpoint) < 0));
  return { sent: sent, total: subs.length, dropped: dead.length };
}

/* ---------------- store analytics (no personal data: vid + path + referrer host only) ----------------
   KV is the scarce resource on the free plan, so hits never touch it: they are counted in the
   isolate's memory and flushed at most once per AN_FLUSH_MS. Analytics losing a few minutes of
   numbers is acceptable; spending the account's write budget is not. */
const AN_FLUSH_MS = 300000;       // at most one KV read+write per isolate per 5 minutes
const AN_KEEP = 8 * 86400;
const AN_LIVE_MS = 300000;        // a beat older than 5 minutes means the visitor is gone
function anDay(t) { return dayKeyCairo(t); }
function anCleanPath(p) {
  let v = String(p || '').slice(0, 200).replace(/[?#].*$/, '');
  if (v.charAt(0) !== '/') v = '/' + v;
  return v;
}
function anRef(r) {
  let v = String(r || '').toLowerCase().trim().slice(0, 120);
  if (!v) return '';
  try { if (v.indexOf('//') > -1) v = new URL(v).hostname; } catch (e) {}
  v = v.replace(/^www\./, '').split('/')[0];
  return v.replace(/[^a-z0-9.-]/g, '').slice(0, 60);
}
function anVid(v) { const t = String(v || '').replace(/[^A-Za-z0-9_-]/g, ''); return t.length >= 6 && t.length <= 64 ? t : ''; }
async function anDayGet(env, day) {
  try {
    const v = await env.IMAGES.get('an/day/' + day, 'json');
    if (v && typeof v === 'object') return v;
  } catch (e) {}
  return { views: 0, beats: 0, vids: {}, paths: {}, refs: {}, live: {} };
}
let anMem = null;
function anState() {
  if (!anMem) anMem = { day: '', views: 0, beats: 0, vids: {}, paths: {}, refs: {}, live: {}, lastFlush: 0 };
  return anMem;
}
function anPrune(m, now) {
  Object.keys(m.live).forEach((v) => { if (now - m.live[v] > AN_LIVE_MS) delete m.live[v]; });
}
function anCount(hit) {
  const now = Date.now(), m = anState(), day = anDay(now);
  if (m.day !== day) { m.day = day; m.views = 0; m.beats = 0; m.vids = {}; m.paths = {}; m.refs = {}; m.live = {}; m.lastFlush = 0; }
  if (hit.e === 'page') {
    m.views++;
    if (Object.keys(m.paths).length < 300 || m.paths[hit.p] !== undefined) m.paths[hit.p] = (m.paths[hit.p] || 0) + 1;
  } else {
    m.beats++;
  }
  if (!m.vids[hit.v] && Object.keys(m.vids).length < 5000) m.vids[hit.v] = 1;
  const r = hit.r || '';
  if (Object.keys(m.refs).length < 100 || m.refs[r] !== undefined) m.refs[r] = (m.refs[r] || 0) + 1;
  m.live[hit.v] = now;
  anPrune(m, now);
  return m;
}
async function anFlush(env) {
  const m = anMem;
  if (!m) return;
  const now = Date.now();
  if (now - m.lastFlush < AN_FLUSH_MS) return;
  m.lastFlush = now;
  const take = { views: m.views, beats: m.beats, vids: m.vids, paths: m.paths, refs: m.refs, live: m.live };
  try {
    const d = await anDayGet(env, m.day);
    d.views = (d.views || 0) + take.views;
    d.beats = (d.beats || 0) + take.beats;
    d.vids = d.vids || {}; d.paths = d.paths || {}; d.refs = d.refs || {}; d.live = d.live || {};
    Object.keys(take.vids).forEach((v) => { if (!d.vids[v] && Object.keys(d.vids).length < 5000) d.vids[v] = 1; });
    Object.keys(take.paths).forEach((p) => { if (d.paths[p] !== undefined || Object.keys(d.paths).length < 300) d.paths[p] = (d.paths[p] || 0) + take.paths[p]; });
    Object.keys(take.refs).forEach((r) => { if (d.refs[r] !== undefined || Object.keys(d.refs).length < 100) d.refs[r] = (d.refs[r] || 0) + take.refs[r]; });
    Object.keys(take.live).forEach((v) => { d.live[v] = take.live[v]; });
    Object.keys(d.live).forEach((v) => { if (now - d.live[v] > AN_LIVE_MS) delete d.live[v]; });
    await env.IMAGES.put('an/day/' + m.day, JSON.stringify(d), { expirationTtl: AN_KEEP });
    m.views = 0; m.beats = 0; m.vids = {}; m.paths = {}; m.refs = {};
  } catch (e) {
    /* KV quota or outage: keep counting in memory and try again in the next window */
  }
}
async function anRecord(env, hit) {
  const m = anCount(hit);
  await anFlush(env);
  return m;
}

/* ---------------- dashboard products (the store reads these) ---------------- */
const STORE_CATS = { dress: 'dress', blouse: 'blouse', pants: 'pants', jacket: 'coat', coat: 'coat', hoodie: 'hoodie', abaya: 'abaya', tunic: 'dress', shoes: 'shoes', set: 'set' };
async function dashProducts(env) {
  try { const v = await env.IMAGES.get('dashproducts', 'json'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
async function dashSave(env, list) { await env.IMAGES.put('dashproducts', JSON.stringify(list.slice(0, 500))); }
function feedProduct(p) {
  const stock = {};
  (p.sizes || []).forEach((s) => { stock[s] = !(p.stock && p.stock[s] === false); });
  const imgs = (p.img || []).filter((u) => /^https:\/\//.test(String(u)));
  return {
    id: String(p.id),
    code: String(p.code || p.id).toUpperCase(),
    name: { ar: (p.name && p.name.ar) || '', en: (p.name && p.name.en) || '' },
    desc: { ar: (p.desc && p.desc.ar) || '', en: (p.desc && p.desc.en) || '' },
    price: Math.round(Number(p.price) || 0),
    oldPrice: Number(p.old) > 0 ? Math.round(Number(p.old)) : null,
    cat: STORE_CATS[p.cat] || 'dress',
    sizes: (p.sizes || []).slice(),
    colors: (p.colors || []).filter((c) => /^[a-z]+$/.test(String(c))),
    stock: stock,
    img: imgs,
    new: !!(p.added && (Date.now() - Number(p.added)) < 30 * 86400000)
  };
}

function egp(n) { return String(Math.round(Number(n) || 0)).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]); }
function couponDiscount(c, subtotal, ctx) {
  const sub = Math.max(0, Number(subtotal) || 0);
  const x = ctx || {};
  if (!c) return { ok: false, error: 'notfound', message: 'الكود ده مش موجود. راجعيه تاني أو كلّمينا على واتساب.' };
  if (!c.active) return { ok: false, error: 'off', message: 'الكوبون ده متوقف دلوقتي. جرّبي كوبون تاني.' };
  const now = Date.now();
  if (c.starts) {
    const from = new Date(String(c.starts) + 'T00:00:00+02:00').getTime();
    if (isFinite(from) && now < from) return { ok: false, error: 'notstarted', starts: c.starts, message: 'الكوبون ده لسه مفتحش — بيشتغل من ' + String(c.starts).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]) + '.' };
  }
  if (c.expires) {
    const end = new Date(String(c.expires) + 'T23:59:59+02:00').getTime();
    if (isFinite(end) && now > end) return { ok: false, error: 'expired', message: 'الكوبون ده انتهت صلاحيته.' };
  }
  if (Number(c.maxUses) > 0 && Number(c.uses || 0) >= Number(c.maxUses)) {
    return { ok: false, error: 'used_up', message: 'الكوبون ده خلص عدد مرات استخدامه.' };
  }
  const per = Number(c.perCustomer) || 0;
  if (per > 0 && x.phone) {
    const by = c.usedBy || {};
    if (Number(by[String(x.phone)]) >= per) {
      return { ok: false, error: 'used_before', message: 'انتِ استخدمتي الكوبون ده قبل كده.' };
    }
  }
  if (Number(c.min) > 0 && sub < Number(c.min)) {
    return { ok: false, error: 'min', min: Number(c.min), short: Number(c.min) - sub, message: 'الكوبون ده بيشتغل من ' + egp(c.min) + ' جنيه — زوّدي ' + egp(Number(c.min) - sub) + ' جنيه.' };
  }
  if (Number(c.minInvoice) > 0 && sub < Number(c.minInvoice)) {
    return { ok: false, error: 'min', min: Number(c.minInvoice), short: Number(c.minInvoice) - sub, message: 'الكوبون ده بيشتغل من ' + egp(c.minInvoice) + ' جنيه — زوّدي ' + egp(Number(c.minInvoice) - sub) + ' جنيه.' };
  }
  if (Number(c.maxInvoice) > 0 && sub > Number(c.maxInvoice)) {
    return { ok: false, error: 'max', max: Number(c.maxInvoice), over: sub - Number(c.maxInvoice), message: 'الكوبون ده لحد ' + egp(c.maxInvoice) + ' جنيه — قلّلي ' + egp(sub - Number(c.maxInvoice)) + ' جنيه.' };
  }
  let d = c.type === 'percent' ? Math.round(sub * (Number(c.value) || 0) / 100) : Math.round(Number(c.value) || 0);
  d = Math.max(0, Math.min(d, sub));
  if (Number(c.maxDiscount) > 0) d = Math.min(d, Number(c.maxDiscount));
  return { ok: true, discount: d, type: c.type, value: Number(c.value) || 0 };
}
function jsonCors(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': 'https://el-ghazaly.pages.dev',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400'
    }
  });
}

async function api(request, env, url) {
  const path = url.pathname;
  const ip = request.headers.get('CF-Connecting-IP') || '0';
  const sess = await session(request, env);


  /* ---- public order tracking for the storefront (CORS, no dashboard session) ---- */
  if (path === '/api/track') {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': 'https://el-ghazaly.pages.dev',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400' } });
    if (request.method !== 'GET') return jsonCors({ ok: false, error: 'method' }, 405);
    const rlKey = 'trk:' + ip;
    const nowT = Date.now();
    const rec = trackHits.get(rlKey) || { n: 0, t: nowT };
    if (nowT - rec.t > 10 * 60 * 1000) { rec.n = 0; rec.t = nowT; }
    rec.n++;
    trackHits.set(rlKey, rec);
    if (rec.n > 60) return jsonCors({ ok: false, error: 'rate' }, 429);
    const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
    const phone = digits(url.searchParams.get('phone') || '');
    if (!code || phone.length < 8) return jsonCors({ ok: false, error: 'not_found' }, 200);
    const tail = phone.slice(-9);
    const d = await upstream(env, 'orders', {}, 'GET');
    if (!d || !d.ok) return jsonCors({ ok: false, error: 'not_found' }, 200);
    let row = null;
    (d.orders || []).forEach((o) => {
      const oc = String(o['رقم الأوردر'] == null ? '' : o['رقم الأوردر']).trim().toUpperCase();
      if (oc === code) row = o;
    });
    if (!row) return jsonCors({ ok: false, error: 'not_found' }, 200);
    const ph = digits(row['الموبايل']);
    const ph2 = digits(row['موبايل 2']);
    const matches = (ph && ph.slice(-9) === tail) || (ph2 && ph2.slice(-9) === tail);
    if (!matches) return jsonCors({ ok: false, error: 'not_found' }, 200);
    const ST_AR2 = { 'جديد': 'new', 'مؤكد': 'confirmed', 'تم الشحن': 'shipped', 'تم التسليم': 'delivered', 'ملغي': 'cancelled', 'ملغى': 'cancelled' };
    const TRACK_ST = { new: 'received', confirmed: 'preparing', shipped: 'out_for_delivery', delivered: 'delivered', cancelled: 'cancelled' };
    const sv = (d.statuses || {})[String(row['رقم الأوردر']).trim()] || {};
    const rawSt = sv.status || row['الحالة'] || row.status || 'جديد';
    const key = ST_AR2[String(rawSt).trim()] || String(rawSt).trim();
    const items = orderItems(row);
    let idx = { byName: {} };
    try { idx = await productIndex(); } catch (e) {}
    const cols = {};
    try { const c = await catalogue(); ((c && c.colours) || []).forEach((x) => { if (x && x.key) cols[x.key] = x.ar || x.key; }); } catch (e) {}
    const outItems = items.map((it) => {
      const p = idx.byName[it.name];
      const price = it.price || (p && Number(p.price)) || 0;
      return {
        code: p ? String(p.id).toUpperCase() : '',
        name: it.name,
        size: it.size || '',
        colour: cols[it.color] || it.color || '',
        qty: it.qty,
        price: Math.round(price)
      };
    });
    const placed = String(row['التاريخ'] == null ? '' : row['التاريخ']).trim();
    let placedIso = '';
    const m = placed.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (m) placedIso = m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':00+02:00';
    let statusAt = sv.at || '';
    if (!statusAt) { try { const e = await env.IMAGES.get('audit-last/' + String(row['رقم الأوردر']).trim(), 'json'); if (e && e.t) statusAt = new Date(e.t).toISOString(); } catch (e) {} }
    return jsonCors({
      ok: true,
      order: {
        code: String(row['رقم الأوردر']).trim(),
        status: TRACK_ST[key] || 'received',
        status_at: statusAt || '',
        placed_at: placedIso,
        total: Math.round(Number(row['الإجمالي']) || 0),
        delivery: Math.round(Number(row['الشحن']) || 0),
        discount: Math.round((Number(row['الخصم']) || 0) + (Number(row['خصم إضافي']) || 0)),
        items: outItems
      }
    });
  }

  /* ---- public coupon endpoints for the storefront (CORS, no dashboard session) ---- */
  /* ---- public store analytics beacon (CORS, no dashboard session) ---- */
  if (path === '/api/analytics/hit' && request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': 'https://el-ghazaly.pages.dev',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400' } });
  }
  if (path === '/api/analytics/hit' && request.method === 'POST') {
    try {
      if (!anLimited(ip)) {
        const raw = await request.text().catch(() => '');
        let body = {};
        try { body = JSON.parse(raw); } catch (e) { body = {}; }
        const v = anVid(body.vid);
        const e = body.event === 'beat' ? 'beat' : (body.event === 'page' ? 'page' : '');
        if (v && e) await anRecord(env, { v: v, p: anCleanPath(body.path), r: anRef(body.ref), e: e });
      }
    } catch (e) { /* a beacon must never surface an error */ }
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': 'https://el-ghazaly.pages.dev',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type' } });
  }


  if (path === '/api/coupon/check' || path === '/api/coupon/redeem') {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': 'https://el-ghazaly.pages.dev',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400' } });
    if (request.method !== 'POST') return jsonCors({ ok: false, error: 'method' }, 405);
    if (limited(ip)) return jsonCors({ ok: false, error: 'rate' }, 429);
    const body = await request.json().catch(() => ({}));
    const code = COUPON_CODES(body.code);
    const list = await couponsLoad(env);
    const c = list.find((x) => x.code === code);
    if (!c) return jsonCors(Object.assign({ ok: false, code: code }, couponDiscount(null, body.subtotal)), 404);
    if (path === '/api/coupon/check') {
      const r = couponDiscount(c, body.subtotal, { phone: String(body.phone || '').replace(/[^0-9]/g, '') });
      if (!r.ok) return jsonCors(Object.assign({ ok: false, code: code }, r), 200);
      return jsonCors({ ok: true, code: code, type: r.type, value: r.value, discount: r.discount, min: Number(c.min) || 0, min_invoice: Number(c.minInvoice) || 0, max_invoice: Number(c.maxInvoice) || 0, max_discount: Number(c.maxDiscount) || 0 });
    }
    if (!body.order_id) return jsonCors({ ok: false, error: 'order' }, 400);
    const oid = String(body.order_id).trim();
    const fresh = await couponsLoad(env);
    const k = fresh.findIndex((x) => x.code === code);
    if (k < 0) return jsonCors({ ok: false, error: 'unknown' }, 404);
    const used = Array.isArray(fresh[k].usedOn) ? fresh[k].usedOn : [];
    if (used.indexOf(oid) < 0) {
      fresh[k].uses = (Number(fresh[k].uses) || 0) + 1;
      fresh[k].usedOn = used.concat([oid]).slice(-500);
      await couponsSave(env, fresh);
    }
    return jsonCors({ ok: true, code: code, uses: fresh[k].uses, maxUses: Number(fresh[k].maxUses) || 0 });
  }

  if (path === '/api/session') {
    let needsSetup = false;
    if (!sess) {
      const roster = await allAccts(env);
      needsSetup = !roster.some((a) => a.role === 'manager');
    }
    return json({ ok: true, authed: !!sess, role: sess ? sess.role : null, name: sess ? sess.name : null, u: sess ? sess.u : null, needsSetup, perms: sess ? permsOf(sess.acct) : null });
  }

  if (path === '/api/roster') {
    const roster = await allAccts(env);
    return json({
      ok: true,
      people: roster.filter((a) => a.active).map((a) => ({ u: a.u, name: a.name, role: sess && sess.role === 'manager' ? a.role : undefined }))
    });
  }

  if (path === '/api/login' && request.method === 'POST') {
    if (limited(ip)) return json({ ok: false, error: 'rate' }, 429);
    const body = await request.json().catch(() => ({}));
    const u = String(body.u || '');
    const pin = pwOf(body.pin);
    if (!u || !pin) return json({ ok: false, error: 'empty' }, 400);
    const a = await getAcct(env, u);
    if (!a || !a.active) return json({ ok: false, error: 'bad' }, 401);
    const now = Date.now();
    if (a.lockUntil && a.lockUntil > now) return json({ ok: false, error: 'locked', wait: Math.ceil((a.lockUntil - now) / 1000) }, 423);
    if (!timingSafe(await pinHash(pin, a.salt), a.hash)) {
      a.fails = (a.fails || 0) + 1;
      let wait = 0;
      if (a.fails >= 5) {
        a.stage = Math.min((a.stage || 0) + 1, LOCK_STEPS.length);
        wait = LOCK_STEPS[a.stage - 1];
        a.lockUntil = now + wait * 1000;
        a.fails = 0;
      }
      await putAcct(env, a);
      if (wait) return json({ ok: false, error: 'locked', wait: wait }, 423);
      return json({ ok: false, error: 'bad', left: Math.max(0, 5 - a.fails) }, 401);
    }
    a.fails = 0; a.stage = 0; a.lockUntil = 0; a.lastIn = now;
    await putAcct(env, a);
    const s = await makeSession(env, a);
    let shift = null;
    try { const rec = await shiftStart(env, a.u); shift = shiftOpen(rec); } catch (e) {}
    return json({ ok: true, role: a.role, name: a.name, u: a.u, perms: permsOf(a), shift: shift }, 200, { 'Set-Cookie': cookieHeader(s.value, s.maxAge) });
  }

  if (path === '/api/setup' && request.method === 'POST') {
    if (limited(ip)) return json({ ok: false, error: 'rate' }, 429);
    const body = await request.json().catch(() => ({}));
    if (!env.SETUP_TOKEN || String(body.token || '') !== env.SETUP_TOKEN) return json({ ok: false, error: 'token' }, 403);
    const roster = await allAccts(env);
    if (roster.some((a) => a.role === 'manager')) return json({ ok: false, error: 'exists' }, 409);
    const name = String(body.name || '').trim() || 'المدير';
    const pin = pwOf(body.pin);
    if (!pwOk(pin)) return json({ ok: false, error: 'pin' }, 400);
    let acct;
    try {
      const salt = rand(16);
      acct = { u: newUid(), name: name, role: 'manager', salt: salt, hash: await pinHash(pin, salt), active: true, created: Date.now(), createdBy: 'setup', fails: 0, stage: 0, lockUntil: 0 };
      await putAcct(env, acct);
      await setAcctIndex(env, roster.map((a) => a.u).concat([acct.u]));
    } catch (e) {
      return json({ ok: false, error: 'dbg', msg: String((e && e.message) || e) }, 500);
    }
    const s = await makeSession(env, acct);
    return json({ ok: true, role: 'manager', name: name }, 200, { 'Set-Cookie': cookieHeader(s.value, s.maxAge) });
  }

  if (path === '/api/logout' && request.method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader('', 0) });
  }

  if (path === '/api/store-logo') {
    let svg = await env.IMAGES.get('store/logo.svg');
    if (!svg) {
      const r = await fetch(STORE + '/', { cf: { cacheTtl: 3600 } });
      const h = await r.text();
      const m = h.match(/<svg class="brand-mark"[\s\S]*?<\/svg>/);
      if (!m) return new Response('no logo', { status: 502 });
      svg = m[0].replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
      await env.IMAGES.put('store/logo.svg', svg);
    }
    return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' } });
  }

  if (path === '/api/barcode') {
    const t = String(url.searchParams.get('t') || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40);
    if (!t) return new Response('no', { status: 400 });
    const key = 'bc/' + t;
    let buf = await env.IMAGES.get(key, 'arrayBuffer');
    if (!buf) {
      const src = 'https://bwipjs-api.metafloor.com/?bcid=code128&text=' + encodeURIComponent(t) + '&scale=4&height=12&includetext=false&padding=2';
      const r = await fetch(src);
      if (!r.ok) return new Response('bc', { status: 502 });
      buf = await r.arrayBuffer();
      await env.IMAGES.put(key, buf);
    }
    return new Response(buf, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' } });
  }

  if (path === '/api/qr') {
    const t = String(url.searchParams.get('t') || '').slice(0, 200);
    if (!t) return new Response('no', { status: 400 });
    const key = 'qr/' + (await sha256(t));
    let buf = await env.IMAGES.get(key, 'arrayBuffer');
    if (!buf) {
      const src = 'https://api.qrserver.com/v1/create-qr-code/?size=420x420&margin=0&ecc=M&data=' + encodeURIComponent(t);
      const r = await fetch(src);
      if (!r.ok) return new Response('qr', { status: 502 });
      buf = await r.arrayBuffer();
      await env.IMAGES.put(key, buf);
    }
    return new Response(buf, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' } });
  }

  if (path.indexOf('/api/img/') === 0) {
    const key = 'img/' + decodeURIComponent(path.slice('/api/img/'.length));
    const obj = await env.IMAGES.get(key, 'arrayBuffer');
    if (!obj) return new Response('not found', { status: 404 });
    return new Response(obj, {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*'
      }
    });
  }

  if (path === '/api/reset-accounts' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    if (!env.SETUP_TOKEN || String(body.token || '') !== env.SETUP_TOKEN) return json({ ok: false, error: 'token' }, 403);
    const roster = await allAccts(env);
    for (const a of roster) await env.IMAGES.delete('acct/' + a.u);
    await setAcctIndex(env, []);
    return json({ ok: true, removed: roster.length }, 200, { 'Set-Cookie': cookieHeader('', 0) });
  }

  if (!sess) return json({ ok: false, error: 'auth' }, 401);

  if (path === '/api/data') {
    const d = await upstream(env, 'orders', {}, 'GET');
    if (!d || !d.ok) return json({ ok: false, error: 'upstream' }, 502);
    const showMoney = can(sess, 'prices');
    const showCust = can(sess, 'customerData');
    const rows = can(sess, 'ordersView') ? (d.orders || []) : [];
    const orders = rows.map((o) => (showMoney && showCust ? o : staffView(o, showCust)));
    let last = {};
    try {
      if (lastCache.map && Date.now() - lastCache.t < 60000) {
        last = lastCache.map;
      } else {
        const ids = orders.map((o) => String(o['رقم الأوردر'] == null ? '' : o['رقم الأوردر']).trim()).filter(Boolean);
        const got = await Promise.all(ids.map((id) => env.IMAGES.get('audit-last/' + id, 'json').catch(() => null)));
        got.forEach((e, i) => { if (e) last[ids[i]] = { t: e.t, by: e.by, from: e.from, to: e.to }; });
        lastCache.t = Date.now(); lastCache.map = last;
      }
    } catch (e) {}
    return json({ ok: true, role: sess.role, name: sess.name, orders: orders, statuses: d.statuses || {}, ts: d.ts, last: last });
  }

  if (path === '/api/accounts' && request.method === 'GET') {
    if (!can(sess, 'employeesView')) return json({ ok: false, error: 'forbidden', need: 'employeesView' }, 403);
    const roster = await allAccts(env);
    const stats = {};
    try {
      const now = Date.now();
      const dayStart = Math.floor((now + 2 * 3600000) / 86400000) * 86400000 - 2 * 3600000;
      const listed = await env.IMAGES.list({ prefix: 'audit/', limit: 1000 });
      const todays = listed.keys.map((k) => k.name).filter((n) => Number(n.split('/')[1]) >= dayStart);
      const rows = await Promise.all(todays.slice(0, 600).map((n) => env.IMAGES.get(n, 'json').catch(() => null)));
      for (const e of rows) {
        if (!e || !e.u) continue;
        const s = stats[e.u] || (stats[e.u] = { moved: 0, returns: 0 });
        if (e.k === 'status') s.moved++;
        else if (e.k === 'return') s.returns++;
      }
    } catch (e) {}
    return json({
      ok: true,
      accounts: roster.map((a) => ({ u: a.u, name: a.name, role: a.role, active: !!a.active, created: a.created || 0, lastIn: a.lastIn || 0, lockUntil: a.lockUntil || 0, perms: permsOf(a), stats: stats[a.u] || { moved: 0, returns: 0 } }))
    });
  }

  if (path === '/api/accounts' && request.method === 'POST') {
    if (!can(sess, 'employeesAdd')) return json({ ok: false, error: 'forbidden', need: 'employeesAdd' }, 403);
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || '').trim();
    const pin = pwOf(body.pin);
    const role = body.role === 'manager' ? 'manager' : 'staff';
    if (!name || name.length > 40) return json({ ok: false, error: 'name' }, 400);
    if (!pwOk(pin)) return json({ ok: false, error: 'pin' }, 400);
    const roster = await allAccts(env);
    if (roster.some((a) => a.name.trim() === name)) return json({ ok: false, error: 'dup' }, 409);
    const salt = rand(16);
    const acct = { u: newUid(), name: name, role: role, salt: salt, hash: await pinHash(pin, salt), active: true, created: Date.now(), createdBy: sess.name, fails: 0, stage: 0, lockUntil: 0 };
    await putAcct(env, acct);
    await setAcctIndex(env, roster.map((a) => a.u).concat([acct.u]));
    await auditWrite(env, { t: Date.now(), k: 'acct', o: '', from: '', to: 'created', by: sess.name, u: sess.u, role: sess.role, target: name });
    return json({ ok: true, account: { u: acct.u, name: acct.name, role: acct.role, active: true, created: acct.created } });
  }

  if (path === '/api/accounts' && request.method === 'PATCH') {
    const body = await request.json().catch(() => ({}));
    const u = String(body.u || '');
    const action = String(body.action || '');
    const target = await getAcct(env, u);
    if (!target) return json({ ok: false, error: 'notfound' }, 404);
    const self = u === sess.u;
    const need = (action === 'disable' || action === 'enable') ? 'employeesSuspend'
      : action === 'perms' ? 'employeesPerms'
      : action === 'name' ? 'employeesEdit'
      : action === 'pin' ? (self ? '' : 'employeesPassword')
      : 'employeesEdit';
    if (need && !can(sess, need)) return json({ ok: false, error: 'forbidden', need: need }, 403);
    if (action === 'disable') {
      if (self) return json({ ok: false, error: 'self' }, 400);
      target.active = false;
    } else if (action === 'enable') {
      target.active = true; target.fails = 0; target.stage = 0; target.lockUntil = 0;
    } else if (action === 'pin') {
      if (self) {
        const okOld = timingSafe(await pinHash(pwOf(body.old), target.salt), target.hash);
        if (!okOld) return json({ ok: false, error: 'old' }, 401);
      }
      const pin = pwOf(body.pin);
      if (!pwOk(pin)) return json({ ok: false, error: 'pin' }, 400);
      target.salt = rand(16);
      target.hash = await pinHash(pin, target.salt);
      target.fails = 0; target.stage = 0; target.lockUntil = 0;
    } else if (action === 'perms') {
      if (target.role === 'manager') return json({ ok: false, error: 'manager' }, 400);
      const inp = body.perms || {};
      const next = Object.assign({}, PERM_DEFAULT, target.perms || {});
      PERM_KEYS.forEach((k) => { if (inp[k] !== undefined) next[k] = !!inp[k]; });
      target.perms = next;
    } else if (action === 'name') {
      const name = String(body.name || '').trim();
      if (!name) return json({ ok: false, error: 'name' }, 400);
      target.name = name;
    } else {
      return json({ ok: false, error: 'action' }, 400);
    }
    await putAcct(env, target);
    if (action !== 'pin' || sess.role === 'manager') {
      await auditWrite(env, { t: Date.now(), k: 'acct', o: '', from: '', to: action, by: sess.name, u: sess.u, role: sess.role, target: target.name });
    }
    return json({ ok: true, account: { u: target.u, name: target.name, role: target.role, active: !!target.active, created: target.created || 0 } });
  }

  if (path === '/api/audit') {
    if (!can(sess, 'auditView')) return json({ ok: false, error: 'forbidden', need: 'auditView' }, 403);
    const from = Number(url.searchParams.get('from')) || 0;
    const to = Number(url.searchParams.get('to')) || Date.now() + 86400000;
    const who = url.searchParams.get('u') || '';
    const lim = Math.min(500, Number(url.searchParams.get('limit')) || 200);
    const listed = await env.IMAGES.list({ prefix: 'audit/', limit: 1000 });
    const keys = listed.keys.map((k) => k.name)
      .filter((n) => { const t = Number(n.split('/')[1]); return t >= from && t <= to; })
      .sort().reverse().slice(0, lim);
    const entries = [];
    for (const k of keys) {
      const e = await env.IMAGES.get(k, 'json').catch(() => null);
      if (e && (!who || e.u === who)) entries.push(e);
    }
    return json({ ok: true, entries: entries, capped: listed.keys.length >= 1000 });
  }

  if (path === '/api/audit/order') {
    const id = url.searchParams.get('id') || '';
    if (!id) return json({ ok: false, error: 'id' }, 400);
    const listed = await env.IMAGES.list({ prefix: 'audit-order/' + id + '/', limit: 100 });
    const keys = listed.keys.map((k) => k.name).sort().reverse();
    const entries = [];
    for (const k of keys) {
      const e = await env.IMAGES.get(k, 'json').catch(() => null);
      if (e) entries.push(e);
    }
    return json({ ok: true, entries: entries });
  }

  if (path === '/api/status' && request.method === 'POST') {
    if (!can(sess, 'ordersStatus')) return json({ ok: false, error: 'forbidden' }, 403);
    const body = await request.json().catch(() => ({}));
    const oid = String(body.order_id || '').trim();
    const want = String(body.status || '').trim();
    if (!oid || !want) return json({ ok: false, error: 'empty' }, 400);
    const ST_AR = { 'جديد': 'new', 'مؤكد': 'confirmed', 'تم الشحن': 'shipped', 'تم التسليم': 'delivered', 'ملغي': 'cancelled', 'ملغى': 'cancelled' };
    const stKey = (v) => { const t = String(v == null ? '' : v).trim(); return ST_AR[t] || t; };
    let prev = '';
    let orderRow = null;
    try {
      const d = await upstream(env, 'orders', {}, 'GET');
      ((d && d.orders) || []).forEach((o) => {
        if (String(o['رقم الأوردر'] == null ? '' : o['رقم الأوردر']).trim() === oid) { prev = stKey(o.status || o['الحالة']); orderRow = o; }
      });
      const sv = ((d && d.statuses) || {})[oid];
      if (sv && sv.status) prev = stKey(sv.status);
    } catch (e) {}
    const r = await upstream(env, 'status', { order_id: oid, status: want, note: body.note });
    if (!r || !r.ok) return json({ ok: false, error: (r && r.error) || 'upstream' }, 400);
    const nowSt = stKey(r.status || want);
    try {
      await auditWrite(env, { t: Date.now(), k: 'status', o: oid, from: prev, to: nowSt, by: sess.name, u: sess.u, role: sess.role });
    } catch (e) {}
    let stockNote = null;
    try {
      if (orderRow && nowSt === 'confirmed') stockNote = await stockMove(env, orderRow, -1);
      else if (orderRow && nowSt === 'cancelled') stockNote = await stockMove(env, orderRow, 1);
    } catch (e) { stockNote = { moved: 0, error: 'stock' }; }
    return json({ ok: true, status: nowSt, at: r.at, stock: stockNote });
  }

  if (path === '/api/products' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const p = body.product || {};
    const editing = !!String(p.id || '').trim();
    if (editing ? !can(sess, 'editProduct') : !can(sess, 'addProduct')) return json({ ok: false, error: 'forbidden' }, 403);
    const nm = p.name || {};
    if (!String(nm.ar || '').trim() || !String(nm.en || '').trim()) return json({ ok: false, error: 'name' }, 400);
    const CATS = ['dress', 'blouse', 'pants', 'jacket', 'coat', 'hoodie', 'abaya', 'tunic', 'shoes'];
    if (CATS.indexOf(p.cat) < 0) return json({ ok: false, error: 'cat' }, 400);
    const price = Math.round(Number(p.price) || 0);
    if (price <= 0) return json({ ok: false, error: 'price' }, 400);
    const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
    const sizes = (p.sizes || []).filter((x) => SIZES.indexOf(x) > -1);
    if (!sizes.length) return json({ ok: false, error: 'sizes' }, 400);
    const colors = (p.colors || []).filter((c) => typeof c === 'string' && /^[a-z]+$/.test(c));
    if (!colors.length) return json({ ok: false, error: 'colors' }, 400);
    const gal = p.gal || {};
    const list = await dashProducts(env);
    const prev = editing ? list.filter((x) => x.id === String(p.id))[0] : null;
    if (editing && !prev) return json({ ok: false, error: 'notfound' }, 404);
    let maxN = 2000;
    list.forEach((x) => { const m = String(x.id || '').match(/([0-9]+)/); if (m) maxN = Math.max(maxN, parseInt(m[1], 10)); });
    const lastRaw = await env.IMAGES.get('meta/last_id');
    const last = lastRaw ? (parseInt(String(lastRaw), 10) || 0) : 0;
    const nextN = Math.max(maxN, last) + 1;
    const id = editing ? String(p.id) : 'g' + nextN;
    if (!editing) await env.IMAGES.put('meta/last_id', String(nextN));
    let slug = String(p.slug || nm.en || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'product';
    const used = {};
    list.forEach((x) => { used[x.slug] = 1; });
    if (used[slug]) slug = slug + '-' + id.replace(/^g/, '');
    const outGal = Object.assign({}, (prev && prev.gal) || {});
    for (const c of colors) {
      const dataUrl = String(gal[c] || '');
      const m = dataUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
      if (!m) continue;
      const bytes = Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0));
      if (bytes.length > 900000) return json({ ok: false, error: 'image_big' }, 400);
      await env.IMAGES.put('img/' + id + '/' + c, bytes, { metadata: { type: m[1] } });
      outGal[c] = 'https://el-ghazaly-admin.pages.dev/api/img/' + id + '/' + c;
    }
    if (!Object.keys(outGal).length) return json({ ok: false, error: 'images' }, 400);
    const stock = {};
    sizes.forEach((sz) => { stock[sz] = !(p.stock && p.stock[sz] === false); });
    const product = {
      id: id, code: id.toUpperCase(), slug: slug || (prev && prev.slug) || id, cat: p.cat,
      name: { ar: String(nm.ar).trim(), en: String(nm.en).trim() },
      desc: { ar: String((p.desc && p.desc.ar) || '').trim(), en: String((p.desc && p.desc.en) || '').trim() },
      price: price, old: Math.round(Number(p.old) || 0),
      colors: colors, sizes: sizes, stock: stock,
      gal: outGal, img: Object.keys(outGal).map((c) => outGal[c]),
      img2: '', added: (prev && prev.added) || Date.now(), sold: (prev && prev.sold) || 0, rating: (prev && prev.rating) || 5, reviews: (prev && prev.reviews) || 0
    };
    const idx = list.findIndex((x) => x.id === id);
    if (idx > -1) list[idx] = product; else list.unshift(product);
    await dashSave(env, list);
    try { await upstream(env, 'addproduct', { product: product }); } catch (e) {}
    try { await auditWrite(env, { t: Date.now(), k: 'product', o: '', from: '', to: editing ? 'edited' : 'added', by: sess.name, u: sess.u, role: sess.role, target: product.code }); } catch (e) {}
    return json({ ok: true, product: product });
  }

  if (path === '/api/products' && request.method === 'DELETE') {
    if (!can(sess, 'deleteProduct')) return json({ ok: false, error: 'forbidden' }, 403);
    const id = url.searchParams.get('id') || '';
    if (!id) return json({ ok: false, error: 'id' }, 400);
    const list = await dashProducts(env);
    const next = list.filter((x) => x.id !== id);
    if (next.length === list.length) return json({ ok: false, error: 'notfound' }, 404);
    await dashSave(env, next);
    try { await upstream(env, 'delproduct', { id: id }); } catch (e) {}
    try { await auditWrite(env, { t: Date.now(), k: 'product', o: '', from: '', to: 'deleted', by: sess.name, u: sess.u, role: sess.role, target: String(id).toUpperCase() }); } catch (e) {}
    return json({ ok: true, deleted: id });
  }

  if (path === '/api/products') {
    const list = await dashProducts(env);
    return json({ ok: true, products: sess.role === 'manager' ? list : list.map((x) => ({ id: x.id })) });
  }

  if (path === '/api/stock' && request.method === 'GET') {
    const idx = await productIndex();
    const all = await stockLoad(env);
    const mins = await minLoad(env);
    const def = await minDef(env);
    const tsRaw = await env.IMAGES.get('qtyts');
    const showPrice = can(sess, 'prices');
    const products = idx.list.map((p) => {
      const qty = {}, min = {};
      (p.sizes || []).forEach((s) => { qty[s] = qtyOf(all, p, s); min[s] = minOf(mins, def, p.id, s); });
      const row = { id: p.id, code: String(p.id).toUpperCase(), name: (p.name && p.name.ar) || p.slug || p.id, sizes: p.sizes || [], colors: p.colors || [], qty: qty, min: min, sold: Number(p.sold) || 0, counted: !!all[p.id] };
      if (showPrice) row.price = Number(p.price) || 0;
      return row;
    });
    return json({ ok: true, products: products, ts: tsRaw ? (Number(String(tsRaw)) || 0) : 0, def: def });
  }

  if (path === '/api/stock' && request.method === 'POST') {
    if (!can(sess, 'stock')) return json({ ok: false, error: 'forbidden' }, 403);
    const body = await request.json().catch(() => ({}));
    if (body.min && Object.keys(body.min).length && !can(sess, 'stockMin')) return json({ ok: false, error: 'forbidden', need: 'stockMin' }, 403);
    const id = String(body.id || '').trim();
    const qin = body.qty || {};
    if (!id) return json({ ok: false, error: 'id' }, 400);
    const idx = await productIndex();
    const p = idx.byId[id];
    if (!p) return json({ ok: false, error: 'notfound' }, 404);
    const all = await stockLoad(env);
    if (!all[id]) all[id] = {};
    let n = 0;
    (p.sizes || []).forEach((s) => {
      if (qin[s] === undefined || qin[s] === null || qin[s] === '') return;
      const v = Math.max(0, Math.min(99999, Math.round(Number(qin[s]) || 0)));
      all[id][s] = v; n++;
    });
    if (!n) return json({ ok: false, error: 'empty' }, 400);
    await stockSave(env, all);
    if (body.min && typeof body.min === 'object') {
      const mins = await minLoad(env);
      if (!mins[id]) mins[id] = {};
      let m = 0;
      (p.sizes || []).forEach((sz) => {
        if (!can(sess, 'stockMin')) return;
        if (body.min[sz] === undefined || body.min[sz] === null || body.min[sz] === '') return;
        mins[id][sz] = Math.max(0, Math.min(9999, Math.round(Number(body.min[sz]) || 0))); m++;
      });
      if (m) await minSave(env, mins);
    }
    try { await auditWrite(env, { t: Date.now(), k: 'stock', o: '', from: '', to: 'count', by: sess.name, u: sess.u, role: sess.role, target: String(id).toUpperCase() }); } catch (e) {}
    return json({ ok: true, id: id, qty: all[id] });
  }

  if (path === '/api/returns/quote' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const oid = String(body.order_id || '').trim();
    if (!oid) return json({ ok: false, error: 'order' }, 400);
    const d = await upstream(env, 'orders', {}, 'GET');
    if (!d || !d.ok) return json({ ok: false, error: 'upstream' }, 502);
    let order = null;
    ((d.orders) || []).forEach((o) => { if (String(o['رقم الأوردر'] == null ? '' : o['رقم الأوردر']).trim() === oid) order = o; });
    if (!order) return json({ ok: false, error: 'order' }, 404);
    const c = await computeReturn(env, order, body.items);
    const resolution = ['refund', 'exchange', 'credit'].indexOf(String(body.resolution)) > -1 ? String(body.resolution) : 'refund';
    return json({
      ok: true, amount: c.amount, limit: REFUND_PIN_LIMIT,
      needPin: resolution === 'refund' && c.amount > REFUND_PIN_LIMIT,
      lines: c.lines.map((l) => ({ i: l.i, name: l.name, size: l.size, color: l.color, qty: l.qty }))
    });
  }

  if (path === '/api/returns' && request.method === 'POST') {
    if (!can(sess, 'returns')) return json({ ok: false, error: 'forbidden' }, 403);
    const body = await request.json().catch(() => ({}));
    const oid = String(body.order_id || '').trim();
    const want = Array.isArray(body.items) ? body.items : [];
    const reason = String(body.reason || '').trim();
    const condition = body.condition === 'damaged' ? 'damaged' : 'good';
    const resolution = ['refund', 'exchange', 'credit'].indexOf(String(body.resolution)) > -1 ? String(body.resolution) : 'refund';
    if (resolution === 'refund' && !can(sess, 'returnsApprove')) return json({ ok: false, error: 'forbidden', need: 'returnsApprove' }, 403);
    if (!oid || !want.length) return json({ ok: false, error: 'empty' }, 400);
    if (!reason) return json({ ok: false, error: 'reason' }, 400);
    const d = await upstream(env, 'orders', {}, 'GET');
    if (!d || !d.ok) return json({ ok: false, error: 'upstream' }, 502);
    let order = null;
    ((d.orders) || []).forEach((o) => { if (String(o['رقم الأوردر'] == null ? '' : o['رقم الأوردر']).trim() === oid) order = o; });
    if (!order) return json({ ok: false, error: 'order' }, 404);
    const c = await computeReturn(env, order, want);
    if (!c.lines.length) return json({ ok: false, error: 'nothing' }, 400);
    if (resolution === 'refund' && c.amount > REFUND_PIN_LIMIT) {
      const okPin = await managerPinOk(env, body.mgrPin);
      if (!okPin) return json({ ok: false, error: 'mgrpin', limit: REFUND_PIN_LIMIT, amount: c.amount }, 403);
    }
    if (condition === 'good') {
      const all = await stockLoad(env);
      c.lines.forEach((l) => {
        const p = c.idx.byName[l.name];
        if (!p || !l.size) return;
        const cur = qtyOf(all, p, l.size);
        if (cur === null) return;
        if (!all[p.id]) all[p.id] = {};
        all[p.id][l.size] = cur + l.qty;
      });
      await stockSave(env, all);
    }
    const rec = {
      t: Date.now(), oid: oid, name: String(order['الاسم'] || '').trim(), items: c.lines,
      reason: reason, condition: condition, resolution: resolution, amount: c.amount,
      by: sess.name, u: sess.u, role: sess.role
    };
    const key = 'ret/' + String(rec.t).padStart(14, '0') + '/' + rand(3);
    await env.IMAGES.put(key, JSON.stringify(rec));
    const ix = await env.IMAGES.get('retidx', 'json');
    const list = Array.isArray(ix) ? ix : [];
    list.push(key);
    await env.IMAGES.put('retidx', JSON.stringify(list.slice(-3000)));
    try { await auditWrite(env, { t: rec.t, k: 'return', o: oid, from: '', to: resolution, by: sess.name, u: sess.u, role: sess.role, amount: rec.amount }); } catch (e) {}
    return json({ ok: true, ret: rec, limit: REFUND_PIN_LIMIT });
  }

  if (path === '/api/returns/order') {
    const id = url.searchParams.get('id') || '';
    if (!id) return json({ ok: false, error: 'id' }, 400);
    const rows = (await returnsList(env, 0, Date.now() + 86400000, '', 3000)).filter((r) => r.oid === id);
    const out = can(sess, 'prices') ? rows : rows.map(stripRet);
    return json({ ok: true, returns: out });
  }

  if (path === '/api/returns') {
    if (!can(sess, 'returns')) return json({ ok: false, error: 'forbidden', need: 'returns' }, 403);
    const from = Number(url.searchParams.get('from')) || 0;
    const to = Number(url.searchParams.get('to')) || Date.now() + 86400000;
    const who = url.searchParams.get('u') || '';
    const rows = await returnsList(env, from, to, who, 400);
    const totals = { count: rows.length, refund: 0, exchange: 0, credit: 0, amount: 0, pieces: 0 };
    rows.forEach((r) => {
      totals.amount += Number(r.amount) || 0;
      totals.pieces += (r.items || []).reduce((a, x) => a + (Number(x.qty) || 0), 0);
      if (r.resolution === 'refund') totals.refund++;
      else if (r.resolution === 'exchange') totals.exchange++;
      else totals.credit++;
    });
    const showMoney = can(sess, 'prices');
    const out = showMoney ? rows : rows.map(stripRet);
    if (!showMoney) delete totals.amount;
    return json({ ok: true, returns: out, totals: totals, limit: REFUND_PIN_LIMIT });
  }


  /* ---- my shift ---- */
  if (path === '/api/shift' && request.method === 'GET') {
    if (!can(sess, 'shiftSelf') && !can(sess, 'shiftOwn')) return json({ ok: false, error: 'forbidden', need: 'shiftSelf' }, 403);
    const day = dayKeyCairo();
    const rec = await shiftGet(env, sess.u, day);
    const cur = shiftOpen(rec);
    const last = rec.list.filter((x) => x.in).slice(-1)[0] || null;
    const sh = cur || last;
    return json({
      ok: true, day: day, name: sess.name,
      shift: sh,
      status: cur ? (shiftOnBreak(cur) ? 'break' : 'in') : (last ? 'out' : 'none'),
      stats: sh ? shiftStats(sh, Date.now()) : null,
      today: rec.list.map((x) => ({ id: x.id, in: x.in, out: x.out || 0, breaks: x.breaks || [] }))
    });
  }
  if (path === '/api/shift' && request.method === 'POST') {
    if (!can(sess, 'shiftSelf')) return json({ ok: false, error: 'forbidden', need: 'shiftSelf' }, 403);
    const body = await request.json().catch(() => ({}));
    const act = String(body.action || '');
    const day = dayKeyCairo();
    const rec = await shiftGet(env, sess.u, day);
    const cur = shiftOpen(rec);
    const now = Date.now();
    if (act === 'break') {
      if (!cur) return json({ ok: false, error: 'closed' }, 400);
      const openB = (cur.breaks || []).filter((b) => b.s && !b.e).slice(-1)[0];
      if (openB) openB.e = now; else cur.breaks.push({ s: now, e: 0 });
      await shiftPut(env, sess.u, day, rec);
      try { await auditWrite(env, { t: now, k: 'shift', o: '', from: '', to: openB ? 'break end' : 'break start', by: sess.name, u: sess.u, role: sess.role }); } catch (e) {}
      return json({ ok: true, day: day, shift: cur, status: openB ? 'in' : 'break', stats: shiftStats(cur, now) });
    }
    if (act === 'out') {
      if (!cur) return json({ ok: false, error: 'closed' }, 400);
      const pw = pwOf(body.pw);
      if (!pw) return json({ ok: false, error: 'pw' }, 400);
      const acct = await getAcct(env, sess.u);
      const okPw = acct ? timingSafe(await pinHash(pw, acct.salt), acct.hash) : false;
      if (!okPw) return json({ ok: false, error: 'bad' }, 401);
      (cur.breaks || []).forEach((b) => { if (b.s && !b.e) b.e = now; });
      cur.out = now;
      await shiftPut(env, sess.u, day, rec);
      try { await auditWrite(env, { t: now, k: 'shift', o: '', from: '', to: 'out', by: sess.name, u: sess.u, role: sess.role }); } catch (e) {}
      return json({ ok: true, day: day, shift: cur, status: 'out', stats: shiftStats(cur, now) });
    }
    return json({ ok: false, error: 'action' }, 400);
  }
  if (path === '/api/shifts') {
    if (!can(sess, 'shiftsView')) return json({ ok: false, error: 'forbidden' }, 403);
    const from = Number(url.searchParams.get('from')) || (Date.now() - 7 * 86400000);
    const to = Number(url.searchParams.get('to')) || (Date.now() + 86400000);
    const roster = await allAccts(env);
    const rows = [];
    const dayMs = 86400000;
    const stop = Math.min(to, Date.now());
    for (let t = from; t <= stop; t += dayMs) {
      const day = dayKeyCairo(t);
      for (const a of roster) {
        const rec = await shiftGet(env, a.u, day);
        (rec.list || []).forEach((x) => {
          if (!x.in) return;
          const st = shiftStats(x, Date.now());
          rows.push({ u: a.u, name: a.name, day: day, id: x.id, in: x.in, out: x.out || 0, mins: st.mins, breakMins: st.breakMins, netMins: st.netMins, breaks: (x.breaks || []).map((b) => ({ s: b.s, e: b.e || 0 })), open: !x.out, onBreak: !x.out && (x.breaks || []).some((b) => b.s && !b.e) });
        });
      }
    }
    rows.sort((x, y) => (y.in || 0) - (x.in || 0));
    const totals = {
      mins: rows.reduce((a, r) => a + (r.mins || 0), 0),
      net: rows.reduce((a, r) => a + (r.netMins || 0), 0),
      breaks: rows.reduce((a, r) => a + (r.breakMins || 0), 0),
      shifts: rows.length,
      open: rows.filter((r) => r.open).length
    };
    return json({ ok: true, shifts: rows.slice(0, 400), totals: totals });
  }

  /* ---- additional discount on an order (needs the discount permission) ---- */
  if (path === '/api/extra' && request.method === 'POST') {
    if (!can(sess, 'discount')) return json({ ok: false, error: 'forbidden' }, 403);
    const body = await request.json().catch(() => ({}));
    const oid = String(body.order_id || '').trim();
    const extra = Math.max(0, Math.round(Number(body.extra) || 0));
    if (!oid) return json({ ok: false, error: 'order' }, 400);
    const r = await upstream(env, 'setextra', { order_id: oid, extra: extra });
    if (!r || !r.ok) return json({ ok: false, error: (r && r.error) || 'upstream' }, 400);
    try { await auditWrite(env, { t: Date.now(), k: 'discount', o: oid, from: '', to: String(extra), by: sess.name, u: sess.u, role: sess.role, amount: extra }); } catch (e) {}
    return json({ ok: true, order_id: oid, extra: extra, total: r.total });
  }

  /* ---- coupons (manager) ---- */
  if (path === '/api/coupons' && request.method === 'GET') {
    if (!can(sess, 'coupons')) return json({ ok: false, error: 'forbidden' }, 403);
    return json({ ok: true, coupons: await couponsLoad(env) });
  }
  if (path === '/api/coupons' && request.method === 'POST') {
    if (!can(sess, 'coupons')) return json({ ok: false, error: 'forbidden' }, 403);
    const body = await request.json().catch(() => ({}));
    const code = COUPON_CODES(body.code);
    if (!code) return json({ ok: false, error: 'code' }, 400);
    const list = await couponsLoad(env);
    const orig = COUPON_CODES(body.orig || '');
    const editing = !!orig;
    let i = list.findIndex((c) => c.code === (editing ? orig : code));
    if (body.remove) {
      if (i < 0) return json({ ok: false, error: 'notfound' }, 404);
      const gone = list.splice(i, 1)[0];
      await couponsSave(env, list);
      try { await auditWrite(env, { t: Date.now(), k: 'coupon', o: '', from: gone.code, to: 'deleted', by: sess.name, u: sess.u, role: sess.role }); } catch (e) {}
      return json({ ok: true, removed: gone.code });
    }
    if (editing && i < 0) return json({ ok: false, error: 'notfound' }, 404);
    if (editing && code !== orig && list.some((c, k) => k !== i && c.code === code)) return json({ ok: false, error: 'dup' }, 409);

    /* every check runs before anything is written, so a failed edit leaves the coupon exactly as it was */
    const type = body.type === 'amount' ? 'amount' : 'percent';
    const value = Math.max(0, Math.round(Number(body.value) || 0));
    if (!value) return json({ ok: false, error: 'value' }, 400);
    if (type === 'percent' && (value < 1 || value > 100)) return json({ ok: false, error: 'value' }, 400);
    const num = (v) => Math.max(0, Math.round(Number(v) || 0));
    const minInvoice = num(body.minInvoice), maxInvoice = num(body.maxInvoice);
    const maxDiscount = num(body.maxDiscount), min = num(body.min);
    if (minInvoice > 0 && maxInvoice > 0 && minInvoice > maxInvoice) return json({ ok: false, error: 'range' }, 400);
    if (type === 'amount' && maxInvoice > 0 && value > maxInvoice) return json({ ok: false, error: 'big' }, 400);
    if (type === 'amount' && maxDiscount > 0 && value > maxDiscount) return json({ ok: false, error: 'big' }, 400);
    const starts = String(body.starts || '').slice(0, 10);
    const expires = String(body.expires || '').slice(0, 10);
    if (starts && expires && starts > expires) return json({ ok: false, error: 'dates' }, 400);

    const prev = i > -1 ? list[i] : null;
    const rec = {
      code: code, type: type, value: value,
      min: min, minInvoice: minInvoice, maxInvoice: maxInvoice, maxDiscount: maxDiscount,
      starts: starts, expires: expires,
      maxUses: num(body.maxUses), perCustomer: num(body.perCustomer),
      uses: prev ? (Number(prev.uses) || 0) : 0,
      usedOn: prev && Array.isArray(prev.usedOn) ? prev.usedOn : [],
      usedBy: prev && prev.usedBy && typeof prev.usedBy === 'object' ? prev.usedBy : {},
      active: body.active === false ? false : true,
      created: prev ? prev.created : Date.now(),
      by: prev ? prev.by : sess.name,
      editedAt: editing ? Date.now() : 0,
      editedBy: editing ? sess.name : ''
    };
    if (i > -1) list[i] = rec; else list.unshift(rec);
    await couponsSave(env, list.slice(0, 200));
    let note = '';
    if (prev) {
      const f = [['code', 'الكود'], ['type', 'النوع'], ['value', 'القيمة'], ['min', 'الحد الأدنى'], ['minInvoice', 'أقل فاتورة'],
        ['maxInvoice', 'أكبر فاتورة'], ['maxDiscount', 'أقصى خصم'], ['starts', 'البداية'], ['expires', 'الانتهاء'],
        ['maxUses', 'عدد الاستخدامات'], ['perCustomer', 'مرات لكل عميلة'], ['active', 'مفعّل']];
      const bits = [];
      f.forEach(([k, ar]) => {
        const a = prev[k] === undefined ? '' : prev[k], b = rec[k] === undefined ? '' : rec[k];
        if (String(a) !== String(b)) bits.push(ar + ': ' + (a === '' || a === undefined ? '—' : a) + ' ← ' + (b === '' || b === undefined ? '—' : b));
      });
      note = bits.join(' · ');
    }
    try {
      await auditWrite(env, { t: Date.now(), k: 'coupon', o: '', from: prev ? prev.code : '', to: (editing ? 'edited ' : 'created ') + code, note: note, by: sess.name, u: sess.u, role: sess.role });
    } catch (e) {}
    return json({ ok: true, coupon: rec, note: note });
  }


  /* ---- customer reviews: proxied to the store, the key never leaves the server ---- */
  if (path === '/api/reviews' && request.method === 'GET') {
    if (!can(sess, 'reviews')) return json({ ok: false, error: 'forbidden' }, 403);
    const key = env.REVIEWS_KEY;
    if (!key) return json({ ok: false, error: 'nokey' }, 503);
    const st = String(url.searchParams.get('status') || 'pending');
    let r, d = null;
    try {
      r = await fetch(STORE + '/api/reviews?key=' + encodeURIComponent(key) + '&status=' + encodeURIComponent(st));
      d = await r.json();
    } catch (e) { return json({ ok: false, error: 'upstream' }, 502); }
    if (!d) return json({ ok: false, error: 'upstream' }, 502);
    if (d.ok === false) return json({ ok: false, error: d.error || 'upstream' }, r.status === 200 ? 400 : r.status);
    const raw = d.reviews || d.items || d.list || [];
    return json({ ok: true, status: st, reviews: raw.map(normReview), counts: d.counts || null });
  }
  if (path === '/api/reviews/moderate' && request.method === 'POST') {
    if (!can(sess, 'reviews')) return json({ ok: false, error: 'forbidden' }, 403);
    const key = env.REVIEWS_KEY;
    if (!key) return json({ ok: false, error: 'nokey' }, 503);
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || '').trim();
    const act = String(body.action || '').trim();
    if (!id || (act && ['approve', 'hide', 'pending', 'reply'].indexOf(act) < 0)) return json({ ok: false, error: 'body' }, 400);
    const payload = { id: id };
    if (['approve', 'hide', 'pending'].indexOf(act) > -1) payload.action = act;
    if (body.reply !== undefined) payload.reply = String(body.reply || '').slice(0, 600);
    if (!payload.action && payload.reply === undefined) return json({ ok: false, error: 'body' }, 400);
    let r, d = null;
    try {
      r = await fetch(STORE + '/api/reviews/moderate?key=' + encodeURIComponent(key), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      d = await r.json();
    } catch (e) { return json({ ok: false, error: 'upstream' }, 502); }
    if (!d || d.ok === false) return json({ ok: false, error: (d && d.error) || 'upstream' }, r && r.status ? r.status : 400);
    try { await auditWrite(env, { t: Date.now(), k: 'review', o: '', from: '', to: act, by: sess.name, u: sess.u, role: sess.role, target: id }); } catch (e) {}
    return json({ ok: true, result: d });
  }

  /* ---- store analytics ---- */
  if (path === '/api/analytics/summary') {
    if (!can(sess, 'analytics')) return json({ ok: false, error: 'forbidden' }, 403);
    const now = Date.now();
    const today = anDay(now), yest = anDay(now - 86400000);
    let t0 = { views: 0, beats: 0, vids: {}, paths: {}, refs: {}, live: {} };
    let y = { views: 0, vids: {} };
    try { t0 = await anDayGet(env, today); } catch (e) {}
    try { y = await anDayGet(env, yest); } catch (e) {}
    const m = (anMem && anMem.day === today) ? anMem : null;
    const vids = Object.assign({}, t0.vids || {}, m ? m.vids : {});
    const paths = Object.assign({}, t0.paths || {});
    if (m) Object.keys(m.paths).forEach((k) => { paths[k] = (paths[k] || 0) + m.paths[k]; });
    const refsM = Object.assign({}, t0.refs || {});
    if (m) Object.keys(m.refs).forEach((k) => { refsM[k] = (refsM[k] || 0) + m.refs[k]; });
    const liveSet = Object.assign({}, t0.live || {}, m ? m.live : {});
    let live = 0;
    Object.keys(liveSet).forEach((v) => { if (now - liveSet[v] <= AN_LIVE_MS) live++; });
    const views = (t0.views || 0) + (m ? m.views : 0);
    const beats = (t0.beats || 0) + (m ? m.beats : 0);
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const dk = anDay(now - i * 86400000);
      let dd;
      if (i === 0) dd = { views: views, vids: vids };
      else if (i === 1) dd = y;
      else { try { dd = await anDayGet(env, dk); } catch (e) { dd = {}; } }
      days.push({ day: dk, views: dd.views || 0, visitors: Object.keys(dd.vids || {}).length });
    }
    const topPaths = Object.keys(paths).map((k) => ({ path: k, n: paths[k] })).sort((a, b) => b.n - a.n).slice(0, 8);
    let cat = [];
    try { cat = (await catalogue()).products || []; } catch (e) { cat = []; }
    const byId = {};
    cat.forEach((p) => { byId[String(p.id).toLowerCase()] = (p.name && p.name.ar) || p.id; });
    const products = topPaths.filter((x) => x.path.indexOf('/p/') === 0).slice(0, 5).map((x) => {
      const mm = String(x.path).match(/([a-z][0-9]{3,5})\/?$/i);
      const id = mm ? mm[1].toLowerCase() : '';
      return { path: x.path, name: byId[id] || '', id: id, n: x.n };
    });
    const refs = Object.keys(refsM).map((k) => ({ ref: k, n: refsM[k] })).sort((a, b) => b.n - a.n).slice(0, 6);
    return json({
      ok: true, ts: now, live: live,
      today: { visitors: Object.keys(vids).length, views: views, beats: beats },
      yesterday: { visitors: Object.keys(y.vids || {}).length, views: y.views || 0 },
      days: days, products: products, refs: refs
    });
  }

  if (path === '/api/push/key') {
    return json({ ok: true, key: String(env.VAPID_PUB || '') });
  }
  if (path === '/api/push/sub' && request.method === 'POST') {
    if (!sess) return json({ ok: false, error: 'auth' }, 401);
    const body = await request.json().catch(() => ({}));
    const s = body.subscription || {};
    if (!s.endpoint || !s.keys || !s.keys.p256dh || !s.keys.auth) return json({ ok: false, error: 'sub' }, 400);
    const list = (await pushSubs(env)).filter((x) => x.endpoint !== s.endpoint);
    list.push({ u: sess.u, name: sess.name, endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, at: Date.now() });
    await pushSave(env, list);
    return json({ ok: true, count: list.length });
  }
  if (path === '/api/push/off' && request.method === 'POST') {
    if (!sess) return json({ ok: false, error: 'auth' }, 401);
    const body = await request.json().catch(() => ({}));
    const list = (await pushSubs(env)).filter((x) => x.endpoint !== String(body.endpoint || ''));
    await pushSave(env, list);
    return json({ ok: true, count: list.length });
  }
  if (path === '/api/push/test' && request.method === 'POST') {
    if (!sess) return json({ ok: false, error: 'auth' }, 401);
    const r = await pushAll(env, { title: 'إشعار تجريبي — الغزالي', body: 'لو وصلتك الرسالة دي، إشعارات الأوردرات شغالة.', url: '/#/orders', tag: 'gz-test' });
    return json({ ok: true, result: r });
  }
  if (path === '/api/push/order' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const tok = String(body.token || url.searchParams.get('token') || '');
    if (!env.PUSH_KEY || tok !== env.PUSH_KEY) return json({ ok: false, error: 'auth' }, 403);
    const code = String(body.code || '').trim();
    const total = Math.round(Number(body.total) || 0);
    const who = String(body.name || '').trim();
    const r = await pushAll(env, {
      title: 'أوردر جديد ' + code,
      body: (who ? who + ' — ' : '') + (total ? total + ' ج.م' : 'أوردر جديد من المتجر'),
      url: '/#/orders', tag: 'gz-' + code
    });
    return json({ ok: true, result: r });
  }

  if (path === '/api/reports') {
    if (!can(sess, 'reports')) return json({ ok: false, error: 'forbidden', need: 'reports' }, 403);
    const d = await upstream(env, 'orders', {}, 'GET');
    if (!d || !d.ok) return json({ ok: false, error: 'upstream' }, 502);
    const statuses = d.statuses || {};
    const rows = (d.orders || []).map((o) => {
      const code = String(o['رقم الأوردر'] == null ? '' : o['رقم الأوردر']).trim();
      const raw = String(o['التاريخ'] == null ? '' : o['التاريخ']).trim();
      const m = raw.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
      const ts = m ? Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':00+02:00') : 0;
      const sv = statuses[code] || {};
      const st = String(sv.status || o['الحالة'] || 'جديد').trim();
      const items = orderItems(o);
      return {
        code: code, ts: ts, status: st,
        total: Math.round(Number(o['الإجمالي']) || 0),
        discount: Math.round((Number(o['الخصم']) || 0) + (Number(o['خصم إضافي']) || 0)),
        shipping: Math.round(Number(o['الشحن']) || 0),
        items: items
      };
    }).filter((r) => r.ts > 0);
    const dead = (s) => /ملغي|ملغى|cancel/i.test(s);
    const dayStart = (ts) => { const d0 = new Date(ts + 2 * 3600000); return Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate()) - 2 * 3600000; };
    const now = Date.now();
    const t0 = dayStart(now), w0 = t0 - 6 * 86400000;
    const md = new Date(now + 2 * 3600000);
    const m0 = Date.UTC(md.getUTCFullYear(), md.getUTCMonth(), 1) - 2 * 3600000;
    const agg = (from) => {
      const out = { orders: 0, revenue: 0, discounts: 0, shipping: 0, items: 0, cancelled: 0 };
      rows.forEach((r) => {
        if (r.ts < from) return;
        if (dead(r.status)) { out.cancelled++; return; }
        out.orders++;
        out.revenue += r.total;
        out.discounts += r.discount;
        out.shipping += r.shipping;
        r.items.forEach((it) => { out.items += it.qty || 1; });
      });
      out.avg = out.orders ? Math.round(out.revenue / out.orders) : 0;
      out.net = out.revenue - out.shipping;
      return out;
    };
    const series = [];
    for (let i = 13; i >= 0; i--) {
      const s = t0 - i * 86400000, e = s + 86400000;
      let rev = 0, n = 0;
      rows.forEach((r) => { if (r.ts >= s && r.ts < e && !dead(r.status)) { rev += r.total; n++; } });
      series.push({ day: anDay(s + 3600000), revenue: rev, orders: n });
    }
    const byName = {};
    rows.forEach((r) => {
      if (dead(r.status) || r.ts < m0) return;
      r.items.forEach((it) => {
        const k = it.name || 'غير معروف';
        const b = byName[k] || (byName[k] = { name: k, qty: 0, revenue: 0 });
        b.qty += it.qty || 1;
        b.revenue += (Number(it.price) || 0) * (it.qty || 1);
      });
    });
    const top = Object.keys(byName).map((k) => byName[k]).sort((a, b) => b.revenue - a.revenue).slice(0, 8);
    const stCount = {};
    rows.forEach((r) => { if (r.ts >= m0) stCount[r.status] = (stCount[r.status] || 0) + 1; });
    return json({ ok: true, ts: now, today: agg(t0), week: agg(w0), month: agg(m0), series: series, top: top, statuses: stCount, all: agg(0) });
  }

  if (path === '/api/catalogue') {
    try { return json({ ok: true, catalogue: await catalogue() }); }
    catch (e) { return json({ ok: false, error: 'catalogue' }, 502); }
  }

  return json({ ok: false, error: 'notfound' }, 404);
}

/* ---------------- printable shipping label ---------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function money(n) {
  return (Math.round(Number(n) || 0)).toLocaleString('en-US');
}

function labelRows(o, codeOf, colorOf) {
  const g = (k) => String(o[k] == null ? '' : o[k]).trim();
  const items = g('القطع').split(/\n+/).filter(Boolean);
  return items.map((line) => {
    const parts = line.split(/\s+[—–-]\s+/);
    const name = parts.shift().replace(/^\d+\)\s*/, '').trim();
    let size = '', color = '', qty = '';
    parts.forEach((p) => {
      const m = p.split(':');
      if (m.length < 2) return;
      const k = m[0].trim(), v = m.slice(1).join(':').trim();
      if (/المقاس/.test(k)) size = v;
      else if (/اللون/.test(k)) color = colorOf ? colorOf(v) : v;
      else if (/الكمية/.test(k)) qty = v;
    });
    const bits = [size && ('مقاس ' + size), color, '×' + (qty || '1')].filter(Boolean).join(' · ');
    return { code: codeOf ? codeOf(name) : '', name: name, variant: bits, qty: qty || '1' };
  });
}

function labelSection(o, rows, pageNo, pageCount, isFirst, codeOf, colorOf) {
  const g = (k) => String(o[k] == null ? '' : o[k]).trim();
  const code = g('رقم الأوردر');
  const qr = '/api/qr?t=' + encodeURIComponent(code);
  const band = '<header class="band">' +
      '<div class="b-brand"><img class="mark" src="/api/store-logo" alt="الغزالي"><span class="wm"><b>الغزالي</b><i>EL-GHAZALY</i></span></div>' +
      '<div class="b-title">بوليسة شحن</div>' +
      '<div class="b-code"><b dir="ltr">' + esc(code) + '</b><img class="qr" src="' + qr + '" alt="QR"></div>' +
    '</header>';
  const body = rows.map((r) => '<tr><td class="code"><div class="codecell">' + (r.code ? '<img class="bcimg" src="/api/barcode?t=' + encodeURIComponent(r.code) + '" alt="">' : '') + '<span class="cd">' + esc(r.code) + '</span></div></td><td class="it"><b>' + esc(r.name) + '</b>' + (r.variant ? '<span class="v">' + esc(r.variant) + '</span>' : '') + '</td><td class="q">' + esc(r.qty) + '</td></tr>').join('');
  const table = '<table class="litems"><colgroup><col class="c-code"><col class="c-name"><col class="c-qty"></colgroup>' +
    '<thead><tr><th>الكود</th><th>القطعة</th><th>الكمية</th></tr></thead><tbody>' + body + '</tbody></table>';
  const fill = '<div class="fill"><span>توقيع المستلم</span><span>ختم المندوب</span></div>';
  const foot = '<footer class="lfoot"><span class="f-shop" dir="ltr">el-ghazaly.pages.dev</span>' +
    '<span class="f-meta">عدد القطع <b>' + esc(g('عدد القطع')) + '</b>' + (pageCount > 1 ? ' · صفحة ' + pageNo + ' من ' + pageCount : '') + '</span></footer>';

  if (!isFirst) {
    return '<section class="label cont">' + band +
      '<div class="contbar"><span class="c-name">' + esc(g('الاسم')) + '</span><span class="c-cod">المطلوب تحصيله <b>' + money(g('الإجمالي')) + ' ج.م</b></span><span class="c-tag">تابع</span></div>' +
      table + fill + foot + '</section>';
  }

  const addrRows = [
    ['المحافظة', g('المحافظة')],
    ['المدينة', g('المدينة/المركز') + (g('الحي/المنطقة') ? ' — ' + g('الحي/المنطقة') : '')],
    ['العنوان', [g('الشارع'), g('رقم العمارة') && 'عمارة ' + g('رقم العمارة'), g('الدور') && 'دور ' + g('الدور'), g('الشقة') && 'شقة ' + g('الشقة')].filter(Boolean).join('، ')],
    ['علامة', g('علامة مميزة')]
  ].filter((r) => r[1]);
  const grid = addrRows.map((r) => '<div class="row"><span class="k">' + r[0] + '</span><span class="val">' + esc(r[1]) + '</span></div>').join('');

  return '<section class="label">' + band +
    '<div class="ltwo">' +
      '<div class="lto">' +
        '<div class="lname">' + esc(g('الاسم')) + '</div>' +
        '<div class="lphone" dir="ltr">' + esc(g('الموبايل')) + (g('موبايل 2') ? ' / ' + esc(g('موبايل 2')) : '') + '</div>' +
        '<div class="addrgrid">' + grid + '</div>' +
      '</div>' +
      '<div class="lcod">' +
        '<div class="cod-top">المطلوب تحصيله</div>' +
        '<div class="cod-big">' + money(g('الإجمالي')) + '<i>ج.م</i></div>' +
        '<div class="cod-tag">الدفع عند الاستلام</div>' +
        '<dl class="lbrk">' +
          '<dt>البضاعة</dt><dd>' + money(g('المجموع الفرعي')) + '</dd>' +
          (Number(g('الخصم')) > 0 ? '<dt>الخصم</dt><dd>&minus; ' + money(g('الخصم')) + '</dd>' : '') +
          (Number(g('خصم إضافي')) > 0 ? '<dt>خصم إضافي</dt><dd>&minus; ' + money(g('خصم إضافي')) + '</dd>' : '') +
          (Number(g('الشحن')) > 0 ? '<dt>الشحن</dt><dd>' + money(g('الشحن')) + '</dd>' : '') +
          '<dt class="tt">الإجمالي</dt><dd class="tt">' + money(g('الإجمالي')) + '</dd>' +
        '</dl>' +
      '</div>' +
    '</div>' + table + fill + foot + '</section>';
}

function labelHtml(o, idx, total, codeOf, colorOf, opts) {
  const per = (opts && opts.per) || [6, 10];
  const rows = labelRows(o, codeOf, colorOf);
  // page 1 fills; the rest are split evenly so a long order never ends on a near-empty sheet
  const sizes = [];
  if (rows.length <= per[0]) {
    sizes.push(rows.length);
  } else {
    const rest = rows.length - per[0];
    const extra = Math.ceil(rest / per[1]);
    const base = Math.floor(rest / extra), rem = rest - base * extra;
    sizes.push(per[0]);
    for (let k = 0; k < extra; k++) sizes.push(base + (k < rem ? 1 : 0));
  }
  let i = 0;
  const pages = sizes.map((s) => { const pg = rows.slice(i, i + s); i += s; return pg; });
  if (!rows.length) pages.push([]);
  return pages.map((pg, k) => labelSection(o, pg, k + 1, pages.length, k === 0, codeOf, colorOf)).join('');
}

function demoOrders(n, prods, cols) {
  const names = ['سارة محمود', 'محمد عبد الرحمن', 'منى إبراهيم السيد', 'أحمد فتحي', 'هبة مصطفى', 'كريم الشاذلي', 'نور الدين حسن', 'ياسمين علي', 'عمر خالد', 'دعاء سامي', 'مصطفى كامل', 'رنا وليد', 'شريف عادل', 'إيمان طارق', 'حسام الدين محمد'];
  const govs = [['الدقهلية', 'المنصورة', 'حي الجامعة', 'شارع الجلاء'], ['القاهرة', 'مدينة نصر', 'الحي العاشر', 'شارع عباس العقاد'], ['الجيزة', 'الدقي', 'المساحة', 'شارع التحرير'], ['الإسكندرية', 'سموحة', 'فلمنج', 'شارع مصطفى كامل']];
  const out = [];
  for (let i = 0; i < n; i++) {
    const g = govs[i % govs.length];
    const cnt = (i % 4) + 1;
    const lines = [];
    let sub = 0;
    for (let k = 0; k < cnt; k++) {
      const p = prods[(i * 7 + k * 3) % Math.max(1, prods.length)] || { name: { ar: 'قطعة ' + (k + 1) }, price: 600 };
      const price = Number(p.price) || 700;
      const sz = ['S', 'M', 'L', 'XL'][(i + k) % 4];
      const col = (cols[(i + k) % Math.max(1, cols.length)] || {}).key || 'black';
      sub += price;
      lines.push(p.name.ar + ' — المقاس: ' + sz + ' — اللون: ' + col + ' — الكمية: 1');
    }
    const disc = i % 3 === 0 ? 200 : 0;
    const ship = 139;
    out.push({
      'رقم الأوردر': 'GZ-DEMO' + String(i + 1).padStart(2, '0'),
      'الاسم': names[i % names.length],
      'الموبايل': '0101234' + String(5600 + i).slice(-4),
      'المحافظة': g[0], 'المدينة/المركز': g[1], 'الحي/المنطقة': g[2], 'الشارع': g[3],
      'رقم العمارة': String(4 + i), 'الدور': String((i % 5) + 1), 'الشقة': String((i % 9) + 2),
      'علامة مميزة': i % 2 ? 'أمام مسجد النور' : '',
      'القطع': lines.join('\n'), 'عدد القطع': String(cnt),
      'المجموع الفرعي': String(sub), 'الخصم': String(disc), 'الشحن': String(ship),
      'الإجمالي': String(sub - disc + ship),
      'الحالة': 'جديد', 'التوقيت': ''
    });
  }
  return out;
}

function labelPage(list, codeOf, colorOf, opts) {
  const o = opts || {};
  const maxRows = list.reduce((m, x) => Math.max(m, labelRows(x, codeOf, colorOf).length), 0);
  let pageH, per;
  if (o.per) { per = o.per; pageH = o.pageH || 210; }
  else if (maxRows <= 8) { pageH = 210; per = [8, 9]; }
  else if (maxRows <= 14) { pageH = Math.min(430, Math.ceil((70 + maxRows * 16 + 6) / 5) * 5); per = [maxRows, maxRows]; }
  else { pageH = 297; per = [14, 15]; }
  const body = list.map((x, i) => labelHtml(x, i, list.length, codeOf, colorOf, { per: per })).join('<div class="pbreak"></div>');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>بوليسة شحن</title>
<style>
@page{size:148mm ${pageH}mm;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#e9e9ec;font-family:'IBM Plex Sans Arabic','Almarai',system-ui,sans-serif;color:#1c1015}
.bar{background:#6E2B4A;color:#fff;padding:10px 14px;display:flex;gap:10px;align-items:center;justify-content:space-between}
.bar b{font-size:14px}
.bar button{background:#fff;color:#6E2B4A;border:0;border-radius:8px;padding:9px 18px;font-family:inherit;font-size:14px;font-weight:700;cursor:pointer}
.label{width:148mm;min-height:${pageH - 2}mm;background:#fff;margin:6mm auto;display:flex;flex-direction:column;break-inside:avoid;page-break-inside:avoid}
.fill{flex:1 1 auto;min-height:14mm;margin:0 4mm 2mm;display:flex;align-items:flex-end;justify-content:space-between;padding:2mm 0 3mm;font-size:8.5pt;font-weight:600;color:#7c5568}
.fill span{border-top:.5pt solid #cbb2bf;padding-top:1mm;min-width:44mm;text-align:center}
.pbreak{break-after:page;page-break-after:always;height:0}
.label + .label{break-before:page;page-break-before:always}
.band{background:#6E2B4A;color:#fff;padding:2.6mm 4mm;display:flex;align-items:center;justify-content:space-between;gap:2mm;overflow:hidden}
.b-brand{display:flex;align-items:center;gap:2.5mm}
.b-brand img{height:12mm;width:auto;filter:brightness(0) invert(1);flex:0 0 auto}
.b-brand .wm{display:flex;flex-direction:column;line-height:1}
.b-brand .wm b{font-size:13pt;font-weight:800;letter-spacing:.4px}
.b-brand .wm i{font-size:5.6pt;font-style:normal;letter-spacing:2.2px;opacity:.85;margin-top:.6mm}
.b-title{font-size:9.5pt;font-weight:700;opacity:.92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.b-code{display:flex;align-items:center;gap:2.5mm;flex:0 0 auto}
.b-code b{font-size:12.5pt;font-weight:800;letter-spacing:.5px;white-space:nowrap}
.qr{width:15mm;height:15mm;background:#fff;padding:1.7mm;border-radius:1.2mm;display:block;flex:0 0 auto}
.ltwo{display:grid;grid-template-columns:1fr 53mm;gap:3.5mm;align-items:stretch;padding:4mm 4mm 0}
.lto{border:.8pt solid #e0ccd6;border-radius:2mm;padding:3mm 3mm 2mm;display:flex;flex-direction:column;gap:2mm;background:#fff}
.lname{font-size:14pt;font-weight:800;line-height:1.2}
.lphone{font-size:12.5pt;font-weight:700;letter-spacing:.3px}
.addrgrid{display:grid;gap:1.1mm;margin-top:.5mm}
.addrgrid .row{display:grid;grid-template-columns:17mm 1fr;gap:2mm;font-size:9.5pt;line-height:1.3}
.addrgrid .k{color:#7c5568;font-weight:700}
.addrgrid .val{font-weight:600}
.lcod{border:1.6pt solid #6E2B4A;border-radius:2mm;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:2mm 2mm 1.5mm;background:#fdf8fa}
.cod-top{font-size:8.5pt;font-weight:700;color:#6E2B4A}
.cod-big{font-size:20pt;font-weight:800;color:#6E2B4A;line-height:1.05;letter-spacing:-.3px}
.cod-big i{font-size:9pt;font-style:normal;font-weight:700;margin-inline-start:1.2mm}
.cod-tag{font-size:7.5pt;font-weight:600;color:#7c5568}
.lbrk{width:100%;display:grid;grid-template-columns:1fr auto;gap:.4mm 2mm;margin:1.6mm 0 0;padding:1.2mm 1mm 0;border-top:.7pt solid #6E2B4A;font-size:8pt}
.lbrk dt{font-weight:600}
.lbrk dd{margin:0;text-align:left;font-weight:700;direction:ltr}
.lbrk .tt{font-weight:800;border-top:.6pt solid #6E2B4A;padding-top:.7mm;margin-top:.4mm;color:#6E2B4A}
.litems{width:100%;border-collapse:collapse;table-layout:fixed;margin:4mm 0 4mm}
.litems .c-code{width:40mm}
.litems .c-qty{width:15mm}
.litems th{background:#6E2B4A;color:#fff;font-size:8.5pt;font-weight:700;padding:1.6mm 1.8mm;text-align:right;border:0}
.litems td{padding:1.6mm 1.8mm;border-bottom:.5pt solid #ead9e1;font-size:9.5pt;vertical-align:middle}
.litems tbody tr:nth-child(even){background:#faf4f7}
.litems .code{padding:1mm 1.2mm}
.codecell{display:flex;align-items:center;gap:1.4mm;justify-content:center}
.codecell .cd{font-family:ui-monospace,Menlo,monospace;font-weight:700;font-size:8.6pt;direction:ltr;color:#6E2B4A;white-space:nowrap}
.codecell .bcimg{width:24mm;height:5.4mm;display:block;object-fit:fill}
.litems .q{text-align:center;font-weight:800}
.litems .it b{display:block;font-weight:700;line-height:1.25}
.litems .it .v{display:block;font-size:8.4pt;color:#4d2b3a;margin-top:.4mm;font-weight:600}
.lfoot{margin-top:auto;background:#f4e8ee;border-top:1.2pt solid #6E2B4A;padding:2.4mm 4mm;display:flex;justify-content:space-between;align-items:baseline;gap:4mm;font-size:8.5pt;font-weight:600}
.lfoot .f-meta b{font-weight:800}
.contbar{display:flex;justify-content:space-between;align-items:center;gap:3mm;margin:4mm 4mm 0;padding:2.2mm 3mm;border:1.2pt solid #6E2B4A;border-radius:2mm;background:#fdf8fa;font-size:10pt}
.contbar .c-name{font-weight:800}
.contbar .c-cod b{color:#6E2B4A}
.contbar .c-tag{background:#6E2B4A;color:#fff;border-radius:1mm;padding:.6mm 2mm;font-size:8.5pt;font-weight:700}
.pbreak{height:0;margin:0;padding:0;break-after:page;page-break-after:always}
.label:last-child{page-break-after:auto;break-after:auto}
.pbreak:last-child{display:none}
@media print{ body{background:#fff} .bar{display:none} .label{margin:0} }
</style></head><body>
<div class="bar"><b>بوليسة شحن — ${list.length} أوردر</b><button onclick="window.print()">طباعة</button></div>
${body}
</body></html>`;
}

function codeOfFactory(products) {
  const byName = {};
  (products || []).forEach((p) => {
    const ar = (p.name && p.name.ar) || '';
    if (ar) byName[ar.trim()] = String(p.id || '').toUpperCase();
  });
  return function (name) { return byName[String(name || '').trim()] || ''; };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(request, env, url);
      if (url.pathname === '/data/store-products.json') {
        const list = await dashProducts(env);
        const products = list.map(feedProduct).filter((p) => p.id && p.price > 0 && p.img.length);
        return new Response(JSON.stringify({ products: products }), {
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Cache-Control': 'public, max-age=30',
            'X-Robots-Tag': 'noindex'
          }
        });
      }


      if (url.pathname === '/manage' || url.pathname === '/manage/') {
        const s0 = await session(request, env);
        if (s0 && s0.role !== 'manager') return Response.redirect(url.origin + '/', 302);
        const r0 = await env.ASSETS.fetch(new Request(url.origin + '/manage.html', { headers: request.headers }));
        const h0 = new Headers(r0.headers);
        h0.set('Cache-Control', 'no-store, must-revalidate');
        for (const k in SEC) h0.set(k, SEC[k]);
        return new Response(r0.body, { status: 200, headers: h0 });
      }

      if (url.pathname === '/labels' && url.searchParams.get('demo')) {
        if (String(url.searchParams.get('t') || '') !== env.SETUP_TOKEN) return html('<p style="font-family:sans-serif;padding:30px">no</p>', 403);
        const n = Math.max(1, Math.min(40, Number(url.searchParams.get('demo')) || 15));
        let c = null;
        try { c = await catalogue(); } catch (e) {}
        const prods = (c && c.products) || [];
        const cols = (c && c.colours) || [];
        const cm = {};
        cols.forEach((x) => { if (x && x.key) cm[x.key] = x.ar || x.key; });
        return html(labelPage(demoOrders(n, prods, cols), codeOfFactory(prods), (k) => cm[k] || k, { size: url.searchParams.get('size') }));
      }

      if (url.pathname === '/label' || url.pathname === '/labels') {
        const sess = await session(request, env);
        if (!sess) return html('<p style="font-family:sans-serif;padding:30px">محتاج تسجيل دخول. <a href="/">دخول</a></p>', 401);
        if (!can(sess, 'print')) return html('<p style="font-family:sans-serif;padding:30px">الطباعة مش مسموحة لحسابك. كلم المدير.</p>', 403);
        const ids = (url.pathname === '/label' ? [url.searchParams.get('order') || ''] : String(url.searchParams.get('ids') || '').split(','))
          .map((s) => s.trim()).filter(Boolean).slice(0, 40);
        if (!ids.length) return html('<p style="font-family:sans-serif;padding:30px">مفيش أوردرات محددة.</p>', 400);
        const d = await upstream(env, 'orders', {}, 'GET');
        if (!d || !d.ok) return html('<p style="font-family:sans-serif;padding:30px">تعذّر تحميل الأوردرات.</p>', 502);
        const map = {};
        (d.orders || []).forEach((o) => { map[String(o['رقم الأوردر']).trim()] = o; });
        const list = ids.map((id) => map[id]).filter(Boolean);
        if (!list.length) return html('<p style="font-family:sans-serif;padding:30px">الأوردر مش موجود.</p>', 404);
        let codeOf = function () { return ''; };
        let colorOf = function (k) { return k; };
        try {
          const c = await catalogue();
          codeOf = codeOfFactory(c.products);
          const cm = {};
          (c.colours || []).forEach((x) => { if (x && x.key) cm[x.key] = x.ar || x.key; });
          colorOf = function (k) { return cm[k] || k; };
        } catch (e) {}
        return html(labelPage(list, codeOf, colorOf, { size: url.searchParams.get('size') }));
      }

      const res = await env.ASSETS.fetch(request);
      const h = new Headers(res.headers);
      const ct = h.get('Content-Type') || '';
      if (ct.indexOf('text/html') > -1) h.set('Cache-Control', 'no-store, must-revalidate');
      for (const k in SEC) h.set(k, SEC[k]);
      return new Response(res.body, { status: res.status, headers: h });
    } catch (e) {
      if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'server' }, 500);
      return html('<p style="font-family:sans-serif;padding:30px">خطأ مؤقت.</p>', 500);
    }
  }
};
