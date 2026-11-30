// 目的: src の静的 import の輪(循環)を数え、台帳より増えたら赤にする(分割で「初期化前に使用」の白画面を作らない為)。
// 入力: src/**/*.{js,jsx,mjs}(試験を除く)の import / export … from(動的 import() は数えない=遅延読み込みは輪にならない)・scripts/import-cycles-baseline.json。
// 出力: 標準出力に輪の数と中身。exit 0=増えていない / 1=増えた。--update で台帳を今の値に(減った時だけ使う)。
// 呼ぶ人: scripts/check-all.mjs の段25・人(移動のコミットの前)。
// 触る外の物: --update の時の台帳だけ。ネットなし。
// 確かめ方: node scripts/selftest-split-tools.mjs
// なぜ自前か: madge / dependency-cruiser は入っていない(新しい依存を足さない)。正規表現で import の出どころを拾い、Tarjan 法で強く繋がった塊を出す。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BASELINE = path.join(__dirname, 'import-cycles-baseline.json');

export function listFiles(root) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '__tests__') walk(p); continue; }
      if (/\.(js|jsx|mjs)$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
    }
  };
  walk(path.join(root, 'src'));
  return out;
}

/** 文字列から静的な import の出どころを拾う(コメントの中の物は大まかに外す)。純関数。 */
export function staticSpecs(code) {
  const noComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  const specs = [];
  const re = /(?:^|[\n;])\s*(?:import\s+(?:[\w*{}\s,$]+?\s+from\s+)?|export\s+(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+)['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(noComments))) specs.push(m[1]);
  return specs;
}

const resolve = (fromFile, spec) => {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const c of [base, base + '.js', base + '.jsx', base + '.mjs', path.join(base, 'index.js'), path.join(base, 'index.jsx')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
};

export function graphOf(root) {
  const files = listFiles(root);
  const g = new Map();
  for (const f of files) {
    const deps = staticSpecs(fs.readFileSync(f, 'utf8')).map((s) => resolve(f, s)).filter(Boolean);
    g.set(f, [...new Set(deps)]);
  }
  return g;
}

/** Tarjan: 2つ以上のファイルの塊(と自分を読む1本)を返す。純関数。 */
export function cyclesOf(g) {
  let idx = 0; const st = []; const on = new Set(); const index = new Map(); const low = new Map(); const out = [];
  const strong = (v) => {
    index.set(v, idx); low.set(v, idx); idx++; st.push(v); on.add(v);
    for (const w of g.get(v) || []) {
      if (!g.has(w)) continue;
      if (!index.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) === index.get(v)) {
      const comp = []; let w;
      do { w = st.pop(); on.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1 || (g.get(v) || []).includes(v)) out.push(comp.sort());
    }
  };
  for (const v of g.keys()) if (!index.has(v)) strong(v);
  return out;
}

const isMain = process.argv[1] && /verify-import-cycles\.mjs$/.test(process.argv[1]);
if (isMain) {
  const comps = cyclesOf(graphOf(ROOT)).map((c) => c.map((f) => path.relative(ROOT, f).split(path.sep).join('/')));
  const filesInCycles = comps.reduce((s, c) => s + c.length, 0);
  console.log(`静的 import の輪: ${comps.length} 塊(ファイル ${filesInCycles} 本)`);
  comps.forEach((c, i) => console.log(`  #${i + 1} ${c.join(' ⇄ ')}`));
  const now = { cycles: comps.length, files: filesInCycles, list: comps };
  if (process.argv.includes('--update')) {
    fs.writeFileSync(BASELINE, JSON.stringify({ _これは何: '静的 import の輪の台帳(増えたら赤・減ったら --update で下げる)', ...now }, null, 1) + '\n');
    console.log('台帳を書いた');
    process.exit(0);
  }
  const b = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : null;
  if (!b) { console.log('⚠ 台帳が無い(--update で作る)'); process.exit(1); }
  const worse = now.cycles > b.cycles || now.files > b.files;
  console.log(worse ? `❌ 増えた(台帳 ${b.cycles} 塊・${b.files} 本 → 今 ${now.cycles} 塊・${now.files} 本)` : `✅ 増えていない(台帳 ${b.cycles} 塊・${b.files} 本)`);
  process.exit(worse ? 1 : 0);
}
