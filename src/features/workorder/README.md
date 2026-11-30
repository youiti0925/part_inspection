# src/features/workorder

- 問い: 作業指図の読み取り・見直しの窓と、その計算は、どこにあるか?
- 入口: `WorkOrderReviewModal.jsx`(156行: WorkOrderReviewModal)・`workOrderCalc.js`(300行: analyzeWorkOrder・analyzeLotsForReview)
- 入れる物→出る物: props(呼ぶ側の App が渡す値と保存の関数)→ 画面・書き出したファイル。Firestore を直接読まない・書かない(読み書きは渡された関数か、`src/platform/dataWindow.js` の窓口を通す)
- 読んでよい相手: `src/ui`・`src/platform`・`src/domain`・`src` 直下の部品・npm(react・lucide-react)。本体 App と他の機能フォルダは読まない(許す組は `scripts/verify-import-direction.mjs` の表だけ)
- 確かめ方: `npm test`・`node scripts/verify-move-proof.mjs --only <ファイル>`・エミュレータの画面比べ(`docs/画面比べの台_部品.md`)
- 移した段: 段6。本文は gen-move-decls の移動だけ(1 文字も変えていない・証明は scripts/move-manifest.json と verify-move-proof)
