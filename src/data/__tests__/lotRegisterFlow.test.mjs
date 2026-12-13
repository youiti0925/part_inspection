import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerNewLot, reportQueuedRegisterRejected, startPendingRegisterWatch, waitUntilSeen } from '../../offline/lotRegisterFlow.js';
import { rewriteBadgeText, rewriteBadgeHtml } from '../../offline/durableBadgeFix.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
globalThis.localStorage = mem();
const mk = () => { const notes = []; return { notes, notify: (t, o) => notes.push({ t, ...o }) }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('つながっている: 受け取りを本当に待ち(遅くても)、一覧に出てから閉じる・「登録しました」', async () => {
  const { notes, notify } = mk(); const seenSet = new Set(); let saved = false; const order = [];
  const r = await registerNewLot({
    id: 'L1', orderNo: '１００１', projectId: 'p', notify, isOffline: () => false, durable: async () => true, waitMs: 500,
    save: async () => { await sleep(1800); saved = true; seenSet.add('L1'); },   // 1.5秒より遅い受け取り
    seen: () => seenSet.has('L1'), after: async () => { order.push('after'); },
  });
  assert.equal(saved, true, '1.5秒で切り上げず、受け取りを待った');
  assert.equal(r.close, true); assert.equal(notes[0].t, '登録しました: 指図 1001'); assert.deepEqual(order, ['after']);
});

test('つながっている: 受け取ったが一覧に出ない → 閉じるが、再読み込みの注意を消えずに出す', async () => {
  const { notes, notify } = mk();
  const r = await registerNewLot({ id: 'L2', orderNo: 'A2', projectId: 'p', notify, isOffline: () => false, durable: async () => true, waitMs: 300, save: async () => {}, seen: () => false });
  assert.equal(r.close, true); assert.equal(r.tone, 'warn'); assert.equal(notes[0].sticky, true);
  assert.match(notes[0].t, /サーバーには保存しましたが一覧に出ていません。再読み込みしてください（指図 A2）/);
});

test('切れている+メモリだけ: 何も送らず・閉じず・入力を残す文を出す', async () => {
  const { notes, notify } = mk(); let called = 0;
  const r = await registerNewLot({ id: 'L3', orderNo: 'A3', projectId: 'p', notify, isOffline: () => true, durable: async () => false, save: async () => { called++; }, seen: () => true });
  assert.equal(called, 0, '送らない(あとで押し直した時に二重になる)');
  assert.equal(r.close, false); assert.equal(notes[0].tone, 'blocked');
  assert.match(notes[0].t, /この端末には保存できません/); assert.match(notes[0].t, /入力はそのまま残しています/);
});

test('切れている+ディスクの待ち行列: 受け取りを待たず閉じる・端末に保存と言う・控えを残す', async () => {
  globalThis.localStorage = mem();
  const { notes, notify } = mk(); let after = 0;
  const r = await registerNewLot({ id: 'L4', orderNo: 'A4', projectId: 'p', notify, isOffline: () => true, durable: async () => true, offlineRaceMs: 30, save: () => new Promise(() => {}), seen: () => true, after: async () => { after++; } });
  assert.equal(r.close, true); assert.equal(after, 1);
  assert.equal(notes[0].t, '📴 オフラインのため端末に保存しました。つながると送ります（指図 A4）');
  assert.equal(JSON.parse(globalThis.localStorage.getItem('lotRegisterPending-v1'))[0].id, 'L4');
});

test('端末の待ち行列に入れた登録があとで断られた → 消えない赤い知らせ(指図名・保存されていない・登録し直し)・控えも外す', async () => {
  globalThis.localStorage = mem();
  const { notes, notify } = mk(); let rej;
  await registerNewLot({ id: 'L5', orderNo: '５５', projectId: 'p', notify, isOffline: () => true, durable: async () => true, offlineRaceMs: 20, save: () => new Promise((_, r) => { rej = r; }), seen: () => true });
  notes.length = 0;
  assert.equal(reportQueuedRegisterRejected('zzz', 'x', notify), false, '知らないidは別の失敗として扱う');
  assert.equal(reportQueuedRegisterRejected('L5', 'INVALID_ARGUMENT', notify), true);
  assert.equal(notes[0].sticky, true); assert.match(notes[0].t, /指図 55 は保存されていません/); assert.match(notes[0].t, /登録し直して/);
  assert.equal(JSON.parse(globalThis.localStorage.getItem('lotRegisterPending-v1')).length, 0);
  rej && rej(new Error('late'));
});

test('二度押し: 登録中の2回目は無視される(同じロットを2つ作らない)', async () => {
  const { notify } = mk(); let n = 0;
  const run = () => registerNewLot({ id: 'L6', orderNo: 'A6', projectId: 'p', notify, isOffline: () => false, durable: async () => true, waitMs: 50, save: async () => { n++; await sleep(100); }, seen: () => true });
  const [a, b] = await Promise.all([run(), run()]);
  assert.equal(n, 1); assert.equal(b.ignored, true); assert.equal(a.close, true);
});

test('再起動をはさんだ登録の見張り: つながって待ち行列0・サーバーに無い → 受け付けられなかったと知らせる / 在れば静かに外す', async () => {
  globalThis.localStorage = mem();
  globalThis.localStorage.setItem('lotRegisterPending-v1', JSON.stringify([{ id: 'X1', orderNo: '９９', at: Date.now() }, { id: 'X2', orderNo: '88', at: Date.now() }]));
  const { notes, notify } = mk();
  const stop = startPendingRegisterWatch({ projectId: 'p', notify, everyMs: 20, isOffline: () => false, pendingCount: async () => 0, existsOnServer: async (id) => id === 'X2' });
  await sleep(3300); stop();
  assert.equal(notes.length, 1); assert.match(notes[0].t, /指図 99 は保存されていません/);
  assert.equal(JSON.parse(globalThis.localStorage.getItem('lotRegisterPending-v1')).length, 0);
});

test('見張り: 待ち行列が残っている間・切れている間は決めない', async () => {
  globalThis.localStorage = mem();
  globalThis.localStorage.setItem('lotRegisterPending-v1', JSON.stringify([{ id: 'Y1', orderNo: '1', at: Date.now() }]));
  const { notes, notify } = mk();
  const stop = startPendingRegisterWatch({ projectId: 'p', notify, everyMs: 20, isOffline: () => false, pendingCount: async () => 2, existsOnServer: async () => false });
  await sleep(3300); stop();
  assert.equal(notes.length, 0); assert.equal(JSON.parse(globalThis.localStorage.getItem('lotRegisterPending-v1')).length, 1);
});

test('waitUntilSeen: 途中で出れば true・出なければ時間で false', async () => {
  let k = 0;
  assert.equal(await waitUntilSeen(() => ++k > 3, 1000, 10), true);
  assert.equal(await waitUntilSeen(() => false, 80, 10), false);
});

test('札の嘘の直し: メモリだけの時だけ「端末に保存されます」「再読込しても端末に残ります」を言い換える', () => {
  assert.equal(rewriteBadgeText('📴 オフライン中(入力は端末に保存されます)', true), '📴 オフライン中(入力は端末に保存されます)');
  assert.equal(rewriteBadgeText('📴 オフライン中(入力は端末に保存されます)', undefined), '📴 オフライン中(入力は端末に保存されます)');
  assert.doesNotMatch(rewriteBadgeText('📴 オフライン中(入力は端末に保存されます)', false), /端末に保存されます/);
  const h = '<b>サーバーにつながっていません。</b>…記録はこの端末に保存され、つながると<b>自動で送られます</b>(再読込しても端末に残ります)。';
  assert.equal(rewriteBadgeHtml(h, true), h);
  assert.doesNotMatch(rewriteBadgeHtml(h, false), /再読込しても端末に残ります/);
});
