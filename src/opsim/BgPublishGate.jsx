// 目的: 裏の負荷計算の部品を「操作が止まってアイドルの時」に始め、作業画面の間は外さずに止めておく門
// 入力: props: force(相手の「最新にする」を受けた時は待たずに通す)・paused(作業画面の間)・children(裏の計算の部品)
// 出力: BgPublishGate(画面には何も描かない・children を出さない/動かす/前のまま止める)
// 呼ぶ人: src/App.jsx
// 触る外の物: window の入力イベント(記録だけ)・setTimeout・requestIdleCallback
// 確かめ方: node --test src/opsim/__tests__/bg-publish-gate.test.mjs / エミュレータで旗 data-opsim-bg-publish を見る
// 2026-12-08: 一度出した部品は外さない。外すと「書いた時刻・中身」を忘れ、作業画面を閉じるたびに計算し直して書いていた(5分に1回が効かない)。
//   止めている間は props を渡さない(memo で描き直さない=計算しない)。止めている間に「最新にする」が来たら、古い数字を送らないよう作り直す。
import { createElement, memo, useEffect, useState } from 'react';
import { msUntilQuiet, lastActivityAt, installActivityListeners, scheduleWhenIdle } from './bgPublishGate.js';

// アプリを読み込んだ時から操作を記録する(裏の部品が出る前の操作も数える)
if (typeof window !== 'undefined') installActivityListeners(window);

const Hold = memo(({ children }) => children, (_prev, next) => next.frozen);

export function BgPublishGate({ force = false, paused = false, children }) {
  const [open, setOpen] = useState(false);
  const live = force || (open && !paused);
  const [seen, setSeen] = useState({ live: false, force: false, shown: false, gen: 0 });
  if (paused && open) setOpen(false); // 閉じた後も、また操作が止まるまで待ってから動かす
  if (seen.live !== live || seen.force !== force) {
    const stale = force && !seen.force && seen.shown && !seen.live;
    setSeen({ live, force, shown: seen.shown || live, gen: seen.gen + (stale ? 1 : 0) });
  }
  useEffect(() => {
    if (force || paused || open) return undefined;
    let timer = null; let cancelIdle = null; let dead = false;
    const tick = () => {
      if (dead) return;
      const left = msUntilQuiet(Date.now(), lastActivityAt());
      if (left > 0) { timer = setTimeout(tick, left); return; }
      cancelIdle = scheduleWhenIdle(() => { if (!dead) setOpen(true); });
    };
    tick();
    return () => { dead = true; if (timer) clearTimeout(timer); if (cancelIdle) cancelIdle(); };
  }, [force, paused, open]);
  return (live || seen.shown) ? createElement(Hold, { key: seen.gen, frozen: !live }, children) : null;
}
