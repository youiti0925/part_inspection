// 目的: 新しいロットの登録の流れ。サーバーの受け取り・一覧に出たか・端末のディスクの待ち行列を確かめてから、画面を閉じてよいか決める。
// 入力: registerNewLot({ id, orderNo, item = '', save, seen, projectId, setBusy, after }) / startPendingRegisterWatch({...}) / reportQueuedRegisterRejected(id, reason)。
// 出力: registerNewLot は { close, tone, message }。知らせは画面の上に出す(src/offline/lotNotice.js)。
// 呼ぶ人: src/App.jsx(handleAddLot の新規の枝・保存の失敗の所・Firestore が始まった後の見張り)。
// 触る外の物: localStorage の控え1つ(lotRegisterPending-v1)・ロット1件の読み(控えが残っている時だけ・サーバーから1件)。
// 確かめ方: node --test src/data/__tests__/lotRegisterFlow.test.mjs / 画面の確かめは scratchpad の repro.mjs
//
// 決まり(清水さん 2026-12-13): 切れている間の入力と端末の控えは大事。**禁止はしない**。ただし
//   ・つながっている: サーバーの受け取りを本当に待つ(1.5秒で切り上げない)→一覧に出たのを見てから閉じる
//   ・切れている+端末のディスクに待ち行列がある: 閉じてよい(「端末に保存しました」と言う・控えを残す)
//   ・切れている+メモリだけ: 閉じない・何も送らない(二重にならない)・入力を残す
import { registerOutcome, rejectedQueuedMessage, LEDGER_KEY, parseLedger, ledgerAdd, ledgerRemove, judgePendingRegister } from '../domain/lotRegisterGate.js';
import { isAppOffline } from './offlineBadge.js';
import { isDurableNow, isOutboxDurableNow } from './durableCache.js';
import { countOutboxPending } from './outboxPending.js';
import { IS_ONPREM_BUILD } from '../onprem.js';
import { countFirestorePending } from './firestorePending.js';
import { showLotNotice } from './lotNotice.js';

// 🏭 社内版(PocketBase)は Firestore の待ち行列を持たない: 送信待ちの箱(IndexedDB)が端末の控え。ディスクの確認も未送信の数もそちらで見る(旗が無いビルドでは畳まれる)。
const ONPREM = IS_ONPREM_BUILD;
const outboxCount = async () => { const r = await countOutboxPending(); return r ? r.count : 1; };   // 数えられない時は「まだ送っている」側(決めない)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
const readLedger = () => { const s = store(); return s ? parseLedger(s.getItem(LEDGER_KEY)) : []; };
const writeLedger = (l) => { const s = store(); if (s) { try { s.setItem(LEDGER_KEY, JSON.stringify(l)); } catch { /* 容量いっぱいでも登録は止めない */ } } };

/** この画面で「端末の待ち行列に入れて閉じた」登録の id(あとで断られたら知らせる)。 */
const queuedHere = new Map();   // id → orderNo
let busy = false;

/** 一覧のデータにそのロットが出るのを最大 waitMs 待つ(100ms ごとに見る)。 */
export const waitUntilSeen = async (seen, waitMs = 3000, step = 100) => {
  const t0 = Date.now();
  for (;;) {
    let v = false;
    try { v = !!seen(); } catch { v = false; }
    if (v) return true;
    if (Date.now() - t0 >= waitMs) return false;
    await sleep(step);
  }
};

const notifyOutcome = (out, notify) => {
  const sticky = out.tone === 'warn' || out.tone === 'blocked' || out.tone === 'error';
  notify(out.message, { tone: out.tone, sticky });
};

export const registerNewLot = async ({
  id, orderNo, item = '', save, seen, projectId, setBusy = () => {}, after = async () => {},
  isOffline = isAppOffline, durable = ONPREM ? isOutboxDurableNow : isDurableNow, notify = showLotNotice, waitMs = 3000, offlineRaceMs = 1500, pollMs = 500,
}) => {
  if (busy) return { close: false, tone: 'error', message: '', ignored: true };   // 二度押し
  busy = true; setBusy(true);
  try {
    const wentOffline = (p) => new Promise((resolve) => {
      const iv = setInterval(() => { if (isOffline()) { clearInterval(iv); resolve('offline'); } }, pollMs);
      p.then(() => clearInterval(iv), () => clearInterval(iv));
    });
    const offlineAtStart = isOffline();
    let durableQueue = false;
    if (offlineAtStart) {
      durableQueue = !!(await durable(projectId));
      if (!durableQueue) {
        // メモリだけ: 何も送らない(送ると、あとで押し直した時に二重になる・閉じて再起動すると消える)。
        const out = registerOutcome({ online: false, acked: false, durableQueue: false, orderNo, item });
        notifyOutcome(out, notify);
        return out;
      }
    }
    let acked = false;
    const p = Promise.resolve(save());
    p.then(() => { acked = true; }, () => {});
    // つながっている時はサーバーの答えを本当に待つ。待っている間に切れたら(札が「切れている」にした)、切れている時の決まりへ。
    const first = offlineAtStart
      ? await Promise.race([p.then(() => 'acked'), sleep(offlineRaceMs).then(() => 'offline')])
      : await Promise.race([p.then(() => 'acked'), wentOffline(p)]);
    if (first === 'offline' && !acked) {
      if (!offlineAtStart) durableQueue = !!(await durable(projectId));
      if (!durableQueue) {
        // 送ってしまった後で切れた。取り消せないので、答えが来るまで閉じずに待つ(入力は残る)。
        notify('📴 つながりが切れました。送信待ちです。つながるまでこの画面を開いたままにしてください（二重に押さないでください）', { tone: 'blocked', sticky: true });
        await p;
        acked = true;
      } else {
        // 端末のディスクの待ち行列に入っている。控えを残して閉じる。サーバーに断られたら reportQueuedRegisterRejected が知らせる。
        writeLedger(ledgerAdd(readLedger(), { id, orderNo, at: Date.now() }));
        queuedHere.set(id, orderNo);
        p.then(() => { writeLedger(ledgerRemove(readLedger(), id)); queuedHere.delete(id); }, () => {});
        await after();
        const out = registerOutcome({ online: false, acked: false, durableQueue: true, orderNo, item });
        notifyOutcome(out, notify);
        return out;
      }
    } else {
      await p;   // 送る前に投げる失敗(容量の確認で「いいえ」等)は、今まで通り呼んだ側へ届く
    }
    const visible = await waitUntilSeen(seen, waitMs);
    await after();
    const out = registerOutcome({ online: true, acked: true, visible, durableQueue, orderNo, item });
    notifyOutcome(out, notify);
    return out;
  } finally {
    busy = false; setBusy(false);
  }
};

/**
 * 端末の待ち行列に入れて閉じた登録が、あとでサーバーに断られた(saveData の失敗の所から呼ぶ)。
 * @returns true=この登録の失敗として知らせた(呼んだ側は 別の赤い帯を出さない)
 */
export const reportQueuedRegisterRejected = (id, reason = '', notify = showLotNotice) => {
  if (!queuedHere.has(id)) return false;
  const orderNo = queuedHere.get(id);
  queuedHere.delete(id);
  writeLedger(ledgerRemove(readLedger(), id));
  notify(rejectedQueuedMessage(orderNo, reason), { tone: 'rejected', sticky: true });
  return true;
};

/**
 * 再起動をはさんだ登録の見張り(控えが残っている間だけ動く)。
 * つながっている ∧ 端末の待ち行列が0件 ∧ サーバーに無い → 受け付けられなかった。
 * ⚠「待ち行列が0件」を必ず見る(まだ送っている途中を「無い」と言わない)。サーバーへ読むのは控えの1件ごとに1回。
 * @returns 止める関数
 */
export const startPendingRegisterWatch = ({
  projectId, existsOnServer, isOffline = isAppOffline, pendingCount = ONPREM ? outboxCount : () => countFirestorePending(projectId),
  notify = showLotNotice, everyMs = 15000,
}) => {
  let dead = false; let running = false; let timer = null;
  const tick = async () => {
    if (dead || running) return;
    running = true;
    try {
      let list = readLedger();
      if (list.length && !isOffline()) {
        const n = await pendingCount();
        for (const r of list) {
          if (dead) return;
          if (judgePendingRegister({ online: true, pendingCount: n, onServer: true }) === 'unknown') break;   // 待ち行列が残っている間は決めない
          let on = null;
          try { on = await existsOnServer(r.id); } catch { on = null; }
          const j = judgePendingRegister({ online: !isOffline(), pendingCount: n, onServer: on });
          if (j === 'unknown') continue;
          list = ledgerRemove(readLedger(), r.id); writeLedger(list); queuedHere.delete(r.id);
          if (j === 'rejected') notify(rejectedQueuedMessage(r.orderNo), { tone: 'rejected', sticky: true });
        }
      }
    } catch { /* 次の周りでもう一度 */ } finally { running = false; }
    if (!dead) timer = setTimeout(tick, everyMs);
  };
  timer = setTimeout(tick, 3000);
  return () => { dead = true; clearTimeout(timer); };
};
