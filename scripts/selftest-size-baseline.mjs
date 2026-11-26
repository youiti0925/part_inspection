#!/usr/bin/env node
// 目的: verify-size-baseline.mjs の判定が「増えたら赤・同じなら緑・減ったら提案」になっているか自己試験する。
// 入力: なし(判定の純関数に作り物の表を渡す)。
// 出力: 標準出力・exit 0=全部合格。
// 呼ぶ人: scripts/check-all.mjs の第23段 / 手。
// 触る外の物: 無し。
// 確かめ方: このファイルを実行する(node scripts/selftest-size-baseline.mjs)。
import assert from 'node:assert/strict';
import { judge, countLines, LIMIT, CHAR_LIMIT } from './verify-size-baseline.mjs';

const base = { summary: { over600: 1, max: 1000 }, files: { 'src/a.js': 1000, 'src/b.js': 50 } };
let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`  ✅ ${name}`); };

t('同じなら緑', () => assert.equal(judge({ 'src/a.js': 1000, 'src/b.js': 50 }, base).red.length, 0));
t('既存が1行増えたら赤', () => assert.ok(judge({ 'src/a.js': 1001, 'src/b.js': 50 }, base).red.length >= 1));
t('小さい既存が増えても台帳より増えたら赤', () => assert.ok(judge({ 'src/a.js': 1000, 'src/b.js': 51 }, base).red.length === 1));
t('減ったら緑+提案', () => { const r = judge({ 'src/a.js': 900, 'src/b.js': 50 }, base); assert.equal(r.red.length, 0); assert.equal(r.shrink.length, 1); });
t('新ファイルが上限以内なら緑', () => assert.equal(judge({ 'src/a.js': 1000, 'src/b.js': 50, 'src/c.js': LIMIT }, base).red.length, 0));
t('新ファイルが上限超なら赤(本数と合わせて2つ)', () => assert.ok(judge({ 'src/a.js': 1000, 'src/b.js': 50, 'src/c.js': LIMIT + 1 }, base).red.length >= 1));
t('消えたファイルは緑+提案', () => { const r = judge({ 'src/a.js': 1000 }, base); assert.equal(r.red.length, 0); assert.equal(r.shrink.length, 1); });
t('行の数え方', () => { assert.equal(countLines(''), 0); assert.equal(countLines('a\nb\n'), 2); assert.equal(countLines('a\nb'), 2); });
// 字数の門(2万字): 台帳 bigChars に載せた物だけ可・増えたら赤・新しい2万字超は赤
const cb = { ...base, bigChars: { 'src/a.js': { chars: 30000, reason: '1つの宣言で割れない' } } };
const now2 = { 'src/a.js': 1000, 'src/b.js': 50 };
t('字数: 台帳どおりなら緑', () => assert.equal(judge(now2, cb, { 'src/a.js': 30000 }).red.length, 0));
t('字数: 載せた物が増えたら赤', () => assert.ok(judge(now2, cb, { 'src/a.js': 30001 }).red.length === 1));
t('字数: 台帳に無い新しい2万字超は赤(負の対照)', () => assert.ok(judge(now2, cb, { 'src/a.js': 30000, 'src/b.js': CHAR_LIMIT + 1 }).red.length === 1));
t('字数: 理由の無い登録は赤', () => assert.ok(judge(now2, { ...base, bigChars: { 'src/a.js': { chars: 30000, reason: ' ' } } }, { 'src/a.js': 30000 }).red.length === 1));
t('字数: 減ったら緑+提案・字数を渡さなければ見ない', () => { const r = judge(now2, cb, { 'src/a.js': 25000 }); assert.equal(r.red.length, 0); assert.equal(r.shrink.length, 1); assert.equal(judge(now2, cb).red.length, 0); });
console.log(`自己試験 ${n} 件 合格`);
