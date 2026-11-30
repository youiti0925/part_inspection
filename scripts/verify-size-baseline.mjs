#!/usr/bin/env node
// 目的: src の各ファイルの行数が size-baseline.json(台帳)より増えていないか見る歯止め。増えたら赤。
// 入力: src/**/*.{js,jsx,mjs,ts,tsx}(試験 *.test.* は除く)・scripts/size-baseline.json
// 出力: 標準出力に判定。exit 0=緑 / 1=赤。--update で台帳を今の値に書き直す(下げる時だけ使う)。
// 呼ぶ人: scripts/check-all.mjs の段 / 手(node scripts/verify-size-baseline.mjs)。
// 触る外の物: 台帳の書き込みは --update の時だけ。ネットも本番も触らない。
// 確かめ方: node scripts/selftest-size-baseline.mjs
// 決まり: 新しいファイルは 600行以内・2万字以内(超えるなら台帳 bigChars に理由つきで)。既存は台帳の行数より増やさない。数字を上げるのは決定ログに1行書いた時だけ。
import fs from 'node:fs';
import { reasonFromArgv, checkReason, carryHistory } from './ratchet-update.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMIT = 600;
export const CHAR_LIMIT = 20000; // 2万字(個人用 Copilot の返しの実測 24,258字から来た目安)。超える物は台帳 bigChars に理由つきで登録した物だけ
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BASELINE_FILE = path.join(__dirname, 'size-baseline.json');

export const countLines = (text) => {
  if (!text) return 0;
  const n = text.split('\n').length;
  return text.endsWith('\n') ? n - 1 : n;
};

export function listSources(root = ROOT) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
      if (!/\.(js|jsx|mjs|ts|tsx)$/.test(e.name) || /\.test\.[a-z]+$/.test(e.name)) continue;
      out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  };
  walk(path.join(root, 'src'));
  return out.sort();
}

export function measure(root = ROOT) {
  const files = {};
  for (const f of listSources(root)) files[f] = countLines(fs.readFileSync(path.join(root, f), 'utf8'));
  return files;
}

/** 2万字(CR を除いた文字数)を超える src のファイル→字数。 */
export function measureChars(root = ROOT) {
  const out = {};
  for (const f of listSources(root)) {
    const n = fs.readFileSync(path.join(root, f), 'utf8').replace(/\r/g, '').length;
    if (n > CHAR_LIMIT) out[f] = n;
  }
  return out;
}

export const summarize = (files) => {
  const v = Object.values(files);
  return { count: v.length, over600: v.filter((n) => n > LIMIT).length, max: v.length ? Math.max(...v) : 0 };
};

/** now(今の行数の表)と baseline(台帳)を比べる。純関数。 */
export function judge(now, baseline, nowChars = null) {
  const red = [], shrink = [];
  const bf = baseline.files || {};
  for (const [f, n] of Object.entries(now)) {
    if (!(f in bf)) { if (n > LIMIT) red.push(`${f}: 新しいファイルが ${n} 行(新規は ${LIMIT} 行以内)`); continue; }
    if (n > bf[f]) red.push(`${f}: ${bf[f]} → ${n} 行に増えた(台帳より増やさない)`);
    else if (n < bf[f]) shrink.push(`${f}: ${bf[f]} → ${n}`);
  }
  for (const f of Object.keys(bf)) if (!(f in now)) shrink.push(`${f}: 無くなった(台帳から外せる)`);
  // 字数の門: 2万字超は台帳 bigChars に理由つきで載っている物だけ・載せた字数より増やさない(nowChars を渡した時だけ見る)
  if (nowChars) {
    const bc = baseline.bigChars || {};
    for (const [f, n] of Object.entries(nowChars)) {
      if (!(f in bc)) red.push(`${f}: ${n} 字で ${CHAR_LIMIT} 字を超えた(台帳 bigChars に理由つきで載せるか、割る)`);
      else if (n > bc[f].chars) red.push(`${f}: ${bc[f].chars} → ${n} 字に増えた(2万字超の例外は増やさない)`);
      else if (n < bc[f].chars) shrink.push(`${f}: ${bc[f].chars} → ${n} 字`);
      if (f in bc && !String(bc[f].reason || '').trim()) red.push(`${f}: bigChars に理由が書かれていない`);
    }
    for (const f of Object.keys(bc)) if (!(f in nowChars)) shrink.push(`${f}: 2万字以下になった(bigChars から外せる)`);
  }
  const s = summarize(now), b = baseline.summary || { over600: 0, max: 0 };
  if (s.over600 > b.over600) red.push(`${LIMIT}行超の本数が ${b.over600} → ${s.over600} に増えた`);
  if (s.max > b.max) red.push(`最大行数が ${b.max} → ${s.max} に増えた`);
  return { red, shrink, summary: s };
}

function main() {
  const now = measure();
  const nowChars = measureChars();
  if (process.argv.includes('--update')) {
    let prev = null; try { prev = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')); } catch { /* 初回 */ }
    const reason = reasonFromArgv(process.argv);
    const chk = checkReason(!!prev && judge(now, prev).red.length > 0, reason);
    if (!chk.ok) { console.log('❌ ' + chk.msg); return 1; }
    const today = new Date().toISOString().slice(0, 10);
    const doc = { _これは何: 'src の各ファイルの行数の台帳(増えたら赤)。下げる時だけ --update。上げる更新には --reason "20字以上" が要り、_履歴に残る。', _更新日: today, ...(prev && prev._注記 ? { _注記: prev._注記 } : {}), _履歴: carryHistory(prev, reason, today, 'size'), summary: summarize(now), bigChars: Object.fromEntries(Object.entries(nowChars).map(([f, n]) => [f, { chars: n, reason: (prev && prev.bigChars && prev.bigChars[f] && prev.bigChars[f].reason) || reason || '' }])), files: now };
    fs.writeFileSync(BASELINE_FILE, JSON.stringify(doc, null, 1) + '\n');
    console.log(`台帳を書き直しました: ${doc.summary.count} 本 / ${LIMIT}行超 ${doc.summary.over600} 本 / 最大 ${doc.summary.max}`);
    return 0;
  }
  if (!fs.existsSync(BASELINE_FILE)) { console.log('❌ scripts/size-baseline.json が無い(--update で作る)'); return 1; }
  const r = judge(now, JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')), nowChars);
  console.log(`大きさの台帳: ${r.summary.count} 本 / ${LIMIT}行超 ${r.summary.over600} 本 / 最大 ${r.summary.max} 行 / ${CHAR_LIMIT}字超 ${Object.keys(nowChars).length} 本`);
  if (r.shrink.length) console.log(`  ✂ 減ったので台帳を下げられます(node scripts/verify-size-baseline.mjs --update): ${r.shrink.length} 件\n    ` + r.shrink.slice(0, 10).join('\n    '));
  if (r.red.length) { console.log('❌ 増えました:\n  ' + r.red.join('\n  ')); return 1; }
  console.log('✅ 増えていません');
  return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
