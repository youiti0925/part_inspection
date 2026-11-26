// 目的: 「ロット → 検査リストの同じ指図のまとめ札」 検査リストで同じ指図番号のロットを1枚にまとめて出す札(状態の色・月日の表示を含む)
// 入力: 同じ指図のロットの一覧・workers・templates ほか(props)
// 出力: 描いた札の画面
// 呼ぶ人: src/features/lots/InspectionListView(検査リスト)
// 触る外の物: 何も触らない(表示だけ)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { ClipboardList, Pencil, Trash2 } from 'lucide-react';
import { isTemplateSkippedLot } from '../../domain/templateSkip.js';
import { arrivalWhenOf } from '../../domain/contactBoard.js';
import { arrivalForWhen } from '../../domain/arrivalSplits.js';
import { computeLotProgress } from '../../domain/lotProgress.js';
import { toMsAny } from '../../domain/measureWindow.js';
import { fmtDue } from '../../domain/dueFormat.js';

// ============================================================================
// 📦 指図ごとにまとめる(検査リスト)。清水さん(2026-09-06)。製品検査と同じ形(到着予定の口は部品検査に無い)。
//   🚨 数字を作らない: 状態は checkLotProcessing / computeLotProgress と同じ読み方、担当は作業中タスクの workerName。
//   🚨 同じ指図の **完了ロット** も並べる(「終わったか」が分かるように)。絞り込みは活きているロットにだけ掛かる。
// ============================================================================
const lotStateForGroup = (lot, workers) => {
  if (!lot) return { key: 'waiting', label: '未着手', who: '' };
  if (lot.status === 'completed' || lot.location === 'completed') {
    const at = toMsAny(lot.completedAt) || toMsAny(lot.updatedAt);
    return { key: 'done', label: '完了', who: '', at };
  }
  if (isTemplateSkippedLot(lot)) return { key: 'skip', label: 'スキップ（流すだけ）', who: '' };
  const tasks = Object.values(lot.tasks || {}).filter(Boolean);
  const proc = tasks.filter((t) => t.status === 'processing');
  if (proc.length || lot.status === 'processing') {
    const names = [...new Set(proc.map((t) => t.workerName).filter(Boolean))];
    if (!names.length) { const w = (workers || []).find((x) => x.id === lot.workerId); if (w) names.push(w.name); }
    return { key: 'processing', label: '作業中', who: names.join('・') };
  }
  if (tasks.some((t) => t.status === 'paused')) return { key: 'paused', label: '一時停止', who: '' };
  const prog = computeLotProgress(lot);
  if ((prog?.completedCount || 0) > 0) return { key: 'progress', label: `進捗 ${prog.completedCount}/${prog.totalTasks}`, who: '' };
  const w = (workers || []).find((x) => x.id === lot.workerId);
  return { key: 'waiting', label: '未着手', who: w ? `割当 ${w.name}` : '' };
};

const GROUP_STATE_CLS = {
  done: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  skip: 'bg-emerald-50 text-emerald-800 border-emerald-400',
  processing: 'bg-blue-600 text-white border-blue-700',
  paused: 'bg-orange-100 text-orange-800 border-orange-300',
  progress: 'bg-amber-100 text-amber-800 border-amber-300',
  waiting: 'bg-slate-100 text-slate-600 border-slate-300',
};

const fmtMd = (ms) => { const n = toMsAny(ms); if (!n) return ''; const d = new Date(n); return `${d.getMonth() + 1}/${d.getDate()}`; };

// 🕒 入庫時間・検査完了は「日付+時刻」で出す(2026-09-09 清水さん「入庫時間と納期、検査完了日」)
const fmtMdHm = (ms) => { const n = toMsAny(ms); if (!n) return ''; const d = new Date(n); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

const OrderGroupCard = ({ group, workers, templates, arrivalByLot = {}, onOpen, onEdit = null, onDelete = null }) => {
  const rows = [...group.active, ...group.done];
  const doneN = group.done.length;
  const tplName = (l) => (l.templateId === 'demo' ? '詳細デモ手順' : (templates?.find((t) => t.id === l.templateId)?.name || '（テンプレなし）'));
  // 同じ指図のロットは同じ台を別テンプレで見る物。台数は足さない。一番多い物を出す。
  const qty = rows.reduce((a, l) => Math.max(a, Number(l.quantity) || 0), 0);
  return (
    <div data-order-group={group.orderNo} data-order-group-rows={rows.length} className="bg-white border-2 border-slate-300 rounded-xl shadow-sm overflow-hidden">
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs font-bold text-slate-500">指図</span>
        <span className="text-base font-black text-slate-800">{group.orderNo}</span>
        <span className="text-sm font-bold text-slate-700">{group.model}</span>
        {/* 🏷 品名(品目テキスト)。品目コードだけでは何の部品か分からない(2026-09-21 清水さん) */}
        {group.modelText ? (
          <span className="text-xs text-slate-600 truncate max-w-[16rem]" data-order-group-model-text title={group.modelText}>{group.modelText}</span>
        ) : null}
        <span className="text-xs font-bold bg-white border border-slate-300 rounded px-1.5 py-0.5">{qty}台</span>
        <span className="ml-auto text-xs font-bold text-slate-600">テンプレ {rows.length}本{doneN ? <>（完了 <b className="text-emerald-700">{doneN}</b>）</> : null}</span>
      </div>
      <div className="divide-y divide-slate-100">
        {rows.map((lot) => {
          const st = lotStateForGroup(lot, workers);
          return (
            <div key={lot.id} data-order-group-line={lot.id} className={`flex items-stretch ${st.key === 'done' ? 'opacity-70' : ''}`}>
            <button type="button" data-order-group-row={lot.id} data-order-group-state={st.key} onClick={() => onOpen(lot)}
              className="flex-1 min-w-0 text-left px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 hover:bg-indigo-50" style={{ minHeight: 'max(2.75rem, 44px)' }}>
              <span className="text-xs font-bold text-indigo-800 bg-indigo-100 border border-indigo-300 rounded px-2 py-0.5 inline-flex items-center gap-1 max-w-[16rem] truncate" title={tplName(lot)}>
                <ClipboardList className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{tplName(lot)}</span>
              </span>
              <span className="text-xs text-slate-500">{lot.quantity}台</span>
              <span className="text-xs text-slate-600" title="入庫時間（検査へ来た日時）＝入荷（検査へ来た日）" data-order-group-entry={lot.id}>入庫 <b className="text-slate-800">{fmtMdHm(lot.entryAt) || fmtMd(lot.entryAt) || '—'}</b>{(() => { const arr = (arrivalByLot || {})[lot.id]; const aw = arr && arr.time ? arrivalWhenOf(arrivalForWhen(arr)) : null; return aw ? <span className="ml-1 text-teal-700">🚚 {aw.label}</span> : null; })()}</span>
              <span className="text-xs text-slate-600" title="納期">納期 <b className="text-slate-800">{fmtDue(lot.dueDate, false) || '—'}</b></span>
              {st.key === 'done' ? <span className="text-xs text-emerald-800" title="検査完了（完了した日時）" data-order-group-done={lot.id}>検査完了 <b>{fmtMdHm(st.at) || '—'}</b></span> : null}
              <span className={`ml-auto text-xs font-black border rounded px-2 py-0.5 ${GROUP_STATE_CLS[st.key]}`}>
                {st.label}{/* 完了の日時は隣の「検査完了 M/D HH:MM」に出す(2026-09-09)。ここに日付を重ねて出さない */}
              </span>
              {st.who ? <span className="text-xs font-bold text-blue-800">{st.who}</span> : null}
            </button>
            {/* ✏編集／🗑削除(2026-09-09 清水さん)。行の押す所(割当画面)とは別の 44px の押す物。
                ⚠ 渡されていない所(閲覧だけ)には出さない。押しても行の onOpen へは伝えない。 */}
            {(onEdit || onDelete) ? (
              <div className="flex items-center gap-1 pr-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                {onEdit ? <button type="button" data-order-group-edit={lot.id} onClick={() => onEdit(lot)} title="このロットを編集" style={{ minWidth: 'max(2.75rem, 44px)', minHeight: 'max(2.75rem, 44px)' }} className="min-w-11 min-h-11 flex items-center justify-center rounded border border-slate-300 bg-white text-slate-500 hover:bg-blue-50"><Pencil className="w-4 h-4" /></button> : null}
                {onDelete ? <button type="button" data-order-group-delete={lot.id} onClick={() => onDelete(lot.id)} title="このロットを削除" style={{ minWidth: 'max(2.75rem, 44px)', minHeight: 'max(2.75rem, 44px)' }} className="min-w-11 min-h-11 flex items-center justify-center rounded border border-slate-300 bg-white text-red-400 hover:bg-red-50"><Trash2 className="w-4 h-4" /></button> : null}
              </div>
            ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export { OrderGroupCard };
