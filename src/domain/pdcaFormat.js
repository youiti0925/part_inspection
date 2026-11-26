// 目的: 「分析・改善カード・成長 → 改善の数字の見せ方」 改善(PDCA)の秒・日時・指標の表示文字と状態の札、中央値・統計の集計
// 入力: 秒・日時・統計・指標の設定
// 出力: 表示用の文字・状態の札の定義・中央値と統計
// 呼ぶ人: src/App.jsx(改善カードの窓・成長画面・工程分析など)
// 触る外の物: なし(純粋な計算)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { pdcaKpiValue } from './goal/verdictEngine.js';

const medianOf = (arr) => { if (!arr || !arr.length) return 0; const s = [...arr].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };

// 五数要約(四分位は標本6未満ではnull=少数で不安定なため出さない。IE/Six Sigmaの定石)
const statsOf = (values) => {
  const ds = [...(values || [])].filter(v => v > 0).sort((a, b) => a - b); const n = ds.length;
  if (!n) return { n: 0, min: 0, max: 0, median: 0, mean: 0, q1: null, q3: null };
  const mean = ds.reduce((a, b) => a + b, 0) / n;
  const q = (p) => { const idx = (n - 1) * p, lo = Math.floor(idx), hi = Math.ceil(idx); return lo === hi ? ds[lo] : Math.round(ds[lo] + (ds[hi] - ds[lo]) * (idx - lo)); };
  return { n, min: ds[0], max: ds[n - 1], median: medianOf(ds), mean: Math.round(mean), q1: n >= 6 ? q(0.25) : null, q3: n >= 6 ? q(0.75) : null };
};

// =============================================================================
//  改善PDCA (改善カルテ) — 問題発見→計画→実施→自動 before/after 効果測定→定着/再計画/差戻し
//  記録は消さずアーカイブに残し、エビデンス(統計・期間窓・対策内容・監査ログ)を詳細に保持する。
// =============================================================================
const PDCA_STATUS_META = {
  plan: { label: '計画', col: '計画', color: 'bg-slate-100 text-slate-700 border-slate-300', dot: 'bg-slate-400' },
  doing: { label: '実施中', col: '実施中', color: 'bg-blue-100 text-blue-700 border-blue-300', dot: 'bg-blue-500' },
  measuring: { label: '効果測定中', col: '効果測定中', color: 'bg-amber-100 text-amber-700 border-amber-300', dot: 'bg-amber-500' },
  effective: { label: '効果あり(定着)', col: '完了', color: 'bg-emerald-100 text-emerald-700 border-emerald-300', dot: 'bg-emerald-500' },
  noeffect: { label: '効果なし', col: '完了', color: 'bg-slate-200 text-slate-600 border-slate-400', dot: 'bg-slate-500' },
  worse: { label: '悪化', col: '完了', color: 'bg-rose-100 text-rose-700 border-rose-300', dot: 'bg-rose-500' },
  rolledback: { label: '差し戻し', col: '完了', color: 'bg-purple-100 text-purple-700 border-purple-300', dot: 'bg-purple-500' },
};

const pdcaFmtSec = (s) => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const pdcaFmtDate = (ts) => { if (!ts) return '—'; const d = new Date(ts); return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`; };

const pdcaFmtDateTime = (ts) => { if (!ts) return '—'; const d = new Date(ts); return `${pdcaFmtDate(ts)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

const pdcaKpiDisplay = (stat, kpi) => {
  const v = pdcaKpiValue(stat, kpi);
  if (v == null) return '—';
  if (kpi === 'achievement') return `${v}%`;
  if (kpi === 'defectRate') return `${v}件`;
  return pdcaFmtSec(v); // time / sigma は秒
};

export { medianOf, statsOf, PDCA_STATUS_META, pdcaFmtSec, pdcaFmtDate, pdcaFmtDateTime, pdcaKpiDisplay };
