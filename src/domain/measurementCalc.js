// 目的: 「作業画面・履歴 → 測定値の計算」 測定の入力から結果(合否・差・計算値)を作る純関数
// 入力: step の測定の定義・入力値・他工程の値
// 出力: 結果の表・他工程の値の集め方
// 呼ぶ人: src/App.jsx(測定入力・作業画面)・features/history の測定の直し
// 触る外の物: なし
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { evaluateFormula, groupKeyFor } from '../measurement-utils';

const calculateSingleResult = (values, relevantInputs, calc) => {
  // 入力ID + 「前の計算結果のID」両方を受け取れるように
  // values オブジェクトには通常入力に加えて、計算済みの calcId → result も入っている前提
  const entries = relevantInputs.map(inp => ({ id: inp.id, val: Number(values[inp.id]) })).filter(e => !isNaN(e.val) && values[e.id] !== '' && values[e.id] != null);
  if (calc.method === 'formula') {
    // 数式は relevantInputs に依存しない (values に全てが入っているため)
    return evaluateFormula(calc.formula, values);
  }
  if (entries.length === 0) return null;
  const nums = entries.map(e => e.val);
  switch (calc.method) {
    case 'max-min': return Math.max(...nums) - Math.min(...nums);
    case 'sum': return nums.reduce((a, b) => a + b, 0);
    case 'average': return nums.reduce((a, b) => a + b, 0) / nums.length;
    case 'abs-max': return Math.max(...nums.map(n => Math.abs(n)));
    case 'diff': {
      // 2点間の差: 入力 ID 順で最初と最後の差
      if (nums.length < 2) return null;
      return nums[0] - nums[nums.length - 1];
    }
    case 'group-max-min': {
      // 各グループ内の最大-最小 → さらに最大
      const groups = {};
      entries.forEach(e => {
        const inp = relevantInputs.find(i => i.id === e.id);
        const key = groupKeyFor(inp || { id: e.id });
        if (!groups[key]) groups[key] = [];
        groups[key].push(e.val);
      });
      const groupMaxMins = Object.values(groups).filter(g => g.length > 0).map(g => Math.max(...g) - Math.min(...g));
      if (groupMaxMins.length === 0) return null; // 空グループ防止
      return Math.max(...groupMaxMins);
    }
    case 'rows-diff': {
      // 通りの差: 各グループの平均値同士の差 (グループ平均 max - グループ平均 min)
      // 例: A グループ平均 50.02, B グループ平均 50.05 → 0.03
      const groups = {};
      entries.forEach(e => {
        const inp = relevantInputs.find(i => i.id === e.id);
        const key = groupKeyFor(inp || { id: e.id });
        if (!groups[key]) groups[key] = [];
        groups[key].push(e.val);
      });
      const groupAvgs = Object.values(groups).map(g => g.reduce((a, b) => a + b, 0) / g.length);
      if (groupAvgs.length < 2) return null; // グループが1つしかない場合は計算不可
      return Math.max(...groupAvgs) - Math.min(...groupAvgs);
    }
    default: return null;
  }
};

// 同ロット内の他工程の測定結果を1つのオブジェクトにまとめる (cross-step 参照用)
// 戻り値: { [入力ID または 計算ID]: 値 } — 現在の工程と ID 衝突する場合は現工程優先
// ID 衝突を避けたい場合は `stepタイトル_変数名` の形式でも引けるよう、両方の形式を入れる
// 同ロット内 他工程の測定結果を「数式から参照可能な変数」として収集する。
// 出力:
//  - bare ID (k, calc.id): 後方互換 (既存式は無修正で動く)。衝突時は先勝ち。
//  - prefixed ID (${stepId}_${k}, ${stepId}_${calc.id}): 衝突しない一意のID。新規式はこちらを推奨。
const collectCrossStepValues = (lot, currentStepId) => {
  if (!lot || !lot.steps || !lot.measurementResults) return {};
  const out = {};
  lot.steps.forEach(step => {
    if (!step || step.id === currentStepId) return; // 現工程は除外
    const cfg = step.measurementConfig;
    if (!cfg) return;
    const inputVals = lot.measurementResults[`${step.id}-0-values`]
      || lot.measurementResults[`${step.id}-values`]
      || {};
    const resultData = lot.measurementResults[`${step.id}-0`]
      || lot.measurementResults[`${step.id}-result`];
    const calcResults = resultData?.calcResults || [];
    Object.entries(inputVals).forEach(([k, v]) => {
      const num = Number(v);
      if (!Number.isFinite(num)) return;
      if (out[k] === undefined) out[k] = num; // bare (後方互換、先勝ち)
      out[`${step.id}_${k}`] = num;            // prefixed (衝突回避)
    });
    calcResults.forEach(cr => {
      if (cr?.id && Number.isFinite(cr.result)) {
        if (out[cr.id] === undefined) out[cr.id] = cr.result;
        out[`${step.id}_${cr.id}`] = cr.result;
      }
    });
  });
  return out;
};

// 計算チェーン: 計算は順番に評価され、前の計算結果は後続の計算で変数として使える。
// extraValues に他工程の計算結果を渡すと、数式参照で利用可能。
const calculateMeasurementResults = (values, config, extraValues = {}) => {
  const calculations = config.calculations || [{
    id: 'default',
    label: '計算結果',
    method: config.calculation,
    formula: config.formula,
    inputIds: [],
    toleranceUpper: config.toleranceUpper,
    toleranceLower: config.toleranceLower,
    unit: config.unit
  }];

  // 累積コンテキスト: 通常入力 + 他工程結果 + 計算済みの値
  const ctx = { ...extraValues, ...values };

  return calculations.map(calc => {
    // inputIds に含まれる ID は「通常入力 ID」または「同工程の前の計算 ID」の両方を許可
    let relevantInputs;
    if (calc.inputIds?.length > 0) {
      // 通常入力からマッチするもの
      const inputMatches = config.inputs.filter(inp => calc.inputIds.includes(inp.id));
      // 計算 ID からマッチするもの (前に計算済みのみ)
      const calcMatches = calc.inputIds
        .filter(id => !config.inputs.some(inp => inp.id === id) && ctx[id] !== undefined)
        .map(id => ({ id, label: id })); // 仮想入力として扱う
      relevantInputs = [...inputMatches, ...calcMatches];
    } else {
      relevantInputs = config.inputs;
    }
    const result = calculateSingleResult(ctx, relevantInputs, calc);
    // この計算結果を次の計算で参照可能にする
    if (result !== null && !isNaN(result)) {
      ctx[calc.id] = result;
    }
    // 公差判定:
    // - toleranceEnabled === false → 判定なし (記録のみ)
    // - nominal がある場合: 範囲 = nominal + [toleranceLower, toleranceUpper]
    // - nominal が無い場合: 既存挙動 (公差を絶対値として扱う)
    const toleranceEnabled = calc.toleranceEnabled !== false; // 未指定 or true で判定ON (後方互換)
    const nominal = Number.isFinite(Number(calc.nominal)) ? Number(calc.nominal) : 0;
    let isOk = null;
    let lowerLimit = null, upperLimit = null;
    if (result !== null && toleranceEnabled) {
      lowerLimit = nominal + (calc.toleranceLower ?? -Infinity);
      upperLimit = nominal + (calc.toleranceUpper ?? Infinity);
      isOk = result >= lowerLimit && result <= upperLimit;
    }
    return { ...calc, result, isOk, nominal, toleranceEnabled, lowerLimit, upperLimit };
  });
};

export { collectCrossStepValues, calculateMeasurementResults };
