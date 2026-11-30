// 目的: 「裏方(画面なし) → 中断理由の色」 中断の理由ごとの札の色の表と、理由から色を引く関数
// 入力: reason(中断の理由の文字)
// 出力: 色の class の文字
// 呼ぶ人: src/App.jsx(地図)・src/features/lots/ のロットカード・一覧
// 触る外の物: 何も触らない(定数と純関数)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// 停止理由カテゴリ → 色/絵文字 マッピング (4箇所で重複していたものを共通化)
const PAUSE_REASON_COLOR_MAP = {
  waiting_lot:      { bg: 'bg-amber-100',  border: 'border-amber-300',  text: 'text-amber-800',  emoji: '🟡' },
  waiting_repair:   { bg: 'bg-orange-100', border: 'border-orange-300', text: 'text-orange-800', emoji: '🟠' },
  paused:           { bg: 'bg-rose-100',   border: 'border-rose-300',   text: 'text-rose-800',   emoji: '🔴' },
  waiting_parts:    { bg: 'bg-purple-100', border: 'border-purple-300', text: 'text-purple-800', emoji: '🟣' },
  waiting_decision: { bg: 'bg-blue-100',   border: 'border-blue-300',   text: 'text-blue-800',   emoji: '🔵' },
};

const PAUSE_REASON_FALLBACK_COLOR = { bg: 'bg-slate-100', border: 'border-slate-300', text: 'text-slate-700', emoji: '⏸' };

const getPauseReasonColor = (category) => PAUSE_REASON_COLOR_MAP[category] || PAUSE_REASON_FALLBACK_COLOR;

export { getPauseReasonColor };
