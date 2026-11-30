# src/features/templates

- 問い: テンプレート管理の一覧と、品目ごとの測定の上書きの画面は、どこにあるか?
- 入口: `MeasurementOverridesPanel.jsx`(247行: MeasurementOverridesPanel)・`TemplateListSection.jsx`(223行: TemplateListSection)
- 入れる物→出る物: props(呼ぶ側の App が渡す値と保存の関数)→ 画面・書き出したファイル。Firestore を直接読まない・書かない(読み書きは渡された関数か、`src/platform/dataWindow.js` の窓口を通す)
- 読んでよい相手: `src/ui`・`src/platform`・`src/domain`・`src` 直下の部品・npm(react・lucide-react)。本体 App と他の機能フォルダは読まない(許す組は `scripts/verify-import-direction.mjs` の表だけ)
- 確かめ方: `npm test`・`node scripts/verify-move-proof.mjs --only <ファイル>`・エミュレータの画面比べ(`docs/画面比べの台_部品.md`)
- 移した段: 段9。本文は gen-move-decls の移動だけ(1 文字も変えていない・証明は scripts/move-manifest.json と verify-move-proof)
- **まだ App.jsx に残る物(止めた理由)**:
  - `TemplatesView`・`TemplateEditor` は動かさない(製品でも残す・SAP 仕分けの枝が中を触る)
  - `QualityStandardsPanel`(→`getBase64`=部品だけの小さな関数・製品に前例が無い)
