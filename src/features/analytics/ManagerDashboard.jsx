// 目的: 「分析 → 管理者ダッシュボード」 ロット・設定・軽微不良の報告から、管理者が1画面で見る数字と札を並べる
// 入力: props(lots・settings・minorReports)
// 出力: 画面(JSX)
// 呼ぶ人: src/App.jsx(AnalysisView の管理者ダッシュボードの小タブ)
// 触る外の物: なし(計算と表示だけ。保存も通信もしない)
// 確かめ方: npm test・node scripts/verify-move-proof.mjs --only src/features/analytics/ManagerDashboard.jsx
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useMemo } from 'react';
import { collectQualityRows, filterQuality, sourceNote } from '../../domain/qualitySources.js';

// =============================================================================
//  管理者ダッシュボード — 当月KPI(完了台数/不良率/納期遵守率/平均リードタイム/軽微不良)
//  ＋前月比＋12ヶ月トレンド＋品目別トップ。すべて読み取り集計(書き込み無し)。
// =============================================================================
// ⚠台帳(minor_reports)を prop で受け取る(台帳ができるまでは空)。
const ManagerDashboard = ({ lots = [], settings = {}, minorReports = [] }) => {
  // 3ソース(検査中 interruptions / NG判定 task.ngReason / 台帳 minor_reports)を1本に合流。
  // ⚠数える場所は domain/qualitySources.js の1か所だけ。ここで数え直さない。
  const _q = useMemo(() => collectQualityRows({ lots, ledger: minorReports }), [lots, minorReports]);
  const toMs = (raw) => { if (raw == null) return null; if (typeof raw === 'number') return raw; if (raw.seconds) return raw.seconds * 1000; const t = new Date(raw).getTime(); return isNaN(t) ? null : t; };
  const now = new Date();
  const compMs = (l) => toMs(l.completedAt) || toMs(l.updatedAt);
  const isCompleted = (l) => l.status === 'completed' || l.location === 'completed';
  const monthRange = (off) => [new Date(now.getFullYear(), now.getMonth() + off, 1).getTime(), new Date(now.getFullYear(), now.getMonth() + off + 1, 1).getTime()];

  const calcMonth = (off) => {
    const [s, e] = monthRange(off);
    const comp = (lots || []).filter(l => { if (!isCompleted(l)) return false; const m = compMs(l); return m != null && m >= s && m < e; });
    const units = comp.reduce((a, l) => a + (l.quantity || 1), 0);
    let defectLots = 0, defectTotal = 0, onTime = 0, withDue = 0, leadSum = 0, leadN = 0;
    const byModel = {}, defByModel = {};
    comp.forEach(l => {
      const defs = (l.interruptions || []).filter(i => i.type === 'defect');
      if (defs.length) defectLots++;
      defectTotal += defs.length;
      const m = l.model || '不明';
      byModel[m] = (byModel[m] || 0) + (l.quantity || 1);
      if (defs.length) defByModel[m] = (defByModel[m] || 0) + defs.length;
      const cm = compMs(l);
      if (l.dueDate) { withDue++; const dd = new Date(l.dueDate + 'T23:59:59').getTime(); if (cm != null && !isNaN(dd) && cm <= dd) onTime++; }
      const em = toMs(l.entryAt) || toMs(l.createdAt);
      if (em && cm && cm >= em) { leadSum += (cm - em) / 86400000; leadN++; }
    });
    // 軽微不良・気づき = 3ソース。⚠サンプル(台帳 sample:true)は数えない=作り物を管理指標に混ぜない。
    const minorAll = filterQuality(_q.rows, { kinds: ['complaint', 'improvement'], from: s, to: e, includeSample: true });
    const minorRows = minorAll.filter(r => !r.sample);
    const minor = minorRows.length;
    // ⚠数が変わったことを黙らせない。出所の内訳を画面に出すための一行。
    const minorNote = sourceNote(minorRows, { mergedNg: _q.mergedNg, excludedSample: minorAll.length - minorRows.length });
    // 台帳の不良はロットに紐づかないため不良率の分母には入れない。件数だけ別に数えて注記に出す。
    const ledgerDefects = filterQuality(_q.rows, { kinds: ['defect'], from: s, to: e }).filter(r => r.src === 'ledger').length;
    return { lots: comp.length, units, defectLots, defectTotal, defectRate: comp.length ? (defectLots / comp.length * 100) : 0, onTime, withDue, dueRate: withDue ? (onTime / withDue * 100) : null, lead: leadN ? (leadSum / leadN) : null, minor, minorNote, ledgerDefects, byModel, defByModel };
  };
  const cur = calcMonth(0), prev = calcMonth(-1);
  const trend = []; for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); const mm = calcMonth(-i); trend.push({ label: `${d.getMonth() + 1}月`, units: mm.units, defectRate: mm.defectRate }); }
  const maxUnits = Math.max(1, ...trend.map(t => t.units));
  const topModels = Object.entries(cur.byModel).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topDef = Object.entries(cur.defByModel).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // 前月比表示 (good = 良い方向。dir: 'up' なら増加が良い, 'down' なら減少が良い)
  const Delta = ({ now: n, prev: p, dir, suffix = '' }) => {
    if (n == null || p == null) return <span className="text-xs text-slate-400">前月比 —</span>;
    const diff = n - p; if (Math.abs(diff) < 0.05) return <span className="text-xs text-slate-400">前月比 ±0</span>;
    const good = dir === 'up' ? diff > 0 : diff < 0;
    return <span className={`text-xs font-bold ${good ? 'text-emerald-600' : 'text-rose-600'}`}>{diff > 0 ? '▲' : '▼'} {Math.abs(diff).toFixed(1)}{suffix} 前月比</span>;
  };
  const Card = ({ label, value, unit, sub, delta, color = 'text-slate-800' }) => (
    <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-sm flex flex-col">
      <div className="text-xs font-bold text-slate-500">{label}</div>
      <div className="flex items-baseline gap-1 mt-0.5"><span className={`text-2xl font-black ${color}`}>{value}</span><span className="text-xs text-slate-400">{unit}</span></div>
      {sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}
      <div className="mt-1">{delta}</div>
    </div>
  );

  return (
    <div className="h-full overflow-auto p-1 space-y-3">
      <div className="text-sm font-bold text-slate-600">{now.getFullYear()}年{now.getMonth() + 1}月 サマリー <span className="text-xs text-slate-400 font-normal">（管理者向けKPI・前月比）</span></div>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
        <Card label="完了台数" value={cur.units} unit="台" sub={`完了 ${cur.lots} ロット`} color="text-blue-700" delta={<Delta now={cur.units} prev={prev.units} dir="up" suffix="台" />} />
        <Card label="不良率(ロット)" value={cur.defectRate.toFixed(1)} unit="%" sub={`不良 ${cur.defectLots}/${cur.lots} ロット`} color="text-rose-600" delta={<Delta now={cur.defectRate} prev={prev.defectRate} dir="down" suffix="%" />} />
        <Card label="納期遵守率" value={cur.dueRate == null ? '—' : cur.dueRate.toFixed(1)} unit="%" sub={cur.withDue ? `${cur.onTime}/${cur.withDue} 件 期日内` : '納期設定なし'} color="text-emerald-700" delta={<Delta now={cur.dueRate} prev={prev.dueRate} dir="up" suffix="%" />} />
        <Card label="平均リードタイム" value={cur.lead == null ? '—' : cur.lead.toFixed(1)} unit="日" sub="入荷→完了" color="text-indigo-700" delta={<Delta now={cur.lead} prev={prev.lead} dir="down" suffix="日" />} />
        <Card label="軽微不良・気づき" value={cur.minor} unit="件" sub="当月の報告" color="text-purple-700" delta={<Delta now={cur.minor} prev={prev.minor} dir="down" suffix="件" />} />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-3">
        <div className="text-xs font-bold text-slate-500 mb-2">完了台数 12ヶ月トレンド（棒）＋不良率(%)</div>
        <div className="flex items-end gap-1 h-28">
          {trend.map((t, i) => (
            <div key={i} className="flex-1 flex flex-col items-center justify-end gap-0.5" title={`${t.label}: ${t.units}台 / 不良率${t.defectRate.toFixed(1)}%`}>
              <span className="text-xs text-rose-500 font-bold">{t.defectRate > 0 ? t.defectRate.toFixed(0) + '%' : ''}</span>
              <div className="w-full bg-blue-500 rounded-t" style={{ height: `${Math.max(2, (t.units / maxUnits) * 90)}px` }} />
              <span className="text-xs text-slate-500">{t.label}</span>
              <span className="text-xs text-slate-400">{t.units}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-xs font-bold text-slate-500 mb-2">当月 品目別 完了台数 (上位5)</div>
          {topModels.length === 0 ? <div className="text-xs text-slate-400 py-3 text-center">データなし</div> : topModels.map(([m, c]) => (
            <div key={m} className="flex items-center gap-2 mb-1"><span className="text-xs font-mono w-32 truncate" title={m}>{m}</span><div className="flex-1 bg-slate-100 rounded h-3"><div className="bg-blue-500 h-3 rounded" style={{ width: `${(c / topModels[0][1]) * 100}%` }} /></div><span className="text-xs font-bold w-12 text-right">{c}台</span></div>
          ))}
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-xs font-bold text-slate-500 mb-2">当月 品目別 不良件数 (上位5)</div>
          {topDef.length === 0 ? <div className="text-xs text-emerald-600 py-3 text-center">当月の不良なし 👍</div> : topDef.map(([m, c]) => (
            <div key={m} className="flex items-center gap-2 mb-1"><span className="text-xs font-mono w-32 truncate" title={m}>{m}</span><div className="flex-1 bg-slate-100 rounded h-3"><div className="bg-rose-500 h-3 rounded" style={{ width: `${(c / topDef[0][1]) * 100}%` }} /></div><span className="text-xs font-bold w-12 text-right">{c}件</span></div>
          ))}
        </div>
      </div>
      <div className="text-xs text-slate-400">※ 完了=ステータス完了のロット。不良率=不良が出た完了ロット数÷完了ロット数。納期遵守=完了日が納期以内。リードタイム=入荷→完了の日数平均。</div>
      {/* ⚠数が変わったことを黙らせない。どの出所を何件数えたかを必ず画面に出す */}
      <div className="fi-tap-text text-slate-500">※ 軽微不良・気づき {cur.minorNote}</div>
      {cur.ledgerDefects > 0 && <div className="fi-tap-text text-slate-500">※ 台帳に登録された不良 {cur.ledgerDefects}件は、ロットに紐づかないため上の不良率・品目コード別不良件数には入っていません。</div>}
    </div>
  );
};

export { ManagerDashboard };
