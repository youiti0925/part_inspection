// 「ほぼ毎回飛ばす工程」の数え(skipHistory.js)。2026-12-15 H4: 抜取スキップのロットを混ぜない。
import test from 'node:test';
import assert from 'node:assert/strict';
import { skipHistoryOf } from '../skipHistory.js';

const templates = [{ id: 'T1', name: 'テンプレ1', steps: [{ id: 's1', title: '検査' }] }];
const mk = (i, task) => ({ id: `L${i}`, templateId: 'T1', tasks: { 's1-0': task } });

test('H4 templateSkipped のタスクは「ほぼ毎回飛ばす」にも完了にも数えない', () => {
  const sampled = [1, 2, 3, 4, 5].map((i) => mk(i, { status: 'skipped', samplingSkipped: true, templateSkipped: true }));
  const full = [6, 7].map((i) => mk(i, { status: 'completed', duration: 600 }));
  assert.deepEqual(skipHistoryOf({ lots: [...sampled, ...full], templates }).keys, [], '抜取で飛ばしたロットを「該当なし」と数えている');
});

test('H4 対照: 本物の該当なし(templateSkipped なしの skipped)は今まで通り数える', () => {
  const na = [1, 2, 3].map((i) => mk(i, { status: 'skipped', profileSkipped: true }));
  assert.equal(skipHistoryOf({ lots: na, templates }).keys.length, 1);
});
