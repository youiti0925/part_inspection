// 目的: 「裏方(画面なし) → 完了ロットの保存の関所」 完了した列のロットに、作業画面の保存が「作業中/一時停止」と時計を書き戻さないようにする。
// 入力: 今のロット(location だけを見る)と、保存しようとしている payload。
// 出力: 完了列のロットへの完了以外の保存なら status/workStartTime/lastPausedAt/totalWorkTime を外した写し。それ以外は payload そのまま。
// 呼ぶ人: 作業画面の保存の入口。
// 触る外の物: 無し(純関数)。
// 確かめ方: node --test src/domain/__tests__/doneLotGuard.test.mjs
// 経緯(2026-12-09): 別の端末で開きっぱなしの作業画面が完了ロットへ status:'processing' を書き、本日実績が27時間などになった。
// 決まり: completedAt は判定に使わない(完了列から戻したロットにも残り得る)。
export const guardDoneLot = (lot, payload) => {
  if (!lot || lot.location !== 'completed' || !payload) return payload;
  if (payload.status === 'completed') return payload; // 完了の確定
  if (payload.location !== undefined && payload.location !== 'completed') return payload; // 完了列から出す(完了を戻す)
  const { status: _status, workStartTime: _start, lastPausedAt: _paused, totalWorkTime: _total, ...rest } = payload;
  return rest;
};
