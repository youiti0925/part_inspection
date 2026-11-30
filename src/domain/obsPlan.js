// 目的: 「裏方(画面なし) → 観察プランの引き当て」 工程ごとの観察プラン(有効なもの・型式専用を優先)を探す小さな純関数
// 入力: 観察プランの一覧・templateId・stepKey・model(または step)
// 出力: 該当する観察プラン1件か null
// 呼ぶ人: src/App.jsx(作業画面の記録・工程分析)
// 触る外の物: なし(純粋)
// 確かめ方: npm test・verify-move-proof
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// === じっと見るモード(要素作業分割)のヘルパー ===
// 観測プランの検索: (templateId, stepKey, model) を優先し、model未指定の全品目コード共通プランにフォールバック
const findObsPlan = (plans, templateId, stepKey, model) => {
  if (!templateId || !stepKey) return null;
  const ps = (plans || []).filter(p => p.enabled && p.templateId === templateId && p.stepKey === stepKey && Array.isArray(p.elements) && p.elements.length);
  return ps.find(p => p.model && p.model === model) || ps.find(p => !p.model) || null;
};

// 工程(step)に直付けした要素(じっと見る)。工程テンプレ編集で常設設定したもの → 旧 observationPlans コレクションより優先。
//   明示OFF(observationEnabled===false)は {enabled:false} を返し、旧プランへのフォールバックを止める。
const stepObsPlan = (step) => {
  if (!step || !Array.isArray(step.observationElements)) return null;
  if (step.observationEnabled === false) return { enabled: false, elements: [] };
  const els = step.observationElements.filter(e => e && (e.label || '').trim() !== '').slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  if (els.length < 2) return null;
  return { source: 'step', enabled: true, model: '', elements: els };
};

// 旧 observationPlans の「品目コード専用(model一致)」プランのみを返す。step直付け(全品目コード)より優先させて品目コード別プランの黙殺を防ぐ。
const findObsPlanModel = (plans, templateId, stepKey, model) => {
  if (!templateId || !stepKey || !model) return null;
  return (plans || []).find(p => p.enabled && p.templateId === templateId && p.stepKey === stepKey && p.model === model && Array.isArray(p.elements) && p.elements.length) || null;
};

export { findObsPlan, stepObsPlan, findObsPlanModel };
