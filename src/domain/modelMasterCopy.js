// 目的: 「裏方(画面なし) → 品目マスタのコピー」 品目マスタに新しい品目コードを登録する時、既にある別の品目コードの「中身」をコピーして始める為の純関数(コピーする物・しない物の線引きもここ)
// 入力: masters(settings.modelMasters)・新しい品目コード・コピー元の品目コード・今の時刻
// 出力: 新しい品目マスタ1件(深いコピー・コピー元と参照を共有しない)。何も書かない(書くのは呼ぶ側の saveSettings)
// 呼ぶ人: src/ModelMasterPanel.jsx(新規登録)・src/NewModelForm.jsx(コピー内容の説明)
// 触る外の物: なし(React も firebase も読まない。書き込みの関数は呼ぶ側から渡される)
import { modelTemplateDocId } from './modelMaster.js';
// 確かめ方: npm test(src/domain/__tests__/modelMasterCopy.test.mjs)
//
// コピーする物 = settings.modelMasters[品目コード] の中身: note(メモ)と templates[](テンプレ毎の 品質規格番号・改訂・日数4つ・「使う/該当なし」stepProfile・旧規格から来た公差/条件など)
// コピーしない物: 品目コードそのもの・作成/更新日時(新しく付ける)・ロット/実績/履歴・品目コードグループ(modelGroups)への所属・
//   目標時間(customTargetTimes の model_品目コード=実績から較正した値)・連絡の班の記憶(contactComplete.modelGroups)・
//   (清水さん 2026-12-09「品目コード専用の工程も含む」→ 品目コード専用テンプレ model_templates もコピーする。別のコレクションなので書く順番と失敗時の巻き戻しを registerNewModel が持つ)
// 品目コード専用テンプレのコピー: docId は新しい品目コードで振り直す(mt_新品目コード__テンプレID)・steps と overview は深いコピー・
//   元の品目コードの「1世代前(prevSteps)」「同期の記録(syncPolicy・lastSync)」は持ち込まない。工程の id(step.id)はそのまま(規格の stepProfile 等が指す為・docId が別なので衝突しない)

/** 値を深くコピーする(普通のオブジェクト・配列・数・字・真偽だけ。undefined は落とす=Firestore は undefined を保存できない)。 */
export const deepCopyPlain = (v) => {
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : deepCopyPlain(x)));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) { if (x !== undefined) o[k] = deepCopyPlain(x); }
    return o;
  }
  return v;
};

/** コピー元の品目マスタ → 新しい品目マスタ。コピー元が壊れていても落ちない(テンプレ設定0件で始まる)。 */
export const copyModelMaster = (src, newName, now) => {
  const s = src && typeof src === 'object' ? src : {};
  const entries = (Array.isArray(s.templates) ? s.templates : []).filter((e) => e && typeof e === 'object');
  return {
    model: String(newName || '').trim(),
    note: typeof s.note === 'string' ? s.note : '',
    createdAt: now,
    updatedAt: now,
    templates: entries.map(deepCopyPlain),
  };
};

/**
 * 新規登録で書く品目マスタ1件を決める。コピー元が無ければ今までと同じ空の品目コード。
 * @returns {{ ok:true, master:object } | { ok:false, reason:'empty'|'exists'|'no-source' }}
 *   exists = 同じ名前が既にある(上書きしない)。呼ぶ側は copyFrom が空なら「選ぶだけ」にする(今までの動き)。
 */
export const buildNewModelMaster = ({ masters, name, copyFrom = '', now }) => {
  const m = String(name || '').trim();
  if (!m) return { ok: false, reason: 'empty' };
  const ms = masters && typeof masters === 'object' ? masters : {};
  if (Object.prototype.hasOwnProperty.call(ms, m)) return { ok: false, reason: 'exists' };
  if (!copyFrom) return { ok: true, master: { model: m, note: '', createdAt: now, updatedAt: now, templates: [] } };
  if (!Object.prototype.hasOwnProperty.call(ms, copyFrom) || !ms[copyFrom] || typeof ms[copyFrom] !== 'object') return { ok: false, reason: 'no-source' };
  return { ok: true, master: copyModelMaster(ms[copyFrom], m, now) };
};

/** 画面の説明用: コピーされるテンプレ設定の数と、コピーされない品目コード専用テンプレの数。 */
export const describeCopy = (master, modelTemplates, model) => ({
  entries: Array.isArray(master?.templates) ? master.templates.filter((e) => e && typeof e === 'object').length : 0,
  dedicated: (Array.isArray(modelTemplates) ? modelTemplates : []).filter((d) => d && d.model === model).length,
});

/** コピー元に選べる品目コード(品目マスタに在る物・名前順)。 */
export const copySourceModels = (masters) =>
  Object.keys(masters && typeof masters === 'object' ? masters : {}).filter((k) => masters[k] && typeof masters[k] === 'object').sort((a, b) => a.localeCompare(b, 'ja'));

/** コピー元の品目コードの専用テンプレ(model_templates の doc)→ 新しい品目コード用の doc の配列。docId は振り直し・中身は深いコピー・履歴(prevSteps など)は持ち込まない。 */
export const copyModelTemplateDocs = (modelTemplates, srcModel, newName, now) =>
  (Array.isArray(modelTemplates) ? modelTemplates : [])
    .filter((d) => d && typeof d === 'object' && d.model === srcModel && d.templateId)
    .map((d) => {
      const id = modelTemplateDocId(newName, d.templateId);
      return {
        id, model: newName, templateId: d.templateId, baseName: d.baseName || '',
        steps: Array.isArray(d.steps) ? deepCopyPlain(d.steps) : [],
        overview: d.overview == null ? null : deepCopyPlain(d.overview),
        updatedAt: now,
      };
    });

const msgOf = (e) => (e && e.message) || String(e);

/**
 * 「品目コードを登録」1回ぶんの書き込み。品目コード専用テンプレが無ければ今までと同じ(saveSettings だけ・待たない)。
 * 在る時: ①専用テンプレを書く → ②品目マスタを書く。どちらかが失敗したら、書けた専用テンプレを消して元に戻す(品目マスタは ②が最後なので、①が失敗した時はまだ何も書いていない)。
 * 巻き戻しにも失敗した時は、何が残っているかを message に書く。
 * @returns {Promise<{ok:true, copiedTemplates:number}|{ok:false, message:string}>}
 */
export const registerNewModel = async ({ masters, modelTemplates, name, copyFrom = '', now, saveSettings, saveData, deleteData }) => {
  const r = buildNewModelMaster({ masters, name, copyFrom, now });
  if (!r.ok) {
    if (r.reason === 'empty') return { ok: false, message: '' };
    return { ok: false, message: r.reason === 'exists' ? `品目コード「${String(name).trim()}」は既にあります。コピーで上書きはしません。別の品目コードにしてください。` : 'コピー元の品目コードが見つかりません。選び直してください。' };
  }
  const m = r.master.model;
  const docs = copyFrom ? copyModelTemplateDocs(modelTemplates, copyFrom, m, now) : [];
  const put = () => saveSettings({ modelMasters: { ...masters, [m]: r.master } });
  if (docs.length === 0) { put(); return { ok: true, copiedTemplates: 0 }; }
  if ((modelTemplates || []).some((d) => d && d.model === m)) return { ok: false, message: `品目コード「${m}」の品目コード専用テンプレが、品目マスタに無いのに残っています。上書きを避けるため止めました。先に品目マスタの削除で片付けるか、別の品目コードにしてください。` };
  const written = [];
  const rollback = async () => {
    const left = [];
    for (const d of written) { try { await deleteData('model_templates', d.id); } catch { left.push(d.id); } }
    return left;
  };
  try {
    for (const d of docs) { await saveData('model_templates', d.id, d); written.push(d); }
    await put();
  } catch (e) {
    const left = await rollback();
    const head = `品目コード「${m}」の登録に失敗しました: ${msgOf(e)}` + '\n' + '品目マスタには登録していません。';
    const tail = left.length
      ? '\n' + `⚠書けた品目コード専用テンプレのうち ${left.length}件 を元に戻せませんでした(${left.join(', ')})。通信を確かめてから、同じ品目コードでもう一度登録するか、管理者へ連絡してください。`
      : '\n' + '書きかけの品目コード専用テンプレは元に戻しました。通信状態を確かめて、もう一度お試しください。';
    return { ok: false, message: head + tail };
  }
  return { ok: true, copiedTemplates: docs.length };
};
