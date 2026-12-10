// 目的: 品目マスタの「付いているテンプレート一覧」の要約(entrySummaryOf・unusedTemplatesOf・templateCountOf)を確かめる
// 入力: なし(固定の見本)
// 出力: node --test の合否
// 呼ぶ人: npm test
// 触る外の物: なし
// 確かめ方: node --test src/domain/__tests__/model-master-summary.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { entrySummaryOf, unusedTemplatesOf, templateCountOf } from '../modelMasterSummary.js';

const templates = [{ id: 'a', name: '受入検査' }, { id: 'b', name: '最終検査' }, { id: 'c', name: '耐久' }];
const ctx = { templates, modelTemplates: [{ model: 'M1', templateId: 'a', steps: [] }], model: 'M1' };

test('全部入り: 規格番号あり・日数あり・専用あり', () => {
  const s = entrySummaryOf({ templateId: 'a', standardNo: ' 835-KQ-113 ', revision: 'B', entryDaysBefore: 3, shipDaysBefore: 2, stepProfile: { x: { enabled: false }, y: { enabled: true } } }, ctx);
  assert.equal(s.name, '受入検査');
  assert.equal(s.standardNo, '835-KQ-113');
  assert.equal(s.days.entryDaysBefore, 3);
  assert.equal(s.days.dueDaysBefore, null);
  assert.equal(s.daysSetCount, 2);
  assert.equal(s.offSteps, 1);
  assert.equal(s.dedicated, true);
  assert.equal(s.complete, true);
});

test('規格番号が空なら complete でない・日数 0 は「入っている」', () => {
  const s = entrySummaryOf({ templateId: 'b', standardNo: '', entryDaysBefore: 0 }, ctx);
  assert.equal(s.complete, false);
  assert.equal(s.days.entryDaysBefore, 0);
  assert.equal(s.daysSetCount, 1);
  assert.equal(s.dedicated, false);
});

test('テンプレ未選択の行は hasTemplate=false・complete=false', () => {
  const s = entrySummaryOf({ templateId: '', standardNo: 'X' }, ctx);
  assert.equal(s.hasTemplate, false);
  assert.equal(s.complete, false);
  assert.equal(s.name, '');
  assert.equal(entrySummaryOf(null).hasTemplate, false);
});

test('unusedTemplatesOf: 付いていないテンプレだけ・並びはそのまま', () => {
  assert.deepEqual(unusedTemplatesOf([{ templateId: 'b' }, { templateId: '' }], templates).map((t) => t.id), ['a', 'c']);
  assert.deepEqual(unusedTemplatesOf(undefined, templates).length, 3);
});

test('templateCountOf: 未選択の行を数えない', () => {
  assert.equal(templateCountOf({ templates: [{ templateId: 'a' }, { templateId: '' }, { templateId: 'b' }] }), 2);
  assert.equal(templateCountOf(undefined), 0);
});
