// 目的: 「分析 → 生産達成率」 標準時間に対する実績の達成率(型式ごとのバー・工程の内訳・全体の推移)を見せる画面
// 入力: lots・customTargetTimes・settings・templates(読むだけ)
// 出力: 描いた画面(書き込み無し)
// 呼ぶ人: src/App.jsx(分析画面 AnalysisView の達成率タブ)
// 触る外の物: なし(Firestore を直接触らない)
// 確かめ方: npm test(achieve-wired・achieveStd)・verify-move-proof・エミュレータで 分析→達成率
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import React, { useState, useMemo } from 'react';
import { achieveRowsOf } from '../../domain/achieveRows.js';

// =============================================================================
//  達成率分析 — 標準時間(目標)に対する実績の達成率(能率)
//  達成率 = 目標時間合計 ÷ 実績時間合計 ×100 (100%超 = 目標より速い)
//  ①品目別×期間指定 ②品目コード関係なく週毎/月毎の全体推移。読み取り集計のみ。
// =============================================================================
const AchievementRateView = ({ lots = [], customTargetTimes = {}, settings = {}, templates = [] }) => {
  const [mode, setMode] = useState('model');      // 'model' | 'trend'
  const [groupBy, setGroupBy] = useState('model'); // 'model' | 'modelTpl' (品目コード / 品目×テンプレ)
  const [expanded, setExpanded] = useState(null);  // クリックで工程別詳細を開いている行のkey
  const [from, setFrom] = useState('');           // YYYY-MM-DD ('' = 制限なし)
  const [to, setTo] = useState('');
  const [bucket, setBucket] = useState('month');  // 'month' | 'week'

  // 全完了タスクを {完了時刻, 品目コード, テンプレ, 工程名, 目標秒, 実績秒} に展開 (抜取スキップ/目標未設定/0秒は除外)
  // 📊 行は achieveRowsOf(③ へ渡す集計と同じ係)。中身は 2026-10-04 より前のここの useMemo と同じ(担当と較正の印を足しただけ)。
  const rows = useMemo(() => achieveRowsOf(lots, customTargetTimes, settings, templates), [lots, customTargetTimes, settings, templates]);

  const pctColor = (p) => p >= 100 ? 'text-emerald-600' : p >= 80 ? 'text-amber-600' : 'text-rose-600';
  const barColor = (p) => p >= 100 ? 'bg-emerald-500' : p >= 80 ? 'bg-amber-500' : 'bg-rose-500';
  const fmtH = (sec) => (sec / 3600).toFixed(1);
  const rateOf = (arr) => { const tg = arr.reduce((a, r) => a + r.tgt, 0), ac = arr.reduce((a, r) => a + r.act, 0); return { tg, ac, rate: ac > 0 ? tg / ac * 100 : null, within: arr.filter(r => r.within).length, n: arr.length }; };

  // ===== ①品目別 (期間指定) =====
  const setPreset = (p) => {
    const t = new Date(); const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (p === 'thisMonth') { setFrom(ymd(new Date(t.getFullYear(), t.getMonth(), 1))); setTo(ymd(new Date(t.getFullYear(), t.getMonth() + 1, 0))); }
    else if (p === 'lastMonth') { setFrom(ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1))); setTo(ymd(new Date(t.getFullYear(), t.getMonth(), 0))); }
    else if (p === '3m') { setFrom(ymd(new Date(t.getFullYear(), t.getMonth() - 3, t.getDate()))); setTo(ymd(t)); }
    else { setFrom(''); setTo(''); }
  };
  const filtered = useMemo(() => {
    const s = from ? new Date(from + 'T00:00:00').getTime() : -Infinity;
    const e = to ? new Date(to + 'T23:59:59').getTime() : Infinity;
    return rows.filter(r => r.ms >= s && r.ms <= e);
  }, [rows, from, to]);
  // グルーピング: 品目コード or 品目×テンプレ。arr を保持して工程別詳細(クリック展開)にも使う
  const byGroup = useMemo(() => {
    const m = {};
    filtered.forEach(r => {
      const key = groupBy === 'modelTpl' ? `${r.model}｜${r.tpl}` : r.model;
      (m[key] = m[key] || []).push(r);
    });
    return Object.entries(m).map(([key, arr]) => ({ key, model: arr[0].model, tpl: arr[0].tpl, arr, ...rateOf(arr) })).sort((a, b) => b.n - a.n);
  }, [filtered, groupBy]);
  // クリックした行の工程別達成率 (詳細)
  const stepDetailOf = (arr) => {
    const m = {}; arr.forEach(r => (m[r.step] = m[r.step] || []).push(r));
    return Object.entries(m).map(([step, a]) => ({ step, ...rateOf(a) })).sort((a, b) => b.n - a.n);
  };
  const total = useMemo(() => rateOf(filtered), [filtered]);

  // ===== ②全体推移 (週毎/月毎・品目コード関係なし) =====
  const trend = useMemo(() => {
    const buckets = [];
    const now = new Date();
    if (bucket === 'month') {
      for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); buckets.push({ key: `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`, label: `${d.getMonth() + 1}月`, s: d.getTime(), e: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(), arr: [] }); }
    } else {
      const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate()); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7)); // 今週の月曜
      for (let i = 15; i >= 0; i--) { const s = new Date(mon); s.setDate(s.getDate() - i * 7); const e = new Date(s); e.setDate(e.getDate() + 7); buckets.push({ key: `${s.getFullYear()}/${String(s.getMonth() + 1).padStart(2, '0')}/${String(s.getDate()).padStart(2, '0')}週`, label: `${s.getMonth() + 1}/${s.getDate()}`, s: s.getTime(), e: e.getTime(), arr: [] }); }
    }
    rows.forEach(r => { const b = buckets.find(b => r.ms >= b.s && r.ms < b.e); if (b) b.arr.push(r); });
    return buckets.map(b => ({ ...b, ...rateOf(b.arr) }));
  }, [rows, bucket]);
  const trendAll = useMemo(() => rateOf(trend.flatMap(b => b.arr)), [trend]);

  const Cards = ({ d, label }) => (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
      <div className="bg-white rounded-xl border border-slate-200 p-3 text-center"><div className="text-xs text-slate-500 font-bold">達成率(能率)</div><div className={`text-2xl font-black font-mono ${d.rate == null ? 'text-slate-300' : pctColor(d.rate)}`}>{d.rate == null ? '—' : d.rate.toFixed(1)}<span className="text-xs">%</span></div><div className="text-xs text-slate-400">目標{fmtH(d.tg)}h ÷ 実績{fmtH(d.ac)}h</div></div>
      <div className="bg-white rounded-xl border border-slate-200 p-3 text-center"><div className="text-xs text-slate-500 font-bold">目標内タスク率</div><div className="text-2xl font-black font-mono text-indigo-700">{d.n ? (d.within / d.n * 100).toFixed(0) : '—'}<span className="text-xs">%</span></div><div className="text-xs text-slate-400">{d.within}/{d.n} タスク</div></div>
      <div className="bg-white rounded-xl border border-slate-200 p-3 text-center"><div className="text-xs text-slate-500 font-bold">対象タスク</div><div className="text-2xl font-black font-mono text-slate-700">{d.n}</div><div className="text-xs text-slate-400">目標設定あり・完了のみ</div></div>
      <div className="bg-white rounded-xl border border-slate-200 p-3 text-center"><div className="text-xs text-slate-500 font-bold">{label}</div><div className="text-sm font-bold text-slate-600 mt-2">{mode === 'model' ? ((from || to) ? `${from || '…'} 〜 ${to || '…'}` : '全期間') : (bucket === 'month' ? '直近12ヶ月' : '直近16週')}</div></div>
    </div>
  );

  return (
    <div className="h-full overflow-auto p-1 space-y-3">
      {/* この行は relative が要る(下の ？ の吹き出しの位置の土台・製品と同じ) */}
      <div className="relative flex items-center gap-2 flex-wrap">
        <div className="flex bg-slate-200 rounded-lg p-1">
          <button onClick={() => setMode('model')} className={`px-4 py-1.5 rounded-md text-sm font-bold ${mode === 'model' ? 'bg-white shadow text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}>品目別（期間指定）</button>
          <button onClick={() => setMode('trend')} className={`px-4 py-1.5 rounded-md text-sm font-bold ${mode === 'trend' ? 'bg-white shadow text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}>全体推移（週・月）</button>
        </div>
        {mode === 'model' ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            {[['今月', 'thisMonth'], ['先月', 'lastMonth'], ['過去3ヶ月', '3m'], ['全期間', 'all']].map(([lb, p]) => <button key={p} onClick={() => setPreset(p)} className="px-2.5 py-1 text-xs rounded-lg font-bold border bg-white text-slate-600 border-slate-300 hover:bg-emerald-50">{lb}</button>)}
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="border border-slate-300 rounded px-2 py-1 text-xs" />
            <span className="text-xs text-slate-400">〜</span>
            <input type="date" value={to} onChange={e => setTo(e.target.value)} className="border border-slate-300 rounded px-2 py-1 text-xs" />
          </div>
        ) : (
          <div className="flex bg-slate-200 rounded-lg p-1">
            <button onClick={() => setBucket('month')} className={`px-3 py-1 rounded-md text-xs font-bold ${bucket === 'month' ? 'bg-white shadow text-emerald-700' : 'text-slate-500'}`}>月毎</button>
            <button onClick={() => setBucket('week')} className={`px-3 py-1 rounded-md text-xs font-bold ${bucket === 'week' ? 'bg-white shadow text-emerald-700' : 'text-slate-500'}`}>週毎</button>
          </div>
        )}
        {/* 式の説明の帯を <details> に畳み、上の行へ合流(製品 PU6 と同じ)。文は1文字も消していない。押す所は44pxの床・吹き出しは right-0。 */}
        <details className="fi-tap-text text-slate-500" data-band="achievement-formula">
          <summary style={{ minHeight: 'max(2.75rem, 44px)' }} className="cursor-pointer list-none select-none text-xs font-bold text-emerald-800 flex items-center px-2 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100">？ 達成率(能率) の計算方法 ▾</summary>
          <div className="z-30 absolute top-full right-0 mt-1 max-w-full w-[420px] bg-white border border-emerald-200 rounded-lg shadow-lg p-3">
            <b>達成率(能率) = 目標時間の合計 ÷ 実績時間の合計 ×100</b>。100%超 = 目標より速く作業できている。目標時間は較正済みの品目別値（無ければ工程の既定値）。抜取で省略した工程・目標未設定・時間0は集計から除外。
          </div>
        </details>
      </div>

      {mode === 'model' ? (
        <>
          <Cards d={total} label="集計期間" />
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-3 mb-2 flex-wrap">
              <div className="text-sm font-bold text-emerald-700">{groupBy === 'modelTpl' ? '品目×テンプレ別' : '品目別'} 達成率（タスク数順）</div>
              <div className="flex bg-slate-200 rounded-lg p-0.5">
                <button onClick={() => { setGroupBy('model'); setExpanded(null); }} className={`px-3 py-1 rounded-md text-xs font-bold ${groupBy === 'model' ? 'bg-white shadow text-emerald-700' : 'text-slate-500'}`}>品目コード</button>
                <button onClick={() => { setGroupBy('modelTpl'); setExpanded(null); }} className={`px-3 py-1 rounded-md text-xs font-bold ${groupBy === 'modelTpl' ? 'bg-white shadow text-emerald-700' : 'text-slate-500'}`}>品目×テンプレ</button>
              </div>
              <span className="text-xs text-slate-400">行をタップ → 工程ごとの達成率を展開</span>
            </div>
            {byGroup.length === 0 ? <div className="text-xs text-slate-400 py-6 text-center">この期間に対象データがありません</div> : (
              <table className="w-full text-xs border-collapse">
                <thead><tr className="bg-slate-100 border-b-2 border-slate-200">
                  <th className="p-2 text-left font-bold">{groupBy === 'modelTpl' ? '品目コード / テンプレ' : '品目コード'}</th><th className="p-2 text-right font-bold">タスク</th><th className="p-2 text-right font-bold">目標(h)</th><th className="p-2 text-right font-bold">実績(h)</th><th className="p-2 text-left font-bold w-[30%]">達成率</th><th className="p-2 text-right font-bold">目標内率</th>
                </tr></thead>
                <tbody>
                  {byGroup.map(x => (
                    <React.Fragment key={x.key}>
                      <tr onClick={() => setExpanded(expanded === x.key ? null : x.key)} className={`border-b border-slate-50 cursor-pointer hover:bg-emerald-50/40 ${expanded === x.key ? 'bg-emerald-50/60' : ''}`}>
                        <td className="p-2 font-mono font-bold">
                          <span className="text-slate-400 mr-1">{expanded === x.key ? '▼' : '▶'}</span>{x.model}
                          {groupBy === 'modelTpl' && <div className="text-xs font-sans font-normal text-indigo-600 pl-4 truncate max-w-[14rem]" title={x.tpl}>{x.tpl}</div>}
                        </td>
                        <td className="p-2 text-right text-slate-500">{x.n}</td>
                        <td className="p-2 text-right font-mono">{fmtH(x.tg)}</td>
                        <td className="p-2 text-right font-mono">{fmtH(x.ac)}</td>
                        <td className="p-2"><div className="flex items-center gap-2"><div className="flex-1 bg-slate-100 rounded h-3 overflow-hidden"><div className={`h-3 ${barColor(x.rate)}`} style={{ width: `${Math.min(100, x.rate / 1.5)}%` }} /></div><span className={`font-black font-mono w-16 text-right ${pctColor(x.rate)}`}>{x.rate.toFixed(1)}%</span></div></td>
                        <td className="p-2 text-right font-mono text-indigo-700">{(x.within / x.n * 100).toFixed(0)}%</td>
                      </tr>
                      {expanded === x.key && (
                        <tr className="border-b border-emerald-100">
                          <td colSpan={6} className="p-0 bg-emerald-50/30">
                            <div className="px-4 py-2">
                              <div className="text-xs font-bold text-emerald-700 mb-1">工程ごとの達成率 — {x.model}{groupBy === 'modelTpl' ? ` / ${x.tpl}` : ''}</div>
                              <table className="w-full text-xs border-collapse">
                                <thead><tr className="text-slate-400 border-b border-emerald-100">
                                  <th className="px-2 py-1 text-left font-bold">工程</th><th className="px-2 py-1 text-right font-bold">タスク</th><th className="px-2 py-1 text-right font-bold">目標(h)</th><th className="px-2 py-1 text-right font-bold">実績(h)</th><th className="px-2 py-1 text-left font-bold w-[30%]">達成率</th><th className="px-2 py-1 text-right font-bold">目標内率</th>
                                </tr></thead>
                                <tbody>
                                  {stepDetailOf(x.arr).map(s => (
                                    <tr key={s.step} className="border-b border-emerald-50">
                                      <td className="px-2 py-1 font-bold truncate max-w-[12rem]" title={s.step}>{s.step}</td>
                                      <td className="px-2 py-1 text-right text-slate-500">{s.n}</td>
                                      <td className="px-2 py-1 text-right font-mono">{fmtH(s.tg)}</td>
                                      <td className="px-2 py-1 text-right font-mono">{fmtH(s.ac)}</td>
                                      <td className="px-2 py-1"><div className="flex items-center gap-2"><div className="flex-1 bg-white rounded h-2.5 overflow-hidden border border-emerald-100"><div className={`h-2.5 ${barColor(s.rate)}`} style={{ width: `${Math.min(100, s.rate / 1.5)}%` }} /></div><span className={`font-black font-mono w-14 text-right ${pctColor(s.rate)}`}>{s.rate.toFixed(0)}%</span></div></td>
                                      <td className="px-2 py-1 text-right font-mono text-indigo-700">{(s.within / s.n * 100).toFixed(0)}%</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            )}
            <div className="text-xs text-slate-400 mt-2">※ バーは150%でフルスケール。緑=100%以上(目標達成)・黄=80%以上・赤=80%未満。行タップで工程別の内訳。</div>
          </div>
        </>
      ) : (
        <>
          <Cards d={trendAll} label="表示範囲" />
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-sm font-bold text-emerald-700 mb-3">全体推移 — 品目コード関係なくまとめた達成率（{bucket === 'month' ? '月毎・直近12ヶ月' : '週毎・直近16週'}）</div>
            <div className="flex items-end gap-1.5 h-44 border-b border-slate-200 pb-1">
              {trend.map(b => (
                <div key={b.key} className="flex-1 flex flex-col items-center justify-end h-full" title={`${b.key}: ${b.rate == null ? 'データなし' : b.rate.toFixed(1) + '%'} (${b.n}タスク)`}>
                  {b.rate != null && <div className={`text-xs font-bold font-mono ${pctColor(b.rate)}`}>{b.rate.toFixed(0)}</div>}
                  <div className={`w-full max-w-[34px] rounded-t ${b.rate == null ? 'bg-slate-100' : barColor(b.rate)}`} style={{ height: `${b.rate == null ? 2 : Math.max(3, Math.min(100, b.rate / 1.5))}%` }} />
                </div>
              ))}
            </div>
            <div className="flex gap-1.5 mt-1">
              {trend.map(b => <div key={b.key} className="flex-1 text-center"><div className="text-xs text-slate-500 font-bold">{b.label}</div><div className="text-[8px] text-slate-300">{b.n || ''}</div></div>)}
            </div>
            <div className="text-xs text-slate-400 mt-2">※ 棒の下の数字=対象タスク数。100%ライン超え（緑）が「標準時間どおりかそれより速い」状態。タスクの完了時刻（無ければロット完了日時）で集計。</div>
          </div>
        </>
      )}
    </div>
  );
};

export { AchievementRateView };
