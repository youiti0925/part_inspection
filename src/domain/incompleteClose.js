// 目的: 「未完了のまま完了」にした工程を、履歴で見えるようにする・検査リストへ戻す時に「まだ」へ戻す決まり
// 入力: lot(完了したロット)
// 出力: 未完了で閉じた工程の数・理由・責任者 / 復帰の時に保存する工程の差分
// 呼ぶ人: 完了履歴(HistoryView)
// 触る外の物: なし(純関数)
// 確かめ方: node --test src/domain/__tests__/incompleteClose.test.mjs

/** 作業画面の「未完了のまま完了」で閉じた工程だけ(ふつうの該当なしは含めない)。責任者(skipBy)が目印。 */
export const isClosedIncomplete = (t) => !!(t && t.status === 'skipped' && t.skipBy && t.skipReason);

export const incompleteCloseInfo = (lot) => {
  const keys = Object.entries(lot?.tasks || {}).filter(([, t]) => isClosedIncomplete(t)).map(([k]) => k);
  const first = keys.length ? lot.tasks[keys[0]] : null;
  return {
    count: keys.length,
    keys,
    reason: lot?.incompleteReason || first?.skipReason || '',
    by: lot?.incompleteResponsible || first?.skipBy || '',
  };
};

/**
 * 復帰の時に送る工程の差分。まだ直していないNGはNG、時間の記録があれば「一時停止」(続きから測れる)、無ければ「未着手」。
 * かけた時間・修正の記録は1つも消さない。
 */
export const reopenIncompleteTasks = (lot) => {
  const out = {};
  for (const k of incompleteCloseInfo(lot).keys) {
    const t = lot.tasks[k];
    const had = (Number(t.duration) || 0) > 0;
    const ng = !!t.ngReason && !(t.reworks || []).length;
    out[k] = { ...t, status: ng ? 'ng' : had ? 'paused' : 'waiting', startTime: null, endTime: null, skipReason: null, skipBy: null, skipAt: null };
  }
  return out;
};
