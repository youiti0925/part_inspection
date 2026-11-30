// 目的: 「操業シミュレーション → 前提カードの選択肢・数の小道具」 前提カード(AssumptionCard・RealismBox)が使う、欠勤日数・残業の選択肢・選択欄の見た目・数の判定と2桁の整形の小さな部品
// 入力: なし(定数と、値を受けて返す1行の関数)
// 出力: ABSENCE_DAY_CHOICES・OVERTIME_EXTRA_CHOICES・SELECT_CLASS・REALISM_TAP・isNum・pad2
// 呼ぶ人: src/OperationsSimulationPanel.jsx と src/opsim/panel/ の前提カードの部品
// 触る外の物: なし(純粋・画面にも外にも触れない)
// 確かめ方: npm test・verify-move-proof・エミュレータの操業シミュレーション(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の OperationsSimulationPanel.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


const ABSENCE_DAY_CHOICES = Object.freeze([1, 2]);

const OVERTIME_EXTRA_CHOICES = Object.freeze([
  { key: '30', label: '＋30分', hint: '定時に30分だけ足す' },
  { key: '60', label: '＋60分', hint: '定時に60分だけ足す' },
  { key: 'full', label: '満額(9時間)', hint: '1日の直接作業を540分(policyの満額)として数える。従来どおり' },
]);

// -----------------------------------------------------------------------------
// 小さい道具。🚨 数は必ず丸めてから文字にする（0.30000000000000004 を出さない）。
// -----------------------------------------------------------------------------
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const pad2 = (n) => String(n).padStart(2, '0');

const SELECT_CLASS = 'min-h-[40px] max-w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-700 disabled:opacity-40';

const REALISM_TAP = { minHeight: 'max(2.75rem, 44px)' };

export { ABSENCE_DAY_CHOICES, OVERTIME_EXTRA_CHOICES, SELECT_CLASS, REALISM_TAP, isNum, pad2 };
