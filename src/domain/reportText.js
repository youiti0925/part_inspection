// 目的: 「履歴・完了一覧 → 成績表と一覧の文字の小物」 HTML の特殊文字の逃がしと、短い日付の書き方
// 入力: 文字・日時
// 出力: 逃がした文字・短い日付の文字
// 呼ぶ人: src/App.jsx(CompletedListView ほか)・features/history の成績表
// 触る外の物: なし
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


const toDateShort = (timestamp) => {
  if (!timestamp) return '-';
  const d = new Date(timestamp);
  return `${d.getMonth()+1}/${d.getDate()}`;
};

// P083: 印刷窓へ document.write する時の文字の逃がし(製品 App.jsx:1454 と同じ)
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export { toDateShort, escapeHtml };
