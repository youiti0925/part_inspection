// ============================================================================
// 🔌 2026-11-30 社内版×分割版の合流: platform へ移った係に、社内版の道が本当に通っているか
// ----------------------------------------------------------------------------
// 分割版は窓口(DATA)・写真の上げ先・AI の中継を src/platform/ へ移した。層の決まりで platform は src 直下を読まないので、
// 本体(App.jsx)が起動の時に渡す。渡し忘れると社内版が Firebase の道へ落ちるので、字面(配線)と実際の動きの両方を見る。
// ⚠この試験だけ、読み込みの前に __ONPREM__ を立てて「社内版のビルドのふり」をする(node --test は1ファイル1プロセス)。通信なし。
// ============================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.__ONPREM__ = true;
const onprem = await import('../../onprem.js');
const route = await import('../../dataRoute.js');
const win = await import('../../platform/dataWindow.js');
const up = await import('../../platform/storageUpload.js');
const { registerPocketbaseFactory } = await import('../../data/provider.js');
const { IS_ONPREM_BUILD } = await import('../onpremBuild.js');

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('SW1 社内版の印は2か所で同じ式(src/onprem.js と src/domain/onpremBuild.js)', () => {
  const expr = "export const IS_ONPREM_BUILD = typeof __ONPREM__ !== 'undefined' && __ONPREM__ === true;";
  assert.ok(read('onprem.js').includes(expr));
  assert.ok(read('domain/onpremBuild.js').includes(expr));
  assert.equal(IS_ONPREM_BUILD, true);
  assert.equal(onprem.IS_ONPREM_BUILD, true);
});

test('SW2 本体(App.jsx)が起動の時に、保存先の道・読み直しの係・AI の中継を渡す(社内版だけ)', () => {
  const app = read('App.jsx');
  assert.match(app, /^if \(IS_ONPREM_BUILD\) wireDataRoute\(\{ dataFor, currentProviders, attachRetry: readRetryOfProvider \}\);$/m);
  assert.match(app, /^if \(IS_ONPREM_BUILD\) wireAiProxy\(aiProxyUrlOr\);$/m);
  assert.match(app, /import \{ dataFor, applyOnpremRoute, currentProviders \} from '\.\/dataRoute\.js';/);
  assert.match(app, /setUploadDb\(ONPREM_DB\);/);
});

test('SW3 渡した後の窓口は PocketBase へ行き、写真もそこへ上がる。Firebase の窓口は使わない', async () => {
  const uploads = [];
  registerPocketbaseFactory(() => ({
    kind: 'pocketbase',
    uploadFile: async (ns, col, pathHint, dataUrl, opts) => { uploads.push({ ns, col, pathHint, ext: opts.ext }); return 'http://pb/file'; },
  }));
  win.wireDataRoute({ dataFor: route.dataFor, currentProviders: route.currentProviders });
  route.__resetDataRouteForTest();
  route.__setOnpremBuildForTest(true);
  route.applyOnpremRoute({ url: 'http://pb:8090', email: 'e', password: 'p' });
  const P = win.DATA(onprem.ONPREM_DB);
  for (const col of ['lots', 'settings', 'push_tokens', 'top_status']) assert.equal(P.routeOf(win.APP_DATA_ID, col).backend, 'pocketbase', col);
  assert.equal(win.currentProviders().attachments, 'pocketbase');

  const big = 'data:image/jpeg;base64,' + 'A'.repeat(200 * 1024);
  const warn = console.warn; console.warn = () => {};
  try {
    // 保管庫の準備の前: 写真は base64 のまま・PDF は null(前と同じ落ち方)
    assert.equal(await up.uploadImageToStorage(big, 'template-images'), big);
    assert.equal(await up.uploadFileToStorage('data:application/pdf;base64,AAAA', 'pdfs', 'pdf'), null);
  } finally { console.warn = warn; }
  assert.equal(uploads.length, 0);
  up.setUploadDb(onprem.ONPREM_DB);
  assert.equal(await up.uploadImageToStorage(big, 'template-images'), 'http://pb/file');
  assert.equal(await up.uploadFileToStorage('data:application/pdf;base64,AAAA', 'pdfs', 'pdf'), 'http://pb/file');
  assert.deepEqual(uploads, [
    { ns: 'parts-inspection-v1', col: 'work_standard_files', pathHint: 'template-images', ext: 'jpg' },
    { ns: 'parts-inspection-v1', col: 'work_standard_files', pathHint: 'pdfs', ext: 'pdf' },
  ]);
});

test('SW4 読み直しの係は、社内版の窓口に毎回付けようとする(付けるのが1回だけかは readRetry 側の決まり)', () => {
  const seen = [];
  win.wireDataRoute({ attachRetry: (p) => seen.push(p) });
  const P = win.DATA(onprem.ONPREM_DB);
  assert.deepEqual(seen, [P]);
});

test('SW5 AI の中継の行き先は onprem-config.json の aiProxyUrl が優先(geminiProxy.js は node で読み込めないので字面と、渡す関数の動きで見る)', () => {
  const g = read('platform/geminiProxy.js');
  assert.match(g, /let aiProxyUrlOr = \(buildValue\) => buildValue;\nconst wireAiProxy = \(fn\) => \{ if \(typeof fn === 'function'\) aiProxyUrlOr = fn; \};/);
  assert.match(g, /if \(!\(IS_ONPREM_BUILD \? aiProxyUrlOr\(GEMINI_PROXY_URL\) : GEMINI_PROXY_URL\)\) \{/);
  assert.match(g, /fetch\(`\$\{IS_ONPREM_BUILD \? aiProxyUrlOr\(GEMINI_PROXY_URL\) : GEMINI_PROXY_URL\}\/generate`/);
  assert.match(read('features/video/VideoToPhotosModal.jsx'), /const hasAiKey = !!\(IS_ONPREM_BUILD \? aiProxyUrlOr\(GEMINI_PROXY_URL\) : GEMINI_PROXY_URL\);/);
  onprem.ONPREM_RUNTIME.aiProxyUrl = 'https://kensa.local/__ai/v1';
  try { assert.equal(onprem.aiProxyUrlOr('/__ai/v1'), 'https://kensa.local/__ai/v1'); } finally { onprem.ONPREM_RUNTIME.aiProxyUrl = ''; }
  assert.equal(onprem.aiProxyUrlOr('/__ai/v1'), '/__ai/v1');
});
