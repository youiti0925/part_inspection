// 目的: 「履歴 → 作業時間の編集の窓」 完了ロットの工程ごとの開始・終了・作業時間を直して保存する窓
// 入力: props(lot・onClose・onSave)
// 出力: 窓の表示(JSX)と、保存時に onSave へ渡す tasks の更新
// 呼ぶ人: src/features/history/HistoryView.jsx(履歴の一覧から)
// 触る外の物: なし(保存は呼ぶ側の onSave)
// 確かめ方: npm test・エミュレータの画面比較(K9)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect } from 'react';
import { Clock, X } from 'lucide-react';
import { lotOnceKeysOf } from '../../domain/lotOnce.js';

// --- EditTimeModal: 作業時間の編集 ---
const EditTimeModal = ({ lot, onClose, onSave }) => {
  const [localTasks, setLocalTasks] = useState(() => JSON.parse(JSON.stringify(lot.tasks || {})));
  // 🚨 直したセルの鍵だけを覚える(2026-08-30 / 最終検査の EditTimeModal と同じ形)。
  //   ① 保存で送るのは **この鍵だけ**。tasks を丸ごと送ると、開いてからの間に他の端末が書いた
  //      ngReason / workerName / やり直しの記録まで **古い写しで押し戻す**。
  //   ② 1つも直していない時は 1バイトも書かない
  //      (空マップを送るとサーバの tasks が丸ごと空になる = domain/workTimeGuard.js の blank)。
  const [dirtyKeys, setDirtyKeys] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  // 🚨 サーバと合わせ直す(2026-08-30)。開いた瞬間の写しのまま居座ると、
  //   保存が1件も届いていなくても画面はずっと「済み」に見える(2026-08-17 の事故を見えなくした形)。
  //   ⚠ 直したセル(dirtyKeys)だけは手元の値を守る。人が打っている途中の値をサーバの姿で消さない。
  useEffect(() => {
    const server = lot.tasks || {};
    // ⚠ set-state-in-effect は「描き直しが連鎖する」を心配する規則。ここは
    //   **中身が同じ時は prev をそのまま返す**ので連鎖しない(上の return の行がその守り)。
    //   合わせ直しを外すと SS-501 に戻る(＝送れていないのに「済み」に見える)ので、この1行だけ外す。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLocalTasks(prev => {
      const next = JSON.parse(JSON.stringify(server));
      dirtyKeys.forEach(k => { const cur = prev[k]; if (cur) next[k] = cur; });
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [lot.tasks, dirtyKeys]);
  const steps = lot.steps || [];
  const qty = lot.quantity || 1;
  // 一貫したタスクキー: 新形式 (stepId-unitIdx) を優先、旧形式 (stepIdx-unitIdx) もフォールバック
  const getTaskAndKey = (step, sIdx, unitIdx) => {
    const idKey = `${step.id}-${unitIdx}`;
    const idxKey = `${sIdx}-${unitIdx}`;
    if (localTasks[idKey]) return { task: localTasks[idKey], key: idKey };
    if (localTasks[idxKey]) return { task: localTasks[idxKey], key: idxKey };
    return { task: null, key: idKey };
  };
  const handleDurationChange = (key, value) => {
    const val = parseInt(value, 10);
    if (!isNaN(val) && val >= 0) {
      setLocalTasks(prev => ({ ...prev, [key]: { ...prev[key], duration: val } }));
      setDirtyKeys(prev => { const n = new Set(prev); n.add(key); return n; });
    }
  };
  // ⚠ この画面は「完了履歴のロットを机上で直す」場所なので await してよい(現場の検査動線ではない)。
  //   失敗したら **閉じない**。閉じると直した値が丸ごと消える(2026-08-21 と同じ形)。
  //   ⚠ 失敗の知らせは saveData 側が出している(控えを残す + 同期エラー表示)。ここは二重に出さない。
  const handleSave = async () => {
    if (saving) return;
    const keys = Array.from(dirtyKeys).filter(k => localTasks[k]);
    if (!keys.length) { onClose(); return; }   // 直した所が無い = 何も書かない
    const edited = {};
    keys.forEach(k => { edited[k] = localTasks[k]; });
    setSaving(true);
    try {
      await onSave({ tasks: edited });
      setSaving(false);
      onClose();
    } catch (e) {
      setSaving(false);
      console.error('作業時間の保存に失敗しました(画面は開いたままにします)', e);
    }
  };

  // 工程ごとの合計時間
  const stepTotal = (step, sIdx) => {
    let total = 0;
    if (step?.lotOnce) {
      // ロット1回(段取り)工程は回数キー(lot-k)を合計
      lotOnceKeysOf(localTasks, step).forEach(k => { const t = localTasks[k]; if (t && (t.status === 'completed' || t.status === 'ng') && t.duration > 0) total += t.duration; });
      return total;
    }
    for (let u = 0; u < qty; u++) {
      const { task } = getTaskAndKey(step, sIdx, u);
      if (task && (task.status === 'completed' || task.status === 'ng') && task.duration > 0) total += task.duration;
    }
    return total;
  };
  // ユニットごとの合計時間
  const unitTotal = (u) => {
    let total = 0;
    steps.forEach((step, sIdx) => {
      const { task } = getTaskAndKey(step, sIdx, u);
      if (task && (task.status === 'completed' || task.status === 'ng') && task.duration > 0) total += task.duration;
    });
    return total;
  };
  const fmtMin = (sec) => sec >= 60 ? `${Math.floor(sec/60)}分${sec%60 > 0 ? (sec%60)+'秒' : ''}` : `${sec}秒`;

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-6xl max-h-[90vh] flex flex-col">
        <div className="p-4 border-b bg-slate-50 font-bold flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2"><Clock className="w-5 h-5 text-blue-600" /> 作業時間の編集: {lot.orderNo} <span className="text-xs font-normal text-slate-500">/ {qty}台</span></div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-auto p-4">
          <div className="text-xs text-slate-500 mb-3">各セルの作業時間 (秒) を直接修正できます。行=工程、列=台数。空白セルは未着手/該当なし。</div>
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-100 border-b-2 border-slate-300">
                <th className="p-2 text-left font-bold sticky left-0 bg-slate-100 min-w-[180px]">工程</th>
                {Array.from({ length: qty }).map((_, i) => (
                  <th key={i} className="p-2 text-center font-bold min-w-[80px] border-l border-slate-200">
                    #{i+1}
                    {lot.unitSerialNumbers?.[i] && <div className="font-normal text-slate-400 text-xs">{lot.unitSerialNumbers[i]}</div>}
                  </th>
                ))}
                <th className="p-2 text-right font-bold bg-slate-200 min-w-[80px] border-l-2 border-slate-300">工程計</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((step, sIdx) => {
                const isAuto = step.executionMode === 'batch' || (step.title || '').includes('自動');
                const sTotal = stepTotal(step, sIdx);
                return (
                  <tr key={step.id || sIdx} className="border-b hover:bg-blue-50/30">
                    <td className="p-2 sticky left-0 bg-white border-r border-slate-200">
                      <div className="flex items-center gap-1.5">
                        {isAuto && <span className="bg-purple-500 text-white text-xs font-bold px-1 rounded shrink-0">自動</span>}
                        <span className="font-bold text-slate-700 truncate" title={step.title}>{step.title}</span>
                      </div>
                      {step.category && <div className="text-xs text-slate-400 mt-0.5">{step.category}</div>}
                      {step.lotOnce && <div className="text-xs text-teal-600 font-bold mt-0.5">📦ロット1回(回数)</div>}
                    </td>
                    {step.lotOnce ? (() => {
                      // ロット1回(段取り)工程: 台列の代わりに回数(lot-k)の入力を colSpan で並べる
                      const loKeys = lotOnceKeysOf(localTasks, step);
                      return (
                        <td colSpan={qty} className="p-1 border-l border-slate-100">
                          {loKeys.length === 0 ? (
                            <span className="text-slate-300 text-xs pl-1">実績なし</span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              {loKeys.map((key, kIdx) => {
                                const task = localTasks[key] || {};
                                const editable = task.status === 'completed' || task.status === 'ng';
                                return (
                                  <div key={key} className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${task.status === 'ng' ? 'bg-rose-50' : task.status === 'skipped' ? 'bg-slate-50' : 'bg-teal-50'}`}>
                                    <span className="text-xs font-bold text-slate-600">{kIdx + 1}回目</span>
                                    {editable ? (
                                      <input type="number" value={task.duration || 0} onChange={(e) => handleDurationChange(key, e.target.value)} className={`w-16 border rounded px-1 py-0.5 text-right font-mono text-xs focus:ring-2 focus:ring-blue-500 outline-none ${task.status === 'ng' ? 'border-rose-300' : 'border-slate-300'}`} min="0" />
                                    ) : (
                                      <span className="text-xs text-slate-400">{task.status === 'skipped' ? '該当なし' : task.status === 'paused' ? '停止' : task.status === 'processing' ? '進行中' : '未着手'}</span>
                                    )}
                                    {task.status === 'ng' && <span className="text-xs text-rose-600 font-bold">NG</span>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      );
                    })() : Array.from({ length: qty }).map((_, u) => {
                      const { task, key } = getTaskAndKey(step, sIdx, u);
                      if (!task) return <td key={u} className="p-2 text-center text-slate-300 border-l border-slate-100">–</td>;
                      const isSkipped = task.status === 'skipped';
                      const isNg = task.status === 'ng';
                      const isCompleted = task.status === 'completed';
                      if (isSkipped) {
                        return <td key={u} className="p-1 text-center bg-slate-50 border-l border-slate-100">
                          <span className="text-slate-400 text-xs font-bold">該当なし</span>
                        </td>;
                      }
                      if (!isCompleted && !isNg) {
                        return <td key={u} className="p-1 text-center bg-amber-50 border-l border-slate-100">
                          <span className="text-amber-600 text-xs" title={task.status}>{task.status === 'paused' ? '停止' : task.status === 'processing' ? '進行中' : task.status === 'waiting' ? '未着手' : task.status}</span>
                        </td>;
                      }
                      return (
                        <td key={u} className={`p-1 text-center border-l border-slate-100 ${isNg ? 'bg-rose-50' : ''}`}>
                          <input
                            type="number"
                            value={task.duration || 0}
                            onChange={(e) => handleDurationChange(key, e.target.value)}
                            className={`w-16 border rounded px-1 py-0.5 text-right font-mono text-xs focus:ring-2 focus:ring-blue-500 outline-none ${isNg ? 'border-rose-300 bg-white' : 'border-slate-300'}`}
                            min="0"
                            title={isNg ? 'NG タスクの実時間' : '作業時間 (秒)'}
                          />
                          {isNg && <div className="text-xs text-rose-600 font-bold mt-0.5">NG</div>}
                        </td>
                      );
                    })}
                    <td className="p-2 text-right font-mono font-bold bg-slate-50 border-l-2 border-slate-300">
                      {sTotal > 0 ? fmtMin(sTotal) : <span className="text-slate-300">–</span>}
                    </td>
                  </tr>
                );
              })}
              {/* 台数別合計 */}
              <tr className="bg-slate-200 border-t-2 border-slate-400 font-bold">
                <td className="p-2 sticky left-0 bg-slate-200">台数別 合計</td>
                {Array.from({ length: qty }).map((_, u) => {
                  const t = unitTotal(u);
                  return <td key={u} className="p-2 text-center font-mono text-xs border-l border-slate-300">{t > 0 ? fmtMin(t) : '–'}</td>;
                })}
                <td className="p-2 text-right font-mono bg-slate-300 border-l-2 border-slate-400">
                  {/* 総合計 = 全工程の合計 (台数別合計はロット1回工程を含まないため、stepTotal の総和で取る) */}
                  {fmtMin(steps.reduce((acc, step, sIdx) => acc + stepTotal(step, sIdx), 0))}
                </td>
              </tr>
              {steps.length === 0 && <tr><td colSpan={qty + 2} className="p-4 text-center text-slate-500">工程がありません</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="p-4 border-t flex justify-end items-center gap-2 bg-slate-50 shrink-0">
          <span className="mr-auto text-xs text-slate-500">{dirtyKeys.size > 0 ? `直したセル ${dirtyKeys.size}個を保存します（直した所だけ送ります）` : '直したセルはありません'}</span>
          <button onClick={onClose} disabled={saving} className="px-4 py-2 text-slate-600 font-bold border rounded hover:bg-white disabled:opacity-50">キャンセル</button>
          <button onClick={handleSave} disabled={saving} className="px-6 py-2 bg-blue-600 text-white font-bold rounded shadow hover:bg-blue-700 disabled:bg-slate-400">{saving ? '保存中…' : '保存して更新'}</button>
        </div>
      </div>
    </div>
  );
};

export { EditTimeModal };
