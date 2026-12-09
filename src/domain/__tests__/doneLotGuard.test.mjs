// 完了した列のロットに「作業中/一時停止」を書き戻さない関所の試験(2026-12-09)。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { guardDoneLot } from '../doneLotGuard.js';
import { codeOf } from './_code.mjs';

const done = { id: 'L', location: 'completed', status: 'completed' };
const tasks = { 'a-0': { status: 'completed', duration: 60 } };

for (const status of ['processing', 'paused']) {
  test(`DG-1 完了済みへの ${status} の書き込みは status と時計が外れ、tasks などは残る`, () => {
    const out = guardDoneLot(done, { status, workStartTime: 1, lastPausedAt: 2, totalWorkTime: 3, tasks, measurementResults: { a: 1 }, workerId: 'w1' });
    assert.deepEqual(out, { tasks, measurementResults: { a: 1 }, workerId: 'w1' });
  });
}

test('DG-2 status の無い保存でも時計は書き戻さない / 外して空なら空', () => {
  assert.deepEqual(guardDoneLot(done, { workStartTime: 1, tasks }), { tasks });
  assert.deepEqual(guardDoneLot(done, { status: 'processing' }), {});
});

test('DG-3 完了の確定は通る', () => {
  const p = { status: 'completed', location: 'completed', totalWorkTime: 9, workStartTime: 1, tasks };
  assert.equal(guardDoneLot(done, p), p);
});

test('DG-4 完了列から戻す書き込みは通る', () => {
  const p = { status: 'paused', location: 'planned', completedAt: null };
  assert.equal(guardDoneLot(done, p), p);
});

test('DG-5 未完了のロットは何も変えない(completedAt が残っていても)', () => {
  const p = { status: 'processing', workStartTime: 1, totalWorkTime: 3, tasks };
  for (const location of ['planned', 'arrival', undefined]) assert.equal(guardDoneLot({ location, completedAt: 5 }, p), p);
  assert.equal(guardDoneLot(undefined, p), p);
});

test('DG-6 作業画面の保存の入口が関所を通っている', () => {
  const app = codeOf(fileURLToPath(new URL('../../App.jsx', import.meta.url)));
  assert.ok(app.includes('const payload = guardDoneLot(lotNowRef.current, payloadIn);'), '作業画面の onSave');
  assert.ok(app.includes('guardDoneLot(l, { tasks: r.tasks'), '掛け持ちの後追い');
});
