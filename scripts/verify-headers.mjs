#!/usr/bin/env node
// 目的: 各ファイルの先頭コメントに6行ヘッダ(目的/入力/出力/呼ぶ人/触る外の物/確かめ方)が在るか数え、欠けが増えたら赤にする歯止め。
// 入力: src/**(試験を除く)と scripts/*.{mjs,js}(試験を除く)の先頭 25 行・scripts/headers-baseline.json(今欠けている物の凍結リスト)。
// 出力: 標準出力に判定。exit 0=緑 / 1=赤。--update で凍結リストを今の欠けに書き直す(ヘッダを足した後に下げる時だけ)。
// 呼ぶ人: scripts/check-all.mjs の段 / 手。
// 触る外の物: --update の時の凍結リストだけ。
// 確かめ方: node scripts/selftest-headers.mjs
// 決まり: src の features・ui・app・domain・platform は 目的の先頭に画面の言葉「…」も必要(凍結なし・清水さん本人 2026-11-15)。新しいファイルは6行が全部必要。凍結リストにある既存は直すまで赤にしない(リストに足すのは禁止・減らすだけ)。
import fs from 'node:fs';
import { reasonFromArgv, checkReason, carryHistory } from './ratchet-update.mjs';
import path from 'node:path';
import { parseHeader, screenWords, TOP_DIRS } from './gen-screen-index.mjs';
import { fileURLToPath } from 'node:url';

export const LABELS = ['目的', '入力', '出力', '呼ぶ人', '触る外の物', '確かめ方'];
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BASELINE_FILE = path.join(__dirname, 'headers-baseline.json');

/** 先頭 25 行のコメント行から、見つからない見出しを返す。純関数。 */
export function missingLabels(text) {
  const head = text.split('\n').slice(0, 25).filter((l) => /^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');
  // 見出しは行の頭(コメント記号の次)に置き、コロンの後ろに中身が要る。1行に6つ並べても合格にしない。
  return LABELS.filter((k) => !new RegExp('^[ \\t]*(//|/\\*+|\\*)[ \\t]*' + k + '[ \\t]*[:：][ \\t]*\\S', 'm').test(head));
}

/** 画面の言葉(目的の先頭の「」)が無いか。目的の行が有るのに「」が無い時だけ true(ヘッダ自体が無い物は missingLabels の仕事)。純関数。 */
export function lacksScreenWord(text) {
  const h = parseHeader(text);
  return !!h['目的'] && screenWords(h['目的']).length === 0;
}
/** 画面の言葉が必須の対象か(docs/画面から探す.md が表にする層だけ。清水さん本人 2026-11-15 の決定)。 */
export const needsScreenWord = (rel) => TOP_DIRS.some((d) => rel.startsWith(d + '/')) && !/(^|\/)__tests__\//.test(rel);

export function listTargets(root = ROOT) {
  const out = [];
  const isSrc = (n) => /\.(js|jsx|mjs|ts|tsx)$/.test(n) && !/\.test\.[a-z]+$/.test(n);
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
      if (isSrc(e.name)) out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  };
  walk(path.join(root, 'src'));
  for (const e of fs.readdirSync(path.join(root, 'scripts'), { withFileTypes: true })) {
    if (e.isFile() && /\.(mjs|js)$/.test(e.name) && !/\.test\.[a-z]+$/.test(e.name)) out.push('scripts/' + e.name);
  }
  return out.sort();
}

/** lacking=今ヘッダが欠けているファイルの配列・frozen=凍結リスト。純関数。 */
export function judge(lacking, frozen) {
  const fz = new Set(frozen);
  const red = lacking.filter((f) => !fz.has(f));
  const L = new Set(lacking);
  const fixed = frozen.filter((f) => !L.has(f));
  return { red, fixed };
}

function main() {
  const targets = listTargets();
  const lacking = targets.filter((f) => missingLabels(fs.readFileSync(path.join(ROOT, f), 'utf8')).length > 0);
  if (process.argv.includes('--update')) {
    let prev = null; try { prev = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')); } catch { /* 初回 */ }
    const reason = reasonFromArgv(process.argv);
    const chk = checkReason(!!prev && judge(lacking, prev.files || []).red.length > 0, reason);
    if (!chk.ok) { console.log('❌ ' + chk.msg); return 1; }
    const today = new Date().toISOString().slice(0, 10);
    const doc = { _これは何: '6行ヘッダが欠けている既存ファイルの凍結リスト。増やす更新には --reason "20字以上" が要り、_履歴に残る。ヘッダを足したら --update で減らす。', _更新日: today, ...(prev && prev._注記 ? { _注記: prev._注記 } : {}), _履歴: carryHistory(prev, reason, today, 'headers'), count: lacking.length, files: lacking };
    fs.writeFileSync(BASELINE_FILE, JSON.stringify(doc, null, 1) + '\n');
    console.log(`凍結リストを書き直しました: 対象 ${targets.length} 本中 欠け ${lacking.length} 本`);
    return 0;
  }
  if (!fs.existsSync(BASELINE_FILE)) { console.log('❌ scripts/headers-baseline.json が無い(--update で作る)'); return 1; }
  const r = judge(lacking, JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')).files || []);
  // 画面の言葉: 凍結なし(0本が基準)。増えたら赤。
  const noWord = targets.filter((f) => needsScreenWord(f) && lacksScreenWord(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  console.log(`6行ヘッダ: 対象 ${targets.length} 本中 欠け ${lacking.length} 本(凍結)`);
  if (r.fixed.length) console.log(`  ✂ ヘッダが付いたので凍結リストから外せます(--update): ${r.fixed.length} 本`);
  if (r.red.length) { console.log('❌ ヘッダ6行が欠けた新しい/増えたファイル:\n  ' + r.red.slice(0, 30).join('\n  ')); return 1; }
  if (noWord.length) { console.log('❌ 目的の先頭に画面の言葉(「画面名 → 部品名」または「裏方(画面なし) → 名前」)が無いファイル:\n  ' + noWord.slice(0, 30).join('\n  ')); return 1; }
  console.log('✅ 欠けは増えていません・画面の言葉も全部在ります');
  return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
