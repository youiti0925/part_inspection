// 目的: 「裏方(画面なし) → 型式グループの引き当て」 型式が属する型式グループと、同じグループの型式の一覧を返す小さな純関数
// 入力: model(型式名)・settings(modelGroups を持つ設定)
// 出力: groupOfModel=グループ1件か null / sameGroupModels=同じグループの型式の配列
// 呼ぶ人: src/App.jsx(作業順の分析・作業画面の厳密モード)・WorkOrderReviewModal
// 触る外の物: なし(純粋)
// 確かめ方: npm test・verify-move-proof
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { modelGroupsOf } from './modelGroups.js';

const groupOfModel = (model, settings) => modelGroupsOf(settings).find(g => Array.isArray(g?.models) && g.models.includes(model)) || null;

// 同グループの全品目コード(自分含む)。未所属なら [model] のみ。
const sameGroupModels = (model, settings) => {
  const g = groupOfModel(model, settings);
  return (g && g.models && g.models.length) ? g.models : [model];
};

export { sameGroupModels };
