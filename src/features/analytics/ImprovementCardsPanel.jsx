// 目的: 「分析 → 改善カード(PDCA)」 重点工程を改善カルテにし、計画/実施中/効果測定中/完了のかんばん盤で進める画面
// 入力: props(improvements・lots・settings・saveData・deleteData・customTargetTimes・modelGroups・currentUserName・templates)
// 出力: 画面(カルテ一覧・かんばん盤・カルテの作成と状態の変更)。保存・削除は saveData・deleteData 経由
// 呼ぶ人: src/App.jsx の AnalysisView(分析の「改善カード」のモード)
// 触る外の物: 改善カルテの保存・削除(props の関数経由)。進行中の上限は improvementCap.js の improvementCapOk で確かめる
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析→改善カード(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import React, { useState, useMemo } from 'react';
import { ClipboardList, Search, Activity, TrendingUp } from 'lucide-react';
import { PDCA_KPIS, computeVerdict } from '../../domain/goal/verdictEngine.js';
import { formatTime } from '../../domain/formatTime.js';
import { generateId } from '../../domain/generateId.js';
import { measureWindow } from '../../domain/measureWindow.js';
import { PDCA_STATUS_META, pdcaFmtSec } from '../../domain/pdcaFormat.js';
import { PdcaVerdictBadge } from './pdcaParts.jsx';
import { profitRanking, crossStepRanking, improvementScoreboard, enumerateModelSteps } from './profitRanking.js';
import { ImprovementCardModal } from './ImprovementCardModal.jsx';
import { ProfitDetailModal } from './ProfitDetailModal.jsx';
import { improvementCapOk } from './improvementCap.js';

const PDCA_COLS = ['計画', '実施中', '効果測定中', '完了'];

const ImprovementCardsPanel = ({ improvements = [], lots = [], settings = {}, saveData, deleteData, customTargetTimes = {}, modelGroups = [], currentUserName = '', templates = [] }) => {
  const [openId, setOpenId] = useState(null);
  const [detailRow, setDetailRow] = useState(null);
  const [search, setSearch] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [hideLowFreq, setHideLowFreq] = useState(true);
  const [newModel, setNewModel] = useState('');
  const [newStepKey, setNewStepKey] = useState('');
  const nowMs = Date.now();
  const WIN = 90 * 86400000; // ベースラインの既定窓 = 直近90日

  // 既にカルテ化済み(完了以外)の 品目×工程 セット
  const activeKeys = useMemo(() => {
    const s = new Set();
    (improvements || []).forEach(c => { if (!['effective', 'noeffect', 'worse', 'rolledback'].includes(c.status)) s.add(`${c.model}||${c.stepKey}`); });
    return s;
  }, [improvements]);

  // 金額計算に使う「実際の年間生産台数」: settings.annualProduction[年][品目コード] を優先。無ければ測定台数ベースの推定。
  const curYear = new Date(nowMs).getFullYear();
  const [prodYear, setProdYear] = useState(curYear);
  const annualUnitsByModel = useMemo(() => (settings?.annualProduction && settings.annualProduction[prodYear]) || {}, [settings, prodYear]);
  const prodYears = useMemo(() => { const ys = new Set([curYear, curYear - 1]); Object.keys(settings?.annualProduction || {}).forEach(y => ys.add(Number(y))); return [...ys].filter(Boolean).sort((a, b) => b - a); }, [settings, curYear]);
  const prodInputCount = useMemo(() => Object.values(annualUnitsByModel).filter(v => Number(v) > 0).length, [annualUnitsByModel]);
  // 儲けどころランキング: 直近1年で「年間台数×実績×時給」=年間削減見込(円)が大きい順
  const ranking = useMemo(() => profitRanking(lots, settings, { startMs: nowMs - 365 * 86400000, endMs: nowMs, lowFreq: 10, annualUnitsByModel }), [lots, settings, annualUnitsByModel]);
  const rankingRows = useMemo(() => (hideLowFreq ? ranking.rows.filter(r => !r.lowFreq) : ranking.rows).slice(0, 20), [ranking, hideLowFreq]);
  const maxCost = useMemo(() => Math.max(1, ...rankingRows.map(r => r.annualCostSec)), [rankingRows]);
  const yen = (n) => `¥${Math.round(n).toLocaleString()}`;
  // 重点工程の見方: 'model'=品目×工程(どの品目コードのどこ) / 'cross'=工程横断(共通ポイント1つを直すと全品目コードに効く)
  const [rankingView, setRankingView] = useState('model');
  const [crossPct, setCrossPct] = useState(50); // ◯%短縮の仮定(レイアウト改善等の大改善)の率
  const [crossExpanded, setCrossExpanded] = useState(null); // 工程横断: 行展開で品目別内訳
  // 工程横断の絞り込み(複数選択可): 'tpl:<テンプレID>'(同じテンプレ内=中間分割等) / 'grp:<品目グループID>'(ファナック等) を任意個。
  //   空配列=全部まとめて。選んだタグに「いずれか一致」するロットを集めてから crossStepRanking に渡す(選んだ分だけまとめて横断集計)。
  const [crossScopes, setCrossScopes] = useState([]);
  const toggleCrossScope = (tok) => { setCrossScopes(prev => prev.includes(tok) ? prev.filter(x => x !== tok) : [...prev, tok]); setCrossExpanded(null); };
  const crossScopedLots = useMemo(() => {
    if (!crossScopes || crossScopes.length === 0) return lots;
    const tplIds = new Set(crossScopes.filter(s => s.startsWith('tpl:')).map(s => s.slice(4)));
    const grpModels = new Set();
    crossScopes.filter(s => s.startsWith('grp:')).forEach(s => {
      const g = (modelGroups || []).find(x => x.id === s.slice(4));
      ((g && g.models) || []).forEach(m => grpModels.add(m));
    });
    return (lots || []).filter(l => tplIds.has(l.templateId) || grpModels.has(l.model));
  }, [lots, crossScopes, modelGroups]);
  // 防御: 万一データ起因で集計が落ちても、パネル全体(改善PDCA)を白画面にしない。空表示に退避する。
  const crossRanking = useMemo(() => { try { return crossStepRanking(crossScopedLots, settings, { startMs: nowMs - 365 * 86400000, endMs: nowMs, reductionPct: crossPct / 100, annualUnitsByModel }); } catch (e) { console.error('crossStepRanking failed:', e); return { groups: [], rate: 0, reductionPct: crossPct / 100 }; } }, [crossScopedLots, settings, crossPct, annualUnitsByModel]);
  const crossRows = useMemo(() => crossRanking.groups.filter(g => g.annualCostSec > 0).slice(0, 20), [crossRanking]);
  const crossMaxCost = useMemo(() => Math.max(1, ...crossRows.map(g => g.annualCostSec)), [crossRows]);
  // 改善スコアボード(今月 vs 先月のトレンド + 浮いた時間)。改善ループの主役。
  const scoreboard = useMemo(() => improvementScoreboard(lots, settings, { nowMs, topN: 12 }), [lots, settings]);

  const modelOptions = useMemo(() => [...new Set(enumerateModelSteps(lots).map(m => m.model))].filter(Boolean).sort(), [lots]);
  const stepOptions = useMemo(() => enumerateModelSteps(lots).filter(m => m.model === newModel), [lots, newModel]);

  const createCard = (model, stepKey, stepTitle, category, source) => {
    if (!improvementCapOk(improvements, settings)) return; // 🚦 P148
    const startMs = nowMs - WIN;
    const baseStat = measureWindow(lots, { model, stepKey, customTargetTimes, modelGroups, startMs, endMs: nowMs });
    const baseline = { ...baseStat, startMs, endMs: nowMs };
    const id = generateId();
    const card = {
      id, createdAt: nowMs, createdBy: currentUserName || '?', status: 'plan',
      model, stepKey, stepTitle: stepTitle || (stepKey.includes('_') ? stepKey.slice(stepKey.indexOf('_') + 1) : stepKey), category: category || '',
      kpi: 'time', source: source || { kind: 'manual', label: '手動作成' }, baseline,
      // 問題文は「実際に保存される baseline(90日窓)」から組み立てる。ユーザーが見た数字=効果判定の証拠 を一致させる
      //   (buildProblem があればそれを優先。ランキング由来の年間値は問題文内で『参考(直近1年)』として併記する)。
      problem: source?.buildProblem ? source.buildProblem(baseline) : (source?.problem || ''), hypothesis: '', action: '', owner: '', dueDate: '',
      log: [{ ts: nowMs, by: currentUserName || '?', type: 'create', note: `カルテ作成 (由来: ${source?.label || '手動'})` }],
    };
    saveData('improvements', id, card);
    setOpenId(id);
  };
  const cardFromRanking = (r) => {
    const saving = ranking.rate > 0 ? `約 ${yen(r.annualSaveYen)}/年` : `年間 約${Math.round(r.annualSaveSec / 3600)}時間`;
    createCard(r.model, r.stepKey, r.stepTitle, r.category, {
      kind: 'profit', label: `重点工程 ${saving}`,
      // 問題文は 90日 baseline(=保存される証拠)から組み立て、年間削減見込(365日由来)は「参考」として併記する。
      buildProblem: (b) => {
        const tgt = (b.avgTarget != null && b.avgTarget > 0) ? b.avgTarget : (r.hasTarget ? r.target : 0);
        const reduce = tgt > 0 ? Math.max(0, (b.median || 0) - tgt) : 0;
        return `${r.stepTitle}: 実績中央値 ${pdcaFmtSec(b.median)}（直近90日・${b.n || 0}台）${tgt > 0 ? ` / 目標 ${pdcaFmtSec(tgt)}（${reduce > 0 ? `1台${pdcaFmtSec(reduce)}遅い` : '目標内'}）` : '（目標未設定）'}。参考: 直近1年で ${saving} の削減見込（年間${r.annualUnits}台）。`;
      },
    });
  };

  // ライブ効果判定(対策実施済みカルテ)
  const liveVerdict = (c) => {
    if (!c.actionDate || !c.baseline) return null;
    if (['effective', 'noeffect', 'worse', 'rolledback'].includes(c.status) && c.verdictFrozen) return c.verdictFrozen;
    const a = measureWindow(lots, { model: c.model, stepKey: c.stepKey, templateId: c.templateId || undefined, customTargetTimes, modelGroups, startMs: c.actionDate, endMs: nowMs });
    return computeVerdict(c.actionBaseline || c.baseline, a, c.kpi || 'time');
  };

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    if (!kw) return improvements;
    return (improvements || []).filter(c => `${c.model || ''} ${c.stepTitle || ''} ${c.owner || ''} ${c.problem || ''}`.toLowerCase().includes(kw));
  }, [improvements, search]);
  const byCol = useMemo(() => {
    const m = { 計画: [], 実施中: [], 効果測定中: [], 完了: [] };
    filtered.forEach(c => { const col = PDCA_STATUS_META[c.status]?.col || '計画'; (m[col] = m[col] || []).push(c); });
    return m;
  }, [filtered]);

  const openCard = (improvements || []).find(c => c.id === openId) || null;
  const summary = useMemo(() => {
    const total = improvements.length;
    const running = improvements.filter(c => ['plan', 'doing', 'measuring'].includes(c.status)).length;
    const effective = improvements.filter(c => c.status === 'effective').length;
    return { total, running, effective };
  }, [improvements]);

  return (
    <div className="space-y-3">
      <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 justify-between">
          <div className="flex items-center gap-2 text-sm text-indigo-900">
            <ClipboardList className="w-5 h-5 text-indigo-600 shrink-0" />
            <span><b>改善PDCA</b> — 問題を見つけて対策し、<b>実施日の前後で自動的に効果を測定</b>します。記録は消えず、いつでも見返せます。</span>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
            <span>全 <b>{summary.total}</b> 件</span>
            <span>進行中 <b className="text-amber-600">{summary.running}</b></span>
            <span>定着 <b className="text-emerald-600">{summary.effective}</b></span>
            <button onClick={() => setShowHelp(true)} className="px-2 py-1 border border-indigo-300 text-indigo-700 rounded-lg font-bold hover:bg-indigo-100 whitespace-nowrap">❓ 使い方</button>
          </div>
        </div>
        {/* 🧹 2026-09-07: 右が丸ごと空いていた検索の行へ、「手動でカルテ:」だけの帯(本番実測 46px・中身29%)を合体した(決まり1・3)。押す物・文言・順番はそのまま。 */}
        <div data-band="pdca-search" className="mt-2 flex items-center gap-x-3 gap-y-2 flex-wrap">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="品目コード・工程・担当・問題で検索" className="w-full pl-8 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400" />
          </div>
          {/* 手動でカルテ作成(元は下の専用の帯。ここへ移しただけ) */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-500">手動でカルテ:</span>
            <select value={newModel} onChange={e => { setNewModel(e.target.value); setNewStepKey(''); }} className="border rounded px-2 py-1 text-xs">
              <option value="">品目コードを選択</option>
              {modelOptions.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            <select value={newStepKey} onChange={e => setNewStepKey(e.target.value)} className="border rounded px-2 py-1 text-xs" disabled={!newModel}>
              <option value="">工程を選択</option>
              {stepOptions.map(s => <option key={s.stepKey} value={s.stepKey}>{s.stepTitle}</option>)}
            </select>
            <button onClick={() => { const s = stepOptions.find(x => x.stepKey === newStepKey); if (s) { createCard(s.model, s.stepKey, s.stepTitle, s.category, { kind: 'manual', label: '手動作成' }); setNewModel(''); setNewStepKey(''); } }} disabled={!newStepKey} className="text-xs px-3 py-1 bg-slate-700 text-white rounded font-bold disabled:bg-slate-300">＋ 作成</button>
          </div>
        </div>
      </div>

      {/* === 改善スコアボード(SQDC型・改善ループの主役): 今月 vs 先月のトレンド + 浮いた時間。毎月見て1つ選ぶ。 === */}
      <div className="border-2 border-indigo-200 rounded-xl overflow-hidden mb-4">
        {/* 🧹 2026-09-07: 見出しだけの帯(本番実測 36px・中身1%)を無くした。文言は1文字も変えずに、下のサマリの行の左端へ入れた(決まり1・3)。 */}
        {/* サマリ: 見出し + 浮いた時間 + ¥ + 正直な注記 */}
        <div data-band="scoreboard-summary" className="px-3 py-2 bg-indigo-50 border-b border-indigo-100 flex items-center gap-x-4 gap-y-1 flex-wrap">
          <div className="shrink-0 flex items-center gap-1.5 text-xs font-black text-indigo-800"><Activity className="w-4 h-4" /> 改善スコアボード — 今月のうごき（先月と比べて）</div>
          <div className="shrink-0">
            <div className="text-xs text-indigo-500 font-bold">今月 浮いた時間（先月より速くなった分）</div>
            <div className="text-2xl font-black text-indigo-700 font-mono">{formatTime(scoreboard.freedSecTotal)}
              {scoreboard.rate > 0 && <span className="text-sm font-bold text-emerald-600 ml-2">≒ {yen(scoreboard.freedYenTotal)}</span>}
            </div>
          </div>
          <div className="text-xs text-slate-600 flex-1 min-w-[220px] leading-relaxed">
            改善 <b className="text-emerald-600">{scoreboard.improvedCount}</b> 工程 / 悪化 <b className="text-rose-600">{scoreboard.worsenedCount}</b> 工程。<br />
            ※ ¥は「<b>浮いた余力（時間）</b>を別の仕事に回せた場合の価値」です。すぐ現金が減るわけではなく、<b>増産・多能工化・内製化・改善活動</b>などに回して初めて利益になります。
          </div>
        </div>
        <div className="overflow-auto max-h-72">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-100 text-slate-500">
              <tr>
                <th className="px-2 py-1.5 text-left font-bold">品目コード × 工程</th>
                <th className="px-2 py-1.5 text-right font-bold">今の中央値→目標</th>
                <th className="px-2 py-1.5 text-center font-bold">先月比（今月の動き）</th>
                <th className="px-2 py-1.5 text-right font-bold">年間の山</th>
              </tr>
            </thead>
            <tbody>
              {scoreboard.rows.length === 0 && <tr><td colSpan={4} className="px-2 py-6 text-center text-slate-400">データがまだありません。時間取りが貯まると表示されます。</td></tr>}
              {scoreboard.rows.map((r, i) => {
                const tu = r.trend === 'faster' ? { c: 'text-emerald-700 bg-emerald-100', a: '▼ 速くなった' }
                  : r.trend === 'slower' ? { c: 'text-rose-700 bg-rose-100', a: '▲ 遅くなった' }
                  : r.trend === 'same' ? { c: 'text-slate-500 bg-slate-100', a: '→ 横ばい' }
                  : r.trend === 'new' ? { c: 'text-blue-600 bg-blue-50', a: '新規' }
                  : { c: 'text-slate-300 bg-slate-50', a: '今月なし' };
                return (
                  <tr key={i} onClick={() => setDetailRow(r)} className="border-t border-slate-100 hover:bg-indigo-50 cursor-pointer">
                    <td className="px-2 py-1.5"><div className="font-bold text-slate-700 truncate max-w-[14rem]">{r.model}</div><div className="text-slate-500 truncate max-w-[14rem]">{r.stepTitle}</div></td>
                    <td className="px-2 py-1.5 text-right font-mono whitespace-nowrap">{formatTime(r.median)}{r.hasTarget && <span className="text-slate-400"> → {formatTime(r.target)}</span>}</td>
                    <td className="px-2 py-1.5 text-center whitespace-nowrap"><span className={`inline-block px-2 py-0.5 rounded font-bold ${tu.c}`}>{tu.a}{(r.trend === 'faster' || r.trend === 'slower') && <span className="ml-1 font-mono">{formatTime(Math.abs(r.deltaSec))}</span>}</span></td>
                    <td className="px-2 py-1.5 text-right font-mono text-slate-500 whitespace-nowrap">{ranking.rate > 0 ? yen(r.annualCostYen) : `${Math.round(r.annualCostSec / 3600)}h`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-3 py-1.5 bg-white text-xs text-slate-500 border-t leading-relaxed">
          <b className="text-slate-700">毎月の使い方：</b>この表を見て <b className="text-rose-600">▲遅くなった</b>／年間の山が大きい工程を<b>1つ</b>選んでクリック → 計算の内訳と根拠データを確認 →「カルテ化」で対策を決めて実施。来月この表で<b className="text-emerald-600">▼速くなった</b>か<u>自動で</u>分かります（人は“やる”だけ）。
        </div>
      </div>

      {/* 重点工程ランキング: 年間でかかっている時間・コストが大きい順。行クリックで詳細(計算の内訳+根拠データ) */}
      <div className="border border-emerald-200 rounded-xl overflow-hidden">
        <div className="px-3 py-2.5 bg-emerald-50 text-emerald-900 text-sm font-bold flex items-center justify-between gap-2 flex-wrap">
          <span className="flex items-center gap-2"><TrendingUp className="w-4 h-4" /> 重点工程 — {rankingView === 'cross' ? '工程横断（共通ポイントを1つ直すと全品目コードに効く）' : '年間でかかっている時間が大きい順（詳しく見る）'}
            {/* 🧹 2026-09-07: 説明1行だけの帯(本番実測 30px・中身30%)を無くした。文言は1文字も消さず ？ の中へ畳んだ(決まり6)。
                🚨 2026-09-08 直し: 押せる所は **44px ちょうど**。
                  ・札は w-6 h-6(24px) + border 1px、box-sizing は border-box なので **内側(padding box)は 22px**。
                  ・::after は border box ではなく padding box に対して置かれるので、前後 10px(-top-2.5 等)では 22+10+10 = **42px** しか無かった。
                  ・前後 11px にして 22+11+11 = **44px**。
                  ・上の行の余白も py-2(8px) → py-2.5(10px) にした。8px のままだと ::after の上 3px が
                    親の overflow-hidden(rounded-xl の箱)に切られて 42px に戻る。
                ⚠ この 11px と py-2.5 を小さくしない(見張り: ui-density-parts-bands.test.mjs PB3 が 44 という **数** を見る)。 */}
            <details className="relative font-normal shrink-0">
              <summary className="list-none cursor-pointer select-none relative w-6 h-6 flex items-center justify-center rounded-md border border-emerald-300 bg-white text-emerald-700 text-xs font-bold hover:bg-emerald-100 after:content-[''] after:absolute after:top-[-11px] after:bottom-[-11px] after:left-[-11px] after:right-[-11px]" title="読み方">？</summary>
              <div data-fold="ranking-howto" className="absolute left-0 top-full mt-1 z-30 w-[560px] max-w-[70vw] bg-white border border-slate-200 rounded-lg shadow-lg p-3 text-xs text-slate-500 leading-relaxed">
                {rankingView === 'cross'
                  ? <><b className="text-slate-700">読み方：</b>同じ工程（例: 測定準備）を<b>品目コードをまたいで合計</b>しています。「N品目コードに共通・年◯時間」の大きい所ほど、<b>その1工程を直すと全品目コードに効いて大きい</b>。行クリックで品目別の内訳が見られます。</>
                  : <><b className="text-slate-700">読み方：</b>1年でその工程に合計どれだけ時間がかかっているかの大きい順です。<b>行をクリック</b>すると「年間◯台 × 1台◯分 = 年◯時間」の計算の内訳と、集計に使った指図一覧（確認用）が見られます。</>}
              </div>
            </details>
          </span>
          <div className="flex items-center gap-3 text-xs font-normal">
            <div className="flex rounded-lg overflow-hidden border border-emerald-300 shrink-0">
              <button onClick={() => setRankingView('model')} className={`px-2.5 py-0.5 font-bold ${rankingView === 'model' ? 'bg-emerald-600 text-white' : 'bg-white text-emerald-700 hover:bg-emerald-100'}`} title="どの品目コードのどの工程か">品目別</button>
              <button onClick={() => setRankingView('cross')} className={`px-2.5 py-0.5 font-bold ${rankingView === 'cross' ? 'bg-emerald-600 text-white' : 'bg-white text-emerald-700 hover:bg-emerald-100'}`} title="工程ごとに品目コードをまとめ、共通ポイントを横断改善">工程横断</button>
            </div>
            {rankingView === 'model' && (ranking.rate > 0
              ? <span>年間人件費 計 <b className="text-slate-700 text-sm">{yen(ranking.totalCostYen)}</b> ・ 短縮できれば <b className="text-emerald-700 text-sm">{yen(ranking.totalSaveYen)}</b></span>
              : <span className="text-amber-600">時給未設定（経営分析タブで設定すると円換算）</span>)}
            {rankingView === 'model' && <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={hideLowFreq} onChange={e => setHideLowFreq(e.target.checked)} className="accent-emerald-600" />年10台未満を隠す</label>}
          </div>
        </div>
        {/* 🧹 2026-09-07: ここに在った「読み方：…」の1行の帯は、上の見出しの ？ の中へ畳んだ。文言は両方(工程横断・品目別)とも残っている。 */}
        {/* 生産台数の年: 金額計算の台数をどの年の実生産台数で出すか。未入力品目コードは測定台数ベースの推定にフォールバック。 */}
        <div className="px-3 py-1.5 bg-indigo-50/40 border-b border-indigo-100 flex items-center gap-2 flex-wrap text-xs">
          <span className="font-bold text-indigo-800">金額の元にする 生産台数の年:</span>
          <select value={prodYear} onChange={e => setProdYear(Number(e.target.value))} className="border border-indigo-200 rounded px-2 py-0.5 text-xs font-bold bg-white">
            {prodYears.map(y => <option key={y} value={y}>{y}年</option>)}
          </select>
          <span className="text-slate-500">{prodInputCount > 0
            ? <>この年は <b className="text-indigo-700">{prodInputCount}品目コード</b> に実際の生産台数を入力済（青=実数 / 灰=測定台数ベースの推定）。</>
            : <>まだ生産台数の入力がありません＝<b className="text-amber-600">測定した台数ベースの推定</b>で計算中。<b>経営分析</b>タブで実際の年間生産台数を入れると金額の精度が上がります。</>}</span>
        </div>

        {/* === 工程横断（共通ポイント）=== */}
        {rankingView === 'cross' && (() => {
          const cr = ranking.rate > 0;
          const cVal = (sec, yenv) => cr ? yen(yenv) : `${Math.round(sec / 3600)}h`;
          return (
            <>
              {/* 💰 結論を先に言う: 「何を・どうやって・いくら」の3つの道 + 金額のつくり方(前提)を常設。
                  ⚠謎の数字を作らない: 数字には必ず「出どころ」と「式」を添える(清水さん 2026-08-02
                  「30%短縮って一体何がどうやって短縮して金額になってるのか謎すぎて」)。 */}
              {(() => {
                const hrs = (sec) => Math.round(sec / 3600).toLocaleString();
                const t1s = crossRows.reduce((s, g) => s + g.saveToFastestSec, 0), t1y = crossRows.reduce((s, g) => s + (g.saveToFastestYen || 0), 0);
                const t2s = crossRows.reduce((s, g) => s + g.saveByPctSec, 0), t2y = crossRows.reduce((s, g) => s + (g.saveByPctYen || 0), 0);
                const t3s = crossRows.reduce((s, g) => s + g.saveToTargetSec, 0), t3y = crossRows.reduce((s, g) => s + (g.saveToTargetYen || 0), 0);
                const badT = crossRows.reduce((s, g) => s + (g.models || []).filter(m => m.hasTarget && m.target > m.median).length, 0);
                return (
                  <div className="px-3 pt-2 pb-1.5 bg-white border-b">
                    <div className="grid sm:grid-cols-3 gap-1.5 fi-tap-text">
                      <div className="bg-emerald-50 border-2 border-emerald-300 rounded-lg px-2.5 py-1.5">
                        <div className="font-bold text-emerald-800">① ばらつきを無くしたら <span className="font-mono text-sm">{cVal(t1s, t1y)}</span>/年 <span className="fi-tap-text bg-emerald-600 text-white rounded px-1 align-middle">根拠は実測</span></div>
                        <div className="text-emerald-700/90 mt-0.5">遅い品目コードが、同じ工程を<b>一番速くやれている品目コードに追いつけたら</b>浮く分（年{hrs(t1s)}時間）。現にその速さで出来ている品目コードがいます。<b>まずここから。</b></div>
                      </div>
                      <div className="bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                        <div className="font-bold text-indigo-800">② やり方を変えられたら <span className="font-mono text-sm">{cVal(t2s, t2y)}</span>/年 <span className="fi-tap-text bg-indigo-500 text-white rounded px-1 align-middle">仮定</span></div>
                        <div className="text-indigo-700/90 mt-0.5">レイアウト・治具・自動化で全体を<b>{crossPct}%</b>縮められた<b>としたら</b>（年{hrs(t2s)}時間）。上のスライダーで動く仮置きで、<b>実測ではありません</b>。</div>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                        <div className="font-bold text-slate-700">③ 目標どおりにやれたら <span className="font-mono text-sm">{t3s > 0 ? cVal(t3s, t3y) : '—'}</span>{t3s > 0 ? '/年' : ''}</div>
                        <div className="text-slate-500 mt-0.5">テンプレ(マスタ設定)に入れた<b>工程の目標時間</b>まで縮めたら（年{hrs(t3s)}時間）。目標の無い品目コードは数えません。</div>
                      </div>
                    </div>
                    <div className="mt-1.5 fi-tap-text text-slate-600 bg-slate-50 border border-slate-200 rounded px-2 py-1">
                      <b>金額のつくり方（3つとも同じ）</b>: 減らせる時間 × 年間台数 × {crossRanking.rate > 0 ? <>時給 <b>¥{Math.round(crossRanking.rate).toLocaleString()}</b>（設定の人件費単価）</> : <>時給（未設定のため時間で表示中）</>}。
                      年間台数は<b>経営分析で入力した台数（登録）</b>を最優先し、無い品目コードは実績ペースからの推定。
                      ⚠金額は「浮いた時間を時給で換算した試算」で、現金がそのまま増えるわけではありません。<b>行を開く → 品目コードを押す</b>と、掛け算の中身まで遡れます。
                    </div>
                    {badT > 0 && (
                      <div className="mt-1 fi-tap-text font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                        ⚠「目標」が実測より<b>遅い</b>品目コードが {badT}件あります（例: 実測1分の作業に目標5分）。目標はまだ実測に合わせて整備できていないため、<b>③はまだ当てにしないでください</b>。テンプレの目標時間を実測に合わせて直すと、③が意味のある数字になります。
                      </div>
                    )}
                  </div>
                );
              })()}
              {/* 絞り込み(複数選択可): テンプレ/品目グループのタグを任意個選ぶと「選んだ分だけ」まとめて横断集計(例: 中間分割を数種まとめて・ファナックだけ等) */}
              <div className="px-3 py-1.5 bg-white border-b fi-tap-text">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-slate-700">絞り込み:</span>
                  <button onClick={() => { setCrossScopes([]); setCrossExpanded(null); }} className={`px-2 py-0.5 rounded-full border font-bold ${crossScopes.length === 0 ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}>全部（まとめて）</button>
                  {crossScopes.length > 0 && <span className="text-emerald-700 font-bold">選択中 {crossScopes.length}件 をまとめて集計</span>}
                  {crossScopes.length > 0 && <button onClick={() => { setCrossScopes([]); setCrossExpanded(null); }} className="text-slate-400 underline hover:text-slate-600">クリア</button>}
                </div>
                {((templates || []).length > 0 || (modelGroups || []).length > 0) && (
                  <div className="mt-1 max-h-24 overflow-auto flex flex-wrap gap-1 pr-1">
                    {(templates || []).map(t => { const tok = `tpl:${t.id}`; const on = crossScopes.includes(tok); return (
                      <button key={tok} onClick={() => toggleCrossScope(tok)} className={`px-2 py-0.5 rounded border ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'}`} title="同じテンプレ内だけで横断（中間分割など）。複数選べます">{on ? '✓ ' : ''}{t.name}</button>
                    ); })}
                    {(modelGroups || []).map(g => { const tok = `grp:${g.id}`; const on = crossScopes.includes(tok); return (
                      <button key={tok} onClick={() => toggleCrossScope(tok)} className={`px-2 py-0.5 rounded border ${on ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50'}`} title="品目グループ（ファナック等）。複数選べます">{on ? '✓ ' : ''}{g.name}</button>
                    ); })}
                  </div>
                )}
                <div className="mt-1 text-slate-400">{crossScopes.length === 0 ? '全部を横断集計中。同じと言えない工程が混ざる時は下のタグで絞り込み（複数選べます／青=テンプレ・橙=品目グループ）。' : '選んだタグの分だけ「まとめて」横断集計しています。タグを足すと対象が広がります。'}</div>
              </div>
              <div className="px-3 py-2 bg-indigo-50/60 border-b border-indigo-100 flex items-center gap-2 flex-wrap fi-tap-text">
                <span className="font-bold text-indigo-800">「もし◯%短縮できたら」の仮定：</span>
                <input type="range" min="10" max="70" step="5" value={crossPct} onChange={e => setCrossPct(Number(e.target.value))} className="accent-indigo-600 w-36" />
                <span className="font-mono font-bold text-indigo-700 w-10">{crossPct}%</span>
                <span className="text-slate-500">← <b>何を</b>: 各工程の「年間合計」の時間 ／ <b>どうやって</b>: レイアウト・治具・自動化などの大きい改善 ／ <b>いくら</b>: 年間合計 × {crossPct}% ＝ ②列。実測ではなく<b>「できたとしたら」の仮置き</b>です</span>
              </div>
              <div className="overflow-auto max-h-80">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-100 text-slate-500">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-bold">共通工程</th>
                      <th className="px-2 py-1.5 text-right font-bold" title="この工程を持つ品目コードの数">品目コード数</th>
                      <th className="px-2 py-1.5 text-right font-bold" title="この工程にいま年間でかかっている人件費。式: 品目コードごとの(年間台数 × 1台の時間 × 時給)の合計">年間合計<div className="fi-tap-text font-normal text-slate-400">今かかっている分・{cr ? '円/年' : '時間/年'}</div></th>
                      <th className="px-2 py-1.5 text-right font-bold text-emerald-700" title="一番速い品目コードに、遅い品目コードがみんな追いつけたら浮く分。現にその速さで出来ている品目コードがいるので根拠は実測">①最速に揃える<div className="fi-tap-text font-normal text-emerald-500">みんなが追いつけたら・{cr ? '円/年' : '時間/年'}</div></th>
                      <th className="px-2 py-1.5 text-right font-bold text-indigo-700" title={`この工程の年間合計の時間を${crossPct}%縮められたとしたら(レイアウト・治具・自動化などの大きい改善)。実測ではない仮置き`}>②{crossPct}%短縮<div className="fi-tap-text font-normal text-indigo-400">できたとしたら【仮定】・{cr ? '円/年' : '時間/年'}</div></th>
                      <th className="px-2 py-1.5 text-right font-bold text-slate-600" title="テンプレに設定した目標時間まで縮めたら浮く分。目標が実測より遅い品目コードには効かない">③目標まで<div className="fi-tap-text font-normal text-slate-400">目標どおりなら・{cr ? '円/年' : '時間/年'}</div></th>
                    </tr>
                  </thead>
                  <tbody>
                    {crossRows.length === 0 && <tr><td colSpan={6} className="text-center text-slate-400 py-4">完了データがまだありません</td></tr>}
                    {crossRows.map((g, i) => {
                      const barPct = Math.max(2, Math.round(g.annualCostSec / crossMaxCost * 100));
                      const open = crossExpanded === g.title;
                      return (
                        <React.Fragment key={g.title}>
                          <tr onClick={() => setCrossExpanded(open ? null : g.title)} className={`border-b border-slate-50 cursor-pointer hover:bg-indigo-50/50 ${open ? 'bg-indigo-50/60' : ''}`}>
                            <td className="px-2 py-1.5"><div className="font-bold text-slate-800 truncate max-w-[13rem] flex items-center gap-1" title={`${g.title}（クリックで品目別内訳）`}><span className="text-slate-300">{open ? '▼' : '▶'}</span><span className="text-slate-300">{i + 1}.</span>{g.title}</div></td>
                            <td className="px-2 py-1.5 text-right font-mono">{g.modelCount}<span className="fi-tap-text text-slate-400">品目コード</span>{g.actualModels > 0 && <div className="text-[8px] font-bold text-indigo-600">{g.actualModels}実数</div>}</td>
                            <td className="px-2 py-1.5 text-right">
                              <div className="flex items-center gap-1.5 justify-end">
                                <div className="h-2 w-12 bg-slate-100 rounded overflow-hidden"><div className="h-full bg-slate-400" style={{ width: `${barPct}%` }} /></div>
                                <span className="font-mono text-slate-600 whitespace-nowrap">{cVal(g.annualCostSec, g.annualCostYen)}</span>
                              </div>
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold whitespace-nowrap">{g.saveToFastestSec > 0 ? <span className="text-emerald-700">{cVal(g.saveToFastestSec, g.saveToFastestYen)}</span> : <span className="text-slate-300">—</span>}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold whitespace-nowrap text-indigo-700">{cVal(g.saveByPctSec, g.saveByPctYen)}</td>
                            <td className="px-2 py-1.5 text-right font-mono whitespace-nowrap">{g.saveToTargetSec > 0 ? cVal(g.saveToTargetSec, g.saveToTargetYen) : <span className="text-slate-300">{g.hasTargetAny ? '—' : '目標未設定'}</span>}</td>
                          </tr>
                          {open && (
                            <tr className="bg-indigo-50/30 border-b border-indigo-100"><td colSpan={6} className="px-3 py-2">
                              {(() => {
                                // 検算の例: この工程でいちばん効く品目コード1つで、掛け算を実数のまま見せる(記号の式は読まれない)
                                const rate = crossRanking.rate || 0;
                                const slow = (g.models || []).filter(m => m.median > g.fastest);
                                const ex = slow.length ? slow.reduce((a, b) => (b.annualUnits * (b.median - g.fastest) > a.annualUnits * (a.median - g.fastest) ? b : a)) : null;
                                const exGap = ex ? ex.median - g.fastest : 0;
                                const exSave = ex ? Math.round(ex.annualUnits * exGap) : 0;
                                return (
                                  <div className="mb-1.5">
                                    <div className="fi-tap-text text-slate-700 mb-1"><b className="text-indigo-700">「{g.title}」の品目別内訳</b> — 🏆一番速いのは <b>{g.fastestModel}（1台 {pdcaFmtSec(g.fastest)}）</b>。<span className="text-amber-700 font-bold">オレンジの棒 ＝ 🏆より遅い分 ＝ 詰められる分</span>。全部詰めると <b className="text-emerald-700">{cVal(g.saveToFastestSec, g.saveToFastestYen)}/年</b>（①の中身）。</div>
                                    {ex && (
                                      <div className="fi-tap-text text-emerald-900 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                                        <b>計算の例</b>（この工程でいちばん効く {ex.model}）: ふだん {pdcaFmtSec(ex.median)} − 🏆{pdcaFmtSec(g.fastest)} = <b>1台 {pdcaFmtSec(exGap)}</b> 詰められる × 年{ex.annualUnits.toLocaleString()}台{rate > 0 ? <> × 時給¥{Math.round(rate).toLocaleString()}</> : null} ≒ <b>{cVal(exSave, Math.round(exSave / 3600 * rate))}/年</b> ← これが「浮く分」の正体です
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                              <table className="w-full fi-tap-text border-collapse">
                                <thead><tr className="text-slate-400 border-b border-indigo-100"><th className="px-2 py-0.5 text-left">品目コード</th><th className="px-2 py-0.5 text-right" title="経営分析で入力した台数(登録)。無い品目コードは実績ペースの推定">年間台数</th><th className="px-2 py-0.5 text-left" title="ふだん1台にかかっている時間(実測の真ん中の値)。緑=🏆と同じ速さの分・オレンジ=🏆より遅い分">1台の時間（ふだん）</th><th className="px-2 py-0.5 text-right" title="🏆(一番速い品目コード)との1台あたりの差">🏆との差</th><th className="px-2 py-0.5 text-right" title="差 × 年間台数 × 時給 = この品目コードを🏆に揃えたら浮く分">揃えたら浮く分/年</th><th className="px-2 py-0.5 text-right" title="年間台数 × 1台の時間 × 時給 = いまかかっている分">年間コスト</th><th className="px-2 py-0.5 text-right" title="テンプレに設定した目標時間。⚠=実測より遅い目標(見直し推奨)">目標</th></tr></thead>
                                <tbody>
                                  {g.models.map((m, j) => {
                                    const maxMed = g.models[g.models.length - 1].median || 1; // 並びは速い順なので末尾=一番遅い品目コード
                                    const gapSec = Math.max(0, m.median - g.fastest);
                                    const gapSaveSec = Math.round(m.annualUnits * gapSec);
                                    const gapSaveYen = Math.round(gapSaveSec / 3600 * (crossRanking.rate || 0));
                                    const badTarget = m.hasTarget && m.target > m.median; // ⚠実測より遅い目標=未較正
                                    return (
                                    <tr key={j} onClick={(e) => { e.stopPropagation(); setDetailRow(m); }} className={`border-b border-indigo-50 cursor-pointer hover:bg-amber-50 ${m.median === g.fastest ? 'bg-emerald-50/50' : ''}`} title={`${m.model} の計算の内訳（台数の出し方・根拠データ）を見る`}>
                                      <td className="px-2 py-0.5 font-bold text-slate-700 whitespace-nowrap">{m.median === g.fastest && <span className="text-emerald-600">🏆 </span>}{m.model}<span className="fi-tap-text text-indigo-400 ml-1">詳細▸</span></td>
                                      <td className="px-2 py-0.5 text-right font-mono">{m.annualUnits.toLocaleString()}<span className="text-[8px] text-slate-400 ml-0.5">{m.annualUnitsSource === 'actual' ? '登録' : '推定'}</span></td>
                                      <td className="px-2 py-0.5 min-w-[150px]">
                                        {/* 棒グラフ: 緑=🏆と同じ速さの分 / オレンジ=🏆より遅い分(=詰められる分)。長さは一番遅い品目コードを100%に */}
                                        <div className="flex items-center gap-1.5">
                                          <div className="h-2.5 flex-1 max-w-[160px] bg-slate-100 rounded overflow-hidden flex">
                                            <div className="h-full bg-emerald-400" style={{ width: `${Math.min(100, Math.round(Math.min(m.median, g.fastest) / maxMed * 100))}%` }} />
                                            {gapSec > 0 && <div className="h-full bg-amber-400" style={{ width: `${Math.round(gapSec / maxMed * 100)}%` }} />}
                                          </div>
                                          <span className="font-mono whitespace-nowrap">{pdcaFmtSec(m.median)}</span>
                                        </div>
                                      </td>
                                      <td className="px-2 py-0.5 text-right font-mono whitespace-nowrap">{gapSec > 0 ? <span className="text-amber-700 font-bold">+{pdcaFmtSec(gapSec)}</span> : <span className="text-emerald-600 font-bold">🏆</span>}</td>
                                      <td className="px-2 py-0.5 text-right font-mono whitespace-nowrap">{gapSaveSec > 0 ? <span className="text-emerald-700 font-bold">{cVal(gapSaveSec, gapSaveYen)}</span> : <span className="text-slate-300">—</span>}</td>
                                      <td className="px-2 py-0.5 text-right font-mono whitespace-nowrap">{cVal(m.annualCostSec, m.annualCostYen)}</td>
                                      <td className="px-2 py-0.5 text-right font-mono whitespace-nowrap">{m.hasTarget ? (badTarget ? <span className="text-amber-600" title="実測より遅い目標。テンプレの目標時間を見直してください(このままだと③に効きません)">⚠{pdcaFmtSec(m.target)}</span> : <span className="text-slate-500">{pdcaFmtSec(m.target)}</span>) : <span className="text-slate-300">—</span>}</td>
                                    </tr>
                                  ); })}
                                </tbody>
                              </table>
                              <div className="fi-tap-text text-slate-400 mt-1">🏆=この工程で一番速い品目コード（実証済みの到達点）。<b>揃えたら浮く分 = 🏆との差 × 年間台数{cr ? ' × 時給' : ''}</b> ／ 年間コスト = 年間台数 × 1台の時間{cr ? ' × 時給' : ''}。金額は時間を時給で換算した<b>試算</b>です。<b>品目コードをクリック</b>すると台数の出し方・根拠データまで遡れます。</div>
                            </td></tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-3 py-1.5 bg-slate-50 text-xs text-slate-500 border-t">
                ①最速に揃える＝現に一番速い品目コードの中央値まで他を揃えた場合（実証済みの堅い目標）。②{crossPct}%短縮＝レイアウト/治具/自動化など大きい改善の仮置き試算（上のスライダーで率を変更）。③目標まで＝設定目標までの堅実な下限。全品目コード合計で効くので「共通工程を1つ直す」インパクトが見えます。
              </div>
            </>
          );
        })()}

        {/* まず直すなら: 削減見込が一番大きい(=目標より遅い)工程を1つ名指し。コスト×達成の優先象限を1行で示す。 */}
        {rankingView === 'model' && (<>
        {/* model-view-start */}
        {(() => {
          const top = rankingRows.find(r => r.hasTarget && r.median > r.target && r.annualSaveSec > 0);
          if (!top) return null;
          const save = ranking.rate > 0 ? yen(top.annualSaveYen) : `約${Math.round(top.annualSaveSec / 3600)}時間`;
          return (
            <div onClick={() => setDetailRow(top)} className="px-3 py-2 bg-rose-50 border-b border-rose-200 text-[12px] text-rose-800 flex items-center gap-2 cursor-pointer hover:bg-rose-100">
              <span className="shrink-0">🎯</span>
              <span><b>まず直すなら：{top.model} / {top.stepTitle}</b> — 年間{top.annualUnits}台・目標より遅く、詰めれば <b>{save}/年</b> の削減見込（クリックで計算の内訳）</span>
            </div>
          );
        })()}
        <div className="overflow-auto max-h-80">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-100 text-slate-500">
              <tr>
                <th className="px-2 py-1.5 text-left font-bold">品目コード × 工程</th>
                <th className="px-2 py-1.5 text-right font-bold" title="直近1年に完了した台数">年間台数<div className="text-xs font-normal text-slate-400">台/年</div></th>
                <th className="px-2 py-1.5 text-right font-bold" title="1台あたりの実績(中央値) → 目標">1台の時間→目標<div className="text-xs font-normal text-slate-400">分:秒</div></th>
                <th className="px-2 py-1.5 text-right font-bold" title="年間台数 × 1台の時間 × 時給">年間人件費<div className="text-xs font-normal text-slate-400">{ranking.rate > 0 ? '円/年' : '時間/年'}</div></th>
                <th className="px-2 py-1.5 text-right font-bold" title="目標まで縮めたら浮く分">短縮できれば<div className="text-xs font-normal text-slate-400">{ranking.rate > 0 ? '円/年' : '時間/年'}</div></th>
                <th className="px-2 py-1.5"></th>
              </tr>
            </thead>
            <tbody>
              {rankingRows.length === 0 && <tr><td colSpan={6} className="text-center text-slate-400 py-4">完了データがまだありません</td></tr>}
              {rankingRows.map((r, i) => {
                const carded = activeKeys.has(`${r.model}||${r.stepKey}`);
                const barPct = Math.max(2, Math.round(r.annualCostSec / maxCost * 100));
                return (
                  <tr key={i} onClick={() => setDetailRow(r)} className={`border-b border-slate-50 cursor-pointer hover:bg-emerald-50/50 ${r.lowFreq ? 'opacity-50' : ''}`}>
                    <td className="px-2 py-1.5"><div className="font-bold text-slate-800 truncate max-w-[12rem] flex items-center gap-1" title={`${r.model} / ${r.stepTitle}（クリックで詳細）`}><span className="text-slate-300">{i + 1}.</span>{r.model} ／ {r.stepTitle}</div>{r.lowFreq && <span className="text-xs text-amber-600">年{r.annualUnits}台・後回し</span>}{!r.hasTarget && <span className="text-xs text-slate-400">目標未設定</span>}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{r.annualUnits.toLocaleString()}<div className={`text-[8px] font-bold ${r.annualUnitsSource === 'actual' ? 'text-indigo-600' : 'text-slate-400'}`}>{r.annualUnitsSource === 'actual' ? '実数' : '推定'}</div></td>
                    <td className="px-2 py-1.5 text-right font-mono whitespace-nowrap">{pdcaFmtSec(r.median)}<span className="text-slate-400"> → {r.hasTarget ? pdcaFmtSec(r.target) : '—'}</span></td>
                    <td className="px-2 py-1.5 text-right">
                      <div className="flex items-center gap-1.5 justify-end">
                        <div className="h-2 w-16 bg-slate-100 rounded overflow-hidden"><div className="h-full bg-slate-400" style={{ width: `${barPct}%` }} /></div>
                        <span className="font-mono text-slate-600 whitespace-nowrap">{ranking.rate > 0 ? yen(r.annualCostYen) : `${Math.round(r.annualCostSec / 3600)}h`}</span>
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-right font-bold whitespace-nowrap">
                      {r.annualSaveSec > 0 ? <span className="text-emerald-700">{ranking.rate > 0 ? yen(r.annualSaveYen) : `${Math.round(r.annualSaveSec / 3600)}h`}</span> : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {carded
                        ? <span className="text-xs text-slate-400">カルテ有</span>
                        : <button onClick={(e) => { e.stopPropagation(); cardFromRanking(r); }} className="text-xs px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded font-bold whitespace-nowrap">カルテ化</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-3 py-1.5 bg-slate-50 text-xs text-slate-500 border-t">
          年間人件費 = 年間台数 × 実績中央値 × 時給（＝コストの山＝割合が多い所）。年間削減見込 = 年間台数 × 短縮余地(実績中央値−目標) × 時給。
          {ranking.totalSaveSec <= 60 && rankingRows.length > 0 && <span className="text-amber-600"> ／ 今は目標まで詰める余地が小さい（多くが目標より速い）＝目標が緩い可能性。人件費の山(左の棒)で重点を選ぶか、目標の見直し・自動化を検討。</span>}
        </div>
        </>)}
      </div>

      {/* 🧹 2026-09-07: ここに在った「手動でカルテ」だけの帯は、上の検索の行へ移した。中身は1つも減っていない。 */}

      {/* カンバンボード
          🧹 2026-09-08: 4つの列が **中身の件数に関係なく全部 306px** だった(本番・写しの両方で実測)。
            「効果測定中 / 0 / なし」「完了 / 0 / なし」— 数字1つと「なし」だけで 306px。
            原因は grid の既定 align-items:stretch。一番多い列(計画・3枚)の高さに残り3列が引き伸ばされていた。
            直し(決まり4・6):
              ① items-start … 列の高さを **その列の中身**で決める。件数が増えれば伸び、減れば縮む
                 (「0件の時だけ低くする」ではない。0枚=74px / 1枚=116px / 3枚=273px と件数で変わる)。
              ② 空の列の下限 min-h を 120px → 64px。
              ③ 1枚あたりを詰める: p-2→p-1.5・mb-0.5を廃し・mt-1→mt-0.5・行の高さを leading-4 で固定。
            🚨 列・見出し・件数・「なし」・カードの中身(品目コード/工程/主指標/判定)は **1つも消していない**。
               ついでに 11px だった2か所を text-xs(12px)へ **大きく** した(決まり7)。
            📏 写しで実測(1366×768): 0枚=74px / 1枚=116px / 3枚=273px(直す前は **中身に関係なく全部 306px**)。
               カード1枚は 72px なので、押す所は 44px 以上。4列は今までどおり横1行(top が4つとも同じ)。
               ⚠ この p-1.5 / leading-4 / min-h-[64px] を これ以上詰めない(見張り: ui-density-parts-kanban.test.mjs)。 */}
      <div data-band="pdca-kanban" className="grid grid-cols-1 md:grid-cols-4 gap-2 items-start">
        {PDCA_COLS.map(col => (
          <div key={col} data-kanban-col={col} className="bg-slate-50 border border-slate-200 rounded-xl p-2 min-h-[64px]">
            <div className="text-xs leading-4 font-bold text-slate-600 mb-1.5 px-1 flex items-center justify-between">{col}<span className="text-slate-400">{(byCol[col] || []).length}</span></div>
            <div className="space-y-1.5">
              {(byCol[col] || []).map(c => {
                const meta = PDCA_STATUS_META[c.status] || PDCA_STATUS_META.plan;
                const v = liveVerdict(c);
                return (
                  <button key={c.id} onClick={() => setOpenId(c.id)} className="w-full text-left bg-white border rounded-lg p-1.5 hover:border-indigo-300 transition">
                    <div className="flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} /><span className="text-xs leading-4 font-bold text-slate-800 truncate">{c.model}</span></div>
                    <div className="text-xs leading-4 text-slate-600 truncate">{c.stepTitle || c.stepKey}</div>
                    <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                      <span className="text-xs px-1 py-0.5 rounded bg-slate-100 text-slate-500">{PDCA_KPIS[c.kpi] || PDCA_KPIS.time}</span>
                      {v && <PdcaVerdictBadge v={v} />}
                    </div>
                  </button>
                );
              })}
              {(byCol[col] || []).length === 0 && <div className="text-center text-slate-300 text-xs leading-4 py-1">なし</div>}
            </div>
          </div>
        ))}
      </div>

      {openCard && (
        <ImprovementCardModal card={openCard} lots={lots} customTargetTimes={customTargetTimes} modelGroups={modelGroups} saveData={saveData} deleteData={deleteData} currentUserName={currentUserName} onClose={() => setOpenId(null)} />
      )}

      {detailRow && (
        <ProfitDetailModal row={detailRow} lots={lots} settings={settings} rate={ranking.rate} onClose={() => setDetailRow(null)} onCardize={cardFromRanking} alreadyCarded={activeKeys.has(`${detailRow.model}||${detailRow.stepKey}`)} />
      )}

      {showHelp && (
        <div className="fixed inset-0 z-[200] bg-black/50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) setShowHelp(false); }}>
          <div className="bg-white w-full max-w-2xl max-h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="bg-indigo-600 text-white px-4 py-3 flex items-center justify-between shrink-0">
              <h3 className="font-bold flex items-center gap-2"><ClipboardList className="w-5 h-5" /> 改善PDCA の使い方</h3>
              <button onClick={() => setShowHelp(false)} className="px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-bold">閉じる</button>
            </div>
            <div className="flex-1 min-h-0 p-4 overflow-y-auto space-y-4 text-sm text-slate-700">
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                <div className="font-bold text-emerald-800 mb-1">この画面は「どの工程に時間とお金がかかっているか」から始めます</div>
                上の<b>重点工程</b>表は <b>年間台数 × 1台の時間</b>（＝1年でその工程に合計どれだけ時間がかかっているか）が大きい順です。台数が多くて時間がかかる工程ほど上に来ます。<b>行をクリック</b>すると、その数字がどう計算されたか（実数つき）と、集計に使った指図一覧（確認用）が見られます。年10台未満の工程は金額が小さく自動で下位＝「年1回しか来ないから後回し」が分かります。
              </div>
              <div>
                <div className="font-bold text-slate-800 mb-1">進め方（5ステップ）</div>
                <ol className="list-decimal pl-5 space-y-1.5">
                  <li><b>選ぶ</b>：重点工程表の上位の行をクリックして詳細を確認 →「カルテ化」を押す（＝改善テーマが1枚のカルテになる。今の実績が自動で記録されます＝ベースライン）。</li>
                  <li><b>計画(P)</b>：カルテを開いて「問題／仮説／対策／担当／期限」を書く。主指標（工程時間・ばらつき・達成率・不具合）も選べます。</li>
                  <li><b>実施(D)</b>：対策をしたら「対策を実施した(今日)」を押す。<b>この日を境に</b>前後の実績を自動で比べ始めます。</li>
                  <li><b>効果確認(C)</b>：実施後の台数が5台たまると、改善前→実施後の中央値・ばらつき・達成率が並び、<b>▲改善／▼悪化／横ばい</b>を自動判定。月次推移グラフも実施前=灰／実施後=緑で出ます。</li>
                  <li><b>定着(A)</b>：効果ありなら「定着」、出なければ「効果なし→再計画」。記録は消えずアーカイブに残り、いつでも見返せます。</li>
                </ol>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div className="font-bold text-slate-800 mb-1">具体例</div>
                <div className="space-y-1.5 text-[13px]">
                  <div>① <b>RWU-400K の準備</b>：年800台、実績中央値 7:53／目標 3:00 → 1台あたり約5分のムダ。年間にすると大きい（時給3,000円なら約 ¥195,000/年）。<br/><span className="text-slate-500">対策＝治具を手元に移す → 実施日を記録 → 5台たまったら判定 → 効果ありなら標準作業に定着。</span></div>
                  <div>② <b>特殊検査（年3台・バラつき大）</b>：時間はかかるが年3台なので年間¥450程度 → <b>やらない</b>判断ができる（表でも最下位・グレー表示）。</div>
                </div>
              </div>
              <div className="text-[12px] text-slate-500">
                ※ 金額(円)を出すには<b>時給</b>の設定が必要です（分析 → 経営分析タブで管理者が設定）。未設定の間は「時間(h)」で表示します。<br/>
                ※ しきい値（直近1年・低頻度=年10台未満・効果判定は5台以上）は妥当な既定です。変えたい場合は相談してください。
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export { ImprovementCardsPanel };
