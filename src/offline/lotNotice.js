// 目的: 登録の結果を、画面の上に出す知らせ(React の外・どの画面でも出る)。「消えずに残る」知らせは自分で閉じるまで残す。
// 入力: showLotNotice(text, { tone, sticky })。
// 出力: 画面に1枚のカードを出す(document に直接)。戻りは閉じる関数。
// 呼ぶ人: src/offline/lotRegisterFlow.js。
// 触る外の物: document.body に要素を足すだけ。通信・保存はしない。
// 確かめ方: 画面で確かめる(登録 → 上に出る)。判断の中身は src/domain/lotRegisterGate.js の試験。
const COLORS = {
  ok: 'background:#047857;border-color:#064e3b;',
  queued: 'background:#475569;border-color:#1e293b;',
  warn: 'background:#b45309;border-color:#78350f;',
  blocked: 'background:#b45309;border-color:#78350f;',
  error: 'background:#be123c;border-color:#881337;',
  rejected: 'background:#be123c;border-color:#881337;',
};

export const showLotNotice = (text, { tone = 'ok', sticky = false, ms = 6000, doc = (typeof document !== 'undefined' ? document : null) } = {}) => {
  if (!doc || !doc.body || !text) return () => {};
  const el = doc.createElement('div');
  el.setAttribute('data-lot-notice', tone);
  el.setAttribute('role', sticky ? 'alert' : 'status');
  el.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483200;max-width:min(640px,94vw);display:flex;gap:10px;align-items:flex-start;'
    + `border:2px solid;border-radius:12px;color:#fff;padding:10px 14px;font-weight:800;font-size:15px;line-height:1.5;white-space:pre-wrap;box-shadow:0 8px 24px rgba(0,0,0,.35);${COLORS[tone] || COLORS.ok}`;
  const body = doc.createElement('div');
  body.style.cssText = 'flex:1;';
  body.textContent = text;
  const x = doc.createElement('button');
  x.type = 'button'; x.textContent = '閉じる';
  x.style.cssText = 'min-height:44px;min-width:56px;padding:4px 10px;border-radius:8px;border:0;background:#fff;color:#1e293b;font-weight:900;font-size:14px;cursor:pointer;';
  const close = () => { try { el.remove(); } catch { /* noop */ } };
  x.addEventListener('click', close);
  el.appendChild(body); el.appendChild(x);
  // 同じ場所に重ねない: 先に出ている物の下へずらす
  const n = doc.querySelectorAll ? doc.querySelectorAll('[data-lot-notice]').length : 0;
  el.style.top = `${12 + n * 76}px`;
  doc.body.appendChild(el);
  if (!sticky) setTimeout(close, ms);
  return close;
};
