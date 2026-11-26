#!/usr/bin/env node
// 目的: verify-headers.mjs の見出し検出と「凍結外の欠けは赤」の判定を自己試験する。
// 入力: なし(作り物の文字列)。
// 出力: 標準出力・exit 0=全部合格。
// 呼ぶ人: scripts/check-all.mjs の第23段 / 手。
// 触る外の物: 無し。
// 確かめ方: このファイルを実行する(node scripts/selftest-headers.mjs)。
import assert from 'node:assert/strict';
import { missingLabels, judge, LABELS, lacksScreenWord, needsScreenWord } from './verify-headers.mjs';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`  ✅ ${name}`); };
const full = LABELS.map((k) => `// ${k}: x`).join('\n') + '\nconst a = 1;\n';
t('6行そろえば欠け無し', () => assert.deepEqual(missingLabels(full), []));
t('シバンの次でも読める', () => assert.deepEqual(missingLabels('#!/usr/bin/env node\n' + full), []));
t('全角コロンも可', () => assert.deepEqual(missingLabels(full.replaceAll(': ', '： ')), []));
t('1つ欠けたらそれを返す', () => assert.deepEqual(missingLabels(full.replace('// 確かめ方: x\n', '')), ['確かめ方']));
t('コメントでない行の見出しは数えない', () => assert.equal(missingLabels(full.replace('// 目的: x', 'const 目的: x')).includes('目的'), true));
t('26行目以降は見ない', () => assert.equal(missingLabels('\n'.repeat(30) + full).length, 6));
t('6つの見出しを1行に並べただけでは合格しない', () => assert.equal(missingLabels('// 目的: a 入力: b 出力: c 呼ぶ人: d 触る外の物: e 確かめ方: f').length, 5));
t('コロンの前の空白は許す', () => assert.deepEqual(missingLabels(full.replace('目的:', '目的 :')), []));
t('見出しだけで中身が空なら欠け', () => assert.deepEqual(missingLabels(full.replace('// 目的: x', '// 目的:')), ['目的']));
t('凍結リストにある欠けは緑', () => assert.equal(judge(['a.js'], ['a.js']).red.length, 0));
t('凍結外の欠けは赤', () => assert.deepEqual(judge(['a.js', 'b.js'], ['a.js']).red, ['b.js']));
t('直ったら外せる提案', () => assert.deepEqual(judge([], ['a.js']).fixed, ['a.js']));
t('画面の言葉(先頭の「」)が無い目的は赤になる', () => assert.equal(lacksScreenWord(full), true));
t('「画面名 → 部品名」が先頭に在れば緑', () => assert.equal(lacksScreenWord(full.replace('// 目的: x', '// 目的: 「納期 → 日付の読み取り」 x')), false));
t('「裏方(画面なし) → 名前」も緑', () => assert.equal(lacksScreenWord(full.replace('// 目的: x', '// 目的: 「裏方(画面なし) → CSV」 x')), false));
t('文中の「」は画面の言葉に数えない', () => assert.equal(lacksScreenWord(full.replace('// 目的: x', '// 目的: これは「納期」の x')), true));
t('ヘッダ自体が無い物はここでは数えない', () => assert.equal(lacksScreenWord('const a = 1;\n'), false));
t('対象は表にする層だけ(domain は対象・scripts は対象外)', () => { assert.equal(needsScreenWord('src/domain/a.js'), true); assert.equal(needsScreenWord('scripts/a.mjs'), false); assert.equal(needsScreenWord('src/domain/__tests__/a.mjs'), false); });
console.log(`自己試験 ${n} 件 合格`);
