// 目的: 「作業画面・履歴 → ロット1回の工程のタスクの鍵」 lotOnce 工程(準備・片付け等)の回ごとのタスクの鍵の見つけ方
// 入力: tasks(鍵→記録の表)と step
// 出力: 回ごとの鍵の並び・回数・鍵の正規表現
// 呼ぶ人: src/App.jsx(進み・作業画面・履歴・書き出しほか 18 か所)
// 触る外の物: なし
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// === ロット1回(段取り)工程 ===
// step.lotOnce === true の工程は「台数分」ではなく「実施回数分」のタスクを持つ (準備・片付け等)。
// タスクキー: `${step.id}-lot-${k}` (k=0,1,2..)。5台ずつ持ち込み等で準備が複数回発生したら「＋もう1回」で回を追加。
// 目標時間(step.targetTime/較正値)は「1回あたり」の意味になる。
const LOT_ONCE_RE = /^(.+)-lot-(\d+)$/;

const lotOnceKeysOf = (tasks, step) => Object.keys(tasks || {})
  .filter(k => k.startsWith(`${step?.id}-lot-`))
  .sort((a, b) => parseInt(a.slice(a.lastIndexOf('-') + 1)) - parseInt(b.slice(b.lastIndexOf('-') + 1)));

const lotOnceCountOf = (tasks, step) => Math.max(1, lotOnceKeysOf(tasks, step).length); // 表示/分母用 (最低1回)

export { LOT_ONCE_RE, lotOnceKeysOf, lotOnceCountOf };
