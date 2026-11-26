#!/usr/bin/env node
// 目的: 3アプリ共通の src ファイル(scripts/shared-manifest.json)の本文が、台帳と同じか見る門。片方だけ直した共通ファイルを赤にする。
// 入力: scripts/shared-manifest.json(path・bodySha256・chars)・src の各ファイル。本文の測り方は compare-shared-3apps.mjs の bodyOf。
// 出力: 標準出力に判定(違うファイルと字数の差)。exit 0=緑 / 1=赤。何も書かない。
// 呼ぶ人: scripts/check-all.mjs の段 / 手(node scripts/verify-shared-sync.mjs)。
// 触る外の物: 読むだけ(自アプリの src と台帳)。ネット・本番は触らない。
// 確かめ方: node scripts/selftest-shared-sync.mjs
// 決まり: 共通ファイルを直す時は同じ日に3アプリへ同じ本文を入れ、台帳を同じ内容に更新する。ヘッダ(先頭の // 行)は各アプリで違ってよい。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bodyOf, bodySha } from './compare-shared-3apps.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export function judge(manifest, root = ROOT) {
  const red = [];
  for (const e of manifest.files || []) {
    const p = path.join(root, e.path);
    if (!fs.existsSync(p)) { red.push(`${e.path} … ファイルが無い`); continue; }
    const t = fs.readFileSync(p, 'utf8');
    if (bodySha(t) !== e.bodySha256) red.push(`${e.path} … 本文が台帳と違う(${bodyOf(t).length} 字・台帳 ${e.chars} 字)`);
  }
  return red;
}

function main() {
  const f = path.join(__dirname, 'shared-manifest.json');
  if (!fs.existsSync(f)) { console.log('❌ scripts/shared-manifest.json が無い'); return 1; }
  const manifest = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!manifest.files || manifest.files.length === 0) { console.log('❌ 台帳が空(黙って0本を緑にしない)'); return 1; }
  const red = judge(manifest);
  console.log(`共通ファイルの同期: ${manifest.files.length} 本を確認`);
  if (red.length) {
    console.log(red.slice(0, 20).map((x) => '  ❌ ' + x).join('\n'));
    console.log(`❌ 台帳と違う共通ファイル ${red.length} 本(同じ日に3アプリへ同じ本文を入れ、台帳も更新する)`);
    return 1;
  }
  console.log('✅ 共通ファイルは台帳どおり');
  return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
