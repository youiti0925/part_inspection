import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOrderNo, matchOrderNo, registerOutcome, rejectedQueuedMessage, parseLedger, ledgerAdd, ledgerRemove, judgePendingRegister } from '../lotRegisterGate.js';

test('normalizeOrderNo: 全角→半角・前後と途中の空白', () => {
  assert.equal(normalizeOrderNo('　１００１２３４５　'), '10012345');
  assert.equal(normalizeOrderNo('ＡＢ－１２  ３'), 'AB-12 3');
  assert.equal(normalizeOrderNo(null), '');
  assert.equal(normalizeOrderNo(undefined), '');
});

test('matchOrderNo: 半角の検索が全角の保存を見つける(両方向)・大文字小文字は問わない', () => {
  assert.equal(matchOrderNo('１００１２３４５６', '1001234'), true);
  assert.equal(matchOrderNo('10012345', '１００１２'), true);
  assert.equal(matchOrderNo('ab-12', 'AB-12'), true);
  assert.equal(matchOrderNo('10012345', '999'), false);
  assert.equal(matchOrderNo('', '1'), false, '指図が無いロットは語があれば外れる');
  assert.equal(matchOrderNo('x', '   '), true, '空の検索語は全部一致');
});

test('registerOutcome: つながっていて受け取り+一覧に出た → 閉じて「登録しました」', () => {
  const r = registerOutcome({ online: true, acked: true, visible: true, orderNo: '１００１' });
  assert.deepEqual(r, { close: true, tone: 'ok', message: '登録しました: 指図 1001' });
});
test('registerOutcome: 受け取ったが一覧に出ない → 閉じる(二重登録を防ぐ)が、はっきり言う', () => {
  const r = registerOutcome({ online: true, acked: true, visible: false, orderNo: 'A1' });
  assert.equal(r.close, true); assert.equal(r.tone, 'warn');
  assert.equal(r.message, 'サーバーには保存しましたが一覧に出ていません。再読み込みしてください（指図 A1）');
});
test('registerOutcome: 切れている+端末のディスクに待ち行列 → 閉じる・端末に保存と言う', () => {
  const r = registerOutcome({ online: false, acked: false, durableQueue: true, orderNo: 'A1' });
  assert.equal(r.close, true); assert.equal(r.message, '📴 オフラインのため端末に保存しました。つながると送ります（指図 A1）');
});
test('registerOutcome: 切れている+ディスクが無い(メモリだけ) → 閉じない', () => {
  const r = registerOutcome({ online: false, acked: false, durableQueue: false, orderNo: 'A1' });
  assert.equal(r.close, false); assert.equal(r.tone, 'blocked');
  assert.equal(r.message, '📴 オフライン中で、この端末には保存できません。つながってから『登録実行』をもう一度押してください（入力はそのまま残しています）');
});
test('registerOutcome: つながっているが受け取りが未確認 → 閉じない', () => {
  assert.equal(registerOutcome({ online: true, acked: false, orderNo: 'A1' }).close, false);
});
test('registerOutcome: 切れていても受け取りが返ったなら「受け取った」側で扱う', () => {
  assert.equal(registerOutcome({ online: false, acked: true, visible: true, orderNo: 'A1' }).tone, 'ok');
});

test('rejectedQueuedMessage: 指図・保存されていない・登録し直し を必ず言い、「入力は消えていません」とは言わない', () => {
  const m = rejectedQueuedMessage('１００１', 'INVALID_ARGUMENT');
  assert.match(m, /指図 1001/); assert.match(m, /保存されていません/); assert.match(m, /登録し直して/);
  assert.equal(m.includes('入力は消えていません'), false);
});

test('控え: 追加・同じidは置き換え・外す・古い物と壊れた物は捨てる', () => {
  const now = 1_000_000_000_000;
  let l = ledgerAdd([], { id: 'a', orderNo: '１', at: now });
  l = ledgerAdd(l, { id: 'a', orderNo: '２', at: now });
  assert.equal(l.length, 1); assert.equal(l[0].orderNo, '2');
  assert.deepEqual(ledgerRemove(l, 'a'), []);
  assert.equal(parseLedger('壊れ', now).length, 0);
  assert.equal(parseLedger(JSON.stringify([{ id: 'x', orderNo: '1', at: now - 1000 }, { id: 'old', orderNo: '1', at: now - 15 * 24 * 3600 * 1000 }, { bad: 1 }]), now).length, 1);
});

test('judgePendingRegister: つながっていて待ち行列0の時だけ決める', () => {
  assert.equal(judgePendingRegister({ online: true, pendingCount: 0, onServer: true }), 'confirmed');
  assert.equal(judgePendingRegister({ online: true, pendingCount: 0, onServer: false }), 'rejected');
  assert.equal(judgePendingRegister({ online: true, pendingCount: 2, onServer: false }), 'unknown');
  assert.equal(judgePendingRegister({ online: true, pendingCount: null, onServer: false }), 'unknown');
  assert.equal(judgePendingRegister({ online: false, pendingCount: 0, onServer: false }), 'unknown');
  assert.equal(judgePendingRegister({ online: true, pendingCount: 0, onServer: null }), 'unknown');
});
