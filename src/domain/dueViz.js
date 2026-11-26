// 目的: 「裏方(画面なし) → 納期の近さの色分け」 今日の0時のミリ秒・納期の近さの段ごとの見せ方の表・納期から段を引く関数
// 入力: 納期の値
// 出力: 見せ方(色・文字)
// 呼ぶ人: src/App.jsx・src/features/lots/ のロットカード・一覧
// 触る外の物: 何も触らない(純関数・今の時計を読む)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { dueMsOfLot, bucketOfDue } from './dueDefense.js';

// ── 納期の遠さ → 色(製品 App.jsx と同じ表)。数は作らない。bucketOfDue が返す5語を見た目へ写すだけ。
//   部品には Glyph/Signal がまだ無いので、字と色と左端の縦レールだけ(P107 の vizKit が入ったら製品の形へ)。
const todayStartMsNow = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

const DUE_VIZ = {
  overdue:  { tone: 'late',  level: 'danger',  rail: 'bg-rose-500',   text: 'text-rose-700', label: '納期を過ぎています' },
  within7:  { tone: 'plain', level: 'ok',      rail: 'bg-sky-600',    text: 'text-blue-600', label: '納期まで7日以内' },
  within30: { tone: 'quiet', level: 'ok',      rail: 'bg-slate-400',  text: 'text-blue-600', label: '納期まで30日以内' },
  later:    { tone: 'quiet', level: 'ok',      rail: 'bg-slate-200',  text: 'text-blue-600', label: '納期はまだ先' },
  noDue:    { tone: 'quiet', level: 'unknown', rail: 'bg-transparent border-l-2 border-dashed border-slate-400', text: 'text-slate-400', label: '納期が読めていません' },
};

// ⚠ 呼ぶ度に todayStartMsNow() を読む(domain に Date.now を入れない決まり通り、時刻は呼ぶ側が渡す)。
const dueVizOf = (lot) => DUE_VIZ[bucketOfDue(dueMsOfLot(lot), todayStartMsNow())] || DUE_VIZ.noDue;

export { todayStartMsNow, dueVizOf };
