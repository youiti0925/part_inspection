// 目的: 裏の負荷計算の部品を「操作が止まってアイドルの時だけ」出す門(出してからは外れるまで出しっぱなし)
// 入力: props: force(相手の「最新にする」を受けた時は待たずに通す)・children(裏の計算の部品)
// 出力: BgPublishGate(画面には何も描かない・children を出すか出さないかだけ)
// 呼ぶ人: src/App.jsx
// 触る外の物: window の入力イベント(記録だけ)・setTimeout・requestIdleCallback
// 確かめ方: node --test src/opsim/__tests__/bg-publish-gate.test.mjs / エミュレータで旗 data-opsim-bg-publish を見る
import React, { useEffect, useState } from 'react';
import { msUntilQuiet, lastActivityAt, installActivityListeners, scheduleWhenIdle } from './bgPublishGate.js';

// アプリを読み込んだ時から操作を記録する(裏の部品が出る前の操作も数える)
if (typeof window !== 'undefined') installActivityListeners(window);

export function BgPublishGate({ force = false, children }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (force || open) return undefined;
    let timer = null; let cancelIdle = null; let dead = false;
    const tick = () => {
      if (dead) return;
      const left = msUntilQuiet(Date.now(), lastActivityAt());
      if (left > 0) { timer = setTimeout(tick, left); return; }
      cancelIdle = scheduleWhenIdle(() => { if (!dead) setOpen(true); });
    };
    tick();
    return () => { dead = true; if (timer) clearTimeout(timer); if (cancelIdle) cancelIdle(); };
  }, [force, open]);
  return (force || open) ? children : null;
}
