#!/usr/bin/env node
// 目的: 「オフライン中の札が画面を隠さない」 本物のブラウザで、札・「未送信をファイルに保存」・版の印が、アプリの中身(ロットの一覧)に被らない事を確かめる。
// 入力: なし(src/offline の本物の部品を、見本の画面に載せて動かす。サーバーは届かない形・未送信は 1 件)。任意の引数 = 写真を置くフォルダ。
// 出力: 標準出力の ✓/✗。1つでも ✗ なら終了コード 1。
// 呼ぶ人: 手(node scripts/verify-badge-no-cover.mjs)。
// 触る外の物: 127.0.0.1 の空いた口に、この試験の間だけ小さな配り口を立てる。外へは出ない。
// 確かめ方: これを流す。
// 🪟 2026-12-23 現場の PC で札がロットに被って何もできなかった(ゆうさん「隠されて何もできん」)。同じ事を二度と出さない為の見張り。
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, normalize } from 'node:path';
import { createRequire } from 'node:module';
// playwright-core(このリポジトリの部品)が無い所では、その PC に入っている playwright を使う。
const chromium = (() => { const rq = createRequire(import.meta.url);
  for (const n of ['playwright-core', 'playwright']) { try { return rq(n).chromium; } catch { /* 次 */ } }
  console.error('playwright が見つかりません(npm ci の後に流してください)'); process.exit(2); })();

const root = resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const shotDir = process.argv[2] || '';
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="app-build" content="TEST-000000">
<style>html,body{margin:0}#shell{height:100vh;display:flex;flex-direction:column;overflow:hidden;background:#f1f5f9}
header{height:56px;background:#1e293b;flex:none}main{flex:1;overflow:hidden;display:flex;flex-direction:column}
.lane{flex:1;border-top:3px solid #0d9488;display:flex;gap:8px;padding:6px;overflow:hidden}
.lot{width:300px;border:2px solid #f59e0b;border-radius:10px;background:#fff;font:14px sans-serif;padding:6px}</style></head>
<body><div id="shell" data-app-shell="1"><header></header><main>
${[1, 2, 3, 4].map((r) => `<div class="lane">${[1, 2, 3, 4, 5].map((c) => `<button class="lot" data-lot="${r}-${c}">ロット ${r}-${c}</button>`).join('')}</div>`).join('')}
</main></div>
<script type="module">
  import { installOfflineBadge } from '/src/offline/offlineBadge.js';
  import { startOfflineGuard } from '/src/offline/offlineGuard.js';
  import { showBuildLabel } from '/src/offline/onpremOffline.js';
  const q = new URLSearchParams(location.search);
  const n = Number(q.get('n') || 0);
  await new Promise((res) => { const r = indexedDB.open('inspection-outbox', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('commands', { keyPath: 'commandId' });
    r.onsuccess = () => { const tx = r.result.transaction('commands', 'readwrite'); tx.objectStore('commands').clear();
      for (let i = 0; i < n; i++) tx.objectStore('commands').put({ commandId: 'c' + i, status: 'pending', createdAt: Date.now() - 60000 });
      tx.oncomplete = () => { r.result.close(); res(); }; }; });
  const { countOutboxPending } = await import('/src/offline/outboxPending.js');
  const failed = Number(q.get('failed') || 0);
  installOfflineBadge({ probeUrl: q.get('probe') || '/down', getPending: async () => ({ ...(await countOutboxPending()), failed }), pendingEveryMs: 300, offEveryMs: 500, quiet: q.get('quiet') === '1' });
  startOfflineGuard({ everyMs: 300 });
  showBuildLabel();
  window.__ready = true;
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); return; }
  if (u.pathname === '/up') { res.writeHead(200); res.end(); return; }
  if (u.pathname === '/down') { res.writeHead(503); res.end(); return; }
  const f = normalize(join(root, u.pathname));
  if (f.startsWith(join(root, 'src')) && existsSync(f)) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); res.end(readFileSync(f)); return; }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

let bad = 0;
const ok = (cond, name, extra = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${extra ? ` (${extra})` : ''}`); if (!cond) bad += 1; };
const rects = (page) => page.evaluate(() => {
  const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, h: b.height, w: b.width, shown: cs.display !== 'none' && b.height > 0 }; };
  return { shell: r('[data-app-shell]'), badge: r('[data-offline-badge]'), pill: r('[data-offline-badge] > button'), guard: r('[data-offline-guard]'),
    label: r('[data-app-build-label]'), vh: innerHeight, state: document.querySelector('[data-offline-badge]')?.getAttribute('data-state'),
    text: document.querySelector('[data-offline-badge] > button')?.textContent };
});
const overlap = (a, b) => !!a && !!b && a.shown && b.shown && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// CHROME_PATH = その PC の Chrome/Chromium の場所(playwright の版と入っているブラウザが合わない時に渡す)
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});
try {
  for (const [w, h] of [[1024, 768], [1366, 768], [820, 600]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const tag = `${w}×${h}`;
    // ① 切れていて未送信 1 件(写真と同じ形)
    await page.goto(`${base}/?n=1`);
    await page.waitForFunction(() => document.querySelector('[data-offline-badge]')?.getAttribute('data-state') === 'offline' && document.querySelector('[data-offline-badge]')?.getAttribute('data-count') === '1');
    await page.waitForTimeout(700);
    let s = await rects(page);
    ok(/オフライン中・未送信 1 件/.test(s.text || ''), `${tag} ① 札が出る`, s.text);
    ok(s.pill.h <= 30, `${tag} ① 札は小さい(30px 以下)`, `${s.pill.h}px`);
    ok(s.shell.bottom <= s.pill.top, `${tag} ① 札はアプリの中身に被らない`, `中身の下端 ${s.shell.bottom} ≦ 札の上端 ${s.pill.top}`);
    ok(!s.guard.shown, `${tag} ① 「未送信をファイルに保存」は、たたんだ時は出ない`);
    ok(!overlap(s.label, s.pill) && s.label.shown, `${tag} ① 版の印は見えて、札と重ならない`);
    // 一番下の段のロットが押せる(札に取られない)
    const hit = await page.evaluate(() => { const e = [...document.querySelectorAll('[data-lot^="4-"]')][1]; const b = e.getBoundingClientRect();
      const t = document.elementFromPoint(b.left + b.width / 2, b.bottom - 3); return t === e; });
    ok(hit, `${tag} ① 一番下の段のロットの下の端まで押せる`);
    if (shotDir) await page.screenshot({ path: join(shotDir, `badge-${w}x${h}-1-closed.png`) });
    // ② 札を押すと説明と書き出しが開く・ほかの所を押すと閉じる
    await page.click('[data-offline-badge] > button');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-offline-guard]')).display !== 'none');
    s = await rects(page);
    ok(s.guard.shown && s.guard.top >= 0, `${tag} ② 札を押すと「未送信をファイルに保存」が出る(画面の中)`, `上端 ${Math.round(s.guard.top)}`);
    if (shotDir) await page.screenshot({ path: join(shotDir, `badge-${w}x${h}-2-open.png`) });
    await page.mouse.click(40, 100);
    await page.waitForTimeout(200);
    s = await rects(page);
    ok(!s.guard.shown && s.badge.h <= 30, `${tag} ② ほかの所を押すと閉じる`, `札の高さ ${s.badge.h}`);
    // ④ 社内版の形(quiet): 切れていて未送信 1 件でも、画面には何も出ない。見張り(切れているの判断)は動いている
    await page.goto(`${base}/?n=1&quiet=1`);
    await page.waitForFunction(() => document.querySelector('[data-offline-badge]')?.getAttribute('data-state') === 'offline' && document.querySelector('[data-offline-badge]')?.getAttribute('data-count') === '1');
    await page.waitForTimeout(700);
    s = await rects(page);
    ok(!s.badge.shown && !s.guard.shown, `${tag} ④ 社内版: 切れていて未送信 1 件でも、札も「ファイルに保存」も出ない`);
    ok(Math.round(s.shell.bottom) === s.vh, `${tag} ④ 社内版: 外枠は元の高さ`, `${s.shell.bottom}/${s.vh}`);
    ok(await page.evaluate(() => window.__appOffline === true), `${tag} ④ 社内版: 「切れている」の見張りは動いている(機番AI などが先に断れる)`);
    if (shotDir) await page.screenshot({ path: join(shotDir, `badge-${w}x${h}-4-quiet.png`) });
    // ⑤ 社内版でも「送れない保存」(人の手が要る)だけは小さく出る・中身に被らない
    await page.goto(`${base}/?n=1&quiet=1&failed=2`);
    await page.waitForFunction(() => document.querySelector('[data-offline-badge]')?.getAttribute('data-state') === 'failed');
    await page.waitForTimeout(500);
    s = await rects(page);
    ok(s.badge.shown && /送れない保存 2 件/.test(s.text || ''), `${tag} ⑤ 社内版: 「送れない保存」だけは出る`, s.text);
    ok(s.shell.bottom <= s.pill.top && s.pill.h <= 30, `${tag} ⑤ 社内版: それも小さく、中身に被らない`);
    // ③ つながっていて未送信 0 = 何も出ない・外枠は元の高さ
    await page.goto(`${base}/?n=0&probe=/up`);
    await page.waitForFunction(() => window.__ready === true);
    await page.waitForTimeout(900);
    s = await rects(page);
    ok(!s.badge.shown && !s.guard.shown, `${tag} ③ つながっていて未送信 0 件なら何も出ない`);
    ok(Math.round(s.shell.bottom) === s.vh, `${tag} ③ 外枠は元の高さ(1px も縮まない)`, `${s.shell.bottom}/${s.vh}`);
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }
console.log(bad ? `\n❌ ${bad} 件` : '\n✅ 全部通りました');
process.exit(bad ? 1 : 0);
