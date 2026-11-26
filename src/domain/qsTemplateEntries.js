// 目的: 「裏方(画面なし) → 規格の『テンプレートごと設定』一覧の取り出し」 新しい形(qs.templates)と古い形(qs.templateId 1件)の両方を同じ形の配列にそろえる
// 入力: 規格 qs(品質規格の1件)
// 出力: [{ templateId, measurementOverrides, measurementConditions }, ...]
// 呼ぶ人: src/App.jsx(型式マスタ・テンプレ・測定設定の3か所以上)・src/features/settings/ModelMasterPanel.jsx
// 触る外の物: なし(純関数)
// 確かめ方: npm test・node scripts/verify-move-proof.mjs --only src/domain/qsTemplateEntries.js
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// 規格の中の「テンプレートごと設定」一覧を取得 (新形式 + 旧形式の両方を吸収)
//   新形式: qs.templates = [{ templateId, measurementOverrides, measurementConditions }, ...]
//   旧形式: qs.templateId + qs.measurementOverrides + qs.measurementConditions (1 件のみ)
const getQsTemplateEntries = (qs) => {
  if (!qs) return [];
  if (Array.isArray(qs.templates) && qs.templates.length > 0) {
    // ...t で全フィールド (defaultValues / checklistItemsByStep / stepProfile 等) を保持する。
    return qs.templates.map(t => ({
      ...t,
      templateId: t.templateId || '',
      measurementOverrides: t.measurementOverrides || {},
      measurementConditions: t.measurementConditions || {},
    }));
  }
  if (qs.templateId) {
    return [{
      templateId: qs.templateId,
      measurementOverrides: qs.measurementOverrides || {},
      measurementConditions: qs.measurementConditions || {},
      ...(qs.defaultValues ? { defaultValues: qs.defaultValues } : {}),
      ...(qs.checklistItemsByStep ? { checklistItemsByStep: qs.checklistItemsByStep } : {}),
      ...(qs.stepProfile ? { stepProfile: qs.stepProfile } : {}),
    }];
  }
  return [];
};

export { getQsTemplateEntries };
