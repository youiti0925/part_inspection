#!/usr/bin/env node
// 目的: 裏方(画面なし) → 部品検査の分割の「置き先の指示票」を作る(部品の App.jsx の宣言名 → 製品検査が動かした先)。
// 入力: node scripts/gen-parts-instruction-sheet.mjs --product-manifest <製品の scripts/move-manifest.json> [--write]
// 出力: --write で docs/分割_指示票_部品.md を書く。無しなら標準出力。同じ入力なら毎回同じ出力(日付を書かない)。
// 呼ぶ人: 人(段2 で1回・段4 以降の担当が「どこへ移すか」を引く時)。
// 触る外の物: --write の時だけ docs/分割_指示票_部品.md。App.jsx は読むだけ。
// 確かめ方: node scripts/gen-parts-instruction-sheet.mjs --product-manifest <製品の move-manifest.json> で 216 行(11-26 の実測)が出る。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from './lib-split-ast.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const mi = args.indexOf('--product-manifest');
if (mi < 0 || !args[mi + 1]) { console.error('--product-manifest <path> が要ります'); process.exit(2); }
const manifest = JSON.parse(fs.readFileSync(args[mi + 1], 'utf8'));
const code = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
const { decls } = analyze(code);
const mine = new Map();
for (const d of decls) for (const n of d.names) mine.set(n, d);

const rows = [];
const dest = new Map();
for (const mv of manifest.moves) {
  if (mv.from !== 'src/App.jsx') continue;
  for (const dc of mv.decls) dest.set(dc.name, { to: mv.to, sha: dc.sha256 });
}
for (const [name, d] of mine) {
  const t = dest.get(name);
  if (!t) continue;
  rows.push({ name, to: t.to, line: d.line, lines: d.endLine - d.line + 1, chars: d.text.length });
}
rows.sort((a, b) => a.to.localeCompare(b.to) || a.line - b.line);

const L = [];
L.push('# 分割の指示票(部品検査・段4 以降の担当へ)');
L.push('');
L.push('- 作り方: `node scripts/gen-parts-instruction-sheet.mjs --product-manifest <製品の scripts/move-manifest.json> --write`(機械が作る・手で直さない)。');
L.push('- 中身: 部品の `src/App.jsx` の上の段の宣言のうち、**製品検査が同じ名前で動かした宣言**と、製品での置き先。置き先を考え直さない(設計 §0-3)。');
L.push('- 本文は製品と同じとは限らない(大きい画面は名前だけ同じ)。**製品のファイルを写さず、部品の本文を同じ名前・同じ置き場へ移す**。移すのは `gen-move-decls --from src/App.jsx` の台本だけ。');
L.push(`- 行数は部品の今の App.jsx(基準 split-parts-B0)の実測。計 ${rows.length} 宣言・${rows.reduce((s, r) => s + r.lines, 0)} 行。`);
L.push('');
L.push('| 部品の宣言 | 置き先(製品と同じ) | 今の行 | 行数 | 字数 |');
L.push('|---|---|---|---|---|');
for (const r of rows) L.push(`| \`${r.name}\` | \`${r.to}\` | L${r.line} | ${r.lines} | ${r.chars} |`);
L.push('');
const out = L.join('\n');
if (args.includes('--write')) { fs.writeFileSync(path.join(ROOT, 'docs/分割_指示票_部品.md'), out, 'utf8'); console.log(`書きました: ${rows.length} 宣言`); }
else console.log(out);
