// 目的: 「裏方(画面なし) → JSZip(xlsx を開く部品)の読み込み」 JSZip を初回だけ読み込んで使い回す
// 入力: なし
// 出力: loadJSZip() = JSZip の部品(読み込み済みなら同じ物)
// 呼ぶ人: src/App.jsx(Excel を読む各所)・src/platform/progressBook.js(進捗管理表の読み手)
// 触る外の物: 動的 import で jszip を初回だけ読み・読み込み済みの物を let に覚える(書き手はこの1本だけ)
// 確かめ方: npm test・verify-move-proof・エミュレータで進捗表の取り込み(未実施なら README に明記)。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


let _JSZip = null;

const loadJSZip = async () => {
  if (_JSZip) return _JSZip;
  const mod = await import('jszip');
  _JSZip = mod.default || mod;
  return _JSZip;
};

export { loadJSZip };
