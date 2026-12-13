// 目的: 「この端末のディスクに、送れていない保存を残せるか」を本物の IndexedDB で確かめる(メモリだけに落ちていないか)。
// 入力: projectId(Firestore の DB 名に使う)・indexedDB(試験では差し替える)。
// 出力: probeIdb()=>{ok,reason} / isDurableNow()=>boolean / confirmDurableCache(want,projectId,flag)・window.__cacheDurable(true=ディスク / false=メモリだけ / 未設定=未確認)。
// 呼ぶ人: src/App.jsx(Firestore を始める所)・src/offline/lotRegisterFlow.js・src/offline/durableBadgeFix.js。
// 触る外の物: 使い捨ての IndexedDB 1つ(書いてすぐ消す)・indexedDB.databases() を読む。Firestore の読み書きは0。
// 確かめ方: node --test src/data/__tests__/durableCache.test.mjs
//
// 背景(2026-12-13): Firestore は IndexedDB が使えないと **黙って** メモリの控えに切り替わる(例外は出ない・警告ログだけ)。
//   以前は initializeFirestore が投げなかっただけで「ディスクに残る」と決めていた。メモリの控えのまま切れている間に登録して
//   画面を閉じ、再起動するとロットが消えていた。→ 本物のディスクに書けるか確かめ、Firestore の DB がディスクに在るかも見る。
import { firestoreDbName } from './firestorePending.js';

const getIdb = () => { try { return typeof indexedDB !== 'undefined' ? indexedDB : null; } catch { return null; } };

/** 使い捨ての DB に1件書いて読み戻す。⚠投げずに { ok, reason } で返す。 */
export const probeIdb = async ({ idb = getIdb(), timeoutMs = 3000 } = {}) => {
  if (!idb) return { ok: false, reason: 'IndexedDB が無い(または使えない設定)' };
  const name = '__durable_probe__';
  return new Promise((resolve) => {
    let done = false;
    const end = (r) => { if (!done) { done = true; clearTimeout(t); resolve(r); } };
    const t = setTimeout(() => end({ ok: false, reason: 'IndexedDB が応えない' }), timeoutMs);
    try {
      const req = idb.open(name, 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore('p'); } catch { /* 下で失敗になる */ } };
      req.onerror = () => end({ ok: false, reason: `IndexedDB を開けない(${(req.error && req.error.name) || '不明'})` });
      req.onblocked = () => end({ ok: false, reason: 'IndexedDB が塞がっている' });
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('p', 'readwrite');
          tx.objectStore('p').put('1', 'k');
          tx.oncomplete = () => {
            try { db.close(); idb.deleteDatabase(name); } catch { /* noop */ }
            end({ ok: true, reason: '' });
          };
          tx.onerror = () => { try { db.close(); } catch { /* noop */ } end({ ok: false, reason: `IndexedDB に書けない(${(tx.error && tx.error.name) || '不明'})` }); };
          tx.onabort = tx.onerror;
        } catch (e) { try { db.close(); } catch { /* noop */ } end({ ok: false, reason: `IndexedDB に書けない(${(e && e.name) || '不明'})` }); }
      };
    } catch (e) { end({ ok: false, reason: `IndexedDB を使えない(${(e && e.message) || e})` }); }
  });
};

/** Firestore の端末の DB が、ディスクの上に **在るか**。true=在る / false=無い / null=調べられない(databases() が無い端末)。 */
export const firestoreDbOnDisk = async (projectId, { idb = getIdb() } = {}) => {
  if (!idb || !projectId || typeof idb.databases !== 'function') return null;
  try {
    const list = await idb.databases();
    return list.some((d) => d && d.name === firestoreDbName(projectId));
  } catch { return null; }
};

const setFlag = (v) => { try { if (typeof window !== 'undefined') window.__cacheDurable = v; } catch { /* noop */ } };

let _probe = null;        // 起動時の確かめ(1回)
let _projectId = null;

/**
 * Firestore を始めた直後に1回呼ぶ。ディスクに書けると確かめられた時だけ flag.persistent を true にする。
 * @param want  initializeFirestore(persistentLocalCache) が投げなかったか
 * ⚠通信待ちはしない(ディスクの確認だけ・数ミリ秒)。メモリへの切り替えは Firestore の DB が現れない事で後から見つける。
 */
export const confirmDurableCache = async (want, projectId, flag, { idb = getIdb(), watchMs = 10000 } = {}) => {
  _projectId = projectId;
  if (!want) { flag.persistent = false; setFlag(false); return false; }
  _probe = _probe || probeIdb({ idb });
  const p = await _probe;
  flag.persistent = !!p.ok;
  setFlag(!!p.ok);
  if (!p.ok) { console.warn('[端末の保存] ディスクに書けないため、控えはメモリだけです:', p.reason); return false; }
  // Firestore が実際に DB を作るのは購読を始めた後。現れなければメモリの控えに切り替わっている。
  if (watchMs > 0 && (await firestoreDbOnDisk(projectId, { idb })) !== null) {
    const t0 = Date.now();
    const tick = async () => {
      if ((await firestoreDbOnDisk(projectId, { idb })) === true) { flag.persistent = true; setFlag(true); return; }
      if (Date.now() - t0 > watchMs) {
        flag.persistent = false; setFlag(false);
        console.warn('[端末の保存] Firestore の端末の DB がディスクに現れません(メモリの控えに切り替わった可能性)');
        return;
      }
      setTimeout(tick, 500);
    };
    setTimeout(tick, 500);
  }
  return !!p.ok;
};

/**
 * 今、送れていない保存をディスクの待ち行列に残せるか(登録を閉じてよいか決める時に毎回呼ぶ)。
 * ディスクに書ける ∧ Firestore の DB がディスクに在る(調べられない端末では前者だけ)。
 */
export const isDurableNow = async (projectId = _projectId, { idb = getIdb() } = {}) => {
  const p = await probeIdb({ idb });
  if (!p.ok) { setFlag(false); return false; }
  const onDisk = await firestoreDbOnDisk(projectId, { idb });
  if (onDisk === false) { setFlag(false); return false; }
  return true;
};

/**
 * 社内版(PocketBase)用: 未送信の保存は端末の送信待ちの箱(IndexedDB の inspection-outbox)に入る。Firestore の DB は無いので
 * 「Firestore の DB がディスクに在るか」は見ない。端末のディスクに書けるか(使い捨ての IndexedDB)だけを見る。
 */
export const isOutboxDurableNow = async ({ idb = getIdb() } = {}) => {
  const p = await probeIdb({ idb });
  return !!p.ok;
};
