// 目的: 作業画面(WorkExecutionModal)の本体を毎秒描き直さずに、秒を出す所だけを毎秒更新する小部品・時計・端末の旗。
// 入力: <LiveNow tick={真偽}>{(nowMs) => 表示}</LiveNow>。useNow(enabled)。clockSplitFlag()=localStorage 'exec.clockSplit' が '0' の端末だけ OFF(既定 ON・読めない時は ON)。
// 出力: children(nowMs) の表示。nowMs は描き直した時点の Date.now()。tick=false の時は自分では更新しない(親が描くたびに今を渡すだけ=今まで通り)。
// 呼ぶ人: src/App.jsx の WorkExecutionModal・src/workscreen/OverrunLive.jsx・src/App.jsx の中の CustomCompactGrid。
// 触る外の物: 共有の setInterval 1本だけ(購読者が0で止める)。localStorage は読むだけ。保存・Firestore・通信には触れない。
// 確かめ方: node --test src/domain/__tests__/workLiveNow.test.mjs src/domain/__tests__/workClockSplit.test.mjs
// ⚠ children の中の式は元の式のまま(Date.now() を nowMs に差し替えるだけ)。式を変えると表示される秒が変わる。
import * as React from 'react';

export const CLOCK_SPLIT_KEY = 'exec.clockSplit';
export const clockSplitFlag = () => {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(CLOCK_SPLIT_KEY) !== '0'; } catch { return true; }
};
const subscribers = new Set();
let timer = null;
export const subscribeTick = (fn, intervalMs = 1000) => {
  subscribers.add(fn);
  if (timer == null) timer = setInterval(() => { subscribers.forEach((f) => f()); }, intervalMs);
  return () => { subscribers.delete(fn); if (subscribers.size === 0 && timer != null) { clearInterval(timer); timer = null; } };
};
export const tickerStats = () => ({ subscribers: subscribers.size, running: timer != null });
export function useNow(enabled) {
  const [, setTick] = React.useState(0);
  React.useEffect(() => (enabled ? subscribeTick(() => setTick((t) => t + 1)) : undefined), [enabled]);
  // eslint-disable-next-line react-hooks/purity -- 描き直しのたびに今を読むのがこのフックの目的(式は呼ぶ側のまま)
  return Date.now();
}
export default function LiveNow({ tick, children }) {
  const now = useNow(!!tick);
  return React.createElement(React.Fragment, null, children(now));
}
