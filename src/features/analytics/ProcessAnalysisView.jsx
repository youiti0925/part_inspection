// 目的: 「分析 → 工程分析」 品目・工程ごとの実績の分布と目標を見て、外れ値の直しや改善カルテへの橋渡しをする画面(外れ値の直しの小窓 RawFixModal を同居)
// 入力: props(lots・settings・workers・templates・customTargetTimes・modelGroups・observationPlans・improvements・saveData・deleteData・currentUserName・onGoToPdca)
// 出力: 画面(品目・工程の選択・分布・外れ値の直し・改善カルテの作成)。保存・削除は saveData・deleteData 経由
// 呼ぶ人: src/App.jsx の AnalysisView(分析の「工程分析」のモード)
// 触る外の物: 実績の直し・改善カルテの保存(props の関数経由)。上限の確かめは improvementCap.js・データが無い時の案内は EmptyDataHint.jsx
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析→工程分析(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useMemo } from 'react';
import { BarChart3, Printer, FileSpreadsheet, ClipboardList, Eye } from 'lucide-react';
import { settleSaveBriefly, mayCloseAfterSave, SAVE_REFUSED_MESSAGE } from '../../domain/settleSave.js';
import { loadExcelJS } from '../../platform/excelJsLoader.js';
import { targetTimeStepKey } from '../../domain/measureWindow.js';
import { findObsPlan, stepObsPlan, findObsPlanModel } from '../../domain/obsPlan.js';
import { medianOf, pdcaFmtSec, pdcaFmtDate } from '../../domain/pdcaFormat.js';
import { ObservationPlanEditor, ObsHelpModal } from './ObservationPlanEditor.jsx';
import { StripPlot } from './pdcaParts.jsx';
import { stepBreakdown, obsElementStats, processRawSamples, makeImprovementCard } from './processAnalysisCalc.js';
import { svgPareto, svgStrip, svgTrend, svgBars, svgElement, svgToPng } from './svgCharts.js';
import { improvementCapOk } from './improvementCap.js';
import { EmptyDataHint } from './EmptyDataHint.jsx';

// 生データ修正モーダル: 1台の実測値を 分:秒 で直す(目標で埋めるクイックも)。
const RawFixModal = ({ sample, target, fmt, onSave, onClose }) => {
  const init = sample?.value || 0;
  const [mm, setMm] = useState(Math.floor(init / 60));
  const [ss, setSs] = useState(init % 60);
  const total = (parseInt(mm) || 0) * 60 + (parseInt(ss) || 0);
  return (
    <div className="fixed inset-0 z-[210] bg-black/50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full max-w-xs rounded-2xl shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="bg-amber-500 text-white px-4 py-3 font-bold flex items-center gap-2">🔧 実測値を修正</div>
        <div className="p-4 space-y-3">
          <div className="text-xs text-slate-500">指図 {sample.workOrder} ／ {sample.unitIdx + 1}{sample.isLot ? '回目' : '台目'}<br />現在: <b className="font-mono text-slate-700">{fmt(sample.value)}</b></div>
          <div className="flex items-center justify-center gap-2">
            <input type="number" value={mm} onChange={e => setMm(e.target.value)} className="w-16 border rounded p-2 text-center text-lg font-mono" /><span className="text-sm">分</span>
            <input type="number" value={ss} onChange={e => setSs(e.target.value)} className="w-16 border rounded p-2 text-center text-lg font-mono" /><span className="text-sm">秒</span>
          </div>
          <div className="text-center text-sm text-slate-600">= <b className="font-mono">{fmt(total)}</b></div>
          {target > 0 && <button onClick={() => { setMm(Math.floor(target / 60)); setSs(target % 60); }} className="w-full text-xs py-1.5 rounded border border-blue-200 bg-blue-50 text-blue-700 font-bold">目標（{fmt(target)}）で埋める</button>}
        </div>
        <div className="px-4 py-3 border-t flex gap-2">
          <button onClick={onClose} className="flex-1 py-2 rounded border border-slate-300 text-slate-600 font-bold text-sm">キャンセル</button>
          <button onClick={() => onSave(total)} className="flex-1 py-2 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm">保存</button>
        </div>
      </div>
    </div>
  );
};

const ProcessAnalysisView = ({ lots = [], settings = {}, workers = [], templates = [], customTargetTimes = {}, modelGroups = [], observationPlans = [], improvements = [], saveData = null, deleteData = null, currentUserName = '', onGoToPdca = null }) => {
  const completed = useMemo(() => (lots || []).filter(l => l.status === 'completed' || l.location === 'completed'), [lots]);
  const models = useMemo(() => [...new Set(completed.map(l => l.model))].filter(Boolean).sort(), [completed]);
  const [model, setModel] = useState('');
  useEffect(() => { if ((!model || !models.includes(model)) && models.length) setModel(models[0]); }, [models]); // eslint-disable-line
  const tplOptions = useMemo(() => {
    const ids = [...new Set(completed.filter(l => l.model === model).map(l => l.templateId))].filter(Boolean);
    return ids.map(id => ({ id, name: templates.find(t => t.id === id)?.name || id }));
  }, [completed, model, templates]);
  const [templateId, setTemplateId] = useState('');
  // 品目コードを選んだら、その品目コードの最初のテンプレを既定で選ぶ=「じっと見る」「要素別の内訳」が最初から出る(全テンプレだと隠れていた)。
  useEffect(() => { setTemplateId(tplOptions[0]?.id || ''); }, [model]); // eslint-disable-line
  const [obsEditor, setObsEditor] = useState(false);
  const [obsHelp, setObsHelp] = useState(false);
  const nowMs = Date.now();
  const bd = useMemo(() => stepBreakdown(lots, { model, templateId: templateId || undefined, startMs: nowMs - 365 * 86400000, endMs: nowMs, customTargetTimes, modelGroups }), [lots, model, templateId, customTargetTimes, modelGroups]);
  const [selKey, setSelKey] = useState('');
  useEffect(() => { setSelKey(bd.rows[0]?.stepKey || ''); }, [model, templateId, bd.rows.length]); // eslint-disable-line
  const sel = bd.rows.find(r => r.stepKey === selKey) || bd.rows[0] || null;
  const fmt = pdcaFmtSec;
  const hrs = (s) => s >= 3600 ? `${(s / 3600).toFixed(1)}時間` : `${Math.round(s / 60)}分`;
  const maxStepTotal = Math.max(1, ...bd.rows.map(r => r.totalSec));
  const trend = useMemo(() => {
    if (!sel) return [];
    return Object.keys(sel.monthly).sort().slice(-8).map(ym => ({ ym, label: `${parseInt(ym.slice(5))}月`, median: medianOf(sel.monthly[ym]), n: sel.monthly[ym].length }));
  }, [sel]);
  const maxTrend = Math.max(1, ...trend.map(t => t.median));
  const workerRows = useMemo(() => sel ? Object.entries(sel.workers).map(([w, ds]) => ({ name: (workers.find(x => x.id === w)?.name) || w, median: medianOf(ds), n: ds.length })).filter(x => x.n >= 1).sort((a, b) => a.median - b.median) : [], [sel, workers]);
  const maxWorker = Math.max(1, ...workerRows.map(w => w.median));
  // じっと見るモード: 観測プラン解決を1関数に集約=画面/PDF/Excel で同じプラン(=同じ要素ラベル・出る出ない)になる(監査是正)。
  //   作業/集計が記録に使う findObsPlan(有効&品目コード専用優先) を最優先、無ければ無効/空プランも編集できるよう「品目コード専用→全品目コード」で決定的にフォールバック。
  const resolveObsPlan = (stepKey) => {
    if (!templateId || !stepKey) return null;
    // 品目コード専用の旧プランがあれば最優先(step直付けの全品目コードに黙殺されないように)
    const _modelPlan = findObsPlanModel(observationPlans, templateId, stepKey, model);
    if (_modelPlan) return _modelPlan;
    // テンプレ工程に常設した要素(step.observationElements)を次に優先(記録/表示を一致させる)
    const _stepObj = (((templates || []).find(t => t.id === templateId) || {}).steps || []).find(s => targetTimeStepKey(s) === stepKey);
    const _sp = stepObsPlan(_stepObj);
    if (_sp) return _sp.enabled === false ? null : _sp;
    const live = findObsPlan(observationPlans, templateId, stepKey, model);
    if (live) return live;
    const ps = (observationPlans || []).filter(p => p.templateId === templateId && p.stepKey === stepKey);
    return ps.find(p => p.model && p.model === model) || ps.find(p => !p.model) || null;
  };
  const planForSel = useMemo(() => sel ? resolveObsPlan(sel.stepKey) : null, [observationPlans, templateId, sel, model, templates]);
  const elStats = useMemo(() => (sel && templateId) ? obsElementStats(lots, { model, templateId, stepKey: sel.stepKey, plan: planForSel }) : null, [lots, model, templateId, sel, planForSel]);
  const cvBadge = (cv) => cv < 0.3 ? ['安定', 'bg-emerald-100 text-emerald-700'] : (cv < 0.5 ? ['ややバラつき', 'bg-amber-100 text-amber-700'] : ['バラつき大', 'bg-rose-100 text-rose-700']);
  // 見ながら計画: この工程を改善カルテ(計画)にして改善PDCAへ。進行中カルテがあればそれを案内。
  const cardedKeys = useMemo(() => new Set((improvements || []).filter(c => !['effective', 'noeffect', 'worse', 'rolledback'].includes(c.status)).map(c => `${c.model}||${c.stepKey}`)), [improvements]);
  const selCarded = sel ? cardedKeys.has(`${model}||${sel.stepKey}`) : false;
  const makeCard = () => {
    // 連打の重複起票を本体でもガード(UIボタン差し替えはonSnapshot反映までラグがあるため)。category は行が持つ正しい値を使う(_含み対策)。
    if (!sel || !saveData || cardedKeys.has(`${model}||${sel.stepKey}`)) return;
    if (!improvementCapOk(improvements, settings)) return; // 🚦 P148
    const card = makeImprovementCard(lots, { model, stepKey: sel.stepKey, stepTitle: sel.stepTitle, category: sel.category || '', source: { kind: 'process-analysis', label: '工程分析から' }, customTargetTimes, modelGroups, currentUserName, nowMs });
    // 問題文は凍結baseline(=PDCAの証拠表と同じ値)から組み立て、ユーザーが見た数字と保存値を一致させる(監査是正)。年間合計は直近1年の参考値。
    const b = card.baseline || {};
    card.problem = `${sel.stepTitle}: 中央値${fmt(b.median || 0)}（直近90日・${b.n || 0}台）${b.avgTarget > 0 ? ` / 目標${fmt(b.avgTarget)}（${(b.median || 0) > b.avgTarget ? fmt((b.median || 0) - b.avgTarget) + '遅い' : '目標内'}）` : '（目標未設定）'}、バラつきCV${Math.round((b.cv || 0) * 100)}%。参考: 直近1年の年間合計 ${hrs(sel.totalSec)}。`;
    saveData('improvements', card.id, card);
    if (onGoToPdca) onGoToPdca();
  };
  // === 修正モード: 選択工程の生データ(各指図の各台)を一覧→異常を直す ===
  const [fixMode, setFixMode] = useState(false);
  const [fixEdit, setFixEdit] = useState(null); // { sample } 編集対象
  const rawSamples = useMemo(() => (fixMode && sel) ? processRawSamples(lots, { model, templateId: templateId || undefined, stepKey: sel.stepKey }) : [], [fixMode, sel, lots, model, templateId]);
  // 異常判定(ヒント): 0秒/5秒未満/4時間超 = 物理的に怪しい(赤)。中央値から大きく外れる(>2σ かつ ±50%超) = 統計的外れ値(黄)。
  const sampleFlag = (v) => {
    if (v <= 0 || v < 5 || v > 14400) return 'bad';
    if (sel && sel.median > 0) { const dev = Math.abs(v - sel.median); if ((sel.sigma > 0 && dev > 2 * sel.sigma) && (v > sel.median * 1.5 || v < sel.median * 0.5)) return 'warn'; }
    return '';
  };
  const saveFix = async (newSec) => {
    if (!fixEdit || !saveData) return;
    const v = Math.max(0, Math.round(newSec));
    // 修正ツールが異常値を再投入しないよう確認(0=集計から消える / 4時間超=外れ値のまま)。
    if ((v <= 0 || v > 14400) && !confirm(v <= 0 ? '0秒は集計から除外され、グラフから消えます。このまま保存しますか？' : '4時間を超える値は異常値（外れ値）のままになります。このまま保存しますか？')) return;
    const lot = (lots || []).find(l => l.id === fixEdit.sample.lotId); if (!lot) { setFixEdit(null); return; }
    const tk = fixEdit.sample.taskKey; const cur = (lot.tasks || {})[tk]; if (!cur) { setFixEdit(null); return; }
    // 手編集で壁時計の連続ラップ前提が崩れるため、じっと見るの内訳(elementDurations/elementMarks)は破棄して
    // 内訳対象外にする(「歪むなら内訳を出さない」設計と整合)。残すと Σ要素=工程時間 の整合が崩れる。
    const { elementDurations, elementMarks, ...keep } = cur;
    const fst = Number(keep.firstStartTime) || Number(keep.startTime) || null;
    const tasks = { ...(lot.tasks || {}), [tk]: { ...keep, duration: v, manualTime: true, ...(fst ? { firstStartTime: fst, endTime: fst + v * 1000, startTime: null } : {}) } };
    // 🚨作業の記録(tasks)の保存を投げっぱなしにしたまま窓を閉じない(2026-08-31)。
    //   拒否されたら開けたまま=もう一度保存できる(2026-08-17 の「閉じた瞬間に消える」を防ぐ)。
    const r = await settleSaveBriefly(saveData('lots', lot.id, { tasks }));
    if (!mayCloseAfterSave(r)) { alert(SAVE_REFUSED_MESSAGE); return; }
    setFixEdit(null);
  };

  // === レポート出力(A4 PDF コンパクト/詳細 + Excel) ===
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtS = pdcaFmtSec;
  const repTitle = `工程分析レポート ― ${model}${templateId ? ' / ' + (tplOptions.find(t => t.id === templateId)?.name || '') : ''}`;
  const repPeriod = `直近1年（〜${pdcaFmtDate(nowMs)}）`;
  const repKpi = () => {
    const withT = bd.rows.filter(r => r.target > 0);
    const within = withT.filter(r => r.median <= r.target).length;
    return { steps: bd.rows.length, sumMed: bd.rows.reduce((s, r) => s + r.median, 0), within, withT: withT.length, bottleneck: bd.rows[0]?.stepTitle || '—', topN: bd.rows[0]?.n || 0 };
  };
  const sigColor = (r) => r.target > 0 ? (r.median <= r.target ? '#16a34a' : (r.median <= r.target * 1.1 ? '#ca8a00' : '#dc2626')) : '#94a3b8';
  // 各工程の per-row 派生(推移/作業者/要素)。レポートで工程ごとのグラフを描くため。
  const trendOf = (monthly) => Object.keys(monthly || {}).sort().slice(-8).map(ym => ({ label: `${parseInt(ym.slice(5))}月`, median: medianOf(monthly[ym]), n: monthly[ym].length }));
  const workersOf = (wk) => Object.entries(wk || {}).map(([w, ds]) => ({ label: (workers.find(x => x.id === w)?.name) || w, value: medianOf(ds), n: ds.length })).filter(x => x.n >= 1).sort((a, b) => a.value - b.value);
  const elStatsOf = (stepKey) => templateId ? obsElementStats(lots, { model, templateId, stepKey, plan: resolveObsPlan(stepKey) }) : null;
  const printReport = (detailed) => {
    const k = repKpi();
    let body = `<h1>${esc(repTitle)}</h1><div class="meta">期間: ${esc(repPeriod)} ・ 完了台数(最多工程): ${k.topN}台 ・ 発行: ${esc(pdcaFmtDate(nowMs))}</div>`;
    body += `<div class="kg"><div class="k"><div class="v">${k.steps}</div><div class="l">工程数</div></div><div class="k"><div class="v">${fmtS(k.sumMed)}</div><div class="l">1台の合計(中央値)</div></div><div class="k"><div class="v">${k.withT ? Math.round(k.within / k.withT * 100) + '%' : '—'}</div><div class="l">目標内の工程</div></div><div class="k"><div class="v" style="font-size:12px">${esc(k.bottleneck)}</div><div class="l">最大ボトルネック</div></div></div>`;
    // ★ 主役 = 工程別パレートのグラフ(実測値の羅列でなく、加工した1枚で「どこが時間の山か」)
    body += `<h2>工程別の時間 — どこが時間の山か（左の工程ほど直す効果が大きい）</h2><div class="chart">${svgPareto(bd.rows, { w: 780, h: 300 })}</div>`;
    body += `<table class="d"><thead><tr><th>順位</th><th>工程</th><th>台数</th><th>中央値</th><th>目標</th><th>目標比</th><th>年間合計</th><th>累積%</th></tr></thead><tbody>`;
    bd.rows.forEach((r, i) => { const ratio = r.target > 0 ? Math.round(r.median / r.target * 100) : null; body += `<tr><td class="c">${i + 1}</td><td>${esc(r.stepTitle)}</td><td class="c">${r.n}</td><td class="c">${fmtS(r.median)}</td><td class="c">${r.target > 0 ? fmtS(r.target) : '—'}</td><td class="c" style="color:${sigColor(r)};font-weight:bold">${ratio != null ? ratio + '%' : '—'}</td><td class="c">${(r.totalSec / 3600).toFixed(1)}h</td><td class="c">${r.cumPct}%</td></tr>`; });
    body += `</tbody></table>`;
    if (detailed) {
      // ★ 工程ごとの「中身」グラフ(ばらつき個別値プロット + 月別推移 + 作業者別 + 要素別内訳)
      body += `<h2>工程ごとの中身 — ばらつき・推移・作業者・要素</h2>`;
      bd.rows.forEach((r, i) => {
        const [cvl] = cvBadge(r.cv);
        const strip = svgStrip(r.durations, r.target, { w: 740, h: 124 });
        const tr = trendOf(r.monthly); const trendSvg = svgTrend(tr, r.target, { w: 360, h: 140 });
        const wb = workersOf(r.workers).length > 1 ? svgBars(workersOf(r.workers), { w: 360, color: '#0d9488', target: r.target }) : '';
        const es = elStatsOf(r.stepKey); const elem = (es && es.observedUnits > 0) ? svgElement(es.rows, { w: 740 }) : '';
        body += `<div class="proc"><div class="ph">${i + 1}. ${esc(r.stepTitle)} <span class="sub">${r.n}台 ・ 中央値${fmtS(r.median)} ・ σ${fmtS(r.sigma)} ・ CV${Math.round(r.cv * 100)}%（${cvl}）${r.target > 0 ? ' ・ 目標' + fmtS(r.target) + '（' + (r.median <= r.target ? '達成' : '超過') + '）' : ''}</span></div>`;
        body += `<div class="cl">ばらつき（1台ずつの実測・点が散る＝不安定）</div><div class="chart">${strip}</div>`;
        if (trendSvg || wb) body += `<div class="cc">${trendSvg ? `<div class="half"><div class="cl">月別の推移（中央値）</div>${trendSvg}</div>` : '<div class="half"></div>'}${wb ? `<div class="half"><div class="cl">作業者別（速い順）</div>${wb}</div>` : '<div class="half"></div>'}</div>`;
        if (elem) body += `<div class="cl">要素別の内訳（じっと見る・工程の中身の構成比）</div><div class="chart">${elem}</div>`;
        body += `</div>`;
      });
    }
    body += `<div class="n" style="margin-top:8px">読み方: パレート＝棒が年間合計時間（色は目標比 緑◯/黄やや超/赤超過）、折線が累積%。左ほど「時間の山」で直す効果が大。ばらつき＝点が1台ずつの実測、太線が真ん中、赤点線が目標。中央値＝真ん中の実績（外れ値に強い）。0秒は集計から除外。4時間超など極端な値は外れ値として点でも表示し計算にも含みます（画面の「生データ修正」で直せます）。</div>`;
    const css = `@page{size:A4 portrait;margin:12mm}body{font-family:'Yu Gothic','Hiragino Kaku Gothic ProN',sans-serif;color:#1e293b;font-size:11px}h1{font-size:17px;margin:0 0 4px}h2{font-size:13px;margin:13px 0 5px;border-bottom:2px solid #2563eb;padding-bottom:2px;break-after:avoid}.meta{color:#64748b;font-size:10px;margin-bottom:8px}.kg{display:flex;gap:8px;margin:8px 0}.k{flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:6px;text-align:center}.k .v{font-size:17px;font-weight:bold}.k .l{font-size:9px;color:#64748b}.chart{border:1px solid #e2e8f0;border-radius:6px;padding:3px;margin:3px 0 8px;background:#fff}.chart svg{width:100%;height:auto;display:block}.cc{display:flex;gap:8px}.half{flex:1;min-width:0}.cl{font-size:10px;color:#475569;font-weight:bold;margin:5px 0 1px}.proc{break-inside:avoid;border-top:1px solid #e2e8f0;padding-top:6px;margin-top:8px}.ph{font-size:12px;font-weight:bold;color:#1e3a8a}.ph .sub{font-size:9.5px;font-weight:normal;color:#64748b}table.d{width:100%;border-collapse:collapse;margin-bottom:6px}table.d th,table.d td{border:1px solid #cbd5e1;padding:3px 5px;font-size:10px}table.d th{background:#dbeafe}.c{text-align:center}.n{font-size:9.5px;color:#475569;background:#f8fafc;border-left:3px solid #cbd5e1;padding:4px 6px;margin:3px 0;break-inside:avoid}tr{break-inside:avoid}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`;
    const pw = window.open('', '_blank'); if (!pw) { alert('ポップアップを許可してください'); return; }
    pw.document.write(`<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${esc(repTitle)}</title><style>${css}</style></head><body>${body}<scr` + `ipt>window.onload=function(){setTimeout(function(){window.print();},500);}</scr` + `ipt></body></html>`);
    pw.document.close();
  };
  const [busyExcel, setBusyExcel] = useState(false);
  const exportExcel = async () => {
    setBusyExcel(true);
    try {
    const ExcelJS = await loadExcelJS(); const wb = new ExcelJS.Workbook();
    // ① グラフシート(主役) — SVGをPNG化して埋め込み。実測値の羅列でなく加工グラフ。
    const dimOf = (svg) => { const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg || ''); return m ? { w: +m[1], h: +m[2] } : { w: 720, h: 140 }; };
    const g = wb.addWorksheet('グラフ'); g.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1 };
    g.getColumn(1).width = 2;
    let gr = 0;
    const addTitle = (text, size = 12, color = 'FF1E3A8A') => { const r = g.getRow(gr + 1); r.getCell(2).value = text; r.getCell(2).font = { bold: true, size, color: { argb: color } }; gr += 2; };
    const placeImg = async (svg) => { if (!svg) return; const { w, h } = dimOf(svg); const png = await svgToPng(svg, w, h); if (!png) return; const b64 = png.split(',')[1]; if (!b64) return; const id = wb.addImage({ base64: b64, extension: 'png' }); g.addImage(id, { tl: { col: 1, row: gr }, ext: { width: w, height: h } }); gr += Math.ceil(h / 15) + 2; };
    addTitle(repTitle, 14, 'FF0F172A'); addTitle('工程別の時間（パレート）— どこが時間の山か', 12);
    await placeImg(svgPareto(bd.rows, { w: 760, h: 300 }));
    for (const r of bd.rows) {
      addTitle(`${r.stepTitle} — ${r.n}台 ・ 中央値${fmtS(r.median)} ・ CV${Math.round(r.cv * 100)}%${r.target > 0 ? ' ・ 目標' + fmtS(r.target) : ''}`, 11);
      await placeImg(svgStrip(r.durations, r.target, { w: 720, h: 124 }));
      const tr = trendOf(r.monthly); if (tr.length > 1) await placeImg(svgTrend(tr, r.target, { w: 540, h: 150 }));
      const wr = workersOf(r.workers); if (wr.length > 1) await placeImg(svgBars(wr, { w: 540, color: '#0d9488', target: r.target }));
      const es = elStatsOf(r.stepKey); if (es && es.observedUnits > 0) await placeImg(svgElement(es.rows, { w: 720 }));
    }
    // ② データシート(検算・加工用に残す)
    const s1 = wb.addWorksheet('工程別サマリー'); s1.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1 };
    s1.addRow([repTitle]); s1.addRow([`期間 ${repPeriod}`]); s1.addRow([]);
    const hr = s1.addRow(['順位', '工程', '台数', '平均(s)', '中央値(s)', 'σ(s)', 'CV%', '最小(s)', '最大(s)', '目標(s)', '目標比%', '年間合計(h)', '累積%']);
    hr.font = { bold: true, color: { argb: 'FFFFFFFF' } }; hr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
    bd.rows.forEach((r, i) => { const row = s1.addRow([i + 1, r.stepTitle, r.n, r.mean, r.median, r.sigma, Math.round(r.cv * 100), r.min, r.max, r.target || '', r.target > 0 ? Math.round(r.median / r.target * 100) : '', Math.round(r.totalSec / 3600 * 10) / 10, r.cumPct]); if (r.target > 0) { const c = row.getCell(11); c.font = { bold: true, color: { argb: r.median <= r.target ? 'FF16A34A' : (r.median <= r.target * 1.1 ? 'FFCA8A00' : 'FFDC2626') } }; } });
    [6, 24, 6, 9, 9, 7, 6, 8, 8, 8, 8, 11, 8].forEach((w, i) => { s1.getColumn(i + 1).width = w; });
    const s2 = wb.addWorksheet('各工程の実測値'); s2.addRow(['工程', '台ごとの実測秒(昇順)']); s2.getRow(1).font = { bold: true };
    bd.rows.forEach(r => { s2.addRow([r.stepTitle, [...r.durations].sort((a, b) => a - b).join(', ')]); });
    s2.getColumn(1).width = 24; s2.getColumn(2).width = 90;
    const buf = await wb.xlsx.writeBuffer(); const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `工程分析_${model}_${pdcaFmtDate(nowMs).replace(/\//g, '')}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) { console.error('Excel出力に失敗', e); alert('Excel出力に失敗しました'); } finally { setBusyExcel(false); }
  };

  return (
    <div className="space-y-3">
      {/* 選択
          🚨 2026-09-08: 「出力: / PDF(A4 1枚) / PDF(詳細) / Excel(グラフ入り)」だけの帯
            (本番実測 中身32%・高さ38px。w-full で2行目を丸ごと専有していた)を、
            すぐ上の見出しの行の **右端** へ入れて 帯を1本減らした。
            札の名前・順番・押した時の行き先(printReport(false)/printReport(true)/exportExcel)は1つも変えていない。
          ⚠ 品目コード・テンプレ と 出力: は 同じ ml-auto の入れ物に入れて **一緒に折り返す**。
            別々にすると、狭い時に片方だけ右へ残って真ん中が空く(設計 決まり1 の⚠)。
          ⚠ 見張り: src/domain/__tests__/ui-density-parts-q1.test.mjs Q2/Q4/Q5 */}
      <div data-band="proc-analysis-head" className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-sm text-blue-900"><BarChart3 className="w-5 h-5 text-blue-600 shrink-0" /><b>工程分析</b> — 取ったデータをそのまま見る（直近1年）</div>
        <div className="flex items-center gap-3 ml-auto flex-wrap justify-end">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-slate-500">品目コード</span>
            <select value={model} onChange={e => setModel(e.target.value)} className="border rounded px-2 py-1 text-sm min-w-[8rem]">{models.map(m => <option key={m} value={m}>{m}</option>)}</select>
            <span className="text-xs text-slate-500">テンプレ</span>
            <select value={templateId} onChange={e => setTemplateId(e.target.value)} className="border rounded px-2 py-1 text-sm">
              <option value="">全テンプレ</option>
              {tplOptions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          {bd.rows.length > 0 && (
            <div data-band="proc-export" className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-slate-500 mr-1">出力:</span>
              <button onClick={() => printReport(false)} className="px-2.5 py-1 text-xs font-bold rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 flex items-center gap-1"><Printer className="w-3.5 h-3.5" /> PDF(A4 1枚)</button>
              <button onClick={() => printReport(true)} className="px-2.5 py-1 text-xs font-bold rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 flex items-center gap-1"><Printer className="w-3.5 h-3.5" /> PDF(詳細)</button>
              <button onClick={exportExcel} disabled={busyExcel} className={`px-2.5 py-1 text-xs font-bold rounded border flex items-center gap-1 ${busyExcel ? 'border-slate-200 bg-slate-100 text-slate-400' : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}><FileSpreadsheet className="w-3.5 h-3.5" /> {busyExcel ? '生成中…' : 'Excel(グラフ入り)'}</button>
            </div>
          )}
        </div>
      </div>

      {bd.rows.length === 0 ? (
        <EmptyDataHint text="この品目コードの完了データがまだありません。" />
      ) : (
        <>
          {/* ① 工程別パレート */}
          <div className="border border-slate-200 rounded-xl p-3">
            <div className="text-sm font-bold text-slate-700 mb-2">① 工程別の時間 — どの工程が一番かかっているか（行クリックで下に詳細）</div>
            <div className="space-y-1">
              {bd.rows.map((r, i) => {
                const on = sel && r.stepKey === sel.stepKey;
                return (
                  <button key={r.stepKey} onClick={() => setSelKey(r.stepKey)} className={`w-full text-left rounded-lg px-2 py-1.5 transition ${on ? 'bg-blue-50 ring-1 ring-blue-300' : 'hover:bg-slate-50'}`}>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-300 w-4 shrink-0">{i + 1}</span>
                      <span className="font-bold text-slate-800 truncate w-40 shrink-0" title={r.stepTitle}>{r.stepTitle}</span>
                      <div className="flex-1 h-3 bg-slate-100 rounded overflow-hidden"><div className="h-full bg-blue-500" style={{ width: `${Math.max(2, Math.round(r.totalSec / maxStepTotal * 100))}%` }} /></div>
                      <span className="font-mono text-slate-600 w-32 text-right shrink-0">{fmt(r.median)}/台・計{hrs(r.totalSec)}</span>
                      <span className="font-mono text-blue-700 font-bold w-12 text-right shrink-0">{r.sharePct}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="text-xs text-slate-400 mt-1">棒の長さ＝その工程の年間合計時間（時間の山）。%＝全工程に占める割合。中央値＝1台の真ん中の実績。</div>
          </div>

          {sel && (
            <div className="border border-slate-200 rounded-xl p-3 space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-slate-700">② {sel.stepTitle} の中身</span>
                <span className="text-xs text-slate-400">（{sel.n}台ぶん）</span>
                {(() => { const [lbl, cls] = cvBadge(sel.cv); return <span className={`px-2 py-0.5 rounded text-xs font-bold ${cls}`}>{lbl}（CV {Math.round(sel.cv * 100)}%）</span>; })()}
                {saveData && (
                  selCarded
                    ? <button onClick={() => onGoToPdca && onGoToPdca()} className="text-xs px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 font-bold hover:bg-emerald-100 flex items-center gap-1"><ClipboardList className="w-3.5 h-3.5" />カルテ作成済み → PDCAへ</button>
                    : <button onClick={makeCard} className="text-xs px-2.5 py-1 rounded-lg border-2 border-indigo-300 bg-indigo-50 text-indigo-700 font-black hover:bg-indigo-100 flex items-center gap-1" title="この工程を改善カルテ(計画)にして改善PDCAへ"><ClipboardList className="w-3.5 h-3.5" />📋 カルテ化（改善計画を立てる）</button>
                )}
                <div className="ml-auto flex items-center gap-1.5">
                  {saveData && (
                    <button onClick={() => setFixMode(m => !m)} className={`text-xs px-2 py-1 rounded border font-bold flex items-center gap-1 ${fixMode ? 'border-amber-400 bg-amber-100 text-amber-800' : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'}`} title="グラフを見て生データの異常を感じたら直す">🔧 {fixMode ? '修正モード中' : '生データ修正'}</button>
                  )}
                  {!sel.stepKey?.includes('lot') && (
                    <button onClick={() => setObsHelp(true)} className="text-xs px-2 py-1 rounded border border-slate-200 bg-white text-slate-500 font-bold hover:bg-slate-50" title="じっと見るの使い方">❓使い方</button>
                  )}
                  {saveData && !sel.stepKey?.includes('lot') && (
                    templateId
                      ? <button onClick={() => setObsEditor(true)} className="text-xs px-2 py-1 rounded border border-blue-300 bg-blue-50 text-blue-700 font-bold hover:bg-blue-100 flex items-center gap-1"><Eye className="w-3.5 h-3.5" />{planForSel ? 'じっと見る設定' : 'じっと見る（要素に分ける）'}</button>
                      : tplOptions.length
                        ? <button onClick={() => { setTemplateId(tplOptions[0].id); setObsEditor(true); }} className="text-xs px-2 py-1 rounded border border-blue-300 bg-blue-50 text-blue-700 font-bold hover:bg-blue-100 flex items-center gap-1"><Eye className="w-3.5 h-3.5" />じっと見る（要素に分ける）</button>
                        : <span className="text-xs text-slate-400">この品目コードに完了データがありません</span>
                  )}
                </div>
              </div>
              {/* 統計サマリ */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                {[['中央値', fmt(sel.median)], ['平均', fmt(sel.mean)], ['ばらつきσ', fmt(sel.sigma)], ['最小', fmt(sel.min)], ['最大', fmt(sel.max)], ['目標', sel.target > 0 ? fmt(sel.target) : '未設定']].map((s, i) => (
                  <div key={i} className="bg-slate-50 rounded-lg p-1.5"><div className="text-xs text-slate-500">{s[0]}</div><div className="text-sm font-bold font-mono text-slate-800">{s[1]}</div></div>
                ))}
              </div>
              {/* ばらつき = 個別値プロット(全台の点+真ん中の線+目標線)。少数台でも見やすい */}
              <div>
                <div className="text-xs text-slate-500 mb-1">ばらつき — 1台ずつの実測を点で表示（点が散らばる=バラつき大）</div>
                <StripPlot values={sel.durations} target={sel.target} />
                {sel.target > 0 && (
                  <div className="text-xs text-slate-400 mt-1">中央値は{sel.median > sel.target ? `目標より ${fmt(sel.median - sel.target)} 遅い` : (sel.median < sel.target ? `目標より ${fmt(sel.target - sel.median)} 速い` : '目標どおり')}。{sel.cv >= 0.5 ? '点がかなり散らばっている＝作業のやり方が安定していない可能性。' : (sel.cv < 0.3 ? '点がまとまっている＝安定した作業。' : '')}</div>
                )}
              </div>
              {/* 修正モード: 生データ一覧(指図/台/値)→異常を直す */}
              {fixMode && (
                <div className="border-2 border-amber-300 bg-amber-50/60 rounded-lg p-2.5">
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="text-xs font-bold text-amber-800">🔧 生データ修正 — 「{sel.stepTitle}」の実測値（大きい順 {rawSamples.length}件）</div>
                    <div className="text-xs text-amber-700">🔴=0/5秒未満/4時間超 ・ 🟡=中央値から大きく外れ</div>
                  </div>
                  {rawSamples.length === 0 ? (
                    <div className="text-xs text-slate-500 py-2">この工程の実測データがありません。</div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto rounded border border-amber-200 bg-white">
                      <table className="w-full text-xs">
                        <thead className="bg-amber-100 text-amber-900 sticky top-0"><tr><th className="px-2 py-1 text-left">指図</th><th className="px-2 py-1 text-center">台/回</th><th className="px-2 py-1 text-right">実測</th><th className="px-2 py-1 text-center">完了日</th><th className="px-2 py-1 text-center">修正</th></tr></thead>
                        <tbody>
                          {rawSamples.map((sp, i) => { const fl = sampleFlag(sp.value); return (
                            <tr key={sp.lotId + sp.taskKey + i} className={`border-t border-slate-100 ${fl === 'bad' ? 'bg-rose-50' : fl === 'warn' ? 'bg-amber-50' : ''}`}>
                              <td className="px-2 py-1 truncate max-w-[10rem]" title={String(sp.workOrder)}>{fl === 'bad' ? '🔴' : fl === 'warn' ? '🟡' : ''} {sp.workOrder}</td>
                              <td className="px-2 py-1 text-center text-slate-500">{sp.unitIdx + 1}{sp.isLot ? '回' : ''}</td>
                              <td className={`px-2 py-1 text-right font-mono font-bold ${fl === 'bad' ? 'text-rose-600' : fl === 'warn' ? 'text-amber-600' : 'text-slate-700'}`}>{fmt(sp.value)}{sp.manual && <span className="text-xs text-slate-400 ml-1">手</span>}</td>
                              <td className="px-2 py-1 text-center text-xs text-slate-400">{sp.completedAt ? pdcaFmtDate(sp.completedAt) : '—'}</td>
                              <td className="px-2 py-1 text-center"><button onClick={() => setFixEdit({ sample: sp })} className="text-xs px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-white font-bold">直す</button></td>
                            </tr>
                          ); })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="text-xs text-slate-500 mt-1.5">グラフで「明らかにおかしい点」を見つけたら、ここで実測値を直接修正できます（指図の作業データを書き換えます。修正後は分析・グラフに即反映）。</div>
                </div>
              )}
              {/* ③ 推移 */}
              {trend.length > 1 && (
                <div>
                  <div className="text-xs text-slate-500 mb-1">③ 月別の推移（中央値）— 速くなっている/遅くなっている</div>
                  <div className="flex items-end gap-1.5 h-20">
                    {trend.map((t, i) => (
                      <div key={i} className="flex-1 flex flex-col items-center justify-end" title={`${t.label} 中央値${fmt(t.median)}・${t.n}台`}>
                        <div className="text-xs text-slate-500">{fmt(t.median)}</div>
                        <div className="w-full rounded-t bg-emerald-400" style={{ height: `${Math.max(3, Math.round(t.median / maxTrend * 60))}px` }} />
                        <div className="text-[8px] text-slate-400">{t.label}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* ④ 作業者比較 */}
              {workerRows.length > 1 && (
                <div>
                  <div className="text-xs text-slate-500 mb-1">④ 作業者別の中央値（速い順）</div>
                  {/* 最速作業者に全員が揃った場合の機会サイズ(教育・手順統一のレバー)。各作業者の(中央値−最速)×担当台数の合計。 */}
                  {(() => {
                    const fastest = workerRows[0].median;
                    const gapSec = workerRows.reduce((s, w) => s + Math.max(0, w.median - fastest) * w.n, 0);
                    if (gapSec < 60) return null;
                    const rate = Number(settings?.laborCostPerHour) || 0;
                    const yenTxt = rate > 0 ? ` ≒ ¥${Math.round(gapSec / 3600 * rate).toLocaleString()}` : '';
                    return (
                      <div className="mb-1.5 text-xs bg-amber-50 border border-amber-200 rounded px-2 py-1 text-amber-800">
                        💡 最速「{workerRows[0].name}」に全員が揃えば <b className="font-mono">合計 {(gapSec / 3600).toFixed(1)}時間{yenTxt}</b> 短縮の余地（測定対象期間内・教育/手順統一のレバー）
                      </div>
                    );
                  })()}
                  <div className="space-y-1">
                    {workerRows.map((w, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        <span className="w-24 truncate shrink-0 text-slate-700">{w.name}</span>
                        <div className="flex-1 h-2.5 bg-slate-100 rounded overflow-hidden"><div className="h-full bg-teal-500" style={{ width: `${Math.max(2, Math.round(w.median / maxWorker * 100))}%` }} /></div>
                        <span className="font-mono text-slate-600 w-20 text-right shrink-0">{fmt(w.median)}・{w.n}台{i > 0 && <span className="text-amber-500">（+{fmt(w.median - workerRows[0].median)}）</span>}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* ⑤ 要素別の内訳(じっと見る) */}
              {(planForSel || (elStats && elStats.observedUnits > 0)) && (
                <div className="border-t border-slate-100 pt-2">
                  <div className="text-xs font-bold text-blue-700 mb-1 flex items-center gap-1"><Eye className="w-3.5 h-3.5" />⑤ 要素別の内訳（じっと見る）{planForSel && planForSel.enabled === false && <span className="text-xs text-slate-400 font-normal">（観測OFF）</span>}<button onClick={() => setObsHelp(true)} className="ml-1 text-xs text-slate-400 underline font-normal hover:text-blue-600">使い方</button></div>
                  {elStats && elStats.observedUnits > 0 ? (
                    <div className="space-y-1">
                      {(() => { const maxEl = Math.max(1, ...elStats.rows.map(r => r.median)); return elStats.rows.map((r, i) => (
                        <div key={r.id} className="flex items-center gap-2 text-xs">
                          <span className="w-32 truncate shrink-0 text-slate-700">{i + 1}. {r.label}</span>
                          <div className="flex-1 h-2.5 bg-slate-100 rounded overflow-hidden"><div className="h-full bg-blue-400" style={{ width: `${Math.max(2, Math.round(r.median / maxEl * 100))}%` }} /></div>
                          <span className="font-mono text-slate-600 w-28 text-right shrink-0">{fmt(r.median)}・{r.sharePct}%・{r.n}台</span>
                        </div>
                      )); })()}
                      <div className="text-xs text-slate-400">各要素の中央値の合計（参考）＝{fmt(elStats.totalMedian)}。一番長い要素＝この工程のボトルネック。{elStats.observedUnits}台ぶんの観測（各要素の台数は右端）。中央値の合計は工程の中央値と完全一致はしません（各台の合計は工程時間に一致）。</div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">観測プランあり（{planForSel?.elements?.length || 0}要素）。<b className="text-emerald-700">次にこの工程を作業画面で時間取りすると</b>、要素ボタンが出て、ここに内訳が出ます。<button onClick={() => setObsHelp(true)} className="text-blue-600 underline">使い方を見る</button></div>
                  )}
                </div>
              )}
              <div className="text-xs text-slate-400">この画面は集計を見るだけ（データは変更しません）。改善したい工程は「改善PDCA」タブの重点工程からカルテ化して対策→効果確認へ。</div>
            </div>
          )}
        </>
      )}
      {obsEditor && sel && templateId && (
        <ObservationPlanEditor plan={planForSel} templateId={templateId} stepKey={sel.stepKey} stepTitle={sel.stepTitle} model={model} models={models} allPlans={observationPlans} saveData={saveData} deleteData={deleteData} onClose={() => setObsEditor(false)} />
      )}
      {obsHelp && <ObsHelpModal onClose={() => setObsHelp(false)} />}
      {fixEdit && <RawFixModal sample={fixEdit.sample} target={sel?.target || 0} fmt={fmt} onSave={saveFix} onClose={() => setFixEdit(null)} />}
    </div>
  );
};

export { ProcessAnalysisView };
