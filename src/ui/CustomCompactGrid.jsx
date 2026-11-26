// 目的: 「作業画面 → コンパクトな工程×台の表(カスタム画面・履歴の閲覧)」 工程を行・台を列にした小さな表で、状態の色と押す所を見せる
// 入力: props(localSteps・lot・tasks・batchStartTimes・globalNextTask・getTaskStatusColor・formatTime・onCellClick・onBatchClick・onSkipRow など)
// 出力: 表の表示(JSX)。押した時は props の関数を呼ぶだけ
// 呼ぶ人: 作業画面(src/App.jsx)と履歴の閲覧(src/features/history/HistoryView.jsx)
// 触る外の物: なし(表示だけ)
// 確かめ方: npm test・エミュレータの画面比較(K9)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { Wrench } from 'lucide-react';
import { liveSecOf } from '../domain/batchLiveTime.js';
import { oaBlinkCls } from '../domain/oaBlink.js';
import { isAutoStep } from '../platform/stepMasterIndex.js';

const CustomCompactGrid = ({ localSteps, lot, tasks, batchStartTimes, globalNextTask, getTaskStatusColor, formatTime, activeCustomTaskKey, onCellClick, onBatchClick, onSkipRow, dense = false, effTargets = [], oa = { enabled: true, warnPct: 80, overPct: 100, warnColor: '#F59E0B', overColor: '#E11D48', warnBlink: 'none', overBlink: 'slow' }, onEditReworks = null }) => {
  const qty = lot.quantity || 1;
  // 密表示(無理やり表示)モード: 工程欄・セル・余白を縮めて多くの台(10台等)を画面に収める
  const D = dense ? {
    stepTh: 'p-1.5 min-w-[100px]', stepTd: 'p-1.5', stepTitle: 'text-[12px]', stepMeta: 'hidden sm:flex',
    unitTh: 'p-1 min-w-[42px]', unitSub: 'hidden', cellBtn: 'py-0.5 px-0', cellMinH: '34px', cellMark: 'text-xs font-black', cellTime: 'text-xs font-mono',
    batchTd: 'p-0.5 w-11', batchBtn: 'text-xs px-0.5 py-1',
  } : {
    stepTh: 'p-3 min-w-[170px]', stepTd: 'p-3', stepTitle: 'text-[15px]', stepMeta: 'flex',
    unitTh: 'p-2 min-w-[68px]', unitSub: '', cellBtn: 'py-1.5 px-0.5', cellMinH: '52px', cellMark: 'text-sm font-black', cellTime: 'text-xs font-mono',
    batchTd: 'p-1 w-16', batchBtn: 'text-xs px-2 py-1.5',
  };
  const isAutoStepFn = isAutoStep; // 共通判定(workExecution.js・製品と同じ)
  const getTask = (step, sIdx, u) => {
    // ロット1回工程: u は回数k、キーは lot-k
    const k = step?.lotOnce ? `${step.id}-lot-${u}` : (step?.id ? `${step.id}-${u}` : `${sIdx}-${u}`);
    return tasks[k] || (step?.lotOnce ? null : tasks[`${sIdx}-${u}`]) || { status: 'waiting', duration: 0 };
  };
  // ロット1回工程の既存回数 (キー昇順)
  const lotOccCount = (step) => Object.keys(tasks || {}).filter(k => k.startsWith(`${step?.id}-lot-`)).length;
  // セルの短い表示 (ステータス記号 + 時間)。tgt>0 の作業中は目標オーバー(赤点滅)/80%警告(黄リング)を出す
  const cellContent = (task, tgt = 0) => {
    const st = task.status;
    // バッチ(まとめて開始)の台は duration に積まない設計(完了時に按分)なので、
    // batchStartedAt 起点の liveSecOf で出す。再開で startTime が変わっても0に戻らず、中断中も凍結表示(製品検査と同じ)。
    const dur = liveSecOf(task);
    if (st === 'completed') return { mark: '✓', time: formatTime(dur), cls: 'bg-emerald-500 text-white' };
    if (st === 'ng') return { mark: 'NG', time: formatTime(dur), cls: 'bg-red-600 text-white' };
    // 修正中: メインは元の作業時間を保持し、修正の回数/各回の時間は下のチップで表示 (カードと同様)
    if (st === 'reworking') return { mark: '修正', time: formatTime(dur), cls: 'bg-orange-500 text-white animate-pulse' };
    if (st === 'rework-done') return { mark: '✓', time: formatTime(dur), cls: 'bg-emerald-500 text-white' };
    if (st === 'skipped') return task.profileSkipped
      ? { mark: '規', time: '該当なし(規格)', cls: 'bg-indigo-50 text-indigo-400' }
      : { mark: '–', time: '該当なし', cls: 'bg-slate-100 text-slate-400' };
    if (st === 'processing') {
      const pct = tgt > 0 ? Math.min(100, dur / tgt * 100) : null; // 進捗ゲージ用 (経過/目標)
      if (oa.enabled && tgt > 0 && dur >= tgt * ((oa.overPct || 100) / 100)) return { mark: '⏰', time: formatTime(dur), pct, over: true, cls: `text-white ${oaBlinkCls(oa.overBlink)}`, style: { backgroundColor: oa.overColor, boxShadow: `0 0 0 2px ${oa.overColor}66` } };
      if (oa.enabled && tgt > 0 && dur >= tgt * ((oa.warnPct || 80) / 100)) return { mark: '▶', time: formatTime(dur), pct, warn: true, cls: `bg-blue-600 text-white ${oaBlinkCls(oa.warnBlink) || 'animate-pulse'}`, style: { boxShadow: `0 0 0 2px ${oa.warnColor}` } };
      return { mark: '▶', time: formatTime(dur), pct, cls: 'bg-blue-600 text-white animate-pulse' };
    }
    if (st === 'paused') return { mark: '⏸', time: formatTime(dur), cls: 'bg-amber-100 text-amber-700' };
    return { mark: '', time: '', cls: 'bg-white text-slate-300 border border-slate-200' };
  };
  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-auto mb-4">
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10">
          <tr className="bg-slate-100 border-b-2 border-slate-300">
            <th className={`${D.stepTh} text-left font-bold sticky left-0 bg-slate-100 z-20`}>工程</th>
            {Array.from({ length: qty }).map((_, u) => (
              <th key={u} className={`${D.unitTh} text-center font-bold border-l border-slate-200`}>
                #{u + 1}
                {lot.unitSerialNumbers?.[u] && <div className={`font-normal text-slate-400 text-xs truncate max-w-[64px] ${D.unitSub}`}>{lot.unitSerialNumbers[u]}</div>}
              </th>
            ))}
            <th className={`${D.batchTd} text-center font-bold bg-slate-200 border-l-2 border-slate-300`}>一括</th>
          </tr>
        </thead>
        <tbody>
          {localSteps.map((step, sIdx) => {
            const isAuto = isAutoStepFn(step);
            const isBatch = !!batchStartTimes[sIdx];
            const resTag = step.workResource;
            return (
              <tr key={step.id || sIdx} className="border-b border-slate-100 hover:bg-blue-50/20">
                {/* 工程名 (sticky) */}
                <td className={`${D.stepTd} sticky left-0 bg-white border-r border-slate-200 z-10`}>
                  <div className="flex items-center gap-1.5">
                    {isAuto && <span className="bg-purple-500 text-white text-xs font-bold px-1 py-0.5 rounded shrink-0">自</span>}
                    <span className={`font-bold text-slate-800 ${D.stepTitle} leading-tight`}>{step.title}</span>
                  </div>
                  <div className={`items-center gap-1.5 mt-1 ${D.stepMeta}`}>
                    <span className="text-xs text-slate-400">Step {sIdx + 1}</span>
                    {effTargets[sIdx] > 0 && <span className="text-xs font-mono font-bold text-slate-400 bg-slate-100 px-1 py-0.5 rounded" title="目標時間 (1台あたり)">🎯{formatTime(effTargets[sIdx])}</span>}
                    {!isAuto && (resTag === null || resTag === '') && <span className="text-xs bg-emerald-100 text-emerald-600 px-1.5 py-0.5 rounded">並行可</span>}
                    {!isAuto && resTag === 'measurement-machine' && <span className="text-xs bg-rose-100 text-rose-600 px-1.5 py-0.5 rounded">測定機</span>}
                    {!isAuto && resTag && resTag !== 'measurement-machine' && <span className="text-xs bg-amber-100 text-amber-600 px-1.5 py-0.5 rounded">占有</span>}
                  </div>
                </td>
                {/* ロット1回工程: 台セルの代わりに回数チップ + ＋もう1回 (colSpanで列を潰す) */}
                {step.lotOnce ? (() => {
                  const occN = Math.max(1, lotOccCount(step));
                  const occs = Array.from({ length: occN }, (_, k) => ({ k, t: getTask(step, sIdx, k) }));
                  const allDone = lotOccCount(step) > 0 && occs.every(o => ['completed', 'skipped'].includes(o.t.status));
                  return (
                    <td colSpan={qty} className="p-1 border-l border-slate-100 align-middle">
                      <div className="flex flex-wrap items-center gap-1">
                        {occs.map(({ k, t }) => { const c = cellContent(t, effTargets[sIdx] || 0); const isNextOcc = !!(globalNextTask?.isLot && globalNextTask.sIdx === sIdx && globalNextTask.unitIdx === k && (t.status === 'waiting' || t.status === 'paused')); return (
                          <button key={k} onClick={() => onCellClick(sIdx, k)}
                            className={`rounded px-2 relative overflow-hidden flex flex-col items-center justify-center leading-none transition-all ${c.cls} ${isNextOcc ? 'ring-2 ring-emerald-400' : ''}`}
                            style={{ minHeight: D.cellMinH, minWidth: '64px', ...(c.style || {}) }}
                            title={`${k + 1}回目 ${step.title} (${t.status})${isNextOcc ? ' 👉 次にやる段取り' : ''}`}>
                            {isNextOcc && <div className="absolute -top-2 -right-1 z-20 bg-emerald-500 text-white text-xs font-black px-1 py-0.5 rounded-full shadow-md ring-1 ring-white animate-bounce">次</div>}
                            <span className={D.cellMark}>{k + 1}回目{c.mark ? ` ${c.mark}` : ''}</span>
                            <span className={`${D.cellTime} ${dense ? '' : 'mt-1'}`}>{c.time}</span>
                            {c.pct != null && (
                              <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/25">
                                <div className="h-full" style={{ width: `${c.pct}%`, backgroundColor: c.over ? '#fff' : c.warn ? oa.warnColor : '#34d399' }} />
                              </div>
                            )}
                          </button>
                        ); })}
                        {allDone && (
                          <button onClick={() => onCellClick(sIdx, occN)} className="rounded px-2 border-2 border-dashed border-teal-400 bg-teal-50 hover:bg-teal-100 text-teal-700 text-xs font-bold flex flex-col items-center justify-center" style={{ minHeight: D.cellMinH, minWidth: '52px' }} title="次の持ち込み分を追加して計測開始">
                            <span className="text-sm leading-none">＋</span><span>もう1回</span>
                          </button>
                        )}
                        <span className="text-xs text-teal-600 font-bold">📦ロット1回</span>
                      </div>
                    </td>
                  );
                })() : null}
                {/* 各台のセル */}
                {!step.lotOnce && Array.from({ length: qty }).map((_, u) => {
                  const task = getTask(step, sIdx, u);
                  // 一括(バッチ=同一startTimeのprocessing群)は目標×Nと比較 (完了時に按分されるため)
                  const bN = (task.status === 'processing' && task.startTime) ? Math.max(1, Array.from({ length: qty }).reduce((n, _, uu) => { const t2 = getTask(step, sIdx, uu); return n + (t2.status === 'processing' && t2.startTime === task.startTime ? 1 : 0); }, 0)) : 1;
                  const c = cellContent(task, (effTargets[sIdx] || 0) * bN);
                  const isNext = globalNextTask && !globalNextTask.isLot && globalNextTask.sIdx === sIdx && globalNextTask.unitIdx === u && (task.status === 'waiting' || task.status === 'paused');
                  const isActive = activeCustomTaskKey === `${sIdx}-${u}` || (!!step?.id && activeCustomTaskKey === `${step.id}-${u}`);
                  const reworks = task.reworks || [];
                  const reworkTotal = reworks.reduce((s, r) => s + (r.duration || 0), 0);
                  return (
                    <td key={u} className="p-0.5 text-center border-l border-slate-100 relative align-top">
                      {isNext && (
                        <div className="absolute -top-2 -right-1 z-20 bg-emerald-500 text-white text-xs font-black px-1.5 py-0.5 rounded-full shadow-md ring-1 ring-white animate-bounce">次</div>
                      )}
                      <button
                        onClick={() => onCellClick(sIdx, u)}
                        className={`w-full rounded ${D.cellBtn} relative overflow-hidden flex flex-col items-center justify-center leading-none transition-all ${c.cls} ${isNext ? 'ring-2 ring-emerald-400' : ''} ${isActive ? 'ring-2 ring-blue-400' : ''}`}
                        style={{ minHeight: D.cellMinH, ...(c.style || {}) }}
                        title={`#${u + 1}台目 ${step.title} (${task.status})${c.pct != null ? ` / 目標の${Math.round(c.pct)}%経過` : ''}${reworkTotal > 0 ? ` / 修正${reworks.length}回 合計${formatTime(reworkTotal)}` : ''}${task.trainee === true ? ' / 🎓教育中に記録（標準時間などの「ものさし」からは外しています）' : ''}`}
                      >
                        {/* 🎓 P132 教育中に記録された台の目印(task.trainee を読む=卒業しても消えない) */}
                        {task.trainee === true && <span className="absolute top-0 left-0 fi-tap-text leading-none pointer-events-none opacity-90">🎓</span>}
                        {c.mark && <span className={D.cellMark}>{c.mark}</span>}
                        <span className={`${D.cellTime} ${dense ? '' : 'mt-1'}`}>{c.time}</span>
                        {/* 進捗ゲージ: 経過/目標 (緑→警告色→超過で白) */}
                        {c.pct != null && (
                          <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/25">
                            <div className="h-full transition-all duration-500" style={{ width: `${c.pct}%`, backgroundColor: c.over ? '#ffffff' : c.warn ? oa.warnColor : '#34d399' }} />
                          </div>
                        )}
                      </button>
                      {reworks.length > 0 && (
                        <div className="mt-0.5 flex flex-col items-stretch gap-0.5">
                          <div className="text-xs font-black text-orange-600 leading-none flex items-center justify-center gap-0.5">
                            <Wrench className="w-2.5 h-2.5"/>修正{reworks.length}回
                          </div>
                          <div className="flex flex-wrap justify-center gap-0.5">
                            {reworks.map((rw, rIdx) => {
                              const live = !rw.endTime && task.status === 'reworking' && rIdx === reworks.length - 1;
                              // ライブ表示 = 確定済み(一時停止で積んだ分) + 現セッション分。一時停止中(reworkStartTime=null)は確定分のみ表示。
                              const t = live ? ((rw.duration || 0) + (task.reworkStartTime ? Math.floor((Date.now() - task.reworkStartTime) / 1000) : 0)) : (rw.duration || 0);
                              return (
                                <span key={rIdx} title={`修正${rIdx + 1}回目: ${formatTime(t)}${rw.reason ? ` / 理由: ${rw.reason}` : ''}${onEditReworks ? ' (タップで編集・削除)' : ''}`}
                                  onClick={(e) => { if (onEditReworks) { e.stopPropagation(); onEditReworks(sIdx, u); } }}
                                  className={`inline-flex items-center gap-0.5 leading-none text-xs font-bold px-1 py-0.5 rounded ${live ? 'bg-orange-500 text-white animate-pulse' : 'bg-orange-100 text-orange-700 border border-orange-300'} ${onEditReworks ? 'cursor-pointer hover:bg-orange-200' : ''}`}>
                                  <span className="opacity-70">{rIdx + 1}</span>
                                  <span className="font-mono">{formatTime(t)}</span>
                                  {rw.reason && <span className="max-w-[56px] truncate opacity-80">{rw.reason}</span>}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </td>
                  );
                })}
                {/* 一括ボタン (ロット1回工程は対象外) */}
                <td className={`${D.batchTd} text-center bg-slate-50 border-l-2 border-slate-300`}>
                  {step.lotOnce ? <span className="text-xs text-slate-300">—</span> : (
                  <button
                    onClick={() => onBatchClick(sIdx)}
                    className={`${D.batchBtn} font-bold rounded border w-full ${isBatch ? 'bg-orange-500 text-white border-orange-600 animate-pulse' : 'bg-white text-slate-500 border-slate-300 hover:bg-slate-100'}`}
                    title={isBatch ? 'まとめて完了' : 'まとめて開始'}
                  >
                    {isBatch ? '完了' : '一括'}
                  </button>
                  )}
                  {onSkipRow && (() => {
                    const anySkipped = step.lotOnce
                      ? Array.from({ length: Math.max(1, lotOccCount(step)) }).some((_, k) => getTask(step, sIdx, k)?.status === 'skipped')
                      : Array.from({ length: qty }).some((_, u) => getTask(step, sIdx, u)?.status === 'skipped');
                    return (
                      <button
                        onClick={() => onSkipRow(sIdx)}
                        className={`mt-1 text-xs font-bold px-1 py-1 rounded border w-full whitespace-nowrap ${anySkipped ? 'bg-slate-400 text-white border-slate-500' : 'bg-white text-slate-500 border-slate-300 hover:bg-slate-100'}`}
                        title={anySkipped ? '該当なしを解除' : 'この工程を該当なし (全台) にする'}
                      >
                        {anySkipped ? '解除' : '該当なし'}
                      </button>
                    );
                  })()}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="px-4 py-2.5 bg-slate-50 border-t text-xs text-slate-500 flex flex-wrap gap-3 items-center">
        <span>✓完了</span><span>▶作業中</span><span>⏸停止</span><span>NG</span><span>–該当なし</span>
        <span className="text-emerald-600 font-bold">「次」= 今やるべきタスク</span>
      </div>
    </div>
  );
};

export { CustomCompactGrid };
