import test from 'node:test';
import assert from 'node:assert/strict';
import { ringPush, sanitize, RING_MAX, RING_BYTES } from '../connHealth.js';
import { judge, allowAction, noteTick, summarize, LIMITS, T } from '../connHealthJudge.js';

const NOW = new Date(2026, 10, 25, 12, 0, 0).getTime();
const sub = (o = {}) => ({ name: 'lots', fromCache: false, fcTrueSince: 0, reliable: true, cacheOnly: false, errCode: '', dead: false, ...o });
const base = (o = {}) => ({ online: true, visible: true, pause: 'none', quotaBlocked: false, since: NOW - 10 * 60000, persistent: true, tabs: 1, unsent: 0, unsentSince: 0, history: [], pendingAct: null, subs: [sub()], ...o });
const stuck = (o = {}) => base({ subs: [sub({ fromCache: true, fcTrueSince: NOW - 100000 })], ...o });

test('C01 静かなだけ(fromCache=false・未送信0)は quiet・何もしない', () => {
  const r = judge(base(), NOW);
  assert.deepEqual([r.verdict, r.action], ['quiet', 'none']);
});
test('C02 オフライン・隠れ・⏸・429 は何もしない', () => {
  for (const o of [{ online: false }, { visible: false }, { pause: 'deep' }, { pause: 'hidden' }, { quotaBlocked: true }]) {
    const r = judge(stuck(o), NOW);
    assert.equal(r.action, 'none', JSON.stringify(o));
  }
  assert.equal(judge(stuck({ subs: [sub({ fromCache: true, fcTrueSince: NOW - 100000, errCode: 'resource-exhausted' })] }), NOW).action, 'none');
  assert.equal(judge(stuck({ subs: [sub({ errCode: 'permission-denied', dead: true })] }), NOW).action, 'none');
});
test('C03 起動・復帰・online から90秒以内は待つ', () => {
  assert.equal(judge(stuck({ since: NOW - 89000 }), NOW).action, 'none');
  assert.equal(judge(stuck({ since: NOW - 89000 }), NOW).signal, 'grace');
  assert.equal(judge(stuck({ since: NOW - 91000 }), NOW).action, 'net-cycle');
});
test('C04 fromCache=true が90秒続くと net-cycle(89秒ならまだ)', () => {
  assert.equal(judge(base({ subs: [sub({ fromCache: true, fcTrueSince: NOW - 89000 })] }), NOW).verdict, 'quiet');
  const r = judge(stuck(), NOW);
  assert.deepEqual([r.verdict, r.action], ['suspect', 'net-cycle']);
});
test('C05 他の購読が fromCache=false で届いているなら止まりと見ない', () => {
  const r = judge(base({ subs: [sub({ fromCache: true, fcTrueSince: NOW - 200000 }), sub({ name: 'settings', fromCache: false })] }), NOW);
  assert.equal(r.action, 'none');
});
test('C06 控えだけの購読・includeMetadataChanges の無い購読は判定の外', () => {
  assert.equal(judge(base({ subs: [sub({ fromCache: true, fcTrueSince: NOW - 200000, cacheOnly: true })] }), NOW).action, 'none');
  assert.equal(judge(base({ subs: [sub({ fromCache: true, fcTrueSince: NOW - 200000, reliable: false })] }), NOW).action, 'none');
});
test('C07 net-cycle の後60秒以内は待つ・5分以内の2回目は上限', () => {
  const h = [{ action: 'net-cycle', at: NOW - 30000 }];
  assert.equal(judge(stuck({ history: h }), NOW).signal, 'wait-after-act');
  assert.deepEqual(allowAction([{ action: 'net-cycle', at: NOW - 299000 }], 'net-cycle', NOW), { ok: false, reason: 'gap' });
  assert.equal(allowAction([{ action: 'net-cycle', at: NOW - 301000 }], 'net-cycle', NOW).ok, true);
});
test('C08 net-cycle の後60秒直らず未送信0 → resubscribe(張り直し)', () => {
  const r = judge(stuck({ history: [{ action: 'net-cycle', at: NOW - 61000 }] }), NOW);
  assert.deepEqual([r.verdict, r.action], ['stalled', 'resubscribe']);
});
test('C09 未送信があると張り直しを飛ばして札', () => {
  const r = judge(stuck({ unsent: 2, unsentSince: NOW - 1000, history: [{ action: 'net-cycle', at: NOW - 61000 }] }), NOW);
  assert.deepEqual([r.verdict, r.action], ['stalled', 'badge']);
});
test('C10 張り直しの後も直らないなら札(自動 reload はしない=action に reload は無い)', () => {
  const r = judge(stuck({ history: [{ action: 'net-cycle', at: NOW - 200000 }, { action: 'resubscribe', at: NOW - 61000 }] }), NOW);
  assert.equal(r.action, 'badge');
  for (const x of [stuck(), stuck({ unsent: 1 })]) assert.notEqual(judge(x, NOW).action, 'reload');
});
test('C11 1日の上限は12回・0時で数え直す', () => {
  const t0 = new Date(2026, 10, 25, 0, 0, 1).getTime();
  const many = Array.from({ length: 12 }, (_, i) => ({ action: 'net-cycle', at: t0 + i * 600000 }));
  const now = t0 + 12 * 600000 + 1000;
  assert.deepEqual(allowAction(many, 'net-cycle', now), { ok: false, reason: 'day' });
  assert.equal(allowAction(many.slice(1), 'net-cycle', now).ok, true); // 11回なら通る
  const next = new Date(2026, 10, 26, 0, 0, 5).getTime();
  assert.equal(allowAction(many, 'net-cycle', next).ok, true); // 0時で戻る
  assert.equal(LIMITS['net-cycle'].perDay, 12);
  assert.equal(LIMITS['net-cycle'].gapMs, 300000);
});
test('C12 1日の上限に当たったら止め直しはせず張り直しへ', () => {
  const t0 = new Date(2026, 10, 25, 0, 0, 1).getTime();
  const many = Array.from({ length: 12 }, (_, i) => ({ action: 'net-cycle', at: t0 + i * 1000 }));
  const r = judge(stuck({ history: many, since: t0 }), NOW);
  assert.equal(r.action, 'resubscribe');
});
test('C13 直った → signal=recovered(記録の側が act に「直った」を残す)', () => {
  const r = judge(base({ pendingAct: { action: 'net-cycle', at: NOW - 30000 }, history: [{ action: 'net-cycle', at: NOW - 30000 }] }), NOW);
  assert.deepEqual([r.verdict, r.signal, r.action], ['ok', 'recovered', 'none']);
});
test('C14 未送信が3分以上 → 永続の端末だけ net-cycle・永続でなければしない', () => {
  const o = { unsent: 1, unsentSince: NOW - 181000 };
  assert.equal(judge(base({ ...o }), NOW).action, 'net-cycle');
  assert.notEqual(judge(base({ ...o, persistent: false }), NOW).action, 'net-cycle');
  assert.equal(judge(base({ unsent: 1, unsentSince: NOW - 100000 }), NOW).verdict, 'quiet');
});
test('C15 永続でなく未送信がある時は fromCache でも止め直さない', () => {
  assert.notEqual(judge(stuck({ persistent: false, unsent: 1, unsentSince: NOW - 1000 }), NOW).action, 'net-cycle');
});
test('C16 購読が unavailable/internal/unknown で死んだら張り直し(未送信があれば札)', () => {
  for (const c of ['unavailable', 'internal', 'unknown']) {
    const r = judge(base({ subs: [sub({ dead: true, errCode: c })] }), NOW);
    assert.deepEqual([r.verdict, r.action], ['stalled', 'resubscribe'], c);
  }
  assert.equal(judge(base({ unsent: 1, unsentSince: NOW - 1, subs: [sub({ dead: true, errCode: 'unavailable' })] }), NOW).action, 'badge');
});
test('C17 タブが2つ以上なら止め直しを飛ばして張り直し', () => {
  assert.equal(judge(stuck({ tabs: 2 }), NOW).action, 'resubscribe');
  assert.equal(judge(stuck({ tabs: 2, unsent: 1, unsentSince: NOW }), NOW).action, 'badge');
});
test('C18 張り直しは30分に1回・1日3回', () => {
  assert.equal(allowAction([{ action: 'resubscribe', at: NOW - 29 * 60000 }], 'resubscribe', NOW).reason, 'gap');
  const t0 = new Date(2026, 10, 25, 0, 0, 1).getTime();
  const three = [0, 1, 2].map((i) => ({ action: 'resubscribe', at: t0 + i * 3600000 }));
  assert.equal(allowAction(three, 'resubscribe', NOW).reason, 'day');
});
test('C19 眠りの検出(見えている90秒・隠れて150秒)', () => {
  assert.equal(noteTick(0, NOW, false).slept, false);
  assert.equal(noteTick(NOW - 31000, NOW, false).slept, false);
  assert.equal(noteTick(NOW - T.sleepVisible, NOW, false).slept, true);
  assert.equal(noteTick(NOW - 100000, NOW, true).slept, false);
  assert.equal(noteTick(NOW - T.sleepHidden, NOW, true).slept, true);
});
test('C20 リングは200件・20KB を超えない・古い物から捨てる・元の列は変えない', () => {
  let ring = [];
  for (let i = 0; i < 500; i++) ring = ringPush(ring, { t: i, k: 'hb' });
  assert.equal(ring.length, RING_MAX);
  assert.equal(ring[0].t, 300);
  const big = Array.from({ length: 10 }, (_, i) => ({ t: i, msg: 'x'.repeat(60), code: 'unavailable', a: 'net-cycle' }));
  let r2 = [];
  for (let i = 0; i < 400; i++) r2 = ringPush(r2, { ...big[i % 10], t: i });
  assert.ok(JSON.stringify(r2).length <= RING_BYTES);
  const src = [{ t: 1 }]; ringPush(src, { t: 2 });
  assert.equal(src.length, 1);
});
test('C21 sanitize: 品名・作業者名・SAP の値・ロット id を入れた見本が全部落ちる', () => {
  const samples = [
    { t: 1, k: 'fc', c: 'lots', item: 'ABC-123 インバータ盤', worker: '山田太郎', sap: '4500012345', lotId: 'LOT-20261125-001', v: true, age: 95 },
    { t: 2, k: 'err', c: 'lots/LOT-20261125-001', doc: 'LOT-20261125-001', code: 'unavailable', msg: '品名ABC 山田太郎 の更新に失敗 4500012345 Missing or insufficient permissions for projects/x/lots/L1' },
    { t: 3, k: 'tomb', c: '山田太郎', n: 3, v: '山田太郎', doc: 'settings/config' },
    { t: 4, k: 'boot', info: { ua: '山田太郎のPC Edge/120', persist: true, sw: false, perm: '田中', secret: 'x' }, ver: '品名' },
    { t: 5, k: 'act', a: 'net-cycle', r: 'ok', where: [['partName', '==', 'ネジ']], values: { qty: 5 } },
  ];
  const out = samples.map(sanitize);
  const txt = JSON.stringify(out);
  for (const bad of ['ABC-123', '山田', '4500012345', 'LOT-2026', 'インバータ', '田中', 'ネジ', 'partName', 'projects/x']) assert.ok(!txt.includes(bad), `${bad} が残った: ${txt}`);
  assert.ok(Object.keys(out[0]).every((x) => ['t', 'k', 'c', 'v', 'age'].includes(x)));
  assert.equal(out[1].c, 'col');
  assert.equal(out[1].doc, 'doc');
  assert.equal(out[1].code, 'unavailable');
  assert.ok(out[1].msg.length <= 60);
  assert.equal(out[2].doc, 'doc');
  assert.equal(out[2].v, '?');
  assert.equal(sanitize({ t: 9, k: 'fc', c: 'lots_deleted', v: true, age: 95, tab: 'a3f' }).c, 'lots_deleted');
  assert.equal(sanitize({ doc: 'config' }).doc, 'config');
  assert.deepEqual(sanitize(null), {});
});
test('C22 summarize は表を返す(秒・種類)', () => {
  const rows = summarize([{ name: 'lots', lastAt: NOW - 5000, fromCache: false, lastServerAt: NOW - 7000, reliable: true }, { name: 'x', cacheOnly: true }], NOW);
  assert.equal(rows[0].ageSec, 5);
  assert.equal(rows[0].serverAgeSec, 7);
  assert.equal(rows[0].kind, '判定に使う');
  assert.equal(rows[1].kind, '控えだけ');
  assert.equal(rows[1].ageSec, null);
});
