// 目的: 「履歴 → 完了ロットの一覧(期間・担当・不良の絞り込み・グリッドとリスト・成績表・時間と測定の編集)」 と、教育中の作業が入ったロットの判定 lotHasTraineeWork
// 入力: props(lots・workers・templates・saveData・onEditLot・onDeleteLot)
// 出力: 画面(JSX)。削除・編集は props の関数と saveData を呼ぶ
// 呼ぶ人: src/App.jsx(履歴タブ)
// 触る外の物: なし(保存と削除は呼ぶ側の関数。司令塔からの ?q= の絞り込みを URL から読むだけ)
// 確かめ方: npm test・エミュレータの画面比較(shot-report-k9.mjs の完了履歴・成績表・測定結果の編集)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useMemo } from 'react';
import { LayoutGrid, X, CheckSquare, CalendarDays, Search, LayoutList, Upload, Download, Printer, Clock, Ruler, Pencil, Trash2, ClipboardList, User, RotateCcw } from 'lucide-react';
import { resolveItemName } from '../../domain/itemMaster.js';
import { settleSaveBriefly, mayCloseAfterSave, SAVE_REFUSED_MESSAGE } from '../../domain/settleSave.js';
import { formatTime } from '../../domain/formatTime.js';
import { lotOnceKeysOf } from '../../domain/lotOnce.js';
import { localYMD, csvCell } from '../../domain/ymdCsv.js';
import { EditMeasurementModal } from './EditMeasurementModal.jsx';
import { EditTimeModal } from './EditTimeModal.jsx';
import { ReportPreview } from './ReportPreview.jsx';
import { CustomCompactGrid } from '../../ui/CustomCompactGrid.jsx';

// 🎓 P155 このロットに「教育中として記録された作業」が入っているか (記録 = task.trainee)。製品 App.jsx と同じ1行。
//   ⚠今その人が教育中か (workers[].trainee) ではない。卒業しても過去の記録の🎓は残るのが正しい。
const lotHasTraineeWork = (lot) => Object.values(lot?.tasks || {}).some(t => t && t.trainee === true);

// 🏷 settings は 品目名簿(品目コード → 品名)を引くために受け取る(2026-09-21)。
const HistoryView = ({ lots, workers, templates, settings = null, saveData, onEditLot, onDeleteLot }) => {
  const completedLots = lots.filter(l => l.location === 'completed' || l.status === 'completed');
  const [viewMode, setViewMode] = useState('grid');
  const [reportLot, setReportLot] = useState(null);
  const [editingTimeLot, setEditingTimeLot] = useState(null);
  const [editingMeasLot, setEditingMeasLot] = useState(null);
  const [viewGridLot, setViewGridLot] = useState(null); // 完了ロットを作業画面の工程×台表で閲覧（読み取り専用）
  const [confirmModal, setConfirmModal] = useState({ isOpen: false, title: '', message: '', action: null });

  const getTodayStr = () => { const d = new Date(); const pad = (n) => n.toString().padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const [filterStartDate, setFilterStartDate] = useState(() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return localYMD(d); });
  const [filterEndDate, setFilterEndDate] = useState(getTodayStr());
  const [searchQuery, setSearchQuery] = useState('');
  // 司令塔(工場統合管理アプリ)からの深掘りリンク: ?q=指図番号 で起動したら検索欄に反映し、その指図に絞り込んで開く。
  useEffect(() => { try { const q = new URLSearchParams(window.location.search).get('q'); if (q) setSearchQuery(q); } catch (e) { /* noop */ } }, []);
  const [filterWorker, setFilterWorker] = useState('');
  const [filterDefect, setFilterDefect] = useState('all'); // 'all' | 'with' | 'without'

  const toMs = (val) => { if (!val) return 0; if (typeof val === 'number') return val; if (val.seconds) return val.seconds * 1000 + (val.nanoseconds || 0) / 1e6; if (val.toMillis) return val.toMillis(); const t = new Date(val).getTime(); return isNaN(t) ? 0 : t; };
  // 完了日時は completedAt(完了時に焼き付け)を最優先。updatedAt は保存の度に動くため、完了後の編集で別月へ消える/最新側へ飛ぶのを防ぐ。
  const compMs = (lot) => toMs(lot.completedAt) || toMs(lot.updatedAt) || toMs(lot.createdAt);

  const triggerDelete = (id) => { setConfirmModal({ isOpen: true, title: '削除確認', message: '履歴を削除しますか？この操作は元に戻せません。', action: () => { onDeleteLot(id); setConfirmModal(p => ({ ...p, isOpen: false })); } }); };

  const filteredCompletedLots = useMemo(() => {
    let start = 0, end = Infinity;
    // 📅 2026-11-10: 'YYYY-MM-DD' だけだと UTC の0時(日本の9:00)になり、始まりの日の朝 9 時前の完了が履歴に出なかった。端末の日付の0時から数える
    if (filterStartDate) start = new Date(filterStartDate + 'T00:00:00').getTime();
    if (filterEndDate) { const endDate = new Date(filterEndDate + 'T00:00:00'); endDate.setHours(23, 59, 59, 999); end = endDate.getTime(); }
    const lowerQuery = searchQuery.toLowerCase();
    return completedLots.filter(lot => {
      const ts = compMs(lot);
      if (ts < start || ts > end) return false;
      if (searchQuery && !((lot.orderNo && lot.orderNo.toLowerCase().includes(lowerQuery)) || (lot.model && lot.model.toLowerCase().includes(lowerQuery)))) return false;
      if (filterWorker && lot.workerId !== filterWorker) return false;
      if (filterDefect !== 'all') {
        const hasDefect = (lot.interruptions || []).some(i => i.type === 'defect');
        if (filterDefect === 'with' && !hasDefect) return false;
        if (filterDefect === 'without' && hasDefect) return false;
      }
      return true;
    });
  }, [completedLots, filterStartDate, filterEndDate, searchQuery, filterWorker, filterDefect]);

  const allSortedCompletedLots = useMemo(() => [...filteredCompletedLots].sort((a, b) => compMs(b) - compMs(a)), [filteredCompletedLots]);
  // 表示上限 (パフォーマンス対策、ユーザは「もっと見る」で拡張可能)
  const [displayLimit, setDisplayLimit] = useState(100);
  const sortedCompletedLots = useMemo(() => allSortedCompletedLots.slice(0, displayLimit), [allSortedCompletedLots, displayLimit]);
  const hasMore = allSortedCompletedLots.length > displayLimit;

  const downloadCSV = () => {
    const headers = ['完了日時', '品目コード', '指図番号', 'ユニットNo', 'カテゴリ', '検査項目', '結果', '作業者', '実績時間(秒)', '目標時間(秒)', '達成率(%)'];
    const rows = [];
    sortedCompletedLots.forEach(lot => {
      const d = new Date(compMs(lot) || Date.now());
      const dateStr = isNaN(d.getTime()) ? '-' : d.toLocaleString();
      (lot.steps || []).forEach((step, sIdx) => {
        // ロット1回(段取り)工程: 台ではなく回数(lot-k)。ユニットNoは「回N」で台(#N)と区別 (取込側も対応)
        if (step.lotOnce) {
          lotOnceKeysOf(lot.tasks || {}, step).forEach((key, k) => {
            const task = lot.tasks[key];
            if (task?.status === 'completed' || task?.status === 'skipped') {
              const eff = task.duration > 0 ? Math.round(((step.targetTime || 60) / task.duration) * 100) : 0;
              const wName = workers.find(w => w.id === task.workerId)?.name || task.workerName || '-';
              rows.push([dateStr, lot.model, lot.orderNo, `回${k + 1}`, step.category || '', step.title, task.status === 'completed' ? 'OK' : 'N/A', wName, task.duration || 0, step.targetTime || 60, eff]);
            }
          });
          return;
        }
        for (let i = 0; i < (lot.quantity || 1); i++) {
          const task = lot.tasks?.[`${step.id}-${i}`] || lot.tasks?.[`${sIdx}-${i}`];
          if (task?.status === 'completed' || task?.status === 'skipped') {
            const eff = task.duration > 0 ? Math.round(((step.targetTime || 60) / task.duration) * 100) : 0;
            const wName = workers.find(w => w.id === task.workerId)?.name || task.workerName || '-';
            rows.push([dateStr, lot.model, lot.orderNo, `#${i + 1}`, step.category || '', step.title, task.status === 'completed' ? 'OK' : 'N/A', wName, task.duration || 0, step.targetTime || 60, eff]);
          }
        }
      });
    });
    const blob = new Blob(["\uFEFF" + headers.map(csvCell).join(',') + '\n' + rows.map(r => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `history_${Date.now()}.csv`; link.click();
  };

  const handleHistoryCsvUpload = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const text = event.target.result;
      const csvRows = text.split(/\r\n|\n/).map(row => row.split(','));
      if (csvRows.length < 2) { alert("CSVのデータがありません。"); return; }
      const hdrs = csvRows[0].map(h => h.replace(/^"|"$/g, '').trim());
      if (hdrs[0] && hdrs[0].charCodeAt(0) === 0xFEFF) hdrs[0] = hdrs[0].substring(1);
      const idxOrderNo = hdrs.indexOf('指図番号'), idxUnitNo = hdrs.indexOf('ユニットNo'), idxTitle = hdrs.indexOf('検査項目'), idxCategory = hdrs.indexOf('カテゴリ'), idxDuration = hdrs.indexOf('実績時間(秒)'), idxWorker = hdrs.indexOf('作業者'), idxResult = hdrs.indexOf('結果');
      if (idxOrderNo === -1 || idxUnitNo === -1 || idxTitle === -1) { alert("CSV形式が正しくありません。必須列（指図番号、ユニットNo、検査項目）が見つかりません。"); return; }
      const updates = {};
      for (let i = 1; i < csvRows.length; i++) {
        const row = csvRows[i]; if (row.length < hdrs.length) continue;
        const getVal = (idx) => idx !== -1 && row[idx] ? row[idx].replace(/^"|"$/g, '').trim() : '';
        const orderNo = getVal(idxOrderNo), unitNo = getVal(idxUnitNo), title = getVal(idxTitle), category = getVal(idxCategory), duration = parseInt(getVal(idxDuration), 10) || 0, workerName = getVal(idxWorker);
        const isSkip = getVal(idxResult) === 'N/A'; // P080: 結果=N/A は『該当なし(対象外)』由来 → completed に戻さない
        if (!orderNo || !unitNo || !title) continue;
        const matchLot = completedLots.find(l => l.orderNo === orderNo); if (!matchLot) continue;
        if (!updates[matchLot.id]) updates[matchLot.id] = { tasks: JSON.parse(JSON.stringify(matchLot.tasks || {})) };
        const stepIndex = (matchLot.steps || []).findIndex(s => s.title === title && (category ? s.category === category : true)); if (stepIndex === -1) continue;
        const step = matchLot.steps[stepIndex];
        // CSV取込で時刻情報がない場合は、ロットの completedAt or updatedAt を流用 (台/回数 共通)
        const importEndTs = (typeof matchLot.completedAt === 'number' ? matchLot.completedAt : null) || Date.now();
        // ロット1回(段取り)工程: ユニットNo「回N」を回数キー(lot-k)に書き戻す
        if (unitNo.startsWith('回') && step.lotOnce) {
          const occ = parseInt(unitNo.substring(1), 10) - 1;
          if (isNaN(occ) || occ < 0) continue;
          const loKey = `${step.id}-lot-${occ}`;
          const ex = updates[matchLot.id].tasks[loKey];
          const loSkip = isSkip || ex?.status === 'skipped';
          updates[matchLot.id].tasks[loKey] = {
            ...(ex || { startTime: null }), status: loSkip ? 'skipped' : 'completed', duration,
            ...(loSkip ? { skipReason: ex?.skipReason || '該当なし(対象外)', skipAt: ex?.skipAt || importEndTs } : {}),
            workerName: workerName !== '-' ? workerName : (ex?.workerName || ''),
            firstStartTime: ex?.firstStartTime || ex?.startTime || (duration > 0 ? importEndTs - duration * 1000 : importEndTs),
            endTime: ex?.endTime || importEndTs,
          };
          continue;
        }
        let unitIdx = -1; if (unitNo.startsWith('#')) unitIdx = parseInt(unitNo.substring(1), 10) - 1;
        if (unitIdx === -1 || unitIdx >= (matchLot.quantity || 1)) continue;
        const taskKey1 = `${step.id}-${unitIdx}`, taskKey2 = `${stepIndex}-${unitIdx}`;
        const existingTask = updates[matchLot.id].tasks[taskKey1] || updates[matchLot.id].tasks[taskKey2];
        const actualKey = updates[matchLot.id].tasks[taskKey1] ? taskKey1 : taskKey2;
        // CSV取込で時刻情報がない場合は、ロットの completedAt or updatedAt を流用
        const importEnd = (typeof matchLot.completedAt === 'number' ? matchLot.completedAt : null) || Date.now();
        const nSkip = isSkip || existingTask?.status === 'skipped';
        updates[matchLot.id].tasks[actualKey] = {
          ...(existingTask || { startTime: null }),
          status: nSkip ? 'skipped' : 'completed',
          duration,
          ...(nSkip ? { skipReason: existingTask?.skipReason || '該当なし(対象外)', skipAt: existingTask?.skipAt || importEnd } : {}),
          workerName: workerName !== '-' ? workerName : (existingTask?.workerName || ''),
          // CSV から復元したタスクには時刻が無い → 既存値があれば優先、無ければ ロット完了時刻ベースで埋める
          firstStartTime: existingTask?.firstStartTime || existingTask?.startTime || (duration > 0 ? importEnd - duration * 1000 : importEnd),
          endTime: existingTask?.endTime || importEnd,
        };
      }
      const updateLotIds = Object.keys(updates);
      if (updateLotIds.length === 0) { alert("更新対象のデータが見つかりませんでした。"); return; }
      if (confirm(`${updateLotIds.length}件のロットの実績を更新します。よろしいですか？`)) {
        // P081: 1件失敗しても残りを続け、何件入って何件落ちたかを出す
        let okN = 0; const failed = [];
        for (const lotId of updateLotIds) {
          try { await saveData('lots', lotId, { tasks: updates[lotId].tasks }); okN++; }
          catch (err) { failed.push(lotId); console.error('CSV実績取込の保存に失敗', lotId, err); }
        }
        alert(failed.length
          ? `更新: 成功 ${okN}件 / 失敗 ${failed.length}件\n\n失敗したロット: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? ' ほか' : ''}\n通信を確認して、同じCSVでもう一度取り込んでください（成功済みは上書きされるだけです）。`
          : `更新が完了しました。（${okN}件）`);
      }
      e.target.value = ''; // ⚠同じファイルを選び直せるよう必ず空にする(失敗時も)
    };
    reader.readAsText(file);
  };

  return (
    <div data-fs="tables" className="h-full flex flex-col p-6 overflow-hidden">
      {confirmModal.isOpen && (
        <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-sm w-full">
            <h3 className="text-lg font-bold mb-2">{confirmModal.title}</h3>
            <p className="text-sm text-slate-600 mb-4">{confirmModal.message}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmModal(p => ({ ...p, isOpen: false }))} className="px-4 py-2 text-slate-600 font-bold border rounded hover:bg-slate-50">キャンセル</button>
              <button onClick={confirmModal.action} className="px-4 py-2 bg-red-600 text-white font-bold rounded shadow hover:bg-red-700">削除</button>
            </div>
          </div>
        </div>
      )}
      {viewGridLot && (
        <div className="fixed inset-0 z-[120] bg-black/60 flex items-center justify-center p-4" onClick={() => setViewGridLot(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-3 bg-slate-800 text-white flex items-center justify-between shrink-0">
              <div className="font-black flex items-center gap-2"><LayoutGrid className="w-5 h-5"/> 作業表（閲覧）— {viewGridLot.model} <span className="text-slate-300 font-normal">/ 指図 {viewGridLot.orderNo} / {viewGridLot.quantity}台</span></div>
              <button onClick={() => setViewGridLot(null)} className="hover:bg-white/20 rounded-full p-1.5"><X className="w-5 h-5"/></button>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-50">
              <div className="text-xs text-slate-500 mb-2">※ 閲覧専用です（ここからは変更できません）。✓完了 ▶作業中 修正=やり直し NG –該当なし。</div>
              <CustomCompactGrid localSteps={viewGridLot.steps || []} lot={viewGridLot} tasks={viewGridLot.tasks || {}} batchStartTimes={{}} globalNextTask={null} getTaskStatusColor={() => ''} formatTime={formatTime} activeCustomTaskKey={null} onCellClick={() => {}} onBatchClick={() => {}} onSkipRow={() => {}} />
            </div>
          </div>
        </div>
      )}
      {reportLot && <ReportPreview lot={reportLot} workers={workers} onClose={() => setReportLot(null)} />}
      {/* 🚨 開いた瞬間の写しでなく **生きたロット** を渡す(2026-08-30)。写しのまま居座ると、
             保存が届いていなくても画面は「済み」に見え、他の端末が書いた新しい値も古い写しで押し戻す。
             ⚠一覧から消えた時(削除・絞り込みの外)は写しへ戻す。画面が突然空になる方が危ない。
             ⚠onSave は保存の約束を **返す**(閉じるのはモーダル側。失敗したら閉じない)。 */}
      {editingTimeLot && <EditTimeModal lot={(lots || []).find(l => l && l.id === editingTimeLot.id) || editingTimeLot} onClose={() => setEditingTimeLot(null)} onSave={(data) => saveData('lots', editingTimeLot.id, data)} />}
      {editingMeasLot && <EditMeasurementModal lot={(lots || []).find(l => l && l.id === editingMeasLot.id) || editingMeasLot} onClose={() => setEditingMeasLot(null)} onSave={(data) => saveData('lots', editingMeasLot.id, data)} />}

      <div className="flex flex-wrap justify-between items-center bg-white p-3 rounded-xl shadow-sm border border-slate-200 shrink-0 gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-xl font-bold text-slate-800 ml-2"><CheckSquare className="text-blue-600" /> 完了履歴</div>
          <div className="h-6 w-px bg-slate-300 mx-2 hidden md:block"></div>
          <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-lg border">
            <CalendarDays className="w-4 h-4 text-slate-500 ml-1" />
            <input type="date" value={filterStartDate} onChange={(e) => setFilterStartDate(e.target.value)} className="bg-transparent text-sm font-bold text-slate-700 outline-none" />
            <span className="text-slate-400">~</span>
            <input type="date" value={filterEndDate} onChange={(e) => setFilterEndDate(e.target.value)} className="bg-transparent text-sm font-bold text-slate-700 outline-none" />
          </div>
          <div className="flex items-center gap-2 bg-white px-2 py-1.5 rounded-lg border shadow-sm">
            <Search className="w-4 h-4 text-slate-400" />
            <input type="text" placeholder="指図・品目で検索..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="text-sm outline-none w-32 md:w-48 font-bold text-slate-700" />
          </div>
          <select value={filterWorker} onChange={(e) => setFilterWorker(e.target.value)} className="bg-white border rounded-lg px-2 py-1.5 text-sm font-bold text-slate-700 shadow-sm">
            <option value="">作業者: 全員</option>
            {workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <select value={filterDefect} onChange={(e) => setFilterDefect(e.target.value)} className="bg-white border rounded-lg px-2 py-1.5 text-sm font-bold text-slate-700 shadow-sm">
            <option value="all">不具合: 全て</option>
            <option value="with">不具合あり</option>
            <option value="without">不具合なし</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex bg-slate-100 rounded p-1">
            <button onClick={() => setViewMode('grid')} className={`p-1.5 rounded ${viewMode === 'grid' ? 'bg-white shadow text-blue-600' : 'text-slate-400 hover:text-slate-600'}`} title="グリッド表示"><LayoutGrid className="w-5 h-5" /></button>
            <button onClick={() => setViewMode('list')} className={`p-1.5 rounded ${viewMode === 'list' ? 'bg-white shadow text-blue-600' : 'text-slate-400 hover:text-slate-600'}`} title="リスト表示"><LayoutList className="w-5 h-5" /></button>
          </div>
          <label className="cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 rounded-lg font-bold flex items-center gap-2 text-sm shadow-sm">
            <Upload className="w-4 h-4" /> CSV取込
            <input type="file" accept=".csv" className="hidden" onChange={handleHistoryCsvUpload} />
          </label>
          <button onClick={downloadCSV} className="bg-slate-800 hover:bg-slate-700 text-white px-3 py-2 rounded-lg font-bold flex items-center gap-2 text-sm shadow-sm"><Download className="w-4 h-4" /> CSV出力</button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {viewMode === 'grid' ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 items-start pb-10">
            {sortedCompletedLots.map(lot => (
              <div key={lot.id} className="bg-white border rounded-xl p-4 shadow-sm flex flex-col gap-2 h-auto hover:shadow-md transition-shadow">
                {/* 🧹 2026-09-23: 品目コードと品名を1つの塊に。縮まない6つの押す物に挟まれて コードが1文字ずつ縦に並んでいた(1024〜1600px)。押す物は下の段へ(44px) */}
                <div className="flex flex-col gap-2">
                  <div className="min-w-0">
                  <div className="font-bold text-lg text-slate-800 break-all">{lot.model}</div>
                  {/* 🏷 品名(品目テキスト)。品目コードだけでは何の部品か分からない(2026-09-21 清水さん) */}
                  {resolveItemName(lot.model, lot.modelText, settings?.itemMaster) ? (
                    <div className="text-xs text-slate-600 break-all" data-history-card-model-text>{resolveItemName(lot.model, lot.modelText, settings?.itemMaster)}</div>
                  ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5 [&>button]:inline-flex [&>button]:min-h-11 [&>button]:min-w-11 [&>button]:items-center [&>button]:justify-center" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => setViewGridLot(lot)} className="p-1.5 border rounded hover:bg-indigo-50 text-indigo-600 transition-colors" title="作業表で見る（工程×台）"><LayoutGrid className="w-4 h-4" /></button>
                    <button onClick={() => setReportLot(lot)} className="p-1.5 border rounded hover:bg-green-50 text-green-600 transition-colors" title="成績表プレビュー"><Printer className="w-4 h-4" /></button>
                    <button onClick={() => setEditingTimeLot(lot)} className="p-1.5 border rounded hover:bg-amber-50 text-amber-600 transition-colors" title="作業時間編集"><Clock className="w-4 h-4" /></button>
                    <button onClick={() => setEditingMeasLot(lot)} className="p-1.5 border rounded hover:bg-emerald-50 text-emerald-600 transition-colors" title="測定結果編集"><Ruler className="w-4 h-4" /></button>
                    <button onClick={() => onEditLot(lot)} className="p-1.5 border rounded hover:bg-blue-50 transition-colors" title="詳細編集"><Pencil className="w-4 h-4 text-slate-500" /></button>
                    <button onClick={() => triggerDelete(lot.id)} className="p-1.5 border rounded hover:bg-rose-50 transition-colors" title="削除"><Trash2 className="w-4 h-4 text-red-500" /></button>
                  </div>
                </div>
                <div className="text-sm text-slate-600">指図: <span className="font-bold">{lot.orderNo}</span> | <span className="bg-slate-100 px-1.5 rounded">{lot.quantity}台</span></div>
                {/* P082: どのテンプレで検査したか(製品 App.jsx:43955 と同じ札) */}
                <div className="flex items-center gap-1 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-1 w-fit max-w-full" title={templates?.find(t => t.id === lot.templateId)?.name || ''} data-history-card-template>
                  <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{templates?.find(t => t.id === lot.templateId)?.name || '(テンプレ不明)'}</span>
                </div>
                <div className="text-xs text-slate-500 flex items-center gap-1"><User className="w-3 h-3" /> {workers.find(w => w.id === lot.workerId)?.name || '未割当'}{lotHasTraineeWork(lot) && <span className="text-amber-600 font-bold" title="教育中として記録された作業が含まれます（標準時間などの「ものさし」からは外しています）">🎓</span>}</div>
                <div className="text-xs font-mono text-slate-600 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {formatTime(lot.tasks ? Object.values(lot.tasks).reduce((s, t) => s + (t.status === 'completed' ? (t.duration || 0) : 0), 0) : Math.floor((lot.totalWorkTime || 0) / 1000))}
                </div>
                <div className="text-xs text-slate-400 mt-auto pt-3 border-t flex items-center justify-between gap-2">
                  <span>{compMs(lot) ? new Date(compMs(lot)).toLocaleString() : '-'}</span>
                  <button onClick={async (e) => {
                    e.stopPropagation();
                    if (!confirm(`このロット（${lot.model} / ${lot.orderNo}）を検査リストへ復帰しますか？\n完了を取り消し、再度作業ができるようになります（実績は残ります）。`)) return;
                    // 🚨 P014(製品 SS-201 と同じ形): 失敗したら押した人に知らせる。黙って完了のまま残さない。
                    const r = await settleSaveBriefly(saveData('lots', lot.id, { status: 'paused', location: lot.mapZoneId ? 'planned' : 'arrival', completedAt: null }));
                    if (!mayCloseAfterSave(r)) { alert(SAVE_REFUSED_MESSAGE); return; }
                  }} className="text-xs bg-amber-100 text-amber-700 hover:bg-amber-200 min-h-11 px-2 rounded font-bold flex items-center gap-1 shrink-0" title="完了を取り消して検査リストへ戻す"><RotateCcw className="w-3 h-3"/> 検査リストへ復帰</button>
                </div>
              </div>
            ))}
            {sortedCompletedLots.length === 0 && <div className="col-span-full text-center py-20 text-slate-400">表示するデータがありません</div>}
            {hasMore && (
              <div className="col-span-full text-center py-4">
                <button onClick={() => setDisplayLimit(prev => prev + 100)} className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg font-bold shadow-sm">
                  もっと見る (残り {allSortedCompletedLots.length - displayLimit} 件)
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-lg shadow border overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 sticky top-0 z-10 shadow-sm text-xs text-slate-500 uppercase">
                <tr><th className="p-3 font-bold border-b">完了日時</th><th className="p-3 font-bold border-b">指図番号</th><th className="p-3 font-bold border-b">品目コード</th><th className="p-3 font-bold border-b">テンプレート</th><th className="p-3 font-bold border-b text-center">台数</th><th className="p-3 font-bold border-b">作業者</th><th className="p-3 font-bold border-b">実績時間</th><th className="p-3 font-bold border-b text-right">操作</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {sortedCompletedLots.map(lot => {
                  const totalActual = lot.tasks ? Object.values(lot.tasks).reduce((s, t) => s + (t.status === 'completed' ? (t.duration || 0) : 0), 0) : Math.floor((lot.totalWorkTime || 0) / 1000);
                  return (
                  <tr key={lot.id} className="hover:bg-slate-50 transition-colors">
                    <td className="p-3 text-slate-500 text-xs whitespace-nowrap">{compMs(lot) ? new Date(compMs(lot)).toLocaleString() : '-'}</td>
                    <td className="p-3 font-bold text-slate-800">{lot.orderNo}</td>
                    <td className="p-3 font-bold text-slate-700">
                      {lot.model}
                      {/* 🏷 品名(品目テキスト)。品目コードだけでは何の部品か分からない(2026-09-21 清水さん) */}
                      {resolveItemName(lot.model, lot.modelText, settings?.itemMaster) ? (
                        <div className="text-xs font-normal text-slate-500 truncate max-w-[14rem]" data-history-table-model-text title={resolveItemName(lot.model, lot.modelText, settings?.itemMaster)}>{resolveItemName(lot.model, lot.modelText, settings?.itemMaster)}</div>
                      ) : null}
                    </td>
                    <td className="p-3"><span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5" title={templates?.find(t => t.id === lot.templateId)?.name || ''} data-history-table-template><ClipboardList className="w-3 h-3 shrink-0" />{templates?.find(t => t.id === lot.templateId)?.name || '(不明)'}</span></td>
                    <td className="p-3 text-center"><span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-xs">{lot.quantity}台</span></td>
                    <td className="p-3 text-xs text-slate-600">{workers.find(w => w.id === lot.workerId)?.name || '未割当'}{lotHasTraineeWork(lot) && <span className="text-amber-600 font-bold ml-1" title="教育中として記録された作業が含まれます（標準時間などの「ものさし」からは外しています）">🎓</span>}</td>
                    <td className="p-3 font-mono text-sm">{formatTime(totalActual)}</td>
                    <td className="p-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button onClick={() => setViewGridLot(lot)} className="p-1.5 border rounded hover:bg-indigo-50 text-indigo-600 bg-white transition-colors" title="作業表で見る（工程×台）"><LayoutGrid className="w-4 h-4" /></button>
                        <button onClick={async () => {
                          if (!confirm(`このロット（${lot.model} / ${lot.orderNo}）を検査リストへ復帰しますか？\n完了を取り消し、再度作業ができるようになります（実績は残ります）。`)) return;
                          // 🚨 P014: 上のカードと必ず同じ形(片方だけ直すと「表からは戻せない」が残る)
                          const r = await settleSaveBriefly(saveData('lots', lot.id, { status: 'paused', location: lot.mapZoneId ? 'planned' : 'arrival', completedAt: null }));
                          if (!mayCloseAfterSave(r)) { alert(SAVE_REFUSED_MESSAGE); return; }
                        }} className="p-1.5 border rounded hover:bg-amber-50 text-amber-600 bg-white transition-colors" title="検査リストへ復帰（完了を取り消す）"><RotateCcw className="w-4 h-4" /></button>
                        <button onClick={() => setReportLot(lot)} className="p-1.5 border rounded hover:bg-green-50 text-green-600 bg-white transition-colors" title="成績表プレビュー"><Printer className="w-4 h-4" /></button>
                        <button onClick={() => setEditingTimeLot(lot)} className="p-1.5 border rounded hover:bg-amber-50 text-amber-600 bg-white transition-colors" title="作業時間編集"><Clock className="w-4 h-4" /></button>
                        <button onClick={() => setEditingMeasLot(lot)} className="p-1.5 border rounded hover:bg-emerald-50 text-emerald-600 bg-white transition-colors" title="測定結果編集"><Ruler className="w-4 h-4" /></button>
                        <button onClick={() => onEditLot(lot)} className="p-1.5 border rounded hover:bg-blue-50 text-slate-500 bg-white transition-colors" title="詳細編集"><Pencil className="w-4 h-4" /></button>
                        <button onClick={() => triggerDelete(lot.id)} className="p-1.5 border rounded hover:bg-rose-50 text-rose-500 bg-white transition-colors" title="削除"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {sortedCompletedLots.length === 0 && <tr><td colSpan="8" className="p-8 text-center text-slate-400">表示するデータがありません</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export { HistoryView };
