// 目的: 「繋がらなくても開ける」の起動 社内版で Service Worker を早めに登録し、「オフライン中・未送信 N 件」の札を出す。
// 入力: swFile(SW のファイル名・渡した時だけ登録)。
// 出力: 画面の札(offlineBadge)と、オフラインでできない事の一覧(ONPREM_OFFLINE_LIMITS)。
// 呼ぶ人: src/main.jsx(社内版の枝から動的に読む)。
// 触る外の物: Service Worker の登録・同じ口の precache.json への HEAD・画面の札だけ。PocketBase の読み取りは使わない。
// 確かめ方: 社内版でサーバを切って開き直し、札が出て未送信の数が合う事。
// ============================================================================
// 📴 社内版だけ: 「繋がらなくても開ける」の起動の部品(2026-11-02・社内版の4アプリで同じ中身)
// main.jsx の社内版の枝(import.meta.env.VITE_ONPREM === '1' / __ONPREM__)からだけ動的に読む = いつものビルドの出力には入らない。
//   ① Service Worker を早めに登録する(swFile を渡した時だけ。製品・最終・③は main.jsx が既に登録している。部品は画面の奥で
//      登録していたので、最初に開いた画面を SW が受け持てず、切れた時に開けない事があった)。同じ URL なので二重にはならない。
//   ② 「オフライン中・未送信 N 件」の札(offlineBadge.js)。未送信 = 送信待ちの箱(outbox)の数(outboxPending.js)。
//      切れているかは同じ口の precache.json へ HEAD で聞く(入口 https-front・PocketBase の読み取りは使わない)。
// ============================================================================
import { installOfflineBadge } from './offlineBadge.js';
import { countOutboxPending } from './outboxPending.js';
import { startOfflineGuard } from './offlineGuard.js';   // 保存の持続の申請・古い未送信の古さ・書き出し(A1〜A3)
export const ONPREM_OFFLINE_LIMITS = Object.freeze([
  '機番AI・写真から読む機能(社内サーバーの中継が要る)',
  '写真・資料の送信(つながってから撮り直す/送り直す)',
  '通知・連絡の送受信',
  '他の端末が入れた変更の受け取り(つながると届きます)',
]);

/**
 * 🏷 2026-12-23 画面の下の真ん中に、このアプリの版の印(<meta name="app-build">)を小さく出す。
 *   入れ替えた後に「開いた画面の版が、入れた版と同じか」を写真で確かめる為(ゆうさんの決まり 12-23)。押せない・画面を隠さない。
 */
export const showBuildLabel = (doc = (typeof document !== 'undefined' ? document : null)) => {
  try {
    if (!doc || !doc.body || doc.querySelector('[data-app-build-label]')) return null;
    const m = doc.querySelector('meta[name="app-build"]');
    const build = m ? String(m.getAttribute('content') || '').trim() : '';
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(build)) return null;
    const el = doc.createElement('div');
    el.setAttribute('data-app-build-label', '1');
    el.textContent = `版 ${build}`;
    el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:2px;z-index:2147482000;white-space:nowrap;font-size:10px;line-height:1.2;color:#475569;background:rgba(255,255,255,.75);padding:0 4px;border-radius:4px;pointer-events:none;user-select:none;font-family:inherit;';
    doc.body.appendChild(el);
    return el;
  } catch { return null; }
};

export const startOnpremOffline = ({ swFile = '' } = {}) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const go = () => {
    try {
      if (swFile && 'serviceWorker' in navigator) {
        navigator.serviceWorker.register(`./${swFile}`, { scope: './' }).catch(() => { /* 入れられないだけ。画面は動く */ });
      }
    } catch { /* 画面は動く */ }
    try {
      installOfflineBadge({
        probeUrl: new URL('precache.json', document.baseURI).href,
        getPending: () => countOutboxPending(),
        limits: ONPREM_OFFLINE_LIMITS,
        quiet: true,   // 🪟 2026-12-23 ゆうさん「いらない」: 「オフライン中・未送信 N 件」の札は画面に出さない(貯めて後で送る動きはそのまま)。「送れない保存」(赤)だけ出る
      });
    } catch (e) { console.warn('[offline] 札を出せませんでした', e); }
    try { startOfflineGuard(); } catch (e) { console.warn('[offline] 保存の見張りを出せませんでした', e); }
    showBuildLabel();
  };
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
};
