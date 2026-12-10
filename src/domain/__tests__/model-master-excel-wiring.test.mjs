// 目的: 品目マスタの Excel 一括編集が画面に配線され、書く道が saveSettings 1本・削除の道が無い事を字で見張る(コメントを落としてから見る)
// 入力: src/ModelMasterExcelBar.jsx・ModelMasterPanel.jsx・modelMasterExcel.js のソース
// 出力: node --test の合否
// 呼ぶ人: npm test
// 触る外の物: なし(ファイルを読むだけ)
// 確かめ方: node --test src/domain/__tests__/model-master-excel-wiring.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeOf } from './_code.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const at = (...p) => codeOf(path.resolve(HERE, '..', '..', ...p));
const bar = at('ModelMasterExcelBar.jsx');
const panel = at('ModelMasterPanel.jsx');
const plan = at('domain', 'modelMasterExcel.js');

test('パネルが棒を出し、品目マスタ・テンプレ・専用テンプレ・保存の道を渡している', () => {
  assert.match(panel, /<ModelMasterExcelBar masters=\{masters\} templates=\{templates\} modelTemplates=\{modelTemplates\} saveSettings=\{saveSettings\}/);
});
test('書くのは「反映」の apply の中の saveSettings({ modelMasters }) 1回だけ・取り込みの計画(純関数)は書かない', () => {
  assert.equal((bar.match(/saveSettings\(\{ modelMasters: p\.nextMasters \}\)/g) || []).length, 1);
  const a = bar.indexOf('const apply'); const body = bar.slice(a, bar.indexOf('const undo', a));
  assert.match(body, /saveSettings\(\{ modelMasters: p\.nextMasters \}\)/);
  assert.match(body, /busy/); // 二度押し止め
  assert.match(body, /JSON\.stringify\(fresh\.changes\)/); // 確認のあいだに変わったら書かない
  assert.doesNotMatch(plan, /saveSettings|saveData|deleteData|deleteSettingsFields|setDoc|updateDoc|firebase/);
  // ファイルを選んだだけ(onFile)では書かない
  const f = bar.indexOf('const onFile'); const fb = bar.slice(f, bar.indexOf('const apply', f));
  assert.doesNotMatch(fb, /saveSettings|deleteSettingsFields/);
});
test('削除の道は「元に戻す」(今回の取込で足した品目コードだけ)だけ・取り込みの計画に消す処理が無い', () => {
  assert.equal((bar.match(/deleteSettingsFields\(/g) || []).length, 1);
  const u = bar.indexOf('const undo'); assert.ok(bar.indexOf('deleteSettingsFields(', u) > u);
  assert.doesNotMatch(plan, /\bdelete (work|ms|cand)\b|\.splice\(|\.filter\(\(?e\)? => .*templateId/);
});
test('確認の窓: 新規/更新/変更なし/エラーの件数・変える中身・エラーの行番号・反映前の JSON 保存', () => {
  for (const k of ['data-mm-xlsx="dialog"', 'data-mm-xlsx="counts"', 'data-mm-xlsx="errors"', 'data-mm-xlsx="changes"', 'data-mm-xlsx="backup"', 'data-mm-xlsx="undo"']) assert.ok(bar.includes(k), k);
  assert.match(bar, /新規 \{p\.counts\.created\}件/); assert.match(bar, /変更なし \{p\.counts\.unchanged\}件/); assert.match(bar, /エラー \{p\.counts\.errors\}件/);
  assert.match(bar, /\{er\.rowNo\}行目/);
});
