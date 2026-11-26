// 目的: 「設定 → 端末・容量の『通信の記録』」 画面の更新が止まった時の原因を後で調べる為の記録。この端末の中だけ・ネットへは送らない・「記録をコピー」で写せる。
// 入力: なし(platform/connHealthRecorder.js の記録と購読の表を読むだけ)。
// 出力: カード1枚(購読ごとの最後に来てからの秒・判定・記録の新しい順・「記録をコピー」ボタン)。
// 呼ぶ人: src/ui/ConnHealth.jsx の ConnHealthCard(React.lazy・設定›端末・容量の中)。
// 触る外の物: 端末の localStorage の記録を読むだけ・クリップボード(押した時だけ)。Firestore へは何も読み書きしない。
// 確かめ方: 画面は設定›端末・容量で目視(記録が出る・記録をコピーが動く)。部品の試験は node --test src/domain/__tests__/connHealth.test.mjs。
import React, { useState } from 'react';
import { getConnView, getLive, getHistory, readRing } from '../platform/connHealthRecorder.js';
import { summarize } from '../domain/connHealthJudge.js';

const snapshotText = () => JSON.stringify({ at: new Date().toISOString(), view: getConnView(), rows: summarize(getLive(), Date.now()), history: getHistory(), ring: readRing() });
const hhmm = (t) => { try { return new Date(t).toLocaleTimeString('ja-JP', { hour12: false }); } catch { return String(t); } };

const copyText = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 下へ */ }
  try { // clipboard が無い端末: 選択して人がコピーできるようにする
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand && document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch { return false; }
};

const ConnHealthCard = () => {
  const [now, setNow] = useState(() => Date.now());
  const [msg, setMsg] = useState('');
  const view = getConnView();
  const rows = summarize(getLive(), now);
  const ring = readRing();
  const doCopy = async () => { const ok = await copyText(snapshotText()); setMsg(ok ? '記録をコピーしました(貼り付けて送れます)' : 'コピーできませんでした。下の記録を選んで写してください'); };
  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4" data-testid="conn-health-card">
      <div className="flex items-center gap-2 flex-wrap mb-1"><h3 className="font-bold text-lg">📡 通信の記録</h3><span className="text-xs text-slate-400">この端末の中だけ・ネットへは送りません・読み書きは増えません</span></div>
      <div className="text-sm text-slate-600 mb-2">
        今の判定: <b>{view.verdict || '様子見'}</b>{view.signal ? `(${view.signal})` : ''} / 開いているタブ {view.tabs} / 端末の控え: {view.persistent ? '有り' : '無し'}
        {!view.lsOk ? <b className="text-amber-700"> / 保存できない端末です(この画面を閉じると記録は消えます)</b> : null}
      </div>
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <button type="button" onClick={doCopy} className="px-4 py-2 min-h-11 rounded-lg font-bold text-sm bg-blue-600 text-white hover:bg-blue-700">記録をコピー</button>
        <button type="button" onClick={() => setNow(Date.now())} className="px-4 py-2 min-h-11 rounded-lg font-bold text-sm border border-slate-300 bg-white hover:bg-slate-50">表を更新</button>
      </div>
      {msg && <div className="mb-2 text-sm font-bold text-slate-700">{msg}</div>}
      <div className="text-xs mb-2 overflow-auto max-h-40">
        {rows.length === 0 ? '購読はまだありません' : rows.map((r, i) => (
          <div key={i} className="border-b border-slate-100 py-0.5 font-mono">{r.name} / {r.kind} / {r.fromCache === null ? '-' : (r.fromCache ? '控え' : 'サーバ')} / 最後に来て {r.ageSec === null ? '-' : `${r.ageSec}秒前`}{r.err ? ` / ${r.err}` : ''}</div>
        ))}
      </div>
      <div className="max-h-64 overflow-auto font-mono text-xs">
        {ring.slice(-100).reverse().map((e, i) => (
          <div key={i} className="border-b border-slate-100 py-0.5">{hhmm(e.t)} {e.k} {e.c || ''}{e.doc ? `/${e.doc}` : ''} {e.v !== undefined ? String(e.v) : ''} {e.a || ''} {e.r || ''} {e.code || ''} {e.msg || ''}</div>
        ))}
      </div>
    </div>
  );
};

export default ConnHealthCard;
