// 目的: 「裏方(画面なし) → 一覧の行の使い回し」 ロットの購読の通知のたびに全部の行を作り直さず、変わった行だけ作る(最終検査 5f5f71a の横展開)。
// 入力: rowsListener(cb, map, reuse) / reuseByData(map) / reusing(社内版の保管庫へ渡す指定)
// 出力: 変わっていない行は前に作った物そのまま。⚠画面は行を直接書き換えない事が条件(次の通知にも残る)
// 呼ぶ人: src/data/provider.js の watchCollection・社内版の道も provider.js が reusing を通す
// 触る外の物: なし
// 確かめ方: node --test src/data/__tests__/reuseRows.test.mjs

export const rowsListener = (cb, map, reuse) => {
  if (!reuse) return (snap) => cb(snap.docs.map(map), snap);
  let prev = new Map();
  return (snap) => {
    // docChanges を持たない保管庫は、今まで通り全部作る。
    if (typeof snap.docChanges !== 'function') return cb(snap.docs.map(map), snap);
    // 中身が変わった行(追加・変更・サーバ時刻の確定)は Firestore が名指しする。印(metadata)だけの変化は載らない = 中身は同じ。
    const changed = new Set();
    for (const c of snap.docChanges()) changed.add(c.doc.id);
    const next = new Map();   // 今ある行だけ持つ(消えた・絞り込みから外れた行は捨てる)
    const rows = snap.docs.map((d, i, all) => {
      const row = (!changed.has(d.id) && prev.get(d.id)) || map(d, i, all);
      next.set(d.id, row);
      return row;
    });
    prev = next;
    return cb(rows, snap);
  };
};

// PocketBase の窓口には docChanges が無い。代わりに、手元の一覧は書き換える時に必ず新しい物を作る(docMerge.js は元を書き換えない・
// サーバから来た中身も新しい物)ので、中身の物が同じ = 変わっていない。消えた行は一覧に出ないので返らない。
export const reuseByData = (map) => {
  const made = new WeakMap();   // 書類の中身の物 -> { id, row }
  return (d) => {
    const data = d.data();
    const hit = made.get(data);
    if (hit && hit.id === d.id) return hit.row;
    const row = map(d);
    made.set(data, { id: d.id, row });
    return row;
  };
};

// 社内版(PocketBase)の保管庫へ渡す指定: opts.reuseRows の購読だけ、中身の物が同じ行を使い回す行の作り方にする。
const ROW = (d) => ({ ...d.data(), id: d.id });
export const reusing = (opts) => (opts && opts.reuseRows ? { ...opts, map: reuseByData(opts.map || ROW) } : opts);
