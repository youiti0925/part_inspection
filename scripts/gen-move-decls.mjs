// 目的: 大きいファイルの上の段の宣言を、本文を1文字も変えずに別ファイルへ移す台本(手で切り貼りしない・AI に書き直させない)。
// 入力: node scripts/gen-move-decls.mjs --from src/App.firebase.jsx --to <新しいファイル> --names A,B,C --header <ヘッダの文字のファイル> [--dry]
// 出力: <新しいファイル>(ヘッダ+必要な import+宣言の本文そのまま+export)・元のファイルの書き換え(宣言を抜く・import を1行足す・使われなくなった小文字の import を外す)・scripts/move-manifest.json に1件追記(名前・本文の sha256・字数)。
// 呼ぶ人: 人(分割の段で1回=1つの移動)。証明は scripts/verify-move-proof.mjs。
// 触る外の物: ファイルの書き込みだけ(--dry の時は書かない)。ネットも Firestore も触らない。
// 確かめ方: node scripts/selftest-split-tools.mjs(作り物のファイルで移動→証明→わざと1文字変えて赤)
//
// 🚨 守る事: 宣言の本文(文の始まりから終わりまで)は元の文字列をそのまま書く。直し・整形・名前の変更はしない(気づいた不具合は別票)。
// 🚨 移す宣言が「同じファイルに残る上の段の名前」を使っていたら止める(そのまま移すと元のファイルを import し返す=循環になる)。
//    例外は React の別名(const { useState, … } = React)だけ: 新しいファイルで同じ形の1行を作る。
// ⚠ 弱点: 文字列で本物のソースを切り出す試験(例 achieveStd.test.mjs)や「次の宣言」を目印にする試験は、移すと赤になる。台本はそれを見つけない(移した後に npm test で見つける)。
// ⚠ 移す範囲は「文の上に続くコメント行(空行を挟まない)」まで。空行を挟んだ説明コメントは元に残る。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { analyze, sha256 } from './lib-split-ast.mjs';

const REACT_ALIAS_INIT = 'React';

function argOf(argv, k) { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; }

/** 宣言の文の上に続くコメント行(空行を挟まない)と、文の後ろの同じ行のコメントまでを、移す範囲にする。 */
export function moveRange(code, d) {
  let start = d.start;
  // 文の行の頭まで(行頭が空白だけなら)
  let ls = code.lastIndexOf('\n', start - 1) + 1;
  if (/^[ \t]*$/.test(code.slice(ls, start))) start = ls;
  // 上のコメント行
  for (;;) {
    if (start === 0) break;
    const prevEnd = start - 1; // '\n'
    const prevStart = code.lastIndexOf('\n', prevEnd - 1) + 1;
    const line = code.slice(prevStart, prevEnd).replace(/\r$/, '');
    if (/^[ \t]*\/\//.test(line)) { start = prevStart; continue; }
    break;
  }
  let end = d.end;
  const eol = code.indexOf('\n', end);
  const rest = code.slice(end, eol < 0 ? code.length : eol).replace(/\r$/, '');
  if (/^[ \t]*(\/\/.*)?$/.test(rest)) end = eol < 0 ? code.length : eol + 1;
  return { start, end };
}

const relImport = (fromFile, toFile, spec) => {
  if (!spec.startsWith('.')) return spec;
  const abs = path.resolve(path.dirname(fromFile), spec);
  let r = path.relative(path.dirname(toFile), abs).split(path.sep).join('/');
  if (!r.startsWith('.')) r = './' + r;
  return r;
};

/** 純関数: 移動の計画と、新しい2つの中身を作る。fromFile/toFile は repo からの相対パス。 */
export function planMove({ code, fromFile, toFile, names, header }) {
  const A = analyze(code);
  const moving = [];
  for (const n of names) {
    const d = A.decls.find((x) => x.names.includes(n));
    if (!d) throw new Error(`宣言が見つからない: ${n}`);
    if (d.names.length !== 1) throw new Error(`${n}: 1つの文に複数の名前(${d.names.join(',')})は移さない`);
    if (d.exported) throw new Error(`${n}: export された宣言は移さない(呼ぶ側が変わる)`);
    if (!moving.includes(d)) moving.push(d);
  }
  const movingNames = new Set(moving.flatMap((d) => d.names));
  // React の別名の宣言(const { useState, … } = React)
  const aliasDecls = A.decls.filter((d) => d.kind === 'const' && d.node.type === 'VariableDeclaration' && d.node.declarations.length === 1
    && d.node.declarations[0].id.type === 'ObjectPattern' && d.node.declarations[0].init?.type === 'Identifier' && d.node.declarations[0].init.name === REACT_ALIAS_INIT
    && A.imports.get(REACT_ALIAS_INIT)?.source === 'react');
  const aliasNames = new Set(aliasDecls.flatMap((d) => d.names));
  const needAlias = new Set();
  const needImports = new Set();
  const blockers = [];
  for (const d of moving) {
    for (const u of d.usesLocal) {
      if (movingNames.has(u)) continue;
      if (aliasNames.has(u)) { needAlias.add(u); continue; }
      blockers.push(`${d.names[0]} → ${u}`);
    }
    for (const w of d.writes) if (!movingNames.has(w)) blockers.push(`${d.names[0]} が外の ${w} に書く`);
    d.usesImport.forEach((u) => needImports.add(u));
  }
  if (needAlias.size) needImports.add(REACT_ALIAS_INIT);
  // 外から書かれている名前は移さない(let の値が2つになる事故の型)
  for (const r of A.refs) {
    if (!r.write || !movingNames.has(r.name)) continue;
    const owner = A.decls.find((x) => x.start <= r.pos && r.pos < x.end);
    if (!owner || !movingNames.has(owner.names[0])) blockers.push(`${r.name} が移さない所から書かれている`);
  }
  if (blockers.length) throw new Error('同じファイルに残る物に依存しているので移せない(先に platform/ へ出す):\n  ' + blockers.join('\n  '));

  // 元のファイルに残る所から使われている名前 = 新しいファイルが export する名前
  const exportNames = [];
  for (const n of movingNames) {
    const users = A.usedFrom.get(n) || new Set();
    if ([...users].some((u) => !movingNames.has(u))) exportNames.push(n);
  }
  // 並びは元のファイルの順
  moving.sort((a, b) => a.start - b.start);
  const ranges = moving.map((d) => ({ d, ...moveRange(code, d) }));

  // import の行(元のファイルの順・同じ出どころは1行に)
  const bySource = new Map();
  const importOrder = [...needImports].map((n) => ({ n, ...A.imports.get(n) })).sort((a, b) => a.declStart - b.declStart);
  for (const im of importOrder) {
    const src = relImport(fromFile, toFile, im.source);
    if (!bySource.has(src)) bySource.set(src, { def: null, ns: null, named: [] });
    const g = bySource.get(src);
    if (im.imported === 'default') g.def = im.n; else if (im.imported === '*') g.ns = im.n;
    else g.named.push(im.imported === im.n ? im.n : `${im.imported} as ${im.n}`);
  }
  const importLines = [];
  for (const [src, g] of bySource) {
    if (g.ns) importLines.push(`import * as ${g.ns} from '${src}';`);
    const parts = [];
    if (g.def) parts.push(g.def);
    if (g.named.length) parts.push(`{ ${g.named.join(', ')} }`);
    if (parts.length) importLines.push(`import ${parts.join(', ')} from '${src}';`);
  }
  const aliasOrder = aliasDecls.flatMap((d) => d.names).filter((n) => needAlias.has(n));
  if (aliasOrder.length) importLines.push(`const { ${aliasOrder.join(', ')} } = React;`);

  const eol = code.includes('\r\n') ? '\r\n' : '\n';
  const body = ranges.map((r) => code.slice(r.start, r.end).replace(/\s+$/, '')).join(eol + eol);
  const newFile = [header.trimEnd(), '', ...importLines, '', body, '', `export { ${exportNames.join(', ')} };`, ''].join(eol);

  // 元のファイル: 範囲を後ろから抜く
  let out = code;
  for (const r of [...ranges].sort((a, b) => b.start - a.start)) out = out.slice(0, r.start) + out.slice(r.end);
  // 使われなくなった import(小文字始まり=eslint の no-unused-vars の対象)を外す。大文字始まりは規則の外なので触らない(差を小さく)。
  const after = analyze(out);
  const stillUsed = (n) => after.refs.some((r) => r.name === n);
  const dropped = [];
  const importDecls = after.ast.body.filter((s) => s.type === 'ImportDeclaration');
  const edits = [];
  for (const st of importDecls) {
    const drop = st.specifiers.filter((sp) => !/^[A-Z_]/.test(sp.local.name) && !stillUsed(sp.local.name) && A.refs.some((r) => r.name === sp.local.name));
    if (!drop.length) continue;
    drop.forEach((sp) => dropped.push(`${sp.local.name}(${st.source.value})`));
    const keep = st.specifiers.filter((sp) => !drop.includes(sp));
    let text;
    if (!keep.length) text = '';
    else {
      const def = keep.find((sp) => sp.type === 'ImportDefaultSpecifier');
      const ns = keep.find((sp) => sp.type === 'ImportNamespaceSpecifier');
      const named = keep.filter((sp) => sp.type === 'ImportSpecifier').map((sp) => out.slice(sp.start, sp.end));
      const parts = [];
      if (def) parts.push(def.local.name);
      if (ns) parts.push(`* as ${ns.local.name}`);
      if (named.length) parts.push(`{ ${named.join(', ')} }`);
      text = `import ${parts.join(', ')} from ${out.slice(st.source.start, st.source.end)};`;
    }
    edits.push({ start: st.start, end: st.end, text });
  }
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    let { start, end } = e;
    if (!e.text) { // 行ごと消す
      const ls = out.lastIndexOf('\n', start - 1) + 1;
      const le = out.indexOf('\n', end);
      if (/^[ \t]*$/.test(out.slice(ls, start)) && /^[ \t]*(\/\/.*)?\r?$/.test(out.slice(end, le < 0 ? out.length : le))) { start = ls; end = le < 0 ? out.length : le + 1; }
    }
    out = out.slice(0, start) + e.text + out.slice(end);
  }
  // 新しい import を元のファイルの最後の import 文の次の行へ
  const last = analyze(out).ast.body.filter((s) => s.type === 'ImportDeclaration').pop();
  let spec = path.relative(path.dirname(fromFile), toFile).split(path.sep).join('/');
  if (!spec.startsWith('.')) spec = './' + spec;
  const line = `import { ${exportNames.join(', ')} } from '${spec}'; // 🚚 移動だけ(gen-move-decls・本文は1文字も変えていない・証明は verify-move-proof)`;
  if (exportNames.length) {
    const at = out.indexOf('\n', last.end) + 1;
    out = out.slice(0, at) + line + eol + out.slice(at);
  }
  const manifest = moving.map((d) => ({ name: d.names[0], sha256: sha256(d.text), chars: d.text.length, lines: d.endLine - d.line + 1 }));
  return { newFile, newFrom: out, exportNames, dropped, manifest, importLines };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  const argv = process.argv.slice(2);
  const fromFile = argOf(argv, '--from') || 'src/App.firebase.jsx';
  const toFile = argOf(argv, '--to');
  const names = (argOf(argv, '--names') || '').split(',').map((s) => s.trim()).filter(Boolean);
  const header = fs.readFileSync(argOf(argv, '--header'), 'utf8');
  if (!toFile || !names.length) { console.error('使い方: --from <元> --to <先> --names A,B --header <ファイル>'); process.exit(2); }
  if (fs.existsSync(toFile)) { console.error(`🛑 ${toFile} は既に在る(上書きしない)`); process.exit(2); }
  const code = fs.readFileSync(fromFile, 'utf8');
  const r = planMove({ code, fromFile, toFile, names, header });
  console.log(`移す宣言 ${r.manifest.length} 個: ${r.manifest.map((m) => `${m.name}(${m.lines}行)`).join(' ')}`);
  console.log(`新しいファイルの import: ${r.importLines.length} 行 / export: ${r.exportNames.join(', ')}`);
  console.log(`元から外した import(使われなくなった物): ${r.dropped.join(' ') || 'なし'}`);
  if (argv.includes('--dry')) { console.log('(--dry: 書かない)'); process.exit(0); }
  fs.mkdirSync(path.dirname(toFile), { recursive: true });
  fs.writeFileSync(toFile, r.newFile);
  fs.writeFileSync(fromFile, r.newFrom);
  const mf = 'scripts/move-manifest.json';
  const cur = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')) : { _これは何: '移動の台本(gen-move-decls)が移した宣言と本文の sha256。verify-move-proof が元の版と突き合わせる。', moves: [] };
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  cur.moves.push({ base, from: fromFile, to: toFile, decls: r.manifest, droppedImports: r.dropped });
  fs.writeFileSync(mf, JSON.stringify(cur, null, 1) + '\n');
  console.log(`✅ 書いた: ${toFile} / ${fromFile} / ${mf}`);
}
