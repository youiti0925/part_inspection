// 目的: 「分析 → 工程分析の計算」 工程の内訳・観察の要素別の統計・生のサンプルの拾い出し・改善カードの下書きを作る純関数
// 入力: ロットの一覧と {model, templateId, stepKey, 期間, 目標時間, 型式グループ, 観察プラン など}
// 出力: 内訳の行・要素別の統計・サンプルの配列・改善カード(計画)の下書き
// 呼ぶ人: src/App.jsx の ProcessAnalysisView(工程分析)
// 触る外の物: なし(純粋・保存はしない)
// 確かめ方: npm test・verify-move-proof・エミュレータの分析→工程分析(scripts/shot-analysis-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { generateId } from '../../domain/generateId.js';
import { lotOnceKeysOf } from '../../domain/lotOnce.js';
import { targetTimeStepKey, getEffectiveTargetTime, toMsAny, isStatTask, measureWindow } from '../../domain/measureWindow.js';
import { medianOf } from '../../domain/pdcaFormat.js';

// === 工程分析の土台: 品目コード(+テンプレ)別に、工程ごとの実績を集計してグラフ用に返す純関数 ===
// 各工程の durations(生データ) + 中央値/平均/σ/CV/最小最大 + 作業者別 + 月別、を返す。Pareto は totalSec(時間の山)順。
const stepBreakdown = (lots, { model, templateId, startMs = 0, endMs = Infinity, customTargetTimes = {}, modelGroups = [] } = {}) => {
  const byStep = new Map();
  (lots || []).forEach(l => {
    if (l.status !== 'completed' && l.location !== 'completed') return;
    if (model && l.model !== model) return;
    if (templateId && l.templateId !== templateId) return;
    const lotMs = toMsAny(l.completedAt) || toMsAny(l.updatedAt);
    (l.steps || []).forEach((step, idx) => {
      const sk = targetTimeStepKey(step);
      const keys = step.lotOnce
        ? lotOnceKeysOf(l.tasks || {}, step)
        : Array.from({ length: l.quantity || 1 }, (_, i) => ((l.tasks || {})[`${step.id}-${i}`] !== undefined ? `${step.id}-${i}` : `${idx}-${i}`));
      keys.forEach(k => {
        const t = (l.tasks || {})[k]; if (!t) return;
        if (t.status !== 'completed' && t.status !== 'ng') return;
        if (t.samplingSkipped || t.trainee === true) return; // 🎓教育中の記録はものさしから外す(製品 isStatTask)
        const d = t.duration || 0; if (d <= 0) return;
        const ms = toMsAny(t.endTime) || lotMs; if (ms == null || ms < startMs || ms > endMs) return;
        let e = byStep.get(sk);
        if (!e) { e = { stepKey: sk, stepTitle: step.title, category: step.category || '', durations: [], workers: {}, monthly: {}, target: getEffectiveTargetTime(step, l.model, customTargetTimes, modelGroups) }; byStep.set(sk, e); }
        e.durations.push(d);
        const w = (t.workerName || '?'); (e.workers[w] = e.workers[w] || []).push(d);
        const dt = new Date(ms); const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; (e.monthly[ym] = e.monthly[ym] || []).push(d);
      });
    });
  });
  const rows = [...byStep.values()].map(e => {
    const ds = [...e.durations].sort((a, b) => a - b); const n = ds.length; const sum = ds.reduce((a, b) => a + b, 0); const mean = n ? sum / n : 0;
    const variance = n ? ds.reduce((a, b) => a + (b - mean) ** 2, 0) / n : 0; const sigma = Math.sqrt(variance);
    return { ...e, n, totalSec: sum, mean: Math.round(mean), median: medianOf(ds), sigma: Math.round(sigma), cv: mean > 0 ? Math.round(sigma / mean * 1000) / 1000 : 0, min: n ? ds[0] : 0, max: n ? ds[n - 1] : 0 };
  }).sort((a, b) => b.totalSec - a.totalSec);
  const grand = rows.reduce((s, r) => s + r.totalSec, 0) || 1;
  let cum = 0; rows.forEach(r => { cum += r.totalSec; r.cumPct = Math.round(cum / grand * 100); r.sharePct = Math.round(r.totalSec / grand * 1000) / 10; });
  return { rows, grandTotalSec: grand };
};

// 要素別の実績集計: 完了タスクの elementDurations を要素IDごとに集める→中央値/n
const obsElementStats = (lots, { model, templateId, stepKey, plan }) => {
  const byEl = {};
  let observedUnits = 0; // 内訳(elementDurations)を持つ完了台の実数 = 「何台ぶんの観測か」
  (lots || []).forEach(l => {
    if (l.status !== 'completed' && l.location !== 'completed') return;
    if (model && l.model !== model) return;
    if (templateId && l.templateId !== templateId) return;
    (l.steps || []).forEach((step, idx) => {
      if (targetTimeStepKey(step) !== stepKey || step.lotOnce) return; // 段取り(回数ベース)は第1版対象外
      for (let u = 0; u < (l.quantity || 1); u++) {
        const t = (l.tasks || {})[`${step.id}-${u}`] || (l.tasks || {})[`${idx}-${u}`];
        // 該当なし(skipped)/抜取スキップ/未完了の台は時間統計(stepBreakdown/measureWindow)と対称に除外。
        // 完了→該当なし変換しても elementDurations が残るため、status を見ないと内訳に古い値が居座る。
        if (!t || t.status !== 'completed' || !isStatTask(t) || !t.elementDurations) continue; // 抜取スキップ・教育中は除外(製品と同じ)
        const entries = Object.entries(t.elementDurations).filter(([, sec]) => sec > 0);
        if (!entries.length) continue;
        observedUnits++; // この台は内訳ありの1観測
        entries.forEach(([eid, sec]) => { (byEl[eid] = byEl[eid] || []).push(sec); });
      }
    });
  });
  const els = (plan?.elements || []).map(e => ({ id: e.id, label: e.label, durations: byEl[e.id] || [] }));
  // プランに無い要素IDも拾う(過去の観測)
  Object.keys(byEl).forEach(eid => { if (!els.some(e => e.id === eid)) els.push({ id: eid, label: '(削除された要素)', durations: byEl[eid] }); });
  const rows = els.map(e => ({ id: e.id, label: e.label, n: e.durations.length, median: medianOf(e.durations), durations: e.durations }));
  const total = rows.reduce((s, r) => s + r.median, 0) || 1;
  rows.forEach(r => { r.sharePct = Math.round(r.median / total * 1000) / 10; });
  return { rows: rows.sort((a, b) => b.median - a.median), totalMedian: total, observedUnits };
};

// 工程分析の生データを provenance つきで収集(修正モード用)= 選択工程の各実測値が「どの指図のどの台か」。
const processRawSamples = (lots, { model, templateId, stepKey }) => {
  const out = [];
  (lots || []).forEach(l => {
    if (l.status !== 'completed' && l.location !== 'completed') return;
    if (model && l.model !== model) return;
    if (templateId && l.templateId !== templateId) return;
    (l.steps || []).forEach((step, idx) => {
      if (targetTimeStepKey(step) !== stepKey) return;
      // 段取り(lotOnce)は回数キー(-lot-k)、通常工程は台キー(id系優先, 旧式数値にフォールバック)。
      // stepBreakdown と同じキー解決にして、段取り工程でも生データ修正できるようにする。
      const keys = step.lotOnce
        ? lotOnceKeysOf(l.tasks || {}, step)
        : Array.from({ length: l.quantity || 1 }, (_, u) => ((l.tasks || {})[`${step.id}-${u}`] !== undefined ? `${step.id}-${u}` : `${idx}-${u}`));
      keys.forEach((tk, ki) => {
        const t = (l.tasks || {})[tk];
        if (!t || (t.status !== 'completed' && t.status !== 'ng')) return;
        const dur = t.duration || 0;
        const u = step.lotOnce ? (parseInt((tk.match(/-lot-(\d+)$/) || [])[1]) || ki) : ki;
        out.push({ lotId: l.id, taskKey: tk, workOrder: l.workOrderNumber || l.orderNumber || l.id, unitIdx: u, isLot: !!step.lotOnce, value: dur, manual: !!t.manualTime, completedAt: toMsAny(t.endTime) || toMsAny(l.completedAt) || toMsAny(l.updatedAt) || 0 });
      });
    });
  });
  return out.sort((a, b) => b.value - a.value);
};

// === 工程分析ビュー: 品目コード(+テンプレ)を選び、データをそのままグラフで見る土台 ===
// ①工程別パレート(どこが一番時間か) ②選択工程のバラつきヒストグラム+CV ③月次推移 ④作業者比較 ⑤根拠(n/最小最大)
// 工程分析→改善PDCA: 選択工程から改善カルテ(計画)を起票する純ヘルパー(ImprovementCardsPanel.createCard と同形)。
const makeImprovementCard = (lots, { model, stepKey, stepTitle, category, source, customTargetTimes, modelGroups, currentUserName, nowMs }) => {
  const startMs = nowMs - 90 * 86400000;
  const baseStat = measureWindow(lots, { model, stepKey, customTargetTimes, modelGroups, startMs, endMs: nowMs });
  const baseline = { ...baseStat, startMs, endMs: nowMs };
  const id = generateId();
  return {
    id, createdAt: nowMs, createdBy: currentUserName || '?', status: 'plan',
    model, stepKey, stepTitle: stepTitle || (stepKey.includes('_') ? stepKey.slice(stepKey.indexOf('_') + 1) : stepKey), category: category || '',
    kpi: 'time', source: source || { kind: 'manual', label: '手動作成' }, baseline,
    problem: source?.problem || '', hypothesis: '', action: '', owner: '', dueDate: '',
    log: [{ ts: nowMs, by: currentUserName || '?', type: 'create', note: `カルテ作成 (由来: ${source?.label || '手動'})` }],
  };
};

export { stepBreakdown, obsElementStats, processRawSamples, makeImprovementCard };
