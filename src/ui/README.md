# src/ui

- 問い: 2つ以上の機能か本体が使う小さな画面部品(確認の窓・ボタンなど)は、どこにあるか?
- 入口: `ConnHealth.jsx`・`ConnHealthCard.jsx`(通信の記録の札・11-26 製品から写し・まだ本体につないでいない)。段6 で `CustomCompactGrid.jsx` ほかが入る
- 入れる物: props だけで描く JSX。Firestore・fetch・localStorage に触らない(触るなら `src/platform`)
- 読んでよい相手: `src/domain`・`src/platform`・`src` 直下の共通部品。`src/App.jsx` と `src/features` は読まない(門 `scripts/verify-import-direction.mjs` が赤にする)
- 確かめ方: `node scripts/verify-import-direction.mjs`
