# src/features

- 問い: App.jsx から切り出した画面(1つの機能=1つのフォルダ)は、どこにあるか?
- 入口: 今は空(11-26 段2・部品の分割の準備)。段5〜9 で `history/`・`lots/`・`notes/`・`workstd/`・`modelgroup/`・`settings/`・`video/`・`progress/`・`workorder/`・`analytics/`・`templates/` が入る(置き場は製品と同じ名前。`docs/設計_部品検査の分割_1126.md` §1.3・§2)
- 入れる物: props(呼ぶ側の App が渡す値と保存の関数)だけ。Firestore を直接読まない・書かない
- 読んでよい相手: `src/ui`・`src/platform`・`src/domain`・`src` 直下の部品ファイル・npm のパッケージ(`src/App.jsx` と他の機能フォルダは読まない=循環を作らない)
- 確かめ方: `npm test`・`node scripts/verify-move-proof.mjs`・`node scripts/verify-import-cycles.mjs`
