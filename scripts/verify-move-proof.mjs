// 目的: 移動の証明。移した宣言の本文が元の版と1文字も違わない事(sha256 一致)と、元のファイルの残りが import の行以外は変わっていない事を機械で示す。
// 入力: node scripts/verify-move-proof.mjs [--base <git の版>] [--residual] [--only <移した先>]。scripts/move-manifest.json を読む。
// 出力: 標準出力に宣言ごとの 一致/不一致 と、元のファイルの「import 以外の文」の差の数。exit 0=証明できた / 1=違いがある。
// 呼ぶ人: 人(移動のコミットの前)・scripts/selftest-split-tools.mjs。
// 触る外の物: git show で元の版を読むだけ(書かない・ネットなし)。
// 確かめ方: node scripts/selftest-split-tools.mjs
//
// 見る物: ①manifest の sha256 = 元の版の宣言の本文の sha256 = 移した先のファイルの宣言の本文の sha256(3つが同じ)
//         ②元のファイルの import 以外の上の段の文の並びが「元の版 − 移した宣言」と1文字も違わない(--residual の時だけ見る)
// ⚠ 見えない物(弱点・2026-11-14 確認 REVIEW_split_s1_1114 の L3):
//   ・初期化の順(import された側が先に評価される)の違い。移すのは React と import だけに依存する宣言に限る(gen-move-decls が止める)。
//   ・上の段の宣言と宣言の「間のコメント」と import の行は比べない(文の本文だけ)。コメントが消えていないかは git diff で人が見る。
//   ・②は文を「並び順の位置」で突き合わせる。1文を足す・消すと後ろが全部ずれ、違いが数百件と出る(赤になる事は正しいが数は当てにならない)。
//     lazy 化など移動でないコミットの後は ②を使わず ①だけ(既定)で見る。
//   ・常設の門(check-all)には入れない: 移した後に本文を直すと必ず赤になる道具なので、移動のコミットの時だけ使う。
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parse, topLevelDecls, sha256 } from './lib-split-ast.mjs';

export function proveOne({ baseFrom, nowFrom, nowTo, manifestMove, hashOnly }) {
  const errors = [];
  const ok = [];
  const baseDecls = topLevelDecls(parse(baseFrom), baseFrom);
  const toDecls = topLevelDecls(parse(nowTo), nowTo);
  const movedNames = new Set(manifestMove.decls.map((d) => d.name));
  for (const m of manifestMove.decls) {
    const b = baseDecls.find((d) => d.names.includes(m.name));
    const t = toDecls.find((d) => d.names.includes(m.name));
    const hb = b && sha256(b.text), ht = t && sha256(t.text);
    if (!b) errors.push(`${m.name}: 元の版に無い`);
    else if (!t) errors.push(`${m.name}: 移した先に無い`);
    else if (hb !== m.sha256 || ht !== m.sha256) errors.push(`${m.name}: 本文が違う(元 ${hb.slice(0, 12)} / 先 ${ht.slice(0, 12)} / 台帳 ${m.sha256.slice(0, 12)})`);
    else ok.push(`${m.name} ${m.sha256.slice(0, 16)} ${m.chars}字`);
  }
  let residual = null;
  if (!hashOnly) {
    const stmts = (code, skip) => parse(code).body.filter((s) => s.type !== 'ImportDeclaration').map((s) => ({ s, text: code.slice(s.start, s.end) }))
      .filter(({ s }) => !skip(s));
    const nameOf = (s) => { const n = s.type === 'ExportNamedDeclaration' && s.declaration ? s.declaration : s; return n.id?.name || (n.declarations?.length === 1 && n.declarations[0].id.name) || null; };
    const a = stmts(baseFrom, (s) => movedNames.has(nameOf(s))).map((x) => x.text);
    const b = stmts(nowFrom, () => false).map((x) => x.text);
    let diff = 0;
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) { diff++; if (diff <= 3) errors.push(`元のファイルの残りの文 #${i} が違う: ${(b[i] || '(無い)').slice(0, 80)}`); }
    residual = { base: a.length, now: b.length, diff };
    if (diff) errors.push(`元のファイルの import 以外の文の差 ${diff} 件`);
  }
  return { ok, errors, residual };
}

const isMain = process.argv[1] && /verify-move-proof.mjs$/.test(process.argv[1]);
if (isMain) {
  // 既定: 台帳の各移動の base(移した時の版)と今を比べる(①だけ)。--base <版> --residual で②も見る(移動のコミットの直前に使う)。
  const argv = process.argv.slice(2);
  const baseArg = argv.includes('--base') ? argv[argv.indexOf('--base') + 1] : null;
  const residual = argv.includes('--residual');
  if (residual && !baseArg) { console.error('--residual には --base <版> が要る'); process.exit(2); }
  const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
  const mfPath = 'scripts/move-manifest.json';
  if (!fs.existsSync(mfPath)) { console.log('移動の台帳が無い(まだ何も移していない)'); process.exit(0); }
  const mf = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
  let bad = 0;
  const show = (ref, f) => execFileSync('git', ['show', `${ref}:${f}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const moves = mf.moves.filter((m) => !only || m.to === only);
  for (const m of moves) {
    const base = baseArg || m.base;
    const r = proveOne({ baseFrom: show(base, m.from), nowFrom: fs.readFileSync(m.from, 'utf8'), nowTo: fs.readFileSync(m.to, 'utf8'), manifestMove: m, hashOnly: true });
    console.log(`■ ${m.from} → ${m.to}(元の版 ${String(base).slice(0, 10)})`);
    r.ok.forEach((x) => console.log(`  ✅ 一致 ${x}`));
    r.errors.forEach((x) => console.log(`  ❌ ${x}`));
    bad += r.errors.length;
  }
  if (residual) {
    const froms = new Map();
    for (const m of moves) froms.set(m.from, [...(froms.get(m.from) || []), ...m.decls]);
    for (const [from, decls] of froms) {
      const baseFrom = show(baseArg, from);
      const rr = proveOne({ baseFrom, nowFrom: fs.readFileSync(from, 'utf8'), nowTo: baseFrom, manifestMove: { decls }, hashOnly: false });
      const errs = rr.errors.filter((e) => /元のファイル/.test(e));
      console.log(`■ ${from} の残り: import 以外の文 (元の版−移した物)=${rr.residual.base} / 今=${rr.residual.now} / 違い=${rr.residual.diff}`);
      errs.forEach((x) => console.log(`  ❌ ${x}`));
      bad += errs.length;
    }
  }
  console.log(bad ? `❌ 証明できない(${bad} 件)` : '✅ 移動の証明: 本文は1文字も変わっていない' + (residual ? '・元のファイルの残りは import 以外同じ' : ''));
  process.exit(bad ? 1 : 0);
}
