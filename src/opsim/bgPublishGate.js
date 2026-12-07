// 目的: 裏の負荷計算(画面なしの OperationsSimulationPanel publishOnly)を「最後の操作から N 秒たち・ブラウザがアイドルの時だけ」始める為の決まり(純関数+操作の記録)
// 入力: 関数の引数(今の時刻・最後の操作の時刻・待ち時間)
// 出力: BG_QUIET_MS, msUntilQuiet, noteActivity, lastActivityAt, installActivityListeners, scheduleWhenIdle
// 呼ぶ人: src/opsim/BgPublishGate.jsx
// 触る外の物: window の入力イベント(pointerdown/keydown/touchstart/wheel を見るだけ・止めない)・setTimeout・requestIdleCallback
// 確かめ方: node --test src/opsim/__tests__/bg-publish-gate.test.mjs
// 2026-12-07 横展開: 最終検査でロットを開く時に裏の計算が画面を止めた件の段1(案A=作業画面の間は出さない+案B=操作が止まってから始める)と同じ物。値の道は触らない。
export const BG_QUIET_MS = 10000;

let last = Date.now();
export const noteActivity = (nowMs = Date.now()) => { last = nowMs; };
export const lastActivityAt = () => last;

// 最後の操作から quietMs たつまで あと何ms 待つか(0 なら静か)。時計が戻っても quietMs を超えて待たない。
export function msUntilQuiet(nowMs, lastMs, quietMs = BG_QUIET_MS) {
  if (!Number.isFinite(nowMs) || !Number.isFinite(lastMs)) return 0;
  const left = lastMs + quietMs - nowMs;
  return left <= 0 ? 0 : Math.min(left, quietMs);
}

const EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
export function installActivityListeners(target) {
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  const on = () => noteActivity();
  EVENTS.forEach((e) => target.addEventListener(e, on, { capture: true, passive: true }));
  return () => EVENTS.forEach((e) => target.removeEventListener(e, on, { capture: true }));
}

// ブラウザがアイドルになったら fn を呼ぶ(requestIdleCallback が無ければ短い setTimeout)。戻り値は取り消し。
export function scheduleWhenIdle(fn, g = globalThis) {
  if (typeof g.requestIdleCallback === 'function') {
    const id = g.requestIdleCallback(fn, { timeout: 5000 });
    return () => g.cancelIdleCallback && g.cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 200);
  return () => clearTimeout(id);
}
