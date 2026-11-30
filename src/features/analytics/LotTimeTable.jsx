// 目的: 「ロットの作業時間の表」 ロットの各作業の開始・終了・作業者を表にして、時間の直しを onSaveTasks で返す
// 入力: props(lot・onSaveTasks など)
// 出力: 画面(JSX)・直した作業の差分
// 呼ぶ人: src/App.jsx(分析の要確認・作業画面の外の作業時間の窓)
// 触る外の物: なし(保存は呼ぶ側の onSaveTasks)
// 確かめ方: npm test・node scripts/verify-move-proof.mjs --only src/features/analytics/LotTimeTable.jsx
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState } from 'react';

// =============================================================================
//  提出前チェック＆全バックアップ — データの欠損/矛盾を自動点検 + 全データをJSON書き出し
//  すべて読み取り(書き込み無し)。復元(取り込み)はデータ上書きの危険があるため別途・厳重確認で実装。
// =============================================================================
// 測定時間表(工程×台数): 異常セルを色分けし、セルtapで「目標で埋める/実時間手入力/そのまま」で人が判断して直す再利用部品。
//   異常=ヒントであって判定ではない。全体を見て人が決める。onSaveTasks(newTasks) で保存。
const LotTimeTable = ({ lot, onSaveTasks }) => {
  const [ti, setTi] = useState(null);
  const steps = lot.steps || []; const qty = lot.quantity || 1; const tasks = lot.tasks || {};
  const fmt = (s) => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const anomOf = (t) => { if (!t || t.status !== 'completed') return null; const d = t.duration || 0; if (!d) return 'high'; if (d < 5) return 'mid'; if (d > 14400) return 'high'; if (t.firstStartTime && t.endTime && t.endTime < t.firstStartTime) return 'high'; return null; };
  // その台(si,u)に紐づく「実在する全タスクキー」を返す(id系 `stepId-台` と 旧式 `工程index-台` の両方)。
  //   異常値検出はタスクの生キーを読むので、修正・該当なしは"実在する全キー"に反映しないと「直したのに別キーに書いて異常が残る/重複が増える」バグになる(異常値検出バグ修正の核心)。
  const cellKeys = (si, u) => {
    const st = steps[si];
    if (st?.lotOnce) return [`${st.id}-lot-${u}`];
    const ks = [];
    if (st?.id && tasks[`${st.id}-${u}`] !== undefined) ks.push(`${st.id}-${u}`);
    if (tasks[`${si}-${u}`] !== undefined) ks.push(`${si}-${u}`);
    if (!ks.length) ks.push(st?.id ? `${st.id}-${u}` : `${si}-${u}`); // 未作成なら既定(id系)キー
    return ks;
  };
  // 表示は異常な方を優先(複数キーに台があると古い異常が紛れるため。赤を見逃さない)。
  const getT = (si, u) => { const ts = cellKeys(si, u).map(k => tasks[k]).filter(Boolean); return ts.find(t => anomOf(t)) || ts[0] || null; };
  // ロット1回工程の実施回数 (列数)
  const colsOf = (si) => { const st = steps[si]; if (!st?.lotOnce) return qty; return Math.max(1, Object.keys(tasks).filter(k => k.startsWith(`${st.id}-lot-`)).length); };
  // 手入力で時間を確定。全キーに反映。endTime = firstStartTime + duration にして時刻の逆転(終了<開始)も同時に解消し時刻を実時間と整合させる。
  const apply = (keys, sec) => {
    const d = Math.round(sec);
    // 一部だけ skipped(レガシー重複: id系=該当なし + 数値系=異常completed 等)なら、該当なしキーは巻き込まず
    //   completed キーだけ直す(意図的な該当なしを無言で復活させない)。全キーが skipped の純粋な該当なしセルで
    //   時間確定した場合のみ、ユーザーの明示操作として全キーを completed に戻す。
    const nonSkipped = keys.filter(key => tasks[key]?.status !== 'skipped');
    const targetKeys = nonSkipped.length > 0 ? nonSkipped : keys;
    const nt = { ...tasks };
    targetKeys.forEach(key => { const cur = tasks[key] || {}; const fst = Number(cur.firstStartTime) || Date.now(); nt[key] = { ...cur, status: 'completed', duration: d, startTime: null, firstStartTime: fst, endTime: fst + d * 1000, manualTime: true }; });
    onSaveTasks(nt); setTi(null);
  };
  // 該当なし(対象外)= この台はこの工程に該当しない。集計・異常から除外。全キーに反映。
  const markSkip = (keys) => { const nt = { ...tasks }; keys.forEach(key => { const cur = tasks[key] || {}; nt[key] = { ...cur, status: 'skipped', skipReason: cur.skipReason || '該当なし(対象外)', skipAt: cur.skipAt || Date.now(), endTime: cur.endTime || Date.now() }; }); onSaveTasks(nt); setTi(null); };
  // 該当なしを解除 = 測定値(完了)に戻す。
  const unskip = (keys) => { const nt = { ...tasks }; keys.forEach(key => { const cur = tasks[key]; if (cur) nt[key] = { ...cur, status: 'completed' }; }); onSaveTasks(nt); setTi(null); };
  // 一括: この工程の #2以降を該当なしに(1台目は残す)。ロットで1回だけの工程の過去データ片付け用。
  const rowSkipFromSecond = (si) => {
    const st = steps[si]; if (st?.lotOnce) return; const n = colsOf(si); if (n <= 1) return;
    if (!confirm(`「${st.title}」の #2以降（${n - 1}台）を「該当なし(対象外)」にしますか？\n1台目だけ残します。ロットで1回だけの工程の過去データ向けです（後で個別に解除できます）。`)) return;
    const nt = { ...tasks };
    for (let u = 1; u < n; u++) { cellKeys(si, u).forEach(key => { const cur = nt[key]; if (cur && cur.status === 'completed') nt[key] = { ...cur, status: 'skipped', skipReason: '該当なし(2台目以降)', skipAt: Date.now(), endTime: cur.endTime || Date.now() }; }); }
    onSaveTasks(nt);
  };
  let anom = 0; steps.forEach((s, si) => { for (let u = 0; u < colsOf(si); u++) if (anomOf(getT(si, u))) anom++; });
  const tiTotal = ti ? (parseInt(ti.min) || 0) * 60 + (parseInt(ti.sec) || 0) : 0;
  return (
    <div className="border border-slate-200 rounded-lg overflow-hidden mb-3">
      <div className="px-3 py-2 bg-slate-800 text-white text-xs font-bold flex items-center justify-between gap-2"><span className="truncate">{lot.orderNo} ・ {lot.model} ({qty}台)</span>{anom > 0 ? <span className="bg-rose-600 px-1.5 py-0.5 rounded shrink-0">要確認 {anom}</span> : <span className="bg-emerald-600 px-1.5 py-0.5 rounded shrink-0">OK</span>}</div>
      <div className="overflow-auto max-h-[50vh]">
        <table className="w-full text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-100"><tr><th className="px-2 py-1 text-left font-bold border-b sticky left-0 bg-slate-100">工程</th><th className="px-1 py-1 text-center border-b">目標</th>{Array.from({ length: qty }, (_, u) => <th key={u} className="px-1 py-1 text-center border-b">#{u + 1}</th>)}</tr></thead>
          <tbody>
            {steps.map((s, si) => (
              <tr key={si} className="border-b border-slate-50">
                <td className="px-2 py-1 font-bold sticky left-0 bg-white truncate max-w-[9rem]">{s.lotOnce ? <span title={s.title}>{s.title}</span> : <button onClick={() => rowSkipFromSecond(si)} className="text-left hover:text-amber-700 hover:underline truncate w-full" title={`「${s.title}」の #2以降を該当なし(対象外)にする（ロットで1回だけの工程の過去データ向け）`}>{s.title}</button>}</td>
                <td className="px-1 py-1 text-center text-slate-400 font-mono">{s.targetTime || '-'}</td>
                {s.lotOnce ? (
                  // ロット1回(段取り)工程: 回数分を1つの<td colSpan={qty}>にまとめ、中で回数チップをflex配置(複数回でも列がズレない)
                  <td colSpan={qty} className="px-0.5 py-0.5"><div className="flex flex-wrap items-center gap-1 justify-center">{Array.from({ length: colsOf(si) }, (_, u) => { const keys = cellKeys(si, u); const t = getT(si, u); const a = anomOf(t); const isDone = t?.status === 'completed'; const bg = a ? (a === 'high' ? 'bg-rose-100 text-rose-700 ring-1 ring-inset ring-rose-300' : 'bg-amber-100 text-amber-700 ring-1 ring-inset ring-amber-300') : (isDone ? 'bg-slate-50 text-slate-700' : 'text-slate-300'); const cellLabel = `${u + 1}回目`; return (<button key={u} onClick={() => setTi({ keys, label: `${s.title} ${cellLabel}`, min: String(Math.floor((t?.duration || 0) / 60) || ''), sec: String((t?.duration || 0) % 60 || ''), targetSec: s.targetTime || 0 })} className={`min-w-[2.6rem] rounded px-1 py-0.5 font-mono font-bold ${bg} hover:opacity-80`} title={`📦${cellLabel} ${isDone ? 'タップで直す' : (t?.status || '未着手')}`}>{`${cellLabel} `}{isDone ? fmt(t.duration) : (t?.status === 'skipped' ? '対象外' : (t?.status === 'ng' ? 'NG' : '·'))}</button>); })}</div></td>
                ) : (
                  Array.from({ length: colsOf(si) }, (_, u) => { const keys = cellKeys(si, u); const t = getT(si, u); const a = anomOf(t); const isDone = t?.status === 'completed'; const bg = a ? (a === 'high' ? 'bg-rose-100 text-rose-700 ring-1 ring-inset ring-rose-300' : 'bg-amber-100 text-amber-700 ring-1 ring-inset ring-amber-300') : (isDone ? 'bg-slate-50 text-slate-700' : 'text-slate-300'); const cellLabel = `#${u + 1}`; return (<td key={u} className="px-0.5 py-0.5 text-center"><button onClick={() => setTi({ keys, label: `${s.title} ${cellLabel}`, min: String(Math.floor((t?.duration || 0) / 60) || ''), sec: String((t?.duration || 0) % 60 || ''), targetSec: s.targetTime || 0 })} className={`w-full min-w-[2.6rem] rounded px-1 py-0.5 font-mono font-bold ${bg} hover:opacity-80`} title={`${isDone ? 'タップで直す' : (t?.status || '未着手')}`}>{isDone ? fmt(t.duration) : (t?.status === 'skipped' ? '対象外' : (t?.status === 'ng' ? 'NG' : '·'))}</button></td>); })
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {ti && (
        <div className="fixed inset-0 z-[330] bg-black/50 flex items-center justify-center p-4" onClick={() => setTi(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xs overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="bg-indigo-600 text-white p-3 text-center font-bold text-sm">{ti.label} を直す</div>
            <div className="p-4 space-y-3">
              {ti.keys.length > 0 && ti.keys.every(k => tasks[k]?.status === 'skipped') && <div className="text-center text-xs text-slate-500 bg-slate-50 border rounded py-1">現在「該当なし(対象外)」です</div>}
              <div className="flex items-center justify-center gap-1.5"><input type="number" min="0" value={ti.min} onChange={e => setTi(p => ({ ...p, min: e.target.value }))} className="border rounded p-2 text-lg w-16 text-center font-mono" placeholder="0" /><span className="font-bold text-sm">分</span><input type="number" min="0" max="59" value={ti.sec} onChange={e => setTi(p => ({ ...p, sec: e.target.value }))} className="border rounded p-2 text-lg w-16 text-center font-mono" placeholder="0" /><span className="font-bold text-sm">秒</span></div>
              <div className="text-center text-xs text-slate-400">= {tiTotal} 秒</div>
              {ti.targetSec > 0 && <button onClick={() => setTi(p => ({ ...p, min: String(Math.floor(ti.targetSec / 60)), sec: String(ti.targetSec % 60) }))} className="w-full py-1.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg text-blue-700 font-bold text-xs">目標 {ti.targetSec}秒 を入れる</button>}
              <div className="flex gap-2"><button onClick={() => setTi(null)} className="flex-1 py-2.5 border rounded-xl font-bold text-slate-600 hover:bg-slate-50">そのまま（変更しない）</button><button disabled={tiTotal <= 0} onClick={() => apply(ti.keys, tiTotal)} className={`flex-1 py-2.5 rounded-xl font-bold text-white ${tiTotal > 0 ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-slate-300 cursor-not-allowed'}`}>この時間で確定</button></div>
              {/* 該当なし(対象外): ロットで1回だけの工程の2台目以降など、本来やらない台。集計・異常から除外。 */}
              {ti.keys.length > 0 && ti.keys.every(k => tasks[k]?.status === 'skipped')
                ? <button onClick={() => unskip(ti.keys)} className="w-full py-2 border border-slate-300 rounded-xl font-bold text-slate-600 hover:bg-slate-50 text-sm">該当なしを解除（測定値に戻す）</button>
                : <button onClick={() => markSkip(ti.keys)} className="w-full py-2 border-2 border-amber-300 bg-amber-50 rounded-xl font-bold text-amber-700 hover:bg-amber-100 text-sm">📦 該当なし（対象外）にする<div className="text-xs font-normal text-amber-600">この台はこの工程をやらない／ロットで1回だけ等。集計・異常から外します</div></button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export { LotTimeTable };
