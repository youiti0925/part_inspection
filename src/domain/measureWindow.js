// 目的: 「作業画面・分析・連絡・月報 → 目標時間と測定の窓」 工程の目標時間の決め方・統計に使う作業の選び方・ロット群の測定窓の集計
// 入力: step・model・customTargetTimes・modelGroups・lots と窓の条件
// 出力: 目標時間(秒)・統計に使うかの判定・窓の中の測定値
// 呼ぶ人: src/App.jsx(作業画面・分析・連絡・月報など 約 20 画面)
// 触る外の物: なし(純粋な計算)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { lotOnceKeysOf } from './lotOnce.js';

// === 時間ソース一本化 (2026-05-31) ===
// 「工程改善・目標時間最適化」タブが算出した較正値 (settings.customTargetTimes) を
// 実際の目標時間として使うための単一ヘルパー。
// 優先順位: 品目別較正値 (customTargetTimes[model_品目コード][category_title]) > step.targetTime (テンプレ既定)
//
// キー形式 (ProcessInsightsTab と一致させる):
//   savedKey = `model_${model}`
//   stepKey  = `${step.category || ''}_${step.title}`
const targetTimeStepKey = (step) => `${step?.category || ''}_${step?.title || ''}`;

const getEffectiveTargetTime = (step, model, customTargetTimes, modelGroups = null) => {
  if (!step) return 0;
  const fallback = step.targetTime || 0;
  if (!model || !customTargetTimes) return fallback;
  const sk = targetTimeStepKey(step);
  const own = customTargetTimes[`model_${model}`]?.[sk];
  if (typeof own === 'number' && own > 0) return own;
  // 品目グループ: 自品目コードに較正値が無ければ同グループ品目コードの値を引き継ぐ(目標時間のデータ共有)
  if (modelGroups && Array.isArray(modelGroups)) {
    const g = modelGroups.find(gr => Array.isArray(gr?.models) && gr.models.includes(model));
    if (g) for (const sm of g.models) {
      if (sm === model) continue;
      const v = customTargetTimes[`model_${sm}`]?.[sk];
      if (typeof v === 'number' && v > 0) return v;
    }
  }
  return fallback;
};

// === 改善PDCA: 効果測定エンジン (純関数) ===
// 指定の品目×工程×期間窓で、時間統計(平均/中央値/σ/CV/最小最大)・達成率・不具合件数を出す。
// 窓は「タスク完了時刻(endTime優先, 無ければロット完了/更新時刻)」で切る (updatedAtは作業中ロットで揺れるため標本の時刻には使わない)。
const toMsAny = (raw) => {
  if (raw == null) return null;
  if (typeof raw === 'number') return raw;
  if (raw.seconds) return raw.seconds * 1000 + Math.floor((raw.nanoseconds || 0) / 1e6);
  const t = new Date(raw).getTime();
  return isNaN(t) ? null : t;
};

// 統計(目標時間の提案・乖離アラート・達成率)に入れる台か。抜取スキップ(0秒扱い)と教育中を外す(製品 App.jsx と同じ1行)。
const isStatTask = (t) => !!t && !t.samplingSkipped && t.trainee !== true;

// 🎓 E32 ものさし用: 較正済みの秒とテンプレ既定値の秒を分けて返す(製品 getCalibratedTargetTime と同じ中身=既定値へ落ちない版)。
const getCalibratedTargetTime = (step, model, customTargetTimes, modelGroups = null) => {
  if (!step || !model || !customTargetTimes) return 0;
  const sk = targetTimeStepKey(step);
  const own = customTargetTimes[`model_${model}`]?.[sk];
  if (typeof own === 'number' && own > 0) return own;
  if (Array.isArray(modelGroups)) {
    const g = modelGroups.find(gr => Array.isArray(gr?.models) && gr.models.includes(model));
    if (g) for (const sm of g.models) {
      if (sm === model) continue;
      const v = customTargetTimes[`model_${sm}`]?.[sk];
      if (typeof v === 'number' && v > 0) return v;
    }
  }
  return 0;
};

const traineeTargetSecOf = (step, model, customTargetTimes, modelGroups = null) => ({
  sec: getCalibratedTargetTime(step, model, customTargetTimes, modelGroups),
  templateSec: step?.targetTime || 0,
});

// PDCA_MIN_N / PDCA_THRESHOLD_PCT / PDCA_STALE_DAYS は src/domain/goal/verdictEngine.js へ(製品と同じ・import済)
// traineeMode: 'exclude'(既定=ものさし) / 'only'(教育の伸び画面) / 'all'(教育中も込みで見たい時)
const statTaskFilterOf = (traineeMode = 'exclude') => {
  if (traineeMode === 'only') return (t) => !!t && !t.samplingSkipped && t.trainee === true;
  if (traineeMode === 'all') return (t) => !!t && !t.samplingSkipped;
  return isStatTask;
};

// workerName: 指定するとその人の記録だけで時間統計を出す (🎓伸び画面の月別推移で使う)。
//   ⚠既定は null = 今までどおり全員。不具合件数(defectCount)は作業者を持たないので絞らない。
const measureWindow = (lots, { model, stepKey, templateId, customTargetTimes = {}, modelGroups = [], startMs = 0, endMs = Infinity, traineeMode = 'exclude', workerName = null } = {}) => {
  const statOk = statTaskFilterOf(traineeMode);
  const samples = []; // {d, tgt}
  // 🎓「速さ(中央値)」と「回数」は別の母集団で数える (あら探し#3)。
  //   中央値は教育中を外す(ものさしなので)が、**回数は実際にやった全部**でなければならない。
  //   n(=教育中を外した件数)を年間回数の分子に使うと、新人が入った工程ほど年間人件費・削減見込(円)が
  //   目減りする = 改善を何もしていないのに「新人を入れた/外した」だけで金額と順位が動く。
  let execCountAll = 0;
  let defectCount = 0, unitsSeen = 0, lotsSeen = 0;
  const titlePart = stepKey ? (stepKey.includes('_') ? stepKey.slice(stepKey.indexOf('_') + 1) : stepKey) : null;
  (lots || []).forEach(l => {
    if (!l) return;
    if (model && l.model !== model) return;
    // テンプレ指定時はそのテンプレのロットだけに絞る (同名工程でも検査の種類が違えば別作業=混ぜると中央値が嘘になる)
    if (templateId && l.templateId !== templateId) return;
    // 不具合件数: 不具合自身の timestamp で窓を切る。完了/作業中に関係なく数える
    // (defectStatsと対称=saveDataがupdatedAtを更新する作業中ロットの不具合を落とさない。完了ゲートより前で数える)
    (l.interruptions || []).filter(i => i.type === 'defect').forEach(dft => {
      const ms = toMsAny(dft.timestamp);
      if (ms == null || ms < startMs || ms > endMs) return;
      if (titlePart && (dft.stepInfo?.title || '') !== titlePart) return;
      defectCount++;
    });
    // 時間統計の標本は完了ロットのみ (作業中の途中durationを混ぜない)
    if (l.status !== 'completed' && l.location !== 'completed') return;
    const lotMs = toMsAny(l.completedAt) || toMsAny(l.updatedAt);
    let lotHasStep = !stepKey; // 検査機会(unitsSeen)の分母: この窓・このフィルタに該当するロットの台数
    (l.steps || []).forEach((step, idx) => {
      if (stepKey && targetTimeStepKey(step) !== stepKey) return;
      lotHasStep = true;
      const effTarget = getEffectiveTargetTime(step, l.model, customTargetTimes, modelGroups);
      const keys = step.lotOnce
        ? lotOnceKeysOf(l.tasks || {}, step)
        : Array.from({ length: l.quantity || 1 }, (_, i) => ((l.tasks || {})[`${step.id}-${i}`] !== undefined ? `${step.id}-${i}` : `${idx}-${i}`));
      keys.forEach(k => {
        const t = (l.tasks || {})[k];
        if (!t) return;
        if (t.status !== 'completed' && t.status !== 'ng') return;
        if (t.samplingSkipped) return; // 抜取でスキップした台は実際に作業していない(回数にも入れない)
        if (workerName && (t.workerName || '') !== workerName) return; // 指定があればその人の記録だけ
        const d = t.duration || 0; if (d <= 0) return;
        const ms = toMsAny(t.endTime) || lotMs;
        if (ms == null || ms < startMs || ms > endMs) return;
        execCountAll++;                 // 🎓回数は教育中も込みで数える(実際にやった回数)
        if (!statOk(t)) return; // 🎓教育中は「ものさし(速さ)」から外す
        samples.push({ d, tgt: effTarget });
      });
    });
    // 検査機会: 窓内に完了した該当ロットの台数(抜取でスキップした台も分母に入る=実施率の分母)
    if (lotHasStep && lotMs != null && lotMs >= startMs && lotMs <= endMs) { lotsSeen++; unitsSeen += (l.quantity || 1); }
  });
  const ds = samples.map(x => x.d).sort((a, b) => a - b);
  const n = ds.length;
  const sum = ds.reduce((a, b) => a + b, 0);
  const mean = n ? sum / n : 0;
  const median = n ? (n % 2 ? ds[(n - 1) / 2] : (ds[n / 2 - 1] + ds[n / 2]) / 2) : 0;
  const variance = n ? ds.reduce((a, b) => a + (b - mean) ** 2, 0) / n : 0;
  const sigma = Math.sqrt(variance);
  const sumTgt = samples.reduce((a, x) => a + (x.tgt || 0), 0);
  const within = samples.filter(x => x.tgt > 0 && x.d <= x.tgt).length;
  return {
    n, mean: Math.round(mean), median: Math.round(median), sigma: Math.round(sigma),
    cv: mean > 0 ? Math.round((sigma / mean) * 1000) / 1000 : 0,
    min: n ? ds[0] : 0, max: n ? ds[n - 1] : 0,
    achievementRate: sum > 0 && sumTgt > 0 ? Math.round((sumTgt / sum) * 1000) / 10 : null,
    within, sumTgt, sumAct: sum, defectCount, unitsSeen, lotsSeen, execCountAll,
    avgTarget: n ? Math.round(sumTgt / n) : 0, // 1台(1回)あたりの実効目標秒 (儲けどころの短縮余地算出に使う)
    startMs, endMs, days: (isFinite(endMs) && startMs > 0) ? Math.max(1, (endMs - startMs) / 86400000) : null,
  };
};

export { targetTimeStepKey, getEffectiveTargetTime, toMsAny, isStatTask, getCalibratedTargetTime, traineeTargetSecOf, measureWindow };
