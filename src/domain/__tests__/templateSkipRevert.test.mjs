// ↩ 欠点が出たら未着手のスキップを全数へ戻す(templateSkipRevert.js)。2026-12-15 H5。
import test from 'node:test';
import assert from 'node:assert/strict';
import { lotsToRevertOnNg, revertPlanFor, isRevertableTask } from '../templateSkipRevert.js';
import { buildTemplateSkippedTasks } from '../templateSkip.js';

const cfg = { enabled: true, allowItem: { 'SS-100': true, 'ZZ-1': true }, default: { qualifyLots: 3, lotSkipEvery: 4 } };
const skipLot = (id, { model = 'SS-100', templateId = 'T1', status = 'waiting', extra = {} } = {}) => ({
  id, model, templateId, status, templateSkip: { skip: true, key: `${model}::${templateId}`, streak: 5 },
  tasks: buildTemplateSkippedTasks([{ id: 's1' }, { id: 's2' }], 2, { at: 1 }), ...extra });

test('R1 欠点で同じ品目の未着手スキップを全数へ戻す(別の品目・別のテンプレ(品目単位)も・別品目は触らない)', () => {
  const lots = [skipLot('A'), skipLot('B', { templateId: 'T2' }), skipLot('C', { model: 'ZZ-1' })];
  const r = lotsToRevertOnNg({ lots, cfg, item: 'SS-100', templateId: 'T1', at: 99 });
  assert.deepEqual(r.map((x) => x.lotId).sort(), ['A', 'B']);
  assert.equal(r[0].removeTaskKeys.length, 4);
  assert.deepEqual(lotsToRevertOnNg({ lots: [skipLot('D', { model: 'SS-100,J' })], cfg, item: 'SS-100', templateId: 'T1' }), [], '枝番違いを戻している');
  // テンプレの上書き(allow 品目::テンプレ)のロットは同じテンプレだけ戻す
  const cfgT = { ...cfg, allow: { 'SS-100::T2': true } };
  assert.deepEqual(lotsToRevertOnNg({ lots: [skipLot('B', { templateId: 'T2' })], cfg: cfgT, item: 'SS-100', templateId: 'T1' }), []);
});

test('R2 人の記録・該当なしのタスクは消さない／着手済みのロットは戻さない', () => {
  const human = skipLot('H', { extra: { tasks: { ...buildTemplateSkippedTasks([{ id: 's1' }], 1), 's2-0': { status: 'completed', duration: 120, workerName: '山田' } } } });
  assert.deepEqual(lotsToRevertOnNg({ lots: [human], cfg, item: 'SS-100', templateId: 'T1' }), [], '人が完了した記録の在るロットを戻している');
  const started = skipLot('S', { status: 'processing' });
  assert.deepEqual(lotsToRevertOnNg({ lots: [started], cfg, item: 'SS-100', templateId: 'T1' }), []);
  // 人の名前が付いた skipped(templateSkipped でも)は消してよい物ではない
  assert.equal(isRevertableTask({ status: 'skipped', templateSkipped: true, duration: 0, workerName: '山田' }), false, 'workerName を確かめていない');
  assert.equal(isRevertableTask({ status: 'skipped', profileSkipped: true, duration: 0, workerName: 'システム(抜取判定)', templateSkipped: true }), false);
  const na = skipLot('N', { extra: { tasks: { ...buildTemplateSkippedTasks([{ id: 's1' }], 1), 's9-0': { status: 'skipped', profileSkipped: true } } } });
  const r = lotsToRevertOnNg({ lots: [na], cfg, item: 'SS-100', templateId: 'T1' });
  assert.equal(r.length, 1); assert.ok(!r[0].removeTaskKeys.includes('s9-0'), '該当なしのタスクを消そうとしている');
});

test('R3 根拠(templateSkip)は消さず、skip:false と revertedAt/revertReason/revertBy を付けて残す', () => {
  const p = revertPlanFor(skipLot('A'), { at: 123, reason: 'ng' });
  assert.equal(p.templateSkip.skip, false);
  assert.equal(p.templateSkip.revertedAt, 123); assert.equal(p.templateSkip.revertReason, 'ng'); assert.equal(p.templateSkip.revertBy, 'system');
  assert.equal(p.templateSkip.streak, 5, '前の根拠が消えている');
  assert.equal(revertPlanFor({ id: 'x', tasks: {} }, { at: 1 }).templateSkip, null, 'スキップでないロットに印を付けている');
});
