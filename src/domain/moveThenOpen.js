// 目的: 「作業画面 → 掛け持ち案内の移る」 担当なしのロットを自分の担当にして移る時、サーバの返事を待たず手元に映ったら移る(最終検査 moveThenOpen の横展開)。
// 入力: fillWorkerThenSwitch({ ids(担当が空のロット), workerId, save(saveData), lotById, open })
// 出力: open() を1回だけ呼ぶ。保存の失敗は saveData が自分で画面に出し、今まで通り移る。
// 呼ぶ人: src/App.jsx の作業画面の switchToLot
// 触る外の物: タイマーだけ
// 確かめ方: node --test src/domain/__tests__/moveThenOpen.test.mjs

export const REFLECT_STEP_MS = 16;
// 手元に反映されない時(購読をわざと外している間など)に待つ上限。過ぎたら開く。
export const REFLECT_MAX_MS = 3000;
// 引き継ぎ・保存の失敗(今まで通り)で、購読の反映を待つ間。
export const AFTER_ACK_MS = 100;

export const moveThenOpen = async ({ handover, save, isReflected, open, onFail, setT = setTimeout }) => {
  let opened = false;
  const openOnce = () => { if (!opened) { opened = true; open(); } };
  const openLater = () => { setT(openOnce, AFTER_ACK_MS); };
  let failed = false;
  try {
    // 引き継ぎ(担当の名前を書き換える)は、書き換わる前の tasks で画面が始まらないように、今まで通り返事まで待つ。
    // 引き継ぎでない時は、端末の送信の列に入った時点で返してもらう(使えない端末では saveData が今まで通り待つ)。
    // 社内版(PocketBase)は端末の送信待ちの箱に入れて手元に映した時点で返る(この指定は使わない)。
    await save(handover ? undefined : { releaseOnEnqueue: true, onAck: openLater });
  } catch (e) {
    failed = true;
    onFail(e);
  }
  if (handover || failed) { openLater(); return; }
  // 作業画面は開いた瞬間のエリア(mapZoneId)で担当を決めるので、手元の一覧に移動が映ってから開く。
  let waited = 0;
  const tick = () => {
    if (opened) return;
    if (isReflected() || waited >= REFLECT_MAX_MS) { openOnce(); return; }
    waited += REFLECT_STEP_MS;
    setT(tick, REFLECT_STEP_MS);
  };
  tick();
};

// 🚶 担当なしのロット(移る先・離れる元)を自分の担当にしてから移る。
//   2026-09-27: 離れるロットが担当なしのままだと、移った先の「測定中の元のロット ↩ 戻る」の帯が「自分の物」と分からず出なかった(部品の写しで実測)。
//   ⚠書くのは担当が空の所だけ(他の人の担当は書き換えない)。作業時間の保存(閉じるのと同じ保存)は呼ぶ側が先に済ませる。
export const fillWorkerThenSwitch = async ({ ids, workerId, save, lotById, open, setT }) => {
  if (!ids.length) { open(); return; }
  await moveThenOpen({
    handover: false,
    save: (o) => { Promise.all(ids.map((id) => save('lots', id, { workerId }).catch(() => { /* saveData が画面へ出す */ }))).then(o.onAck); },
    isReflected: () => ids.every((id) => lotById(id)?.workerId === workerId),
    open, onFail: () => { /* saveData が画面へ出す */ }, setT,
  });
};
