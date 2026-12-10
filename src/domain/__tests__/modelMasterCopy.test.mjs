// 目的: 品目マスタの「他の品目コードからコピー」の純関数の試験(深いコピー・コピー元不変・混ざらない・壊れた入力)
// 入力: なし(関数を直接呼ぶ)
// 出力: node --test の合否
// 呼ぶ人: npm test
// 触る外の物: なし
// 確かめ方: node --test src/domain/__tests__/modelMasterCopy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyModelTemplateDocs, registerNewModel, copyModelMaster, buildNewModelMaster, deepCopyPlain, describeCopy, copySourceModels } from '../modelMasterCopy.js';

const src = () => ({
  model: 'A-1', note: 'メモ', createdAt: 1, updatedAt: 2, lastSeenBy: '誰か',
  templates: [
    { templateId: 't1', standardNo: 'S-1', revision: 'B', daysBefore: 3, dueDaysBefore: 0, stepProfile: { s1: { enabled: false } }, measurementOverrides: { x: [1, 2] } },
    { templateId: 't2', standardNo: '', revision: '' },
  ],
});

test('中身(note・テンプレ設定)が入り、品目コード・日時は新しくなる', () => {
  const m = copyModelMaster(src(), '  B-2 ', 100);
  assert.equal(m.model, 'B-2'); assert.equal(m.createdAt, 100); assert.equal(m.updatedAt, 100);
  assert.equal(m.note, 'メモ');
  assert.deepEqual(m.templates, src().templates);
  assert.equal('lastSeenBy' in m, false, '決めた項目以外(履歴など)は持ち込まない');
});

test('深いコピー: コピー元と配列・オブジェクトを共有しない', () => {
  const s = src();
  const m = copyModelMaster(s, 'B-2', 1);
  assert.notEqual(m.templates, s.templates);
  assert.notEqual(m.templates[0], s.templates[0]);
  assert.notEqual(m.templates[0].stepProfile, s.templates[0].stepProfile);
  assert.notEqual(m.templates[0].stepProfile.s1, s.templates[0].stepProfile.s1);
  assert.notEqual(m.templates[0].measurementOverrides.x, s.templates[0].measurementOverrides.x);
  m.templates[0].stepProfile.s1.enabled = true; m.templates[0].measurementOverrides.x.push(9); m.templates[0].standardNo = 'Z';
  assert.deepEqual(s, src(), '片方の編集がもう片方に出ない');
});

test('コピー元は書き換えない(入力を凍結しても落ちない)', () => {
  const s = src();
  const freeze = (o) => { if (o && typeof o === 'object') { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
  freeze(s);
  assert.doesNotThrow(() => copyModelMaster(s, 'B-2', 1));
  assert.deepEqual(s, src());
});

test('undefined は落とす(Firestore は保存できない)・null と 0 と false は残す', () => {
  assert.deepEqual(deepCopyPlain({ a: undefined, b: null, c: 0, d: false, e: [undefined, 1] }), { b: null, c: 0, d: false, e: [null, 1] });
});

test('壊れた入力: null / 配列でない templates / 中身が壊れた行でも落ちない', () => {
  assert.deepEqual(copyModelMaster(null, 'N', 5), { model: 'N', note: '', createdAt: 5, updatedAt: 5, templates: [] });
  assert.deepEqual(copyModelMaster({ templates: 'x', note: 3 }, 'N', 5).templates, []);
  assert.deepEqual(copyModelMaster({ templates: [null, 'x', { templateId: 't' }] }, 'N', 5).templates, [{ templateId: 't' }]);
});

test('buildNewModelMaster: コピー無し=今までと同じ空の品目コード', () => {
  const r = buildNewModelMaster({ masters: { 'A-1': src() }, name: 'C', now: 7 });
  assert.deepEqual(r, { ok: true, master: { model: 'C', note: '', createdAt: 7, updatedAt: 7, templates: [] } });
});

test('buildNewModelMaster: コピー有り・同名は上書きせず止める・コピー元が無い・名前が空', () => {
  const masters = { 'A-1': src(), 'B-2': { model: 'B-2', templates: [] } };
  const ok = buildNewModelMaster({ masters, name: 'C', copyFrom: 'A-1', now: 7 });
  assert.equal(ok.ok, true); assert.equal(ok.master.templates.length, 2); assert.equal(ok.master.model, 'C');
  assert.equal(buildNewModelMaster({ masters, name: 'B-2', copyFrom: 'A-1', now: 7 }).reason, 'exists');
  assert.equal(buildNewModelMaster({ masters, name: 'C', copyFrom: 'ZZ', now: 7 }).reason, 'no-source');
  assert.equal(buildNewModelMaster({ masters, name: '  ', copyFrom: 'A-1', now: 7 }).reason, 'empty');
  assert.equal(buildNewModelMaster({ masters, name: 'toString', copyFrom: 'A-1', now: 7 }).ok, true, '名前が Object の持ち物と同じでも在る事にならない');
  assert.deepEqual(masters['A-1'], src(), 'コピー元は不変');
});

test('describeCopy / copySourceModels', () => {
  assert.deepEqual(describeCopy(src(), [{ model: 'A-1' }, { model: 'A-1' }, { model: 'Z' }, null], 'A-1'), { entries: 2, dedicated: 2 });
  assert.deepEqual(describeCopy(null, null, 'A-1'), { entries: 0, dedicated: 0 });
  assert.deepEqual(copySourceModels({ b: {}, a: {}, c: null }), ['a', 'b']);
  assert.deepEqual(copySourceModels(null), []);
});

// --- 品目コード専用テンプレ(model_templates)のコピー -------------------------------
const mt = () => [
  { id: 'mt_A-1__t1', model: 'A-1', templateId: 't1', baseName: '共通T1', steps: [{ id: 's1', title: '外観', checklist: ['a', 'b'] }], overview: { x: [1] }, prevSteps: [{ id: 'old' }], prevAt: 5, syncPolicy: { p: 1 }, lastSync: { at: 1 }, updatedAt: 9 },
  { id: 'mt_A-1__t2', model: 'A-1', templateId: 't2', baseName: '共通T2', steps: [], overview: null },
  { id: 'mt_Z__t1', model: 'Z', templateId: 't1', steps: [{ id: 'z' }] },
];

test('専用テンプレのコピー: docId を新しい品目コードで振り直し・深いコピー・履歴は持ち込まない・他の品目コードは混ざらない', () => {
  const rows = mt(); const before = JSON.stringify(rows);
  const d = copyModelTemplateDocs(rows, 'A-1', 'B 2/x', 50);
  assert.equal(d.length, 2);
  assert.deepEqual(d.map(x => x.id), ['mt_B%202%2Fx__t1', 'mt_B%202%2Fx__t2']);
  assert.ok(d.every(x => x.model === 'B 2/x' && x.updatedAt === 50));
  assert.deepEqual(Object.keys(d[0]).sort(), ['baseName', 'id', 'model', 'overview', 'steps', 'templateId', 'updatedAt']);
  assert.deepEqual(d[0].steps, [{ id: 's1', title: '外観', checklist: ['a', 'b'] }]);
  assert.notEqual(d[0].steps, rows[0].steps); assert.notEqual(d[0].steps[0].checklist, rows[0].steps[0].checklist); assert.notEqual(d[0].overview.x, rows[0].overview.x);
  d[0].steps[0].checklist.push('c');
  assert.equal(JSON.stringify(rows), before, 'コピー元は不変');
  assert.deepEqual(copyModelTemplateDocs(null, 'A-1', 'N', 1), []);
  assert.deepEqual(copyModelTemplateDocs([null, { model: 'A-1' }], 'A-1', 'N', 1), []);
});

// 書き込みの偽物(本番に繋がない)
const fakes = ({ failSaveAt = 0, failSettings = false, failDelete = false } = {}) => {
  const log = []; let n = 0;
  return {
    log,
    saveData: async (c, id) => { n++; if (failSaveAt && n === failSaveAt) throw new Error('save NG'); log.push(['save', c, id]); },
    deleteData: async (c, id) => { if (failDelete) throw new Error('del NG'); log.push(['del', c, id]); },
    saveSettings: async () => { if (failSettings) throw new Error('settings NG'); log.push(['settings']); },
  };
};
const args = (f, o = {}) => ({ masters: { 'A-1': src() }, modelTemplates: mt(), name: 'B', copyFrom: 'A-1', now: 1, ...f, ...o });

test('registerNewModel: 専用テンプレ → 品目マスタの順に書く', async () => {
  const f = fakes(); const r = await registerNewModel(args(f));
  assert.deepEqual(r, { ok: true, copiedTemplates: 2 });
  assert.deepEqual(f.log.map(x => x[0]), ['save', 'save', 'settings']);
  assert.ok(f.log.filter(x => x[0] === 'save').every(x => x[1] === 'model_templates' && x[2].startsWith('mt_B__')));
});

test('registerNewModel: 専用テンプレの2件目で失敗 → 1件目を消し・品目マスタは書かない', async () => {
  const f = fakes({ failSaveAt: 2 }); const r = await registerNewModel(args(f));
  assert.equal(r.ok, false); assert.match(r.message, /品目マスタには登録していません/); assert.match(r.message, /元に戻しました/);
  assert.deepEqual(f.log, [['save', 'model_templates', 'mt_B__t1'], ['del', 'model_templates', 'mt_B__t1']]);
});

test('registerNewModel: 品目マスタの保存で失敗 → 書けた専用テンプレを全部消す', async () => {
  const f = fakes({ failSettings: true }); const r = await registerNewModel(args(f));
  assert.equal(r.ok, false);
  assert.deepEqual(f.log.filter(x => x[0] === 'del').map(x => x[2]), ['mt_B__t1', 'mt_B__t2']);
});

test('registerNewModel: 巻き戻しも失敗したら、残った docId を message に書く', async () => {
  const f = fakes({ failSettings: true, failDelete: true }); const r = await registerNewModel(args(f));
  assert.equal(r.ok, false); assert.match(r.message, /2件 を元に戻せませんでした/); assert.match(r.message, /mt_B__t1/);
});

test('registerNewModel: 同名・コピー元なし・名前が空・同じ品目コードの専用テンプレが残っている時は何も書かない', async () => {
  for (const o of [{ name: 'A-1' }, { copyFrom: 'ZZ' }, { name: ' ' }, { modelTemplates: [...mt(), { id: 'mt_B__t9', model: 'B', templateId: 't9' }] }]) {
    const f = fakes(); const r = await registerNewModel(args(f, o));
    assert.equal(r.ok, false); assert.deepEqual(f.log, []);
  }
});

test('registerNewModel: 専用テンプレが無い/コピー無しは今までと同じ(品目マスタだけ)', async () => {
  const f = fakes(); const r = await registerNewModel(args(f, { modelTemplates: [], copyFrom: 'A-1' }));
  assert.deepEqual(r, { ok: true, copiedTemplates: 0 }); assert.deepEqual(f.log, [['settings']]);
  const g = fakes(); await registerNewModel(args(g, { copyFrom: '' }));
  assert.deepEqual(g.log, [['settings']]);
});
