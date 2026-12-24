// 目的: ロットの担当を決める前に「いま誰の担当か・誰が作業中か・もう届いているか」を見せるための決まり
// 入力: lot(ロット)・workers(作業者の一覧)・nextWorkerId(これから担当になる人)
// 出力: 窓に出す内容、担当を決めた時の置き場所
// 呼ぶ人: 作業の割り当ての窓(LotAssignmentModal)
// 触る外の物: なし(純関数)
// 確かめ方: node --test src/domain/__tests__/lotTakeover.test.mjs

const RUNNING = ['processing', 'reworking'];

export const lotTakeoverInfo = (lot, workers, nextWorkerId = null) => {
  const list = Array.isArray(workers) ? workers : [];
  const nameOf = (id) => list.find((w) => w && w.id === id)?.name || '';
  const ownerId = lot?.workerId || null;
  const ownerName = nameOf(ownerId);
  const nextName = nameOf(nextWorkerId);
  const names = [];
  for (const t of Object.values(lot?.tasks || {})) {
    if (!t || !RUNNING.includes(t.status)) continue;
    const n = nameOf(t.workerId) || String(t.workerName || '').trim() || ownerName;
    if (n && !names.includes(n)) names.push(n);
  }
  return {
    ownerName,
    workingNames: names,
    changesOwner: !!(ownerName && nextWorkerId && ownerId !== nextWorkerId),
    othersWorking: names.filter((n) => n !== nextName),
    notArrived: lot?.location === 'arrival',
  };
};

/** 担当だけ決めた時の置き場所。入荷待ちは入荷待ちのまま(作業を始めた時・エリアを決めた時に作業予定へ移す)。 */
export const locationAfterAssign = (lot) =>
  (lot?.location === 'completed' || lot?.location === 'arrival') ? lot.location : 'planned';
