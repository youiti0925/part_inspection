// 目的: 裏方(画面なし) → 部品検査の画面比べ(K9)。エミュレータの開発サーバーで部品の主な画面を同じ種・同じ時刻で撮り、2つの版(移動の前と後)を比べる
// 入力: 撮る: node scripts/shot-parts-k9.mjs <出力フォルダ> [ポート=5192] / 比べる: node scripts/shot-parts-k9.mjs --cmp <フォルダA> <フォルダB>(終了コード 0=同じ)。狭い画面は環境変数 K9_W=375 K9_H=812。先に seed-parts-k9-emulator.mjs をエミュレータへ流す(手順は docs/画面比べの台_部品.md)
// 出力: <出力フォルダ>/result.json・各場面の画像(.png)・文字(.txt)・HTML(.html)。比べた結果を標準出力へ(押せなかった場面があれば赤)
// 呼ぶ人: 人(部品の分割 段4 以降で App.jsx の宣言を別ファイルへ移す前後・K9)
// 触る外の物: ブラウザ(Chrome)の起動・127.0.0.1 と localhost 以外の通信は全部止める(止めた数を result.json に残す)・時計を 2026-11-15 10:00 に固定・乱数を固定・動く飾りを止める・使う人を「管理者」にする(この端末の localStorage だけ)。開いた所までの確認(保存・印刷・出力は押さない)
// 確かめ方: 同じ版を2回撮って比べて差 0・わざと1文字変えた版で差が出る事(負の対照)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

// 送信の途中の状態(操業シミュの『相手へ反映 時刻』/『相手へ送っています…』・通信待ちの数 data-count)は同じ版でも撮る瞬間で変わる=比べる時だけ同じ字にならす(11-26 段3 の実測・決定ログ)
const TRANSIENT_RE = /相手へ反映 \d\d:\d\d:\d\d|相手へ送っています…|data-count="\d+"/g;
const TRANSIENT_TO = '(送信の途中の状態)';
if (process.argv[2] === '--cmp') {
  const [, , , A, B] = process.argv;
  const ra = JSON.parse(fs.readFileSync(A + '/result.json', 'utf8'));
  const rb = JSON.parse(fs.readFileSync(B + '/result.json', 'utf8'));
  let bad = 0;
  // 画素が1つでも違うと赤にすると、動く飾りの角の1〜3画素の揺れ(同じ版でも出る)で毎回赤になる。違う画素の数を数え、20画素以下は『揺れ』として数だけ出す(わざと1文字変えた版は桁が違うので赤になる)
  const NOISE_PX = 20; let noisePx = 0;
  const pixDiff = (pa, pb) => { try { const { PNG } = createRequire(new URL('../package.json', import.meta.url))('pngjs'); const X = PNG.sync.read(fs.readFileSync(pa)), Y = PNG.sync.read(fs.readFileSync(pb)); if (X.width !== Y.width || X.height !== Y.height) return Infinity; let n = 0; for (let i = 0; i < X.data.length; i += 4) if (X.data[i] !== Y.data[i] || X.data[i + 1] !== Y.data[i + 1] || X.data[i + 2] !== Y.data[i + 2]) n++; return n; } catch { return Infinity; } };
  if (ra.steps.length !== rb.steps.length) { console.log('場面の数が違う', ra.steps.length, rb.steps.length); bad++; }
  ra.steps.forEach((s, i) => {
    const t = rb.steps[i]; if (!t) return; const d = [];
    if (s.clicked !== t.clicked) d.push('押せたか');
    else if (!s.clicked) d.push('両方の版で押せなかった(場面が撮れていない)');
    if (fs.readFileSync(`${A}/${s.id}.txt`, 'utf8').replace(TRANSIENT_RE, TRANSIENT_TO) !== fs.readFileSync(`${B}/${t.id}.txt`, 'utf8').replace(TRANSIENT_RE, TRANSIENT_TO)) d.push('文字');
    // 開発サーバーが main.jsx の読み込みに付ける ?t=時刻 と、2つの版を別のポートで動かす時の http://127.0.0.1:ポート(連絡の案内の欄の値)と、スクロールで出入りする上の帯の開き具合(data-chrome の grid-template-rows 0fr/1fr・同じ版を2回撮っても変わる)と、見えない通信の札(data-offline-badge)の属性の並び順は版と関係ない揺れなので落として比べる(.html があれば本文そのもの・無ければ指紋)
    const hp = (dir, id) => { try { return fs.readFileSync(`${dir}/${id}.html`, 'utf8').replace(TRANSIENT_RE, TRANSIENT_TO).replace(/[?]t=[0-9]+/g, '').replace(/127[.]0[.]0[.]1:[0-9]+/g, '127.0.0.1:PORT').replace(/(data-chrome="[a-z]+" style="grid-template-rows: )[01]fr/g, '$1Nfr').replace(/<div data-offline-badge="1"([^>]*)>/g, (m, r) => '<div data-offline-badge="1"' + r.replace(/ data-[a-z-]+="[^"]*"/g, '') + (r.match(/ data-[a-z-]+="[^"]*"/g) || []).sort().join('') + '>'); } catch { return null; } };
    const ha = hp(A, s.id), hb = hp(B, t.id);
    if (ha !== null && hb !== null ? ha !== hb : s.domSha !== t.domSha) d.push('DOM');
    if (s.pngSha !== t.pngSha) { const nd = pixDiff(`${A}/${s.id}.png`, `${B}/${t.id}.png`); if (nd > NOISE_PX) d.push(`画素(${nd === Infinity ? '数えられない' : nd + '画素'})`); else noisePx++; }
    if (d.length) { bad++; console.log('違い', s.id, d.join(',')); }
  });
  const same = JSON.stringify([ra.errors, ra.warns]) === JSON.stringify([rb.errors, rb.warns]);
  console.log(same ? 'console は同じ' : 'console が違う', 'error', ra.errors.length, rb.errors.length, '/ 外への通信を止めた数', ra.blocked.length, rb.blocked.length);
  const clickedAll = ra.steps.filter((s) => s.clicked).length;
  if (noisePx) console.log(`画素の揺れ(${NOISE_PX}画素以下)で同じとした場面: ${noisePx}`);
  console.log(bad ? `❌ ${bad} 件の違い` : `✅ 同じ(${ra.steps.length} 場面・押せた ${clickedAll}・文字・DOM・画素・console)`);
  process.exit(bad || !same ? 1 : 0);
}


// playwright-core は部品の node_modules に無い(npm ci で入れない)=環境変数 K9_PLAYWRIGHT_PKG(既定=製品の作業場の package.json)から借りる
const require = createRequire(process.env.K9_PLAYWRIGHT_PKG || 'C:/Users/anrw3/wt/split-product-1121/package.json');
const { chromium } = require('playwright-core');
const out = process.argv[2]; const port = process.argv[3] || '5192';
// 画面の幅・高さ(既定 1280×900)。狭い画面は K9_W=375 K9_H=812 のように環境変数で渡す(同じ幅で2つの版を撮って比べる)
const VW = Number(process.env.K9_W) || 1280, VH = Number(process.env.K9_H) || 900;
const COMPACT = VW < 900; // 狭い画面は検査リストの切り替えが『絞り込み・並び替え』の折りたたみの中・『指図ごと』は title で探す
const NARROW = false; // 部品検査は狭い画面でも上の帯の札(分析・検査リスト など)が ☰ の中へ入らない(11-26 実測=375 幅でも札が直に出る)。製品の台本の ☰ の手順は使わない
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const result = { viewport: [VW, VH], steps: [], blocked: [], errors: [], warns: [] };
const norm = (s) => s.replace(/https?:\/\/[^\s)]+/g, 'URL').replace(/:\d+:\d+/g, '');
let n = 0;

// path: 開く画面('/' = 本体・'/?renraku=1' = 組立の連絡ポータル)。ready: 開いた印の押す物の名前
async function scene(name, run, { path = '/', ready = '分析' } = {}) {
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  try { await page.clock.setFixedTime(new Date('2026-11-15T10:00:00+09:00')); } catch (e) { console.log('clock', e.message); }
  // 挨拶文などが Math.random で変わるので、毎回同じ並びの乱数に固定する
  await page.addInitScript(() => { let seed = 12345; Math.random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    result.blocked.push(route.request().url()); return route.abort();
  });
  page.on('console', (m) => { if (m.type() === 'error') result.errors.push(norm(m.text())); else if (m.type() === 'warning') result.warns.push(norm(m.text())); });
  page.on('pageerror', (e) => result.errors.push('pageerror ' + norm(String(e.message))));
  await page.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: 'domcontentloaded', timeout: 240000 });
  await page.getByRole('button', { name: NARROW && ready === '分析' ? '☰' : ready }).first().waitFor({ timeout: 180000 });
  // 動く飾り(点滅・脈打ち)は同じ版でも画素が揺れるので止める(2つの版に同じ事をする・DOM と文字は変えない)
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
  await page.waitForTimeout(2500);
  const click = async (loc) => {
    if (NARROW && loc.__nav) { // 狭い画面の上の帯の札(分析・検査リスト など)は ☰ の中: 先に開く
      try { await page.getByRole('button', { name: '☰' }).first().click({ timeout: 5000 }); await page.waitForTimeout(600); await loc.first().click({ timeout: 6000 }); return true; } catch { return false; }
    }
    try { await loc.first().click({ timeout: NARROW ? 4000 : 8000 }); return true; } catch { /* 狭い画面なら ☰ の中の押す物かもしれない=開いて1回だけ試す */ }
    if (!NARROW) return false;
    try { await page.getByRole('button', { name: '☰' }).first().click({ timeout: 3000 }); await page.waitForTimeout(600); await loc.first().click({ timeout: 6000 }); return true; } catch { /* 下に固定で出る「作業アラート」の枠などが上に被さって押せない時の最後の手: DOM のクリックを送る(狭い画面だけ) */ }
    try { await loc.first().dispatchEvent('click', {}, { timeout: 4000 }); return true; } catch { return false; }
  };
  const openFilter = async ({ page, click }) => (COMPACT ? click(page.getByText('絞り込み・並び替え')) : true); // 狭い画面は表示の切り替え・指図ごとが「絞り込み・並び替え」の折りたたみの中
  const NAVS = ['現場マップ', '全体進捗', '検査リスト', '分析', '連絡', '動画', 'マスタ設定'];
  // 狭い画面の札は小さな印(返事待ちの点など)の説明が名前に混ざるので、名前の頭が合えばよい事にする
  const btn = (name2, exact = true) => { const nav = NARROW && NAVS.includes(name2); const l = page.getByRole('button', { name: nav ? new RegExp('^' + name2) : name2, exact: nav ? false : exact }); if (nav) l.__nav = true; return l; };
  const clicked = await run({ page, click, btn, openFilter });
  // 過去のロットの読み込み中の帯が消えるまで待つ(出ている間は文字・DOM が揺れる)
  try { await page.locator('[data-archive-band]').first().waitFor({ state: 'detached', timeout: 30000 }); } catch { /* 帯が出なかった */ }
  // 一時的に出て消える物(完了の祝いの吹き出し・操業シミュの『相手へ送っています…』)は、消えるまで待つ(同じ版でも撮る瞬間で文字・DOM が揺れるため・11-26 段3 の実測)
  for (const t of ['ロット完了！', '相手へ送っています']) { try { await page.getByText(t).first().waitFor({ state: 'detached', timeout: 20000 }); } catch { /* 出なかった・消えなかった */ } }
  await page.waitForTimeout(2500);
  const id = String(++n).padStart(2, '0') + '_' + name;
  const text = await page.locator('body').innerText();
  const html = await page.locator('body').evaluate((e) => e.outerHTML);
  // 上端のナビの帯は動いて同じ版でも画素が揺れる=画素の比べからは外す(文字・DOM は全体を比べる)。長い画面は全体を撮る(上限 6000px)
  const hgt = Math.min(6000, await page.evaluate(() => document.documentElement.scrollHeight));
  const png = await page.screenshot({ animations: 'disabled', fullPage: true, clip: { x: 0, y: 64, width: VW, height: Math.max(VH - 64, hgt - 64) } });
  fs.writeFileSync(`${out}/${id}.png`, png); fs.writeFileSync(`${out}/${id}.txt`, text); fs.writeFileSync(`${out}/${id}.html`, html);
  result.steps.push({ id, name, clicked, textLen: text.length,
    domSha: crypto.createHash('sha256').update(html).digest('hex').slice(0, 16),
    pngSha: crypto.createHash('sha256').update(png).digest('hex').slice(0, 16), htmlLen: html.length });
  await ctx.close();
}

// 本体: 地図・全体進捗・検査リスト(3つの見せ方)・完了履歴・分析(各タブ)・マスタ設定・SAP 進み・操業シミュレーション
await scene('現場マップ_ロットカード', async () => true);
await scene('全体進捗', async ({ click, btn }) => click(btn('全体進捗')));
await scene('検査リスト_グリッド', async ({ click, btn }) => click(btn('検査リスト')));
await scene('検査リスト_リスト表示', async ({ page, click, btn, openFilter }) => (await click(btn('検査リスト'))) && (await openFilter({ page, click })) && (await click(page.locator("button[title='リスト表示']"))));
await scene('検査リスト_指図ごと', async ({ page, click, btn, openFilter }) => (await click(btn('検査リスト'))) && (await openFilter({ page, click })) && (await click(COMPACT ? page.locator("button[title^='同じ指図のロット']") : btn('指図ごと'))));
await scene('完了履歴_完了ロットのカード', async ({ click, btn }) => (await click(btn('検査リスト'))) && (await click(btn('完了履歴'))));
await scene('割り当ての窓_担当を選ぶ', async ({ page, click, btn }) => (await click(btn('検査リスト'))) && (await click(page.getByText('P9-0103'))));
for (const tab of ['工程分析（データを見る）', '達成率', '不具合分析', 'ダッシュボード', '経営分析']) {
  await scene('分析_' + tab, async ({ click, btn, page }) => (await click(btn('分析'))) && (await click(page.getByRole('button', { name: tab }).first())));
}
await scene('分析_作業最適化の入口', async ({ click, btn }) => (await click(btn('分析'))) && (await click(btn('作業最適化'))));
await scene('操業シミュレーション', async ({ page, click, btn }) => (await click(btn('分析'))) && (await click(btn('作業最適化'))) && (await click(page.locator('[data-optimize-tab="opsim"]'))));
for (const tab of ['工程テンプレート', '測定設定', '品目マスタ', '工程連絡', '知識標準']) {
  await scene('マスタ設定_' + tab, async ({ click, btn, page }) => (await click(btn('マスタ設定'))) && (await click(page.getByRole('button', { name: tab, exact: true }).first())));
}
// (マスタ設定を開いた最初の画面=作業者マスタと SAP 進みの入口は、下の『SAP進み(表を読む前)』が全体を撮るので別には撮らない)
// SAP 進み(SapProgressPanel・機械グループ): マスタ設定の中。作り物の SAP の表(xlsx)をこの場で組み立て、その入力欄へ渡す(ファイルはどこへも送らない・保存しない=画面の中だけ)
const JSZip = createRequire(new URL('../package.json', import.meta.url))('jszip');
const SAP_COLS = 'ABCDEFGHIJKLMNOPQRSTUV'.split('');
const SAP_HEAD = { A: '指図', B: '活動', C: '作業区', D: '作業 Text (短)', F: '作業数量 (MEINH)', H: '実績実行開始日', I: '実績実行終了日', J: '標準値 1', L: '標準値 2', N: '標準値 3', R: '最早実行開始日', S: '最早実行終了日', U: '品目', V: '品目 Text' };
const SAP_ROWS = [
  // 指図, 活動, 作業区, 作業名, 数量, 実績開始, 実績終了, 標準1, 標準2, 標準3, 計画開始, 計画終了, 品目, 品目名(日付は Excel のシリアル値・2026-11-15=46341)
  ['1001', '0010', '2381', '平面研削', 2, 46335, 46337, 1, 2, 0, 46335, 46337, 'K9-A', '🧪K9部品A'],
  ['1001', '0020', '2371', '円筒研削', 2, 46339, null, 1, 3, 0, 46339, 46343, 'K9-A', '🧪K9部品A'],
  ['1001', '0030', '2509', '検査', 2, null, null, 1, 1, 0, 46344, 46345, 'K9-A', '🧪K9部品A'],
  ['1002', '0010', '2390', '歯切り', 3, null, null, 1, 4, 0, 46341, 46344, 'K9-B', '🧪K9部品B'],
  ['1002', '0020', '2320', 'フライス', 3, null, null, 1, 2, 0, 46344, 46346, 'K9-B', '🧪K9部品B'],
  ['1002', '0030', '2509', '検査', 3, null, null, 1, 1, 0, 46347, 46348, 'K9-B', '🧪K9部品B'],
];
const sapCell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</t></is></c>`);
async function sapXlsxBuf() {
  const keys = ['A', 'B', 'C', 'D', 'F', 'H', 'I', 'J', 'L', 'N', 'R', 'S', 'U', 'V'];
  const rows = [Object.fromEntries(keys.map((k) => [k, SAP_HEAD[k]])), ...SAP_ROWS.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i]])))];
  const z = new JSZip();
  z.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${SAP_COLS.map((c) => (r[c] == null || r[c] === '' ? '' : sapCell(c + (i + 1), r[c]))).join('')}</row>`).join('')}</sheetData></worksheet>`);
  return Buffer.from(await z.generateAsync({ type: 'uint8array' }));
}
const sapInput = (page) => page.getByText('SAP 工程の進み').first().locator('xpath=ancestor::*[.//input[@type="file"]][1]').locator('input[type=file]').first();
await scene('マスタ設定_SAP進み(表を読む前)', async ({ click, btn, page }) => (await click(btn('マスタ設定'))) && (await page.getByText('SAP 工程の進み').first().waitFor({ timeout: 8000 }).then(() => true, () => false)));
await scene('マスタ設定_SAP進み(表を読んだ後)', async ({ click, btn, page }) => {
  if (!(await click(btn('マスタ設定')))) return false;
  try { await sapInput(page).setInputFiles({ name: 'k9-sap.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await sapXlsxBuf() }); } catch { return false; }
  return page.getByText('指図 2件').first().waitFor({ timeout: 15000 }).then(() => true, () => false);
});
await scene('マスタ設定_SAP進み_機械グループ', async ({ click, btn, page }) => {
  if (!(await click(btn('マスタ設定')))) return false;
  try { await sapInput(page).setInputFiles({ name: 'k9-sap.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await sapXlsxBuf() }); } catch { return false; }
  if (!(await page.getByText('指図 2件').first().waitFor({ timeout: 15000 }).then(() => true, () => false))) return false;
  return click(page.getByText('機械グループ(こなせるか', { exact: false }).first());
});
// 11-27 段5 の前に足した3場面(完了履歴の成績表・時間の編集・測定の編集=features/history の4画面)。番号を変えないよう末尾に足す。種は変えない(完了ロット P9-0104 の行の札を押すだけ)
for (const [nm, title] of [['成績表プレビュー', '成績表プレビュー'], ['作業時間の編集', '作業時間編集'], ['測定結果の編集', '測定結果編集']]) {
  await scene('完了履歴_' + nm, async ({ page, click, btn }) => (await click(btn('検査リスト'))) && (await click(btn('完了履歴'))) && (await click(page.locator(`button[title='${title}']`))));
}
fs.writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 1));
console.log('場面', result.steps.length, '押せた', result.steps.filter((s) => s.clicked).length, 'error', result.errors.length, 'warn', result.warns.length, '止めた通信', result.blocked.length);
{ const ng = result.steps.filter((s) => !s.clicked).map((s) => s.name); if (ng.length) { console.log('❌ 押せなかった場面(撮れていない):', ng.join(' / ')); process.exitCode = 1; } }
await b.close();
