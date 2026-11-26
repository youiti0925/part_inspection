// 目的: 「ロットの推定総時間の計算(型式別の較正値つき)」 ロット1回工程は台数を掛けず1回分だけ足す
// 入力: lot・customTargetTimes(型式別較正値・省略可)・modelGroups(型式グループ・省略可)
// 出力: 推定総時間(秒)
// 呼ぶ人: src/App.jsx(ロット一覧・進捗・月次レポートなど)
// 触る外の物: なし(純粋な計算だけ・Firestore もネットも触らない)
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析 → 月次レポート と 全体進捗 の前後比較(scripts/shot-progress-k9.mjs)。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { getEffectiveTargetTime } from './measureWindow.js';

// ロットの推定総時間。customTargetTimes があれば品目別較正値を使う。
// ロット1回工程は台数を掛けず1回分のみ加算 (段取りは台数に比例しない)。
const calculateLotEstimatedTime = (lot, customTargetTimes = null, modelGroups = null) => {
  if (!lot?.steps || !Array.isArray(lot.steps)) return 0;
  let perUnitTime = 0, lotOnceTime = 0;
  lot.steps.forEach(step => {
    // 品目グループ較正(modelGroups)も渡す。較正値を共有している品目コードで、計画(本関数)と達成率の目標基準が一致する。
    const t = getEffectiveTargetTime(step, lot.model, customTargetTimes, modelGroups);
    if (step?.lotOnce) lotOnceTime += t; else perUnitTime += t;
  });
  return perUnitTime * (lot.quantity || 1) + lotOnceTime;
};

export { calculateLotEstimatedTime };
