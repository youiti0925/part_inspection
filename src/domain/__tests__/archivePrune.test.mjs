// 消したロットが過去の控えに残らない: 控え[L]+購読[] → 今は L が残る / drop で消える / restore で元の位置
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropFromArchive, restoreToArchive } from '../archivePrune.js';
// 一覧の作り方(控えと購読を id で合わせる・後勝ち・並びは最初に出た順)を写した物。3つのアプリの mergeLotSets / mergeLotsById / Map の合わせ方と同じ
const mergeLotSets = (...sets) => { const m = new Map(); for (const set of sets) for (const l of (set || [])) m.set(l.id, l); return [...m.values()]; };

const A = { id: 'a' }, L = { id: 'L' }, C = { id: 'c' };

test('今の姿: 控え[L]・購読[]のまま合わせると L が残る(不具合の再現)', () => {
  assert.deepEqual(mergeLotSets([A, L, C], [], []).map((r) => r.id), ['a', 'L', 'c']);
});
test('drop すると残らない', () => {
  const { rows, removed } = dropFromArchive([A, L, C], 'L');
  assert.deepEqual(mergeLotSets(rows, [], []).map((r) => r.id), ['a', 'c']);
  assert.deepEqual(removed, { row: L, index: 1 });
});
test('該当なしは同じ配列(再描画を起こさない)', () => {
  const rows = [A, C];
  const r = dropFromArchive(rows, 'L');
  assert.equal(r.rows, rows); assert.equal(r.removed, null);
});
test('restore は元の位置へ・二重には入れない', () => {
  const { rows, removed } = dropFromArchive([A, L, C], 'L');
  const back = restoreToArchive(rows, removed);
  assert.deepEqual(back.map((r) => r.id), ['a', 'L', 'c']);
  assert.equal(restoreToArchive(back, removed), back);
  assert.equal(restoreToArchive(rows, null), rows);
});
test('数字の id と文字の id を同じ物として扱う', () => {
  assert.equal(dropFromArchive([{ id: 5 }], '5').rows.length, 0);
});

import { bindArchiveSetter, dropArchiveLot, restoreArchiveLot } from '../archivePrune.js';
test('口: 預けた setter 経由で drop → restore(関数形の更新)', () => {
  let rows = [A, L, C];
  const off = bindArchiveSetter((f) => { rows = typeof f === 'function' ? f(rows) : f; });
  dropArchiveLot('L'); assert.deepEqual(rows.map((r) => r.id), ['a', 'c']);
  restoreArchiveLot('L'); assert.deepEqual(rows.map((r) => r.id), ['a', 'L', 'c']);
  restoreArchiveLot('L'); assert.equal(rows.length, 3);
  off(); dropArchiveLot('a'); assert.equal(rows.length, 3); // 預けていない時は何もしない
});

import { dropFromArchiveRef, restoreToArchiveRef } from '../archivePrune.js';
test('ref 版: 外した時だけ onChange・失敗で戻すと元の位置・無い id は何もしない', () => {
  const ref = { current: [A, L, C] };
  let n = 0; const on = () => { n += 1; };
  assert.equal(dropFromArchiveRef(ref, 'zzz', on), null); assert.equal(n, 0);
  const removed = dropFromArchiveRef(ref, 'L', on);
  assert.deepEqual(ref.current.map((r) => r.id), ['a', 'c']); assert.equal(n, 1);
  restoreToArchiveRef(ref, removed, on);
  assert.deepEqual(ref.current.map((r) => r.id), ['a', 'L', 'c']); assert.equal(n, 2);
  restoreToArchiveRef(ref, null, on); assert.equal(n, 2);
  assert.equal(dropFromArchiveRef({ current: 'idle' }, 'L', on), null);
});

import { withTombArchiveDrop } from '../archivePrune.js';
test('Q の包み: ロットの墓標の読み直しの前に onLot(id)・他の列と他の動きは素通し・onLot が落ちても続く', async () => {
  const calls = [];
  const Q = { watchQuery: 'w', refreshDocFromServer: async (ns, col, id) => { calls.push(`refresh:${col}:${id}`); return 'ok'; } };
  const W = withTombArchiveDrop(Q, (id) => calls.push(`drop:${id}`));
  assert.equal(W.watchQuery, 'w');
  assert.equal(await W.refreshDocFromServer('ns', 'lots', 7), 'ok');
  await W.refreshDocFromServer('ns', 'workers', 'x');
  assert.deepEqual(calls, ['drop:7', 'refresh:lots:7', 'refresh:workers:x']);
  const W2 = withTombArchiveDrop(Q, () => { throw new Error('boom'); });
  assert.equal(await W2.refreshDocFromServer('ns', 'lots', 8), 'ok');
});
