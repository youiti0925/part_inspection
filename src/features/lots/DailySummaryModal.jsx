// 目的: 「ロット → 日計(シフト引継ぎ)の窓」 終業時に当日の作業サマリーを出し、引継ぎメモを入れてノートとして共有する窓
// 入力: lots・indirectWork・currentUserName・workers・settings・saveData・onClose・templates
// 出力: 描いた窓の画面。送信でノートを saveData で保存
// 呼ぶ人: src/App.jsx(終業の日計ボタン(showDailySummary))
// 触る外の物: saveData 経由でノートの保存(窓自体は直接触らない)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { Clock, X, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { settleSaveBriefly, mayCloseAfterSave, SAVE_REFUSED_MESSAGE } from '../../domain/settleSave.js';
import { formatTime } from '../../domain/formatTime.js';
import { DEFAULT_INDIRECT_CATEGORIES } from '../../domain/settingsDefaultOptions.js';
import { localYMD } from '../../domain/ymdCsv.js';

const DailySummaryModal = ({ lots, indirectWork, currentUserName, workers, settings, saveData, onClose, templates = [] }) => {
  // 📋 テンプレ名(2026-09-09 清水さん「日次集計で製品検査と部品検査はテンプレ名も記載」)。ロットの templateId から引く。
  const tplNameOf = (lot) => (lot && lot.templateId === 'demo' ? '詳細デモ手順' : ((templates || []).find(t => t && t.id === (lot || {}).templateId) || {}).name || '');
  const today = localYMD(new Date());
  const [tab, setTab] = useState('daily'); // 'daily' | 'analysis'
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);
  const [selectedWorkers, setSelectedWorkers] = useState(currentUserName ? [currentUserName] : []);
  const [searchText, setSearchText] = useState('');
  const [addCategory, setAddCategory] = useState('');
  const [addDuration, setAddDuration] = useState('');
  const [addNote, setAddNote] = useState('');
  const [expandedLots, setExpandedLots] = useState({}); // { lotKey: true } で詳細展開
  const categories = settings?.indirectCategories || DEFAULT_INDIRECT_CATEGORIES;
  const allWorkerNames = [...new Set([...workers.map(w => w.name), ...indirectWork.map(w => w.workerName).filter(Boolean)])];

  const toggleWorker = (name) => setSelectedWorkers(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);
  const selectAll = () => setSelectedWorkers(allWorkerNames);
  const isAllSelected = selectedWorkers.length === allWorkerNames.length;

  const fromTs = new Date(dateFrom); fromTs.setHours(0,0,0,0);
  const toTs = new Date(dateTo); toTs.setHours(23,59,59,999);
  const isSingleDay = dateFrom === dateTo;

  // task.workerName が無いタスクは lot.workerId から作業者名を逆引きする (フォールバック)
  // これにより、過去のロットで workerName を保存していなかった場合でも「品目コードとロットの担当者」として集計に乗る。
  const resolveTaskWorker = (task, lot) => {
    if (task.workerName) return task.workerName;
    if (lot.workerId) {
      const w = workers.find(w => w.id === lot.workerId);
      if (w?.name) return w.name;
    }
    return '';
  };

  // 直工集計
  const directDetails = [];
  lots.forEach(lot => {
    if (!lot.tasks) return;
    Object.entries(lot.tasks).forEach(([key, task]) => {
      const taskWorker = resolveTaskWorker(task, lot);
      if (selectedWorkers.length > 0 && !selectedWorkers.includes(taskWorker)) return;
      if (!task.duration || task.duration <= 0) return;
      // 🚨 2026-08-23: 完了タスクの startTime は保存時に必ず null へ潰されるため、
      //   従来の第1候補は完了タスクでは常に null → lot.workStartTime(ロットを開始した日)に落ち、
      //   そのロットのタスクが全部「ロットを始めた日」に付いていた。
      //   (昨日以前に始めたロットを今日やった分が、今日に1秒も出なかった)
      //   → 完了時刻は endTime を最優先、無ければ firstStartTime+duration で再構成する。
      //   ⚠どちらも無い本当に古いデータだけは、今まで通りロット開始日ベースの推定に落とす(黙って消さない)。
      const endMs = Number(task.endTime) || 0;
      const fstMs = Number(task.firstStartTime) || 0;
      const taskEnd = endMs
        || (fstMs ? fstMs + task.duration * 1000
                  : (Number(task.startTime) || Number(lot.workStartTime) || Number(lot.createdAt) || 0) + task.duration * 1000);
      // ⚠上限に丸1日の下駄(+86400000)を履かせていたので、1日を選んでも翌日分が混じっていた。
      //   toTs は既に 23:59:59.999 なので下駄は不要(2026-08-23 撤去)。
      if (taskEnd < fromTs.getTime() || taskEnd > toTs.getTime()) return;
      const step = lot.steps?.find(s => key.startsWith(s.id + '-')) || lot.steps?.[parseInt(key.split('-')[0])];
      // key 形式: "stepId-unitIdx" → unitIdx を抽出して機番情報を取得
      // ロット1回キー "stepId-lot-k" の k は台番号ではなく回数なので「N回目」表示にする
      const parts = key.split('-');
      const isLotKey = parts.length >= 2 && parts[parts.length - 2] === 'lot';
      const unitIdx = isLotKey ? NaN : parseInt(parts[parts.length - 1]);
      const unitSn = isLotKey ? `${parseInt(parts[parts.length - 1]) + 1}回目` : (!isNaN(unitIdx) ? (lot.unitSerialNumbers?.[unitIdx] || `#${unitIdx + 1}`) : '');
      const detail = {
        lotId: lot.id, lot: lot.orderNo, model: lot.model, templateName: tplNameOf(lot),
        stepId: step?.id || key, step: step?.title || key,
        unitIdx: isNaN(unitIdx) ? null : unitIdx, unitSn,
        duration: task.duration, worker: taskWorker, date: localYMD(new Date(taskEnd)),
      };
      if (searchText && !`${detail.model} ${detail.lot} ${detail.step} ${detail.templateName}`.includes(searchText)) return;
      directDetails.push(detail);
    });
  });

  // 指図ごとの集計 → 工程ごとにグループ化 (同じ工程が機番分繰り返される問題を解消)
  const lotSummary = useMemo(() => {
    const map = {};
    directDetails.forEach(d => {
      const key = d.lotId || d.lot;
      if (!map[key]) {
        map[key] = {
          lotId: d.lotId, orderNo: d.lot, model: d.model, templateName: d.templateName || '',
          totalSec: 0, totalCount: 0, stepMap: {}, workers: new Set(),
        };
      }
      map[key].totalSec += d.duration;
      map[key].totalCount += 1;
      if (d.worker) map[key].workers.add(d.worker);
      if (!map[key].stepMap[d.stepId]) {
        map[key].stepMap[d.stepId] = { stepId: d.stepId, stepName: d.step, totalSec: 0, units: [], workers: new Set() };
      }
      const sg = map[key].stepMap[d.stepId];
      sg.totalSec += d.duration;
      sg.units.push({ unitIdx: d.unitIdx, unitSn: d.unitSn, duration: d.duration, worker: d.worker, date: d.date });
      if (d.worker) sg.workers.add(d.worker);
    });
    return Object.values(map).map(v => ({
      ...v,
      workers: Array.from(v.workers),
      steps: Object.values(v.stepMap)
        .map(s => ({ ...s, workers: Array.from(s.workers), units: s.units.sort((a, b) => (a.unitIdx ?? 0) - (b.unitIdx ?? 0)) }))
        .sort((a, b) => b.totalSec - a.totalSec),
    })).sort((a, b) => b.totalSec - a.totalSec);
  }, [directDetails]);
  const directSeconds = directDetails.reduce((a, d) => a + d.duration, 0);

  // 間接集計
  const filteredIndirect = indirectWork.filter(w => {
    if (selectedWorkers.length > 0 && !selectedWorkers.includes(w.workerName)) return false;
    if (w.startTime < fromTs.getTime() || w.startTime > toTs.getTime() + 86400000) return false;
    if (searchText && !`${w.category} ${w.note || ''}`.includes(searchText)) return false;
    return true;
  });
  const indirectSeconds = filteredIndirect.reduce((a, w) => a + (w.duration || 0), 0);

  const totalHours = (directSeconds + indirectSeconds) / 3600;
  const directRatio = totalHours > 0 ? (directSeconds / (directSeconds + indirectSeconds)) * 100 : 0;

  // 間接ジャンル別集計
  const catBreakdown = {};
  filteredIndirect.forEach(w => { catBreakdown[w.category] = (catBreakdown[w.category] || 0) + (w.duration || 0); });
  const catEntries = Object.entries(catBreakdown).sort((a, b) => b[1] - a[1]);
  // 0除算回避: 全カテゴリ duration が 0 のとき maxCatSec=0 で進捗バー幅が NaN になるのを防ぐ
  const maxCatSec = catEntries.length > 0 ? Math.max(catEntries[0][1], 1) : 1;

  // 作業者別集計（分析用）
  const workerBreakdown = {};
  directDetails.forEach(d => { if (!workerBreakdown[d.worker]) workerBreakdown[d.worker] = { direct: 0, indirect: 0 }; workerBreakdown[d.worker].direct += d.duration; });
  filteredIndirect.forEach(w => { if (!workerBreakdown[w.workerName]) workerBreakdown[w.workerName] = { direct: 0, indirect: 0 }; workerBreakdown[w.workerName].indirect += (w.duration || 0); });

  const handleAddManual = async () => {
    if (!addCategory || !addDuration || selectedWorkers.length !== 1) return;
    const dur = parseFloat(addDuration) * 60;
    const id = `iw_${Date.now()}_${Math.random().toString(36).slice(2,7)}`;
    const d = new Date(dateFrom); d.setHours(12,0,0,0);
    // 🚨保存を投げっぱなしにしたまま入力欄を消さない(2026-08-31)。拒否されたら打ち直せる形で残す。
    const r = await settleSaveBriefly(saveData('indirectWork', id, { workerName: selectedWorkers[0], category: addCategory, duration: Math.round(dur), startTime: d.getTime(), note: addNote || '手動追加', manual: true, createdAt: Date.now() }));
    if (!mayCloseAfterSave(r)) { alert(SAVE_REFUSED_MESSAGE); return; }
    setAddDuration(''); setAddNote(''); setAddCategory('');
  };

  return (
    <div className="fixed inset-0 z-[200] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="bg-slate-800 text-white p-3 flex justify-between items-center shrink-0">
          <h2 className="font-bold flex items-center gap-2"><Clock className="w-5 h-5"/> 時間集計</h2>
          <div className="flex items-center gap-2">
            {['daily', 'analysis'].map(t => <button key={t} onClick={() => setTab(t)} className={`px-3 py-1 rounded text-xs font-bold ${tab === t ? 'bg-white text-slate-800' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}`}>{t === 'daily' ? '日次明細' : '直間分析'}</button>)}
            <button onClick={onClose}><X className="w-5 h-5"/></button>
          </div>
        </div>
        {/* フィルタ */}
        <div className="px-4 py-2 bg-slate-50 border-b shrink-0 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="border rounded px-2 py-1 text-sm"/>
            <span className="text-slate-400 text-xs">〜</span>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="border rounded px-2 py-1 text-sm"/>
            <button onClick={() => { setDateFrom(today); setDateTo(today); }} className="text-xs bg-blue-100 text-blue-700 px-2 py-1 rounded font-bold hover:bg-blue-200">本日</button>
            <div className="h-4 w-px bg-slate-300 mx-1"/>
            <input value={searchText} onChange={e => setSearchText(e.target.value)} className="border rounded px-2 py-1 text-sm w-32" placeholder="検索..."/>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-xs text-slate-500 font-bold mr-1">作業者:</span>
            <button onClick={() => isAllSelected ? setSelectedWorkers([]) : selectAll()} className={`text-xs px-2 py-0.5 rounded-full font-bold border ${isAllSelected ? 'bg-slate-800 text-white border-slate-900' : 'bg-white text-slate-500 border-slate-200'}`}>全員</button>
            {allWorkerNames.map(name => (
              <button key={name} onClick={() => toggleWorker(name)} className={`text-xs px-2 py-0.5 rounded-full font-bold border ${selectedWorkers.includes(name) ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-slate-400 border-slate-200'}`}>{name}</button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 合計カード */}
          <div className="grid grid-cols-5 gap-2">
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-2 text-center"><div className="text-xs text-blue-500 font-bold">直工</div><div className="text-xl font-black text-blue-700 font-mono">{(directSeconds/3600).toFixed(2)}<span className="text-xs">h</span></div></div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-2 text-center"><div className="text-xs text-amber-500 font-bold">間接</div><div className="text-xl font-black text-amber-700 font-mono">{(indirectSeconds/3600).toFixed(2)}<span className="text-xs">h</span></div></div>
            <div className={`border rounded-xl p-2 text-center ${totalHours >= 7.75 ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}`}><div className="text-xs font-bold text-slate-500">合計</div><div className={`text-xl font-black font-mono ${totalHours >= 7.75 ? 'text-emerald-700' : 'text-rose-700'}`}>{totalHours.toFixed(2)}<span className="text-xs">h</span></div></div>
            <div className="bg-purple-50 border border-purple-200 rounded-xl p-2 text-center"><div className="text-xs text-purple-500 font-bold">直工比率</div><div className="text-xl font-black text-purple-700 font-mono">{directRatio.toFixed(0)}<span className="text-xs">%</span></div></div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 text-center"><div className="text-xs text-slate-500 font-bold">目標</div><div className="text-xl font-black text-slate-700 font-mono">{isSingleDay ? '7.75' : '-'}<span className="text-xs">h</span></div></div>
          </div>

          {tab === 'daily' && (<>
            {/* 直工: 指図ごとサマリー → 展開で工程ごと + 機番別時間 */}
            <div className="border rounded-xl overflow-hidden">
              <div className="bg-blue-600 text-white px-3 py-1.5 text-sm font-bold flex justify-between"><span>直工作業 (指図 {lotSummary.length} 件)</span><span className="font-mono">{formatTime(directSeconds)}</span></div>
              {lotSummary.length > 0 ? (
                <div className="divide-y max-h-[60vh] overflow-y-auto">
                  {lotSummary.map((g) => {
                    const groupKey = g.lotId || g.orderNo;
                    const isExpanded = !!expandedLots[groupKey];
                    return (
                      <div key={groupKey} className="text-xs">
                        <div className="px-3 py-1.5 flex justify-between items-center hover:bg-blue-50">
                          <button type="button" onClick={() => setExpandedLots(prev => ({ ...prev, [groupKey]: !prev[groupKey] }))} className="flex items-center gap-2 flex-1 text-left min-w-0">
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5 text-blue-600 shrink-0"/> : <ChevronRight className="w-3.5 h-3.5 text-blue-600 shrink-0"/>}
                            <span className="font-bold text-blue-700 truncate">{g.model}</span>
                            <span className="text-slate-500 shrink-0">{g.orderNo}</span>
                            {g.templateName ? <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5 truncate max-w-[14rem]" title={`テンプレート: ${g.templateName}`} data-daily-template={g.lotId || g.orderNo}>📋 {g.templateName}</span> : null}
                            <span className="text-xs text-slate-400 shrink-0">({g.steps.length}工程 / {g.totalCount}件)</span>
                            {g.workers.length > 0 && <span className="text-xs text-slate-500 shrink-0">担当: {g.workers.join(', ')}</span>}
                          </button>
                          <span className="font-mono font-bold text-blue-600 shrink-0 ml-2">{formatTime(g.totalSec)}</span>
                        </div>
                        {isExpanded && (
                          <div className="bg-slate-50 border-t border-blue-100">
                            <table className="w-full text-xs">
                              <tbody>
                                {g.steps.map((s) => (
                                  <tr key={s.stepId} className="border-b border-slate-200 last:border-b-0 hover:bg-blue-50/40">
                                    <td className="px-4 py-1.5 align-top w-1/2">
                                      <div className="font-bold text-slate-700 truncate" title={s.stepName}>{s.stepName}</div>
                                      <div className="text-xs text-slate-400 mt-0.5">
                                        {s.units.length}件 ・{s.workers.join(', ')}
                                      </div>
                                    </td>
                                    <td className="px-2 py-1.5 align-top">
                                      <div className="flex flex-wrap gap-1">
                                        {s.units.map((u, i) => (
                                          <span key={i} className="inline-flex items-center gap-1 bg-white border border-blue-200 rounded px-1.5 py-0.5">
                                            <span className="text-xs text-slate-500">{u.unitSn}</span>
                                            <span className="font-mono font-bold text-blue-700">{formatTime(u.duration)}</span>
                                          </span>
                                        ))}
                                      </div>
                                    </td>
                                    <td className="px-3 py-1.5 align-top text-right whitespace-nowrap">
                                      <span className="font-mono font-bold text-blue-600">{formatTime(s.totalSec)}</span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : <div className="p-3 text-center text-slate-400 text-xs">データなし</div>}
            </div>
            {/* 間接明細 */}
            <div className="border rounded-xl overflow-hidden">
              <div className="bg-amber-600 text-white px-3 py-1.5 text-sm font-bold flex justify-between"><span>間接作業 ({filteredIndirect.length}件)</span><span className="font-mono">{formatTime(indirectSeconds)}</span></div>
              {filteredIndirect.length > 0 ? (
                <div className="divide-y max-h-48 overflow-y-auto">
                  {filteredIndirect.map((w, i) => (
                    <div key={i} className="px-3 py-1 text-xs flex justify-between items-center">
                      <span><span className="font-bold text-amber-700 mr-1">{w.workerName}</span><span className="bg-amber-100 text-amber-700 px-1.5 rounded font-bold mr-1">{w.category}</span>{w.note && <span className="text-slate-400">{w.note}</span>}{w.manual && <span className="text-purple-400 ml-1">(手動)</span>}</span>
                      <span className="font-mono font-bold text-amber-600">{formatTime(w.duration || 0)}</span>
                    </div>
                  ))}
                </div>
              ) : <div className="p-3 text-center text-slate-400 text-xs">データなし</div>}
            </div>
            {/* 追加登録 */}
            {isSingleDay && selectedWorkers.length === 1 && (
              <div className="border-2 border-dashed border-purple-300 rounded-xl p-3 bg-purple-50">
                <div className="text-xs font-bold text-purple-700 mb-2 flex items-center gap-1"><Plus className="w-3 h-3"/> 間接作業を追加登録（{selectedWorkers[0]}）</div>
                <div className="flex gap-2 flex-wrap">
                  <select value={addCategory} onChange={e => setAddCategory(e.target.value)} className="border rounded px-2 py-1 text-xs flex-1 min-w-[100px]"><option value="">ジャンル</option>{categories.map(c => <option key={c} value={c}>{c}</option>)}</select>
                  <input type="number" value={addDuration} onChange={e => setAddDuration(e.target.value)} className="border rounded px-2 py-1 text-xs w-16" placeholder="分"/>
                  <input value={addNote} onChange={e => setAddNote(e.target.value)} className="border rounded px-2 py-1 text-xs flex-1 min-w-[80px]" placeholder="備考"/>
                  <button onClick={handleAddManual} className="bg-purple-600 text-white px-3 py-1 rounded text-xs font-bold hover:bg-purple-700">追加</button>
                </div>
              </div>
            )}
          </>)}

          {tab === 'analysis' && (<>
            {/* 直間比率バー */}
            <div className="border rounded-xl p-4">
              <div className="text-sm font-bold text-slate-700 mb-2">直間比率</div>
              <div className="flex h-8 rounded-lg overflow-hidden">
                {directSeconds > 0 && <div className="bg-blue-500 flex items-center justify-center text-white text-xs font-bold" style={{width: `${directRatio}%`}}>直工 {directRatio.toFixed(0)}%</div>}
                {indirectSeconds > 0 && <div className="bg-amber-500 flex items-center justify-center text-white text-xs font-bold" style={{width: `${100-directRatio}%`}}>間接 {(100-directRatio).toFixed(0)}%</div>}
              </div>
            </div>
            {/* 間接ジャンル別 */}
            <div className="border rounded-xl p-4">
              <div className="text-sm font-bold text-slate-700 mb-3">間接作業 ジャンル別内訳</div>
              {catEntries.length > 0 ? catEntries.map(([cat, sec]) => (
                <div key={cat} className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-bold text-slate-600 w-16 text-right shrink-0">{cat}</span>
                  <div className="flex-1 bg-slate-100 rounded-full h-5 overflow-hidden"><div className="h-full bg-amber-500 rounded-full flex items-center pl-2" style={{width: `${(sec/maxCatSec)*100}%`}}><span className="text-xs text-white font-bold">{formatTime(sec)}</span></div></div>
                  <span className="text-xs text-slate-400 w-10 text-right font-mono">{((sec/3600)).toFixed(1)}h</span>
                </div>
              )) : <div className="text-center text-slate-400 text-xs py-4">データなし</div>}
            </div>
            {/* 作業者別直間比 */}
            {Object.keys(workerBreakdown).length > 1 && (
              <div className="border rounded-xl p-4">
                <div className="text-sm font-bold text-slate-700 mb-3">作業者別 直間比率</div>
                {Object.entries(workerBreakdown).map(([name, wb]) => {
                  const total = wb.direct + wb.indirect;
                  const dr = total > 0 ? (wb.direct / total) * 100 : 0;
                  return (
                    <div key={name} className="mb-2">
                      <div className="flex justify-between text-xs mb-0.5"><span className="font-bold">{name}</span><span className="text-slate-400">直工{dr.toFixed(0)}% / 合計{(total/3600).toFixed(2)}h</span></div>
                      <div className="flex h-4 rounded overflow-hidden">
                        {wb.direct > 0 && <div className="bg-blue-500" style={{width: `${dr}%`}}/>}
                        {wb.indirect > 0 && <div className="bg-amber-500" style={{width: `${100-dr}%`}}/>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>)}
        </div>
      </div>
    </div>
  );
};

export { DailySummaryModal };
