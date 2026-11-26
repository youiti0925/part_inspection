// 目的: 移動の台本(split-outline / split-move / verify-move-proof / verify-import-cycles)が共通で使う「JSX を読んで、上の段の宣言と依存を出す」部品。
// 入力: ファイルの中身(文字列)。
// 出力: 上の段の宣言の一覧(名前・始め/終わりの位置・本文)と、宣言ごとに「同じファイルの上の段のどの名前を使うか」「どの import を使うか」。
// 呼ぶ人: scripts/split-outline.mjs・scripts/split-move.mjs・scripts/verify-move-proof.mjs・scripts/split-lazy.mjs。
// 触る外の物: なし(読むだけ・書かない)。
// 確かめ方: node scripts/selftest-split-tools.mjs
//
// なぜ自前か: madge などは入っていない。acorn / acorn-jsx / eslint-scope / eslint-visitor-keys は eslint と vite の依存として既に node_modules にある(新しい依存を足さない)。
// ⚠ eslint-scope は JSX の名前(<Foo/>)を参照として数えない。ここで JSX の名前を自分で拾い、内側の宣言で隠れていないかを scope で確かめる。
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const acorn = require('acorn');
const jsx = require('acorn-jsx');
const eslintScope = require('eslint-scope');
const evk = require('eslint-visitor-keys');

const Parser = acorn.Parser.extend(jsx());

export const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

export function parse(code) {
  return Parser.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true, ranges: true, allowHashBang: true });
}

/** 上の段の文を「名前つき宣言」に読み替える。export const X = … / function X / class X / const X = … (1宣言子だけの物)。 */
export function topLevelDecls(ast, code) {
  const out = [];
  for (const st of ast.body) {
    let node = st;
    let exported = false;
    if (st.type === 'ExportNamedDeclaration' && st.declaration) { node = st.declaration; exported = true; }
    const names = [];
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') { if (node.id) names.push(node.id.name); }
    else if (node.type === 'VariableDeclaration') {
      for (const d of node.declarations) collectPatternNames(d.id, names);
    } else continue;
    out.push({
      names, kind: node.type === 'VariableDeclaration' ? node.kind : node.type,
      exported, start: st.start, end: st.end,
      line: st.loc.start.line, endLine: st.loc.end.line,
      text: code.slice(st.start, st.end), node: st,
    });
  }
  return out;
}

function collectPatternNames(p, names) {
  if (!p) return;
  if (p.type === 'Identifier') names.push(p.name);
  else if (p.type === 'ObjectPattern') p.properties.forEach((q) => collectPatternNames(q.type === 'RestElement' ? q.argument : q.value, names));
  else if (p.type === 'ArrayPattern') p.elements.forEach((q) => collectPatternNames(q, names));
  else if (p.type === 'RestElement') collectPatternNames(p.argument, names);
  else if (p.type === 'AssignmentPattern') collectPatternNames(p.left, names);
}

/** import の一覧: 名前 → { source, imported('default' | '*' | 名前), declStart }。 */
export function importMap(ast) {
  const m = new Map();
  for (const st of ast.body) {
    if (st.type !== 'ImportDeclaration') continue;
    for (const sp of st.specifiers) {
      const imported = sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.type === 'ImportNamespaceSpecifier' ? '*' : (sp.imported.name ?? sp.imported.value);
      m.set(sp.local.name, { source: st.source.value, imported, declStart: st.start, declEnd: st.end });
    }
  }
  return m;
}

/** モジュールの段の名前が、どの位置から使われているか(JSX の名前も含む)。返り値: [{ name, pos }]。 */
export function moduleRefs(ast) {
  const sm = eslintScope.analyze(ast, { ecmaVersion: 2022, sourceType: 'module', childVisitorKeys: evk.KEYS, fallback: 'iteration' });
  const moduleScope = sm.scopes.find((s) => s.type === 'module');
  const refs = [];
  for (const v of moduleScope.variables) {
    for (const r of v.references) refs.push({ name: v.name, pos: r.identifier.start, write: r.isWrite() });
  }
  // JSX の名前(<Foo …>・<Foo.Bar …>)を拾う。小文字始まり(div 等)は HTML の札なので数えない。
  const scopes = sm.scopes.filter((s) => s.type !== 'global');
  const innermost = (pos) => {
    let best = null;
    for (const s of scopes) { const b = s.block; if (b.start <= pos && pos < b.end && (!best || (b.end - b.start) < (best.block.end - best.block.start))) best = s; }
    return best;
  };
  const resolvesToModule = (name, pos) => {
    for (let s = innermost(pos); s; s = s.upper) {
      if (s.set.has(name)) return s === moduleScope;
    }
    return false;
  };
  walk(ast, (n) => {
    if (n.type !== 'JSXOpeningElement') return;
    let id = n.name;
    while (id.type === 'JSXMemberExpression') id = id.object;
    if (id.type !== 'JSXIdentifier') return;
    if (!/^[A-Z_$]/.test(id.name) && n.name.type === 'JSXIdentifier') return;
    if (resolvesToModule(id.name, id.start)) refs.push({ name: id.name, pos: id.start, write: false, jsx: true });
  });
  return refs;
}

export function walk(node, fn) {
  if (!node || typeof node.type !== 'string') return;
  fn(node);
  const keys = evk.KEYS[node.type] || Object.keys(node).filter((k) => k !== 'loc' && k !== 'range');
  for (const k of keys) {
    const c = node[k];
    if (Array.isArray(c)) c.forEach((x) => walk(x, fn)); else if (c && typeof c.type === 'string') walk(c, fn);
  }
}

/** ファイル全体の解析: 宣言ごとの依存(同じファイルの上の段の名前・import の名前)と、宣言の外からの参照。 */
export function analyze(code) {
  const ast = parse(code);
  const decls = topLevelDecls(ast, code);
  const imports = importMap(ast);
  const refs = moduleRefs(ast);
  const ownerOf = (pos) => decls.find((d) => d.start <= pos && pos < d.end) || null;
  const declByName = new Map();
  for (const d of decls) for (const n of d.names) declByName.set(n, d);
  for (const d of decls) { d.usesLocal = new Set(); d.usesImport = new Set(); d.writes = new Set(); }
  const usedFrom = new Map(); // 名前 → 使っている宣言名の集合('(top)' = 宣言の外)
  for (const r of refs) {
    const owner = ownerOf(r.pos);
    const ownerName = owner ? owner.names[0] : '(top)';
    if (owner && owner.names.includes(r.name) && !r.write) { /* 自分自身の名前(再帰)も数える */ }
    if (owner) {
      if (declByName.has(r.name) && !owner.names.includes(r.name)) owner.usesLocal.add(r.name);
      if (imports.has(r.name)) owner.usesImport.add(r.name);
      if (r.write && !(owner.names.includes(r.name))) owner.writes.add(r.name);
    }
    if (!usedFrom.has(r.name)) usedFrom.set(r.name, new Set());
    usedFrom.get(r.name).add(ownerName);
  }
  return { ast, decls, imports, refs, declByName, usedFrom };
}
