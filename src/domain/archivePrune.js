// 目的: 「過去の控えから1件外す・戻す」 消したロットが過去の控えに残って画面に居座るのを防ぐ(手元の写しだけ・サーバーは触らない)
// 入力: 関数の引数: dropFromArchive(rows, id) / restoreToArchive(rows, removed) / dropFromArchiveRef(ref, id, onChange) / restoreToArchiveRef(ref, removed, onChange) / withTombArchiveDrop(Q, onLot) / bindArchiveSetter(setRows) / dropArchiveLot(id) / restoreArchiveLot(id)
// 出力: 外へ出す物(8個): dropFromArchive, restoreToArchive, dropFromArchiveRef, restoreToArchiveRef, withTombArchiveDrop, bindArchiveSetter, dropArchiveLot, restoreArchiveLot
// 呼ぶ人: src/App.jsx(deleteData)
// 触る外の物: なし(渡された ref・setRows を書き換えるだけ・サーバーには触らない)
// 確かめ方: node --test src/domain/__tests__/archivePrune.test.mjs
// ============================================================================
// 🪦 過去の控え(lotsArchive)は「過去が要る画面を開いた時に1回だけ読む」物で、購読ではない。
//   一覧はその控えと生きた購読を id で合わせて作る(後勝ち)ので、消したロットが控えにも居ると、
//   購読から外れても控えの方が残り、開き直すまで画面に居座る。→ 消す時に手元の控えからも外す。
// ⚠サーバーの記録は触らない・データの形は変えない・読み書きも増やさない。

/** 控えから id の行を外す。無ければ **同じ配列をそのまま** 返す({rows, removed:null})。ある時は {rows:新しい配列, removed:{row,index}}。 */
export const dropFromArchive = (rows, id) => {
  const list = Array.isArray(rows) ? rows : [];
  const index = list.findIndex((r) => r && String(r.id) === String(id));
  if (index < 0) return { rows, removed: null };
  return { rows: list.slice(0, index).concat(list.slice(index + 1)), removed: { row: list[index], index } };
};

/** dropFromArchive で外した物を元の位置へ戻す。removed が無い・既に居る時は **同じ配列をそのまま** 返す。 */
export const restoreToArchive = (rows, removed) => {
  if (!removed || !removed.row) return rows;
  const list = Array.isArray(rows) ? rows : [];
  if (list.some((r) => r && String(r.id) === String(removed.row.id))) return rows;
  const at = Math.max(0, Math.min(removed.index | 0, list.length));
  return list.slice(0, at).concat([removed.row], list.slice(at));
};

/** 参照(ref.current が配列)から外す版。外した時だけ onChange()(画面の組み直し)を呼び、外した行を返す(無ければ null)。 */
export const dropFromArchiveRef = (ref, id, onChange) => {
  const r = dropFromArchive(ref.current, id);
  if (!r.removed) return null;
  ref.current = r.rows;
  if (onChange) onChange();
  return r.removed;
};

/** dropFromArchiveRef で外した物を戻す(removed が null なら何もしない)。 */
export const restoreToArchiveRef = (ref, removed, onChange) => {
  if (!removed) return;
  const next = restoreToArchive(ref.current, removed);
  if (next === ref.current) return;
  ref.current = next;
  if (onChange) onChange();
};

/** 読み係の窓口 Q を包む: 墓標1件ごとに呼ばれる refreshDocFromServer(ロット)の前に onLot(id) を呼ぶ=他の端末で消えた物を過去の控えからも外す。他の動きは Q のまま。 */
export const withTombArchiveDrop = (Q, onLot) => ({
  ...Q,
  refreshDocFromServer: (ns, col, id, ...rest) => {
    if (col === 'lots') { try { onLot(String(id)); } catch { /* 控えの掃除に失敗しても読み直しは続ける */ } }
    return Q.refreshDocFromServer(ns, col, id, ...rest);
  },
});

// 🔌 画面の持ち主(useAppCoreState)が setLotsArchive を預け、消す処理・墓標の購読が id だけで呼ぶ口。
//   ⚠画面は1つ。預けていない時(試験・別画面)は何もしない。外した行は預け側が id ごとに覚えて restore で戻す。
let bound = null;
export const bindArchiveSetter = (setRows) => {
  const held = {};
  const me = {
    drop: (id) => setRows((rows) => { const r = dropFromArchive(rows, id); if (r.removed) held[String(id)] = r.removed; return r.rows; }),
    restore: (id) => { const removed = held[String(id)]; delete held[String(id)]; if (removed) setRows((rows) => restoreToArchive(rows, removed)); },
  };
  bound = me;
  return () => { if (bound === me) bound = null; };
};
export const dropArchiveLot = (id) => { if (bound) bound.drop(id); };
export const restoreArchiveLot = (id) => { if (bound) bound.restore(id); };
