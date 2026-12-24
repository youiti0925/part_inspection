import test from 'node:test';
import assert from 'node:assert/strict';
import { lotTakeoverInfo, locationAfterAssign } from '../lotTakeover.js';

const workers = [{ id: 'w1', name: '佐藤' }, { id: 'w2', name: '鈴木' }];

test('ほかの人の担当・作業中が分かる', () => {
  const r = lotTakeoverInfo({ workerId: 'w1', tasks: { 's-0': { status: 'processing', workerName: '佐藤' } } }, workers, 'w2');
  assert.equal(r.ownerName, '佐藤');
  assert.equal(r.changesOwner, true);
  assert.deepEqual(r.othersWorking, ['佐藤']);
});
test('自分の担当・自分の作業中なら引き継ぎにならない', () => {
  const r = lotTakeoverInfo({ workerId: 'w2', tasks: { 's-0': { status: 'processing', workerId: 'w2' } } }, workers, 'w2');
  assert.equal(r.changesOwner, false);
  assert.deepEqual(r.othersWorking, []);
});
test('担当なし・消えた担当者・記録なしでも落ちない', () => {
  assert.equal(lotTakeoverInfo({ workerId: 'zz' }, workers, 'w1').changesOwner, false);
  assert.equal(lotTakeoverInfo(null, null).ownerName, '');
});
test('入荷待ちは担当を決めただけでは動かない', () => {
  assert.equal(locationAfterAssign({ location: 'arrival' }), 'arrival');
  assert.equal(locationAfterAssign({ location: 'completed' }), 'completed');
  assert.equal(locationAfterAssign({ location: 'zone-9' }), 'planned');
  assert.equal(locationAfterAssign({}), 'planned');
  assert.equal(lotTakeoverInfo({ location: 'arrival' }, workers).notArrived, true);
});
