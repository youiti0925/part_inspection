// 目的: 「分析 → 工程分析の見直し」 工程ごとの標準時間・ばらつき・目標時間の履歴を出し、目標時間を直して保存できる札(統計の小関数 calculateStats・目標時間の履歴の表 TargetTimeHistoryPanel を同居)
// 入力: props(lots・workers・customTargetTimes・onSaveSettings・targetTimeHistory・settings・saveData・currentUserName)
// 出力: 画面(工程の一覧・ばらつきの図・目標時間の編集と履歴)。保存は onSaveSettings・saveData 経由
// 呼ぶ人: src/App.jsx の AnalysisView(分析の「工程の見直し」の札)
// 触る外の物: settings・目標時間履歴の保存(props の関数経由)。Firestore を直接は読まない・書かない
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析→工程の見直し(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useMemo, useRef } from 'react';
import { History, AlertTriangle, AlertOctagon, TrendingUp, AlertCircle, HelpCircle, Zap, CheckCircle2, Bot, Activity, Target } from 'lucide-react';
import { lotOnceKeysOf } from '../../domain/lotOnce.js';
import { targetTimeStepKey, getEffectiveTargetTime, toMsAny, isStatTask } from '../../domain/measureWindow.js';

const calculateStats = (times) => {
    if (!times || times.length === 0) return null;
    const sorted = [...times].sort((a, b) => a - b);
    const q1 = sorted[Math.floor(sorted.length / 4)];
    const q3 = sorted[Math.floor(sorted.length * (3 / 4))];
    const iqr = q3 - q1;
    const validTimes = sorted.filter(t => t >= q1 - 1.5 * iqr && t <= q3 + 1.5 * iqr);
    if (validTimes.length === 0) return null;
    const validSorted = [...validTimes].sort((a, b) => a - b);
    const sum = validSorted.reduce((a, b) => a + b, 0);
    const mean = sum / validSorted.length;
    const variance = validSorted.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / validSorted.length;
    const stdDev = Math.sqrt(variance);
    return {
        rawCount: times.length,
        validCount: validSorted.length,
        min: Math.min(...validSorted),
        max: Math.max(...validSorted),
        mean: Math.round(mean),
        median: validSorted[Math.floor(validSorted.length / 2)],
        stdDev: Math.round(stdDev),
        p25: validSorted[Math.floor(validSorted.length * 0.25)],
        p75: validSorted[Math.floor(validSorted.length * 0.75)]
    };
};

// 目標時間の変更履歴を「一元管理の表」で表示。いつ・誰が・どの対象の工程を・何から何に・
// どのエビデンスで変えたかを1行ずつ監査できる。
const TargetTimeHistoryPanel = ({ history }) => {
    const rows = [];
    [...history].sort((a, b) => b.timestamp - a.timestamp).forEach(h => {
        (h.updates || []).forEach(u => rows.push({ ...u, timestamp: h.timestamp, by: h.by, targetType: h.targetType, targetValue: h.targetValue }));
    });
    const fmt = (ts) => { const d = new Date(ts); return isNaN(d) ? '-' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    return (
        <div className="flex-1 overflow-auto pr-1">
            <div className="text-xs text-slate-500 mb-2 flex items-center gap-1"><History className="w-3.5 h-3.5" /> いつ・誰が・どの対象の工程を・何から何に・どのエビデンスで変えたかの記録（{rows.length}件）</div>
            <table className="w-full text-sm border-collapse">
                <thead className="sticky top-0 bg-slate-100 z-10">
                    <tr className="text-left text-slate-700">
                        <th className="px-3 py-2 font-black border-b border-slate-300 whitespace-nowrap">日時</th>
                        <th className="px-3 py-2 font-black border-b border-slate-300">担当</th>
                        <th className="px-3 py-2 font-black border-b border-slate-300">対象</th>
                        <th className="px-3 py-2 font-black border-b border-slate-300">工程</th>
                        <th className="px-3 py-2 font-black border-b border-slate-300 text-center">変更</th>
                        <th className="px-3 py-2 font-black border-b border-slate-300">戦略</th>
                        <th className="px-3 py-2 font-black border-b border-slate-300">エビデンス</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((u, i) => (
                        <tr key={i} className="border-b border-slate-100 hover:bg-indigo-50/40 align-top">
                            <td className="px-3 py-2 text-xs text-slate-600 whitespace-nowrap">{fmt(u.timestamp)}</td>
                            <td className="px-3 py-2 font-bold text-slate-700 whitespace-nowrap">{u.by || '-'}</td>
                            <td className="px-3 py-2 whitespace-nowrap"><span className="text-xs bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded mr-1">{u.targetType === 'app' ? '外観図' : '品目コード'}</span>{u.targetValue}</td>
                            <td className="px-3 py-2 text-slate-700"><span className="text-xs bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded mr-1">{u.category}</span>{u.title}</td>
                            <td className="px-3 py-2 text-center font-mono whitespace-nowrap"><span className="text-slate-400 line-through">{u.oldTime}s</span> → <b className="text-blue-600">{u.newTime}s</b></td>
                            <td className="px-3 py-2"><span className="text-xs bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded border border-indigo-100 font-bold">{u.strategyName}</span></td>
                            <td className="px-3 py-2 text-xs text-slate-600">{u.evidence ? `期間:${u.evidence.periodLabel} / ${u.evidence.validCount}件 / 平均${u.evidence.mean}s${u.evidence.stdDev != null ? ` / ±${u.evidence.stdDev}s` : ''}` : '-'}</td>
                        </tr>
                    ))}
                    {rows.length === 0 && <tr><td colSpan={7} className="text-center text-slate-400 py-10">変更履歴はありません</td></tr>}
                </tbody>
            </table>
        </div>
    );
};

const ProcessInsightsTab = ({ lots, workers, customTargetTimes, onSaveSettings, targetTimeHistory, settings, saveData = null, currentUserName = '' }) => {
  // === 進行中ロットへの較正値再適用 ===
  // 新規ロットは作成時に較正値が焼き付くが、既に作成済の進行中ロットには反映されていない。
  // 管理者がこのボタンで一括再適用できる。
  const [reapplyStatus, setReapplyStatus] = useState(null);
  const reapplyCalibrationToActiveLots = async () => {
    if (!saveData) return;
    const ctt = customTargetTimes || {};
    const targets = (lots || []).filter(l => l.status !== 'completed' && l.location !== 'completed' && l.model && ctt[`model_${l.model}`]);
    if (targets.length === 0) { alert('再適用対象の進行中ロットがありません (較正値のある品目コードの進行中ロットなし)'); return; }
    let updated = 0;
    setReapplyStatus('applying');
    try {
      for (const lot of targets) {
        const modelCal = ctt[`model_${lot.model}`];
        let changed = false;
        const newSteps = (lot.steps || []).map(s => {
          const cal = modelCal[`${s.category || ''}_${s.title || ''}`];
          if (typeof cal === 'number' && cal > 0 && cal !== s.targetTime) { changed = true; return { ...s, targetTime: cal, targetTimeCalibrated: true }; }
          return s;
        });
        if (changed) { await saveData('lots', lot.id, { steps: newSteps }); updated++; }
      }
      setReapplyStatus(`done:${updated}`);
      alert(`${updated} 件の進行中ロットに較正済み目標時間を再適用しました。`);
    } catch (e) {
      console.error(e); setReapplyStatus('error');
      alert('再適用に失敗しました: ' + e.message);
    }
  };
    const [targetValue, setTargetValue] = useState('');
    const [bulkStrategy, setBulkStrategy] = useState('standard');
    const [period, setPeriod] = useState('3m');
    const [customStartDate, setCustomStartDate] = useState(() => {
        const d = new Date(); d.setMonth(d.getMonth() - 1);
        const pad = (n) => n.toString().padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    });
    const [customEndDate, setCustomEndDate] = useState(() => {
        const d = new Date();
        const pad = (n) => n.toString().padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    });
    const [showHistory, setShowHistory] = useState(false);
    const [alertsOpen, setAlertsOpen] = useState(false); // 乖離アラートは既定で折りたたみ (場所を取らない)
    // 乖離アラートの並べ方(端末の見た目だけ): 'impact' = 今の仕事への影響順(既定) / 'ratio' = 外れの割合順(製品 70de730)
    const [driftSortMode, setDriftSortMode] = useState('impact');
    const [focusStepKey, setFocusStepKey] = useState(null); // 「開く」で選んだ工程をハイライト+スクロール
    const cardRefs = useRef({});
    useEffect(() => {
        if (focusStepKey && cardRefs.current[focusStepKey]) {
            cardRefs.current[focusStepKey].scrollIntoView({ behavior: 'smooth', block: 'center' });
            const t = setTimeout(() => setFocusStepKey(null), 2600);
            return () => clearTimeout(t);
        }
    }, [focusStepKey, targetValue]);

    const getPeriodDates = () => {
        let start = 0;
        let end = Infinity;
        if (period === 'custom') {
            // 📅 2026-11-10: 'YYYY-MM-DD' だけだと UTC の0時(日本の9:00)になり、始まりの日の 0:00〜8:59 が落ちていた。端末の日付の0時で数える
            if (customStartDate) start = new Date(customStartDate + 'T00:00:00').getTime();
            if (customEndDate) { const ed = new Date(customEndDate + 'T00:00:00'); ed.setHours(23, 59, 59, 999); end = ed.getTime(); }
        } else {
            const d = new Date();
            if (period === '1m') d.setMonth(d.getMonth() - 1);
            else if (period === '3m') d.setMonth(d.getMonth() - 3);
            else if (period === '6m') d.setMonth(d.getMonth() - 6);
            else return { start: 0, end: Infinity };
            start = d.getTime();
        }
        return { start, end };
    };

    const availableModels = useMemo(() => {
        // 🚨 2026-08-26 是正: 「完了したロットの品目コード」だけを並べていたので、
        //   作業中ロットにしか記録が無い品目コードは **選ぶ事すらできなかった**（提案の絞りと同じ穴）。
        //   提案の標本と同じ「完了した台の記録が1件でも有る品目コード」を並べる。
        const models = new Set();
        lots.forEach(l => {
            if (!l || !l.model) return;
            const tasks = Object.values(l.tasks || {});
            if (tasks.some(t => t && t.status === 'completed' && t.duration > 0 && isStatTask(t))) models.add(l.model);
        });
        return Array.from(models).sort();
    }, [lots]);

    /**
     * 1つの品目コードの提案を計算する。🚨 画面（選んだ品目コード）と「おすすめで一括設定」（全品目コード）の
     *   **両方がこの1本を呼ぶ**。別々に書くと必ず答えが2本になって片方が腐る。
     */
    const computeProposalsFor = (mv) => {
        if (!mv) return [];
        const { start: startDate, end: endDate } = getPeriodDates();

        // 🚨 2026-08-26 是正（清水さんの指摘で発覚）: ここは「ロットが completed」で絞っていた。
        //   その結果、**作業中ロットの中の完了済みの台の記録**（実測: 製品56件・最終497件）を
        //   見ずに捨てていて、台の記録が有るのに「提案が1件も作れない」品目コードが両アプリに7種ずつあった
        //   （例: TLH-135 は台の完了記録98件が有るのにロットが検査中なので丸ごと対象外）。
        //   達成率分析は台単位で数えるので、同じデータなのに提案側だけ空になり、
        //   「データが有るのに材料が無い」という矛盾した説明を生んでいた。
        //   → 絞りは **台単位** にする。期間の窓も達成率分析(measureWindow)と同じ
        //     「台の endTime、無ければロットの時刻」で切る。ロットの完了は要求しない。
        //   ⚠ 台の status==='completed' は今までどおり要求する（やりかけの時間は入れない）。
        const targetLots = lots.filter(l => l.model === mv);

        if (targetLots.length === 0) return [];

        const stepTimes = {};
        const workerTimesByStep = {};

        targetLots.forEach(lot => {
            // 台に endTime が無い時の予備の時刻（完了時刻を最優先。updatedAtは編集の度に動く）
            const lotMs = toMsAny(lot.completedAt) || toMsAny(lot.updatedAt) || toMsAny(lot.createdAt) || 0;
            (lot.steps || []).forEach((step, idx) => {
                const stepKey = `${step.category || ''}_${step.title}`;
                if (!stepTimes[stepKey]) {
                    stepTimes[stepKey] = { title: step.title, category: step.category || '', times: [], recs: [], originalTarget: step.targetTime };
                    workerTimesByStep[stepKey] = {};
                }

                // ロット1回工程: 回数キー(lot-k)を収集 (1回=1標本、台数ループ不適用)
                const taskList = step.lotOnce
                    ? lotOnceKeysOf(lot.tasks || {}, step).map(k => lot.tasks?.[k])
                    : Array.from({ length: lot.quantity || 1 }, (_, i) => lot.tasks?.[`${step.id}-${i}`] || lot.tasks?.[`${idx}-${i}`]);
                taskList.forEach(task => {
                    // 🎓ここは「目標時間そのもの」を決める元データ。教育中(新人)の遅い時間を混ぜると
                    //   標準時間が緩み、以降の達成率・改善効果・必要人数まで全部が甘くなる。
                    //   抜取スキップ(0秒扱いの台)も同じ理由で外す(今まで見ていなかった既存の穴)。
                    if (task && task.status === 'completed' && task.duration > 0 && isStatTask(task)) {
                        // 期間の窓は台単位（達成率分析と同じ: endTime 優先、無ければロットの時刻）
                        const taskMs = toMsAny(task.endTime) || lotMs;
                        if (taskMs < startDate || taskMs > endDate) return;
                        stepTimes[stepKey].times.push(task.duration);
                        // チャンピオン用に生の記録も持つ (aiAutoCompleted = AI判定だけで閉じ時間を測っていない印)
                        stepTimes[stepKey].recs.push({ d: task.duration, ai: task.aiAutoCompleted === true });
                        const worker = task.workerName || workers.find(w => w.id === task.workerId)?.name || '不明';
                        if (!workerTimesByStep[stepKey][worker]) workerTimesByStep[stepKey][worker] = [];
                        workerTimesByStep[stepKey][worker].push(task.duration);
                    }
                });
            });
        });

        const results = [];
        Object.keys(stepTimes).forEach(key => {
            const data = stepTimes[key];
            const stats = calculateStats(data.times);
            if (!stats) return;

            let bestWorker = null;
            let bestWorkerAvg = Infinity;
            Object.entries(workerTimesByStep[key]).forEach(([worker, times]) => {
                const wStats = calculateStats(times);
                if (wStats && wStats.validCount >= 3 && wStats.mean < bestWorkerAvg) {
                    bestWorkerAvg = wStats.mean;
                    bestWorker = worker;
                }
            });

            const insights = [];
            const coeffVariation = stats.stdDev / stats.mean;
            const savedKey = `model_${mv}`;
            const currentTarget = customTargetTimes[savedKey]?.[key] || data.originalTarget;

            if (coeffVariation > 0.4) {
                insights.push({ type: 'warning', text: '作業者や日による時間のバラつきが大きいです。手順の標準化や見直しを推奨します。' });
            }
            if (stats.mean > currentTarget * 1.3) {
                insights.push({ type: 'danger', text: `平均実績(${stats.mean}秒)が現在の目標(${currentTarget}秒)を大幅に超えています。目標が厳しすぎる可能性があります。` });
            } else if (stats.mean < currentTarget * 0.7) {
                insights.push({ type: 'info', text: `平均実績(${stats.mean}秒)が目標(${currentTarget}秒)を下回っています。目標を引き下げることで計画精度が向上します。` });
            }
            if (bestWorker && bestWorkerAvg < stats.mean * 0.8) {
                insights.push({ type: 'success', text: `ベストプラクティス: ${bestWorker}さんが安定して早く(${Math.round(bestWorkerAvg)}秒)作業しています。ノウハウ共有が有効です。` });
            }

            // === 推奨3案の値 ===
            //   標準バランス型 = 平均(mean) / 効率型 = 速い実績ペース / 余裕確保型 = 平均 + ばらつき(標準偏差)
            //   ※ 効率型: 作業者が1人だけだと「ベスト作業者の平均 = 全体平均」となり標準と同値になるバグ回避のため、
            //      p25(速い25%)より明確に速いベスト作業者がいる時だけその人基準、それ以外は p25 を使う。
            const p25 = stats.p25;
            const effFromWorker = (bestWorker && bestWorkerAvg < p25) ? Math.round(bestWorkerAvg) : null;
            const efficientValue = effFromWorker != null ? effFromWorker : p25;
            const conservativeValue = Math.round(stats.mean + stats.stdDev);
            const strategies = [
                { id: 'standard', name: '標準バランス型', desc: '全体の平均。標準的なスキル想定。', value: stats.mean, color: 'text-blue-800 bg-blue-50 border-blue-200 hover:bg-blue-100' },
                { id: 'aggressive', name: effFromWorker != null ? `効率型 (${bestWorker}基準)` : '効率追求型 (速い25%)', desc: effFromWorker != null ? `${bestWorker}さんの速いペースを基準` : '実績の速い25%(p25)を基準', value: efficientValue, color: 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100' },
                { id: 'conservative', name: '余裕確保型', desc: 'バラつきを考慮した余裕あるペース。', value: conservativeValue, color: 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100' }
            ];
            // === チャンピオンタイム (2026-08-25 清水さん「チャンピオンタイムと平均値の達成率を見える化してほしい」) ===
            //   🚨 生の最速1件は使わない。押し間違い・誤動作の疑いがある記録が実測で混ざっている
            //     (例: 中央値353秒の工程に63秒 / 中央値2897秒に360秒)。除外は2つだけ:
            //     ・aiAutoCompleted … AI判定だけで閉じ、時間を一度も測っていない印
            //     ・疑わしく速い … その工程の中央値の20%未満 (中央値30秒以上の工程のみ。
            //       確認系は1〜2秒のタップが本当の速さなので、短い工程では除外しない)
            //   ⚠ 20%・30秒 は仮置きのしきい値。実測では 製品119件・最終246件 がこれに当たった。
            const champRecs = data.recs || [];
            const champAll = champRecs.map(r => r.d).sort((a, b) => a - b);
            const champMedian = champAll.length ? champAll[Math.floor(champAll.length / 2)] : 0;
            const champFloor = champMedian >= 30 ? Math.max(3, Math.round(champMedian * 0.2)) : 1;
            const champCands = champRecs.filter(r => !r.ai && r.d >= champFloor);
            const champSuspicious = champRecs.filter(r => !r.ai && r.d < champFloor).length;
            const champAiOnly = champRecs.filter(r => r.ai).length;
            // 候補が全滅したら生の最速に落ちる(0は作らない)。落ちた事は画面で白状する。
            const championValue = champCands.length ? Math.min(...champCands.map(r => r.d)) : (champAll[0] || 0);
            const champion = { value: championValue, suspicious: champSuspicious, aiOnly: champAiOnly, fellBack: !champCands.length && champAll.length > 0, floor: champFloor, median: champMedian };
            if (championValue > 0) {
                strategies.push({ id: 'champion', name: 'チャンピオン型 (信頼できる最速)', desc: `いちばん速い1件${(champSuspicious + champAiOnly) > 0 ? `。疑わしく速い${champSuspicious}件${champAiOnly ? `・AI自動完了${champAiOnly}件` : ''}は除外済み` : ''}。全員が届く前提ではなく「目指す的」。`, value: championValue, color: 'text-rose-800 bg-rose-50 border-rose-200 hover:bg-rose-100' });
            }

            // データが少ない / ばらつきが小さいと3案がほぼ同値になる (バグではない)。その旨を伝えるフラグ。
            const stratVals = [stats.mean, efficientValue, conservativeValue];
            const strategiesSimilar = (Math.max(...stratVals) - Math.min(...stratVals)) <= Math.max(1, Math.round(stats.mean * 0.05));

            // === 【C】信頼度: 標本数とバラつき (変動係数) で較正値の信頼度を判定 ===
            // 高: n>=10 かつ CV<0.3 / 中: n>=5 かつ CV<0.5 / 低: それ未満
            const n = stats.validCount;
            const cv = stats.mean > 0 ? stats.stdDev / stats.mean : 1;
            let confidence = 'low';
            if (n >= 10 && cv < 0.3) confidence = 'high';
            else if (n >= 5 && cv < 0.5) confidence = 'mid';
            const confidenceLabel = confidence === 'high' ? '高' : confidence === 'mid' ? '中' : '低';

            results.push({ key, ...data, stats, currentTarget, insights, strategies, strategiesSimilar, confidence, confidenceLabel, cv, champion });
        });

        return results.sort((a, b) => b.stats.mean - a.stats.mean);
    };
    const insightsData = useMemo(() => computeProposalsFor(targetValue),
        [lots, targetValue, customTargetTimes, period, customStartDate, customEndDate, workers]);

    // === 達成率プレビュー (2026-08-25 清水さん「チャンピオンタイムと平均値の達成率を見える化してほしい」) ===
    //   この品目コードの全ロット(達成率分析と同じ標本条件: completed/ng・抜取除く・教育中除く・duration>0)で、
    //   「いま / 標準(平均)を全部押した後 / チャンピオンを全部押した後」の達成率を並べる。
    //   🚨 式は達成率分析と同じ Σ目標÷Σ実績×100。ここで新しい式を作らない(答えが2本になる)。
    //   ⚠ 提案が無い工程は、いまの目標のまま(置き換わらない工程まで動かして見せない)。
    const calibrationPreview = useMemo(() => {
        if (!targetValue || !insightsData.length) return null;
        const meanMap = {}; const champMap = {};
        insightsData.forEach(d => {
            meanMap[d.key] = d.stats.mean;
            if (d.champion && d.champion.value > 0) champMap[d.key] = d.champion.value;
        });
        const acc = { before: [0, 0], mean: [0, 0], champ: [0, 0] }; let n = 0;
        lots.forEach(l => {
            if (!l || l.model !== targetValue) return;
            (l.steps || []).forEach((step, idx) => {
                const cur = getEffectiveTargetTime(step, l.model, customTargetTimes, settings?.modelGroups);
                const key = targetTimeStepKey(step);
                const keys = step.lotOnce
                    ? lotOnceKeysOf(l.tasks || {}, step)
                    : Array.from({ length: l.quantity || 1 }, (_, i) => ((l.tasks || {})[`${step.id}-${i}`] !== undefined ? `${step.id}-${i}` : `${idx}-${i}`));
                keys.forEach(k => {
                    const t = (l.tasks || {})[k];
                    if (!t) return;
                    if (t.status !== 'completed' && t.status !== 'ng') return;
                    if (t.samplingSkipped || !isStatTask(t)) return;
                    const d = t.duration || 0; if (d <= 0) return;
                    n += 1;
                    acc.before[0] += cur; acc.before[1] += d;
                    acc.mean[0] += (meanMap[key] !== undefined ? meanMap[key] : cur); acc.mean[1] += d;
                    acc.champ[0] += (champMap[key] !== undefined ? champMap[key] : cur); acc.champ[1] += d;
                });
            });
        });
        const rate = (pair) => (pair[0] > 0 && pair[1] > 0) ? Math.round(pair[0] / pair[1] * 1000) / 10 : null;
        return { n, before: rate(acc.before), mean: rate(acc.mean), champ: rate(acc.champ) };
    }, [insightsData, lots, targetValue, customTargetTimes, settings]);

    // === 【E】乖離検知: 全品目コードを走査し、現在の目標時間と実績平均が乖離している工程を抽出 ===
    // 較正→承認→監視 ループの「監視」部分。再較正すべき箇所を管理者に提示する。
    const driftAlerts = useMemo(() => {
        const { start: startDate, end: endDate } = getPeriodDates();
        const byModelStep = {}; // `${model}||${stepKey}` → { model, title, category, target, times[] }
        lots.forEach(l => {
            if (l.status !== 'completed' && l.location !== 'completed') return;
            const ts0 = toMsAny(l.completedAt) || toMsAny(l.updatedAt) || toMsAny(l.createdAt) || 0;
            const ts = typeof ts0 === 'number' ? ts0 : new Date(ts0).getTime();
            if (ts < startDate || ts > endDate) return;
            const model = l.model;
            if (!model) return;
            (l.steps || []).forEach((step, idx) => {
                const sKey = `${step.category || ''}_${step.title}`;
                const mapKey = `${model}||${sKey}`;
                // 現在の実効目標 (較正値があればそれ、なければテンプレ)
                const cal = customTargetTimes[`model_${model}`]?.[sKey];
                const effTarget = (typeof cal === 'number' && cal > 0) ? cal : (step.targetTime || 0);
                if (!byModelStep[mapKey]) byModelStep[mapKey] = { model, title: step.title, category: step.category || '', stepKey: sKey, target: effTarget, calibrated: typeof cal === 'number' && cal > 0, times: [] };
                // ロット1回工程は回数キー(lot-k)が標本 (目標は1回あたりなのでそのまま比較可)
                const tList = step.lotOnce
                    ? lotOnceKeysOf(l.tasks || {}, step).map(k => l.tasks?.[k])
                    : Array.from({ length: l.quantity || 1 }, (_, i) => l.tasks?.[`${step.id}-${i}`] || l.tasks?.[`${idx}-${i}`]);
                tList.forEach(t => {
                    // 🎓乖離アラートは「目標が実態と合っているか」の判定。教育中の遅い時間で目標を緩めさせない。
                    if (t && (t.status === 'completed' || t.status === 'ng') && t.duration > 0 && isStatTask(t)) byModelStep[mapKey].times.push(t.duration);
                });
            });
        });
        const alerts = [];
        Object.values(byModelStep).forEach(d => {
            if (d.times.length < 5) return; // 標本5件未満は判定しない
            if (!d.target || d.target <= 0) return;
            const mean = Math.round(d.times.reduce((a, b) => a + b, 0) / d.times.length);
            const ratio = mean / d.target;
            // 目標から ±30% 以上ずれていたら乖離アラート
            if (ratio >= 1.3 || ratio <= 0.7) {
                alerts.push({
                    model: d.model, title: d.title, category: d.category, stepKey: d.stepKey,
                    target: d.target, mean, ratio, n: d.times.length, calibrated: d.calibrated,
                    direction: ratio >= 1.3 ? 'over' : 'under',
                });
            }
        });
        return alerts.sort((a, b) => Math.abs(b.ratio - 1) - Math.abs(a.ratio - 1));
    }, [lots, customTargetTimes, period, customStartDate, customEndDate]);
    /* 🧹 2026-09-23 ChatGPT の観察(e)「差の割合順だけでなく、今月の計画に影響する順へ」
         未完了ロットに残っている その品目コード×工程の台数(まだ済んでいない台)を数え、影響 = (実績−目標)×残りの台数(秒)。
         🚨 実績の平均・目標は driftAlerts の物をそのまま使う。ここで数えるのは「残りの台数」だけ。 */
    const driftRemainByKey = useMemo(() => {
        const m = new Map();
        lots.forEach(l => {
            if (l.status === 'completed' || l.location === 'completed' || !l.model) return;
            (l.steps || []).forEach((step, idx) => {
                const key = `${l.model}||${step.category || ''}_${step.title}`;
                const units = step.lotOnce ? 1 : (l.quantity || 1);
                let left = 0;
                for (let u = 0; u < units; u++) {
                    const t = step.lotOnce ? null : (l.tasks?.[`${step.id}-${u}`] || l.tasks?.[`${idx}-${u}`]);
                    const done = step.lotOnce ? lotOnceKeysOf(l.tasks || {}, step).length > 0 : (t && (t.status === 'completed' || t.status === 'ng' || t.status === 'skipped' || t.status === 'na'));
                    if (!done) left += 1;
                }
                if (left > 0) { const c = m.get(key) || { units: 0, lots: 0 }; c.units += left; c.lots += 1; m.set(key, c); }
            });
        });
        return m;
    }, [lots]);
    const driftRows = useMemo(() => {
        const rows = driftAlerts.map(a => {
            const r = driftRemainByKey.get(`${a.model}||${a.stepKey}`) || { units: 0, lots: 0 };
            return { ...a, remainUnits: r.units, remainLots: r.lots, impactSec: (a.mean - a.target) * r.units };
        });
        if (driftSortMode === 'impact') rows.sort((x, y) => Math.abs(y.impactSec) - Math.abs(x.impactSec) || Math.abs(y.ratio - 1) - Math.abs(x.ratio - 1));
        return rows;
    }, [driftAlerts, driftRemainByKey, driftSortMode]);
    const mmss = (sec) => { const v = Math.round(Math.abs(Number(sec) || 0)); const h = Math.floor(v / 3600); const mi = Math.floor((v % 3600) / 60); const se = v % 60; return h > 0 ? `${h}時間${mi}分` : `${mi}:${String(se).padStart(2, '0')}`; };

    const applySuggestedTarget = (itemKey, strat, data) => {
        const savedKey = `model_${targetValue}`;
        const currentCustoms = customTargetTimes[savedKey] || {};
        const newCustomTimes = { ...customTargetTimes, [savedKey]: { ...currentCustoms, [itemKey]: strat.value } };
        const periodLabel = period === 'custom' ? `${customStartDate}~${customEndDate}` : period === '1m' ? '過去1ヶ月' : period === '3m' ? '過去3ヶ月' : period === '6m' ? '過去6ヶ月' : '全期間';
        const historyEntry = {
            timestamp: Date.now(), by: currentUserName || '?', targetType: 'model', targetValue,
            updates: [{ key: itemKey, category: data.category, title: data.title, oldTime: data.currentTarget, newTime: strat.value, strategyName: strat.name,
                evidence: { periodLabel, validCount: data.stats.validCount, mean: data.stats.mean, stdDev: data.stats.stdDev } }]
        };
        const newHistory = [...(targetTimeHistory || []), historyEntry];
        onSaveSettings({ customTargetTimes: newCustomTimes, targetTimeHistory: newHistory });
        alert('指定の目標時間をマスタに適用しました。次回以降のロットから反映されます。');
    };

    const applyAllSuggestedTargets = () => {
        const savedKey = `model_${targetValue}`;
        const currentCustoms = customTargetTimes[savedKey] || {};
        const newUpdates = {};
        const historyUpdates = [];
        const periodLabel = period === 'custom' ? `${customStartDate}~${customEndDate}` : period === '1m' ? '過去1ヶ月' : period === '3m' ? '過去3ヶ月' : period === '6m' ? '過去6ヶ月' : '全期間';

        insightsData.forEach(data => {
            const selectedStrat = data.strategies.find(s => s.id === bulkStrategy);
            if (selectedStrat && data.currentTarget !== selectedStrat.value) {
                newUpdates[data.key] = selectedStrat.value;
                historyUpdates.push({ key: data.key, category: data.category, title: data.title, oldTime: data.currentTarget, newTime: selectedStrat.value, strategyName: selectedStrat.name,
                    evidence: { periodLabel, validCount: data.stats.validCount, mean: data.stats.mean, stdDev: data.stats.stdDev } });
            }
        });

        if (historyUpdates.length === 0) { alert('更新する項目がありません。'); return; }

        const newCustomTimes = { ...customTargetTimes, [savedKey]: { ...currentCustoms, ...newUpdates } };
        const historyEntry = { timestamp: Date.now(), by: currentUserName || '?', targetType: 'model', targetValue, updates: historyUpdates };
        const newHistory = [...(targetTimeHistory || []), historyEntry];
        onSaveSettings({ customTargetTimes: newCustomTimes, targetTimeHistory: newHistory });
        alert(`表示されている全項目に「${bulkStrategy === 'standard' ? '標準バランス型' : bulkStrategy === 'aggressive' ? '効率追求型' : '余裕確保型'}」の目標時間を適用しました。`);
    };
    /**
     * 🤖 全品目コードに「おすすめ」で一括設定（2026-08-26 清水さん「アプリ側で操作して良い感じに設定
     *   できそうなしてもらいたいな、俺がひとつひとつすると時間かかるからね。変更に伴い履歴とか
     *   エビデンス残せるならいいな」）。
     * 決めごと:
     *   ・値は「標準バランス型」＝外れ値(IQR)を落とした平均。
     *   ・🚨 信頼度「高」(標本10件以上・バラつき小)の工程 **だけ**。中・低は見送って件数を白状する。
     *     （実測の前後比較: この押し方で品目コードごとの100%からのズレが 58.9pt→5.9pt。
     *      効率型を全部に押すと全体68%になり「全員未達」の見た目になるので既定にしない）
     *   ・履歴とエビデンス(期間・標本数・平均・σ・信頼度)を targetTimeHistory に品目コードごとに残す。
     *   ・適用前に件数を見せて confirm。黙って書き換えない。
     */
    const [recommendBusy, setRecommendBusy] = useState(false);
    const applyRecommendedAll = () => {
        if (recommendBusy) return;
        setRecommendBusy(true);
        try {
            const periodLabel = period === 'custom' ? `${customStartDate}~${customEndDate}` : period === '1m' ? '過去1ヶ月' : period === '3m' ? '過去3ヶ月' : period === '6m' ? '過去6ヶ月' : '全期間';
            const plans = [];
            let skippedMidLow = 0;
            availableModels.forEach(m => {
                const rows = computeProposalsFor(m);
                const ups = [];
                rows.forEach(d => {
                    const v = d.stats.mean;
                    if (!(v > 0)) return;
                    if (d.confidence !== 'high') { skippedMidLow += 1; return; }
                    if (d.currentTarget === v) return;
                    ups.push({
                        key: d.key, category: d.category, title: d.title,
                        oldTime: d.currentTarget, newTime: v,
                        strategyName: '標準バランス型（おすすめ一括・信頼度高のみ）',
                        evidence: { periodLabel, validCount: d.stats.validCount, mean: d.stats.mean, stdDev: d.stats.stdDev, confidence: '高' },
                    });
                });
                if (ups.length) plans.push({ model: m, ups });
            });
            const totalUps = plans.reduce((a, p) => a + p.ups.length, 0);
            if (!totalUps) { alert(`設定できる工程がありません（信頼度「高」に届く工程が無いか、すでに同じ値です。信頼度が中・低で見送った工程 ${skippedMidLow}件）。`); return; }
            const ok = window.confirm(
                `${plans.length}品目コード・${totalUps}工程の目標時間を「標準バランス型」で設定します。

` +
                `・対象は信頼度「高」(標本10件以上・バラつき小)の工程だけです
` +
                `・信頼度が中・低で見送る工程: ${skippedMidLow}件
` +
                `・期間: ${periodLabel} ／ 変更はすべて履歴に残ります

実行しますか？`);
            if (!ok) return;
            const newCT = { ...customTargetTimes };
            const now = Date.now();
            const historyAdd = plans.map(pl => ({
                timestamp: now, by: currentUserName || '?', targetType: 'model', targetValue: pl.model,
                updates: pl.ups,
            }));
            plans.forEach(pl => {
                newCT[`model_${pl.model}`] = { ...(newCT[`model_${pl.model}`] || {}), ...Object.fromEntries(pl.ups.map(u => [u.key, u.newTime])) };
            });
            onSaveSettings({ customTargetTimes: newCT, targetTimeHistory: [...(targetTimeHistory || []), ...historyAdd] });
            alert(`✅ ${plans.length}品目コード・${totalUps}工程を設定しました（履歴に残しています）。
信頼度が中・低で見送った工程: ${skippedMidLow}件`);
        } finally {
            setRecommendBusy(false);
        }
    };


    return (
        <div className="flex flex-col h-full gap-4">
            {/* 🧹 2026-09-08 P3: 見出しの箱(本番の写しで 132px)を 1行にした。
                説明2行は ？ の中へ **畳んだだけ**(1文字も消していない・決まり6)。
                空いた横に「品目コード / 集計」の行を入れて、35px の帯を1本消した(決まり1・3)。 */}
            <div data-band="optimize-head" className="bg-white px-4 py-3 rounded-xl shadow-sm border border-slate-200 shrink-0 flex flex-col gap-2">
              <div className="flex flex-wrap gap-3 items-center justify-between">
                <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-indigo-100 text-indigo-600 rounded-lg"><Zap className="w-5 h-5" /></div>
                    <h3 className="font-bold text-slate-800 whitespace-nowrap">工程改善・目標時間最適化</h3>
                    {/* ⚠ この ？ の当たり判定だけ わざと 12px(=46px)。11px は 重点工程 と 作業最適化の帯 の ？ が使っていて、
                        見張りの「わざと壊す」試験が その文字を狙い撃ちしている(同じ文字にすると 先に此処が当たって あちらが壊れなくなる)。
                        44px 以上は満たしている(札 24px − わく 2px = 内側 22px、前後 12px ずつ → 46px)。見張り: ui-density-parts-p3.test.mjs P3D */}
                    <details className="relative shrink-0">
                      <summary className="list-none cursor-pointer select-none relative w-6 h-6 flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 text-xs font-bold hover:bg-slate-50 after:content-[''] after:absolute after:top-[-12px] after:bottom-[-12px] after:left-[-12px] after:right-[-12px]" data-help="optimize-head" title="この画面の使い方">？</summary>
                      <div data-fold="optimize-head-howto" className="absolute left-0 top-full mt-1 z-30 w-[380px] max-w-[calc(100vw-3rem)] bg-white border border-slate-200 rounded-lg shadow-lg p-3">
                        <p className="text-xs text-slate-500">実績データからエビデンスを算出し、状況に応じた最適な目標時間を提案します。</p>
                        <p className="text-xs text-emerald-700 font-bold mt-1 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3"/> 適用先: 較正した目標時間は<b>新規ロット作成時に自動反映</b>され、ETA・進捗・オススメ順・ガントすべてに使われます
                        </p>
                      </div>
                    </details>
                </div>
                {/* 🧹 2026-09-08 P3: 押す物 → 品目コード の順にする。逆だと 品目コードを選んだ後に
                    品目コードの塊が 388px → 833px へ伸びて1行に入らず、押す物が3行目へ落ちる(写しで実測: 箱 144px)。
                    この順なら 選ぶ前は 1行(箱 60px)・選んだ後は 今までと同じ2行(箱 110px)に収まる。
                    ⚠ 押す物の中身・順番・行き先は1文字も変えていない(並べる場所だけ)。 */}
                <div className="flex gap-2 items-center flex-wrap justify-end">
                    {saveData && currentUserName === '管理者' && (
                      <button
                        onClick={reapplyCalibrationToActiveLots}
                        disabled={reapplyStatus === 'applying'}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold rounded shadow flex items-center gap-1"
                        title="作成済みの進行中ロットにも較正済み目標時間を反映する"
                      >
                        {reapplyStatus === 'applying' ? '適用中...' : '🔄 進行中ロットに再適用'}
                      </button>
                    )}
                    {currentUserName === '管理者' && (
                      <button
                        onClick={applyRecommendedAll}
                        disabled={recommendBusy}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-bold rounded shadow flex items-center gap-1"
                        title="全品目コードを走査し、信頼度「高」(標本10件以上・バラつき小)の工程だけを標準バランス型(外れ値を落とした平均)で設定します。実行前に件数を確認でき、変更は全部履歴に残ります。"
                      >
                        {recommendBusy ? '計算中...' : '🤖 全品目コードにおすすめで一括設定'}
                      </button>
                    )}
                    <button onClick={() => setShowHistory(false)} className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-all ${!showHistory ? 'bg-indigo-600 text-white shadow-md' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                        最適化提案
                    </button>
                    <button onClick={() => setShowHistory(true)} className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-all flex items-center gap-1 ${showHistory ? 'bg-indigo-600 text-white shadow-md' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                        <History className="w-4 h-4" /> 変更履歴
                    </button>
                </div>
                {/* 🧹 2026-09-07: 「品目コード / 集計」だけの帯(本番実測 59px・中身34%)は、専用の箱をやめてこの見出しの箱の中へ合体した(決まり1・3)。押す物・文言・順番はそのまま。
                    🧹 2026-09-08 P3: 品目コードを選ぶ前は この行が 中身36%/35px(右に 531px の空き)だった。
                    見出し・出力の札と **同じ1行の中へ** 入れ、w-full をやめた(決まり1・3「1つの物のために行を作らない」)。
                    ⚠ w-full を戻さない(戻すと また専用の1行になる。見張り: ui-density-parts-bands.test.mjs PB8)。 */}
                {!showHistory && (
                    <div data-band="optimize-filter" className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-500">品目コード</span>
                        <select value={targetValue} onChange={e => { setTargetValue(e.target.value); setFocusStepKey(null); }} className="border border-indigo-300 rounded px-3 py-1.5 font-bold text-indigo-800 outline-none focus:border-indigo-500 min-w-[170px]">
                            <option value="">品目コードを選択...</option>
                            {availableModels.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                        <span className="text-xs font-bold text-slate-500 ml-1">集計</span>
                        <select value={period} onChange={e => setPeriod(e.target.value)} className="border rounded px-2 py-1.5 text-sm font-bold text-slate-700 bg-slate-50 outline-none">
                            <option value="1m">過去1ヶ月</option>
                            <option value="3m">過去3ヶ月</option>
                            <option value="6m">過去6ヶ月</option>
                            <option value="all">全期間</option>
                            <option value="custom">期間指定</option>
                        </select>
                        {period === 'custom' && (
                            <div className="flex items-center gap-1 bg-slate-50 p-1 rounded border">
                                <input type="date" value={customStartDate} onChange={e => setCustomStartDate(e.target.value)} className="bg-transparent text-xs font-bold text-slate-700 outline-none" />
                                <span className="text-slate-400 text-xs">~</span>
                                <input type="date" value={customEndDate} onChange={e => setCustomEndDate(e.target.value)} className="bg-transparent text-xs font-bold text-slate-700 outline-none" />
                            </div>
                        )}
                        {targetValue && insightsData.length > 0 && (
                            <>
                                <span className="text-xs text-slate-600 bg-slate-100 rounded px-2 py-1 whitespace-nowrap">工程<b>{insightsData.length}</b>件 / 有効データ計<b>{insightsData.reduce((s,d)=>s+d.stats.validCount,0)}</b>件で判断</span>
                                <div className="ml-auto flex items-center gap-1.5">
                                    <span className="text-xs font-bold text-slate-600 whitespace-nowrap">全工程に一括:</span>
                                    <select value={bulkStrategy} onChange={(e) => setBulkStrategy(e.target.value)} className="border rounded px-2 py-1.5 text-xs font-bold bg-slate-50">
                                        <option value="standard">標準バランス型</option>
                                        <option value="aggressive">効率追求型</option>
                                        <option value="conservative">余裕確保型</option>
                                    </select>
                                    <button onClick={applyAllSuggestedTargets} className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded font-bold shadow flex items-center gap-1 text-sm whitespace-nowrap"><Bot className="w-4 h-4" /> 適用</button>
                                </div>
                            </>
                        )}
                    </div>
                )}
              </div>
            </div>

            {!showHistory ? (
                <>
                    {/* === 【E】乖離アラート: 目標と実績がズレた工程を全品目コードから検出 (既定は折りたたみ) === */}
                    {driftAlerts.length > 0 && (
                        <div className="bg-gradient-to-r from-rose-50 to-amber-50 border border-rose-300 rounded-xl shrink-0">
                            <button onClick={() => setAlertsOpen(o => !o)} className="w-full flex items-center gap-2 px-3 py-2 text-left">
                                <AlertOctagon className="w-5 h-5 text-rose-600 shrink-0"/>
                                <span className="font-black text-rose-900 text-sm">⚠ 目標時間の乖離アラート ({driftAlerts.length}件)</span>
                                <span className="text-xs text-rose-700 hidden md:inline">— 目標と実績が±30%以上ズレ。「開く」で該当工程へジャンプ</span>
                                <span className="ml-auto text-xs font-bold text-rose-600 shrink-0">{alertsOpen ? '▲ 閉じる' : '▼ 一覧を開く'}</span>
                            </button>
                            {alertsOpen && (
                            <div className="max-h-52 overflow-y-auto space-y-1 px-3 pb-3">
                                <div className="flex flex-wrap items-center gap-1 pt-1" data-drift-sort={driftSortMode}>
                                    <span className="fi-tap-text text-slate-500">並べ方:</span>
                                    {[['impact', '今の仕事への影響順'], ['ratio', '外れの割合順']].map(([k, label]) => (
                                      <button key={k} type="button" onClick={() => setDriftSortMode(k)}
                                        className={`min-h-11 px-3 rounded-lg fi-tap-text font-bold border ${driftSortMode === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
                                        title={k === 'impact' ? '(実績−目標)×未完了ロットに残っている台数 の大きい順' : '目標からの外れ(%)の大きい順'}>{label}</button>
                                    ))}
                                    <span className="fi-tap-text text-slate-500 basis-full">影響＝(実績−目標)×残りの台数＝このまま目標で計画すると足りなくなる時間(赤＝足りない／青＝余る)。</span>
                                </div>
                                {driftRows.slice(0, 30).map((a, i) => (
                                    <div key={i} className="bg-white border border-rose-200 rounded px-2 py-1.5 flex items-center gap-2 text-xs" data-drift-row={a.remainUnits}>
                                        <span className={`text-xs font-black px-1.5 py-0.5 rounded shrink-0 ${a.direction === 'over' ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'}`}>
                                            {a.direction === 'over' ? `${Math.round((a.ratio-1)*100)}% 超過` : `${Math.round((1-a.ratio)*100)}% 短縮`}
                                        </span>
                                        <span className={`font-mono font-black shrink-0 w-24 text-right ${a.remainUnits ? (a.impactSec >= 0 ? 'text-rose-700' : 'text-blue-700') : 'text-slate-300'}`} title={`(実績${mmss(a.mean)}−目標${mmss(a.target)})×残り${a.remainUnits}台`}>{a.remainUnits ? `${a.impactSec >= 0 ? '+' : '−'}${mmss(a.impactSec)}` : '残り0台'}</span>
                                        <span className="font-bold text-slate-700 shrink-0">{a.model}</span>
                                        <span className="text-slate-500 truncate">/ {a.title}</span>
                                        <span className="ml-auto font-mono text-slate-600 shrink-0">目標{mmss(a.target)}→実績{mmss(a.mean)}{a.remainUnits ? ` ・残り${a.remainUnits}台/${a.remainLots}ロット` : ''}</span>
                                        <span className="text-xs text-slate-400 shrink-0">n={a.n}{a.calibrated ? ' ✓' : ''}</span>
                                        <button
                                            onClick={() => { setTargetValue(a.model); setFocusStepKey(a.stepKey); }}
                                            className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-0.5 rounded font-bold shrink-0"
                                            title="この品目コード・工程の最適化提案へジャンプ"
                                        >開く ▸</button>
                                    </div>
                                ))}
                                {driftAlerts.length > 30 && <div className="text-xs text-rose-500 mt-1 text-center">他 {driftAlerts.length - 30} 件</div>}
                            </div>
                            )}
                        </div>
                    )}

                    {/* 🧹 2026-09-07: ここに在った「品目コード ・ 集計」の帯は、上の見出しの箱の中へ移した。中身は1つも減っていない。 */}

                    {calibrationPreview && (
                        <div className="mb-3 bg-white border rounded-xl p-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                            <span className="font-bold text-slate-600">この品目コードの達成率プレビュー<span className="fi-tap-text text-slate-400 font-normal">（全期間・標本{calibrationPreview.n}件・Σ目標÷Σ実績）</span>:</span>
                            <span>いま <b className="font-mono text-lg">{calibrationPreview.before ?? '—'}%</b></span>
                            <span>→ 標準(平均)を全部押すと <b className="font-mono text-lg text-blue-700">{calibrationPreview.mean ?? '—'}%</b></span>
                            <span>→ チャンピオンを全部押すと <b className="font-mono text-lg text-rose-700">{calibrationPreview.champ ?? '—'}%</b></span>
                            <span className="fi-tap-text text-slate-400 leading-tight basis-full">⚠ チャンピオン基準は「全員がいちばん速い人の速さ」なので、100%を切るのが正常です。ものさし(目標)は平均基準にして、チャンピオンとの差は伸びしろとして見るのが安全です。</span>
                        </div>
                    )}

                    {targetValue ? (
                        <div className="flex-1 overflow-y-auto min-h-0 space-y-4 pr-2">
                            {insightsData.map((data, idx) => (
                                <div key={idx} ref={el => { if (el) cardRefs.current[data.key] = el; }} className={`bg-white border rounded-xl shadow-sm overflow-hidden flex flex-col md:flex-row transition-all ${focusStepKey === data.key ? 'ring-4 ring-indigo-400 border-indigo-400' : ''}`}>
                                    <div className="p-4 border-b md:border-b-0 md:border-r bg-slate-50 md:w-1/3 flex flex-col justify-center">
                                        <div className="text-xs font-bold text-slate-400 mb-1">{data.category}</div>
                                        <div className="font-bold text-lg text-slate-800 mb-3">{data.title}</div>

                                        <div className="flex justify-between items-center text-sm bg-white border p-2 rounded mb-2">
                                            <span className="text-slate-500 font-bold">現在の設定目標:</span>
                                            <span className="font-mono font-black text-slate-800 text-lg">{data.currentTarget}秒</span>
                                        </div>

                                        <div className="text-xs font-bold text-indigo-600 mb-1 flex items-center gap-1"><Zap className="w-3 h-3" /> 状況に応じた推奨目標</div>
                                        {data.strategiesSimilar && (
                                            <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-1 mb-1.5 leading-tight">
                                                ※ データが少ない/ばらつきが小さいため、3案の差がほぼありません（バグではありません）。データが貯まると差が出ます。
                                            </div>
                                        )}
                                        <div className="grid grid-cols-1 gap-2">
                                            {data.strategies.map(strat => (
                                                <div key={strat.id} className={`p-2 rounded border flex flex-col justify-between transition-colors ${strat.color}`}>
                                                    <div className="flex justify-between items-start">
                                                        <div>
                                                            <div className="text-xs font-bold mb-0.5">{strat.name}</div>
                                                            <div className="text-xs opacity-80 leading-tight pr-2">{strat.desc}</div>
                                                        </div>
                                                        <div className="font-mono font-black text-lg shrink-0">{strat.value}s</div>
                                                    </div>
                                                    {data.currentTarget !== strat.value && (
                                                        <button
                                                            onClick={() => applySuggestedTarget(data.key, strat, data)}
                                                            className="w-full mt-2 py-1 bg-white/60 hover:bg-white border border-current/20 rounded text-xs font-bold transition-colors shadow-sm"
                                                        >
                                                            この目標を採用する
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                        {data.champion && (data.champion.suspicious > 0 || data.champion.aiOnly > 0 || data.champion.fellBack) && (
                                            <div className="mt-1.5 fi-tap-text text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-1 leading-tight">
                                                {data.champion.fellBack
                                                    ? '⚠ 信頼できる記録が残らず、チャンピオンは生の最速に落ちています(疑わしい可能性があります)'
                                                    : `疑わしく速い記録 ${data.champion.suspicious}件${data.champion.aiOnly ? `・AI自動完了 ${data.champion.aiOnly}件` : ''} はチャンピオンの元にしていません(この工程の中央値${data.champion.median}秒の20%未満)`}
                                            </div>
                                        )}
                                    </div>

                                    <div className="p-4 flex-1 flex flex-col">
                                        <div className="flex justify-between items-center mb-2">
                                            <h4 className="text-sm font-bold text-slate-600 flex items-center gap-1"><Activity className="w-4 h-4" /> 統計エビデンス</h4>
                                            <div className="flex items-center gap-2">
                                                {/* 【C】信頼度バッジ */}
                                                <span className={`text-xs font-black px-2 py-0.5 rounded-full ${data.confidence === 'high' ? 'bg-emerald-100 text-emerald-700' : data.confidence === 'mid' ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-500'}`}
                                                  title={`信頼度: 標本${data.stats.validCount}件・変動係数${(data.cv*100).toFixed(0)}%。${data.confidence === 'high' ? 'データ十分・安定 → 較正値を信頼できます' : data.confidence === 'mid' ? '標本やや少 or ばらつき有 → 参考程度に' : 'データ不足 → 手動目標の維持を推奨'}`}>
                                                  信頼度 {data.confidenceLabel}
                                                </span>
                                                <span className="text-xs text-slate-400">有効: {data.stats.validCount}件</span>
                                            </div>
                                        </div>

                                        <div className="mb-4 bg-slate-100 rounded-full h-8 relative flex items-center px-2 shadow-inner overflow-hidden border border-slate-200">
                                            <span className="absolute left-2 text-xs text-slate-400">{data.stats.min}s (最速)</span>
                                            <span className="absolute right-2 text-xs text-slate-400">{data.stats.max}s (最遅)</span>
                                            <div className="absolute top-0 bottom-0 w-0.5 bg-blue-500" style={{ left: '50%', transform: 'translateX(-50%)' }}></div>
                                            <div className="absolute top-1 -mt-5 bg-blue-600 text-white text-xs px-1.5 rounded font-bold" style={{ left: '50%', transform: 'translateX(-50%)' }}>
                                                平均 {data.stats.mean}s
                                            </div>
                                            <div className="absolute h-2 bg-blue-400/40 rounded-full" style={{ left: '25%', right: '25%', top: '50%', transform: 'translateY(-50%)' }}></div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-2 mb-4 text-center">
                                            <div className="bg-slate-50 p-2 rounded border">
                                                <div className="text-xs text-slate-500 font-bold mb-0.5">平均値</div>
                                                <div className="font-mono text-sm font-bold">{data.stats.mean}秒</div>
                                            </div>
                                            <div className="bg-slate-50 p-2 rounded border">
                                                <div className="text-xs text-slate-500 font-bold mb-0.5">中央値</div>
                                                <div className="font-mono text-sm font-bold">{data.stats.median}秒</div>
                                            </div>
                                            <div className="bg-slate-50 p-2 rounded border">
                                                <div className="text-xs text-slate-500 font-bold mb-0.5">バラつき(標準偏差)</div>
                                                <div className="font-mono text-sm font-bold">{'\u00B1'}{data.stats.stdDev}秒</div>
                                            </div>
                                        </div>

                                        {data.insights.length > 0 && (
                                            <div className="mt-auto space-y-1.5">
                                                <div className="text-xs font-bold text-slate-500 mb-1">自動インサイト:</div>
                                                {data.insights.map((insight, i) => {
                                                    let colors = 'bg-slate-50 text-slate-700 border-slate-200';
                                                    let Icon = AlertCircle;
                                                    if (insight.type === 'warning') { colors = 'bg-amber-50 text-amber-800 border-amber-200'; Icon = AlertTriangle; }
                                                    if (insight.type === 'danger') { colors = 'bg-rose-50 text-rose-800 border-rose-200'; Icon = AlertOctagon; }
                                                    if (insight.type === 'info') { colors = 'bg-blue-50 text-blue-800 border-blue-200'; Icon = HelpCircle; }
                                                    if (insight.type === 'success') { colors = 'bg-emerald-50 text-emerald-800 border-emerald-200'; Icon = TrendingUp; }
                                                    return (
                                                        <div key={i} className={`flex gap-2 p-2 rounded border text-xs font-bold ${colors}`}>
                                                            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                                                            <span>{insight.text}</span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}
                            {insightsData.length === 0 && (
                                <div className="text-center py-10 bg-white rounded-xl border border-slate-200 text-slate-400">
                                    指定された期間の完了実績データが不足しているため、分析できません。
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-xl bg-slate-50/50 text-slate-400 font-bold p-6">
                            <Target className="w-12 h-12 mb-3 opacity-20" />
                            <p>上部のメニューから分析対象の「品目コード」を選択してください。</p>
                            <p className="text-xs mt-2 font-normal text-slate-500">十分な完了実績がある品目コードほど、正確なエビデンスと提案が生成されます。</p>
                        </div>
                    )}
                </>
            ) : (
                <TargetTimeHistoryPanel history={targetTimeHistory || []} />
            )}
        </div>
    );
};

export { ProcessInsightsTab };
