import test from 'node:test';
import assert from 'node:assert/strict';
import { incompleteCloseInfo, reopenIncompleteTasks } from '../incompleteClose.js';
import { skipTaskKeepingRecord } from '../skipKeepingRecord.js';
import { assertSafeLotSave } from '../workTimeGuard.js';

const close = (t) => skipTaskKeepingRecord(t, { nowMs: 2000000, reason: '部品待ち', by: '高橋' });
const lot = {
  id: 'L1', incompleteReason: '部品待ち', incompleteResponsible: '高橋',
  steps: [{ id: 's1', title: 'A' }],
  tasks: {
    's1-0': { status: 'completed', duration: 60 },
    's1-1': close(null),
    's1-2': close({ status: 'paused', duration: 45, firstStartTime: 1000 }),
    's1-3': { status: 'skipped', skipReason: '該当なし(対象外)' },
  },
};
test('未完了で閉じた数・理由・責任者(ふつうの該当なしは数えない)', () => {
  const r = incompleteCloseInfo(lot);
  assert.equal(r.count, 2);
  assert.equal(r.reason, '部品待ち');
  assert.equal(r.by, '高橋');
  assert.equal(incompleteCloseInfo({}).count, 0);
});
test('復帰: 時間があれば一時停止・無ければ未着手。時間は残る', () => {
  const p = reopenIncompleteTasks(lot);
  assert.deepEqual(Object.keys(p).sort(), ['s1-1', 's1-2']);
  assert.equal(p['s1-1'].status, 'waiting');
  assert.equal(p['s1-2'].status, 'paused');
  assert.equal(p['s1-2'].duration, 45);
  assert.equal(p['s1-2'].firstStartTime, 1000);
});
test('復帰: まだ直していないNGは、NGのまま戻る', () => {
  const p = reopenIncompleteTasks({ tasks: { 's1-0': close({ status: 'ng', ngReason: 'キズ', duration: 30 }) } });
  assert.equal(p['s1-0'].status, 'ng');
  assert.equal(p['s1-0'].duration, 30);
});
test('復帰の保存は、作業時間の関所で止まらない', () => {
  assert.doesNotThrow(() => assertSafeLotSave(lot, { status: 'paused', tasks: reopenIncompleteTasks(lot) }));
});
