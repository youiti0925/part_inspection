// 目的: 「裏方(画面なし) → 通信の記録と自動再接続」 設定›端末・容量『通信の記録』の元。購読の様子をこの端末の localStorage だけに記録し、止まりかけたら上限つきで繋ぎ直す。
// 入力: tapFs(fs)=Firestore の関数一式 / installConnHealth() / setConnCtx({db,persistent,subsPause,setSubsPause,quotaBlocked}) / noteEvent(種類)。
// 出力: tapFs=読む口の onSnapshot と getDocFromServer だけ観測する皮を被せた fs / getConnView・getLive・getHistory・readRing=カードの読み口 / subscribeConn。
// 呼ぶ人: src/ui/ConnHealth.jsx(札と配線)・src/ui/ConnHealthCard.jsx(表)・src/App.firebase.jsx の FS_API(tapFs)・src/push.js(noteEvent)。
// 触る外の物: 端末の localStorage(記録 fi.connHealth.v1・再接続の履歴 fi.connHealth.act.v1)・window/document の合図・BroadcastChannel・30秒のタイマー1本・Firestore の disableNetwork/enableNetwork(上限つきの例外)。ネットへは何も送らない・読み書きは増やさない。
// 確かめ方: node --test src/platform/__tests__/connHealthRecorder.test.mjs(偽の fs で皮が素通しか)+ 画面は設定›端末・容量の『通信の記録』。
//
// 🚨 disableNetwork は既存方針(domain/liveSubsPause.js・app/useAppSaveStatus.jsx の「掛けない」)への **上限つきの例外**(清水さん本人の承認 2026-11-25)。
//   5分に1回・1日12回・2秒で必ず戻す(finally)・未送信があって永続キャッシュが無い時はしない。決まりの正本は domain/connHealth.js。
// 🚨 観測の失敗は握りつぶす(皮が本体を壊さない)。onSnapshot の引数の数と形・onError を渡すか渡さないかは元のまま。
import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { ringPush, sanitize, shortMsg } from '../domain/connHealth.js';
// 判定の係は別チャンク(30秒に1回しか使わない・起動の束を太らせない)。読めなかった時は次の回に読み直す。
const loadJudge = () => import('../domain/connHealthJudge.js').then((m) => { S.J = m; return m; });

const RING_KEY = 'fi.connHealth.v1';
const ACT_KEY = 'fi.connHealth.act.v1';
const TICK_MS = 30000;
const FLUSH_MS = 10000;
const HB_MS = 600000;
const DEAD = ['unavailable', 'internal', 'unknown'];
const S = { subs: new Map(), seq: 0, ring: [], dirty: false, lsOk: true, tab: Math.random().toString(36).slice(2, 5), lastTick: 0, since: 0, hbAt: 0, tabs: new Map(), listeners: new Set(), ctx: {}, installed: false, busy: false, act: [], pendingAct: null, verdict: '', signal: '', badge: false, unsentSince: 0, unsentN: 0, jsErrN: 0, jsErrAt: 0, pauseLevel: 'none', bc: null, timer: 0, flushT: 0 };

const lsGet = (k) => { try { const v = window.localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } };
const lsSet = (k, v) => { try { window.localStorage.setItem(k, JSON.stringify(v)); return true; } catch { S.lsOk = false; return false; } };
const emit = () => { S.listeners.forEach((f) => { try { f(getConnView()); } catch { /* 1つ壊れても他へ配る */ } }); };

/** 1件を貯める(個人情報を落としてから)。localStorage へは10秒に1回まで・合体して書く。 */
function rec(k, o = {}) {
  try {
    S.ring = ringPush(S.ring, sanitize({ t: Date.now(), tab: S.tab, k, ...o }));
    S.dirty = true;
    if (!S.flushT) { S.flushT = setTimeout(flush, FLUSH_MS); try { if (S.flushT.unref) S.flushT.unref(); } catch { /* ブラウザでは数字 */ } }
  } catch { /* 記録できなくても本体は動かす */ }
}
function flush() {
  S.flushT = 0;
  if (!S.dirty) return;
  try {
    const stored = lsGet(RING_KEY) || [];
    const seen = new Set(S.ring.map((e) => `${e.t}|${e.tab}|${e.k}`));
    const merged = stored.filter((e) => e && !seen.has(`${e.t}|${e.tab}|${e.k}`)).concat(S.ring).sort((a, b) => (a.t || 0) - (b.t || 0));
    const out = ringPush(merged.slice(0, -1), merged[merged.length - 1]);
    if (lsSet(RING_KEY, out)) { S.dirty = false; S.ring = out; }
  } catch { /* noop */ }
}
export const readRing = () => { flush(); return lsGet(RING_KEY) || S.ring.slice(); };

const colOf = (ref) => {
  try {
    if (ref && ref.type === 'document') return { c: ref.parent && ref.parent.id, doc: ref.id };
    if (ref && ref.type === 'collection') return { c: ref.id };
    const p = ref && ref._query && ref._query.path && ref._query.path.canonicalString();
    return { c: p ? String(p).split('/').pop() : '?' };
  } catch { return { c: '?' }; }
};
const isTomb = (c) => /tomb|deleted/i.test(String(c || ''));

function onSnap(sub, snap) {
  try {
    const now = Date.now();
    const fc = !!(snap && snap.metadata && snap.metadata.fromCache);
    const prev = sub.fromCache;
    sub.lastAt = now;
    if (!fc) sub.lastServerAt = now;
    if (fc && prev !== true) sub.fcTrueSince = now;
    if (!fc) sub.fcTrueSince = 0;
    sub.fromCache = fc;
    if (sub.errCode) { sub.errCode = ''; sub.dead = false; }
    if (sub.cacheOnly) return;
    if (prev === undefined) rec('first', { c: sub.name, doc: sub.doc, v: fc, age: Math.round((now - sub.at) / 1000) });
    else if (prev !== fc) rec('fc', { c: sub.name, doc: sub.doc, v: fc, age: Math.round((now - (sub.changedAt || sub.at)) / 1000) });
    if (prev !== fc) sub.changedAt = now;
    if (isTomb(sub.name) && prev === undefined) rec('tomb', { c: sub.name, n: Number(snap && snap.size) || 0 });
  } catch { /* 観測の失敗は握りつぶす */ }
}
function onErr(sub, e) {
  try {
    const code = String((e && e.code) || '').replace(/^firestore\//, '');
    sub.errCode = code; sub.errAt = Date.now();
    if (DEAD.includes(code)) sub.dead = true;
    rec('err', { c: sub.name, doc: sub.doc, code, msg: e && e.message });
  } catch { /* noop */ }
}

/**
 * Firestore の関数一式に観測の皮を被せる。onSnapshot と getDocFromServer だけ包み、他はそのまま返す。
 * ⚠ 呼ぶ時の引数の数と形・onError の有無・第2引数(options)の有無は元のまま。解除関数は呼べば元の解除を1回呼ぶ。
 * ⚠ 書き方の注意: 関数名を直に書かず鍵で引く(routes.test R19)。関数の名前に watch( は使わない(verify-read-budget)。
 */
export function tapFs(fs) {
  if (!fs || typeof fs !== 'object') return fs;
  const out = { ...fs };
  const os = fs['onSnapshot'];
  if (typeof os === 'function') {
    out['onSnapshot'] = function (ref, a, b, c) {
      const hasOpts = !!a && typeof a === 'object' && typeof a.next !== 'function';
      const next = hasOpts ? b : a;
      const err = hasOpts ? c : b;
      if (typeof next !== 'function') return os.apply(this, arguments); // 観測者の形などは素通し
      let sub = null;
      try {
        const k = colOf(ref);
        sub = { id: ++S.seq, name: k.c, doc: k.doc, at: Date.now(), reliable: !!(hasOpts && a.includeMetadataChanges === true && a.source !== 'cache'), cacheOnly: !!(hasOpts && a.source === 'cache'), fromCache: undefined, fcTrueSince: 0, lastAt: 0, lastServerAt: 0, errCode: '', dead: false };
        for (const [id, x] of S.subs) if (x.dead && x.name === sub.name) S.subs.delete(id); // 張り直した後の死んだ古い行を消す
        S.subs.set(sub.id, sub);
      } catch { sub = null; }
      const next2 = (snap) => { if (sub) onSnap(sub, snap); return next(snap); };
      const err2 = typeof err === 'function' ? (e) => { if (sub) onErr(sub, e); return err(e); } : undefined;
      const args = [ref];
      if (hasOpts) args.push(a);
      args.push(next2);
      if (err2) args.push(err2);
      const un = os.apply(this, args);
      if (typeof un !== 'function') return un;
      return function () { try { if (sub) S.subs.delete(sub.id); } catch { /* noop */ } return un.apply(this, arguments); };
    };
  }
  const gs = fs['getDocFromServer'];
  if (typeof gs === 'function') {
    out['getDocFromServer'] = function () {
      const p = gs.apply(this, arguments);
      try {
        const k = colOf(arguments[0]);
        if (p && typeof p.then === 'function') p.then(() => { S.lastServerOkAt = Date.now(); }, (e) => { rec('err', { c: k.c, doc: k.doc, code: String((e && e.code) || '').replace(/^firestore\//, ''), msg: e && e.message }); });
      } catch { /* noop */ }
      return p;
    };
  }
  return out;
}

const ua = () => {
  try {
    const u = navigator.userAgent || '';
    const b = /Edg\/(\d+)/.exec(u) || /Chrome\/(\d+)/.exec(u) || /Version\/(\d+).*Safari/.exec(u) || /Firefox\/(\d+)/.exec(u);
    const name = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : /Firefox\//.test(u) ? 'Firefox' : 'other';
    const os = /Windows/.test(u) ? 'Win' : /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iOS' : /Mac/.test(u) ? 'Mac' : 'other';
    return `${name}${b ? b[1] : ''} ${os}`;
  } catch { return ''; }
};
const saveCount = () => { try { const st = window.__appSaveStatus || {}; return (Number(st.unsent) || 0) + ((st.fsPending || st.lotsPending) ? 1 : 0); } catch { return 0; } };
const visible = () => { try { return document.visibilityState !== 'hidden'; } catch { return true; } };
// 再接続の履歴(他のタブの分も見る為 localStorage から・使えない端末ではメモリの分だけ)
const history = () => { const seen = new Set(); return (lsGet(ACT_KEY) || []).concat(S.act).filter((h) => { const k = h && `${h.action}|${h.at}`; if (!h || Date.now() - h.at >= 86400000 || seen.has(k)) return false; seen.add(k); return true; }); };

function post(m) { try { if (S.bc) S.bc.postMessage({ tab: S.tab, at: Date.now(), ...m }); } catch { /* noop */ } }
const tabCount = () => { const now = Date.now(); for (const [id, t] of S.tabs) if (now - t > 100000) S.tabs.delete(id); return S.tabs.size + 1; };
export const noteEvent = (k, o) => rec(k, o);

async function netCycle(ctx) {
  const db = ctx.db;
  if (!db) return;
  let r = 'ok';
  try { await disableNetwork(db); await new Promise((res) => setTimeout(res, 2000)); } catch { r = 'err'; } finally { try { await enableNetwork(db); } catch { r = 'err'; } }
  rec('act', { a: 'net-cycle', r });
}
function resubscribe(ctx) {
  if (typeof ctx.setSubsPause !== 'function') return;
  rec('act', { a: 'resubscribe', r: 'start' });
  ctx.setSubsPause('deep');
  setTimeout(() => { try { ctx.setSubsPause('none'); } catch { /* noop */ } }, 1500);
}

function liveState(now) {
  const unsent = saveCount();
  if (unsent > 0 && !S.unsentSince) S.unsentSince = now;
  if (unsent === 0) S.unsentSince = 0;
  return { online: typeof navigator === 'undefined' || navigator.onLine !== false, visible: visible(), pause: S.ctx.subsPause || 'none', quotaBlocked: !!S.ctx.quotaBlocked, since: S.since, persistent: !!S.ctx.persistent, tabs: tabCount(), unsent, unsentSince: S.unsentSince, history: history(), pendingAct: S.pendingAct, subs: [...S.subs.values()] };
}

/** 30秒に1回: 眠りの検出・未送信の変わり・判定・(上限の中で)動作。 */
async function tick() {
  try {
    const J = S.J || await loadJudge();
    const { noteTick, judge, allowAction } = J;
    const now = Date.now();
    const t = noteTick(S.lastTick, now, !visible());
    S.lastTick = now;
    if (t.slept) { rec('sleep', { sec: Math.round(t.gapMs / 1000) }); S.since = now; }
    post({ m: 'hi' });
    const st = liveState(now);
    if (st.unsent !== S.unsentN) { rec('save', { n: st.unsent, v: st.unsent > 0, sec: S.unsentN > 0 && st.unsent === 0 ? Math.round((now - (S.unsentWas || now)) / 1000) : 0 }); if (S.unsentN === 0) S.unsentWas = now; S.unsentN = st.unsent; }
    try { const lv = (window.__subsPause && window.__subsPause.level) || 'none'; if (lv !== S.pauseLevel) { S.pauseLevel = lv; rec('pause', { v: lv }); } } catch { /* noop */ }
    if (visible() && now - S.hbAt >= HB_MS) { S.hbAt = now; const live = st.subs.filter((x) => !x.cacheOnly && x.lastServerAt); rec('hb', { n: st.subs.length, age: live.length ? Math.round((now - Math.max(...live.map((x) => x.lastServerAt))) / 1000) : -1 }); }
    const r = judge(st, now);
    if (r.verdict !== S.verdict || r.signal !== S.signal) { S.verdict = r.verdict; S.signal = r.signal; if (r.verdict !== 'ok' && r.verdict !== 'quiet') rec('verdict', { v: r.verdict, r: r.signal }); }
    if (r.signal === 'recovered' && S.pendingAct) { rec('act', { a: S.pendingAct.action, r: 'recovered' }); S.pendingAct = null; }
    if (S.pendingAct && now - S.pendingAct.at > 600000) S.pendingAct = null;
    const badge = r.action === 'badge';
    if (badge !== S.badge) { S.badge = badge; if (badge) rec('act', { a: 'badge', r: r.signal }); emit(); }
    if ((r.action === 'net-cycle' || r.action === 'resubscribe') && !S.busy) {
      const h = history();
      if (allowAction(h, r.action, now).ok) { // 他のタブが先に動いた分も履歴で見る
        S.busy = true;
        S.pendingAct = { action: r.action, at: now };
        S.act.push({ action: r.action, at: now });
        lsSet(ACT_KEY, h.concat([{ action: r.action, at: now }]));
        rec('act', { a: r.action, r: 'start' });
        Promise.resolve(r.action === 'net-cycle' ? netCycle(S.ctx) : resubscribe(S.ctx)).catch(() => {}).then(() => { S.busy = false; });
      }
    }
    flush();
  } catch { /* 判定の失敗は握りつぶす */ }
}

export function setConnCtx(c) { S.ctx = { ...S.ctx, ...c }; }
export function subscribeConn(f) { S.listeners.add(f); return () => S.listeners.delete(f); }
export function getConnView() { return { badge: S.badge, verdict: S.verdict, signal: S.signal, lsOk: S.lsOk, tabs: tabCount(), persistent: !!S.ctx.persistent }; }
export const getLive = () => [...S.subs.values()];
export const getHistory = history;

/** 合図を聞き始める。2回呼ばれても1回しか動かない。 */
export function installConnHealth() {
  if (S.installed || typeof window === 'undefined') return;
  S.installed = true;
  try {
    S.since = Date.now();
    S.ring = lsGet(RING_KEY) || [];
    try { S.bc = typeof BroadcastChannel === 'function' ? new BroadcastChannel('connHealth') : null; } catch { S.bc = null; }
    if (S.bc) S.bc.onmessage = (ev) => { const d = ev && ev.data; if (!d || d.tab === S.tab) return; if (d.m === 'bye') S.tabs.delete(d.tab); else { const known = S.tabs.has(d.tab); S.tabs.set(d.tab, Date.now()); if (!known) post({ m: 'hi' }); } };
    const meta = document.querySelector('meta[name="app-built-at"]');
    rec('boot', { ver: meta ? String(meta.getAttribute('content') || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 20) : '', tabs: 1, info: { ua: ua(), sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller), perm: typeof Notification !== 'undefined' ? Notification.permission : 'none' } });
    post({ m: 'hi' });
    window.addEventListener('online', () => { S.since = Date.now(); rec('net', { v: true }); });
    window.addEventListener('offline', () => rec('net', { v: false }));
    document.addEventListener('visibilitychange', () => { const v = visible(); if (v) S.since = Date.now(); rec('vis', { v }); });
    window.addEventListener('error', (e) => jsErr(e && e.message));
    window.addEventListener('unhandledrejection', (e) => jsErr(e && e.reason && (e.reason.code || e.reason.message)));
    window.addEventListener('pagehide', () => { post({ m: 'bye' }); S.dirty = true; flush(); });
    S.timer = setInterval(tick, TICK_MS);
    setTimeout(() => { loadJudge().catch(() => {}); }, 3000); // 先に読んでおく(止まった時に読めないのを避ける)
  } catch { /* 入れられなくても画面は動かす */ }
}
function jsErr(msg) {
  try {
    S.jsErrN += 1;
    const now = Date.now();
    if (now - S.jsErrAt < 60000) return;
    S.jsErrAt = now;
    rec('jserr', { n: S.jsErrN, msg: shortMsg(String(msg || '')) });
    S.jsErrN = 0;
  } catch { /* noop */ }
}
