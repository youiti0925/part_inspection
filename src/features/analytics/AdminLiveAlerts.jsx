// 目的: 「管理者の画面 → 今の警告の帯」 進行中の作業の遅れ・不良・並びの異常を管理者に知らせる
// 入力: lots・customTargetTimes・modelGroups・improvements・cfg(読むだけ)
// 出力: 描いた帯(書き込み無し)
// 呼ぶ人: src/App.jsx(管理者でログインした時の本体)
// 触る外の物: なし(Firestore を直接触らない)
// 確かめ方: npm test・verify-move-proof・エミュレータで 管理者の画面
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useMemo, useRef } from 'react';
import { PDCA_STALE_DAYS, computeVerdict } from '../../domain/goal/verdictEngine.js';
import { lotOnceKeysOf } from '../../domain/lotOnce.js';
import { getEffectiveTargetTime, measureWindow } from '../../domain/measureWindow.js';

// =============================================================================
//  管理者向けライブアラート — どの画面にいても右下に固定表示 (管理者ログイン時のみマウント)
//  ①時間オーバー: 進行中タスク(全作業者)が目標時間を超過  ②NG発生: 未修正のNGタスク
//  5秒毎に再集計。読み取りのみ。「30分非表示」で一時ミュート可。
// =============================================================================
const AdminLiveAlerts = ({ lots = [], customTargetTimes = {}, modelGroups = [], improvements = [], cfg = {} }) => {
  const c = { enabled: false, showNG: true, showOverrun: true, showStale: true, autoDismissMin: 0, ...(cfg || {}) };
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  const [mutedUntil, setMutedUntil] = useState(0);
  const shownRef = useRef({ sig: '', at: 0 }); // 表示後N分で自動消滅の基準
  useEffect(() => { const iv = setInterval(() => setTick(t => t + 1), 5000); return () => clearInterval(iv); }, []);
  const { overs, ngs, stales } = useMemo(() => {
    const overs = []; const ngs = []; const stales = []; const now = Date.now();
    // 改善PDCA: 対策実施から一定日数が経っても効果が出ない/悪化しているカルテ(効果測定中)を「放置」として警告
    (improvements || []).forEach(im => {
      if (im.status !== 'measuring' || !im.actionDate || !im.baseline) return;
      const days = Math.floor((now - im.actionDate) / 86400000);
      if (days < PDCA_STALE_DAYS) return;
      const a = measureWindow(lots, { model: im.model, stepKey: im.stepKey, templateId: im.templateId || undefined, customTargetTimes, modelGroups, startMs: im.actionDate, endMs: now });
      const v = computeVerdict(im.actionBaseline || im.baseline, a, im.kpi || 'time');
      if (v.result === 'improved') return; // 効いていれば放置ではない
      stales.push({ id: im.id, model: im.model, title: im.stepTitle || im.stepKey, days, verdict: v });
    });
    (lots || []).forEach(l => {
      if (l.status === 'completed') return;
      const steps = l.steps || []; const qty = l.quantity || 1; const tasks = l.tasks || {};
      steps.forEach((st, si) => {
        const tgt = getEffectiveTargetTime(st, l.model, customTargetTimes, modelGroups);
        // ロット1回工程: 回数キー(lot-k)を走査 (バッチ按分なし)
        if (st.lotOnce) {
          lotOnceKeysOf(tasks, st).forEach((k, kIdx) => {
            const t = tasks[k]; if (!t) return;
            if (t.status === 'ng' || t.status === 'reworking') ngs.push({ id: `${l.id}-${k}`, ord: l.orderNo || l.id, model: l.model, title: `${st.title}（${kIdx + 1}回目）`, u: kIdx, reason: t.ngReason || '', worker: t.workerName || '', reworking: t.status === 'reworking', isLot: true });
            if (t.status === 'processing' && t.startTime && tgt > 0) {
              const sec = (t.duration || 0) + Math.floor((now - t.startTime) / 1000);
              if (sec >= tgt) overs.push({ id: `${l.id}-${k}`, ord: l.orderNo || l.id, model: l.model, title: `${st.title}（${kIdx + 1}回目）`, u: kIdx, sec, tgt, worker: t.workerName || '', isLot: true });
            }
          });
          return;
        }
        // 一括(バッチ)= 同一startTimeのprocessing群。完了時に按分されるため目標×Nと比較する
        const procMap = {};
        for (let u = 0; u < qty; u++) {
          const t = tasks[st.id ? `${st.id}-${u}` : `${si}-${u}`] || tasks[`${si}-${u}`];
          if (t && t.status === 'processing' && t.startTime) procMap[t.startTime] = (procMap[t.startTime] || 0) + 1;
        }
        for (let u = 0; u < qty; u++) {
          const t = tasks[st.id ? `${st.id}-${u}` : `${si}-${u}`] || tasks[`${si}-${u}`];
          if (!t) continue;
          if (t.status === 'ng' || t.status === 'reworking') ngs.push({ id: `${l.id}-${si}-${u}`, ord: l.orderNo || l.id, model: l.model, title: st.title, u, reason: t.ngReason || '', worker: t.workerName || '', reworking: t.status === 'reworking' });
          if (t.status === 'processing' && t.startTime && tgt > 0) {
            const bN = Math.max(1, procMap[t.startTime] || 1);
            const tgtN = tgt * bN;
            const sec = (t.duration || 0) + Math.floor((now - t.startTime) / 1000);
            if (sec >= tgtN) overs.push({ id: `${l.id}-${si}-${u}`, ord: l.orderNo || l.id, model: l.model, title: st.title + (bN > 1 ? `（${bN}台一括）` : ''), u, sec, tgt: tgtN, worker: t.workerName || '' });
          }
        }
      });
    });
    overs.sort((a, b) => (b.sec / b.tgt) - (a.sec / a.tgt));
    return { overs, ngs, stales };
  }, [lots, tick, customTargetTimes, modelGroups, improvements]);
  const fOvers = c.showOverrun ? overs : [];
  const fNgs = c.showNG ? ngs : [];
  const fStales = c.showStale ? stales : [];
  const total = fOvers.length + fNgs.length + fStales.length;
  const fmtMS = (s) => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const sig = [...fOvers, ...fNgs, ...fStales].map(x => x.id).sort().join('|');
  if (shownRef.current.sig !== sig) shownRef.current = { sig, at: Date.now() };
  const autoMin = Number(c.autoDismissMin) || 0;
  const autoHidden = autoMin > 0 && !!sig && (Date.now() - shownRef.current.at) >= autoMin * 60000;
  if (!c.enabled || !total || Date.now() < mutedUntil || autoHidden) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[120] w-[340px] max-w-[92vw] pointer-events-auto">
      <div className="bg-white rounded-2xl shadow-2xl border-2 border-rose-300 overflow-hidden">
        <button onClick={() => setOpen(o => !o)} className="w-full px-4 py-2.5 bg-rose-600 text-white flex items-center justify-between gap-2 animate-pulse">
          <span className="font-black text-sm flex items-center gap-2">⚠ 作業アラート
            {fOvers.length > 0 && <span className="bg-white/25 px-1.5 py-0.5 rounded text-xs">⏰ 時間オーバー {fOvers.length}</span>}
            {fNgs.length > 0 && <span className="bg-white/25 px-1.5 py-0.5 rounded text-xs">🛑 NG {fNgs.length}</span>}
            {fStales.length > 0 && <span className="bg-white/25 px-1.5 py-0.5 rounded text-xs">📋 効果なし {fStales.length}</span>}
          </span>
          <span className="text-xs font-bold">{open ? '閉じる ▼' : '詳細 ▲'}</span>
        </button>
        {open && (
          <div className="max-h-72 overflow-auto divide-y divide-slate-100">
            {fOvers.map(o => (
              <div key={'o' + o.id} className="px-3 py-2 text-xs bg-rose-50/50">
                <div className="flex items-center gap-1.5"><span className="font-black text-rose-600">⏰ 時間オーバー</span><span className="font-mono text-slate-500">{o.ord}</span><span className="text-slate-400 truncate">{o.model}</span></div>
                <div className="mt-0.5 font-bold text-slate-700 truncate">{o.title} #{o.u + 1}{o.worker ? <span className="font-normal text-slate-500"> ／ {o.worker}</span> : null}</div>
                <div className="font-mono text-rose-600 font-bold">{fmtMS(o.sec)} <span className="text-slate-400 font-normal">/ 目標 {fmtMS(o.tgt)} ({Math.round(o.sec / o.tgt * 100)}%)</span></div>
              </div>
            ))}
            {fNgs.map(n => (
              <div key={'n' + n.id} className="px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5"><span className="font-black text-rose-600">🛑 {n.reworking ? 'NG修正中' : 'NG発生'}</span><span className="font-mono text-slate-500">{n.ord}</span><span className="text-slate-400 truncate">{n.model}</span></div>
                <div className="mt-0.5 font-bold text-slate-700 truncate">{n.title} #{n.u + 1}{n.worker ? <span className="font-normal text-slate-500"> ／ {n.worker}</span> : null}</div>
                {n.reason && <div className="text-slate-500 truncate" title={n.reason}>理由: {n.reason}</div>}
              </div>
            ))}
            {fStales.map(s => (
              <div key={'s' + s.id} className="px-3 py-2 text-xs bg-amber-50/60">
                <div className="flex items-center gap-1.5"><span className="font-black text-amber-700">📋 改善が効いていない</span><span className="text-slate-400 truncate">{s.model}</span></div>
                <div className="mt-0.5 font-bold text-slate-700 truncate">{s.title}</div>
                <div className="text-slate-500">実施から{s.days}日経過 ・ {s.verdict?.label}: {s.verdict?.result === 'worse' ? '悪化' : (s.verdict?.result === 'insufficient' ? '標本不足' : '横ばい')}{s.verdict?.deltaPct != null && s.verdict.result === 'worse' ? ` (${s.verdict.deltaPct > 0 ? '+' : ''}${s.verdict.deltaPct}%)` : ''}</div>
              </div>
            ))}
            <div className="px-3 py-2 bg-slate-50 flex items-center justify-between">
              <span className="text-xs text-slate-400">5秒毎に自動更新</span>
              <button onClick={() => { setMutedUntil(Date.now() + 30 * 60 * 1000); setOpen(false); }} className="text-xs font-bold text-slate-500 hover:text-slate-700 underline">30分非表示</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export { AdminLiveAlerts };
