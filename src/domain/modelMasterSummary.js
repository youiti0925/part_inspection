// 目的: 「裏方(画面なし) → 品目マスタの『この品目コードに付いているテンプレート一覧』」 1行ぶんの要約(規格番号・日数・該当なし工程・専用か・全部入りか)と、まだ付いていないテンプレの一覧を出す純関数
// 入力: 品目マスタの templates[] の1行(entry)・テンプレ一覧(templates)・品目コード専用テンプレ(modelTemplates)・品目コード
// 出力: 要約のオブジェクト(下の entrySummaryOf)。何も書かない・保存の形は変えない
// 呼ぶ人: src/ModelTemplateSummary.jsx・ModelMasterPanel.jsx(選択欄の件数)
// 触る外の物: なし(React も firebase も読まない)
// 確かめ方: npm test(src/domain/__tests__/model-master-summary.test.mjs)
import { findModelTemplate } from './modelMaster.js';

const DAY_KEYS = ['entryDaysBefore', 'shipDaysBefore', 'dueDaysBefore', 'daysBefore'];
const isUnset = (v) => v === null || v === undefined || v === '';

/** 1行の要約。days は 未入力(既定)=null。complete = テンプレあり かつ 規格番号あり。 */
export const entrySummaryOf = (entry, { templates = [], modelTemplates = [], model = '' } = {}) => {
  const e = entry && typeof entry === 'object' ? entry : {};
  const templateId = typeof e.templateId === 'string' ? e.templateId : '';
  const tpl = templateId ? (Array.isArray(templates) ? templates : []).find((t) => t && t.id === templateId) : null;
  const days = {};
  for (const k of DAY_KEYS) days[k] = isUnset(e[k]) ? null : e[k];
  const profile = e.stepProfile && typeof e.stepProfile === 'object' ? e.stepProfile : {};
  const standardNo = String(e.standardNo || '').trim();
  const hasTemplate = !!templateId;
  return {
    templateId,
    name: tpl ? String(tpl.name || '') : (templateId ? '(見つからないテンプレート)' : ''),
    hasTemplate,
    standardNo,
    revision: String(e.revision || '').trim(),
    days,
    daysSetCount: DAY_KEYS.filter((k) => days[k] !== null).length,
    offSteps: Object.values(profile).filter((p) => p && p.enabled === false).length,
    dedicated: !!findModelTemplate(modelTemplates, model, templateId),
    complete: hasTemplate && standardNo !== '',
  };
};

/** まだこの品目コードに付いていないテンプレ(templates の並びのまま)。 */
export const unusedTemplatesOf = (entries, templates) => {
  const used = new Set((Array.isArray(entries) ? entries : []).map((e) => e && e.templateId).filter(Boolean));
  return (Array.isArray(templates) ? templates : []).filter((t) => t && t.id && !used.has(t.id));
};

/** 品目マスタ1件の「テンプレ N件」。テンプレ未選択の下書き行は数えない。 */
export const templateCountOf = (master) => (Array.isArray(master && master.templates) ? master.templates : []).filter((e) => e && e.templateId).length;
