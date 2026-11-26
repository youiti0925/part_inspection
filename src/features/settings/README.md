# src/features/settings

- 問い: 勤務時間の設定・品目マスタの画面は、どこにあるか?
- 入口: `ItemMasterPanel.jsx`(283行: ItemMasterPanel)・`WorkScheduleSettingsPanel.jsx`(190行: formatHoursMinutes・WorkScheduleSettingsPanel)
- 入れる物→出る物: props(呼ぶ側の App が渡す値と保存の関数)→ 画面・書き出したファイル。Firestore を直接読まない・書かない(読み書きは渡された関数か、`src/platform/dataWindow.js` の窓口を通す)
- 読んでよい相手: `src/ui`・`src/platform`・`src/domain`・`src` 直下の部品・npm(react・lucide-react)。本体 App と他の機能フォルダは読まない(許す組は `scripts/verify-import-direction.mjs` の表だけ)
- 確かめ方: `npm test`・`node scripts/verify-move-proof.mjs --only <ファイル>`・エミュレータの画面比べ(`docs/画面比べの台_部品.md`)
- 移した段: 段6・段9。本文は gen-move-decls の移動だけ(1 文字も変えていない・証明は scripts/move-manifest.json と verify-move-proof)
- **まだ App.jsx に残る物(止めた理由)**:
  - `TemplatesView`・`MeasurementSettingsView`・`TemplateEditor` は動かさない(製品でも App.jsx に残っている・SAP 仕分けの配線が TemplatesView の中に在る)
