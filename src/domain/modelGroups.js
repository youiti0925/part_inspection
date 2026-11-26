// 目的: 「作業画面・分析・設定 → 型式グループ」 設定から型式グループの一覧を取り出す
// 入力: settings
// 出力: 型式グループの配列(無ければ空)
// 呼ぶ人: src/App.jsx(分析・成長・達成率・作業画面など 17 か所)
// 触る外の物: なし(純粋な計算)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// === 品目グループ: 同じ製品・工程の品目コードを束ねてデータを共有する =========================
// settings.modelGroups = [{ id, name, models: ['RWA/E/H-200L','RWA/E/H-200R', ...] }]
//   ・製品が同じで品目コード(サイズ・L/R)が違うものをグループ化 → 作業順・目標時間のデータを合算。
//   ・名前が変わってもグループに入れれば引き継ぐ。1品目コードは1グループまで。
const modelGroupsOf = (settings) => (settings && Array.isArray(settings.modelGroups)) ? settings.modelGroups : [];

export { modelGroupsOf };
