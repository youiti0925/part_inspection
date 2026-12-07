// 裏の負荷計算の門(段1: 案A 作業画面の間は出さない + 案B 操作が止まってからアイドルで始める)の見張り
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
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

test('BG-4 App の配線: 作業画面(executionLotId)の間は止める(外さない)・「最新にする」の受け(bgForce)は通す・旧い条件の字は残す', () => {
  assert.ok(APP.includes('{((bgLoadArmed && wantDailyLoadRefresh) || dlRefresh.bgForce) && ('), '試験が字で見る条件が消えた');
  const i = APP.indexOf('{((bgLoadArmed && wantDailyLoadRefresh) || dlRefresh.bgForce) && (');
  const block = APP.slice(i, APP.indexOf('<OperationsSimulationPanel ', i));
  assert.ok(!/executionLotId\s*(\|\||&&)/.test(block), '作業画面で部品を外すと、書いた時刻を忘れて閉じるたびに書き直す');
  assert.ok(block.includes('<BgPublishGate force={!!dlRefresh.bgForce} paused={!!executionLotId}>'), '操作が止まってから始める門が無い');
  assert.ok(APP.includes("import { BgPublishGate } from './opsim/BgPublishGate.jsx';"));
});

test('BG-5 門は 1秒周期(setInterval)を使わず・force は待たずに通す', () => {
  assert.ok(!/setInterval/.test(GATE));
  assert.ok(/force \|\| \(open && !paused\)/.test(GATE));
});

// ── 本物の React と本物の「書く係」(useDailyLoadPublisher)で、作業画面の開け閉めと書き込みの回数を数える ──
async function rig(t) {
  const server = await createServer({ root: ROOT, configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  const { BgPublishGate } = await server.ssrLoadModule('/src/opsim/BgPublishGate.jsx');
  const quiet = await server.ssrLoadModule('/src/opsim/bgPublishGate.js');
  const { useDailyLoadPublisher, DailyLoadForceContext } = await server.ssrLoadModule('/src/opsim/dailyLoadRefresh.js');
  globalThis.window = globalThis.window || { HTMLIFrameElement: class {}, addEventListener: () => {}, removeEventListener: () => {} };
  const { default: React } = await import('react');
  const { createRoot } = (await import('react-dom/client')).default;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const nop = () => {};
  const doc = { nodeType: 9, addEventListener: nop, removeEventListener: nop };
  const root = createRoot({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: doc, addEventListener: nop, removeEventListener: nop });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  quiet.noteActivity(0);
  const writes = []; const computed = [];
  const publish = (d) => { writes.push(d); return true; };
  // 裏の部品の代わり。lots が変わった時だけ計算し直す(本物の盤と同じ作り)。
  function Child({ lots }) {
    const d = React.useMemo(() => { computed.push(lots); return { ok: true, fingerprint: `fp-${lots}` }; }, [lots]);
    useDailyLoadPublisher({ doc: d, shelfLoaded: true, publish, publishOnly: true });
    return null;
  }
  const state = { paused: false, force: false, lots: 1, job: null };
  const draw = async (patch = {}) => {
    Object.assign(state, patch);
    const value = { forceJob: state.job, screenOpen: false, onForcedDone: nop };
    await React.act(async () => {
      root.render(React.createElement(DailyLoadForceContext.Provider, { value },
        React.createElement(BgPublishGate, { force: state.force, paused: state.paused }, React.createElement(Child, { lots: state.lots }))));
    });
  };
  const pass = async (ms) => { for (let left = ms; left > 0; left -= 1000) await React.act(async () => { t.mock.timers.tick(Math.min(left, 1000)); }); };
  t.after(async () => { await React.act(async () => root.unmount()); await server.close(); });
  return { draw, pass, writes, computed };
}

test('BG-6 作業画面を5回開け閉めしても 書くのは1回(中身が同じなら増えない・止めている間は計算しない)', async (t) => {
  const { draw, pass, writes, computed } = await rig(t);
  await draw(); await pass(11000);
  assert.equal(writes.length, 1);
  for (let i = 0; i < 5; i += 1) { await draw({ paused: true }); await pass(15000); await draw({ paused: false }); await pass(11000); }
  assert.equal(writes.length, 1);
  assert.equal(computed.length, 1);
});

test('BG-7 変わった中身は、閉じて静かになってから計算し、前に書いてから5分あけて書く', async (t) => {
  const { draw, pass, writes, computed } = await rig(t);
  await draw(); await pass(11000);
  await draw({ paused: true }); await draw({ lots: 2 }); await pass(20000);
  assert.equal(computed.length, 1, '作業画面の間は計算しない');
  await draw({ paused: false }); await pass(11000);
  assert.equal(computed.length, 2);
  assert.equal(writes.length, 1, '5分たつまで書かない');
  await draw({ paused: true }); await draw({ paused: false });
  assert.equal(writes.length, 1, '開け閉めで間隔を飛ばさない');
  await pass(5 * 60 * 1000);
  assert.equal(writes.length, 2);
  assert.equal(writes[1].fingerprint, 'fp-2');
});

test('BG-8 作業画面の間の「最新にする」は、止める前の古い数字ではなく今の中身を送る', async (t) => {
  const { draw, pass, writes } = await rig(t);
  await draw(); await pass(11000);
  await draw({ paused: true }); await draw({ lots: 2 });
  await draw({ force: true, job: { reqId: 'r1' } });
  const sent = writes.filter((w) => w.answersReq === 'r1');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].fingerprint, 'fp-2');
  const n = writes.length;
  await draw({ force: false, job: null }); await pass(11000);
  assert.equal(writes.length, n);
});
