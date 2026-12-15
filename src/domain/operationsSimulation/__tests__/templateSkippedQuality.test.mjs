// 🧾 操業シミュレーション: 抜取判定で丸ごとスキップした登録済みロットの数え(inputQuality.templateSkipped)。2026-12-15。
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInput } from '../normalizeInput.js';

const NOW = new Date(2026, 11, 15, 8, 30).getTime();
const steps = [{ id: 's1', title: '検査', targetTime: 600 }, { id: 's2', title: '梱包', targetTime: 300 }];
const doneAll = { 's1-0': { status: 'skipped', samplingSkipped: true, templateSkipped: true, duration: 0 }, 's1-1': { status: 'skipped', samplingSkipped: true, templateSkipped: true, duration: 0 },
  's2-0': { status: 'skipped', samplingSkipped: true, templateSkipped: true, duration: 0 }, 's2-1': { status: 'skipped', samplingSkipped: true, templateSkipped: true, duration: 0 } };
const mk = (id, model, extra = {}) => ({ id, model, status: 'waiting', location: 'arrival', quantity: 2, templateId: 'T', dueDate: '2026-12-25', entryAt: NOW - 3600000, steps, tasks: {}, ...extra });
const run = (lots) => normalizeInput({ lots, templates: [{ id: 'T', name: 'T', steps }], workers: [{ name: '尾田' }], settings: {}, now: NOW, horizonDays: 14, scenario: {} });

test('TQ1 inputQuality.templateSkipped の件数・品目別・分は、抜取で流した登録済みロットと一致する・残り分は変わらない', () => {
  const skipA = mk('A', 'SS-100', { templateSkip: { skip: true, unit: 'item' }, tasks: doneAll });
  const skipB = mk('B', 'SS-100', { templateSkip: { skip: true, unit: 'template' }, tasks: doneAll });
  const full = mk('C', 'ZZ-1');
  const q = run([skipA, skipB, full]).inputQuality.templateSkipped;
  assert.equal(q.lotCount, 2); assert.deepEqual(q.byItem, { 'SS-100': 2 });
  assert.equal(q.minutesByTarget, 2 * ((600 + 300) * 2) / 60, '分は 目標時間×台数(参考)');
  // 残り分は templateSkip の印の有無で変わらない(0分で数えるのは tasks の skipped=isDoneTask・ここは数えるだけ)
  const withMark = run([skipA]).lots[0], noMark = run([{ ...skipA, templateSkip: undefined }]).lots[0];
  assert.deepEqual(withMark.steps, noMark.steps, 'templateSkip の印で残りの工程が変わっている');
  assert.equal(run([full]).inputQuality.templateSkipped.lotCount, 0);
});
