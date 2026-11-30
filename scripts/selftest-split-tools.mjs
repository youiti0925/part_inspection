// 目的: 移動の道具(gen-move-decls・verify-move-proof・verify-import-cycles・gen-lazy-views の旗)が本当に効くかを、作り物の小さいファイルで確かめる(壊したら赤になる事も)。
// 入力: なし(中で作り物の文字列を作る)。
// 出力: node:test の結果。exit 0=全部合格。
// 呼ぶ人: scripts/check-all.mjs の段25・人(道具を直した時)。
// 触る外の物: なし(ファイルを書かない・ネットなし)。
// 確かめ方: node scripts/selftest-split-tools.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { planMove } from './gen-move-decls.mjs';
import { proveOne } from './verify-move-proof.mjs';
import { cyclesOf, staticSpecs } from './verify-import-cycles.mjs';
import { analyze } from './lib-split-ast.mjs';

const SRC = [
  "import * as React from 'react';",
  "const { useState, useMemo } = React;",
  "import { a, b } from './domain/x.js';",
  "import Icon from 'lucide';",
  "",
  "const helper = (n) => a(n) + 1;",
  "// 葉の部品の説明",
  "const Leaf = ({ v }) => { const [s] = useState(v); return <div><Icon />{helper(s)}</div>; };",
  "const Shared = () => b();",
  "const UsesShared = () => <span>{Shared()}</span>;",
  "export default function App() { return <><Leaf v={1} /><UsesShared /></>; }",
  "",
].join('\n');
const HEADER = '// 目的: x\n// 入力: x\n// 出力: x\n// 呼ぶ人: x\n// 触る外の物: なし\n// 確かめ方: x';

test('ST1 葉の部品と専用の helper を移すと、本文が同じ・import が写る・元に1行足る', () => {
  const r = planMove({ code: SRC, fromFile: 'src/App.jsx', toFile: 'src/features/leaf/Leaf.jsx', names: ['helper', 'Leaf'], header: HEADER });
  assert.match(r.newFile, /import \* as React from 'react';/);
  assert.match(r.newFile, /const \{ useState \} = React;/);
  assert.match(r.newFile, /import \{ a \} from '\.\.\/\.\.\/domain\/x\.js';/);
  assert.match(r.newFile, /import Icon from 'lucide';/);
  assert.match(r.newFile, /\/\/ 葉の部品の説明\nconst Leaf/);
  assert.deepEqual(r.exportNames, ['Leaf']);
  assert.match(r.newFrom, /import \{ Leaf \} from '\.\/features\/leaf\/Leaf\.jsx';/);
  assert.doesNotMatch(r.newFrom, /const helper/);
  assert.match(r.newFrom, /import \{ b \} from '\.\/domain\/x\.js';/, '使われなくなった a だけ外す');
  // 証明
  const p = proveOne({ baseFrom: SRC, nowFrom: r.newFrom, nowTo: r.newFile, manifestMove: { decls: r.manifest }, hashOnly: false });
  assert.deepEqual(p.errors, []);
  assert.equal(p.residual.diff, 0);
});

test('ST2 移した先の本文を1文字変えると証明が赤', () => {
  const r = planMove({ code: SRC, fromFile: 'src/App.jsx', toFile: 'src/features/leaf/Leaf.jsx', names: ['helper', 'Leaf'], header: HEADER });
  const broken = r.newFile.replace('a(n) + 1', 'a(n) + 2');
  const p = proveOne({ baseFrom: SRC, nowFrom: r.newFrom, nowTo: broken, manifestMove: { decls: r.manifest }, hashOnly: true });
  assert.ok(p.errors.some((e) => /helper: 本文が違う/.test(e)));
});

test('ST3 元のファイルの残りを1文字変えると証明が赤', () => {
  const r = planMove({ code: SRC, fromFile: 'src/App.jsx', toFile: 'src/features/leaf/Leaf.jsx', names: ['helper', 'Leaf'], header: HEADER });
  const p = proveOne({ baseFrom: SRC, nowFrom: r.newFrom.replace('b()', 'b(1)'), nowTo: r.newFile, manifestMove: { decls: r.manifest }, hashOnly: false });
  assert.ok(p.residual.diff >= 1);
});

test('ST4 元に残る宣言を使う物は移さない(循環を作らない)', () => {
  assert.throws(() => planMove({ code: SRC, fromFile: 'src/App.jsx', toFile: 'src/f/U.jsx', names: ['UsesShared'], header: HEADER }), /循環|移せない/);
});

test('ST5 JSX の名前を参照として数える(内側で隠れた名前は数えない)', () => {
  const A = analyze("import X from 'x';\nconst Y = 1;\nconst C = () => { const Y = X; return <><X /><Y /></>; };\n");
  const c = A.decls.find((d) => d.names[0] === 'C');
  assert.ok(c.usesImport.has('X'));
  assert.ok(!c.usesLocal.has('Y'), '内側の Y は外の Y ではない');
});

test('ST6 輪の検出: 2本の輪と自分読みを数え、動的 import は数えない', () => {
  assert.deepEqual(cyclesOf(new Map([['a', ['b']], ['b', ['a']], ['c', []]])), [['a', 'b']]);
  assert.deepEqual(staticSpecs("import a from './a.js';\nexport { x } from './b.js';\nconst L = React.lazy(() => import('./c.jsx'));\n// import z from './z.js'\n"), ['./a.js', './b.js']);
});

test('ST7 移動で足した import(行末に 🚚 の注記つき)を後の移動で外すと、注記の残骸の行が残らない', () => {
  const S2 = ["import * as React from 'react';", '', 'const toX = (n) => n + 1;', 'const Mid = () => <b>{toX(1)}</b>;', 'export default function App() { return <Mid />; }', ''].join('\n');
  const r1 = planMove({ code: S2, fromFile: 'src/App.jsx', toFile: 'src/domain/toX.js', names: ['toX'], header: HEADER });
  assert.match(r1.newFrom, /import \{ toX \} from '\.\/domain\/toX\.js';[ \t]*\/\/ /, '前提: 足した import には行末の注記が付く');
  const r2 = planMove({ code: r1.newFrom, fromFile: 'src/App.jsx', toFile: 'src/features/a/Mid.jsx', names: ['Mid'], header: HEADER });
  assert.doesNotMatch(r2.newFrom, /domain\/toX\.js/, 'toX の import は外れる');
  assert.doesNotMatch(r2.newFrom, /^[ \t]*\/\/ 🚚/m, '注記だけの行が残らない');
  assert.match(r2.newFrom, /import \{ Mid \} from '\.\/features\/a\/Mid\.jsx';/);
});
