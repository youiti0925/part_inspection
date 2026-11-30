#!/usr/bin/env node
// 目的: 共通ファイルの同期の門(verify-shared-sync)が、本文の違いで赤・ヘッダだけの違いで緑になる事を、作り物のフォルダで確かめる。
// 入力: 一時フォルダに作る小さな src(本物は読まない)。
// 出力: 標準出力に ✅/❌。exit 0=全部緑 / 1=赤。
// 呼ぶ人: scripts/check-all.mjs の段 / 手。
// 触る外の物: OS の一時フォルダだけ(終わりに消す)。
// 確かめ方: node scripts/selftest-shared-sync.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bodySha } from './compare-shared-3apps.mjs';
import { judge } from './verify-shared-sync.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-sync-'));
fs.mkdirSync(path.join(dir, 'src'));
const BODY = 'export const a = 1;\n';
const file = path.join(dir, 'src', 'x.js');
const manifest = { files: [{ path: 'src/x.js', bodySha256: bodySha(BODY), chars: BODY.length }] };
let bad = 0;
const t = (name, ok) => { console.log(`${ok ? '✅' : '❌'} ${name}`); if (!ok) bad++; };
try {
  fs.writeFileSync(file, BODY);
  t('同じ本文は緑', judge(manifest, dir).length === 0);
  fs.writeFileSync(file, '// 目的: a\n// 呼ぶ人: 別\n' + BODY);
  t('ヘッダ(先頭の // 行)だけ違うのは緑', judge(manifest, dir).length === 0);
  fs.writeFileSync(file, BODY.replace('1', '12'));
  t('本文を1字足すと赤', judge(manifest, dir).length === 1);
  fs.writeFileSync(file, BODY.replace(/\n/g, '\r\n'));
  t('改行コードだけ違うのは緑', judge(manifest, dir).length === 0);
  fs.rmSync(file);
  t('ファイルが無いと赤', judge(manifest, dir).length === 1);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(bad ? 1 : 0);
