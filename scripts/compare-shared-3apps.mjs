#!/usr/bin/env node
// 目的: 最終・製品・部品の3つの作業場を読み、src の「本文が3つとも同じ」ファイルを一覧にして共通の台帳(shared-manifest.json)を作り直す。
// 入力: --final <dir> --product <dir> --parts <dir>(各アプリの作業場の根。読むだけ)・--write(付けた時だけ台帳を書く)。
// 出力: 標準出力に「3つとも同じ本数・字数」と、2つだけ同じ/違う本数。--write で scripts/shared-manifest.json を書く。
// 呼ぶ人: 手(共通ファイルを直した日・台帳を作り直す日)。verify-shared-sync.mjs が同じ本文の測り方(bodyOf)を使う。
// 触る外の物: 3つの作業場の src を読むだけ(書かない)。--write の時だけ自アプリの scripts/shared-manifest.json。ネット・本番は触らない。
// 確かめ方: node scripts/selftest-shared-sync.mjs
// 決まり: 本文=改行を LF にし、先頭から続く // コメント行(6行ヘッダ等)を除いた残り。ヘッダはアプリごとに違ってよい。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function bodyOf(text) {
  const lines = String(text).replace(/\r\n/g, '\n').replace(/^﻿/, '').split('\n');
  let i = 0;
  while (i < lines.length && /^\s*\/\//.test(lines[i])) i++;
  return lines.slice(i).join('\n');
}
export const bodySha = (text) => crypto.createHash('sha256').update(bodyOf(text), 'utf8').digest('hex');

export function listSrc(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
      if (/\.(js|jsx|mjs|ts|tsx)$/.test(e.name)) out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  };
  const src = path.join(root, 'src');
  if (fs.existsSync(src)) walk(src);
  return out.sort();
}

/** 3つの根から「3つとも本文が同じ」ファイルの台帳の行を作る。 */
export function compare(roots) {
  const maps = roots.map((r) => {
    const m = new Map();
    for (const f of listSrc(r)) { const t = fs.readFileSync(path.join(r, f), 'utf8'); m.set(f, { sha: bodySha(t), chars: bodyOf(t).length }); }
    return m;
  });
  const [a, ...rest] = maps;
  const same = [];
  let partial = 0, differ = 0;
  for (const [f, v] of a) {
    const others = rest.map((m) => m.get(f));
    if (others.every((o) => o && o.sha === v.sha)) same.push({ path: f, bodySha256: v.sha, chars: v.chars });
    else if (others.some((o) => o && o.sha === v.sha)) partial++;
    else if (others.some(Boolean)) differ++;
  }
  return { same, partial, differ };
}

function arg(name) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const roots = ['--final', '--product', '--parts'].map(arg);
  if (roots.some((r) => !r)) { console.log('使い方: node scripts/compare-shared-3apps.mjs --final <dir> --product <dir> --parts <dir> [--write]'); process.exit(2); }
  const r = compare(roots.map((x) => path.resolve(x)));
  const chars = r.same.reduce((s, x) => s + x.chars, 0);
  console.log(`3つとも本文が同じ: ${r.same.length} 本・${chars} 字 / 2つだけ同じ: ${r.partial} 本 / 3つとも違う(同名): ${r.differ} 本`);
  if (process.argv.includes('--write')) {
    const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shared-manifest.json');
    const doc = { _これは何: '3アプリ(最終・製品・部品)で本文が同じ src ファイルの台帳。本文=LF・先頭の // コメント行を除いた残りの sha256。共通ファイルを直す時は同じ日に3アプリへ同じ本文を入れ、台帳も同じ内容に更新する(DESIGN_split_product_parts_1121 §2)。', _更新日: new Date().toISOString().slice(0, 10), count: r.same.length, files: r.same };
    fs.writeFileSync(out, JSON.stringify(doc, null, 1) + '\n');
    console.log(`台帳を書きました: ${out}`);
  }
}
