// 目的: 「オフライン中の札」が、ディスクに残せない端末(メモリの控えだけ)でも「再読込しても端末に残ります」と言ってしまう嘘を直す。
// 入力: window.__cacheDurable(src/offline/durableCache.js が決める)。札の要素(data-offline-badge)。
// 出力: 札の文言の書き換え(メモリだけの時だけ)。ディスクに残せる時は何も変えない。
// 呼ぶ人: src/main.jsx(札を置いた直後に1回)。
// 触る外の物: 札の要素の中の文字だけ。共通ファイル offlineBadge.js は触らない(3アプリ共通・本文を変えない)。
// 確かめ方: node --test src/data/__tests__/durableCache.test.mjs(rewriteBadgeText)
const CLAIMS = [
  ['(入力は端末に保存されます)', '(⚠この端末には保存できません・ページを閉じない)'],
];
const PANEL_CLAIM = /記録はこの端末に保存され、つながると<b>自動で送られます<\/b>\(再読込しても端末に残ります\)。/;
const PANEL_FIX = '<b style="color:#be123c">この端末は記録をディスクに残せません(メモリだけ)。</b>切れている間に入れた物は、<b>ページを閉じる・再読込すると消えます</b>。つながるまで開いたままにして、つながってから入れ直してください。登録は「保存できません」と出て閉じません。';

/** 札の文言を、メモリだけの端末向けに直す(純関数)。durable が false の時だけ変える。 */
export const rewriteBadgeText = (s, durable) => {
  if (durable !== false) return s;
  let out = String(s);
  for (const [a, b] of CLAIMS) out = out.split(a).join(b);
  return out;
};
export const rewriteBadgeHtml = (h, durable) => (durable === false ? String(h).replace(PANEL_CLAIM, PANEL_FIX) : h);

export const installDurableBadgeFix = ({ win = (typeof window !== 'undefined' ? window : null), doc = (typeof document !== 'undefined' ? document : null) } = {}) => {
  if (!win || !doc || typeof MutationObserver === 'undefined') return () => {};
  const badge = doc.querySelector('[data-offline-badge]');
  if (!badge) return () => {};
  let busy = false;
  const fix = () => {
    if (busy || win.__cacheDurable !== false) return;
    busy = true;
    try {
      const btn = badge.querySelector('button'); const panel = badge.querySelector('div');
      if (btn) { const t = rewriteBadgeText(btn.textContent, false); if (t !== btn.textContent) btn.textContent = t; }
      if (panel) { const h = rewriteBadgeHtml(panel.innerHTML, false); if (h !== panel.innerHTML) panel.innerHTML = h; }
    } finally { busy = false; }
  };
  const mo = new MutationObserver(fix);
  mo.observe(badge, { childList: true, characterData: true, subtree: true });
  fix();
  return () => mo.disconnect();
};
