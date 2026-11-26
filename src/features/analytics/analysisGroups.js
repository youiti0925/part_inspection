// 目的: 「分析 → 大タブと小タブの並び」 ANALYSIS_GROUPS=分析画面の上の帯の大タブ(データを正す・現状を見る・改善…)と小タブの名前・色・アイコン
// 入力: なし(定数)
// 出力: 大タブ×小タブの一覧
// 呼ぶ人: src/App.jsx(AnalysisView)
// 触る外の物: なし(定数。アイコンは lucide-react)
// 確かめ方: npm test・node scripts/verify-move-proof.mjs --only src/features/analytics/analysisGroups.js
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// 分析サブタブを5グループに整理 (フラットな13タブ→グループ→サブタブの2段ナビ)。機能は消さず位置だけ整理。
// 分析タブを「データを正す→見る→計画→実行→定着」のPDCAの流れ順に並べる(2段ナビ)。番号で順番を明示。
const ANALYSIS_GROUPS = [
  { key: 'fix', label: '① データを正す', tabs: [
    { k: 'anomaly', l: '要確認（異常値・該当なし）', color: 'text-amber-600' },
  ] },
  { key: 'see', label: '② 現状を見る', tabs: [
    { k: 'process-analysis', l: '工程分析（データを見る）', color: 'text-blue-600' },
    { k: 'achievement', l: '達成率', color: 'text-emerald-600' },
    { k: 'defects', l: '不具合分析', color: 'text-rose-600' },
    { k: 'complaints', l: '軽微不良・改善提案', color: 'text-purple-600' },
    { k: 'dashboard', l: 'ダッシュボード', color: 'text-blue-600' },
    { k: 'kpi', l: '経営分析', color: 'text-indigo-600' },
  ] },
  { key: 'kaizen', label: '③④ 改善（計画→実行→効果）', tabs: [
    { k: 'pdca', l: '改善PDCA（重点工程→対策→効果）', color: 'text-indigo-600' },
    { k: 'improvement', l: 'AI洞察・乖離アラート', color: 'text-indigo-600' },
    { k: 'goal', l: '🎯 年間目標（見るだけ）', color: 'text-rose-600' }, // P166
  ] },
  { key: 'standardize', label: '⑤ 基準を固める（定着）', tabs: [
    { k: 'standardize', l: '目標時間・厳密モードへ', color: 'text-indigo-600' },
  ] },
  { key: 'people', label: '人・配分', tabs: [
    { k: 'worker-eval', l: '作業者評価', color: 'text-amber-600', admin: true },
    // 🎓 E32 教育中の人は作業者評価から外してある。その人たちの状況はここでだけ見える(製品と同じ・admin にしない)。
    { k: 'growth', l: '🎓 教育・伸び（新人の級・検定）', color: 'text-amber-600' },
    { k: 'direct-indirect', l: '直間分析', color: 'text-teal-600' },
  ] },
  { key: 'record', label: '記録・出力', tabs: [
    { k: 'monthly', l: '月次レポート', color: 'text-slate-800' },
    { k: 'audit', l: '点検・バックアップ', color: 'text-emerald-600' },
    { k: 'export', l: 'データ書き出し', color: 'text-blue-600' },
    { k: 'rotary', l: '分割測定結果', color: 'text-cyan-600' },
  ] },
];

export { ANALYSIS_GROUPS };
