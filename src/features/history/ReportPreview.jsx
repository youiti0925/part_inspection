// 目的: 「履歴・作業画面 → 成績表の印刷見本」 成績表を紙の形で見せて印刷・Excel に出す窓
// 入力: lot・defects ほか(props)
// 出力: 紙の形の表示・印刷・Excel
// 呼ぶ人: src/App.jsx(HistoryView・WorkExecutionModal)
// 触る外の物: 印刷窓・Excel の書き出し(端末への保存)
// 確かめ方: npm test・verify-move-proof・エミュレータで 履歴→成績表。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import React, { useState, useMemo } from 'react';
import { Printer, FileSpreadsheet, FileText, ClipboardCheck, Ruler, ListChecks } from 'lucide-react';
import { loadExcelJS } from '../../platform/excelJsLoader.js';
import { LOT_ONCE_RE } from '../../domain/lotOnce.js';
import { toDateShort, escapeHtml } from '../../domain/reportText.js';
import { TableReportDiagram } from './TableReportDiagram.jsx';

const ReportPreview = ({ lot: _originalLot, workers, onClose }) => {
  const [customReportNo, setCustomReportNo] = useState(_originalLot.orderNo || '');
  const [reportMode, setReportMode] = useState('table'); // 'table' | 'multi' | 'visual'
  // ビジュアル成績表のページ構成: 'compact' = 1ページ詰め込み、'standard' = 2列・自然改ページ、'spread' = 1台ずつ
  const [pageLayout, setPageLayout] = useState('standard');
  // 表示する機番フィルタ (null = 全台、数値 = その台のみ)
  // 検査中の途中経過プレビューで「1台目だけ見たい」というケースに対応
  const [unitFilter, setUnitFilter] = useState(null);

  // unitFilter が指定されている場合、その台のみのデータに絞った lot オブジェクトを構築。
  // 既存のレンダリングコードは多数の「lot.tasks[stepId-unitIdx]」「lot.measurementResults[stepId-unitIdx-values]」
  // に依存しているので、データを「unit 0」にリキーすることで全 JSX を改修せずに 1 台表示を実現する。
  const lot = useMemo(() => {
    if (unitFilter === null || unitFilter === undefined) return _originalLot;
    const idx = Number(unitFilter);
    const totalUnits = _originalLot.quantity || 1;
    if (isNaN(idx) || idx < 0 || idx >= totalUnits) return _originalLot;
    const filterAndRekey = (obj) => {
      if (!obj) return obj;
      const result = {};
      Object.entries(obj).forEach(([key, val]) => {
        // ロット1回(段取り)キー `${id}-lot-${k}` は台フィルタ対象外。回数を台番号と取り違えないようそのまま残す。
        if (LOT_ONCE_RE.test(key)) { result[key] = val; return; }
        // パターン: <prefix>-<unitIdx> または <prefix>-<unitIdx>-<suffix>
        const m = key.match(/^(.+?)-(\d+)(?:-(.+))?$/);
        if (m) {
          const unitIdx = parseInt(m[2]);
          if (unitIdx === idx) {
            const newKey = m[3] ? `${m[1]}-0-${m[3]}` : `${m[1]}-0`;
            result[newKey] = val;
          }
        } else {
          result[key] = val;
        }
      });
      return result;
    };
    return {
      ..._originalLot,
      quantity: 1,
      unitSerialNumbers: [_originalLot.unitSerialNumbers?.[idx] || `#${idx + 1}`],
      tasks: filterAndRekey(_originalLot.tasks),
      measurementResults: filterAndRekey(_originalLot.measurementResults),
    };
  }, [_originalLot, unitFilter]);

  const toMs = (val) => {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (val.seconds) return val.seconds * 1000 + (val.nanoseconds || 0) / 1e6;
    if (val.toMillis) return val.toMillis();
    const t = new Date(val).getTime();
    return isNaN(t) ? 0 : t;
  };
  const worker = workers.find(w => w.id === lot.workerId)?.name || '未割当';
  const steps = lot.steps || [];
  // unitFilter が指定されている時は 1 列のみ表示、それ以外は最低 10 列確保
  const displayQuantity = unitFilter !== null && unitFilter !== undefined ? 1 : Math.max(10, lot.quantity || 1);
  const formatSec = (s) => `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
  const toDateTimeJp = (ts) => { const m = toMs(ts); if (!m) return '-'; const d = new Date(m); return isNaN(d.getTime()) ? '-' : d.toLocaleString('ja-JP'); };

  const defects = useMemo(() => {
    if (!lot.interruptions || lot.interruptions.length === 0) return null;
    return lot.interruptions.filter(i => i.type === 'defect').map(i => {
      let line = `・${i.label} (担当: ${i.workerName || '-'})`;
      if (i.causeProcess) line += ` [原因: ${i.causeProcess}]`;
      return line;
    }).join('\n');
  }, [lot]);

  const stepsByCategory = useMemo(() => {
    const groups = {};
    steps.forEach(step => {
      const cat = step.category || '工程';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(step);
    });
    return groups;
  }, [steps]);

  // 測定結果をユニット別に取得するヘルパー
  const getMeasForUnit = (stepId, unitIdx) => {
    const mr = lot.measurementResults;
    if (!mr) return null;
    return mr[`${stepId}-${unitIdx}`] || mr[stepId] || null;
  };

  const measSteps = useMemo(() => {
    return steps.filter(s => s.type === 'measurement' && s.measurementConfig);
  }, [steps]);

  const PRINT_STYLES = `
    .print-pages { width: 210mm; margin: 0 auto; background: white; }
    .print-page { position: relative; width: 210mm; min-height: 297mm; padding: 15mm 5mm 15mm 5mm; margin-bottom: 20px; background: white; box-shadow: 0 0 10px rgba(0,0,0,0.1); overflow: hidden; color: #000; }
    .print-page-no { position: absolute; right: 5mm; top: 5mm; font-size: 10px; font-family: monospace; }
    .print-report-no { position: absolute; right: 5mm; bottom: 5mm; font-size: 10px; }
    /* ビジュアル成績表のレイアウト */
    .visual-report { padding: 0; }
    .visual-report.compact .unit-card { font-size: 9px; }
    .visual-report.compact .unit-diagram { aspect-ratio: 4/3; max-height: 80mm; }
    .visual-report.compact .unit-calc { font-size: 8px; padding: 1mm 2mm; }
    /* spread: 1台/A4 (8:2 横並び・診断図を大きく) */
    .visual-report.spread .unit-card { page-break-inside: avoid; }
    .visual-report.spread .unit-diagram { aspect-ratio: 4/3; max-height: 180mm; }
    /* a4-row: 横並び (診断図 80% + 計算 20%) ・A4 1枚優先・はみ出したら改ページ */
    .visual-report.a4-row .unit-card { font-size: 9px; page-break-inside: avoid; }
    .visual-report.a4-row .unit-diagram { aspect-ratio: 4/3; max-height: 60mm; }
    .visual-report.a4-row .unit-calc { font-size: 8px; }
    .page-break { page-break-before: always; }
    @media print {
      @page { size: A4 portrait; margin: 8mm 6mm; }
      body { margin: 0; padding: 0; background: white; }
      .print-pages { margin: 0; width: 100%; max-width: none; }
      .print-page { box-shadow: none; margin-bottom: 0; padding: 0; min-height: auto; width: auto; page-break-after: always; }
      .print-page:last-child { page-break-after: auto; }
      .visual-report .meas-step { page-break-inside: avoid; }
      .visual-report.compact .meas-step + .meas-step { margin-top: 4mm; }
      .visual-report.standard .meas-step:not(:first-child) { page-break-before: always; }
      .visual-report.spread .unit-card { page-break-after: always; }
      /* a4-row: できる限り1枚に詰め込む。工程間は改ページしない、ユニット間も改ページしない */
      .visual-report.a4-row .meas-step { page-break-before: auto; page-break-after: auto; margin-bottom: 2mm; }
      .visual-report.a4-row .unit-card { margin-bottom: 1.5mm; }
      .no-print { display: none !important; }
    }
  `;

  // 🚨 2026-08-23: 印刷用の窓に **インターネット越しの CDN (cdn.tailwindcss.com)** を読ませていた。
  //   ネットの無い所・社内でCDNが塞がれている端末では、罫線も配置も無い素のHTMLがそのまま紙に出る。
  //   この紙は品目と一緒に外へ出る物なので、黙って崩れるのが一番まずい。
  //   → このアプリは Tailwind を **ビルドに同梱** している(package.json devDependencies)。
  //     いま画面が使っている自分のスタイルシートを、そのまま印刷窓へ持って行く(外部への通信ゼロ)。
  //     ⚠持って行くのは **同じ住所(origin)の物だけ**。外部の物は持って行かない。
  const collectAppStyles = () => {
    let out = '';
    document.querySelectorAll('link[rel="stylesheet"], style').forEach(node => {
      if (node.tagName === 'LINK') {
        if (!node.getAttribute('href')) return;
        try { if (new URL(node.href, location.href).origin !== location.origin) return; } catch { return; }
        out += `<link rel="stylesheet" href="${node.href.replace(/"/g, '&quot;')}">`;
      } else {
        out += `<style>${node.textContent || ''}</style>`;   // 開発時(vite dev)はこちらに入る
      }
    });
    return out;
  };

  const handlePrint = () => {
    const pw = window.open('', '_blank');
    if (!pw) { alert("ポップアップがブロックされました。"); return; }
    const content = document.getElementById('report-preview-content');
    if (!content) { pw.close(); return; }
    const title = escapeHtml(`${lot.orderNo || '不明'}_${lot.model || '不明'}`);
    const appStyles = collectAppStyles();
    pw.document.write(`<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${title}</title>${appStyles}<style>${PRINT_STYLES} body { font-family: sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; } .border, .border-b, .border-t, .border-l, .border-r { border-color: black !important; }</style></head><body>${content.outerHTML}</body></html>`);
    pw.document.close();
    // ⚠500ms の決め打ちをやめる。遅い端末では読み込みが間に合わず、崩れた紙が出ていた。
    //   スタイルシートの読み込みが終わってから発火する load を待って印刷を開く。
    let printed = false;
    const doPrint = () => {
      if (printed) return;
      printed = true;
      try { pw.focus(); pw.print(); } catch (e) { console.warn('印刷画面を開けませんでした', e); }
    };
    try {
      pw.addEventListener('load', doPrint, { once: true });
      if (pw.document.readyState === 'complete') setTimeout(doPrint, 0); // 待つ物が無い時(開発時の inline style など)
      setTimeout(() => { if (!printed) { console.warn('スタイルの読み込みが終わらないまま印刷を開きます'); doPrint(); } }, 8000); // 最後の保険
    } catch (e) { console.warn('印刷の待ち受けに失敗', e); doPrint(); }
  };

  const handlePdf = () => {
    alert("【PDF保存の方法】\n開いた別タブの印刷画面で「送信先」を「PDFに保存」に変更し、「保存」ボタンを押してください。");
    handlePrint();
  };

  const handleExcel = async () => {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('検査成績表', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    const totalCols = 2 + displayQuantity;
    ws.getColumn(1).width = 28;
    ws.getColumn(2).width = 38;
    for (let i = 3; i <= totalCols; i++) ws.getColumn(i).width = 5.5;
    const thin = { style: 'thin', color: { argb: 'FF000000' } };
    const allBorder = { top: thin, bottom: thin, left: thin, right: thin };
    const grayFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
    const darkGrayFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } };
    let R = 1;

    ws.mergeCells(R, 1, R, totalCols);
    const titleCell = ws.getRow(R).getCell(1);
    titleCell.value = '部品検査チェックシート';
    titleCell.font = { size: 16, bold: true };
    titleCell.alignment = { horizontal: 'center' };
    R += 2;

    const infoItems = [['指図番号', lot.orderNo || ''], ['品目コード', lot.model || ''], ['台数', `${lot.quantity || 1} 台`], ['作業者', worker], ['完了日時', toDateTimeJp(lot.completedAt || lot.updatedAt)]];
    // 適用品質規格 (ロット作成時のスナップショット) を情報行に追加
    if (lot.appliedStandard?.standardNo && lot.appliedStandard.source === 'qualityStandard') {
      const rev = lot.appliedStandard.revision ? ` Rev.${lot.appliedStandard.revision}` : '';
      const date = lot.appliedStandard.appliedAt ? ` (適用: ${toDateShort(lot.appliedStandard.appliedAt)})` : '';
      infoItems.push(['適用品質規格', `${lot.appliedStandard.standardNo}${rev}  ${lot.appliedStandard.name || ''}${date}`]);
    }
    infoItems.forEach(([label, value]) => {
      const lbl = ws.getRow(R).getCell(1); lbl.value = label; lbl.font = { size: 9, bold: true }; lbl.fill = grayFill; lbl.border = allBorder;
      const val = ws.getRow(R).getCell(2); val.value = value; val.font = { size: 10, bold: true }; val.border = allBorder;
      R++;
    });

    ws.mergeCells(R, 1, R, totalCols);
    const reportCell = ws.getRow(R).getCell(1);
    reportCell.value = `帳票番号：${customReportNo || ''}`;
    reportCell.font = { size: 9 }; reportCell.alignment = { horizontal: 'right' };
    R += 2;

    const hdr = ws.getRow(R);
    hdr.getCell(1).value = '検査項目'; hdr.getCell(2).value = '確認方法';
    for (let i = 0; i < displayQuantity; i++) {
      const sn = lot.unitSerialNumbers?.[i];
      hdr.getCell(3 + i).value = sn ? { richText: [{ text: `${i+1}\n`, font: { size: 7, color: { argb: 'FF888888' } } }, { text: sn, font: { size: 6, bold: true } }] } : (i + 1);
    }
    for (let c = 1; c <= totalCols; c++) {
      const cell = hdr.getCell(c); cell.font = { size: 8, bold: true }; cell.fill = darkGrayFill; cell.border = allBorder; cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
    R++;

    Object.entries(stepsByCategory).forEach(([cat, catSteps]) => {
      const catRow = ws.getRow(R);
      ws.mergeCells(R, 1, R, totalCols);
      catRow.getCell(1).value = cat;
      catRow.getCell(1).font = { size: 9, bold: true }; catRow.getCell(1).fill = grayFill; catRow.getCell(1).border = allBorder;
      R++;
      catSteps.forEach(step => {
        const stepIdx = steps.findIndex(s => s.id === step.id);
        const isMeas = step.type === 'measurement' && step.measurementConfig;

        if (!isMeas) {
          // 通常の検査項目
          const row = ws.getRow(R);
          row.getCell(1).value = step.title; row.getCell(1).font = { size: 8, bold: true }; row.getCell(1).border = allBorder;
          row.getCell(2).value = step.description || ''; row.getCell(2).font = { size: 7 }; row.getCell(2).border = allBorder; row.getCell(2).alignment = { wrapText: true };
          for (let i = 0; i < displayQuantity; i++) {
            const cell = row.getCell(3 + i);
            if (i < (lot.quantity || 1)) {
              const task = lot.tasks?.[`${step.id}-${i}`] || lot.tasks?.[`${stepIdx}-${i}`];
              cell.value = task?.status === 'completed' ? '✓' : task?.status === 'skipped' ? '－' : '';
            }
            cell.font = { size: 8, bold: true }; cell.alignment = { horizontal: 'center' }; cell.border = allBorder;
            if (i >= (lot.quantity || 1)) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F8F8' } };
          }
          R++;
        } else {
          // 測定項目: ヘッダー + 入力値行 + 計算結果行
          const blueFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF4FF' } };
          const yellowFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFDE7' } };
          const measInputs = step.measurementConfig.inputs || [];
          const measCalcs = step.measurementConfig.calculations || [{ id: 'default', label: '計算結果', method: step.measurementConfig.calculation, toleranceUpper: step.measurementConfig.toleranceUpper, toleranceLower: step.measurementConfig.toleranceLower, unit: step.measurementConfig.unit }];

          // 測定項目ヘッダー行
          ws.mergeCells(R, 1, R, totalCols);
          const mhRow = ws.getRow(R);
          mhRow.getCell(1).value = `📐 ${step.title}`;
          mhRow.getCell(1).font = { size: 8, bold: true }; mhRow.getCell(1).fill = blueFill; mhRow.getCell(1).border = allBorder;
          R++;

          // 測定条件 (あれば 1 行追加)
          const cp = step.measurementConfig.conditionPreset;
          if (cp && ((cp.params && cp.params.length > 0) || cp.note)) {
            ws.mergeCells(R, 1, R, totalCols);
            const condRow = ws.getRow(R);
            const purpleFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3E8FF' } };
            const parts = (cp.params || []).filter(p => p.key || p.value).map(p => `${p.key}: ${p.value}`);
            const text = `測定条件: ${parts.join(' / ')}${cp.note ? `  — ${cp.note.replace(/\n/g, ' ')}` : ''}`;
            condRow.getCell(1).value = text;
            condRow.getCell(1).font = { size: 7, color: { argb: 'FF6B21A8' }, italic: true };
            condRow.getCell(1).fill = purpleFill;
            condRow.getCell(1).border = allBorder;
            condRow.getCell(1).alignment = { wrapText: true, vertical: 'middle' };
            R++;
          }

          // 入力値行
          measInputs.forEach(inp => {
            const row = ws.getRow(R);
            row.getCell(1).value = inp.label; row.getCell(1).font = { size: 7 }; row.getCell(1).border = allBorder;
            row.getCell(2).value = '入力値'; row.getCell(2).font = { size: 7 }; row.getCell(2).border = allBorder;
            for (let i = 0; i < displayQuantity; i++) {
              const cell = row.getCell(3 + i);
              if (i < (lot.quantity || 1)) {
                const meas = getMeasForUnit(step.id, i);
                const val = meas?.values?.[inp.id];
                if (val != null) cell.value = Number(val);
              }
              cell.font = { size: 7 }; cell.alignment = { horizontal: 'center' }; cell.border = allBorder; cell.numFmt = '0.000';
              if (i >= (lot.quantity || 1)) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F8F8' } };
            }
            R++;
          });

          // 計算結果行
          measCalcs.forEach(calc => {
            const row = ws.getRow(R);
            row.getCell(1).value = calc.label || '計算結果'; row.getCell(1).font = { size: 7, bold: true, color: { argb: 'FF1E40AF' } }; row.getCell(1).fill = yellowFill; row.getCell(1).border = allBorder;
            const tolText = (calc.toleranceLower != null && calc.toleranceUpper != null) ? `${calc.toleranceLower}~${calc.toleranceUpper} ${calc.unit || ''}` : calc.unit || '';
            row.getCell(2).value = tolText; row.getCell(2).font = { size: 7 }; row.getCell(2).fill = yellowFill; row.getCell(2).border = allBorder;
            for (let i = 0; i < displayQuantity; i++) {
              const cell = row.getCell(3 + i);
              if (i < (lot.quantity || 1)) {
                const meas = getMeasForUnit(step.id, i);
                const cr = meas?.calcResults?.find(c => c.id === calc.id) || meas?.calcResults?.[0];
                if (cr && cr.result != null) {
                  cell.value = cr.result;
                  cell.font = { size: 7, bold: true, color: { argb: cr.isOk ? 'FF15803D' : 'FFDC2626' } };
                }
              }
              cell.alignment = { horizontal: 'center' }; cell.border = allBorder; cell.numFmt = '0.000';
              cell.fill = i >= (lot.quantity || 1) ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F8F8' } } : yellowFill;
            }
            R++;
          });
        }
      });
    });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob);
    link.download = `${lot.orderNo || '不明'}_${lot.model || '不明'}_成績表.xlsx`; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <div className="fixed inset-0 z-[100] bg-slate-800 flex flex-col">
      <div className="bg-slate-900 text-white p-4 flex justify-between items-center shadow-md no-print shrink-0">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Printer className="w-5 h-5" /> 成績表プレビュー
        </h2>
        <div className="flex items-center gap-3">
          <div className="flex bg-slate-700 rounded-lg p-0.5">
            <button onClick={() => setReportMode('table')} className={`px-3 py-1.5 rounded text-xs font-bold transition-all ${reportMode === 'table' ? 'bg-white text-slate-800 shadow' : 'text-slate-300 hover:text-white'}`} title="1台分をプレビュー+計算結果でA4一枚 (台数分ページが続く)">1台/A4 (プレビュー)</button>
            <button onClick={() => setReportMode('multi')} className={`px-3 py-1.5 rounded text-xs font-bold transition-all ${reportMode === 'multi' ? 'bg-white text-slate-800 shadow' : 'text-slate-300 hover:text-white'}`} title="全台の計算結果のみ・A4一枚に詰込">多台用 (結果のみ)</button>
          </div>
          <div className="flex items-center gap-2 bg-slate-700 p-1 rounded px-3">
            <span className="text-xs font-bold text-slate-300">帳票番号:</span>
            <input type="text" value={customReportNo} onChange={(e) => setCustomReportNo(e.target.value)} className="bg-slate-800 text-white border border-slate-600 rounded px-2 py-0.5 text-sm w-40 focus:outline-none focus:border-blue-500" />
          </div>
          {/* 表示する機番フィルタ (途中経過プレビュー時の「1台目だけ見たい」用) */}
          {(() => {
            const totalUnits = Number(_originalLot.quantity) || 1;
            if (totalUnits <= 1) return null;
            return (
              <div className="flex items-center gap-2 bg-slate-700 p-1 rounded px-3">
                <span className="text-xs font-bold text-slate-300">表示:</span>
                <select
                  value={unitFilter === null ? 'all' : String(unitFilter)}
                  onChange={(e) => {
                    const v = e.target.value;
                    setUnitFilter(v === 'all' ? null : Number(v));
                  }}
                  className="bg-slate-800 text-white border border-slate-600 rounded px-2 py-0.5 text-sm focus:outline-none focus:border-blue-500"
                >
                  <option value="all">全台 ({totalUnits}台)</option>
                  {Array.from({ length: totalUnits }, (_, i) => {
                    const sn = Array.isArray(_originalLot.unitSerialNumbers) ? _originalLot.unitSerialNumbers[i] : null;
                    const label = `#${i + 1}${sn ? ` (${sn})` : ''}`;
                    return <option key={`unit-${i}`} value={String(i)}>{label}</option>;
                  })}
                </select>
              </div>
            );
          })()}
        </div>
        <div className="flex gap-4">
          <button onClick={onClose} className="px-4 py-2 text-slate-300 hover:text-white font-bold">閉じる</button>
          <button onClick={handleExcel} className="px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white rounded font-bold shadow flex items-center gap-2"><FileSpreadsheet className="w-4 h-4" /> Excel</button>
          <button onClick={handlePdf} className="px-4 py-2 bg-blue-700 hover:bg-blue-600 text-white rounded font-bold shadow flex items-center gap-2"><FileText className="w-4 h-4" /> PDF保存</button>
          <button onClick={handlePrint} className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded font-bold shadow flex items-center gap-2"><Printer className="w-4 h-4" /> 印刷</button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto bg-gray-500 p-8">
        <style>{PRINT_STYLES}</style>
        {reportMode === 'multi' ? (
          /* ===== 多台用モード: 計算結果テーブル (全台 × 全計算) を A4 1枚に詰込 ===== */
          <div className="print-pages" id="report-preview-content">
            <div className="print-page bg-white">
              <div className="flex justify-between items-start mb-3">
                <div>
                  <div className="text-xs font-bold text-slate-500">部品検査</div>
                  <h1 className="text-xl font-serif font-bold">部品検査チェックシート (多台用)</h1>
                </div>
                <div className="text-right text-xs">
                  <div>完了: {toDateTimeJp(lot.completedAt || lot.updatedAt)}</div>
                  <div>帳票: <span className="font-bold">{customReportNo}</span></div>
                </div>
              </div>
              <div className="flex border border-black mb-2 text-xs">
                <div className="border-r border-black flex items-center"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300">指図</span><span className="font-bold px-2">{lot.orderNo}</span></div>
                <div className="border-r border-black flex items-center"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300">品目コード</span><span className="font-bold px-2">{lot.model}</span></div>
                <div className="border-r border-black flex items-center"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300">台数</span><span className="px-2">{lot.quantity || 1}台</span></div>
                <div className="border-r border-black flex items-center flex-1 min-w-0"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300 shrink-0">担当</span><span className="px-2 truncate">{worker}</span></div>
                <div className="flex items-center flex-1 min-w-0"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300 shrink-0">備考</span><span className="px-2 truncate">{defects ? <span className="text-red-700 font-bold">{defects.replace(/\n/g, ' / ')}</span> : ''}</span></div>
              </div>
              {/* 適用品質規格 (ロット作成時に焼き付けたスナップショット) */}
              {lot.appliedStandard?.standardNo && lot.appliedStandard.source === 'qualityStandard' && (
                <div className="flex border border-black mb-2 text-xs">
                  <span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-black">適用規格</span>
                  <span className="font-bold px-2 border-r border-gray-300">{lot.appliedStandard.standardNo}</span>
                  {lot.appliedStandard.revision && <span className="px-2 border-r border-gray-300">Rev.{lot.appliedStandard.revision}</span>}
                  <span className="px-2 flex-1 truncate text-slate-700">{lot.appliedStandard.name}</span>
                  {lot.appliedStandard.appliedAt && <span className="px-2 text-slate-500 border-l border-gray-300 text-xs">適用: {toDateShort(lot.appliedStandard.appliedAt)}</span>}
                </div>
              )}
              {/* 大テーブル: 行=計算、列=機番 */}
              <table className="w-full border-collapse border border-black text-[8px]">
                <thead>
                  <tr className="bg-gray-200">
                    <th className="border border-black px-1 py-1 text-left" style={{ minWidth: '24mm' }}>工程</th>
                    <th className="border border-black px-1 py-1 text-left" style={{ minWidth: '28mm' }}>計算</th>
                    <th className="border border-black px-1 py-1 text-center" style={{ minWidth: '20mm' }}>規格 (公差)</th>
                    {Array.from({ length: lot.quantity || 1 }).map((_, i) => (
                      <th key={i} className="border border-black px-0.5 py-1 text-center" style={{ minWidth: '14mm' }}>
                        <div className="font-bold">#{i+1}</div>
                        {/* 🚨 2026-08-23: 機番が text-[6px] + truncate だった。紙で外へ出る物なので
                            読めない/末尾が黙って消えるのは追跡できないという事。9px へ上げ、切らずに折り返す。 */}
                        <div className="font-normal text-xs text-slate-600 break-all leading-tight">{lot.unitSerialNumbers?.[i] || ''}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {measSteps.length === 0 ? (
                    <tr><td colSpan={3 + (lot.quantity || 1)} className="border border-black p-4 text-center text-slate-400">測定項目がありません</td></tr>
                  ) : measSteps.flatMap(step => {
                    const calcs = step.measurementConfig?.calculations || [{ id: 'default', label: '計算結果', toleranceLower: step.measurementConfig?.toleranceLower, toleranceUpper: step.measurementConfig?.toleranceUpper, unit: step.measurementConfig?.unit }];
                    return calcs.map((calc, ci) => {
                      const fmt = v => (v == null || !Number.isFinite(v)) ? '?' : (v % 1 === 0 ? v.toString() : v.toFixed(4).replace(/\.?0+$/, ''));
                      const hasNominal = calc.nominal !== undefined && calc.nominal !== null && calc.nominal !== 0;
                      let rangeText;
                      if (calc.toleranceEnabled === false) rangeText = '判定なし';
                      else if (hasNominal) {
                        const upStr = calc.toleranceUpper >= 0 ? `+${fmt(calc.toleranceUpper)}` : fmt(calc.toleranceUpper);
                        const lowStr = calc.toleranceLower >= 0 ? `+${fmt(calc.toleranceLower)}` : fmt(calc.toleranceLower);
                        rangeText = `${fmt(calc.nominal)} (${upStr}/${lowStr})`;
                      } else rangeText = `${fmt(calc.toleranceLower)}〜${fmt(calc.toleranceUpper)} ${calc.unit || ''}`;
                      const cp = step.measurementConfig?.conditionPreset;
                      const hasCondition = cp && ((cp.params && cp.params.length > 0) || cp.note);
                      return (
                        <tr key={`${step.id}_${calc.id || ci}`}>
                          {ci === 0 && (
                            <td rowSpan={calcs.length} className="border border-black px-1 py-0.5 font-bold align-top bg-blue-50 text-[8px]">
                              <div>{step.title}</div>
                              {hasCondition && (
                                <div className="text-[6px] font-normal text-purple-800 mt-0.5 leading-tight">
                                  {cp.params?.filter(p => p.key || p.value).map((p, i) => (
                                    <div key={i}>{p.key}: <span className="font-mono font-bold">{p.value}</span></div>
                                  ))}
                                  {cp.note && <div className="italic text-purple-700">{cp.note}</div>}
                                </div>
                              )}
                            </td>
                          )}
                          <td className="border border-black px-1 py-0.5 font-bold text-slate-700">{calc.label || '計算結果'}</td>
                          <td className="border border-black px-1 py-0.5 text-center text-slate-500 text-[7px]">{rangeText}</td>
                          {Array.from({ length: lot.quantity || 1 }).map((_, i) => {
                            const meas = getMeasForUnit(step.id, i);
                            const cr = meas?.calcResults?.find(c => c.id === calc.id) || meas?.calcResults?.[ci];
                            if (!cr || cr.result == null) return <td key={i} className="border border-black px-0.5 py-0.5 text-center text-slate-300">-</td>;
                            const cellBg = cr.isOk === false ? 'bg-rose-50' : cr.isOk ? 'bg-emerald-50' : '';
                            const textColor = cr.isOk === false ? 'text-rose-700' : cr.isOk ? 'text-emerald-700' : 'text-slate-700';
                            return (
                              <td key={i} className={`border border-black px-0.5 py-0.5 text-center ${cellBg}`}>
                                <div className={`font-mono font-bold ${textColor}`}>{cr.result.toFixed(cr.precision ?? 3)}</div>
                                {/* 🚨 2026-08-23: 判定(OK/NG)が 6px で紙では読めなかった。表の地(8px)に合わせる。 */}
                                {cr.isOk != null && <div className="text-[8px] font-bold">{cr.isOk ? 'OK' : 'NG'}</div>}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    });
                  })}
                  {/* 通常検査項目 (測定でない) */}
                  {steps.filter(s => s.type !== 'measurement').length > 0 && (
                    <>
                      <tr className="bg-gray-100">
                        <td colSpan={3 + (lot.quantity || 1)} className="border border-black px-1 py-0.5 font-bold text-[8px]">通常検査項目</td>
                      </tr>
                      {steps.filter(s => s.type !== 'measurement').map(step => {
                        const stepIdx = steps.findIndex(s => s.id === step.id);
                        const hasChecklist = Array.isArray(step.checklistItems) && step.checklistItems.length > 0;
                        return (
                          <React.Fragment key={step.id}>
                          <tr>
                            <td colSpan={3} className="border border-black px-1 py-0.5 font-bold text-slate-700">{step.title}</td>
                            {Array.from({ length: lot.quantity || 1 }).map((_, i) => {
                              const task = lot.tasks?.[`${step.id}-${i}`] || lot.tasks?.[`${stepIdx}-${i}`];
                              let mark = '';
                              if (task?.status === 'completed') mark = '✓';
                              else if (task?.status === 'skipped') mark = '－';
                              const color = mark === '✓' ? 'text-emerald-700' : mark === '－' ? 'text-slate-400' : 'text-rose-500';
                              return (
                                <td key={i} className="border border-black px-0.5 py-0.5 text-center">
                                  <span className={`text-xs font-bold ${color}`}>{mark || '×'}</span>
                                </td>
                              );
                            })}
                          </tr>
                          {/* チェックリスト結果 */}
                          {hasChecklist && step.checklistItems.map(item => (
                            <tr key={`${step.id}-chk-${item.id}`} className="bg-purple-50/40">
                              <td colSpan={3} className="border border-black px-1 py-0.5 text-[8px] text-purple-900">
                                <span className="font-bold mr-1">☑</span>{item.label || '(無題)'}
                                {item.required === false && <span className="text-slate-400 ml-1 text-[7px]">(任意)</span>}
                              </td>
                              {Array.from({ length: lot.quantity || 1 }).map((_, i) => {
                                const chkKey = `${step.id}-${i}-checklist`;
                                const checked = lot.measurementResults?.[chkKey] || {};
                                const isChecked = !!checked[item.id];
                                return (
                                  <td key={i} className="border border-black px-0.5 py-0.5 text-center">
                                    <span className={`text-xs font-bold ${isChecked ? 'text-emerald-700' : item.required === false ? 'text-slate-400' : 'text-rose-500'}`}>
                                      {isChecked ? '✓' : item.required === false ? '－' : '×'}
                                    </span>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                          </React.Fragment>
                        );
                      })}
                    </>
                  )}
                </tbody>
              </table>
              <div className="mt-2 flex justify-between items-center text-xs">
                <div>判定: <span className="text-base font-bold ml-2">合格</span></div>
                <div className="flex gap-2">
                  {['承認', '職長', '担当'].map((title, i) => (
                    <div key={i} className="border border-black text-center">
                      <div className="bg-gray-100 px-2 py-0.5 text-xs border-b border-black">{title}</div>
                      <div className="h-10 w-14"></div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : reportMode === 'visual' ? (
          /* ===== ビジュアルモード: 測定ダイアグラム表示 ===== */
          <div className={`visual-report ${pageLayout} max-w-5xl mx-auto space-y-${pageLayout === 'compact' ? '2' : '6'}`} id="report-preview-content">
            {/* ヘッダーカード */}
            <div className="bg-white rounded-xl shadow-lg p-6">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <div className="text-xs text-slate-400 font-bold">部品検査</div>
                  <h2 className="text-2xl font-bold text-slate-800">部品検査チェックシート</h2>
                </div>
                <div className="text-right text-sm text-slate-500">
                  <div>完了: {toDateTimeJp(lot.completedAt || lot.updatedAt)}</div>
                  <div>帳票番号: <span className="font-bold">{customReportNo}</span></div>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-4 text-sm">
                <div className="bg-slate-50 rounded-lg p-3"><div className="text-xs text-slate-400 font-bold">指図</div><div className="font-bold text-lg">{lot.orderNo}</div></div>
                <div className="bg-slate-50 rounded-lg p-3"><div className="text-xs text-slate-400 font-bold">品目コード</div><div className="font-bold text-lg">{lot.model}</div></div>
                <div className="bg-slate-50 rounded-lg p-3"><div className="text-xs text-slate-400 font-bold">台数</div><div className="font-bold text-lg">{lot.quantity || 1} 台</div></div>
                <div className="bg-slate-50 rounded-lg p-3"><div className="text-xs text-slate-400 font-bold">担当</div><div className="font-bold text-lg">{worker}</div></div>
              </div>
              {/* 適用品質規格 */}
              {lot.appliedStandard?.standardNo && lot.appliedStandard.source === 'qualityStandard' && (
                <div className="mt-3 bg-indigo-50 border border-indigo-200 rounded-lg p-3 flex items-center gap-3 text-sm">
                  <ClipboardCheck className="w-4 h-4 text-indigo-700"/>
                  <div className="text-xs text-indigo-700 font-bold">適用品質規格</div>
                  <div className="font-bold text-indigo-900">{lot.appliedStandard.standardNo}</div>
                  {lot.appliedStandard.revision && <div className="text-indigo-700">Rev.{lot.appliedStandard.revision}</div>}
                  <div className="flex-1 text-indigo-800">{lot.appliedStandard.name}</div>
                  {lot.appliedStandard.appliedAt && <div className="text-xs text-indigo-600">適用: {toDateShort(lot.appliedStandard.appliedAt)}</div>}
                </div>
              )}
            </div>

            {/* 測定ステップごとのビジュアル表示 */}
            {measSteps.length > 0 ? measSteps.map(step => {
              const config = step.measurementConfig;
              const inputs = config?.inputs || [];
              const calcs = config?.calculations || [{ id: 'default', label: '計算結果', method: config?.calculation, toleranceUpper: config?.toleranceUpper, toleranceLower: config?.toleranceLower, unit: config?.unit }];
              const arrows = config?.arrows || [];
              // a4-row: ユニットを縦に並べて、各ユニットは [診断図 8 : 計算 2] の横並び
              const gridCols = pageLayout === 'a4-row' ? 'grid-cols-1' : (pageLayout === 'compact' ? 'grid-cols-2 md:grid-cols-3' : pageLayout === 'spread' ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2');
              const cellPad = pageLayout === 'a4-row' ? 'p-2 gap-2' : (pageLayout === 'compact' ? 'p-2 gap-2' : 'p-5 gap-5');

              const cp = step.measurementConfig?.conditionPreset;
              const hasCondition = cp && ((cp.params && cp.params.length > 0) || cp.note);
              return (
                <div key={step.id} className="meas-step bg-white rounded-xl shadow-lg overflow-hidden">
                  <div className={`bg-blue-600 text-white ${pageLayout === 'compact' ? 'px-3 py-1.5 text-sm' : 'px-5 py-3'} font-bold flex items-center gap-2`}>
                    <Ruler className="w-4 h-4" /> {step.title}
                    {step.description && pageLayout !== 'compact' && <span className="text-blue-200 text-sm font-normal ml-2">— {step.description}</span>}
                  </div>
                  {/* 測定条件 */}
                  {hasCondition && (
                    <div className={`bg-purple-50 border-b border-purple-200 ${pageLayout === 'compact' ? 'px-3 py-1' : 'px-5 py-2'} text-purple-900`}>
                      <div className={`flex flex-wrap items-center gap-2 ${pageLayout === 'compact' ? 'text-xs' : 'text-xs'}`}>
                        <ListChecks className={pageLayout === 'compact' ? 'w-3 h-3' : 'w-3.5 h-3.5'}/>
                        <span className="font-bold">測定条件:</span>
                        {cp.params?.filter(p => p.key || p.value).map((p, i) => (
                          <span key={i} className="bg-white border border-purple-200 rounded px-1.5 py-0.5">
                            {p.key}: <span className="font-mono font-bold">{p.value}</span>
                          </span>
                        ))}
                      </div>
                      {cp.note && (
                        <div className={`mt-1 italic ${pageLayout === 'compact' ? 'text-xs' : 'text-xs'} whitespace-pre-wrap`}>
                          {cp.note}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ユニット別のダイアグラム＋結果カード */}
                  <div className={`grid ${gridCols} ${cellPad}`}>
                    {Array.from({ length: lot.quantity || 1 }).map((_, unitIdx) => {
                      const meas = getMeasForUnit(step.id, unitIdx);
                      const measValues = meas?.values || {};
                      const measCalcResults = meas?.calcResults || [];
                      // 矢印を実測値から評価
                      const arrowResults = (arrows || []).map(arr => {
                        const calcMap = {};
                        measCalcResults.forEach(cr => { if (cr?.id) calcMap[cr.id] = cr.result; });
                        const allValues = { ...measValues, ...calcMap };
                        const valA = Number(allValues[arr.sourceA]);
                        const valB = Number(allValues[arr.sourceB]);
                        const inputA = inputs.find(i => i.id === arr.sourceA);
                        const inputB = inputs.find(i => i.id === arr.sourceB);
                        let pos = arr.position;
                        if (!pos) {
                          if (inputA && inputB) pos = { x: (inputA.x + inputB.x) / 2, y: (inputA.y + inputB.y) / 2 };
                          else pos = { x: 50, y: 50 };
                        }
                        if (!Number.isFinite(valA) || !Number.isFinite(valB)) return { ...arr, pos, dir: null };
                        const threshold = Number(arr.threshold) || 0;
                        const diff = valA - valB;
                        let dir;
                        if (Math.abs(diff) <= threshold) dir = 'equal';
                        else if (diff > 0) dir = 'up';
                        else dir = 'down';
                        return { ...arr, pos, dir, diff };
                      });

                      // 8:2 ビジュアル横並びを使うモード:
                      //  - a4-row: 詰め込み (小さい診断図、複数ユニットを1ページに)
                      //  - spread: 1台/A4 (診断図を大きく、1ユニットでページ占有)
                      const isA4Row = pageLayout === 'a4-row';
                      const isSpread = pageLayout === 'spread';
                      const isHoriz = isA4Row || isSpread;
                      return (
                        <div key={unitIdx} className={`unit-card border rounded-xl overflow-hidden bg-slate-50 ${isHoriz ? 'flex flex-col' : ''}`}>
                          {/* ユニットヘッダー */}
                          <div className={`bg-slate-700 text-white ${pageLayout === 'compact' || isA4Row ? 'px-2 py-1 text-xs' : isSpread ? 'px-4 py-2 text-base' : 'px-4 py-2 text-sm'} font-bold flex justify-between items-center`}>
                            <span>#{unitIdx + 1} {lot.unitSerialNumbers?.[unitIdx] || ''}</span>
                            {measCalcResults.length > 0 && (
                              <span className={`px-2 py-0.5 rounded text-xs font-bold ${measCalcResults.every(c => c.isOk) ? 'bg-emerald-500' : 'bg-rose-500'}`}>
                                {measCalcResults.every(c => c.isOk) ? 'OK' : 'NG'}
                              </span>
                            )}
                          </div>

                          <div className={isHoriz ? 'flex flex-row' : ''}>
                          {/* ダイアグラムエリア */}
                          <div className={`unit-diagram relative bg-white ${isHoriz ? 'w-4/5 aspect-[4/3]' : `aspect-[4/3] ${pageLayout === 'compact' ? 'min-h-[120px]' : 'min-h-[200px]'}`} overflow-hidden`}
                            style={config?.diagramImage ? {
                              backgroundImage: `url(${config.diagramImage})`,
                              backgroundSize: 'contain',
                              backgroundRepeat: 'no-repeat',
                              backgroundPosition: 'center'
                            } : {}}>
                            {!config?.diagramImage && config?.layout === 'circle-4point' && (
                              <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
                                <circle cx="50" cy="50" r="35" fill="none" stroke="#cbd5e1" strokeWidth="0.3" strokeDasharray="1.5,1.5"/>
                              </svg>
                            )}
                            {inputs.map(inp => {
                              const val = measValues[inp.id];
                              const isFilled = val != null && val !== '';
                              // spread (1台/A4): 診断図が大きいので文字も大きく
                              const valFontSize = isSpread ? 'text-base' : (pageLayout === 'compact' || isA4Row) ? 'text-xs' : 'text-sm';
                              const valBox = isSpread ? 'h-9 px-3' : (pageLayout === 'compact' || isA4Row) ? 'h-5 px-1' : 'h-7 px-2';
                              const labelSize = isSpread ? 'text-xs' : (pageLayout === 'compact' || isA4Row) ? 'text-[7px]' : 'text-xs';
                              return (
                                <div key={inp.id} className="absolute flex flex-col items-center" style={{ left: `${inp.x}%`, top: `${inp.y}%`, transform: 'translate(-50%, -50%)' }}>
                                  <span className={`${labelSize} font-bold text-slate-500 mb-0.5 bg-white/90 px-1 rounded whitespace-nowrap`}>{inp.label}</span>
                                  <div className={`${valBox} flex items-center justify-center ${valFontSize} font-mono font-bold rounded border-2 ${isFilled ? 'border-emerald-400 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-slate-100 text-slate-400'}`}>
                                    {isFilled ? Number(val).toFixed(3) : '---'}
                                  </div>
                                </div>
                              );
                            })}
                            {/* 矢印表示 */}
                            {arrowResults.filter(a => a.dir).map((ar, ai) => {
                              const isUp = ar.dir === 'up';
                              const isEq = ar.dir === 'equal';
                              const ch = isEq ? '↔' : isUp ? '↗' : '↘';
                              const color = isEq ? 'text-slate-600 bg-slate-100 border-slate-300' : isUp ? 'text-emerald-700 bg-emerald-100 border-emerald-400' : 'text-rose-700 bg-rose-100 border-rose-400';
                              const fontSize = isSpread ? 'text-4xl' : (pageLayout === 'compact' || isA4Row) ? 'text-lg' : 'text-2xl';
                              return (
                                <div key={ai} className="absolute flex flex-col items-center z-20" style={{ left: `${ar.pos.x}%`, top: `${ar.pos.y}%`, transform: 'translate(-50%, -50%)' }}>
                                  <div className={`${color} ${fontSize} font-black px-1.5 rounded-full shadow border-2`} style={{ lineHeight: 1 }}>{ch}</div>
                                  {ar.label && <span className={`${isSpread ? 'text-xs' : (pageLayout === 'compact' || isA4Row) ? 'text-[7px]' : 'text-xs'} font-bold text-slate-700 bg-white/90 px-1 rounded mt-0.5 whitespace-nowrap shadow-sm`}>{ar.label}</span>}
                                </div>
                              );
                            })}
                          </div>

                          {/* 計算結果 — a4-row: 右に 20%、それ以外: 下に */}
                          <div className={`unit-calc bg-white ${isHoriz ? `w-1/5 border-l ${isSpread ? 'px-3 py-3 space-y-2' : 'px-2 py-1.5 space-y-1'} overflow-hidden` : `border-t ${pageLayout === 'compact' ? 'px-2 py-1.5 space-y-0.5' : 'px-4 py-3 space-y-2'}`}`}>
                            {calcs.map((calc, ci) => {
                              const cr = measCalcResults.find(c => c.id === calc.id) || measCalcResults[ci];
                              if (isHoriz) {
                                // 8:2 横並び時: 縦並びの計算カード (右パネル内で縦に積む)
                                const cardSizes = isSpread
                                  ? { label: 'text-sm', value: 'text-2xl', badge: 'text-xs px-1.5', unit: 'text-xs', tol: 'text-xs', pad: 'px-2 py-1.5' }
                                  : { label: 'text-xs', value: 'text-sm', badge: 'text-[8px] px-1', unit: 'text-[7px]', tol: 'text-[7px]', pad: 'px-1.5 py-1' };
                                return (
                                  <div key={calc.id || ci} className={`rounded border ${cr?.isOk === false ? 'border-rose-300 bg-rose-50/40' : cr?.isOk ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200'} ${cardSizes.pad}`}>
                                    <div className="flex items-center justify-between gap-1 mb-0.5">
                                      <span className={`${cardSizes.label} font-bold text-slate-700 truncate`}>{calc.label || '計算結果'}</span>
                                      {cr?.result != null && cr?.isOk != null && (
                                        <span className={`${cardSizes.badge} font-black rounded shrink-0 ${cr.isOk ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{cr.isOk ? 'OK' : 'NG'}</span>
                                      )}
                                    </div>
                                    <div className="flex items-baseline gap-0.5">
                                      <span className={`${cardSizes.value} font-mono font-black text-slate-800`}>{cr?.result != null ? cr.result.toFixed(cr?.precision ?? 4) : '---'}</span>
                                      <span className={`${cardSizes.unit} text-slate-500`}>{calc.unit || ''}</span>
                                    </div>
                                    <div className={`${cardSizes.tol} text-slate-400`}>{calc.toleranceLower != null ? `${calc.toleranceLower}~${calc.toleranceUpper}` : ''}</div>
                                  </div>
                                );
                              }
                              return (
                                <div key={calc.id || ci} className="flex items-center justify-between">
                                  <div className={pageLayout === 'compact' ? 'text-xs' : 'text-xs'}>
                                    <span className="font-bold text-slate-700">{calc.label || '計算結果'}</span>
                                    {pageLayout !== 'compact' && <span className="text-slate-400 ml-2">{calc.toleranceLower != null ? `${calc.toleranceLower}~${calc.toleranceUpper}` : ''} {calc.unit || ''}</span>}
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <span className={`${pageLayout === 'compact' ? 'text-sm' : 'text-lg'} font-mono font-black text-slate-800`}>{cr?.result != null ? cr.result.toFixed(cr?.precision ?? 4) : '---'}</span>
                                    {cr?.result != null && (
                                      <span className={`${pageLayout === 'compact' ? 'text-xs px-1' : 'text-xs px-2'} py-0.5 rounded font-bold ${cr.isOk ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                                        {cr.isOk ? 'OK' : 'NG'}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            }) : (
              <div className="bg-white rounded-xl shadow-lg p-10 text-center text-slate-400">この作業に測定項目はありません</div>
            )}

            {/* 通常検査項目のサマリー */}
            {steps.some(s => s.type !== 'measurement') && (
              <div className="bg-white rounded-xl shadow-lg overflow-hidden">
                <div className="bg-slate-600 text-white px-5 py-3 font-bold">検査項目サマリー</div>
                <div className="p-4">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b-2 border-slate-200">
                        <th className="text-left p-2 font-bold text-slate-600">検査項目</th>
                        {Array.from({ length: lot.quantity || 1 }).map((_, i) => (
                          <th key={i} className="text-center p-2 font-bold text-slate-600 w-16">#{i+1}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {steps.filter(s => s.type !== 'measurement').map((step, sIdx) => {
                        const stepIdx = steps.findIndex(s => s.id === step.id);
                        return (
                          <tr key={step.id} className="border-b border-slate-100 hover:bg-slate-50">
                            <td className="p-2 font-bold text-slate-700">{step.title}</td>
                            {Array.from({ length: lot.quantity || 1 }).map((_, i) => {
                              const task = lot.tasks?.[`${step.id}-${i}`] || lot.tasks?.[`${stepIdx}-${i}`];
                              return (
                                <td key={i} className="text-center p-2">
                                  {task?.status === 'completed' ? <span className="text-emerald-600 font-bold text-lg">✓</span> : task?.status === 'skipped' ? <span className="text-slate-400">－</span> : ''}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 判定 */}
            <div className="bg-white rounded-xl shadow-lg p-6 flex justify-between items-center">
              <div className="text-lg">判定: <span className="text-3xl font-bold ml-3">合格</span></div>
              <div className="text-sm text-slate-400">帳票番号：{customReportNo}</div>
            </div>
          </div>
        ) : (
        <div className="print-pages" id="report-preview-content">
          <div className="print-page">
            <div className="print-page-no">No. 1</div>
            <div className="flex justify-between items-start mb-2 border-b-2 border-black pb-2">
              <div>
                <div className="text-xs font-bold text-gray-500 mb-1">部品検査</div>
                <div className="text-xl font-serif font-bold">部品検査チェックシート</div>
              </div>
              <div className="flex gap-4">
                <div className="text-xs border border-black p-1 min-w-[100px]">
                  <div>完了: {toDateTimeJp(lot.completedAt || lot.updatedAt)}</div>
                </div>
                <div className="flex border border-black text-center text-xs h-14 items-stretch divide-x divide-black">
                  <div className="w-12 flex flex-col"><div className="bg-gray-100 border-b border-black px-1 py-0.5 text-xs">承認</div><div className="flex-1"></div></div>
                  <div className="w-12 flex flex-col"><div className="bg-gray-100 border-b border-black px-1 py-0.5 text-xs">職長</div><div className="flex-1"></div></div>
                  <div className="w-12 flex flex-col"><div className="bg-gray-100 border-b border-black px-1 py-0.5 text-xs">担当</div><div className="flex-1 flex items-center justify-center font-bold break-all p-1 text-xs leading-tight">{worker}</div></div>
                </div>
              </div>
            </div>
            {/* ヘッダー: 指図/品目コード/台数/機番/備考 を横一列 */}
            <div className="flex border border-black mb-2 text-xs items-stretch">
              <div className="border-r border-black flex items-center"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300">指図</span><span className="font-bold px-2">{lot.orderNo}</span></div>
              <div className="border-r border-black flex items-center"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300">品目コード</span><span className="font-bold px-2">{lot.model}</span></div>
              <div className="border-r border-black flex items-center"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300">台数</span><span className="px-2">{lot.quantity || 1}台</span></div>
              <div className="border-r border-black flex items-center flex-1 min-w-0"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300 shrink-0">機番</span><span className="px-2 truncate font-mono">{(lot.unitSerialNumbers || []).join(' / ') || '-'}</span></div>
              <div className="flex items-center flex-1 min-w-0"><span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-gray-300 shrink-0">備考</span><span className="px-2 truncate">{defects ? <span className="text-red-700 font-bold">{defects.replace(/\n/g, ' / ')}</span> : ''}</span></div>
            </div>
            {/* 適用品質規格 */}
            {lot.appliedStandard?.standardNo && lot.appliedStandard.source === 'qualityStandard' && (
              <div className="flex border border-black mb-2 text-xs items-stretch">
                <span className="bg-gray-100 px-1 py-1 text-xs font-bold border-r border-black">適用規格</span>
                <span className="font-bold px-2 border-r border-gray-300">{lot.appliedStandard.standardNo}</span>
                {lot.appliedStandard.revision && <span className="px-2 border-r border-gray-300">Rev.{lot.appliedStandard.revision}</span>}
                <span className="px-2 flex-1 truncate text-slate-700">{lot.appliedStandard.name}</span>
                {lot.appliedStandard.appliedAt && <span className="px-2 text-slate-500 border-l border-gray-300 text-xs">適用: {toDateShort(lot.appliedStandard.appliedAt)}</span>}
              </div>
            )}
            <table className="w-full border-collapse border border-black text-xs">
              <tbody>
                {Object.entries(stepsByCategory).map(([cat, catSteps]) => (
                  <React.Fragment key={cat}>
                    <tr className="bg-gray-200">
                      <td className="border border-black p-1 font-bold text-left pl-2 text-xs">{cat}</td>
                    </tr>
                    {catSteps.map(step => {
                      const stepIdx = steps.findIndex(s => s.id === step.id);
                      const isMeas = step.type === 'measurement' && step.measurementConfig;
                      const measInputs = isMeas ? (step.measurementConfig.inputs || []) : [];
                      const measCalcs = isMeas ? (step.measurementConfig.calculations || [{ id: 'default', label: '計算結果', method: step.measurementConfig.calculation, toleranceUpper: step.measurementConfig.toleranceUpper, toleranceLower: step.measurementConfig.toleranceLower, unit: step.measurementConfig.unit }]) : [];

                      if (!isMeas) {
                        // 通常の検査項目: 1行コンパクト (タイトル + 説明 + 全台の ✓/－ をインライン)
                        const qty = lot.quantity || 1;
                        const marks = Array.from({ length: qty }).map((_, i) => {
                          const task = lot.tasks?.[`${step.id}-${i}`] || lot.tasks?.[`${stepIdx}-${i}`];
                          if (task?.status === 'completed') return '✓';
                          if (task?.status === 'skipped') return '－';
                          return '';
                        });
                        const allOk = marks.every(m => m === '✓' || m === '－');
                        return (
                          <tr key={step.id}>
                            <td className="border border-black p-1 align-middle">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-bold whitespace-nowrap">{step.title}</span>
                                <span className="text-gray-600 flex-1 truncate">{step.description || ''}</span>
                                <span className="flex gap-0.5 shrink-0 font-mono">
                                  {marks.map((m, i) => (
                                    <span key={i} className={`w-3 text-center font-bold ${m === '✓' ? 'text-emerald-700' : m === '－' ? 'text-slate-400' : 'text-rose-500'}`}>{m || '×'}</span>
                                  ))}
                                </span>
                                <span className={`text-xs font-bold px-1.5 py-0.5 rounded shrink-0 ${allOk ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{allOk ? 'OK' : '未'}</span>
                              </div>
                            </td>
                          </tr>
                        );
                      }

                      // 測定項目: 各台分を [プレビュー(値オーバーレイ) | 計算結果] の 8:2 横並び1行
                      const cfg = step.measurementConfig;
                      const cp = cfg?.conditionPreset;
                      const hasCondition = cp && ((cp.params && cp.params.length > 0) || cp.note);
                      return (
                        <React.Fragment key={step.id}>
                          {/* 測定項目ヘッダー */}
                          <tr className="bg-blue-50">
                            <td className="border border-black p-1 font-bold text-xs pl-2">📐 {step.title} {step.description ? `— ${step.description}` : ''}</td>
                          </tr>
                          {/* 測定条件 */}
                          {hasCondition && (
                            <tr className="bg-purple-50">
                              <td className="border border-black px-2 py-0.5 text-[8px] text-purple-900">
                                <span className="font-bold">測定条件:</span>
                                {cp.params?.filter(p => p.key || p.value).map((p, i) => (
                                  <span key={i} className="ml-2">{p.key}: <span className="font-mono font-bold">{p.value}</span></span>
                                ))}
                                {cp.note && <span className="ml-2 italic">— {cp.note.replace(/\n/g, ' ')}</span>}
                              </td>
                            </tr>
                          )}
                          {/* 各ユニットを1行ずつ: 左にプレビュー+値、右に計算結果 */}
                          {Array.from({ length: lot.quantity || 1 }).map((_, unitIdx) => {
                            const meas = getMeasForUnit(step.id, unitIdx);
                            const measValues = meas?.values || {};
                            const calcResults = meas?.calcResults && meas.calcResults.length > 0
                              ? meas.calcResults
                              : measCalcs.map(c => ({ ...c, result: null, isOk: null }));
                            const unitLabel = (lot.quantity || 1) > 1 ? `#${unitIdx + 1} ${lot.unitSerialNumbers?.[unitIdx] || ''}` : '';
                            return (
                              <tr key={unitIdx}>
                                <td className="border border-black p-2 bg-white">
                                  <TableReportDiagram config={cfg} measValues={measValues} calcResults={calcResults} unitLabel={unitLabel} />
                                </td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
            <div className="mt-4 border-t-2 border-black pt-2 flex justify-between text-xs">
              <div>判定: <span className="text-xl font-bold ml-2">合格</span></div>
            </div>
            <div className="print-report-no">帳票番号：{customReportNo}</div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
};

export { ReportPreview };
