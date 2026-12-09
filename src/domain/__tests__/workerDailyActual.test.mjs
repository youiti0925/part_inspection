// 本日実績の「ロット側の時計」の数え方の試験(2026-12-09)。完了列・カスタム・前日までしか書かれていない時計は数えない。
import test from 'node:test';
import assert from 'node:assert/strict';
import { lotLiveSecondsInRange, workerWorkedSecondsInRange } from '../workerDailyActual.js';

const DAY = 24 * 60 * 60 * 1000;
const TODAY = new Date('2026-09-07T00:00:00').getTime();
const range = { fromMs: TODAY, toMs: TODAY + DAY - 1 };
const AT = (h, m = 0) => TODAY + h * 3600000 + m * 60000;

test('WD-9 完了列・カスタム・前日までしか書かれていないロットは、ロット側の時計を数えない', () => {
  const base = { id: 'L9', location: 'planned', status: 'processing', workerId: 'w1', workStartTime: AT(8), tasks: {} };
  const live = (lot) => lotLiveSecondsInRange(lot, AT(10), range.fromMs, range.toMs);
  assert.equal(live(base), 7200, '今日の逐次は今まで通り');
  assert.equal(live({ ...base, executionType: 'sequential' }), 7200);
  assert.equal(live({ ...base, location: 'completed' }), 0, '完了列');
  assert.equal(live({ ...base, executionType: 'custom' }), 0, 'カスタムは tasks 側で数える');
  const old = { ...base, workStartTime: TODAY - 27 * 3600000 };
  assert.equal(live(old), 0, '前日から回りっぱなし');
  assert.equal(live({ ...old, tasks: { 'a-0': { status: 'completed', endTime: TODAY - 3600000 } } }), 0);
  assert.equal(live({ ...old, tasks: { 'a-0': { status: 'completed', endTime: AT(9) } } }), 3600, '今日書かれた後は数える');
});

test('WD-10 本日実績の合計でも完了列の置き忘れは 0', () => {
  const lot = { id: 'L10', location: 'completed', status: 'processing', workerId: 'w1', workStartTime: TODAY - 27 * 3600000, tasks: {} };
  const r = workerWorkedSecondsInRange([lot], { workerId: 'w1', workerName: 'x', ...range, nowMs: AT(3) });
  assert.equal(r.liveSec, 0);
  assert.equal(r.totalSec, 0);
});
