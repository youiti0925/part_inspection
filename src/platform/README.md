# src/platform

- 問い: 画面の機能ではない土台の部品(外の物=通信・端末の記憶域・読み込み時の値に触る係。純粋な計算は domain)は、どこにあるか?
- 入口: `connHealthRecorder.js`(通信の記録・11-26 製品から写し・まだ本体につないでいない)。段4 で `excelJsLoader.js`(1個目)・`jszipLoader.js`・`geminiProxy.js` ほかが入り、段8 で `dataWindow.js`(データの窓口)が入る
- 入れる物: 外に触る係と、読み込み時に値を持つ物(let の3条件・const の許す種類は `docs/置き場の決まり.md`)
- 読んでよい相手: `src/domain`・`src/data`(例外は `scripts/verify-import-direction.mjs` の表だけ)
- 確かめ方: `node scripts/verify-import-direction.mjs`・`node scripts/verify-import-cycles.mjs`
