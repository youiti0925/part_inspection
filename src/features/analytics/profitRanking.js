// 目的: 「分析 → 儲けどころ・重点工程の計算」 型式×工程の年間人件費と削減見込(profitRanking)・工程をまたぐランキング(crossStepRanking)・改善スコアボード(improvementScoreboard)・重点工程の詳細(profitDetail)・型式と工程の数え上げ(enumerateModelSteps・enumerateModelTplSteps)
// 入力: ロットの配列・設定(目標時間・型式グループ・時給)・期間と年間台数などのオプション
// 出力: ランキングの行・スコアボード・詳細の行(どれも純関数の返り値。画面が描く)
// 呼ぶ人: src/features/analytics/ImprovementCardsPanel.jsx・ProfitDetailModal.jsx・src/App.jsx(今週のブリーフ・目標の集計)
// 触る外の物: なし(計算だけ。自動工程の判定は platform/stepMasterIndex.js の isAutoStep を呼ぶので domain ではなくこの機能フォルダに置く)
// 確かめ方: npm test・node scripts/verify-move-proof.mjs --only src/features/analytics/profitRanking.js
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { pdcaWindowDays, PDCA_THRESHOLD_PCT } from '../../domain/goal/verdictEngine.js';
import { annualOccurrencesOf, laborSecOf, machineSecOf } from '../../domain/goal/occurrence.js';
import { lotOnceKeysOf } from '../../domain/lotOnce.js';
import { measureWindow, targetTimeStepKey, getEffectiveTargetTime, toMsAny } from '../../domain/measureWindow.js';
import { modelGroupsOf } from '../../domain/modelGroups.js';
import { medianOf } from '../../domain/pdcaFormat.js';
import { isAutoStep } from '../../platform/stepMasterIndex.js';

// 儲けどころランキング: 品目コード×工程ごとに「年間台数 × 実績中央値 × 時給」で年間人件費・年間削減見込(円)を出す純関数。
// reductionPerUnit = max(0, 実績中央値 − 目標)。年間台数は窓内標本を365日換算。低頻度(年lowFreq台未満)は flag。
const profitRanking = (lots, settings, { startMs = 0, endMs = Infinity, ratePerHour = 0, lowFreq = 10, annualUnitsByModel = null, byTemplate = false, templates = null, autoLaborPct = 100 } = {}) => {
  const customTargetTimes = settings?.customTargetTimes || {};
  const modelGroups = modelGroupsOf(settings);
  const rate = ratePerHour || settings?.laborCostPerHour || 0;
  const tplNameOf = (id) => (id && (templates || []).find(t => t.id === id)?.name) || '';
  const rows = [];
  // byTemplate: 集計単位を「品目コード×テンプレ×工程」に分ける。同じ品目コードでも検査の種類(テンプレ)が違えば
  //   同名工程の中身は別作業(実測: RTT-311,ZD 傾斜分割測定はテンプレ間で中央値8.2倍差) — 混ぜると中央値も目標乖離も嘘になる。
  const pre = [];
  const items = byTemplate ? enumerateModelTplSteps(lots) : enumerateModelSteps(lots);
  items.forEach(ms => {
    const stat = measureWindow(lots, { model: ms.model, stepKey: ms.stepKey, templateId: byTemplate ? ms.templateId : undefined, customTargetTimes, modelGroups, startMs, endMs });
    if (stat.n < 1) return;
    pre.push({ ms, stat });
  });
  // 登録年間台数(品目コード単位)の扱い(仕様4.3): 台数をそのまま回数にしない。
  //   年間実施回数 = 登録台数 × 窓内実施率(実施回数÷対象台数)。抜取1/10なら1/10回、ロット1回工程はロット回数になる。
  //   テンプレ分割時は同じ品目コード×工程の全テンプレ行の対象台数合計で割る=二重計上の物理的防止。
  const unitsByModelStep = {};
  if (byTemplate) pre.forEach(p => { const k = `${p.ms.model}||${p.ms.stepKey}`; unitsByModelStep[k] = (unitsByModelStep[k] || 0) + (p.stat.unitsSeen || 0); });
  pre.forEach(({ ms, stat }) => {
    const days = pdcaWindowDays(stat) || 365;
    // 🎓回数は「実際にやった全部」で数える (あら探し#3)。
    //   ⚠stat.n は教育中を除いた**速さの標本数**。分子だけ教育中を落として分母(unitsSeen=全台)と割ると、
    //     実施率が新人比率のぶん下がり、年間人件費も削減見込(円)も丸ごと過少になる
    //     (例: 100台中40台を新人 → 実施率0.6 → 年間1200台なら 720回として計算 = 4割の取りこぼし)。
    //     改善は新人がやる回にも効くので、掛ける回数は全実施回数が正しい。
    const execAll = Number.isFinite(stat.execCountAll) ? stat.execCountAll : stat.n;
    const measuredAnnual = Math.round(execAll * (365 / days)); // 実測回数の年換算(未登録時の既定・回数ベースなので工程タイプに依らず正しい)
    const inputAnnual = annualUnitsByModel ? annualUnitsByModel[ms.model] : null;
    const useActual = typeof inputAnnual === 'number' && inputAnnual > 0;
    const windowUnits = byTemplate ? (unitsByModelStep[`${ms.model}||${ms.stepKey}`] || 0) : (stat.unitsSeen || 0);
    const { occ, source: occSource } = annualOccurrencesOf({ useActual, inputAnnualUnits: inputAnnual || 0, windowExecs: execAll, windowUnits, measuredAnnualExecs: measuredAnnual });
    const annualUnits = occ; // フィールド名は互換のため維持(意味は「年間実施回数」)
    const annualUnitsSource = occSource;
    const median = stat.median || 0;
    const target = stat.avgTarget || 0;
    const reductionPerUnit = target > 0 ? Math.max(0, median - target) : 0; // 目標未設定は削減見込0(過大評価しない)
    // 🤖自動運転の分離: 自動工程は拘束率(autoLaborPct%)分だけ人件費、全時間は機械時間として別集計(混ぜない)。
    const workKind = ms.auto ? 'auto' : 'manual';
    const costSecRaw = annualUnits * median, saveSecRaw = annualUnits * reductionPerUnit;
    const annualCostSec = Math.round(laborSecOf({ workKind, sec: costSecRaw, autoLaborPct }));
    const annualSaveSec = Math.round(laborSecOf({ workKind, sec: saveSecRaw, autoLaborPct }));
    const machineCostSec = Math.round(machineSecOf({ workKind, sec: costSecRaw }));
    const machineSaveSec = Math.round(machineSecOf({ workKind, sec: saveSecRaw }));
    rows.push({
      ...ms, templateId: ms.templateId || '', templateName: tplNameOf(ms.templateId),
      // ⚠画面に式を出すために、年換算の**実際の分子**(execAll)と窓の日数を行に持たせる (2026-08-09 是正)。
      //   n は「速さの標本数(教育中を除く)」で年換算の分子ではない。画面に n を式として書くと
      //   読んだ人が電卓を叩いても合わない = 金額を出す画面の「出どころと実数の式を必ず添える」に反する。
      n: stat.n, execAll, traineeN: Math.max(0, execAll - (stat.n || 0)), windowDays: Math.round(days * 10) / 10,
      annualUnits, measuredAnnual, annualUnitsSource, median, target, sigma: stat.sigma, cv: stat.cv,
      reductionPerUnit, workKind, annualCostSec, annualSaveSec, machineCostSec, machineSaveSec,
      annualCostYen: Math.round(annualCostSec / 3600 * rate), annualSaveYen: Math.round(annualSaveSec / 3600 * rate),
      hasTarget: target > 0, lowFreq: annualUnits < lowFreq,
    });
  });
  // 削減見込(¥)優先、同値や時給未設定なら年間コスト(=工数の山=割合が多い所)でソート
  rows.sort((a, b) => (b.annualSaveYen - a.annualSaveYen) || (b.annualCostSec - a.annualCostSec));
  const useYen = rate > 0;
  // 累積%(年間人件費=コスト集中のパレート)
  const totalCost = rows.reduce((s, r) => s + r.annualCostSec, 0) || 1;
  let cum = 0;
  rows.forEach(r => { cum += r.annualCostSec; r.cumPct = Math.round(cum / totalCost * 100); });
  return {
    rows, rate, useYen,
    totalSaveYen: rows.reduce((s, r) => s + r.annualSaveYen, 0),
    totalSaveSec: rows.reduce((s, r) => s + r.annualSaveSec, 0),
    totalCostYen: rows.reduce((s, r) => s + r.annualCostYen, 0),
    totalCostSec: totalCost,
    // 🤖機械時間(設備能力・納期効果): 人件費とは別枠で報告する(混ぜない)
    totalMachineSec: rows.reduce((s, r) => s + (r.machineCostSec || 0), 0),
    totalMachineSaveSec: rows.reduce((s, r) => s + (r.machineSaveSec || 0), 0),
    autoLaborPct,
  };
};

// 共通工程 横断改善: profitRanking の「品目コード×工程」行を、工程タイトルで品目コード横断にまとめ直す純関数。
//   「この工程は何品目コードに共通か」「全品目コード合計で年いくらかかっているか」と、3つの改善余地を出す:
//   ① 最速の品目コードに揃える(実証済み=現に一番速い品目コードの中央値まで全品目コードを揃えたら) ② ◯%短縮の仮定(レイアウト改善等の大改善)
//   ③ 目標まで詰める(堅実な下限)。狙い=共通ポイントを1つ直すと全品目コードに効く=大きい、を可視化する。
const crossStepRanking = (lots, settings, { startMs = 0, endMs = Infinity, ratePerHour = 0, reductionPct = 0.5, annualUnitsByModel = null, byTemplate = false, templates = null, autoLaborPct = 100 } = {}) => {
  const base = profitRanking(lots, settings, { startMs, endMs, ratePerHour, lowFreq: 0, annualUnitsByModel, byTemplate, templates, autoLaborPct });
  const rate = base.rate;
  const groups = {};
  base.rows.forEach(r => {
    // 工程タイトル(category_title の title 部分)でまとめる。profitDetail の品目コード横断比較と同じ粒度。
    const title = r.stepTitle || (r.stepKey && r.stepKey.includes('_') ? r.stepKey.slice(r.stepKey.indexOf('_') + 1) : r.stepKey) || '(不明)';
    (groups[title] = groups[title] || { title, rows: [] }).rows.push(r);
  });
  const out = Object.values(groups).map(g => {
    const rows = g.rows.slice().sort((a, b) => a.median - b.median); // 速い順(先頭=最速品目コード)
    const modelCount = new Set(rows.map(r => r.model)).size; // byTemplate時は同品目コードが複数行になるためユニーク品目コード数で数える
    const actualModels = rows.filter(r => r.annualUnitsSource === 'actual').length; // 実際の年間台数を入力済の品目コード数
    const annualUnits = rows.reduce((s, r) => s + r.annualUnits, 0);
    const annualCostSec = rows.reduce((s, r) => s + r.annualCostSec, 0);
    const annualCostYen = rows.reduce((s, r) => s + r.annualCostYen, 0);
    // ① 最速の品目コードに揃える: 一番速い品目コードの中央値まで、それより遅い品目コードを全部揃えたら浮く分
    const fastest = rows.reduce((m, r) => (r.median < m ? r.median : m), Infinity);
    const fastestModel = (rows.find(r => r.median === fastest) || {}).model || '';
    const slowest = rows.reduce((m, r) => (r.median > m ? r.median : m), 0);
    const saveToFastestSec = rows.reduce((s, r) => s + r.annualUnits * Math.max(0, r.median - fastest), 0);
    // ② ◯%短縮の仮定: 全品目コード合計時間 × 短縮率
    const saveByPctSec = Math.round(annualCostSec * reductionPct);
    // ③ 目標まで: 各品目コードの目標までの削減見込(profitRanking が算出済)の合計。目標未設定品目コードは0。
    const saveToTargetSec = rows.reduce((s, r) => s + r.annualSaveSec, 0);
    const hasTargetAny = rows.some(r => r.hasTarget);
    const yenOf = (sec) => (rate > 0 ? Math.round(sec / 3600 * rate) : 0);
    return {
      title: g.title, modelCount, actualModels, models: rows, annualUnits, annualCostSec, annualCostYen,
      fastest: isFinite(fastest) ? fastest : 0, fastestModel, slowest,
      saveToFastestSec, saveToFastestYen: yenOf(saveToFastestSec),
      saveByPctSec, saveByPctYen: yenOf(saveByPctSec),
      saveToTargetSec, saveToTargetYen: yenOf(saveToTargetSec), hasTargetAny,
    };
  });
  // 全品目コード合計の年間コスト(=工数の山)が大きい順 = 横断で直すと効果が大きい順
  out.sort((a, b) => b.annualCostSec - a.annualCostSec);
  return { groups: out, rate, reductionPct };
};

// 改善スコアボード(SQDC型の見える化): 重点工程の「今月 vs 先月」の中央値トレンド(速/横/遅)と、
//   今月 実際に浮いた時間/¥ を出す純関数。リサーチの結論=1点集中×結果で評価×正直なお金 を実装。
//   ※ freed(浮いた時間)は「速くなった分×今月台数」。¥は『余力を別の仕事に回せた場合の価値』で即現金ではない。
const improvementScoreboard = (lots, settings, { nowMs, topN = 12 } = {}) => {
  const customTargetTimes = settings?.customTargetTimes || {};
  const modelGroups = modelGroupsOf(settings);
  const rate = Number(settings?.laborCostPerHour) || 0;
  const d = new Date(nowMs);
  const thisStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const lastStart = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
  // 年間コスト(=工数の山)順の上位工程をスコアボード対象にする(重点工程ランキングを土台に流用)。
  const ranking = profitRanking(lots, settings, { startMs: nowMs - 365 * 86400000, endMs: nowMs, ratePerHour: rate });
  const rows = ranking.rows.slice(0, topN).map(r => {
    const tm = measureWindow(lots, { model: r.model, stepKey: r.stepKey, customTargetTimes, modelGroups, startMs: thisStart, endMs: nowMs });
    const lm = measureWindow(lots, { model: r.model, stepKey: r.stepKey, customTargetTimes, modelGroups, startMs: lastStart, endMs: thisStart });
    const tmMed = tm.n > 0 ? tm.median : null;
    const lmMed = lm.n > 0 ? lm.median : null;
    let trend = 'nodata', deltaSec = 0, freedSec = 0;
    if (tmMed != null && lmMed != null) {
      deltaSec = tmMed - lmMed; // <0 = 今月のほうが速い(良い)
      const pct = lmMed > 0 ? Math.abs(deltaSec) / lmMed * 100 : 0;
      trend = pct < PDCA_THRESHOLD_PCT ? 'same' : (deltaSec < 0 ? 'faster' : 'slower');
      freedSec = (lmMed - tmMed) * (tm.n || 0); // 今月: 速くなった分 × 今月台数 (悪化なら負)
    } else if (tmMed != null) {
      trend = 'new'; // 今月初データ(比較先なし)
    }
    return { ...r, thisMonthMedian: tmMed, lastMonthMedian: lmMed, thisMonthN: tm.n, trend, deltaSec, freedSec };
  });
  const freedSecTotal = rows.reduce((s, r) => s + (r.freedSec > 0 ? r.freedSec : 0), 0);
  const worsenedSecTotal = rows.reduce((s, r) => s + (r.freedSec < 0 ? -r.freedSec : 0), 0);
  return {
    rows, rate, thisStart, lastStart,
    freedSecTotal, freedYenTotal: rate > 0 ? Math.round(freedSecTotal / 3600 * rate) : 0,
    worsenedSecTotal,
    improvedCount: rows.filter(r => r.trend === 'faster').length,
    worsenedCount: rows.filter(r => r.trend === 'slower').length,
  };
};

// 重点工程の詳細: 集計に使ったロット一覧(根拠データ=自分で確認できる) + 他品目コードの同工程との比較
const profitDetail = (lots, settings, { model, stepKey, startMs = 0, endMs = Infinity }) => {
  const customTargetTimes = settings?.customTargetTimes || {};
  const modelGroups = modelGroupsOf(settings);
  const titlePart = stepKey.includes('_') ? stepKey.slice(stepKey.indexOf('_') + 1) : stepKey;
  const srcLots = [];
  let target = 0;
  const byModel = {}; // 同じ工程タイトルの実績を品目別に集める(類似比較用)
  (lots || []).forEach(l => {
    if (l.status !== 'completed' && l.location !== 'completed') return;
    const lotMs = toMsAny(l.completedAt) || toMsAny(l.updatedAt);
    (l.steps || []).forEach((step, idx) => {
      const sk = targetTimeStepKey(step);
      const sameTitle = (step.title || '') === titlePart;
      if (sk !== stepKey && !sameTitle) return;
      const keys = step.lotOnce ? lotOnceKeysOf(l.tasks || {}, step) : Array.from({ length: l.quantity || 1 }, (_, i) => (l.tasks || {})[`${step.id}-${i}`] !== undefined ? `${step.id}-${i}` : `${idx}-${i}`);
      const durs = [];
      keys.forEach(k => { const t = (l.tasks || {})[k]; if (!t) return; if (t.status !== 'completed' && t.status !== 'ng') return; if (t.samplingSkipped || t.trainee === true) return; const d = t.duration || 0; if (d <= 0) return; const ms = toMsAny(t.endTime) || lotMs; if (ms == null || ms < startMs || ms > endMs) return; durs.push(d); });
      if (!durs.length) return;
      if (sameTitle) (byModel[l.model] = byModel[l.model] || []).push(...durs);
      if (sk === stepKey && l.model === model) {
        target = getEffectiveTargetTime(step, l.model, customTargetTimes, modelGroups);
        srcLots.push({ orderNo: l.orderNo || l.id, completedAt: lotMs, count: durs.length, median: medianOf(durs) });
      }
    });
  });
  const compares = Object.entries(byModel).map(([m, ds]) => ({ model: m, median: medianOf(ds), n: ds.length })).sort((a, b) => a.median - b.median);
  srcLots.sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
  return { srcLots, target, compares, titlePart };
};

// pdcaWindowDays / PDCA_KPIS / pdcaKpiValue / computeVerdict は src/domain/goal/verdictEngine.js へ(製品と同じ・import済)。
// 改善テーマ候補: 完了ロットに現れる 品目×工程 を列挙 (カルテ化の入口・乖離候補算出に使う)
const enumerateModelSteps = (lots) => {
  const map = new Map();
  (lots || []).forEach(l => {
    if (l.status !== 'completed' && l.location !== 'completed') return;
    (l.steps || []).forEach(step => {
      const sk = targetTimeStepKey(step);
      const key = `${l.model}||${sk}`;
      if (!map.has(key)) map.set(key, { model: l.model, stepKey: sk, stepTitle: step.title, category: step.category || '', auto: isAutoStep(step) });
    });
  });
  return [...map.values()];
};

// 品目コード×テンプレ×工程 の列挙 (🎯目標レイヤー用)。実測: 68品目コード中23品目コードが複数テンプレで流れており、
// 品目コード×工程だけで束ねると検査種類の違う作業が混ざる(混在の実害16件・中央値差 最大15.6倍)。
const enumerateModelTplSteps = (lots) => {
  const map = new Map();
  (lots || []).forEach(l => {
    if (l.status !== 'completed' && l.location !== 'completed') return;
    const tpl = l.templateId || '';
    (l.steps || []).forEach(step => {
      const sk = targetTimeStepKey(step);
      const key = `${l.model}||${tpl}||${sk}`;
      if (!map.has(key)) map.set(key, { model: l.model, templateId: tpl, stepKey: sk, stepTitle: step.title, category: step.category || '', auto: isAutoStep(step) });
    });
  });
  return [...map.values()];
};

export { profitRanking, crossStepRanking, improvementScoreboard, profitDetail, enumerateModelSteps, enumerateModelTplSteps };
