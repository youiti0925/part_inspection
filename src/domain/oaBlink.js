// 目的: 「作業画面・分析 → 点滅の速さの札」 点滅の指定(fast/slow)を画面の class 名の文字にする
// 入力: mode(fast・slow・なし)
// 出力: class 名の文字
// 呼ぶ人: src/App.jsx(作業画面・分析など 4 か所)
// 触る外の物: なし(純粋な計算)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


const oaBlinkCls = (mode) => mode === 'fast' ? 'oa-blink-fast' : mode === 'slow' ? 'oa-blink-slow' : '';

export { oaBlinkCls };
