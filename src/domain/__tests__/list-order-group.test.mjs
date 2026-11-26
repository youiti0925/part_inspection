// 📦 検査リスト「指図ごとにまとめる」(2026-09-06・製品検査から移植)の見張り。部品検査には到着予定の口が無い。
import { codeOfPlus } from './appTextReader.mjs'; // 🚚 部品 段4〜7: 移した先の字も足して読む(読む先だけ・期待は不変)
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeOf } from './_code.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const app = codeOfPlus(path.resolve(HERE, '..', '..', 'App.jsx'));
const listAt = app.indexOf('const InspectionListView = (');
assert.ok(listAt >= 0, 'InspectionListView が見つからない');
const list = app.slice(listAt, listAt + 60000);
const cardAt = app.indexOf('const OrderGroupCard = (');
assert.ok(cardAt >= 0, 'OrderGroupCard が見つからない');
const card = app.slice(cardAt, app.indexOf('\nexport {', cardAt)); // 🚚 部品 段6: OrderGroupCard は移した先の export 行までを読む(読む先だけ・期待は不変)

test('G1 押す口(data-list-group-toggle)が在り、押した時だけ まとめ表示(グリッド／リストは残る)', () => {
  assert.match(list, /const \[groupByOrder, setGroupByOrder\] = useState\(false\);/, '既定で まとめ表示になっている／覚えが無い');
  assert.ok(list.includes("data-list-group-toggle={groupByOrder ? '1' : '0'}"), '押す口が無い');
  assert.match(list, /groupByOrder \? \(\s*<div data-order-group-grid="1"/, '押した時だけ描く形になっていない');
  assert.match(list, /\) : viewMode === 'grid' \? \(/, 'グリッド表示が消えている');
});

test('G2 同じ指図で束ね、完了ロットも足す(「終わったか」が分かる)', () => {
  const i = list.indexOf('const orderGroups = useMemo(');
  assert.ok(i >= 0, 'orderGroups が無い');
  const block = list.slice(i, i + 1400);
  assert.match(block, /sortedLots\.forEach/, '絞り込み・並び替え済み(sortedLots)から束ねていない');
  assert.match(block, /l\.status === 'completed' \|\| l\.location === 'completed'/, '同じ指図の完了ロットを足していない');
});

test('G3 1枚の中身: テンプレ名・台数・入荷・納期・状態・誰が。台数は足さない(同じ台を別テンプレで見る)', () => {
  for (const s of ['tplName(lot)', 'lot.quantity', 'fmtMd(lot.entryAt)', 'fmtDue(lot.dueDate, false)', 'data-order-group-state={st.key}', 'st.who']) {
    assert.ok(card.includes(s), `1枚に ${s} が無い`);
  }
  assert.match(card, /Math\.max\(a, Number\(l\.quantity\) \|\| 0\)/, '台数を足している');
  const st = app.slice(app.indexOf('const lotStateForGroup = ('), cardAt);
  assert.match(st, /t\.workerName/, '誰が今やっているかを作業中タスクの workerName から読んでいない');
  assert.match(st, /computeLotProgress\(lot\)/, '進捗を既存の computeLotProgress で読んでいない');
  assert.match(st, /isTemplateSkippedLot\(lot\)/, 'スキップのロットを状態に出していない');
});

test('G4 行を押すと そのロットの割当画面が開く', () => {
  assert.match(card, /data-order-group-row=\{lot\.id\}[^>]*onClick=\{\(\) => onOpen\(lot\)\}/, '行が押せない');
  assert.match(list, /onOpen=\{\(lot\) => setAssignmentLot\(lot\)\}/, '押しても割当画面に繋がっていない');
});

// 2026-09-09 清水さん(製品で頼まれた物を部品にも)「そこから編集と削除と入庫時間と納期、検査完了日が記載してほしい」
test('G5 1行に 編集／削除(44px)・入庫時間(日付+時刻)・納期・検査完了(日付+時刻) が在り、編集／削除は親から本物を渡している', () => {
  assert.match(card, /<div key=\{lot\.id\} data-order-group-line=\{lot\.id\}/, '行の入れ物が無い');
  assert.match(card, /data-order-group-edit=\{lot\.id\} onClick=\{\(\) => onEdit\(lot\)\}/, '編集の押す物が無い');
  assert.match(card, /data-order-group-delete=\{lot\.id\} onClick=\{\(\) => onDelete\(lot\.id\)\}/, '削除の押す物が無い');
  assert.equal((card.match(/style=\{\{ minWidth: 'max\(2\.75rem, 44px\)', minHeight: 'max\(2\.75rem, 44px\)' \}\}/g) || []).length, 2, '編集／削除が 44px でない');
  assert.match(card, /<div className="flex items-center gap-1 pr-2 shrink-0" onClick=\{\(e\) => e\.stopPropagation\(\)\}>/, '編集／削除を押すと行(割当画面)まで開く');
  assert.match(card, /data-order-group-entry=\{lot\.id\}>入庫 <b className="text-slate-800">\{fmtMdHm\(lot\.entryAt\)/, '入庫時間(日付+時刻)が無い');
  assert.match(card, /data-order-group-done=\{lot\.id\}>検査完了 <b>\{fmtMdHm\(st\.at\)/, '検査完了(日付+時刻)が無い');
  assert.match(card, /st\.key === 'done' \? <span[^\n]*data-order-group-done/, '検査完了が完了ロット以外にも出る');
  assert.match(app, /const fmtMdHm = \(ms\) => \{[^\n]*getHours\(\)[^\n]*getMinutes\(\)/, '日付+時刻の書式が無い');
  assert.match(list, /<OrderGroupCard [^\n]*onEdit=\{onEditLot\} onDelete=\{onDeleteLot\}/, '親が onEditLot/onDeleteLot を渡していない(押しても何も起きない)');
  assert.match(card, /onEdit = null, onDelete = null/, '渡されない時に出さない形になっていない');
});
