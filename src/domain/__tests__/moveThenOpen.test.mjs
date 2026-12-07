// 目的: 「移る」の開くタイミング(サーバの返事を待たない道)と、担当を埋める書き込みを固定する。
// 確かめ方: node --test このファイル
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { moveThenOpen, REFLECT_MAX_MS, AFTER_ACK_MS, fillWorkerThenSwitch } from '../moveThenOpen.js';

const clock = () => {
  let now = 0; const q = [];
  return {
    setT: (fn, ms) => q.push({ at: now + ms, fn }),
    run: (ms) => { const end = now + ms; for (;;) { q.sort((a, b) => a.at - b.at); if (!q.length || q[0].at > end) break; const j = q.shift(); now = j.at; j.fn(); } now = end; },
  };
};
const rig = (over = {}) => {
  const c = clock(); const log = { opts: [], opened: 0, failed: [] };
  const state = { reflected: false };
  const args = { handover: false, isReflected: () => state.reflected, open: () => { log.opened += 1; }, onFail: (e) => log.failed.push(e), setT: c.setT,
    save: async (o) => { log.opts.push(o); return { released: true }; }, ...over };
  return { c, log, state, args };
};

test('MO1 送信の列に入って手元に映ったら、返事を待たず開く', async () => {
  const r = rig(); r.state.reflected = true;
  await moveThenOpen(r.args);
  assert.equal(r.log.opened, 1);
  assert.equal(r.log.opts[0].releaseOnEnqueue, true);
});
test('MO2 手元に映る前は開かない(前のエリアの担当で画面が始まらない)', async () => {
  const r = rig(); await moveThenOpen(r.args);
  r.c.run(200); assert.equal(r.log.opened, 0);
  r.state.reflected = true; r.c.run(20); assert.equal(r.log.opened, 1);
});
test('MO3 返事が来ず手元にも映らなくても、上限を過ぎたら開く・後から返事が来ても2回開かない', async () => {
  const r = rig(); await moveThenOpen(r.args);
  r.c.run(REFLECT_MAX_MS + 100); assert.equal(r.log.opened, 1);
  r.log.opts[0].onAck({ ackMs: 1 }); r.c.run(1000); assert.equal(r.log.opened, 1);
});
test('MO4 手元に映らない時(購読を外している間)は、サーバの返事の 100ms 後に開く', async () => {
  const r = rig(); await moveThenOpen(r.args);
  r.log.opts[0].onAck({ ackMs: 1 }); r.c.run(AFTER_ACK_MS); assert.equal(r.log.opened, 1);
  r.c.run(REFLECT_MAX_MS * 2); assert.equal(r.log.opened, 1);
});
test('MO5 引き継ぎは今まで通り: 指定を付けず返事まで待ち、100ms 後に開く', async () => {
  let done; const r = rig({ handover: true });
  r.args.save = (o) => { r.log.opts.push(o); return new Promise((res) => { done = res; }); };
  r.state.reflected = true;
  const p = moveThenOpen(r.args);
  r.c.run(10000); assert.equal(r.log.opened, 0, '返事の前に開いた');
  done(); await p;
  assert.equal(r.log.opts[0], undefined);
  assert.equal(r.log.opened, 0); r.c.run(AFTER_ACK_MS); assert.equal(r.log.opened, 1);
});
test('MO6 saveData が普通に返る道(社内版・放せない端末)は、手元に映っていればすぐ開く・映る前は開かない', async () => {
  const r = rig(); r.args.save = async () => undefined; r.state.reflected = true;
  await moveThenOpen(r.args);
  assert.equal(r.log.opened, 1);
  const s = rig(); s.args.save = async () => undefined;
  await moveThenOpen(s.args);
  assert.equal(s.log.opened, 0); s.state.reflected = true; s.c.run(20); assert.equal(s.log.opened, 1);
});
test('MO7 その場の失敗は知らせて、今まで通り開く', async () => {
  const r = rig(); r.args.save = async () => { throw new Error('x'); };
  await moveThenOpen(r.args);
  assert.equal(r.log.failed.length, 1); r.c.run(AFTER_ACK_MS); assert.equal(r.log.opened, 1);
});
const fill = (over = {}) => {
  const c = clock(); const log = { saved: [], opened: 0 }; const lots = {};
  const args = { ids: ['t', 'cur'], workerId: 'w1', lotById: (id) => lots[id], open: () => { log.opened += 1; }, setT: c.setT,
    save: (col, id, data) => { log.saved.push([col, id, data]); return new Promise(() => {}); }, ...over };
  return { c, log, lots, args };
};
test('FS1 返事が来なくても、2件とも書いて手元に映ったら移る(担当だけを書く)', async () => {
  const r = fill(); await fillWorkerThenSwitch(r.args);
  assert.deepEqual(r.log.saved, [['lots', 't', { workerId: 'w1' }], ['lots', 'cur', { workerId: 'w1' }]]);
  r.lots.t = { workerId: 'w1' }; r.c.run(100); assert.equal(r.log.opened, 0, '片方だけで移った');
  r.lots.cur = { workerId: 'w1' }; r.c.run(20); assert.equal(r.log.opened, 1);
});
test('FS2 書く物が無ければ何も書かずにすぐ移る', async () => {
  const r = fill({ ids: [] }); await fillWorkerThenSwitch(r.args);
  assert.equal(r.log.opened, 1); assert.equal(r.log.saved.length, 0);
});
test('FS3 保存が断られても(手元に映らない)、少し待って移る・2回は移らない', async () => {
  const r = fill({ save: () => Promise.reject(new Error('x')) });
  await fillWorkerThenSwitch(r.args);
  await new Promise((res) => setImmediate(res));
  r.c.run(AFTER_ACK_MS); assert.equal(r.log.opened, 1);
  r.c.run(REFLECT_MAX_MS * 2); assert.equal(r.log.opened, 1);
});
test('FS4 配線: 移る所が使い、作業時間の保存(閉じるのと同じ保存)は今まで通り先に確かめる', () => {
  const app = fs.readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const i = app.indexOf('const switchToLot = async (targetId) => {');
  const body = app.slice(i, app.indexOf('\n  };\n', i));
  assert.ok(body.indexOf('result = await settleSaveBriefly(onSave(') < body.indexOf('await fillWorkerThenSwitch('));
  assert.ok(body.includes("if (result === 'error')"));
  assert.ok(!/await saveData\(|await settleOrQueued\(saveData/.test(body));
});
