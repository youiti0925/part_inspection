// 目的: 「年-月の文字」 日付から 2026-11 の形の文字を作る(localYM・端末の時刻の年月)
// 入力: Date か日時の数
// 出力: 'YYYY-MM' の文字
// 呼ぶ人: src/App.jsx(分析の不具合の月切り替えほか 15 か所)
// 触る外の物: なし(計算だけ)
// 確かめ方: npm test・node scripts/verify-move-proof.mjs --only src/domain/localYM.js
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


const localYM = (d) => { const x = (d instanceof Date) ? d : new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}`; };

export { localYM };
