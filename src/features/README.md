# src/features

- 問い: App.jsx から切り出した画面(1つの機能=1つのフォルダ)は、どこにあるか?
- 入口: `analytics/`(分析の外側・年間目標のブリーフ)・`history/`(完了履歴・成績表)・`lots/`(検査リスト・ロットの札)・`modelgroup/`(型式グループ)・`progress/`(日別ガント・シフト引き継ぎ)・`settings/`(勤務時間・品目マスタ)・`templates/`(テンプレート一覧・測定の上書き)・`video/`(動画から参考写真)・`workorder/`(作業指図の見直し)。各フォルダの `README.md` に、入口・移した段・止めた物がある
- 入れる物: props(呼ぶ側の App が渡す値と保存の関数)だけ。Firestore を直接読まない・書かない(窓口は `src/platform/dataWindow.js`)
- 読んでよい相手: `src/ui`・`src/platform`・`src/domain`・`src` 直下の部品ファイル・npm のパッケージ(`src/App.jsx` と他の機能フォルダは読まない=循環を作らない)
- 確かめ方: `npm test`・`node scripts/verify-move-proof.mjs`・`node scripts/verify-import-cycles.mjs`
- 作業の記録: `docs/決定ログ.md`(段ごと)

## まだ App.jsx に残る物(11-27 段8〜11 の後・理由つき)
設計 §4.3 の止める条件で止めたもの。コードは変えていない。行数: 段7 の終わり 28,935 行 → 段8〜10 の後 27,391 行(−1,544)。分割前は 37,873 行。
| 物 | 行 | 止めた理由 | 次の手 |
|---|---|---|---|
| `WorkExecutionModal`(作業画面) | 6,771 | 製品でも App.jsx に残る(割るのは別の設計) | 別設計 |
| `AnalysisView` | 2,363(16.6 万字) | 1 宣言で 2 万字超 → 大きさの台帳 `bigChars` へ足す必要。台帳への書き足しは自動の安全装置に止められた | 清水さんの判断(台帳へ足してよいか) |
| `AuditBackupPanel` | 285(2.2 万字) | 同上(2 万字を 2,603 字超える) | 同上 |
| `TemplateEditor`・`TemplatesView`・`MeasurementSettingsView`・`ProgressOverviewView` | 1,276・966・694・860 | 製品でも App.jsx に残る・SAP 仕分けの配線が TemplatesView の中 | 別設計 |
| `ImprovementCardsPanel`・`ProcessAnalysisView` | 569・379 | `improvementCapOk`・`EmptyDataHint`(部品だけの小さな関数)に依存。製品に同じ名前の置き場が無い | 置き場の決め(人) |
| `ProcessInsightsTab` | 741 | `calculateStats`(製品は別の書き方で domain/achieveStd.js に居る=移動でなく書き直し) | 置き場の決め(人) |
| `KpiDetailView`・`readProgressBookWithJSZip_pi`・`openProgressBook_pi` | 286・98・18 | `xlsxRefToRC_pl`・`readXlsxGridWithJSZip_pl`(製品は別名 `_pi` で別の置き場) | 置き場の決め(人) |
| `LotCard`・`CompletedListView` | 438・266 | `ItemMasterContext`(部品だけの createContext) | 置き場の決め(人) |
| `NoteModal`・`AnnouncementModal` | 156・298 | `resizeImage`(部品だけの画像の上限の仕組み一式が要る) | 置き場の決め(人) |
| `QualityStandardsPanel` | 859 | `getBase64`(部品だけ・製品に前例が無い) | 置き場の決め(人) |
| `WorkStandardsLibraryModal`・`WorkStandardEditModal` | 119・110 | 部品では使われていない死んだ宣言(消すのは分割ではない=別票) | 別票(消すか決める) |
| 本体 `App` | 約 5,700 | 製品でも残る | 別設計 |
