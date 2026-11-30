// 目的: 「分析 → 改善カード・工程分析」 この2画面と分析の入れ物が共有する小さな判定 — 改善カルテの進行中の上限の確かめ(improvementCapOk)
// 入力: improvementCapOk(改善カルテの一覧・settings)
// 出力: 作ってよいか(真偽)。上限以上なら window.confirm で「それでも作るか」を聞く(部品は止めずに確かめるだけ・既定 3 件)
// 呼ぶ人: src/features/analytics/ImprovementCardsPanel.jsx・ProcessAnalysisView.jsx
// 触る外の物: window.confirm(上限以上の時だけ)。保存・Firestore は触らない
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析→改善カード・工程分析(カルテを作る時)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// 改善PDCA パネル: 重点工程→カルテ化、カンバンボード(計画/実施中/効果測定中/完了)、検索
// 🚦 P148 進行中の改善カルテの上限(製品 GOAL_ENGINE_DEFAULTS.maxActive=3 と同じ既定)。
//   既定: 部品では止めずに確かめるだけ(上限以上なら「それでも作るか」を聞く)。値は settings.improvementMaxActive(無ければ3)。
const IMPROVEMENT_ACTIVE_STATUSES = ['plan', 'doing', 'measuring'];

const improvementCapOk = (improvements, settings) => {
  const active = (improvements || []).filter(c => c && IMPROVEMENT_ACTIVE_STATUSES.includes(c.status)).length;
  const raw = Number(settings && settings.improvementMaxActive);
  const maxActive = Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 3;
  if (active < maxActive) return true;
  return window.confirm(`進行中のカルテが ${active}件 で上限(${maxActive}件)です。
新しく始めるより、止まっているカルテを先に進めるか閉じるのがおすすめです。

それでも新しいカルテを作りますか？`);
};

export { improvementCapOk };
