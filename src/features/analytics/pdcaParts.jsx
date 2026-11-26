// 目的: 「分析 → 改善カード・成長・工程分析 → 判定の札・推移の小グラフ・分布の点図」 分析の中の複数の画面が共有する小さな図の部品
// 入力: 判定(v)・ロット・型式・工程・目標・実績の値(読むだけ)
// 出力: 描いた札・小グラフ・点図(書き込み無し)
// 呼ぶ人: src/features/analytics/ImprovementCardModal.jsx・src/App.jsx(改善カード一覧・成長・工程分析)
// 触る外の物: なし(props だけで描く)
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析→改善カード・成長
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useMemo } from 'react';
import { pdcaKpiValue } from '../../domain/goal/verdictEngine.js';
import { measureWindow } from '../../domain/measureWindow.js';
import { pdcaFmtSec, pdcaFmtDate, statsOf } from '../../domain/pdcaFormat.js';

const PdcaVerdictBadge = ({ v }) => {
  if (!v) return null;
  const m = { improved: ['▲ 改善', 'bg-emerald-500'], worse: ['▼ 悪化', 'bg-rose-500'], flat: ['— 横ばい', 'bg-slate-400'], insufficient: ['⏳ 測定中', 'bg-amber-400'] }[v.result] || ['—', 'bg-slate-400'];
  const showPct = v.deltaPct != null && (v.result === 'improved' || v.result === 'worse');
  return <span className={`px-2 py-0.5 rounded text-white text-xs font-bold ${m[1]}`}>{m[0]}{showPct ? ` ${v.deltaPct > 0 ? '+' : ''}${v.deltaPct}%` : ''}</span>;
};

// 改善カルテ 月次推移ミニグラフ: 主指標の月次値を棒で描き、対策実施月を境に色分け(実施前=灰/実施後=緑)
const PdcaMiniTrend = ({ lots, model, stepKey, templateId = '', kpi, customTargetTimes, modelGroups, actionDate, months = 6, traineeMode = 'exclude', workerName = null, caption = null }) => {
  const data = useMemo(() => {
    const out = []; const now = new Date();
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const start = d.getTime();
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1).getTime() - 1;
      const stat = measureWindow(lots, { model, stepKey, templateId: templateId || undefined, customTargetTimes, modelGroups, startMs: start, endMs: end, traineeMode, workerName });
      out.push({ label: `${d.getMonth() + 1}月`, monthStart: start, val: pdcaKpiValue(stat, kpi), n: stat.n });
    }
    return out;
  }, [lots, model, stepKey, templateId, kpi, customTargetTimes, modelGroups, months, traineeMode, workerName]);
  const vals = data.filter(x => x.val != null).map(x => x.val);
  if (vals.length === 0) return <div className="fi-tap-text text-slate-400 py-2">推移データなし</div>;
  const max = Math.max(...vals, 1);
  const actMonthStart = actionDate ? new Date(new Date(actionDate).getFullYear(), new Date(actionDate).getMonth(), 1).getTime() : null;
  const fmtV = (v) => v == null ? '' : (kpi === 'achievement' ? `${Math.round(v)}%` : (kpi === 'defectRate' ? `${v}` : pdcaFmtSec(v)));
  return (
    <div>
      <div className="flex items-end gap-1 h-24">
        {data.map((x, i) => {
          const isAfter = actMonthStart != null && x.monthStart >= actMonthStart;
          const h = x.val != null ? Math.max(4, (x.val / max) * 72) : 0;
          return (
            <div key={i} className="flex-1 flex flex-col items-center justify-end" title={`${x.label} n=${x.n}台`}>
              <div className="fi-tap-text text-slate-500 leading-none mb-0.5">{fmtV(x.val)}</div>
              <div className={`w-full rounded-t ${x.val == null ? 'bg-slate-100' : isAfter ? 'bg-emerald-400' : 'bg-slate-300'}`} style={{ height: `${h}px` }} />
              <div className={`fi-tap-text leading-tight mt-0.5 ${isAfter ? 'text-emerald-600 font-bold' : 'text-slate-500'}`}>{x.label}</div>
            </div>
          );
        })}
      </div>
      <div className="fi-tap-text text-slate-400 mt-1 flex items-center gap-2">{caption || (<><span className="inline-flex items-center gap-1"><span className="w-2 h-2 bg-slate-300 rounded-sm" />実施前</span><span className="inline-flex items-center gap-1"><span className="w-2 h-2 bg-emerald-400 rounded-sm" />実施後</span>{actionDate ? `・対策実施: ${pdcaFmtDate(actionDate)}` : '・未実施'}</>)}</div>
    </div>
  );
};

const StripPlot = ({ values = [], target = 0 }) => {
  const ds = (values || []).filter(v => v > 0);
  const st = statsOf(ds);
  const fmt = pdcaFmtSec;
  if (!ds.length) return <div className="text-xs text-slate-400 py-2">データなし</div>;
  const W = 520, H = 86, padL = 12, padR = 12, baseY = 54;
  let lo = Math.min(st.min, target > 0 ? target : st.min);
  let hi = Math.max(st.max, target > 0 ? target : st.max);
  const span0 = hi - lo || 1; lo -= span0 * 0.1; hi += span0 * 0.1; if (hi <= lo) hi = lo + 1;
  const x = (v) => padL + (v - lo) / (hi - lo) * (W - padL - padR);
  const binW = (hi - lo) / 48; const stk = {};
  const pts = ds.map(v => { const key = Math.round((v - lo) / binW); const s = (stk[key] = (stk[key] || 0)); stk[key]++; return { v, cx: x(v), stack: s }; });
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: 130 }} preserveAspectRatio="xMidYMid meet">
        <line x1={padL} y1={baseY} x2={W - padR} y2={baseY} stroke="#cbd5e1" strokeWidth="1" />
        {st.q1 != null && st.q3 != null && (
          <g><rect x={x(st.q1)} y={baseY - 11} width={Math.max(1, x(st.q3) - x(st.q1))} height="22" fill="#3b82f6" opacity="0.12" />
            <text x={(x(st.q1) + x(st.q3)) / 2} y={baseY - 14} fontSize="8" fill="#64748b" textAnchor="middle">多くの台がこの幅</text></g>
        )}
        {target > 0 && (
          <g><line x1={x(target)} y1="12" x2={x(target)} y2={baseY + 6} stroke="#e11d48" strokeWidth="1.5" strokeDasharray="3 3" />
            <text x={x(target)} y="10" fontSize="9" fill="#e11d48" textAnchor="middle" fontWeight="bold">目標 {fmt(target)}</text></g>
        )}
        {pts.map((p, i) => { const over = target > 0 && p.v > target; return <circle key={i} cx={p.cx} cy={baseY - p.stack * 8} r="4" fill={over ? '#e11d48' : '#2563eb'} opacity="0.85" />; })}
        <line x1={x(st.median)} y1={baseY - 20} x2={x(st.median)} y2={baseY + 6} stroke="#0f172a" strokeWidth="3" />
        <text x={Math.min(W - 30, Math.max(30, x(st.median)))} y={H - 4} fontSize="10" fill="#0f172a" textAnchor="middle" fontWeight="bold">真ん中 {fmt(st.median)}</text>
        <text x={x(st.min)} y={baseY + 18} fontSize="8" fill="#94a3b8" textAnchor="middle">{fmt(st.min)}</text>
        <text x={x(st.max)} y={baseY + 18} fontSize="8" fill="#94a3b8" textAnchor="middle">{fmt(st.max)}</text>
      </svg>
      <div className="text-xs text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
        <span><span className="text-blue-600">●</span> 各台の実測（{ds.length}台）</span>
        <span><b className="text-slate-700">┃</b> 真ん中の台</span>
        {st.q1 != null && <span>薄い帯＝多くの台がこの範囲</span>}
        {target > 0 && <span className="text-rose-500">┊目標／赤点＝目標より遅い台</span>}
      </div>
      <div className="text-xs text-slate-500 mt-1 font-mono break-words">実測{ds.length}台: {[...ds].sort((a, b) => a - b).map(fmt).join('、 ')}</div>
    </div>
  );
};

export { PdcaVerdictBadge, PdcaMiniTrend, StripPlot };
