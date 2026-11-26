// 目的: 「作業画面・テンプレ・設定・ロット → 新しい id の発行」 重ならない12文字の id を作る
// 入力: なし
// 出力: id の文字
// 呼ぶ人: src/App.jsx(作業画面・テンプレ・設定・ロットなど 13 か所)
// 触る外の物: なし(乱数を使うだけ・保存はしない)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// --- Utilities ---
// 衝突防止: crypto.randomUUID 利用可能ならそれを使う、なければ Math.random.
// substr は deprecated なので slice を使用
const generateId = () => {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    }
  } catch {}
  return Math.random().toString(36).slice(2, 11) + Math.random().toString(36).slice(2, 5);
};

export { generateId };
