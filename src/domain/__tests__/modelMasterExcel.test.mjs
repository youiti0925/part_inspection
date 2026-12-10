// 目的: 品目マスタ⇄Excel の変換と取り込み判定の見張り(往復で変わらない・壊れた行・日数の範囲・削除しない・品目コードの空/重複・数式/空白の混ざり・xlsx の往復)
// 入力: 作り物の品目マスタ・テンプレ(本番は読まない)
// 出力: node --test の合否
// 呼ぶ人: npm test
// 触る外の物: なし(exceljs をメモリ上で使うだけ)
// 確かめ方: node --test src/domain/__tests__/modelMasterExcel.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { masterToRows, planModelMasterImport, parseDays, MM_COLS, MM_XLSX_HEADER_ROW } from '../modelMasterExcel.js';
import { buildModelMasterWorkbook, readModelMasterXlsx } from '../../modelMasterExcelIo.js';
import ExcelJS from 'exceljs';

const templates = [
  { id: 'T1', name: '受入検査', steps: [{ id: 's1', title: '外観' }, { id: 's2', title: '寸法' }, { id: 's3', title: '寸法' }] },
  { id: 'T2', name: '最終検査', steps: [{ id: 'a1', title: '耐圧' }, { id: 'a2', title: '2.5mm 確認' }] },
];
const modelTemplates = [{ id: 'mt_x', model: 'MB-200.5', templateId: 'T2', steps: [{ id: 'a1', title: '耐圧(専用)' }, { id: 'a9', title: '追加' }] }];
const mk = () => ({
  'MB-200.5': { model: 'MB-200.5', note: '備考A', createdAt: 1, updatedAt: 2, templates: [
    { templateId: 'T1', standardNo: 'Q-1', revision: 'B', daysBefore: 3, dueDaysBefore: 0, entryDaysBefore: 5, shipDaysBefore: null, measurementOverrides: { s1: { x: 1 } }, stepProfile: { s1: { enabled: false, keep: 1 } } },
    { templateId: 'T2', standardNo: '', revision: '', stepProfile: { a9: { enabled: false } } },
  ] },
  'RWE-160L,J': { model: 'RWE-160L,J', note: '', createdAt: 1, updatedAt: 1, templates: [] },
});
const ctx = () => ({ masters: mk(), templates, modelTemplates });
const toRows = (rs) => rs.map((cells, i) => ({ rowNo: 4 + i, cells }));
const plan = (rows, masters = mk()) => planModelMasterImport({ masters, templates, modelTemplates, rows: toRows(rows), now: 999 });

test('往復: マスタ→行→取り込み で全部「変更なし」・中身は1文字も変わらない', () => {
  const rows = masterToRows(ctx());
  assert.equal(rows.length, 3);
  const p = plan(rows);
  assert.deepEqual(p.counts, { created: 0, updated: 0, unchanged: 3, errors: 0 });
  assert.deepEqual(p.nextMasters, mk());
  assert.deepEqual(p.changedModels, []);
});

test('行の中身: 日数4つ・該当なしの工程(専用テンプレの工程名)・備考は最初の行だけ・専用の有無', () => {
  const rows = masterToRows(ctx());
  const r1 = rows.find((r) => r.templateId === 'T1'); const r2 = rows.find((r) => r.templateId === 'T2');
  assert.equal(r1.entryDaysBefore, '5'); assert.equal(r1.shipDaysBefore, ''); assert.equal(r1.dueDaysBefore, '0'); assert.equal(r1.daysBefore, '3');
  assert.equal(r1.disabledSteps, '1:外観'); assert.equal(r1.note, '備考A'); assert.equal(r2.note, '');
  assert.equal(r2.disabledSteps, '2:追加'); assert.match(r2.dedicated, /あり\(2工程\)/);
  assert.equal(r1.templateName, '受入検査');
  assert.equal(rows.find((r) => r.model === 'RWE-160L,J').templateId, ''); // テンプレ無しの品目コードも1行(消えない)
});

test('更新: 日数を変える→更新1件・変えた所だけ一覧に出る・触らない項目(公差・stepProfile の他のキー)は残る', () => {
  const rows = masterToRows(ctx()); rows[0].entryDaysBefore = '７'; rows[0].shipDaysBefore = '2';
  const p = plan(rows);
  assert.equal(p.counts.updated, 1); assert.equal(p.counts.unchanged, 2);
  const e = p.nextMasters['MB-200.5'].templates[0];
  assert.equal(e.entryDaysBefore, 7); assert.equal(e.shipDaysBefore, 2); assert.equal(e.daysBefore, 3);
  assert.deepEqual(e.measurementOverrides, { s1: { x: 1 } }); assert.deepEqual(e.stepProfile, { s1: { enabled: false, keep: 1 } });
  assert.equal(p.nextMasters['MB-200.5'].updatedAt, 999);
  assert.deepEqual(p.nextMasters['RWE-160L,J'], mk()['RWE-160L,J']); // 触らない品目コードは変わらない
  assert.match(p.changes[0].lines.join('|'), /入荷〜検査締切の日数: 5日 → 7日/);
  assert.match(p.changes[0].lines.join('|'), /検査締切〜出荷日の日数: \(空=既定\) → 2日/);
});

test('空欄=既定に戻す(null)・備考は空欄では消えない・備考は非空なら更新', () => {
  const rows = masterToRows(ctx()); rows[0].daysBefore = ''; rows[0].note = '';
  let p = plan(rows);
  assert.equal(p.nextMasters['MB-200.5'].templates[0].daysBefore, null); assert.equal(p.nextMasters['MB-200.5'].note, '備考A');
  const rows2 = masterToRows(ctx()); rows2[0].note = '新しい備考';
  p = plan(rows2); assert.equal(p.nextMasters['MB-200.5'].note, '新しい備考'); assert.equal(p.counts.updated, 1);
});

test('新しい行: 既存品目コードへテンプレ追加・新しい品目コード(品目コードだけ/テンプレ付き)・新規件数と新品目コード', () => {
  const rows = masterToRows(ctx());
  rows.push({ ...rows[0], templateId: 'T2', model: 'RWE-160L,J', standardNo: 'Q-9', revision: 'A', entryDaysBefore: '1', disabledSteps: '', note: '', daysBefore: '', dueDaysBefore: '', shipDaysBefore: '' });
  rows.push({ model: 'NEW-1', templateId: '', note: 'メモ' });
  rows.push({ model: 'NEW-2', templateId: 'T1', standardNo: 'Z', disabledSteps: '1:外観' });
  const p = plan(rows);
  assert.equal(p.counts.created, 3); assert.deepEqual(p.newModels.sort(), ['NEW-1', 'NEW-2']);
  assert.equal(p.nextMasters['RWE-160L,J'].templates[0].templateId, 'T2'); assert.equal(p.nextMasters['RWE-160L,J'].templates[0].entryDaysBefore, 1);
  assert.equal(p.nextMasters['NEW-1'].note, 'メモ'); assert.deepEqual(p.nextMasters['NEW-1'].templates, []);
  assert.deepEqual(p.nextMasters['NEW-2'].templates[0].stepProfile, { s1: { enabled: false } });
  assert.equal(p.nextMasters['NEW-2'].createdAt, 999);
});

test('エラー行は反映しない・行番号と理由: 数でない日数/範囲外/小数/存在しないテンプレID/品目コードが空/数式', () => {
  const rows = masterToRows(ctx());
  const bad = [
    { ...rows[0], daysBefore: 'abc' }, // 4行目
    { ...rows[1], entryDaysBefore: '9999' }, // 5
    { model: 'X', templateId: 'NOPE', standardNo: 'a' }, // 6
    { model: '', templateId: 'T1', standardNo: 'a' }, // 7
    { model: 'Y', templateId: 'T1', standardNo: '=1+1' }, // 8
    { model: 'Z', templateId: 'T1', dueDaysBefore: '1.5' }, // 9
    { model: 'W', templateId: '', standardNo: 'x' }, // 10 テンプレID空なのに中身あり(新規)
  ];
  const p = plan(bad);
  assert.equal(p.counts.errors, 7); assert.equal(p.counts.created + p.counts.updated, 0);
  assert.deepEqual(p.errors.map((e) => e.rowNo), [4, 5, 6, 7, 8, 9, 10]);
  assert.match(p.errors[0].reason, /整数/); assert.match(p.errors[1].reason, /範囲/); assert.match(p.errors[2].reason, /存在しません/);
  assert.match(p.errors[3].reason, /品目コードが空/); assert.match(p.errors[4].reason, /数式/);
  assert.deepEqual(p.nextMasters, mk()); // 何も変わらない
});

test('エラー行があっても他の行は反映できる(エラー行だけ除く)', () => {
  const rows = masterToRows(ctx()); rows[0].daysBefore = 'x'; rows[1].revision = 'C';
  const p = plan(rows);
  assert.equal(p.counts.errors, 1); assert.equal(p.counts.updated, 1);
  assert.equal(p.nextMasters['MB-200.5'].templates[0].daysBefore, 3); assert.equal(p.nextMasters['MB-200.5'].templates[1].revision, 'C');
});

test('削除しない: Excel が1行だけでも他の品目コード・テンプレは全部残る・品目コードを変えると別の品目コードとして新規(元は残る)', () => {
  const rows = masterToRows(ctx()).slice(0, 1);
  let p = plan(rows);
  assert.equal(Object.keys(p.nextMasters).length, 2); assert.equal(p.nextMasters['MB-200.5'].templates.length, 2);
  p = plan([{ ...masterToRows(ctx())[0], model: 'MB-200.5X' }]);
  assert.ok(p.nextMasters['MB-200.5'] && p.nextMasters['MB-200.5X']); assert.equal(p.counts.created, 1);
  p = plan([]); assert.deepEqual(p.nextMasters, mk());
});

test('重複: 同じ 品目コード×テンプレ の行は両方エラー・同じ品目コードの備考が食い違うとエラー', () => {
  const rows = masterToRows(ctx());
  let p = plan([rows[0], { ...rows[0], standardNo: 'Q-2' }]);
  assert.equal(p.counts.errors, 2); assert.match(p.errors[0].reason, /重複/); assert.deepEqual(p.nextMasters, mk());
  p = plan([{ ...rows[0], note: 'A' }, { ...rows[1], note: 'B' }]);
  assert.equal(p.counts.errors, 1); assert.match(p.errors[0].reason, /備考/);
});

test('数式・空白・見えない文字: 前後の空白(全角・NBSP・ゼロ幅)は取る・全角数字/カンマは日数として読む・空行は無視', () => {
  const rows = masterToRows(ctx());
  rows[0].standardNo = '　Q-1 '; rows[0].entryDaysBefore = '５​'; rows[0].model = ' MB-200.5 ';
  const p = plan([...rows, { model: '', templateId: ' ', standardNo: '' }]);
  assert.deepEqual(p.counts, { created: 0, updated: 0, unchanged: 3, errors: 0 }); // 全部同じ値として読めた
  assert.deepEqual(parseDays('1,0'), { ok: true, value: 10 }); assert.equal(parseDays('3.0').value, 3); assert.equal(parseDays('').value, null);
  assert.equal(parseDays('-366').ok, false); assert.equal(parseDays('365').ok, true); assert.equal(parseDays('１e3').ok, false);
});

test('該当なしの工程: 番号つき/名前だけ・同名が複数はエラー・無い工程名はエラー・外す(空欄)と使うに戻る・工程名が数字で始まる', () => {
  const base = masterToRows(ctx());
  const row = (v, tid = 'T1') => ({ ...base.find((r) => r.templateId === tid), disabledSteps: v });
  assert.equal(plan([row('1:外観\n2:寸法')]).nextMasters['MB-200.5'].templates[0].stepProfile.s2.enabled, false);
  assert.match(plan([row('寸法')]).errors[0].reason, /2つ/);
  assert.match(plan([row('存在しない')]).errors[0].reason, /ありません/);
  const off = plan([row('')]);
  assert.deepEqual(off.nextMasters['MB-200.5'].templates[0].stepProfile, { s1: { keep: 1 } }); // enabled だけ外す(他のキーは残す)
  assert.match(off.changes[0].lines.join('|'), /外観.*→ \(なし\)/);
  const t2 = plan([row('2.5mm 確認', 'T2')]); // 専用テンプレに 2.5mm 確認 は無い(専用は 耐圧(専用)/追加)
  assert.match(t2.errors[0].reason, /ありません/);
  const ded = plan([row('1:耐圧(専用)\n2:追加', 'T2')]);
  assert.deepEqual(ded.nextMasters['MB-200.5'].templates[1].stepProfile, { a1: { enabled: false }, a9: { enabled: false } });
});

test('列が無ければその項目は触らない(日数の列を消した Excel で日数が消えない)・類似の品目コードは注意', () => {
  const p = plan(masterToRows(ctx()).map((r) => ({ model: r.model, templateId: r.templateId, standardNo: r.standardNo })));
  assert.deepEqual(p.counts, { created: 0, updated: 0, unchanged: 3, errors: 0 });
  const q = plan([{ model: 'mb-200.5 ', templateId: 'T1', standardNo: 'x' }, { model: 'ＭＢ-200.5', templateId: 'T1', standardNo: 'x' }]);
  assert.equal(q.warnings.length >= 1, true); assert.equal(q.counts.created, 2);
});

test('xlsx の往復: 作ったブックを読み戻して取り込むと全部変更なし・編集した値が計画に出る・列名の行が無いと例外', async () => {
  const { wb, count } = buildModelMasterWorkbook(ExcelJS, ctx());
  assert.equal(count, 3);
  const ws = wb.getWorksheet(1);
  assert.equal(ws.getRow(MM_XLSX_HEADER_ROW).getCell(1).value, MM_COLS[0].head);
  let buf = await wb.xlsx.writeBuffer();
  let r = await readModelMasterXlsx(buf);
  assert.equal(r.missing.length, 0); assert.equal(r.rows.length, 3); assert.equal(r.rows[0].rowNo, 4);
  assert.deepEqual(plan(r.rows.map((x) => x.cells)).counts, { created: 0, updated: 0, unchanged: 3, errors: 0 });
  // 日数を数で編集・数式セル(結果なし)を足す
  ws.getRow(4).getCell(6).value = 9; ws.getRow(7).getCell(1).value = 'N'; ws.getRow(7).getCell(2).value = 'T1'; ws.getRow(7).getCell(4).value = { formula: 'A1&"x"' };
  buf = await wb.xlsx.writeBuffer(); r = await readModelMasterXlsx(buf);
  const p = plan(r.rows.map((x) => x.cells));
  assert.equal(p.nextMasters['MB-200.5'].templates[0].entryDaysBefore, 9); assert.equal(p.counts.errors, 1); assert.match(p.errors[0].reason, /数式/);
  const bad = new ExcelJS.Workbook(); bad.addWorksheet('x').getCell('A1').value = 'ちがう';
  await assert.rejects(readModelMasterXlsx(await bad.xlsx.writeBuffer()), /列名の行/);
});

test('入力のマスタを書き換えない(計画は新しい物を返す・元は凍らせても落ちない)', () => {
  const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const m = deepFreeze(mk());
  const rows = masterToRows({ masters: m, templates, modelTemplates }); rows[0].entryDaysBefore = '1'; rows[0].disabledSteps = ''; rows.push({ model: 'Q', templateId: 'T1' });
  const p = planModelMasterImport({ masters: m, templates, modelTemplates, rows: toRows(rows), now: 5 });
  assert.equal(p.counts.errors, 0); assert.equal(p.counts.created, 1); assert.equal(p.counts.updated, 1);
  assert.deepEqual(m, mk());
});
