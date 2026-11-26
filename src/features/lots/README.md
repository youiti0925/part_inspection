# src/features/lots

- 問い: 検査リスト・ロットの札・指図ごとのまとまり・割り当て・日次まとめは、どこにあるか?
- 入口: `DailySummaryModal.jsx`(329行: DailySummaryModal)・`InspectionListView.jsx`(831行: InspectionListView)・`LotAssignmentModal.jsx`(178行: LotAssignmentModal)・`OrderGroupCard.jsx`(111行: lotStateForGroup・GROUP_STATE_CLS・fmtMd・fmtMdHm・OrderGroupCard)・`listParts.jsx`(73行: ArrivalCell・NarrowFold)・`lotBadges.jsx`(20行: WorkerBadge)
- 入れる物→出る物: props(呼ぶ側の App が渡す値と保存の関数)→ 画面・書き出したファイル。Firestore を直接読まない・書かない(読み書きは渡された関数か、`src/platform/dataWindow.js` の窓口を通す)
- 読んでよい相手: `src/ui`・`src/platform`・`src/domain`・`src` 直下の部品・npm(react・lucide-react)。本体 App と他の機能フォルダは読まない(許す組は `scripts/verify-import-direction.mjs` の表だけ)
- 確かめ方: `npm test`・`node scripts/verify-move-proof.mjs --only <ファイル>`・エミュレータの画面比べ(`docs/画面比べの台_部品.md`)
- 移した段: 段6。本文は gen-move-decls の移動だけ(1 文字も変えていない・証明は scripts/move-manifest.json と verify-move-proof)
- **まだ App.jsx に残る物(止めた理由)**:
  - `LotCard`(→`ItemMasterContext`=部品だけの createContext)とそれを使う `CompletedListView`。置き先を考え直さない決めで止めた
