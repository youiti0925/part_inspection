import test from 'node:test';
import assert from 'node:assert/strict';
import { findMeasureCautions, nearLimitOf, newFinalTranscripts, countOverwrites, cautionText } from '../measureCaution.js';

const inputs = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id.toUpperCase() }));

test('前回とちょうど10倍違う値は注意が出る', () => {
  const r = findMeasureCautions({ inputs, values: { a: '10.0012' }, pastValues: [{ a: '100.012' }] });
  assert.equal(r.length, 1);
  assert.match(cautionText(r[0]), /前回\(100\.012\)と桁が違います/);
});
test('前回と似た値・小さな振れの値では出さない', () => {
  assert.equal(findMeasureCautions({ inputs, values: { a: '100.02' }, pastValues: [{ a: '100.012' }] }).length, 0);
  assert.equal(findMeasureCautions({ inputs, values: { a: '0.01', b: '0.001', c: '-0.002', d: '0.02' }, pastValues: [{ a: '0.001', b: '0.01' }] }).length, 0);
});
test('前に同じ桁の値があった欄では出さない', () => {
  assert.equal(findMeasureCautions({ inputs, values: { a: '10.0' }, pastValues: [{ a: '100.012' }, { a: '10.01' }] }).length, 0);
});
test('前回が無くても、そろった値の中で1つだけ桁が違えば出る', () => {
  const r = findMeasureCautions({ inputs, values: { a: '100.012', b: '100.015', c: '100.01', d: '10.0013' } });
  assert.deepEqual(r.map((x) => x.id), ['d']);
});
test('種類の違う値が並ぶ画面(径と角度など)では出さない', () => {
  assert.equal(findMeasureCautions({ inputs, values: { a: '100.012', b: '45.02', c: '12.55', d: '1.255' } }).length, 0);
});
test('空・0・文字・選ぶ欄は見ない', () => {
  assert.equal(findMeasureCautions({ inputs: [{ id: 'a', inputType: 'combobox' }], values: { a: '10.0' }, pastValues: [{ a: '100.0123' }] }).length, 0);
  assert.equal(findMeasureCautions({ inputs, values: { a: '', b: '0', c: 'x' }, pastValues: [{ a: '100.012', b: '100.012', c: '100.012' }] }).length, 0);
  assert.equal(findMeasureCautions().length, 0);
});
test('規格の端に近い: 上の端・下の端・真ん中', () => {
  const cr = (result, lo = 99.98, hi = 100.02) => ({ result, lowerLimit: lo, upperLimit: hi, isOk: true });
  assert.equal(nearLimitOf(cr(100.018)), 'upper');
  assert.equal(nearLimitOf(cr(99.982)), 'lower');
  assert.equal(nearLimitOf(cr(100)), null);
});
test('下限0の規格では、0に近くても端と言わない', () => {
  assert.equal(nearLimitOf({ result: 0.0001, lowerLimit: 0, upperLimit: 0.02, isOk: true }), null);
  assert.equal(nearLimitOf({ result: 0.019, lowerLimit: 0, upperLimit: 0.02, isOk: true }), 'upper');
});
test('不合格・判定なし・片側だけの規格では何も出さない', () => {
  assert.equal(nearLimitOf({ result: 1, lowerLimit: 0, upperLimit: 0.5, isOk: false }), null);
  assert.equal(nearLimitOf({ result: 1, lowerLimit: null, upperLimit: null, isOk: null }), null);
  assert.equal(nearLimitOf({ result: 1, lowerLimit: -Infinity, upperLimit: 1.01, isOk: true }), null);
});
const ev = (idx, rows) => ({ resultIndex: idx, results: rows.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })) });
test('音声: 新しく言い終わった言葉だけを取る(前の数字とくっつかない)', () => {
  assert.deepEqual(newFinalTranscripts(ev(0, [['1.23', true]])), ['1.23']);
  assert.deepEqual(newFinalTranscripts(ev(1, [['1.23', true], ['4.56', true]])), ['4.56']);
  assert.deepEqual(newFinalTranscripts(ev(1, [['1.23', true], ['4.', false]])), []);
  assert.deepEqual(newFinalTranscripts(null), []);
});
test('上書きになる欄の数', () => {
  assert.equal(countOverwrites({ a: '1', b: '', c: '3' }, { a: '2', b: '5', c: '3' }, inputs), 1);
  assert.equal(countOverwrites({}, { a: '2' }, inputs), 0);
});
