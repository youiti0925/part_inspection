#!/usr/bin/env node
// 目的: 各ファイル先頭の6行ヘッダ(目的の行の「」=画面の言葉)を読み、docs/画面から探す.md(画面名→ファイルの表・フォルダごとの一覧)を自動で書く。
// 入力: src/features・src/ui・src/app・src/domain・src/platform の .js/.jsx/.mjs(試験を除く)の先頭25行・docs/用語集.md(候補の提案用)・各フォルダの README.md(1行説明)。
// 出力: docs/画面から探す.md を書き直す(--check は書かずに「古いか」だけ返す: exit 1=古い)。--list-missing は「」が無いファイルを標準出力へ。
// 呼ぶ人: 手(区画ファイルを足した後)/ scripts/check-all.mjs の段(合流待ち/index.md に足し方を書いた)。
// 触る外の物: docs/画面から探す.md だけ(--check と --list-missing は何も書かない)。日付は書かない(同じ入力なら毎回同じ出力)。
// 確かめ方: node scripts/selftest-screen-index.mjs
// 決まり: 画面の言葉はヘッダの「目的:」の行に「」で書く(例: 目的: 「納期」の表示の形にする。…)。ここで言葉を決めない=ヘッダが正本。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const OUT_FILE = 'docs/画面から探す.md';
export const TOP_DIRS = ['src/features', 'src/ui', 'src/app', 'src/domain', 'src/platform'];
const CODE = /\.(js|jsx|mjs)$/;
const SKIP_DIR = new Set(['node_modules', '__tests__', 'dist', '.git']);
const LABELS = ['目的', '入力', '出力', '呼ぶ人', '触る外の物', '確かめ方'];

/** 層の名前(素人向けの一言)。 */
export const LAYER_NAME = {
  'src/app': '本体(画面をつなぐ所)',
  'src/features': '機能ごとの画面',
  'src/ui': 'みんなで使う画面部品',
  'src/platform': '外とのやり取り(ブラウザ・通信・保存)',
  'src/domain': '決まりごとと計算(画面を持たない)',
};

/** 先頭25行のコメントから「見出し: 中身」を取り出す。純関数。無い見出しは入れない。 */
export function parseHeader(text) {
  const head = text.replace(/\r/g, '').split('\n').slice(0, 25).filter((l) => /^\s*(\/\/|\/\*|\*)/.test(l));
  const out = {};
  for (const k of LABELS) {
    const re = new RegExp('^[ \\t]*(?://|/\\*+|\\*)[ \\t]*' + k + '[ \\t]*[:：][ \\t]*(\\S.*)$');
    for (const l of head) { const m = re.exec(l); if (m) { out[k] = m[1].replace(/\*\/\s*$/, '').trim(); break; } }
  }
  return out;
}

/** 画面の言葉の書き方: 目的の【先頭】に「語」(複数なら「語」「語」)を置き、直後に空白かコロンが来る。
 *  文の主語として使った「…」の(例: 「状況・対処・判断」の書き方…)や文中の引用は画面の言葉に数えない。 */
const LEAD = /^\s*((?:「[^「」]+」[・、,]?)+)(?=[\s:：—―-]|$)/;
export function screenWords(purpose) {
  const out = [];
  const m = LEAD.exec(purpose || '');
  if (!m) return out;
  for (const g of m[1].matchAll(/「([^「」]+)」/g)) { const w = g[1].trim(); if (w && !out.includes(w)) out.push(w); }
  return out;
}

/** 目的の文から、先頭の画面の言葉(とその後のコロン・空白)を取り除いた説明。画面の言葉が無ければそのまま。純関数。 */
export function restOfPurpose(purpose) {
  const p = purpose || '';
  const m = LEAD.exec(p);
  if (!m) return p.trim();
  return p.slice(m[0].length).replace(/^[\s:：—―-]+/, '').trim();
}

/** 用語集の表の1列目から現場の言葉を取る(「製造指図番号(指図)」→['製造指図番号','指図'])。純関数。 */
export function glossaryWords(md) {
  const out = [];
  for (const line of md.replace(/\r/g, '').split('\n')) {
    const m = /^\|\s*([^|]+?)\s*\|/.exec(line);
    if (!m || /^[-: ]+$/.test(m[1]) || m[1] === '現場の言葉' || m[1] === '組') continue;
    const cell = m[1].replace(/\(要決定[^)]*\)/g, '').replace(/[①②③④⑤⑥⑦⑧⑨]/g, '');
    // かっこの中は「別名が1語だけ」の時だけ拾う(「開始/停止/NG」のような並びは拾わない=ありふれた語が候補に出るのを防ぐ)
    const main = cell.replace(/[(（][^)）]*[)）]/g, '');
    const alias = [...cell.matchAll(/[(（]([^)）/・、]*)[)）]/g)].map((x) => x[1]);
    for (const part of [...main.split(/[/・]/), ...alias]) {
      const w = part.trim();
      if (w.length >= 2 && w.length <= 12 && /[぀-ヿ一-鿿]/.test(w) && !out.includes(w)) out.push(w);
    }
  }
  return out;
}

/** 目的の文に出てくる用語集の言葉(最大3つ)=「」を付ける時の候補。純関数。 */
export function suggestWords(purpose, gloss) {
  return gloss.filter((w) => (purpose || '').includes(w)).slice(0, 3);
}

function lineCount(text) {
  return text.length === 0 ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

export function listFiles(root = ROOT) {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(p); continue; }
      if (CODE.test(e.name) && !/\.test\.[a-z]+$/.test(e.name)) out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  };
  for (const d of TOP_DIRS) walk(path.join(root, d));
  return out.sort();
}

/** README の「問い:」の1文(最初の ?/？ まで・長ければ切る)。無ければ空。 */
function folderNote(root, dir) {
  const f = path.join(root, dir, 'README.md');
  if (!fs.existsSync(f)) return '';
  const m = /^-\s*問い[:：]\s*(.+)$/m.exec(fs.readFileSync(f, 'utf8').replace(/\r/g, ''));
  if (!m) return '';
  let s = m[1];
  const q = s.search(/[?？]/);
  if (q >= 0) s = s.slice(0, q + 1);
  return s.length > 70 ? s.slice(0, 70) + '…' : s;
}

const cell = (s, n = 70) => {
  let t = String(s || '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
  if (t.length > n) t = t.slice(0, n) + '…';
  return t;
};
/** 目的の文は「」の中身を見出しに出すので、1行説明では「」を残して短くする。 */
/** 切り出した区画の決まり文句(「X の区画「6A-01」= 」と「元の本文をそのまま移した物…」)は素人には要らないので省く。純関数。 */
export function plainPurpose(rest) {
  return String(rest || '')
    .replace(/^\S+ の区画「[^」]*」\s*=\s*/, '')
    .replace(/。?\s*元の本文をそのまま移した物(?:\(本文は1文字も変えていない\))?。?\s*$/, '')
    .trim();
}
/** 種類の括弧書きの開発者用語(フック)を、現場の人が分かる言い方にする。純関数。 */
export const plainKind = (k) => String(k).replace(/^状態\(フックあり\)$/, '画面の状態を持つ部品').replace(/^動き\(フックなし\)$/, '動き(画面の状態は持たない)');
const oneLine = (purpose) => {
  let s = plainPurpose(restOfPurpose(purpose));
  const w = screenWords(purpose)[0] || '';
  // 区画ファイルは「画面の言葉」と説明が同じ文なので、繰り返さず種類(画面/動き/状態)だけ出す
  if (w && s.startsWith(w)) { const k = /^\((.+)\)$/.exec(s.slice(w.length).trim()); if (k) s = `種類: ${plainKind(k[1])}`; }
  return cell(s, 90);
};
const sizeText = (lines) => `約${lines}行`;
const dirOf = (rel) => path.posix.dirname(rel);

/** 事実を集める。root を替えれば試験できる。 */
export function collect(root = ROOT) {
  let gloss = [];
  try { gloss = glossaryWords(fs.readFileSync(path.join(root, 'docs/用語集.md'), 'utf8')); } catch { /* 用語集が無い所では候補を出さない */ }
  const items = [];
  for (const rel of listFiles(root)) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const h = parseHeader(text);
    items.push({ rel, dir: dirOf(rel), purpose: h['目的'] || '', callers: h['呼ぶ人'] || '', lines: lineCount(text), words: screenWords(h['目的']), hasHeader: !!h['目的'] });
  }
  for (const it of items) it.suggest = it.hasHeader && it.words.length === 0 ? suggestWords(it.purpose, gloss) : [];
  return items;
}

/** docs/画面から探す.md の本文を作る。純関数(items と folderNotes だけで決まる)。 */
export function render(items, notes = {}) {
  const withHeader = items.filter((i) => i.hasHeader);
  const noHeader = items.filter((i) => !i.hasHeader);
  const withWord = withHeader.filter((i) => i.words.length > 0);
  const missing = withHeader.filter((i) => i.words.length === 0);
  const L = [];
  L.push('# 画面から探す');
  L.push('');
  L.push('**自動で作った表です。直接は直さないでください。**直す時は、そのファイルの先頭ヘッダ「目的:」の行の「」(画面の言葉)を直して、`node scripts/gen-screen-index.mjs` を実行します。');
  L.push('');
  L.push('## 使い方(30秒)');
  L.push('1. 画面で気になった言葉(例: 「納期」「連絡」「写真」)を、下の【表1 画面の言葉→ファイル】から探す。');
  L.push('2. 横の「ファイル」が、その画面の部品が書いてある場所。場所は `src/` から始まる道筋で書いてある。');
  L.push('3. 見つからない時は【表2 フォルダごとの一覧】を、フォルダの役目から探す。');
  L.push('4. ファイルの中身を読む時は、先頭の6行(目的・入力・出力・呼ぶ人・触る外の物・確かめ方)だけ読めば何をする所か分かる。');
  L.push('');
  L.push('全体の層(本体→機能→みんなの部品→外とのやり取り→決まりごと)は [全体の絵](全体の絵.md)。現場の言葉とコードの名前の対応は [用語集](用語集.md)。');
  L.push('');
  L.push('## 数');
  L.push(`- 調べたファイル: ${items.length} 本(試験を除く・${TOP_DIRS.join('・')})`);
  L.push(`- 画面の言葉が書いてある: ${withWord.length} 本 / 6行ヘッダはあるが画面の言葉が未記入: ${missing.length} 本 / 6行ヘッダ自体が無い古いファイル: ${noHeader.length} 本`);
  L.push('');
  const heads = new Map();
  for (const it of withWord) for (const w of it.words) { const i = w.indexOf('→'); if (i > 0) { const h = w.slice(0, i).trim(); heads.set(h, (heads.get(h) || 0) + 1); } }
  if (heads.size) {
    L.push('## 画面の名前の一覧(「画面名 → 機能名」の書き方の物)');
    L.push('');
    L.push([...heads.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ja')).map(([h, n]) => `${h}(${n})`).join(' ／ '));
    L.push('');
    L.push('「裏方(画面なし)」は、画面には出ない計算や道具です。「(要確認)」は、書いた人がファイルから読み取れなかった物です。');
    L.push('');
  }
  L.push('## 表1 画面の言葉→ファイル');
  L.push('');
  const byWord = new Map();
  for (const it of withWord) for (const w of it.words) { if (!byWord.has(w)) byWord.set(w, []); byWord.get(w).push(it); }
  if (byWord.size === 0) {
    L.push('(まだ1本も「」が書かれていません。下の【画面の言葉が未記入】の候補を見て、ヘッダの「目的:」に「」を足すと、ここに出ます。)');
  } else {
    L.push('| 画面の言葉 | ファイル | どこ(フォルダ) | 何をする所 | 呼ぶ人 | 大きさ |');
    L.push('|---|---|---|---|---|---|');
    const words = [...byWord.keys()].sort((a, b) => a.localeCompare(b, 'ja'));
    for (const w of words) {
      for (const it of byWord.get(w)) {
        L.push(`| 「${w}」 | \`${path.posix.basename(it.rel)}\` | \`${it.dir}\` | ${oneLine(it.purpose)} | ${cell(it.callers, 60)} | ${sizeText(it.lines)} |`);
      }
    }
  }
  L.push('');
  L.push('## 表2 フォルダごとの一覧');
  L.push('');
  const dirs = [...new Set(withHeader.map((i) => i.dir))].sort();
  for (const top of TOP_DIRS) {
    const inTop = dirs.filter((d) => d === top || d.startsWith(top + '/'));
    if (!inTop.length) continue;
    L.push(`### ${top}  —  ${LAYER_NAME[top]}`);
    L.push('');
    for (const d of inTop) {
      const files = withHeader.filter((i) => i.dir === d);
      L.push(`**\`${d}\`** (${files.length} 本${notes[d] ? '・' + notes[d] : ''})`);
      L.push('');
      L.push('| ファイル | 画面の言葉 | 何をする所 | 呼ぶ人 | 大きさ |');
      L.push('|---|---|---|---|---|');
      for (const it of files) {
        const ws = it.words.length ? it.words.map((w) => `「${w}」`).join('') : '(未記入)';
        L.push(`| \`${path.posix.basename(it.rel)}\` | ${ws} | ${oneLine(it.purpose)} | ${cell(it.callers, 60)} | ${sizeText(it.lines)} |`);
      }
      L.push('');
    }
  }
  L.push('## 画面の言葉が未記入のファイル');
  L.push('');
  L.push(`6行ヘッダはあるが、「目的:」の行に「」が無いファイル: **${missing.length} 本**。ヘッダの目的の先頭に、画面に出ている言葉を「」で書くと、上の表1に出ます。`);
  L.push('「候補」は、目的の文に出てくる用語集の言葉です(あくまで候補・正しいかは人が見て決める)。');
  L.push('');
  if (missing.length) {
    L.push('| ファイル | 何をする所 | 候補 |');
    L.push('|---|---|---|');
    for (const it of missing) L.push(`| \`${it.rel}\` | ${oneLine(it.purpose)} | ${it.suggest.length ? it.suggest.map((w) => `「${w}」`).join('') : '-'} |`);
    L.push('');
  }
  L.push('## 6行ヘッダ自体が無い古いファイル');
  L.push('');
  L.push(`${noHeader.length} 本。区画に切り出す時やいじる時に、6行ヘッダ(「」入り)を足していく。足すまではこの表に出ない(新しいファイルは verify-headers が赤にするので増えない)。`);
  L.push('');
  return L.join('\n');
}

export function build(root = ROOT) {
  const items = collect(root);
  const notes = {};
  for (const d of new Set(items.map((i) => i.dir))) { const n = folderNote(root, d); if (n) notes[d] = cell(n, 50); }
  return render(items, notes);
}

/** 生成物が最新か。root を替えれば試験できる。 */
export function isFresh(root = ROOT) {
  const file = path.join(root, OUT_FILE);
  const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(String.fromCharCode(13)).join('') : null;
  return cur === build(root);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--list-missing')) {
    for (const it of collect().filter((i) => i.hasHeader && i.words.length === 0)) console.log(it.rel);
    return 0;
  }
  const file = path.join(ROOT, OUT_FILE);
  if (argv.includes('--check')) {
    const miss = collect().filter((i) => i.hasHeader && i.words.length === 0).length;
    if (isFresh()) { console.log(`✅ docs/画面から探す.md は最新(画面の言葉が未記入の6行ヘッダ: ${miss} 本・未記入は verify-headers が赤にする=清水さん本人 2026-11-15 の決定)`); return 0; }
    console.log(`❌ ${OUT_FILE} が古い(または無い)。node scripts/gen-screen-index.mjs で作り直して一緒にコミットする`);
    return 1;
  }
  fs.writeFileSync(file, build());
  const items = collect();
  const hh = items.filter((i) => i.hasHeader);
  console.log(`${OUT_FILE} を書きました: ${items.length} 本中 ヘッダ有り ${hh.length}・画面の言葉あり ${hh.filter((i) => i.words.length).length}・未記入 ${hh.filter((i) => !i.words.length).length}・ヘッダ無し ${items.length - hh.length}`);
  return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
