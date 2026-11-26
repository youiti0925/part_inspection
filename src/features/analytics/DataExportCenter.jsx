// 目的: 「分析 → 万能データ書き出しセンター」 種別・期間・絞り込み・列・形式を選んで Excel/CSV に書き出す窓
// 入力: lots・settings などの props(読むだけ。提出セットの保存は props の関数へ渡す)
// 出力: 描いた窓(画面)・書き出したファイル
// 呼ぶ人: 分析画面(AnalysisView)
// 触る外の物: ファイルの書き出し(Excel/CSV)だけ。Firestore は直接触らない
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析→書き出し。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { DownloadCloud, FileSpreadsheet, FileText, Printer, X } from 'lucide-react';
import { collectQualityRows, filterQuality } from '../../domain/qualitySources.js';
import { loadExcelJS } from '../../platform/excelJsLoader.js';
import { lotOnceKeysOf } from '../../domain/lotOnce.js';

// =============================================================================
//  万能データ書き出しセンター — 種別/期間/絞り込み/列/形式を自由に選んで Excel・CSV・PDF
//  ・データ源は raw(lots/indirectWork/settings) から自前で期間集計 → 他タブのフィルタと独立
//  ・「提出セット」(条件のプリセット) を settings.exportPresets に保存して1クリック再出力
// =============================================================================
const EXPORT_SOURCES = {
  inspection: { label: '検査実績（完了ロット）', cols: [
    { k: 'date', label: '完了日' }, { k: 'orderNo', label: '指図No' }, { k: 'model', label: '品目コード' },
    { k: 'qty', label: '台数' }, { k: 'standard', label: '規格番号' }, { k: 'ng', label: '不良数' },
    { k: 'leadDays', label: 'リードタイム(日)' }, { k: 'workers', label: '作業者' },
  ]},
  defect: { label: '不具合', cols: [
    { k: 'date', label: '日時' }, { k: 'src', label: '出所' }, { k: 'orderNo', label: '指図No' }, { k: 'model', label: '品目コード' },
    { k: 'item', label: '項目' }, { k: 'content', label: '内容' }, { k: 'cause', label: '原因工程' }, { k: 'worker', label: '報告者' },
  ]},
  complaint: { label: '軽微不良・気づき', cols: [
    { k: 'date', label: '日時' }, { k: 'kind', label: '種別' }, { k: 'src', label: '出所' }, { k: 'orderNo', label: '指図No' }, { k: 'model', label: '品目コード' },
    { k: 'item', label: '項目' }, { k: 'content', label: '内容' }, { k: 'worker', label: '報告者' },
  ]},
  worktime: { label: '作業時間（工程×台数）', cols: [
    { k: 'date', label: '完了日' }, { k: 'orderNo', label: '指図No' }, { k: 'model', label: '品目コード' },
    { k: 'step', label: '工程' }, { k: 'units', label: '台数' }, { k: 'totalMin', label: '合計(分)' }, { k: 'avgSec', label: '平均/台(秒)' },
  ]},
  indirect: { label: '間接作業', cols: [
    { k: 'date', label: '日付' }, { k: 'worker', label: '作業者' }, { k: 'category', label: 'カテゴリ' }, { k: 'min', label: '時間(分)' },
  ]},
  targettime: { label: '目標時間 更新履歴', cols: [
    { k: 'date', label: '日時' }, { k: 'model', label: '品目コード' }, { k: 'step', label: '工程' },
    { k: 'oldSec', label: '旧(秒)' }, { k: 'newSec', label: '新(秒)' }, { k: 'reason', label: '根拠/理由' }, { k: 'user', label: '変更者' },
  ]},
};

const DataExportCenter = ({ lots = [], workers = [], indirectWork = [], settings = {}, currentUserName = '', saveSettings = null, minorReports = [] }) => {
  const toMs = (raw) => { if (raw == null) return null; if (typeof raw === 'number') return raw; if (raw.seconds) return raw.seconds * 1000; const t = new Date(raw).getTime(); return isNaN(t) ? null : t; };
  const wname = (idOrName) => (workers.find(w => w.id === idOrName)?.name) || idOrName || '';
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtDateTime = (ms) => ms ? new Date(ms).toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const fmtDate = (ms) => ms ? new Date(ms).toLocaleDateString('ja-JP') : '';
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  const [src, setSrc] = useState('inspection');
  const [from, setFrom] = useState(ymd(monthStart));
  const [to, setTo] = useState(ymd(today));
  const [modelF, setModelF] = useState('');
  const [workerF, setWorkerF] = useState('');
  const [orderF, setOrderF] = useState('');
  const [cols, setCols] = useState(() => Object.fromEntries(Object.keys(EXPORT_SOURCES).map(k => [k, EXPORT_SOURCES[k].cols.map(c => c.k)])));
  const [busy, setBusy] = useState(false);
  const presets = settings.exportPresets || [];

  const models = useMemo(() => [...new Set((lots || []).map(l => l.model).filter(Boolean))].sort(), [lots]);

  const setPeriod = (mode) => {
    const t = new Date();
    if (mode === 'thisMonth') { setFrom(ymd(new Date(t.getFullYear(), t.getMonth(), 1))); setTo(ymd(t)); }
    else if (mode === 'lastMonth') { setFrom(ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1))); setTo(ymd(new Date(t.getFullYear(), t.getMonth(), 0))); }
    else if (mode === 'thisYear') { setFrom(ymd(new Date(t.getFullYear(), 0, 1))); setTo(ymd(t)); }
    else if (mode === 'all') { setFrom(''); setTo(''); }
  };

  // src ごとに「全行(列キー値 + 内部フィルタ用 _ts/_model/_worker/_order)」を生成
  const buildAll = (s) => {
    const rows = [];
    if (s === 'inspection') {
      (lots || []).filter(l => l.status === 'completed' || l.location === 'completed').forEach(l => {
        const cMs = toMs(l.completedAt) || toMs(l.updatedAt);
        const eMs = toMs(l.entryAt) || toMs(l.createdAt);
        const ngCount = (l.interruptions || []).filter(i => i.type === 'defect').length;
        const wset = new Set(); Object.values(l.tasks || {}).forEach(t => { if (t && t.workerName) wset.add(wname(t.workerName)); });
        const ws = [...wset].join('・');
        rows.push({ date: fmtDate(cMs), orderNo: l.orderNo || '', model: l.model || '', qty: l.quantity || 1, standard: l.appliedStandard?.standardNo || '', ng: ngCount, leadDays: (cMs && eMs) ? Math.max(0, Math.round((cMs - eMs) / 86400000)) : '', workers: ws, _ts: cMs, _model: l.model || '', _worker: ws, _order: l.orderNo || '' });
      });
    } else if (s === 'defect' || s === 'complaint') {
      // ⚠3ソース(検査中 interruptions / NG判定 task.ngReason / 台帳 minor_reports)を合流して出す(製品と同じ)。
      // ⚠サンプル(台帳 sample:true)は出さない。⚠出所(src)列を必ず付ける。
      const wantKinds = s === 'defect' ? ['defect'] : ['complaint', 'improvement'];
      const q = collectQualityRows({ lots, ledger: minorReports });
      filterQuality(q.rows, { kinds: wantKinds }).forEach(r => {
        const w = wname(r.workerName);
        const kind = r.kind === 'improvement' ? '気づき・改善' : (r.kind === 'defect' ? '不具合' : '軽微不良');
        rows.push({ date: fmtDateTime(r.timestamp), kind, src: r.srcLabel, orderNo: r.orderNo || '', model: r.model || '', item: r.stepTitle || '全体', content: r.content || '', cause: r.causeProcess || '', worker: w, _ts: r.timestamp, _model: r.model || '', _worker: w, _order: r.orderNo || '' });
      });
    } else if (s === 'worktime') {
      (lots || []).filter(l => l.status === 'completed' || l.location === 'completed').forEach(l => {
        const cMs = toMs(l.completedAt) || toMs(l.updatedAt);
        const qty = l.quantity || 1;
        (l.steps || []).forEach((step, sIdx) => {
          let units = 0, totalSec = 0;
          if (step.lotOnce) {
            // ロット1回(段取り)工程は回数キー(lot-k)を集計。units=回数。
            lotOnceKeysOf(l.tasks || {}, step).forEach(k => { const t = l.tasks[k]; if (t && (t.status === 'completed' || t.status === 'ng') && (t.duration || 0) > 0) { units++; totalSec += t.duration; } });
          } else {
            for (let u = 0; u < qty; u++) {
              const t = (l.tasks || {})[`${step.id}-${u}`] || (l.tasks || {})[`${sIdx}-${u}`];
              if (t && (t.status === 'completed' || t.status === 'ng') && (t.duration || 0) > 0) { units++; totalSec += t.duration; }
            }
          }
          if (units > 0) rows.push({ date: fmtDate(cMs), orderNo: l.orderNo || '', model: l.model || '', step: (step.title || '') + (step.lotOnce ? '（段取り/回数）' : ''), units, totalMin: Math.round(totalSec / 60), avgSec: Math.round(totalSec / units), _ts: cMs, _model: l.model || '', _worker: '', _order: l.orderNo || '' });
        });
      });
    } else if (s === 'indirect') {
      (indirectWork || []).forEach(iw => {
        const ms = toMs(iw.startTime) || toMs(iw.createdAt);
        const w = wname(iw.workerName);
        rows.push({ date: fmtDate(ms), worker: w, category: iw.category || '', min: Math.round((iw.duration || 0) / 60), _ts: ms, _model: '', _worker: w, _order: '' });
      });
    } else if (s === 'targettime') {
      // 実スキーマ: {timestamp, by, targetValue(品目コード/外観図), updates:[{category,title,oldTime,newTime,strategyName,evidence}]}
      // (旧実装は e.model/e.from 等 存在しないフィールドを読み全列空欄+複数updatesを1行に潰していた。MonthlyReportView と同じ展開に統一)
      (settings.targetTimeHistory || []).forEach(e => {
        const ms = toMs(e.timestamp);
        const model = e.targetValue || '';
        (e.updates || []).forEach(u => {
          rows.push({ date: fmtDateTime(ms), model, step: (u.category ? `[${u.category}] ` : '') + (u.title || ''), oldSec: u.oldTime ?? '', newSec: u.newTime ?? '', reason: u.strategyName || (u.evidence?.periodLabel || ''), user: e.by || '', _ts: ms, _model: model, _worker: '', _order: '' });
        });
      });
    }
    return rows;
  };

  const filtered = useMemo(() => {
    const fromMs = from ? new Date(from + 'T00:00:00').getTime() : -Infinity;
    const toMsv = to ? new Date(to + 'T23:59:59').getTime() : Infinity;
    return buildAll(src).filter(r => {
      if (r._ts != null && (r._ts < fromMs || r._ts > toMsv)) return false;
      if (modelF && r._model !== modelF) return false;
      if (workerF && !(r._worker || '').includes(workerF)) return false;
      if (orderF && !(r._order || '').includes(orderF)) return false;
      return true;
    }).sort((a, b) => (b._ts || 0) - (a._ts || 0));
  }, [src, from, to, modelF, workerF, orderF, lots, indirectWork, settings]);

  const activeCols = EXPORT_SOURCES[src].cols.filter(c => (cols[src] || []).includes(c.k));
  const toggleCol = (k) => setCols(c => ({ ...c, [src]: (c[src] || []).includes(k) ? c[src].filter(x => x !== k) : [...(c[src] || []), k] }));
  const periodLabel = `${from || '最古'} 〜 ${to || '最新'}`;
  const srcLabel = EXPORT_SOURCES[src].label;
  const fname = (ext) => `${srcLabel}_${(from || 'all')}_${(to || 'all')}.${ext}`;

  const exportCSV = () => {
    const q = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [activeCols.map(c => q(c.label)).join(',')];
    filtered.forEach(r => lines.push(activeCols.map(c => q(r[c.k])).join(',')));
    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = fname('csv'); a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportExcel = async () => {
    setBusy(true);
    try {
      const ExcelJS = await loadExcelJS();
      const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet(srcLabel.slice(0, 28));
      const bd = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      let R = 1;
      ws.mergeCells(R, 1, R, Math.max(2, activeCols.length)); const t = ws.getRow(R).getCell(1); t.value = `${srcLabel}　(${periodLabel})`; t.font = { bold: true, size: 13 }; R += 1;
      const meta = ws.getRow(R).getCell(1); meta.value = `発行: ${settings.reportOrgName || ''} ${settings.reportDeptName || ''}　作成: ${currentUserName || ''}　出力日: ${new Date().toLocaleDateString('ja-JP')}　件数: ${filtered.length}`; meta.font = { size: 9, color: { argb: 'FF64748B' } }; R += 2;
      const hr = ws.getRow(R); activeCols.forEach((c, i) => { const cell = hr.getCell(i + 1); cell.value = c.label; cell.font = { bold: true }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } }; cell.border = bd; }); R++;
      filtered.forEach(r => { const row = ws.getRow(R); activeCols.forEach((c, i) => { const cell = row.getCell(i + 1); cell.value = r[c.k] ?? ''; cell.border = bd; }); R++; });
      activeCols.forEach((c, i) => { ws.getColumn(i + 1).width = ['content', 'reason', 'workers', 'step'].includes(c.k) ? 28 : 14; });
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = fname('xlsx'); a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { alert('Excel出力に失敗: ' + e.message); } finally { setBusy(false); }
  };
  const exportPDF = () => {
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const th = activeCols.map(c => `<th>${esc(c.label)}</th>`).join('');
    const trs = filtered.map(r => `<tr>${activeCols.map(c => `<td>${esc(r[c.k])}</td>`).join('')}</tr>`).join('');
    const css = `@page{size:A4 landscape;margin:12mm;}body{font-family:'Yu Gothic','Hiragino Kaku Gothic ProN',sans-serif;color:#1e293b;font-size:11px;margin:0;}h1{font-size:16px;margin:0 0 4px;}.meta{color:#64748b;font-size:10px;margin-bottom:8px;}table{width:100%;border-collapse:collapse;}th,td{border:1px solid #94a3b8;padding:4px 6px;text-align:left;font-size:10px;}th{background:#dbeafe;}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}`;
    const body = `<h1>${esc(srcLabel)}</h1><div class="meta">期間: ${esc(periodLabel)}　／　発行: ${esc(settings.reportOrgName || '')} ${esc(settings.reportDeptName || '')}　／　作成: ${esc(currentUserName || '')}　／　出力日: ${esc(new Date().toLocaleDateString('ja-JP'))}　／　件数: ${filtered.length}</div><table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`;
    const pw = window.open('', '_blank'); if (!pw) { alert('ポップアップがブロックされました。'); return; }
    pw.document.open(); pw.document.write(`<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${esc(srcLabel)}</title><style>${css}</style></head><body>${body}<scr` + `ipt>window.onload=function(){setTimeout(function(){window.print();},400);}</scr` + `ipt></body></html>`); pw.document.close();
  };

  const savePreset = () => {
    if (!saveSettings) return;
    const name = (prompt('提出セットの名前を入力\n例: 月末品質報告、客先提出 不良一覧') || '').trim(); if (!name) return;
    const p = { id: `exp_${Date.now()}`, name, src, from, to, modelF, workerF, orderF, cols: cols[src] };
    saveSettings({ exportPresets: [...presets.filter(x => x.name !== name), p] });
  };
  const loadPreset = (p) => { setSrc(p.src); setFrom(p.from ?? ''); setTo(p.to ?? ''); setModelF(p.modelF || ''); setWorkerF(p.workerF || ''); setOrderF(p.orderF || ''); if (Array.isArray(p.cols)) setCols(c => ({ ...c, [p.src]: p.cols })); };
  const delPreset = (id) => { if (saveSettings) saveSettings({ exportPresets: presets.filter(x => x.id !== id) }); };

  const inputCls = 'border border-slate-300 rounded px-2 py-1.5 text-sm';
  return (
    <div className="h-full overflow-auto p-1 space-y-3">
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center gap-2"><DownloadCloud className="w-5 h-5 text-blue-600" /><h3 className="font-bold text-slate-800">データ書き出しセンター</h3><span className="text-xs text-slate-400">種別・期間・絞り込み・列を選んで Excel / CSV / PDF</span></div>
        {/* 種別 */}
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(EXPORT_SOURCES).map(([k, v]) => (
            <button key={k} onClick={() => setSrc(k)} className={`px-3 py-1.5 rounded-lg text-sm font-bold border ${src === k ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-slate-600 border-slate-300 hover:bg-blue-50'}`}>{v.label}</button>
          ))}
        </div>
        {/* 期間 + 絞り込み */}
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="block text-xs text-slate-500 mb-1">期間(開始)</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} className={inputCls} /></div>
          <div><label className="block text-xs text-slate-500 mb-1">期間(終了)</label><input type="date" value={to} onChange={e => setTo(e.target.value)} className={inputCls} /></div>
          <div className="flex gap-1">
            {[['今月', 'thisMonth'], ['先月', 'lastMonth'], ['今年', 'thisYear'], ['全期間', 'all']].map(([lb, m]) => <button key={m} onClick={() => setPeriod(m)} className="px-2 py-1 text-xs rounded border border-slate-300 text-slate-600 hover:bg-slate-100">{lb}</button>)}
          </div>
          <div><label className="block text-xs text-slate-500 mb-1">品目コード</label><select value={modelF} onChange={e => setModelF(e.target.value)} className={inputCls}><option value="">全品目コード</option>{models.map(m => <option key={m} value={m}>{m}</option>)}</select></div>
          <div><label className="block text-xs text-slate-500 mb-1">作業者(含む)</label><input value={workerF} onChange={e => setWorkerF(e.target.value)} placeholder="氏名の一部" className={`${inputCls} w-28`} /></div>
          <div><label className="block text-xs text-slate-500 mb-1">指図(含む)</label><input value={orderF} onChange={e => setOrderF(e.target.value)} placeholder="指図No" className={`${inputCls} w-28`} /></div>
        </div>
        {/* 列選択 */}
        <div>
          <div className="text-xs text-slate-500 mb-1">出力する列（チェックで選択）</div>
          <div className="flex flex-wrap gap-2">
            {EXPORT_SOURCES[src].cols.map(c => (
              <label key={c.k} className={`flex items-center gap-1 text-xs px-2 py-1 rounded border cursor-pointer ${(cols[src] || []).includes(c.k) ? 'bg-blue-50 border-blue-300 text-blue-700' : 'bg-white border-slate-300 text-slate-500'}`}>
                <input type="checkbox" checked={(cols[src] || []).includes(c.k)} onChange={() => toggleCol(c.k)} className="w-3.5 h-3.5 accent-blue-600" />{c.label}
              </label>
            ))}
          </div>
        </div>
        {/* 出力ボタン */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="text-sm font-bold text-slate-700">該当 {filtered.length} 件</span>
          <div className="flex-1" />
          <button onClick={exportExcel} disabled={busy || activeCols.length === 0 || filtered.length === 0} className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm ${busy || activeCols.length === 0 || filtered.length === 0 ? 'bg-slate-200 text-slate-400' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}`}><FileSpreadsheet className="w-4 h-4" /> Excel</button>
          <button onClick={exportCSV} disabled={activeCols.length === 0 || filtered.length === 0} className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm ${activeCols.length === 0 || filtered.length === 0 ? 'bg-slate-200 text-slate-400' : 'bg-slate-600 hover:bg-slate-700 text-white'}`}><FileText className="w-4 h-4" /> CSV</button>
          <button onClick={exportPDF} disabled={activeCols.length === 0 || filtered.length === 0} className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm ${activeCols.length === 0 || filtered.length === 0 ? 'bg-slate-200 text-slate-400' : 'bg-rose-600 hover:bg-rose-700 text-white'}`}><Printer className="w-4 h-4" /> PDF</button>
        </div>
        {/* 提出セット */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="text-xs text-slate-500">提出セット:</span>
          {presets.length === 0 && <span className="text-xs text-slate-400">未保存</span>}
          {presets.map(p => (
            <span key={p.id} className="inline-flex items-center gap-1 bg-indigo-50 border border-indigo-200 rounded-full pl-2 pr-1 py-0.5 text-xs">
              <button onClick={() => loadPreset(p)} className="font-bold text-indigo-700 hover:underline" title="この条件を読み込む">{p.name}</button>
              <button onClick={() => delPreset(p.id)} className="text-indigo-300 hover:text-rose-600" title="削除"><X className="w-3 h-3" /></button>
            </span>
          ))}
          <button onClick={savePreset} className="px-2 py-1 text-xs rounded border border-indigo-300 text-indigo-700 hover:bg-indigo-50 font-bold">＋ 今の条件を保存</button>
        </div>
      </div>
      {/* プレビュー(先頭50件) */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-3 py-2 bg-slate-50 border-b text-xs font-bold text-slate-600">プレビュー（先頭50件 / 全{filtered.length}件）</div>
        <div className="overflow-auto max-h-[40vh]">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-100"><tr>{activeCols.map(c => <th key={c.k} className="px-2 py-1.5 text-left font-bold border-b border-slate-300 whitespace-nowrap">{c.label}</th>)}</tr></thead>
            <tbody>
              {filtered.slice(0, 50).map((r, i) => <tr key={i} className="border-b border-slate-100 hover:bg-blue-50/30">{activeCols.map(c => <td key={c.k} className="px-2 py-1 whitespace-nowrap max-w-[260px] truncate" title={String(r[c.k] ?? '')}>{String(r[c.k] ?? '')}</td>)}</tr>)}
              {filtered.length === 0 && <tr><td colSpan={Math.max(1, activeCols.length)} className="px-2 py-8 text-center text-slate-400">該当データがありません（期間・絞り込みを確認）</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export { DataExportCenter };
