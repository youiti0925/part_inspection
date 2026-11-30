// 目的: 「裏方(画面なし) → データの窓口(DATA・APP_DATA_ID・課金の見込みの帳面)」 データの窓口 DATA(db) と、窓口へ渡す「数えるだけの覆い」(FS_EST・est*=課金の見込みの帳面)・保存先の道の受け口(社内版は本体が wireDataRoute で渡す)・名前空間 APP_DATA_ID と共有棚 OPSIM_SHELF_NS を置く置き場(App.jsx から出した)。
// 入力: firebase/firestore の関数(FS_API に束ねる)・src/data の窓口(providerFor・DEFAULT_PROVIDERS)・端末の localStorage(帳面)。
// 出力: DATA(db)・APP_DATA_ID・OPSIM_SHELF_NS・wireDataRoute・currentProviders・見込みの帳面(EST・est*)・外(App)から帳面へ書く口(estSetOnPrev・estClearOnPrev・estSetTallyNow・rememberOldPrevTally)。
// 呼ぶ人: src/App.jsx(全画面のデータの読み書き)・src/features/analytics(AnalysisView・weeklyBrief ほか)。
// 触る外の物: Firestore(DATA を通した読み書き・覆いは同じ関数を同じ引数で呼ぶだけ)・localStorage(見込みの帳面)・setInterval(1分ごとの時計の飛びの見張り)。
// 確かめ方: npm test・verify-move-proof・エミュレータで読み取りの帳面(usage_daily の est)が前後で同じ事を比べる。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { collection, doc, setDoc, deleteDoc, onSnapshot, serverTimestamp, query, orderBy, limit, where, getDocs, getDocsFromServer, getDocsFromCache, getDoc, getDocFromServer, getCountFromServer, updateDoc, deleteField, runTransaction } from 'firebase/firestore';
import { providerFor } from '../data/provider.js';
import { DEFAULT_PROVIDERS } from '../data/routes.js';
import { IS_ONPREM_BUILD } from '../domain/onpremBuild.js';
// 🏯 2026-11-01 最上位の司令塔 段2: 新しいグループの口(入口が onprem-config.json に group を足した口)では、名前空間と共有の棚(capacity)をグループ自身の物にする。
//   group が無い口(今の4つ)は今の名前のまま。形の悪い group は画面を止める(今の棚へ落とさない)。⚠今の本番ビルドでは社内版の判定が false で畳まれ、出力に入らない。
import { resolveAppNs, withGroupCapacity } from '../onprem/groupNs.js';
import { usageDayKey } from '../domain/usageRollup.js';
import { emptyEstDelta, EST_LOG_KEY, isLongGap, PREV_LOG_KEY, mergeEstDelta, pushPrevLog, estDeltaAdd, estDeltaEmpty, oneShotEstimate, BOOT_WINDOW_MS, listenerEstimate, pathColName } from '../domain/readEstimate.js';

// 📉 2026-09-28 ロットの「前回の続きだけ読む」: getDocsFromCache(控えだけ読む・課金0)・getDocFromServer(墓標のロットを1件読み直す)・
//   getCountFromServer(件数だけ・1000件ごとに1読み)を足した(窓口 provider.js の getCachedDocs / refreshDocFromServer / countQuery が使う)。
const FS_API = { collection, doc, onSnapshot, setDoc, deleteDoc, getDocs, getDocsFromServer, getDocsFromCache, getDoc, getDocFromServer, getCountFromServer, serverTimestamp, deleteField, updateDoc, runTransaction, query, where, orderBy, limit };

let _oldPrevTally = null;

const rememberOldPrevTally = (t) => { _oldPrevTally = t; };

const tallyDayToWindowKey = (day) => {
  try {
    const t = Date.parse(`${day}T00:00:00Z`);
    return Number.isFinite(t) ? new Date(t - 86400000).toISOString().slice(0, 10) : null;
  } catch { return null; }
};

const oldTallyFor = (key) => {
  const cands = [_oldPrevTally, EST.tallyNow ? EST.tallyNow() : null];
  for (const t of cands) {
    if (t && typeof t.day === 'string' && tallyDayToWindowKey(t.day) === key) return { key, total: t.total, byCol: t.byCol || {} };
  }
  return null;
};

const EST = {
  started: false, bootAt: 0, bootLong: true, openKey: null,
  delta: emptyEstDelta(), timer: null, aliveAt: 0, persistedAt: 0,
  offlineSince: null, lastBillAt: 0, subs: new Set(), onPrev: null, lastLog: null,
  tallyNow: null,   // 画面の帳面(readTallyRef)を覗く口。App が付ける(読むだけ)
};

const estSetOnPrev = (fn) => { EST.onPrev = fn; };

const estClearOnPrev = (fn) => { if (EST.onPrev === fn) EST.onPrev = null; };

const estSetTallyNow = (fn) => { EST.tallyNow = fn; };

const estStart = () => {
  if (EST.started) return;
  EST.started = true;
  const now = Date.now();
  EST.bootAt = now;
  EST.openKey = usageDayKey(now);
  let stored = null;
  try { stored = JSON.parse(window.localStorage.getItem(EST_LOG_KEY) || 'null'); } catch { stored = null; }
  const lastAlive = stored && typeof stored.aliveAt === 'number' ? stored.aliveAt : 0;
  // この端末で30分以内に誰も開いていなければ、控えの続きからは再開できない(= 開いた時の購読は全件)
  EST.bootLong = !lastAlive || isLongGap(lastAlive, now);
  EST.aliveAt = now;
  try { setInterval(estTick, 60000); } catch { /* 時計が無くても数え以外は動く */ }
};

const estFlushNow = () => {
  try {
    const now = Date.now();
    let stored = null;
    try { stored = JSON.parse(window.localStorage.getItem(EST_LOG_KEY) || 'null'); } catch { stored = null; }
    const { log, prev } = mergeEstDelta(stored, { ...EST.delta, aliveAt: EST.aliveAt || null }, now, { openKey: EST.openKey });
    EST.delta = emptyEstDelta();
    EST.lastLog = log;
    try { window.localStorage.setItem(EST_LOG_KEY, JSON.stringify(log)); EST.persistedAt = now; } catch { /* 書けない端末は数えないだけ */ }
    if (prev) {
      // 今までの数え方(画面の帳面)の、同じ日の締めの値(比べる為)。
      const oldFor = oldTallyFor(prev.key);
      try {
        const list = JSON.parse(window.localStorage.getItem(PREV_LOG_KEY) || '[]');
        window.localStorage.setItem(PREV_LOG_KEY, JSON.stringify(pushPrevLog(list, prev, oldFor)));
      } catch { /* noop */ }
      try { if (EST.onPrev) EST.onPrev(); } catch { /* noop */ }
    }
  } catch { /* 数えるためだけ。画面を壊さない */ }
  return EST.lastLog;
};

const estFlushSoon = () => {
  if (EST.timer) return;
  EST.timer = setTimeout(() => { EST.timer = null; estFlushNow(); }, 500);
};

const estBillAll = (now, gapMs) => {
  for (const s of EST.subs) {
    if (s.first) { s.fresh = true; continue; }   // まだ1回も届いていない購読は、届いた時に全件で数える
    EST.delta = estDeltaAdd(EST.delta, s.name, Math.max(1, s.size || 0));
    s.skip = true;                               // 次のサーバの合図は数えない(二重に数えない)
  }
  EST.delta = { ...EST.delta, long: EST.delta.long + 1, longGapsMin: [...EST.delta.longGapsMin, Math.round(gapMs / 60000)] };
  EST.lastBillAt = now;
  estFlushSoon();
};

const estAlive = (now) => {
  if (EST.aliveAt && isLongGap(EST.aliveAt, now)) estBillAll(now, now - EST.aliveAt);
  EST.aliveAt = now;
};

function estTick() {
  try {
    const now = Date.now();
    estAlive(now);
    // 生きている印は5分に1回だけ書く(他のタブ・次に開いた時が「30分以内に開いていたか」を見る)
    if (!estDeltaEmpty(EST.delta) || now - EST.persistedAt >= 5 * 60000) estFlushNow();
  } catch { /* noop */ }
}

const estRead = (name, n) => {
  try { estStart(); estAlive(Date.now()); EST.delta = estDeltaAdd(EST.delta, name, n); estFlushSoon(); } catch { /* noop */ }
};

const estNoteOpen = () => {
  try { estStart(); EST.delta = { ...EST.delta, opens: EST.delta.opens + 1 }; estFlushSoon(); } catch { /* noop */ }
};

const estCountRest = (name, rows) => estRead(name, oneShotEstimate(rows));

const estSubStart = (name, meta) => {
  try {
    estStart();
    const now = Date.now();
    // 開いた時(2分以内)に張った購読で、この端末が30分以内に開いていた時だけ「控えの続きから再開」とみなす
    const fresh = EST.bootLong || (now - EST.bootAt > BOOT_WINDOW_MS);
    const sub = { name, meta: !!meta, first: true, fresh, size: 0, skip: false, wasCache: false };
    EST.subs.add(sub);
    return sub;
  } catch { return null; }
};

const estSubEnd = (sub) => { try { if (sub) EST.subs.delete(sub); } catch { /* noop */ } };

const estOnSnapshot = (sub, snap) => {
  if (!sub) return;
  try {
    const now = Date.now();
    estAlive(now);
    const fromCache = !!(snap && snap.metadata && snap.metadata.fromCache);
    const isQuery = !!(snap && typeof snap.docChanges === 'function');
    const size = isQuery ? (snap.size || (snap.docs ? snap.docs.length : 0)) : 1;
    const changes = fromCache ? 0 : (isQuery ? snap.docChanges().length : 1);
    // 切れて戻った合図は includeMetadataChanges の付いた購読にだけ届く(SDK の決まり)。これで空白の長さを測る。
    if (sub.meta && !sub.first) {
      if (fromCache) {
        if (EST.offlineSince == null) EST.offlineSince = now;
        sub.wasCache = true;
      } else if (sub.wasCache) {
        sub.wasCache = false;
        if (EST.offlineSince != null) {
          const since = EST.offlineSince;
          const gap = now - since;
          EST.offlineSince = null;
          // 眠っていた分を時計の飛びで既に全件と数えていれば(この空白の始まり頃より後に数えた)、二重に数えない
          const billedDuring = EST.lastBillAt >= since - 60000;
          if (isLongGap(0, gap)) { if (!billedDuring) estBillAll(now, gap); }
          else if (!billedDuring) EST.delta = { ...EST.delta, short: EST.delta.short + 1 };
        }
      }
    }
    const r = listenerEstimate({ first: sub.first, fresh: sub.fresh, fromCache, size, changes, skip: sub.skip });
    sub.first = false;
    sub.skip = r.skipNext;
    sub.size = size;
    if (r.add > 0) EST.delta = estDeltaAdd(EST.delta, sub.name, r.add);
    estFlushSoon();
  } catch { /* 数えるためだけ。画面を壊さない */ }
};

const _estPath = new WeakMap();

const tagEstPath = (r, name) => { try { if (r && typeof r === 'object') _estPath.set(r, name); } catch { /* noop */ } return r; };

const estPathOf = (r) => { try { return _estPath.get(r) || '(不明)'; } catch { return '(不明)'; } };

const estMeter = (api) => {
  const out = { ...api };
  const SNAP = 'onSnapshot', DOCS = 'getDocs', ONE = 'getDoc';   // 窓口の見張り(routes R19)は「直に呼ぶ」字を探す。覆いは窓口の一部なので名前で引く(製品の meterReads と同じ書き方)
  out.collection = (...a) => tagEstPath(api.collection(...a), pathColName(a.slice(1), false));
  out.doc = (...a) => tagEstPath(api.doc(...a), pathColName(a.slice(1), true));
  out.query = (base, ...cons) => tagEstPath(api.query(base, ...cons), estPathOf(base));
  out[SNAP] = (ref, ...rest) => {
    // Firestore は (ref, next[, onError]) と (ref, options, next[, onError]) の2通り。
    const hasOpts = rest.length > 0 && typeof rest[0] === 'object' && rest[0] !== null && typeof rest[0] !== 'function';
    const next = hasOpts ? rest[1] : rest[0];
    const onErr = hasOpts ? rest[2] : rest[1];
    // 📉 2026-09-28: 端末の控えだけに張る購読(source:'cache')はサーバへ行かない = 課金0。見込みの帳面にも載せない
    //   (載せると 30分以上の空白の時に「全件読み直した」と数えてしまう)。画面の帳面は fromCache を数えないので元から0。
    const cacheOnly = !!(hasOpts && rest[0] && rest[0].source === 'cache');
    const estSub = cacheOnly ? null : estSubStart(estPathOf(ref), !!(hasOpts && rest[0] && rest[0].includeMetadataChanges));
    const counted = (snap) => { estOnSnapshot(estSub, snap); return next(snap); };
    // ⚠エラー用の関数は **渡された時だけ** 着ける(渡されていない時の Firestore の動きを変えない)。
    const errArgs = typeof onErr === 'function' ? [(e) => { estSubEnd(estSub); return onErr(e); }] : [];
    const unsub = hasOpts ? api[SNAP](ref, rest[0], counted, ...errArgs) : api[SNAP](ref, counted, ...errArgs);
    // 🧮 外した購読は数えない。⚠外す動きそのものは今までと同じ(同じ関数を呼ぶだけ)。
    return () => { estSubEnd(estSub); return unsub(); };
  };
  const sizeOf = (s) => (s ? (s.size || (s.docs ? s.docs.length : 0)) : 0);
  out[DOCS] = async (q) => {
    const s = await api[DOCS](q);
    try { if (!(s && s.metadata && s.metadata.fromCache)) estRead(estPathOf(q), oneShotEstimate(sizeOf(s))); } catch { /* noop */ }
    return s;
  };
  out[ONE] = async (ref) => {
    const s = await api[ONE](ref);
    try { if (!(s && s.metadata && s.metadata.fromCache)) estRead(estPathOf(ref), 1); } catch { /* noop */ }
    return s;
  };
  if (typeof api.getDocsFromServer === 'function') {
    out.getDocsFromServer = async (q) => {
      const s = await api.getDocsFromServer(q);
      try { if (!(s && s.metadata && s.metadata.fromCache)) estRead(estPathOf(q), oneShotEstimate(sizeOf(s))); } catch { /* noop */ }
      return s;
    };
  }
  // 📉 2026-09-28: 墓標のロットの読み直し(1件)と件数だけの集計(1000件ごとに1読み・0件でも1)。getDocsFromCache は課金0なので覆わない。
  if (typeof api.getDocFromServer === 'function') {
    out.getDocFromServer = async (ref) => {
      const s = await api.getDocFromServer(ref);
      try { estRead(estPathOf(ref), 1); } catch { /* noop */ }
      return s;
    };
  }
  if (typeof api.getCountFromServer === 'function') {
    out.getCountFromServer = async (q) => {
      const s = await api.getCountFromServer(q);
      try { const n = Number(s && typeof s.data === 'function' ? s.data().count : 0) || 0; estRead(estPathOf(q), Math.max(1, Math.ceil(n / 1000))); } catch { /* noop */ }
      return s;
    };
  }
  return out;
};

const FS_EST = estMeter(FS_API);

// ---- どの保管庫へ書くか(切替の入口) ----
// ⚠ 2026-10-29 中身は src/dataRoute.js へ移した(回転計測からも同じ行き先を引く為・点検 G5)。
// 🚨 2026-10-30 いつものビルド(本番)は必ず全部 Firebase(共有の設定・端末の記憶では切り替わらない)。PocketBase は社内サーバ版のビルド(VITE_ONPREM=1)だけ。
// 🔌 2026-11-30 社内版×分割版の合流: 層の決まり(platform は src 直下・data の他の部品を読まない)の為、保存先の道(src/dataRoute.js の dataFor・currentProviders)と
//   読み直しの係(src/data/readRetry.js)は本体(src/App.jsx)が起動の時に wireDataRoute で渡す(社内版のビルドだけ)。
//   渡されない間(いつものビルド・道具)は「全部 Firebase・係なし」= 前と同じ。
let dataFor = (db, fs) => providerFor(db, fs, DEFAULT_PROVIDERS, null);
let currentProviders = () => DEFAULT_PROVIDERS;
let _attachRetry = null;

const wireDataRoute = (wires = {}) => {
  if (typeof wires.dataFor === 'function') dataFor = wires.dataFor;
  if (typeof wires.currentProviders === 'function') currentProviders = wires.currentProviders;
  if (typeof wires.attachRetry === 'function') _attachRetry = wires.attachRetry;
};

// 🔁 R39 の残り 社内版だけ: 保管庫に「読めなかった一覧を、つながったら読み直す」係を付けてから渡す(付けるのは1回だけ・窓口はそのまま)。
//   🧪 いつものビルドは : の後(前と同じ字面)だけが残る。
const onpremWithReadRetry = (p) => { if (p && _attachRetry) _attachRetry(p); return p; };

const DATA = (db) => (IS_ONPREM_BUILD ? onpremWithReadRetry(dataFor(db, FS_EST)) : dataFor(db, FS_EST));   // 🧮 P-L1: 数えるだけの覆い(FS_EST)

// --- Global Constants & Config ---
// 修正: IDを固定化して、どの端末からでも同じデータを参照できるようにする
const APP_DATA_ID = IS_ONPREM_BUILD ? resolveAppNs("parts-inspection-v1", "parts") : "parts-inspection-v1"; // 部品検査アプリ専用の名前空間 (製品/最終とは別)
// 🏭 共有棚 capacity-shared-v1(操業シミュレーション・保存計画)の名前空間。新しいグループの口ではグループ自身の物(withGroupCapacity)。
//   ⚠コンポーネントの中に置くと、React の依存の見張り(exhaustive-deps)が毎回変わる値と見て警告を6件増やす(2026-11-26 合流で判明)。起動の最初に1回決まる値なのでここ(画面の外)に置く。
const OPSIM_SHELF_NS = IS_ONPREM_BUILD ? withGroupCapacity({ capacity: 'capacity-shared-v1' }, 'parts').capacity : 'capacity-shared-v1';

export { rememberOldPrevTally, estSetOnPrev, estClearOnPrev, estSetTallyNow, estFlushNow, estNoteOpen, estCountRest, DATA, APP_DATA_ID, OPSIM_SHELF_NS, wireDataRoute, currentProviders };
