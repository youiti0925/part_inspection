#!/usr/bin/env node
// 目的: src の import が「層の向き」(本体→features→ui と src 直下の共通部品→platform→domain)を守っているか見る門。上向き・表に無い横向きは赤。
// 入力: src/**/*.{js,jsx,mjs}(試験を除く)の静的 import(verify-import-cycles の読み口を使う)。決まりの正本は docs/置き場の決まり.md。
// 出力: 標準出力に違反の一覧(ファイル → 読んだ先・理由)。exit 0=違反なし / 1=違反あり。
// 呼ぶ人: scripts/check-all.mjs の第26段・人(移動のコミットの前)。
// 触る外の物: なし(読むだけ・ネットなし)。
// 確かめ方: node scripts/selftest-import-direction.mjs(赤になる例と緑の例)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { graphOf } from './verify-import-cycles.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

/** 機能→機能で許す一方向の組(読む側の機能 → 読まれる側の機能)。足す時は根拠を1行(docs/置き場の決まり.md)。 */
export const FEATURE_PAIRS = [
  ['inspection', 'video'], // 作業画面(features/inspection)が動画の録画部品 ../video/VideoRecordModal.jsx を使う(代理判断 11-15・戻し方=枝を捨てる)
  ['inspection', 'contact'], // 作業画面の描画の手伝い(makeInspRenderParts)が連絡の送信窓 ContactSendModal を開く(小物レーンが ContactSendModal を features/contact へ出した後に出た組・PLAN_S5S6 §2-4 の予告どおり・逆向きの読みは無い)
  ['inspection', 'photos'], // 作業画面が写真の部品 ../photos/PhotoBits.jsx を使う(同上)
];

/** 層の決まりの例外(ファイル→ファイル)。足す時は理由を書く。 */
export const EXCEPTIONS = [
  { from: 'src/domain/lotVaultMerge.js', to: 'src/data/sentinels.js', why: '純関数(withDeletions・materialize・cleanUndefined)と定数を読む。sentinels.js は import 0 の純関数と定数だけなので層の害は無い(地図「気づいた事」に既出・11-14 の実測)' },
  // 製品アプリで見つかった domain→data の4本(11-22 決定・コードは変えない)。最終検査の lotVaultMerge→sentinels と同じ理由: 読む先の data/sentinels.js と data/docMerge.js は import が sentinels.js だけの純関数と定数で、層の害は無い。
  { from: 'src/domain/lotPatchScope.js', to: 'src/data/sentinels.js', why: '印(isSentinel)を読むだけ。sentinels.js は import 0 の純関数と定数だけ(最終の lotVaultMerge と同じ前例)' },
  { from: 'src/domain/quotaSaveGate.js', to: 'src/data/docMerge.js', why: '純関数 mergeDoc を読むだけ。docMerge.js の import は sentinels.js だけ(最終の lotVaultMerge と同じ前例)' },
  { from: 'src/domain/quotaSaveGate.js', to: 'src/data/sentinels.js', why: '印(isSentinel・sentinelKind)を読むだけ。sentinels.js は import 0 の純関数と定数だけ' },
  { from: 'src/domain/sameWrite.js', to: 'src/data/sentinels.js', why: '印(isSentinel)を読むだけ。sentinels.js は import 0 の純関数と定数だけ' },
  // 11-22 P4: 測定の計算(domain/measurementCalc.js)が、import 0 の純関数だけの src/measurement-utils.js(evaluateFormula・groupKeyFor)を読む。同じ形の前例=lotVaultMerge→sentinels。measurement-utils.js を domain へ降ろすのは本体・他の画面も読むので分割ではしない。
  { from: 'src/domain/measurementCalc.js', to: 'src/measurement-utils.js', why: '純関数 evaluateFormula・groupKeyFor を読むだけ。measurement-utils.js は import 0(最終の lotVaultMerge と同じ前例)' },
  { from: 'src/platform/localJournal.js', to: 'src/data/provider.js', why: '保存の入口の見張り口 setSaveObserver だけ(地図 platform の行)' },
  // 11-22 P31(清水さん本人『Aで進めて』): データの窓口一式(DATA・OPS・読み取りの数え)を src/platform/dataWindow.js へ移す。窓口は data/ の3本(保存先の選び方)を読むのが仕事なので platform→data が出る。前例=platform/localJournal.js→data/provider.js。3本とも外の物を読み込み時に書かない。
  { from: 'src/platform/dataWindow.js', to: 'src/data/provider.js', why: '窓口 DATA が providerFor(db, …)で保存先を選ぶ(窓口の本体)。前例 platform/localJournal.js→data/provider.js' },
  { from: 'src/platform/dataWindow.js', to: 'src/data/routes.js', why: '保存先の既定 DEFAULT_PROVIDERS と providersFromSettings(applyDataRoute が使う)。routes.js は純関数と凍結定数' },
  { from: 'src/platform/dataWindow.js', to: 'src/data/productOps.js', why: '製品だけの操作 OPS が productOpsFor(db, …)を呼ぶ(窓口の本体)' },
  { from: 'src/platform/lazyView.js', to: 'src/ErrorBoundary.jsx', why: '開いた時に読む包みの受け皿(地図 platform の行)' },
];

const APP = /^src\/(App\.firebase\.jsx|App\.jsx|main\.jsx|app\/.+)$/; // src/app/ は本体の層(本体から出す束・配線)

/** ファイルの層: app / features:<名> / ui / shared(src 直下の共通部品) / platform / domain / data / other */
export function layerOf(rel) {
  if (APP.test(rel)) return 'app';
  const m = rel.match(/^src\/features\/([^/]+)\//);
  if (m) return 'features:' + m[1];
  if (rel.startsWith('src/ui/')) return 'ui';
  if (rel.startsWith('src/platform/')) return 'platform';
  if (rel.startsWith('src/domain/')) return 'domain';
  if (rel.startsWith('src/data/')) return 'data';
  if (/^src\/[^/]+$/.test(rel)) return 'shared';
  return 'other';
}

/** 純関数。edges=[[from,to],...](リポジトリからの相対・/ 区切り)→ 違反の配列 [{from,to,why}]。 */
export function violationsOf(edges, { featurePairs = FEATURE_PAIRS, exceptions = EXCEPTIONS } = {}) {
  const out = [];
  for (const [from, to] of edges) {
    if (exceptions.some((e) => e.from === from && e.to === to)) continue;
    const a = layerOf(from);
    const b = layerOf(to);
    const bad = (why) => out.push({ from, to, why });
    if (b === 'app' && a !== 'app') { bad('本体(App.firebase.jsx・main.jsx)を読んでいる(下の層は本体を読まない)'); continue; }
    if (a.startsWith('features:')) {
      if (b.startsWith('features:') && a !== b) {
        const fa = a.slice(9);
        const fb = b.slice(9);
        if (!featurePairs.some(([x, y]) => x === fa && y === fb)) bad(`機能 ${fa} が機能 ${fb} を読んでいる(許す組に無い)`);
      }
    } else if (a === 'ui') {
      if (b.startsWith('features:')) bad('src/ui が features を読んでいる(ui は features より下)');
    } else if (a === 'shared') {
      if (b.startsWith('features:')) bad('src 直下の共通部品が features を読んでいる(共通部品は features より下)');
    } else if (a === 'platform') {
      if (b.startsWith('features:')) bad('platform が features を読んでいる(上向き)');
      else if (b === 'ui' || b === 'shared') bad('platform が上の層(ui・src 直下)を読んでいる');
      else if (b === 'data') bad('platform が data を読んでいる(例外の表に無い)');
    } else if (a === 'domain') {
      if (b !== 'domain') bad(`domain が他の箱(${b})を読んでいる(domain は domain だけ)`);
    }
  }
  return out;
}

export function edgesOf(root = ROOT) {
  const g = graphOf(root);
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const edges = [];
  for (const [f, ds] of g) for (const d of ds) edges.push([rel(f), rel(d)]);
  return edges;
}

const isMain = process.argv[1] && /verify-import-direction\.mjs$/.test(process.argv[1]);
if (isMain) {
  const edges = edgesOf();
  const v = violationsOf(edges);
  console.log(`import の向き: ${edges.length} 本を確認(例外 ${EXCEPTIONS.length}・機能間の許す組 ${FEATURE_PAIRS.length})`);
  for (const x of v) console.log(`  ❌ ${x.from} → ${x.to} … ${x.why}`);
  console.log(v.length ? `❌ 向きの違反 ${v.length} 件(docs/置き場の決まり.md)` : '✅ 向きの違反なし');
  process.exit(v.length ? 1 : 0);
}
