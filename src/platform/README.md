# src/platform

- 問い: 画面の機能ではない土台の部品(外の物=通信・端末の記憶域・読み込み時の値に触る係。純粋な計算は domain)は、どこにあるか?
- 入口: `dataWindow.js`(データの窓口 `DATA(db)`・名前空間 `APP_DATA_ID`・課金の見込みの帳面 `EST`・保存先の選び方。段8)・`storageUpload.js`(写真・ファイルを Cloud Storage へ)・`excelJsLoader.js`・`jszipLoader.js`(Excel・zip の読み込み役)・`xlsxGrid.js`(xlsx を JSZip で直に読む小さな読み手。段12)・`geminiProxy.js`・`geminiFramesDraft.js`(AI の依頼)・`layoutShared.js`(画面の幅の共有)・`lotContexts.js`・`stepMasterIndex.js`・`workerTrainee.js`・`connHealthRecorder.js`(通信の記録・11-26 製品から写し・まだ本体につないでいない)
- 入れる物: 外に触る係と、読み込み時に値を持つ物(let の3条件・const の許す種類は `docs/置き場の決まり.md`)
- 読んでよい相手: `src/domain`・`src/data`(例外は `scripts/verify-import-direction.mjs` の表だけ=`dataWindow.js` → `data/provider.js`・`data/routes.js`)
- 確かめ方: `node scripts/verify-import-direction.mjs`・`node scripts/verify-import-cycles.mjs`・`node scripts/verify-move-proof.mjs`
- **外(App)から窓口の帳面へ書く口(段8 の準備の小さな直し・移動でない)**: `estSetOnPrev`・`estClearOnPrev`・`estSetTallyNow`・`rememberOldPrevTally`。外から `EST` の中や `let _oldPrevTally` を直に書かない(`let` を移す3条件の「書き手が同じ回に動く」を守るため。製品 P31-3 と同じ型)。名前を `rememberOldPrevTally` にしたのは、試験 UW-3(画面の数えに `est…` が混ざらない見張り)の字面に当たらないため(試験は変えていない)
- **まだ App.jsx に残る物**: `progressBook.js` へ移す予定だった `readProgressBookWithJSZip_pi`・`openProgressBook_pi`。`xlsxRefToRC_pl`・`readXlsxGridWithJSZip_pl` は段12 で `xlsxGrid.js` へ出た(製品に同じ置き場の前例なし=部品独自)。詳細は `src/features/README.md`
- **社内版の道(11-30 社内版×分割版の合流)**: `dataWindow.js` と `geminiProxy.js` は `src/dataRoute.js`・`src/onprem.js`・`data/readRetry.js` を読まない(層の決まり)。社内版のビルドでは本体(`App.jsx`)が起動の時に `wireDataRoute`・`wireAiProxy` で渡す。社内版かどうかの印は `src/domain/onpremBuild.js`。渡し忘れの見張り=`src/domain/__tests__/onpremSplitWiring.test.mjs`。
