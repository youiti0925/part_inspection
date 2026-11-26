// 目的: 「作業画面・履歴・成長・月報 → 秒の時刻表示」 秒数を 分:秒・時:分:秒 の表示文字にする
// 入力: 秒数
// 出力: 表示用の文字
// 呼ぶ人: src/App.jsx(作業画面・履歴・成長・月報など 13 か所)
// 触る外の物: なし(純粋な計算)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


const formatTime = (sec) => {
  // NaN/undefined/null/負数 を安全にハンドル (旧データ修復時の表示崩れ防止)
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return '0:00';
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = Math.floor(n % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`;
  return `${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`;
};

export { formatTime };
