// 目的: 「成長・テンプレ → 作業者の見習いの切り替え」 作業者の見習い印を確認してから付け外しする
// 入力: 作業者・設定の保存の関数
// 出力: 見習い印を付け外しした設定の保存
// 呼ぶ人: src/App.jsx(成長画面・テンプレ画面)
// 触る外の物: 確認の窓 window.confirm を出す(保存は渡された関数が行う)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


 // 🎓 教育中フラグの入切 (2026-08-08)。
 //   ⚠これは「人の判断」なので端末ローカルに置かない。workers doc(共有)に書くことで
 //     どの端末から見ても同じ札が出て、その人の記録が「ものさし」から外れる。
 //   ⚠卒業は trainee キーを消すのではなく **false を書く**。
 //     merge:true では「送らなかったキー」が残るため、消すやり方だと次の同期で教育中に戻る。
 const toggleWorkerTrainee = (w, { saveData, byName = '', onGraduated = null } = {}) => {
   if (!w || !saveData) return;
   const now = Date.now();
   if (w.trainee === true) {
     if (!window.confirm(`「${w.name}」さんを🎓教育中から卒業させます。\n\n・これから記録する作業時間は、みんなと同じ「ものさし」(標準時間・スキル比較・改善効果)に入ります。\n・今までの🎓が付いた記録はそのまま残ります(過去の集計は変わりません)。\n\nよろしいですか？`)) return;
     saveData('workers', w.id, { trainee: false, graduatedAt: now, graduatedBy: byName || '' });
     // 🏅卒業の瞬間だけサインオフ(横で見た先輩+ロットを1タップで残す)を開く。教育中にする側では呼ばない
     if (onGraduated) onGraduated(w);
   } else {
     if (!window.confirm(`「${w.name}」さんを🎓教育中にします。\n\nこれから記録する作業時間は「ものさし」から外れます。\n(実際にかかった人件費・必要人数・月次レポートには今までどおり入ります)\n\nよろしいですか？`)) return;
     saveData('workers', w.id, { trainee: true, traineeSince: now });
   }
 };

export { toggleWorkerTrainee };
