// 裏の負荷計算の門(段1: 案A 作業画面の間は出さない + 案B 操作が止まってからアイドルで始める)の見張り
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BG_QUIET_MS, msUntilQuiet, noteActivity, lastActivityAt, installActivityListeners, scheduleWhenIdle } from '../bgPublishGate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const APP = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
const GATE = fs.readFileSync(path.join(ROOT, 'src/opsim/BgPublishGate.jsx'), 'utf8');

test('BG-1 操作から N 秒たつまでの残りを返す(たてば0・時計が戻っても N 秒を超えない・数でなければ0)', () => {
  assert.equal(BG_QUIET_MS, 10000);
  assert.equal(msUntilQuiet(1000, 1000, 10000), 10000);
  assert.equal(msUntilQuiet(4000, 1000, 10000), 7000);
  assert.equal(msUntilQuiet(11000, 1000, 10000), 0);
  assert.equal(msUntilQuiet(500, 1000, 10000), 10000, '時計が戻っても N 秒を超えて待たない');
  assert.equal(msUntilQuiet(NaN, 1000), 0);
});

test('BG-2 操作の記録: 入力イベントで最後の操作の時刻が進む・外すと進まない', () => {
  const ls = {}; const t = { addEventListener: (e, f) => { ls[e] = f; }, removeEventListener: (e) => { delete ls[e]; } };
  noteActivity(5);
  const off = installActivityListeners(t);
  assert.deepEqual(Object.keys(ls).sort(), ['keydown', 'pointerdown', 'touchstart', 'wheel']);
  ls.pointerdown();
  assert.ok(lastActivityAt() > 5);
  off();
  assert.deepEqual(Object.keys(ls), []);
  assert.doesNotThrow(() => installActivityListeners(null)());
});

test('BG-3 アイドルを待つ: requestIdleCallback が在ればそれ・取り消せる', () => {
  let called = 0; let cancelled = null;
  const g = { requestIdleCallback: (fn, o) => { assert.equal(o.timeout, 5000); fn(); return 7; }, cancelIdleCallback: (id) => { cancelled = id; } };
  const cancel = scheduleWhenIdle(() => { called += 1; }, g);
  assert.equal(called, 1);
  cancel();
  assert.equal(cancelled, 7);
});

test('BG-4 App の配線: 作業画面(executionLotId)の間は出さない・「最新にする」の受け(bgForce)は通す・旧い条件の字は残す', () => {
  assert.ok(APP.includes('{((bgLoadArmed && wantDailyLoadRefresh) || dlRefresh.bgForce) && ('), '試験が字で見る条件が消えた');
  const i = APP.indexOf('{((bgLoadArmed && wantDailyLoadRefresh) || dlRefresh.bgForce) && (');
  const block = APP.slice(i, APP.indexOf('<OperationsSimulationPanel ', i));
  assert.ok(block.includes('(!executionLotId || dlRefresh.bgForce) &&'), '作業画面の間は出さない門が無い');
  assert.ok(block.includes('<BgPublishGate force={!!dlRefresh.bgForce}>'), '操作が止まってから始める門が無い');
  assert.ok(APP.includes("import { BgPublishGate } from './opsim/BgPublishGate.jsx';"));
});

test('BG-5 門は 1秒周期(setInterval)を使わず・force は待たずに通す', () => {
  assert.ok(!/setInterval/.test(GATE));
  assert.ok(/force \|\| open/.test(GATE));
});
