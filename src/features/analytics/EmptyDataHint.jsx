// 目的: 「分析 → 工程分析・評価」でデータが無い時の、絵つきの小さな案内(記録が付く → 集まる → 目標が出せる)
// 入力: props(text = 案内の文)
// 出力: 画面(小さな絵と文・数字は出さない=嘘の数字を出さない・高さ 56px に収める)
// 呼ぶ人: src/features/analytics/ProcessAnalysisView.jsx・AnalysisView.jsx(評価データが無い時)
// 触る外の物: なし(props だけで描く)
// 確かめ方: npm test(PE1〜PE5)・verify-move-proof・エミュレータで 分析→工程分析(データが無い品目)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// === 🧹 中身の無い箱を「小さな絵」にする(2026-09-07) ===
// 清水さん「文字ばっかりのところ沢山あるからそこもイラストとかグラフで置き換えて」。
// 本番・1366×768 の実測では「この品目コードの完了データがまだありません。」だけで 152px、
// 「評価データがありません (期間内の完了ロットが必要です)」で 184px を使っていた(py-16 / py-20)。
// ここは 56px(絵 40px + 上下の余白 16px)に収め、代わりに **データが貯まる様子** を絵で見せる。
// 🚨 絵に数字は1つも入れない(嘘の数字を出さない)。文言は1文字も消さず、そのまま右に置く。
const EmptyDataHint = ({ text }) => (
  <div data-empty-hint="1" data-centered="1" className="flex items-center justify-center gap-3 py-2">
    <svg width="152" height="40" viewBox="0 0 152 40" role="img" aria-label="記録が付く、集まる、目標が出せる" className="shrink-0">
      {/* 3つの丸 = 記録が付く → 集まる → 目標が出せる */}
      <circle cx="18" cy="20" r="14" fill="none" stroke="#cbd5e1" strokeWidth="1.5" />
      <circle cx="76" cy="20" r="14" fill="none" stroke="#cbd5e1" strokeWidth="1.5" />
      <circle cx="134" cy="20" r="14" fill="none" stroke="#cbd5e1" strokeWidth="1.5" />
      {/* 矢印 */}
      <path d="M35 20h13m-5-4 5 4-5 4" fill="none" stroke="#cbd5e1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M93 20h13m-5-4 5 4-5 4" fill="none" stroke="#cbd5e1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      {/* ① 記録が1つ付く */}
      <circle cx="18" cy="20" r="2.5" fill="#94a3b8" />
      {/* ② 記録が集まる */}
      <circle cx="70" cy="15" r="2.5" fill="#94a3b8" />
      <circle cx="82" cy="15" r="2.5" fill="#94a3b8" />
      <circle cx="70" cy="25" r="2.5" fill="#94a3b8" />
      <circle cx="82" cy="25" r="2.5" fill="#94a3b8" />
      {/* ③ 目標(的)が出せる */}
      <circle cx="134" cy="20" r="7" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
      <circle cx="134" cy="20" r="2.5" fill="#94a3b8" />
    </svg>
    <div className="text-left text-xs text-slate-400 leading-5">
      <div>{text}</div>
      <div className="text-slate-300">記録が付く → 集まる → 目標が出せる</div>
    </div>
  </div>
);

export { EmptyDataHint };
