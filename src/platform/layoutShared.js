// 目的: 「連絡・ロット一覧・作業画面 → スマホ/PC の画面の形(狭い・広い)の共有」 画面の形(自動・狭い・広い)と画面幅を全画面で1つに揃え、切り替えると全画面が追従する
// 入力: なし(端末の記憶域の画面の形・画面の幅を読む)
// 出力: useLayout() = { narrow・wide・label・cycle・setMode ほか }
// 呼ぶ人: src/App.jsx(連絡・ロット一覧・作業画面など 9 か所)
// 触る外の物: 端末の記憶域(画面の形の保存)・window の画面幅と resize の購読。書き手(setLayoutModeGlobal)は同じファイルの1本だけ・let と Set は export しない
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect } from 'react';
import { readLayoutMode, saveLayoutMode, layoutInfo, nextLayoutMode, layoutModeLabel } from '../domain/layoutMode.js';

// 📱 P108 見せ方(PC/スマホ)の購読者。製品 App.jsx 1165-1170・1215-1244 の写し
const layoutSubscribers = new Set();

let layoutModeValue = null;                       // 最初に使われた時だけ localStorage を読む

const layoutModeNow = () => (layoutModeValue === null ? (layoutModeValue = readLayoutMode()) : layoutModeValue);

const setLayoutModeGlobal = (m) => { layoutModeValue = saveLayoutMode(m); layoutSubscribers.forEach(f => { try { f(); } catch { /* 1つ壊れても他は起こす */ } }); };

const viewportNow = () => {
  try { return { w: window.innerWidth || 1280, h: window.innerHeight || 800 }; } catch { return { w: 1280, h: 800 }; }
};

const useLayout = () => {
  const [, setTick] = useState(0);
  const [vp, setVp] = useState(viewportNow);
  useEffect(() => {
    const bump = () => setTick(t => t + 1);
    const onResize = () => setVp(viewportNow());
    layoutSubscribers.add(bump);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    onResize();   // 初回描画と実寸がズレる端末(アドレスバーの伸縮)へ念のため
    return () => {
      layoutSubscribers.delete(bump);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  const mode = layoutModeNow();
  const info = layoutInfo(mode, vp.w, vp.h);
  return {
    ...info,
    vw: vp.w, vh: vp.h,
    // 端末そのものが狭いか(人の指定を無視した素の判定)。
    // ⚠手で「PC」を選んだせいで閉じ込められた人に、戻る道を出す為だけに使う。
    deviceNarrow: !layoutInfo('auto', vp.w, vp.h).wide,
    label: layoutModeLabel(mode, info.layout),
    cycle: () => setLayoutModeGlobal(nextLayoutMode(layoutModeNow())),
    setMode: setLayoutModeGlobal,
  };
};

export { useLayout };
