// 目的: 「試験の読み口 → App.jsx と、そこから移した先の字」 App.jsx を字として読む試験が、分割で別ファイルへ移った本文も同じ字として読めるようにする(期待は変えない・読む先だけ足す)。
// 入力: App.jsx のパス(既定は src/App.jsx)。移した先は scripts/move-manifest.json の `to` から取る。
// 出力: App.jsx の字の後ろに、移した先のファイルの字(ヘッダの行を除く)を足した1本の文字列。
// 呼ぶ人: App.jsx を字で読む試験(段4〜7 の移動で読む先が動いた物だけ)。
// 触る外の物: ファイルの読み込みだけ。
// 確かめ方: npm test(この読み口を使う試験)。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeOf } from './_code.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** 読む元(src/App.jsx か、段10 で小物を出した src/OperationsSimulationPanel.jsx)の台帳上の名前。 */
const fromRel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

/** App.jsx の字+移した先の字(App.jsx が先・位置の読み方は変わらない)。 */
export function readAppPlus(appPath = path.join(ROOT, 'src', 'App.jsx')) {
  if (appPath instanceof URL) appPath = fileURLToPath(appPath);
  const app = fs.readFileSync(appPath, 'utf8');
  let mf = { moves: [] };
  try { mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'move-manifest.json'), 'utf8')); } catch { /* 台帳が無ければ App だけ */ }
  const seen = new Set();
  const parts = [app];
  for (const m of mf.moves) {
    if (m.from !== fromRel(appPath) || seen.has(m.to)) continue;
    seen.add(m.to);
    const p = path.join(ROOT, m.to);
    if (fs.existsSync(p)) parts.push(fs.readFileSync(p, 'utf8'));
  }
  return parts.join('\n');
}

/** codeOf(App.jsx) の置き換え: App.jsx と移した先を、それぞれコメントを落としてから足した字(落とし残しは codeOf が throw する)。 */
export function codeOfPlus(appPath = path.join(ROOT, 'src', 'App.jsx')) {
  if (appPath instanceof URL) appPath = fileURLToPath(appPath);
  let mf = { moves: [] };
  try { mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'move-manifest.json'), 'utf8')); } catch { /* 台帳が無ければ App だけ */ }
  const seen = new Set();
  const parts = [codeOf(appPath)];
  for (const m of mf.moves) {
    if (m.from !== fromRel(appPath) || seen.has(m.to)) continue;
    seen.add(m.to);
    const p = path.join(ROOT, m.to);
    if (fs.existsSync(p)) parts.push(codeOf(p));
  }
  return parts.join('\n');
}
