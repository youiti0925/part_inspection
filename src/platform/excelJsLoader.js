// 目的: 「裏方(画面なし) → Excel 部品の読み込み」 ExcelJS(Excel を作る部品)を初回だけ読み込んで使い回す
// 入力: なし
// 出力: loadExcelJS() = ExcelJS の部品(読み込み済みなら同じ物)
// 呼ぶ人: src/App.jsx(各画面の Excel 書き出し)・今後 features/history ほか
// 触る外の物: 動的 import で exceljs を初回だけ読み・読み込み済みの物を let に覚える(書き手はこの1本だけ)
// 確かめ方: npm test・verify-move-proof・エミュレータで Excel 書き出し。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// ExcelJS / JSZip は動的 import で初回バンドルから除外 (各 ~1MB / ~100KB)
let _ExcelJS = null;

const loadExcelJS = async () => {
  if (_ExcelJS) return _ExcelJS;
  const mod = await import('exceljs');
  _ExcelJS = mod.default || mod;
  return _ExcelJS;
};

export { loadExcelJS };
