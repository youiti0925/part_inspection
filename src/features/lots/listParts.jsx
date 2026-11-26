// 目的: 「ロット → 検査リストの小さな部品」 使う号機の色分けバッジ(UnitBadge)・狭い画面で畳む枠(NarrowFold)・PC から到着予定を入れるセル(ArrivalCell)
// 入力: summary・lot・arrival・saveData・currentUserName ほか(props)
// 出力: 描いた部品の画面。到着予定は saveData で保存(組立ポータルと同じ形)
// 呼ぶ人: src/features/lots/InspectionListView(検査リスト)
// 触る外の物: ArrivalCell は saveData 経由で到着予定を書く(部品自体は直接触らない)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState } from 'react';
import { isSplitArrival, splitsOf, formatSplits } from '../../domain/arrivalSplits.js';

// 🚚 P164 製品 App.jsx の ArrivalCell を写した(2026-09-27・title の全角空白だけ \u3000 と書いた)。工程連絡が OFF なら出さない(arrivalOn)。
// 検査リスト(表)の🚚到着予定セル。PCから直接入れられるように(今まで到着予定は組立ポータルからしか入らなかった)。
//   ⚠書き込む形は ContactPortal の registerArrival と完全に同じにする。ここだけ形が違うと、
//     到着→入荷時間の自動反映(contactArrivalDT が date+time を読む)が黙って効かなくなる。
//   by は入れた人。group='' = 検査が自分で入れた(組立の班が知らせたのではない)。
const ArrivalCell = ({ lot, arrival, saveData, currentUserName }) => {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState({ date: '', time: '' });
  const todayStr = (() => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; })();
  const has = arrival && arrival.time;
  // 🚚 この欄に出ているのが「同じ指図の別ロットへの連絡を、反映で広げた札」かどうか。
  //   ⚠広げた札は原本が別のロットに1件あるだけ。ここで直すと**このロット専用の到着予定が新しく1件できて**、
  //     以後そちらが勝つ(原本は変わらない)。黙ってやると「直したのに元の連絡が変わっていない」になるので、必ず断る。
  const spread = !!(arrival && arrival._spreadFrom);
  const save = () => {
    if (!d.time) return;
    if (spread && !window.confirm(`この到着予定は、同じ指図の別ロットへの連絡を反映で広げて出している物です。\n\nここで直すと、このロット専用の到着予定が新しくできます（元の連絡は変わりません）。\nよろしいですか？`)) return;
    // ⚠分納(便が2つ以上)で登録されているロットをここで直しても、splits を書き換えていないので
    //   画面は今までの便を出し続け、直した時間が黙って効かなかった(2026-08-05 発覚)。
    //   ここは「1件に直す」入口なので、便の内訳が消えることを必ず断ってから splits ごと置き換える。
    if (isSplitArrival(arrival) && !window.confirm(`このロットは分納（${splitsOf(arrival).length}便）で登録されています。\n${formatSplits(splitsOf(arrival))}\n\nここで直すと便の内訳は消えて ${d.time} の1件になります。よろしいですか？`)) return;
    saveData('arrival_times', lot.id, {
      orderNo: lot.orderNo || '', model: lot.model || '',
      quantity: lot.quantity || 0, dueDate: lot.dueDate || '',   // 組立ポータル(buildArrivalDoc)と同じ形にそろえる
      date: d.date || todayStr, time: d.time, splits: [],        // splits を書かないと前の便が残り続ける
      by: currentUserName || '検査', group: '', viaReq: '', at: Date.now(),
    });
    setOpen(false);
  };
  if (!open) {
    return has
      ? <button onClick={() => { setD({ date: arrival.date || todayStr, time: arrival.time }); setOpen(true); }}
          title={`到着予定 (登録: ${arrival.by || '?'}${arrival.group ? ` / ${arrival.group}` : ''})3000クリックで直す${spread ? `／ ⚠この札は同じ指図の別ロットへの連絡を、検査が「到着予定を反映」した時に広げた物です${arrival._spreadBy ? `（反映: ${arrival._spreadBy}）` : ''}。組立がこのロットについて直接言ってきた物ではありません。` : ''}`}
          className="fi-tap-text font-black text-teal-800 bg-teal-50 border border-teal-300 rounded px-1.5 py-0.5 whitespace-nowrap hover:bg-teal-100">
          🚚 {arrival.date ? `${String(arrival.date).slice(5).replace('-', '/')} ` : ''}{arrival.time}
          {/* 同じ指図の別ロットへ広げた札。組立が直接言ってきた物と見分けが付くようにする */}
          {spread && <span className="ml-1 font-normal text-teal-600">・同じ指図から</span>}
        </button>
      : <button onClick={() => { setD({ date: todayStr, time: '' }); setOpen(true); }}
          title="到着予定を入れる" className="fi-tap-text font-bold text-slate-300 border border-dashed border-slate-300 rounded px-1.5 py-0.5 hover:text-teal-700 hover:border-teal-400">＋ 入力</button>;
  }
  return (
    <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      <input type="date" value={d.date} onChange={e => setD(p => ({ ...p, date: e.target.value }))} className="border border-slate-300 rounded px-1 py-0.5 fi-tap-text" />
      <input type="time" value={d.time} onChange={e => setD(p => ({ ...p, time: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setOpen(false); }} autoFocus className="border border-slate-300 rounded px-1 py-0.5 fi-tap-text font-black" />
      <button onClick={save} disabled={!d.time} className="px-1.5 py-0.5 rounded bg-teal-600 text-white fi-tap-text font-black disabled:opacity-40">✓</button>
      <button onClick={() => setOpen(false)} className="px-1 text-slate-400 fi-tap-text">×</button>
    </div>
  );
};

const NarrowFold = ({ fold, summary, className = '', children }) => {
  if (!fold) return <>{children}</>;
  return (
    <details className={`shrink-0 bg-white rounded-lg shadow-sm border border-slate-200 ${className}`}>
      <summary className="list-none cursor-pointer px-3 min-h-[44px] flex items-center gap-2 text-sm font-bold text-slate-700 select-none">{summary}</summary>
      {children}
    </details>
  );
};

export { ArrivalCell, NarrowFold };
