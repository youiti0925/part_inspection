// 目的: 大きいファイルの上の段の宣言を並べ、「どれを今そのまま外へ移せるか」を機械で出す(移動の段の下調べ)。
// 入力: node scripts/gen-split-outline.mjs [ファイル=src/App.firebase.jsx] [--top 40] [--name 宣言名…] [--json]
// 出力: 標準出力に 行数・字数・同じファイルの上の段への依存(=今移すと循環になる物)・import 依存の数。--name で1つの依存を全部出す。
// 呼ぶ人: 人と台本(移動の候補を選ぶ時)。
// 触る外の物: なし(読むだけ)。
// 確かめ方: node scripts/selftest-split-tools.mjs
import fs from 'node:fs';
import path from 'node:path';
import { analyze } from './lib-split-ast.mjs';

const args = process.argv.slice(2);
const file = (args[0] && !args[0].startsWith('--')) ? args[0] : 'src/App.firebase.jsx';
const top = Number(args[args.indexOf('--top') + 1]) || 40;
const names = args.includes('--name') ? args.slice(args.indexOf('--name') + 1).filter((a) => !a.startsWith('--')) : [];
const code = fs.readFileSync(path.resolve(file), 'utf8');
const { decls, usedFrom } = analyze(code);

const row = (d) => ({
  name: d.names.join(','), kind: d.kind, line: d.line, lines: d.endLine - d.line + 1, chars: d.text.length,
  local: [...d.usesLocal].sort(), imports: d.usesImport.size, writes: [...d.writes],
  usedBy: [...(usedFrom.get(d.names[0]) || [])].filter((n) => n !== d.names[0]).length,
});

if (names.length) {
  for (const n of names) {
    const d = decls.find((x) => x.names.includes(n));
    if (!d) { console.log(`${n}: 見つからない`); continue; }
    const r = row(d);
    console.log(JSON.stringify({ ...r, usedByNames: [...(usedFrom.get(n) || [])] }, null, 1));
  }
} else {
  const rows = decls.map(row).sort((a, b) => b.lines - a.lines).slice(0, top);
  if (args.includes('--json')) console.log(JSON.stringify(rows, null, 1));
  else for (const r of rows) console.log(`${String(r.lines).padStart(6)}行 ${String(r.chars).padStart(7)}字 L${r.line} ${r.name} 上の段への依存=${r.local.length}${r.local.length && r.local.length <= 8 ? ' [' + r.local.join(' ') + ']' : ''} import=${r.imports}${r.writes.length ? ' 書き込み=' + r.writes.join(',') : ''}`);
}
