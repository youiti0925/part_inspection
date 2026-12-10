// 目的: 「他の品目コードからコピー」が画面に配線されているかを字で見張る(コメントを落としてから見る)
// 入力: src/NewModelForm.jsx・ModelMasterPanel.jsx のソース
// 出力: node --test の合否
// 呼ぶ人: npm test
// 触る外の物: なし(ファイルを読むだけ)
// 確かめ方: node --test src/domain/__tests__/model-copy-wiring.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeOf } from './_code.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const at = (f) => codeOf(path.resolve(HERE, '..', '..', f));
const form = at('NewModelForm.jsx');
const panel = at('ModelMasterPanel.jsx');

test('欄: コピー元の選択欄があり、コピー元が1つも無い時は出さない', () => {
  assert.match(form, /data-mm-copy-from/);
  assert.match(form, /sources\.length > 0 &&/);
  assert.match(form, /copySourceModels\(masters\)/);
});

test('選ぶだけでは書かない: 選択欄の onChange は状態を変えるだけ・書き込み関数は欄の中に無い', () => {
  assert.match(form, /onChange=\{e => setCopyFrom\(e\.target\.value\)\}/);
  assert.doesNotMatch(form, /saveSettings|saveData|setDoc|updateDoc|deleteData/);
  // onCreate を呼ぶのは「登録」の関数(ボタン・Enter)だけ
  assert.equal((form.match(/onCreate\(/g) || []).length, 1);
  assert.match(form, /onClick=\{create\}/);
});

test('書く道は既存の saveSettings / saveData / deleteData だけ(registerNewModel 1本が順番と巻き戻しを持つ)・同名は止める', () => {
  assert.match(panel, /<NewModelForm [^>]*onCreate=\{createModelNamed\}/);
  const a = panel.indexOf('const createModelNamed');
  const body = panel.slice(a, panel.indexOf('const pendingRows', a));
  assert.match(body, /registerNewModel\(\{[^}]*saveSettings, saveData, deleteData \}\)/);
  assert.doesNotMatch(body, /setDoc|updateDoc|DATA\(/); // 別の書き込み口を作らない
  assert.match(body, /!copyFrom\)/); // 既存名を「選ぶだけ」にするのはコピー無しの時だけ
  assert.match(panel, /saveData = null/);
  const app = codeOf(path.resolve(HERE, '..', '..', 'App.jsx'));
  assert.match(app, /<ModelMasterPanel [^>]*deleteData=\{deleteData\} saveData=\{saveData\}/);
  const dom = codeOf(path.resolve(HERE, '..', 'modelMasterCopy.js'));
  assert.match(dom, /reason === 'exists'/);
});

test('コピー元には触らない・名前は新しく入れてもらう・説明が出る', () => {
  assert.doesNotMatch(form, /masters\[[^\]]+\]\s*=[^=]/);
  assert.match(form, /placeholder="品目コード"/);
  assert.match(form, /data-mm-copy-note/);
  assert.match(form, /押すまで何も保存されません/);
  assert.match(form, /品目コード専用テンプレ \$\{d\.dedicated\}件もコピーします/);
});
