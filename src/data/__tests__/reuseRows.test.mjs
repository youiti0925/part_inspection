// 目的: 変わっていない行を作り直さず、古い内容も残さない事を固定する(このアプリのロットの購読の口を通して)。
// 確かめ方: node --test このファイル
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rowsListener, reuseByData, reusing } from '../reuseRows.js';
import { createFirebaseBackend, createProvider, ROW_DOCID_WINS } from '../provider.js';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

let made = 0;
const doc = (id, data) => ({ id, data: () => { made += 1; return { ...data }; } });
const snap = (docs, changed = [], metadata = {}) => ({ docs, metadata, docChanges: () => changed.map((id) => ({ doc: { id } })) });
const open = (reuse = true) => {
  const got = []; const next = rowsListener((rows) => got.push(rows), ROW_DOCID_WINS, reuse);
  return { got, next };
};
const first = () => { const l = open(); l.next(snap([doc('a', { v: 1 }), doc('b', { v: 1 })], ['a', 'b'])); return l; };

test('RR1 変わった行だけ作り直す', () => {
  const l = first(); made = 0;
  l.next(snap([doc('a', { v: 2 }), doc('b', { v: 1 })], ['a']));
  assert.equal(made, 1);
  assert.equal(l.got[1][0].v, 2);
  assert.equal(l.got[1][1], l.got[0][1]);
});
test('RR2 印だけの変化(控え→サーバ・未送信の印)は1件も作らない', () => {
  const l = first(); made = 0;
  l.next(snap([doc('a', { v: 1 }), doc('b', { v: 1 })], [], { fromCache: false, hasPendingWrites: false }));
  assert.equal(made, 0);
  assert.deepEqual(l.got[1].map((r, i) => r === l.got[0][i]), [true, true]);
});
test('RR3 サーバ時刻の確定(変更として届く)は新しい値になる', () => {
  const l = open();
  l.next(snap([doc('a', { updatedAt: null })], ['a']));
  l.next(snap([doc('a', { updatedAt: 123 })], ['a']));
  assert.equal(l.got[1][0].updatedAt, 123);
});
test('RR4 消えた行は出ない・同じ id で入り直したら新しい内容', () => {
  const l = first();
  l.next(snap([doc('b', { v: 1 })], ['a']));
  assert.deepEqual(l.got[1].map((r) => r.id), ['b']);
  l.next(snap([doc('a', { v: 9 }), doc('b', { v: 1 })], ['a']));
  assert.equal(l.got[2][0].v, 9);
});
test('RR5 名指しが無くても、一度消えた行の古い内容は残さない', () => {
  const l = first();
  l.next(snap([doc('b', { v: 1 })], ['a']));
  l.next(snap([doc('a', { v: 7 }), doc('b', { v: 1 })], []));
  assert.equal(l.got[2][0].v, 7);
});
test('RR6 並びが変わっても id で対応し、通知の順で返す', () => {
  const l = first();
  l.next(snap([doc('b', { v: 1 }), doc('a', { v: 1 })], []));
  assert.equal(l.got[1][0], l.got[0][1]);
  assert.equal(l.got[1][1], l.got[0][0]);
});
test('RR7 張り直し(絞り込みや控え/サーバの切り替え)は控えを持ち越さない', () => {
  const a = first(); const b = open();
  b.next(snap([doc('a', { v: 5 })], ['a']));
  assert.equal(b.got[0][0].v, 5);
  assert.notEqual(b.got[0][0], a.got[0][0]);
});
test('RR8 docChanges の無い保管庫・指定の無い購読は毎回作る', () => {
  const l = open(); const s = { docs: [doc('a', { v: 1 })] };
  l.next(s); l.next(s); assert.notEqual(l.got[0][0], l.got[1][0]);
  const off = open(false); off.next(snap([doc('a', { v: 1 })], [])); off.next(snap([doc('a', { v: 1 })], []));
  assert.notEqual(off.got[0][0], off.got[1][0]);
});
test('RR9 社内版へ渡す指定: reuseRows の購読だけ、中身の物が同じ行を使い回す', () => {
  assert.equal(reusing(undefined), undefined);
  const plain = { x: 1 }; assert.equal(reusing(plain), plain);
  const o = reusing({ reuseRows: true });
  const data = { v: 1 }; const d = { id: 'a', data: () => data };
  assert.equal(o.map(d), o.map(d));
  const m = reuseByData(ROW_DOCID_WINS); const first = m(d);
  const changed = { v: 2 }; assert.equal(m({ id: 'a', data: () => changed }).v, 2); assert.equal(m(d), first);
});
test('RR10 部品のロットの口: watchCollection の reuseRows が効き、ロットの購読3本が指定している', () => {
  let push;
  const nop = () => ({});
  const fsFake = { collection: nop, doc: nop, setDoc: nop, deleteDoc: nop, getDocs: nop, getDoc: nop, serverTimestamp: nop, deleteField: nop, updateDoc: nop, runTransaction: nop,
    onSnapshot: (ref, ...a) => { push = a.find((x) => typeof x === 'function'); return () => {}; }, query: nop, where: nop, orderBy: nop, limit: nop };
  const be = createFirebaseBackend({}, fsFake);
  const got = [];
  be.watchCollection('n', 'lots', (rows) => got.push(rows), { reuseRows: true });
  push(snap([doc('a', { v: 1 })], ['a'])); push(snap([doc('a', { v: 1 })], []));
  assert.equal(got[1][0], got[0][0]);
  assert.equal(read('../../App.jsx').split(', reuseRows: true });').length - 1, 3);
});
test('RR12 社内版の道: 保管庫が PocketBase の時だけ行の作り方を差し替えて渡す', () => {
  const seen = [];
  const be = (kind) => ({ kind, watchCollection: (ns, col, cb, opts) => seen.push(opts) });
  for (const kind of ['pocketbase', 'firebase']) {
    const backends = { firebase: be(kind), pocketbase: be(kind) };
    createProvider({ backends }).watchCollection('parts-inspection-v1', 'lots', () => {}, { reuseRows: true });
  }
  assert.equal(typeof seen[0].map, 'function');
  assert.equal(seen[1].map, undefined);
});
