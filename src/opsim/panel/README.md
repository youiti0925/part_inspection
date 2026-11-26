# src/opsim/panel

- 問い: 操業シミュレーションの本体ファイル(`src/OperationsSimulationPanel.jsx`)から出した小物の画面部品は、どこにあるか?
- 入口: `AssumptionCard.jsx`(仮定の入力カードと CardBox・PickerRow・NoticeBar)・`RealismBox.jsx`(本物に近づける設定)・`ResultStrips.jsx`(結果の帯 4 つ)・`SmallDialogs.jsx`(焦点の箱・ロット一覧・根拠)・`panelBits.js`(選択肢・見た目・数の小道具)
- 置き場の決め: 設計 §2 段10(ア)の `src/opsim/panel/`。**製品に前例は無い**(製品は OperationsSimulationPanel を割っていない)。製品が割る時は同じ名前に揃える
- 入れる物→出る物: props → 画面。計算は持たない(元の本文のまま)
- 読んでよい相手: `src/opsim` の他の部品・`src/domain`・npm。`OperationsSimulationPanel.jsx` は読まない(向きは本体→小物)
- 確かめ方: `npm test`(opsim の試験)・`node scripts/verify-move-proof.mjs --base <直前> --residual --only <ファイル>`・エミュレータの操業シミュレーションの場面
- **まだ OperationsSimulationPanel.jsx に残る物(止めた理由)**:
  - `OperationsSimulationBody`(3,346 行・1 宣言)=移動だけでは割れない
  - `AssumedArrivalStrip`・`BoardWarningsFold`・`OperationsSimulationPanel` は `export` 済み(呼ぶ側が変わる=移動だけでは動かせない)
  - `runOvertimePlanPayload` と `overtimePlanWorker` など let 3 つ: 本文の中に `./workers/…` への相対パス(`import()` と `new URL(…, import.meta.url)`)がある。置き場を変えると本文を直す必要がある=移動でなくなる
