# src/features/history

- 問い: 完了履歴・成績表(帳票)のプレビュー・測定や時間の編集の窓は、どこにあるか?
- 入口: `EditMeasurementModal.jsx`(193行: EditMeasurementModal)・`EditTimeModal.jsx`(226行: EditTimeModal)・`HistoryView.jsx`(365行: lotHasTraineeWork・HistoryView)・`ReportPreview.jsx`(963行: ReportPreview)・`TableReportDiagram.jsx`(173行: TableReportDiagram)
- 入れる物→出る物: props(呼ぶ側の App が渡す値と保存の関数)→ 画面・書き出したファイル。Firestore を直接読まない・書かない(読み書きは渡された関数か、`src/platform/dataWindow.js` の窓口を通す)
- 読んでよい相手: `src/ui`・`src/platform`・`src/domain`・`src` 直下の部品・npm(react・lucide-react)。本体 App と他の機能フォルダは読まない(許す組は `scripts/verify-import-direction.mjs` の表だけ)
- 確かめ方: `npm test`・`node scripts/verify-move-proof.mjs --only <ファイル>`・エミュレータの画面比べ(`docs/画面比べの台_部品.md`)
- 移した段: 段5(5 コミット・6 宣言)。本文は gen-move-decls の移動だけ(1 文字も変えていない・証明は scripts/move-manifest.json と verify-move-proof)
