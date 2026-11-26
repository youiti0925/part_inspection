import test from 'node:test';
import assert from 'node:assert/strict';
import { tapFs, getLive, readRing } from '../../platform/connHealthRecorder.js';
import { summarize } from '../../domain/connHealthJudge.js';

// 偽の fs: 呼ばれた引数をそのまま控え、解除関数を返す
const fake = () => {
  const calls = [];
  const un = () => { un.n = (un.n || 0) + 1; return 'unsub-result'; };
  const fs = {
    onSnapshot: function () { calls.push([...arguments]); return un; },
    getDocFromServer: function () { calls.push(['gdfs', ...arguments]); return Promise.resolve({ id: 'x' }); },
    getDocs: () => 'docs', collection: () => 'col',
  };
  return { fs, calls, un };
};
const colRef = (id) => ({ type: 'collection', id });
const snap = (fromCache, size = 3) => ({ metadata: { fromCache }, size });

test('T01 onSnapshot と getDocFromServer 以外はそのまま返す', () => {
  const { fs } = fake();
  const t = tapFs(fs);
  assert.equal(t.getDocs, fs.getDocs);
  assert.equal(t.collection, fs.collection);
  assert.notEqual(t.onSnapshot, fs.onSnapshot);
});
test('T02 引数の数と形が元と同じ(options の有無・onError の有無)', () => {
  const { fs, calls } = fake();
  const t = tapFs(fs);
  const ref = colRef('lots'); const next = () => {}; const err = () => {}; const opts = { includeMetadataChanges: true };
  t.onSnapshot(ref, next); t.onSnapshot(ref, next, err); t.onSnapshot(ref, opts, next); t.onSnapshot(ref, opts, next, err);
  assert.deepEqual(calls.map((c) => c.length), [2, 3, 3, 4]);
  assert.equal(calls[0][0], ref); assert.equal(calls[2][1], opts); assert.equal(calls[3][1], opts);
  assert.equal(typeof calls[0][1], 'function'); assert.equal(typeof calls[1][2], 'function');
  assert.equal(typeof calls[2][2], 'function'); assert.equal(typeof calls[3][3], 'function');
});
test('T03 onError を渡さなければ渡さない・渡した onError は呼ばれ戻り値も同じ', () => {
  const { fs, calls } = fake();
  const t = tapFs(fs);
  t.onSnapshot(colRef('a1'), () => {});
  assert.equal(calls[0].length, 2);
  let got = null;
  t.onSnapshot(colRef('a2'), () => {}, (e) => { got = e; return 'ret'; });
  assert.equal(calls[1][2]({ code: 'unavailable' }), 'ret');
  assert.equal(got.code, 'unavailable');
});
test('T04 解除関数は呼べて、元の解除が1回呼ばれ戻り値も同じ', () => {
  const { fs, un } = fake();
  const t = tapFs(fs);
  const u = t.onSnapshot(colRef('a3'), () => {});
  assert.equal(typeof u, 'function');
  assert.equal(u(), 'unsub-result');
  assert.equal(un.n, 1);
});
test('T05 next は元のまま呼ばれ、観測が throw しても本体に影響しない', () => {
  const { fs, calls } = fake();
  const t = tapFs(fs);
  const seen = [];
  t.onSnapshot(colRef('b1'), (s) => { seen.push(s); return 'n'; });
  const wrapped = calls[0][1];
  assert.equal(wrapped(snap(false)), 'n');
  const evil = { get metadata() { throw new Error('boom'); } };
  assert.equal(wrapped(evil), 'n'); // 観測が壊れても next は呼ばれる
  assert.equal(seen.length, 2);
  assert.doesNotThrow(() => t.onSnapshot(null, () => {}));
});
test('T06 source:cache の購読は「控えだけ」の印で判定の外・includeMetadataChanges つきだけ判定に使う', () => {
  const { fs, calls } = fake();
  const t = tapFs(fs);
  t.onSnapshot(colRef('c_cache'), { source: 'cache', includeMetadataChanges: true }, () => {});
  t.onSnapshot(colRef('c_rel'), { includeMetadataChanges: true }, () => {});
  t.onSnapshot(colRef('c_plain'), () => {});
  calls.forEach((c) => { const n = c[c.length - 1]; void n; });
  calls[0][2](snap(true)); calls[1][2](snap(true)); calls[2][1](snap(true));
  const rows = Object.fromEntries(summarize(getLive(), Date.now()).map((r) => [r.name, r.kind]));
  assert.equal(rows.c_cache, '控えだけ');
  assert.equal(rows.c_rel, '判定に使う');
  assert.equal(rows.c_plain, '参考');
});
test('T07 観測者(next を持つ物)は素通し', () => {
  const { fs, calls } = fake();
  const t = tapFs(fs);
  const obs = { next() {}, error() {} };
  t.onSnapshot(colRef('d1'), obs);
  assert.equal(calls[0][1], obs);
});
test('T08 getDocFromServer は素通しで同じ Promise の結果が返る', async () => {
  const { fs } = fake();
  const t = tapFs(fs);
  assert.deepEqual(await t.getDocFromServer({ type: 'document', id: 'config', parent: { id: 'settings' } }), { id: 'x' });
});
test('T09 記録に個人情報が入らない(エラーの文・置き場の名前)', () => {
  const { fs, calls } = fake();
  const t = tapFs(fs);
  t.onSnapshot(colRef('lots'), () => {}, () => {});
  calls[0][2]({ code: 'firestore/unavailable', message: '品名ABC 山田太郎 4500012345 failed' });
  const txt = JSON.stringify(readRing());
  assert.ok(!txt.includes('山田') && !txt.includes('4500012345') && !txt.includes('品名'));
});
