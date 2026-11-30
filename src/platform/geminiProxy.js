// 目的: 「AI 機能(字幕の下書き・作業順の提案・深掘り分析ほか) → Gemini の中継サーバ(Worker)を呼ぶ係」 中継サーバの住所を決め、Gemini への依頼を Worker 経由で送る
// 入力: payload(contents・generationConfig)・モデル名
// 出力: Gemini の生の返事(candidates…)・失敗は日本語の Error
// 呼ぶ人: src/App.jsx(AI の依頼関数 3 つ・動画の 2 画面)
// 触る外の物: 中継サーバへの fetch・端末の記憶域 driveProxyUrl を読み込み時に読むだけ(書かない)。鍵はここに置かない(Worker の secret)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { isAppOffline, offlineFeatureMessage } from '../offline/offlineBadge.js';
import { IS_ONPREM_BUILD } from '../domain/onpremBuild.js';

// 🏢 社内版の AI の中継の行き先(onprem-config.json の aiProxyUrl)を引く口。中身は src/onprem.js の aiProxyUrlOr で、
//   層の決まり(platform は src 直下を読まない)の為、本体(src/App.jsx)が起動の時に wireAiProxy で渡す(社内版のビルドだけ)。渡されない間はビルドの時の値のまま。
let aiProxyUrlOr = (buildValue) => buildValue;
const wireAiProxy = (fn) => { if (typeof fn === 'function') aiProxyUrlOr = fn; };

// ===========================================================================
// 🚨🚨🚨 AIの鍵は **ブラウザに置かない**。必ず Worker(サーバ)を通す。
// ---------------------------------------------------------------------------
// 2026-07 に、この形(`?key=${apiKey}` をブラウザから直に叩く)で **鍵が漏れました**。
// 原因は「.env をコミットした」+「VITE_ の値はビルドで公開バンドルへ焼き込まれる」の2つ。
// 🚨 `import.meta.env.VITE_GEMINI_API_KEY` は **1文字も書かない事**。
//   書いた瞬間、誰かが .env に値を入れれば、その鍵は本番の JS に入って全世界に配られます。
//   「いまは空だから安全」は理由になりません(次に入れる人が居ます)。
// ⚠ この決まりは scripts/verify-no-browser-api-key.mjs が毎回見張っています。
//   プロキシのURL(VITE_GEMINI_PROXY_URL)は **秘密ではない**ので VITE_ でよい。鍵だけが駄目。
// ---------------------------------------------------------------------------
const GEMINI_PROXY_URL = String(import.meta.env.VITE_GEMINI_PROXY_URL || '').replace(/\/+$/, '');

const callGeminiViaProxy = async (payload, modelName = 'gemini-2.5-flash') => {
  // 📴 2026-11-02 切れている時は先に断る(記録の入力は止めない)
  if (isAppOffline()) throw new Error(offlineFeatureMessage('AI'));
  // 🏢 社内版は onprem-config.json の aiProxyUrl が優先。🧪 R2: いつものビルドは右側(基点と同じ GEMINI_PROXY_URL)だけが残る。
  if (!(IS_ONPREM_BUILD ? aiProxyUrlOr(GEMINI_PROXY_URL) : GEMINI_PROXY_URL)) {
    throw new Error('AIサーバーが未設定です。\n管理者: .env の VITE_GEMINI_PROXY_URL に Worker の URL を設定して、ビルドし直してください。');
  }
  const res = await fetch(`${IS_ONPREM_BUILD ? aiProxyUrlOr(GEMINI_PROXY_URL) : GEMINI_PROXY_URL}/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName, ...payload }),
  });
  if (!res.ok) throw new Error(`AIサーバーのエラー: HTTP ${res.status}`);
  const j = await res.json();
  if (j && j.error) throw new Error(`AIサーバーのエラー: ${j.error}`);
  return j;
};

export { GEMINI_PROXY_URL, callGeminiViaProxy, wireAiProxy };
