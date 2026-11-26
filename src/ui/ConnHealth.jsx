// 目的: 「更新が止まっています」 通信が止まったままの時だけ出る札と、設定›端末・容量『通信の記録』を呼ぶ口。普段は何も描かない(null)。
// 入力: ConnHealth の props={db, persistent, subsPause, setSubsPause, quotaBlockedAt}(App が持っている物をそのまま渡す)。ConnHealthCard は props なし。
// 出力: ConnHealth=普段は null・止まった時だけ札のボタン / ConnHealthCard=カード(別チャンク・開いた時に読む)/ tapFs・installConnHealth=platform の再エクスポート(App の import を1行にする為)。
// 呼ぶ人: src/App.firebase.jsx(画面の根の近くに ConnHealth・設定›端末・容量に ConnHealthCard)。
// 触る外の物: platform/connHealthRecorder.js の状態の読み書き・window.__appCanReload(押すと開き直す前に既存の関所を通す)・location.reload。Firestore へは何も読み書きしない。
// 確かめ方: node --test src/domain/__tests__/connHealth.test.mjs + 画面は設定›端末・容量の『通信の記録』と、emulator での止め直し(docs/決定ログ.md 11-25)。
import React, { useEffect, useState } from 'react';
import { tapFs, installConnHealth, setConnCtx, subscribeConn } from '../platform/connHealthRecorder.js';
import { ErrorBoundary } from '../ErrorBoundary.jsx';

// eslint-disable-next-line react-refresh/only-export-components -- App の import を1行にする為の再エクスポート(部品ではなく関数)
export { tapFs, installConnHealth };

const CardLazy = React.lazy(() => import('./ConnHealthCard.jsx')); // 🔎 通信の記録の表(別チャンク・設定を開いた時だけ読む)

/** 開き直す。⚠既存の関所(window.__appCanReload)を通す: まだ送れていない保存が有る間は押させない。自動 reload はしない。 */
const reopen = (setMsg) => {
  let g = null;
  try { g = typeof window.__appCanReload === 'function' ? window.__appCanReload() : null; } catch { g = null; }
  if (g && g.allowed === false) { setMsg(g.label || 'まだ送れていない保存があります。送り終わってから押してください'); return; }
  try { window.location.reload(); } catch { /* noop */ }
};

export function ConnHealth({ db, persistent, subsPause, setSubsPause, quotaBlockedAt }) {
  const [badge, setBadge] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { setConnCtx({ db, persistent: !!persistent, subsPause, setSubsPause, quotaBlocked: !!quotaBlockedAt }); }, [db, persistent, subsPause, setSubsPause, quotaBlockedAt]);
  useEffect(() => subscribeConn((v) => setBadge(!!v.badge)), []);
  if (!badge) return null;
  return (
    <button type="button" onClick={() => reopen(setMsg)} data-testid="conn-health-badge"
      className="fixed left-2 bottom-16 z-[9990] max-w-[90vw] px-3 py-2 min-h-11 rounded-lg shadow-lg bg-amber-500 text-white font-bold text-sm">
      {msg || '更新が止まっています。押すと開き直します'}
    </button>
  );
}

export const ConnHealthCard = () => (

  <ErrorBoundary where="conn-health" compact><React.Suspense fallback={null}><CardLazy /></React.Suspense></ErrorBoundary>
);
