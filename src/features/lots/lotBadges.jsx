// 目的: 「ロット → 作業者の札・到着予定の札」 ロットカード・一覧・地図が使う小さな札(担当者の名前の札・到着予定の札)
// 入力: worker・arrival ほか
// 出力: 描いた札の画面
// 呼ぶ人: src/App.jsx・src/features/lots/LotCard・一覧
// 触る外の物: 何も触らない(表示だけ)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


const WorkerBadge = ({ id, workers }) => {
  const w = workers.find(w => w.id === id);
  if (!w) return <span className="text-xs text-slate-400 bg-slate-100 px-1 rounded">未割当</span>;
  return (
    <span className="text-xs font-bold text-slate-700 bg-slate-100 px-1 rounded flex items-center gap-1 border border-slate-200 truncate max-w-[80px]">
      <div className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></div>{w.name}
    </span>
  );
};

export { WorkerBadge };
