// 本物の LiveNow を react-dom で動かす試験: 秒の表示だけが毎秒更新され、親(作業画面の本体の代わり)は描き直されない。
// DOM は無いので、入れ物と文字ノードだけの偽物を用意して文字の書き換えを記録する。
import test, { mock, after } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import LiveNow, { clockSplitFlag, tickerStats, CLOCK_SPLIT_KEY } from '../../workscreen/LiveNow.js';

const textLog = [];
globalThis.window = globalThis.window || globalThis;
globalThis.document = globalThis.document || { activeElement: null, addEventListener() {}, removeEventListener() {}, nodeType: 9, createTextNode: (t) => { const n = { nodeType: 3, _v: t, get nodeValue() { return this._v; }, set nodeValue(v) { this._v = v; textLog.push(String(v)); }, get textContent() { return this._v; }, set textContent(v) { this._v = v; textLog.push(String(v)); } }; textLog.push(String(t)); return n; }, createElement: () => ({ setAttribute() {}, style: {} }) };
globalThis.HTMLIFrameElement = globalThis.HTMLIFrameElement || class {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// react の act が MessageChannel を開けっぱなしにする(試験が終わらなくなる)ので、覚えて最後に閉じる
const OrigMC = globalThis.MessageChannel;
const channels = [];
globalThis.MessageChannel = class extends OrigMC { constructor() { super(); channels.push(this); } };
after(() => { channels.forEach((c) => { try { c.port1.close(); c.port2.close(); } catch { /* 閉じ済み */ } }); });
const { createRoot } = await import('react-dom/client');

const T0 = 1_000_000;
const mmss = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
const container = () => ({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {}, insertBefore() {}, ownerDocument: globalThis.document, childNodes: [], firstChild: null });

const runCase = async ({ tick, copies = 1 }) => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: T0 });
  try {
    let parent = 0;
    const Parent = () => {
      parent++;
      return React.createElement(React.Fragment, null, Array.from({ length: copies }, (_, i) =>
        React.createElement(LiveNow, { key: i, tick }, (n) => mmss(Math.floor((n - T0) / 1000)))));
    };
    textLog.length = 0;
    const root = createRoot(container());
    await React.act(async () => { root.render(React.createElement(Parent)); });
    const mid = tickerStats();
    for (let i = 0; i < 10; i++) await React.act(async () => { mock.timers.tick(1000); });
    const times = textLog.slice();
    await React.act(async () => { root.unmount(); });
    return { parent, times, mid, end: tickerStats() };
  } finally { mock.timers.reset(); }
};

test('tick=true: 親は1回だけ描き、秒の表示は毎秒進む', async () => {
  const r = await runCase({ tick: true });
  assert.equal(r.parent, 1);
  for (const t of ['00:01', '00:05', '00:10']) assert.ok(r.times.includes(t), `${t} が無い: ${r.times.join(',')}`);
  assert.equal(r.times.at(-1), '00:10');
});

test('tick=false: 10秒たっても自分では更新しない', async () => {
  const r = await runCase({ tick: false });
  assert.deepEqual(r.times, ['00:00']);
  assert.equal(r.mid.running, false);
});

test('2つ置いても時計は1本・外すと止まる', async () => {
  const r = await runCase({ tick: true, copies: 2 });
  assert.deepEqual(r.mid, { subscribers: 2, running: true });
  assert.deepEqual(r.end, { subscribers: 0, running: false });
});

test("端末の旗: '0' の端末だけ OFF", () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const set = (v) => Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => (k === CLOCK_SPLIT_KEY ? v : null) } });
  try {
    set(null); assert.equal(clockSplitFlag(), true);
    set('0'); assert.equal(clockSplitFlag(), false);
    set('1'); assert.equal(clockSplitFlag(), true);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
  }
});
