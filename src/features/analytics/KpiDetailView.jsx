// 目的: 「分析 → 工数・金額(KPI)の詳細」 期間ごとの工数・人件費・年間生産台数からの金額の見え方と、進捗表(xlsx)の月次の読み込みを出す画面
// 入力: props(lots・settings・saveSettings・currentUserName)
// 出力: 画面(期間の切替・金額の表・年間生産台数の入力・進捗表の読み込み)。設定の保存は saveSettings 経由
// 呼ぶ人: src/App.jsx の AnalysisView(「kpi」のモード)
// 触る外の物: settings の保存(saveSettings)・進捗表の xlsx(読むだけ・platform/xlsxGrid.js 経由)
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析→工数・金額の詳細(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useMemo } from 'react';
import { resolveItemName } from '../../domain/itemMaster.js';
import { loadExcelJS } from '../../platform/excelJsLoader.js';
import { readXlsxGridWithJSZip_pl } from '../../platform/xlsxGrid.js';

// =============================================================================
//  経営分析(KPI詳細) — リードタイム詳細 / 納期遵守(品目別・遅延一覧) / コスト換算
//  読み取り集計のみ。コスト時給(settings.laborCostPerHour)だけ管理者が保存可。
// =============================================================================
const KpiDetailView = ({ lots = [], settings = {}, saveSettings = null, currentUserName = '' }) => {
  const toMs = (raw) => { if (raw == null) return null; if (typeof raw === 'number') return raw; if (raw.seconds) return raw.seconds * 1000; const t = new Date(raw).getTime(); return isNaN(t) ? null : t; };
  const compMs = (l) => toMs(l.completedAt) || toMs(l.updatedAt);
  const isCompleted = (l) => l.status === 'completed' || l.location === 'completed';
  const [period, setPeriod] = useState('thisMonth');
  const [rate, setRate] = useState(settings.laborCostPerHour || 0);
  useEffect(() => { setRate(settings.laborCostPerHour || 0); }, [settings.laborCostPerHour]);
  const isAdmin = currentUserName === '管理者';

  // 年間生産台数(金額計算の台数)の入力。settings.annualProduction[年][品目コード]=実際の年間生産台数。
  const [editYear, setEditYear] = useState(new Date().getFullYear());
  const [prodDraft, setProdDraft] = useState({});
  useEffect(() => { setProdDraft({ ...((settings.annualProduction || {})[editYear] || {}) }); }, [editYear, settings.annualProduction]);
  // 記録上の台数(参考): 直近365日に完了した台数を品目コード別に(製品と同じ・指図で名寄せ)。
  // ⚠⚠ **指図ごとに1回だけ数える。ロットの quantity を全部足してはいけない。**
  //   清水さん(2026-08-01):「一台毎にテンプレ毎に仕事してるからそれを合計してるからじゃ？
  //   RTT-215は一台で4個テンプレあるよ」→ そのとおりだった。
  //   1つの指図は **テンプレの数だけロットに分かれる**(実測: 268指図中99指図が複数ロット)。
  //   足し算にすると RTT-215 が 104台(実際は29台)、全体で 1,315台(実際は943台)と
  //   **39%も多く**出ていた。ここは実績表と見比べる欄なので、水増しは致命的。
  //
  // ⚠同じ指図なのにロットごとに台数が違う場合がある(実測2件)。どれが正しいか機械には
  //   決められないので **一番大きい値**を採る。少なく見積もる方が危ないため。
  // ⚠同じ指図の中で品目コードが違うことがある(例「RTT-215回転」と「RTT-215,AB傾斜」= 同じ1台の別工程)。
  //   1台を2品目コードで数えないよう **代表を1つだけ選ぶ**。選び方は 台数が多い → 名前順 の順で決め打ち
  //   (毎回同じ答えになるように。ロットの並び順に依存させない)。
  const measuredByModel = useMemo(() => {
    const cutoff = Date.now() - 365 * 86400000;
    const perOrder = new Map(); // 指図 → { model, qty }
    (lots || []).forEach(l => {
      if (!isCompleted(l)) return;
      const cm = compMs(l); if (cm == null || cm < cutoff) return;
      const model = l.model || '不明';
      const qty = Number(l.quantity) || 1;
      // 指図番号が無いロット(手入力など)は、ロット自身を1件として数える
      const key = String(l.orderNo || '').trim() ? `o:${String(l.orderNo).trim()}` : `l:${l.id}`;
      const cur = perOrder.get(key);
      if (!cur) { perOrder.set(key, { model, qty }); return; }
      const better = qty > cur.qty || (qty === cur.qty && model < cur.model);
      perOrder.set(key, { model: better ? model : cur.model, qty: Math.max(qty, cur.qty) });
    });
    const m = {};
    perOrder.forEach(({ model, qty }) => { m[model] = (m[model] || 0) + qty; });
    return m;
  }, [lots]);
  const prodModels = useMemo(() => { const s = new Set(Object.keys(measuredByModel)); Object.keys(prodDraft).forEach(k => s.add(k)); return [...s].filter(Boolean).sort(); }, [measuredByModel, prodDraft]);
  const prodYearOpts = useMemo(() => { const y0 = new Date().getFullYear(); const ys = new Set([y0, y0 - 1, y0 - 2]); Object.keys(settings.annualProduction || {}).forEach(y => ys.add(Number(y))); return [...ys].filter(Boolean).sort((a, b) => b - a); }, [settings.annualProduction]);
  const saveProd = () => { const clean = {}; Object.entries(prodDraft).forEach(([k, v]) => { const n = Number(v); if (n > 0) clean[k] = Math.round(n); }); saveSettings && saveSettings({ annualProduction: { ...(settings.annualProduction || {}), [editYear]: clean } }); };
  // 品名(Excel の参考の列だけ): ロットの名乗る品名 → 品目名簿。合算・取込の鍵は品目コードのまま。
  const lotTextByModel = useMemo(() => { const m = {}; (lots || []).forEach(l => { if (l?.model && l.modelText && !m[l.model]) m[l.model] = l.modelText; }); return m; }, [lots]);
  // 年間生産台数をExcelで一括(全品目コード×全年のマトリクス): ダウンロードで現状が丸見え→各年の列を編集→取込で該当年を一括更新(取込は確認後すぐ保存)。
  const exportProdExcel = async () => {
    try {
      const ExcelJS = await loadExcelJS();
      const ap = settings.annualProduction || {};
      const years = [...new Set([Number(editYear), ...prodYearOpts.map(Number), ...Object.keys(ap).map(Number)])].filter(Boolean).sort((a, b) => a - b);
      const modelSet = new Set(prodModels);
      Object.values(ap).forEach(obj => Object.keys(obj || {}).forEach(m => modelSet.add(m)));
      const models = [...modelSet].filter(Boolean).sort();
      const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('年間生産台数');
      ws.addRow(['年間生産台数（各年の列に台数を入れてアップロード＝その年を更新。空欄はそのまま・記録上の台数列は編集不要）']); ws.mergeCells(1, 1, 1, 3 + years.length); ws.getRow(1).font = { bold: true };
      const head = ws.addRow(['品目コード', '品名(参考・編集不要)', '記録上の台数(参考・編集不要)', ...years.map(y => `${y}年`)]); head.font = { bold: true };
      const nameOf = (m) => resolveItemName(m, lotTextByModel[m] || '', settings.itemMaster) || '';
      models.forEach(m => ws.addRow([m, nameOf(m), measuredByModel[m] || 0, ...years.map(y => { const v = Number((ap[y] || {})[m]); return v > 0 ? v : ''; })]));
      ws.columns = [{ width: 26 }, { width: 28 }, { width: 22 }, ...years.map(() => ({ width: 12 }))];
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `年間生産台数_全品目コード全年.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { alert('Excel書き出しに失敗しました: ' + (e.message || e)); }
  };
  // Excelを「行の配列」に開く。⚠読み手を2つ用意する。
  //   ExcelJS は書き出したファイルとの相性が良いが、**作り手によっては読めずに落ちる**
  //   (2026-08-01: 本番で「Cannot read properties of undefined (reading 'sheets')」= xl/workbook.xml
  //    の解釈で失敗。ローカルの開発サーバーでは同じファイルが読めたため、片方だけでは気づけない)。
  //   SheetJS(xlsx) は素性の違うファイルにずっと寛容なので、落ちたらそちらで読み直す。
  //   ⚠入荷登録の取込でも同じことが起きて JSZip へ逃がした前例がある。
  const readSheetRows = async (file) => {
    const buf = await file.arrayBuffer();
    const errs = [];
    try {
      const ExcelJS = await loadExcelJS();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const ws = wb.worksheets[0];
      if (!ws) throw new Error('シートがありません');
      const rows = [];
      ws.eachRow((row) => {
        const vals = row.values || [];
        const out = [];
        for (let c = 1; c < vals.length; c++) {
          const v = vals[c];
          out[c - 1] = (v && v.result != null) ? v.result : (v && v.text != null ? v.text : v);
        }
        rows.push(out);
      });
      return { rows, by: 'ExcelJS' };
    } catch (e) { errs.push('ExcelJS: ' + (e?.message || e)); }
    try {
      // 部品は SheetJS を持たないので、入荷登録の取込と同じ JSZip 直読み(1始まりのグリッド)で読み直し、0始まりの行へ直す。
      const grid = await readXlsxGridWithJSZip_pl(buf);
      const rows = (grid || []).slice(1).map(r => (r || []).slice(1));
      return { rows, by: 'JSZip' };
    } catch (e) { errs.push('JSZip: ' + (e?.message || e)); }
    throw new Error(`このファイルを開けませんでした。\n${errs.join('\n')}`);
  };

  const importProdExcel = async (file) => {
    if (!file) return;
    try {
      const { rows, by } = await readSheetRows(file);
      // ヘッダ行から「品目コード」列と「◯◯◯◯年」列(複数可)を特定。各年の列を全部読み、その年に反映する。
      let modelCol = -1, dataStart = -1; const yearCols = [];
      rows.forEach((cells, idx) => {
        if (dataStart >= 0) return;
        let mi = -1; const ycs = [];
        (cells || []).forEach((v, c) => {
          const s = String(v == null ? '' : (v.text || v)).trim();
          if (s === '品目コード' || s === '型式') mi = c;
          const my = s.match(/(20\d{2})\s*年?/); if (my && !s.includes('記録')) ycs.push({ col: c, year: Number(my[1]) });
        });
        if (mi >= 0 && ycs.length) { modelCol = mi; ycs.forEach(y => yearCols.push(y)); dataStart = idx + 1; }
      });
      if (modelCol < 0 || !yearCols.length) { alert('「品目コード」列と「◯◯◯◯年」の列が見つかりませんでした。ダウンロードしたExcelの形式（品目コードの列と、各年の列）でお願いします。'); return; }
      const ap = { ...(settings.annualProduction || {}) };
      yearCols.forEach(yc => { ap[yc.year] = { ...(ap[yc.year] || {}) }; });
      let applied = 0; const touched = new Set();
      rows.forEach((cells, idx) => {
        if (idx < dataStart) return;
        const model = String((cells && cells[modelCol]) == null ? '' : ((cells[modelCol].text) || cells[modelCol])).trim();
        if (!model) return;
        yearCols.forEach(yc => {
          const raw = cells[yc.col]; const v = Number(raw && raw.result != null ? raw.result : raw);
          if (Number.isFinite(v) && v > 0) { ap[yc.year][model] = Math.round(v); applied++; touched.add(yc.year); }
        });
      });
      if (applied === 0) { alert('取り込める台数がありませんでした（品目コードの行と各年の列に数字が入っているかご確認ください）。'); return; }
      const yrs = [...touched].sort((a, b) => a - b).join('・');
      if (!window.confirm(`${yrs}年 の台数を ${applied}件 取り込んで保存します。よろしいですか？（Excelで空欄の品目コード・年は変更しません）`)) return;
      saveSettings && saveSettings({ annualProduction: ap });
      setProdDraft(d => ({ ...d, ...(ap[Number(editYear)] || {}) }));
      alert(`保存しました（${yrs}年 / 合計${applied}件）。${by === 'JSZip' ? '\n※このファイルは別の読み方で開きました（中身は同じです）。' : ''}`);
    } catch (e) { alert('Excel取込に失敗しました: ' + (e.message || e)); }
  };
  const prodDirty = useMemo(() => { const saved = (settings.annualProduction || {})[editYear] || {}; const keys = new Set([...Object.keys(saved), ...Object.keys(prodDraft)]); for (const k of keys) { const a = Math.round(Number(prodDraft[k]) || 0); const b = Math.round(Number(saved[k]) || 0); if (a !== b) return true; } return false; }, [prodDraft, settings.annualProduction, editYear]);

  const range = () => { const t = new Date(); if (period === 'thisMonth') return [new Date(t.getFullYear(), t.getMonth(), 1).getTime(), new Date(t.getFullYear(), t.getMonth() + 1, 1).getTime()]; if (period === 'lastMonth') return [new Date(t.getFullYear(), t.getMonth() - 1, 1).getTime(), new Date(t.getFullYear(), t.getMonth(), 1).getTime()]; if (period === 'thisYear') return [new Date(t.getFullYear(), 0, 1).getTime(), new Date(t.getFullYear() + 1, 0, 1).getTime()]; return [-Infinity, Infinity]; };

  const D = useMemo(() => {
    const [s, e] = range();
    const comp = (lots || []).filter(l => { if (!isCompleted(l)) return false; const m = compMs(l); return m != null && m >= s && m < e; });
    const leads = []; comp.forEach(l => { const cm = compMs(l), em = toMs(l.entryAt) || toMs(l.createdAt); if (cm && em && cm >= em) leads.push({ d: (cm - em) / 86400000, lot: l }); });
    const vals = leads.map(x => x.d).sort((a, b) => a - b);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    const median = vals.length ? (vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2) : null;
    const longest = [...leads].sort((a, b) => b.d - a.d)[0] || null;
    const lbm = {}; leads.forEach(x => { const m = x.lot.model || '不明'; (lbm[m] = lbm[m] || []).push(x.d); });
    const leadByModel = Object.entries(lbm).map(([m, arr]) => ({ m, avg: arr.reduce((a, b) => a + b, 0) / arr.length, n: arr.length })).sort((a, b) => b.avg - a.avg).slice(0, 6);
    const stalled = (lots || []).filter(l => !isCompleted(l)).map(l => { const em = toMs(l.entryAt) || toMs(l.createdAt); return { lot: l, age: em ? (Date.now() - em) / 86400000 : null }; }).filter(x => x.age != null).sort((a, b) => b.age - a.age).slice(0, 8);
    const withDue = comp.filter(l => l.dueDate); let onTime = 0; const late = []; const dbm = {};
    withDue.forEach(l => { const cm = compMs(l), dd = new Date(l.dueDate + 'T23:59:59').getTime(); const o = dbm[l.model || '不明'] = dbm[l.model || '不明'] || { on: 0, tot: 0 }; o.tot++; if (cm != null && !isNaN(dd)) { if (cm <= dd) { onTime++; o.on++; } else late.push({ lot: l, daysLate: Math.ceil((cm - dd) / 86400000) }); } });
    const dueByModel = Object.entries(dbm).map(([m, o]) => ({ m, rate: o.on / o.tot * 100, on: o.on, tot: o.tot })).sort((a, b) => a.rate - b.rate).slice(0, 6);
    late.sort((a, b) => b.daysLate - a.daysLate);
    let totalSec = 0; comp.forEach(l => Object.values(l.tasks || {}).forEach(t => { if (t && (t.status === 'completed' || t.status === 'ng') && (t.duration || 0) > 0) totalSec += t.duration; }));
    const hours = totalSec / 3600; const units = comp.reduce((a, l) => a + (l.quantity || 1), 0);
    return { comp, avg, median, longest, leadByModel, stalled, withDue: withDue.length, onTime, dueRate: withDue.length ? onTime / withDue.length * 100 : null, dueByModel, late, hours, units };
  }, [lots, period]);

  const cost = rate > 0 ? D.hours * rate : null;
  const yen = (n) => '¥' + Math.round(n).toLocaleString('ja-JP');
  const ordKey = (l) => l.orderNo || l.id;

  return (
    <div className="h-full overflow-auto p-1 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-xs text-slate-500">期間:</span>
        {[['今月', 'thisMonth'], ['先月', 'lastMonth'], ['今年', 'thisYear'], ['全期間', 'all']].map(([lb, m]) => <button key={m} onClick={() => setPeriod(m)} className={`px-3 py-1 text-xs rounded-lg font-bold border ${period === m ? 'bg-indigo-600 text-white border-indigo-700' : 'bg-white text-slate-600 border-slate-300 hover:bg-indigo-50'}`}>{lb}</button>)}
        <span className="text-xs text-slate-400 ml-2">完了 {D.comp.length}ロット / {D.units}台</span>
      </div>

      {/* リードタイム */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="text-sm font-bold text-indigo-700 mb-2">リードタイム分析（入荷→完了）</div>
        <div className="grid grid-cols-3 gap-2 mb-3">
          <div className="bg-indigo-50 rounded-lg p-2 text-center"><div className="text-xs text-slate-500">平均</div><div className="text-xl font-black text-indigo-700">{D.avg == null ? '—' : D.avg.toFixed(1)}<span className="text-xs">日</span></div></div>
          <div className="bg-indigo-50 rounded-lg p-2 text-center"><div className="text-xs text-slate-500">中央値</div><div className="text-xl font-black text-indigo-700">{D.median == null ? '—' : D.median.toFixed(1)}<span className="text-xs">日</span></div></div>
          <div className="bg-rose-50 rounded-lg p-2 text-center"><div className="text-xs text-slate-500">最長</div><div className="text-xl font-black text-rose-600">{D.longest ? D.longest.d.toFixed(1) : '—'}<span className="text-xs">日</span></div>{D.longest && <div className="text-xs text-slate-400 truncate">{ordKey(D.longest.lot)} {D.longest.lot.model}</div>}</div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <div className="text-xs font-bold text-slate-500 mb-1">品目別 平均リードタイム (長い順)</div>
            {D.leadByModel.length === 0 ? <div className="text-xs text-slate-400">データなし</div> : D.leadByModel.map(x => (
              <div key={x.m} className="flex items-center gap-2 mb-0.5 text-xs"><span className="font-mono w-32 truncate" title={x.m}>{x.m}</span><div className="flex-1 bg-slate-100 rounded h-2.5"><div className="bg-indigo-500 h-2.5 rounded" style={{ width: `${Math.min(100, (x.avg / (D.leadByModel[0].avg || 1)) * 100)}%` }} /></div><span className="font-bold w-16 text-right">{x.avg.toFixed(1)}日</span><span className="text-slate-400 w-10 text-right">{x.n}件</span></div>
            ))}
          </div>
          <div>
            <div className="text-xs font-bold text-slate-500 mb-1">滞留中（未完了・入荷から長い順）</div>
            {D.stalled.length === 0 ? <div className="text-xs text-emerald-600">滞留なし 👍</div> : D.stalled.map(x => (
              <div key={x.lot.id} className="flex items-center gap-2 mb-0.5 text-xs"><span className="font-mono w-28 truncate" title={ordKey(x.lot)}>{ordKey(x.lot)}</span><span className="text-slate-500 flex-1 truncate">{x.lot.model}</span><span className={`font-bold w-14 text-right ${x.age > 14 ? 'text-rose-600' : 'text-slate-700'}`}>{x.age.toFixed(0)}日</span></div>
            ))}
          </div>
        </div>
      </div>

      {/* 納期遵守 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="text-sm font-bold text-emerald-700 mb-2">納期遵守</div>
        <div className="flex items-baseline gap-2 mb-3"><span className="text-3xl font-black text-emerald-700">{D.dueRate == null ? '—' : D.dueRate.toFixed(1)}<span className="text-sm">%</span></span><span className="text-xs text-slate-400">{D.withDue ? `${D.onTime}/${D.withDue} 件 期日内` : '納期設定のある完了ロットなし'}</span></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <div className="text-xs font-bold text-slate-500 mb-1">品目別 遵守率 (低い順)</div>
            {D.dueByModel.length === 0 ? <div className="text-xs text-slate-400">データなし</div> : D.dueByModel.map(x => (
              <div key={x.m} className="flex items-center gap-2 mb-0.5 text-xs"><span className="font-mono w-32 truncate" title={x.m}>{x.m}</span><div className="flex-1 bg-slate-100 rounded h-2.5"><div className={`h-2.5 rounded ${x.rate >= 90 ? 'bg-emerald-500' : x.rate >= 70 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${x.rate}%` }} /></div><span className="font-bold w-16 text-right">{x.rate.toFixed(0)}%</span><span className="text-slate-400 w-12 text-right">{x.on}/{x.tot}</span></div>
            ))}
          </div>
          <div>
            <div className="text-xs font-bold text-slate-500 mb-1">遅延ロット (遅れ日数順)</div>
            {D.late.length === 0 ? <div className="text-xs text-emerald-600">遅延なし 👍</div> : D.late.slice(0, 8).map(x => (
              <div key={x.lot.id} className="flex items-center gap-2 mb-0.5 text-xs"><span className="font-mono w-28 truncate" title={ordKey(x.lot)}>{ordKey(x.lot)}</span><span className="text-slate-500 flex-1 truncate">{x.lot.model}</span><span className="font-bold w-16 text-right text-rose-600">+{x.daysLate}日</span></div>
            ))}
          </div>
        </div>
      </div>

      {/* コスト換算 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="text-sm font-bold text-teal-700 mb-2">コスト換算（検査工数 → 概算人件費）</div>
        <div className="flex flex-wrap items-end gap-3 mb-3">
          <div><label className="block text-xs text-slate-500 mb-1">時給(円/h)</label><input type="number" min="0" step="100" value={rate || ''} onChange={e => setRate(Math.max(0, Number(e.target.value) || 0))} disabled={!isAdmin} className="border border-slate-300 rounded px-2 py-1.5 text-sm w-28 disabled:bg-slate-100" placeholder="例 3000" /></div>
          {isAdmin && <button onClick={() => saveSettings && saveSettings({ laborCostPerHour: Math.max(0, Number(rate) || 0) })} className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded">時給を保存</button>}
          {!isAdmin && <span className="text-xs text-slate-400">時給の設定は管理者のみ</span>}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-teal-50 rounded-lg p-2 text-center"><div className="text-xs text-slate-500">検査工数(直接)</div><div className="text-xl font-black text-teal-700">{D.hours.toFixed(1)}<span className="text-xs">h</span></div></div>
          <div className="bg-teal-50 rounded-lg p-2 text-center"><div className="text-xs text-slate-500">概算人件費</div><div className="text-xl font-black text-teal-700">{cost == null ? '時給未設定' : yen(cost)}</div></div>
          <div className="bg-teal-50 rounded-lg p-2 text-center"><div className="text-xs text-slate-500">1台あたり</div><div className="text-xl font-black text-teal-700">{cost == null || D.units === 0 ? '—' : yen(cost / D.units)}</div></div>
        </div>
        <div className="text-xs text-slate-400 mt-2">※ 工数=当該期間に完了したロットの検査タスク実時間の合計。間接作業・残業割増は含みません（残業/土曜のコストは全体進捗で別途）。</div>
      </div>

      {/* 年間生産台数（重点工程の金額計算に使う台数） */}
      <div className="bg-white rounded-xl border border-indigo-200 p-4">
        <div className="text-sm font-bold text-indigo-700 mb-1">年間生産台数（重点工程の「年◯円」を実態に合わせる）</div>
        <div className="text-xs text-slate-500 mb-2 leading-relaxed">改善の金額は「<b>年間台数 × 1台の時間 × 時給</b>」で出ます。台数を入れないと<b>測定した台数ベースの推定</b>になり、抜取や未測定の分だけ実態とズレます。品目コードごとに<b>実際の年間生産台数</b>を年別で入れてください（1台の時間は測定データのまま使います）。</div>
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="text-xs font-bold text-slate-500">年:</span>
          <select value={editYear} onChange={e => setEditYear(Number(e.target.value))} className="border border-indigo-200 rounded px-2 py-1 text-xs font-bold bg-white">
            {prodYearOpts.map(y => <option key={y} value={y}>{y}年</option>)}
          </select>
          {isAdmin && <button onClick={() => setProdDraft(d => { const n = { ...d }; prodModels.forEach(m => { if (!(Number(n[m]) > 0)) n[m] = measuredByModel[m] || 0; }); return n; })} className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold rounded border" title="空欄に記録上の台数を入れて、あとは手で直す">記録台数を初期値に入れる</button>}
          {isAdmin && <button onClick={saveProd} disabled={!prodDirty} className={`px-3 py-1 text-white text-xs font-bold rounded ${prodDirty ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-slate-300 cursor-not-allowed'}`}>{editYear}年の台数を保存</button>}
          <span className="text-slate-300">|</span>
          <button onClick={exportProdExcel} className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 fi-tap-text font-bold rounded border border-emerald-200" title="登録済みの全品目コード・全年の台数を1枚のExcelで出力（現状が丸見え）。各年の列を編集して取込むと更新できます">⬇ 現状をExcelでDL（全品目コード×全年）</button>
          {isAdmin && <label className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white fi-tap-text font-bold rounded cursor-pointer" title="ダウンロードしたExcelの各年の列を編集して取込むと、その年の台数を一括更新（確認後すぐ保存）">⬆ Excelで取込んで更新<input type="file" accept=".xlsx,.xls" className="hidden" onChange={e => { importProdExcel(e.target.files && e.target.files[0]); e.target.value = ''; }} /></label>}
          {!isAdmin && <span className="text-xs text-slate-400">入力は管理者のみ</span>}
          {prodDirty && <span className="text-xs text-amber-600 font-bold">未保存の変更があります</span>}
        </div>
        {prodModels.length === 0 ? <div className="text-xs text-slate-400 py-4 text-center">完了データのある品目コードがまだありません</div> : (
          <div className="max-h-72 overflow-auto border border-slate-200 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-100 text-slate-500"><tr>
                <th className="px-2 py-1.5 text-left font-bold">品目コード</th>
                <th className="px-2 py-1.5 text-right font-bold" title="直近365日に完了した台数(目安)。同じ指図は1回だけ数える(テンプレごとに分かれたロットや分納を二重に数えない)">記録上の台数<div className="text-xs font-normal text-slate-400">参考</div></th>
                <th className="px-2 py-1.5 text-right font-bold">実際の年間生産台数<div className="text-xs font-normal text-slate-400">{editYear}年</div></th>
              </tr></thead>
              <tbody>
                {prodModels.map(m => {
                  const has = Number(prodDraft[m]) > 0;
                  return (
                    <tr key={m} className={`border-b border-slate-50 ${has ? 'bg-indigo-50/30' : ''}`}>
                      <td className="px-2 py-1 font-mono font-bold text-slate-700">{m}</td>
                      <td className="px-2 py-1 text-right font-mono text-slate-400">{(measuredByModel[m] || 0).toLocaleString()}</td>
                      <td className="px-2 py-1 text-right">
                        <input type="number" min="0" value={prodDraft[m] ?? ''} disabled={!isAdmin} onChange={e => setProdDraft(d => ({ ...d, [m]: e.target.value }))} placeholder={`推定 ${(measuredByModel[m] || 0).toLocaleString()}`} className="border border-slate-300 rounded px-2 py-0.5 text-xs w-24 text-right font-mono disabled:bg-slate-100" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="text-xs text-slate-400 mt-2">※ 入力した品目コードは「重点工程」で<b className="text-indigo-600">実数</b>として、未入力の品目コードは<b>推定</b>として金額計算されます。年を切り替えると過去年の台数も入れられます（重点工程の「生産台数の年」で使う年を選択）。保存はこの画面の品目コードのみ更新（他は保持）。</div>
      </div>
    </div>
  );
};

export { KpiDetailView };
