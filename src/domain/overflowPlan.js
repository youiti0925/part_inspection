// 目的: 「必要な直工時間が人数・稼働時間を超えるかの計算 → 超過・残業のべ時間・必要土曜日数」
// 入力: reqH(必要な直工時間 h)・headcount・factor(間接込み係数)・hoursPerWeek・hoursPerDay・daysPerWeek・maxOtPerDay
// 出力: { over, excessH, otClockH, otPerPersonH, otMaxedClockH, satDays … }
// 呼ぶ人: src/App.jsx(ProgressOverviewView の稼働率の前提)・今後 features/progress の月次レポート
// 触る外の物: なし(純粋な計算だけ・Firestore もネットも触らない)
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析 → 月次レポート と 全体進捗 の前後比較(scripts/shot-progress-k9.mjs)。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// 通常勤務(実効直工キャパ)を超える負荷を、残業(のべ時間/人)と土曜出勤(日数)でこなす計画を算出する。
//   reqH        = その期間に必要な直工時間(h)  (= 予定/実績 totalSec / 3600)
//   headcount   = 在籍(有効)人数
//   factor      = 間接込み係数 (実効キャパは名目を factor で割り引く)
//   maxOtPerDay = 1人1日の最大残業時間(h)
// 戻り値: over=超過しているか, excessH=超過した直工時間, otClockH=残業のべ実時間(間接込み係数を戻した実拘束時間),
//        otPerPersonH=1人あたり残業時間, otMaxedClockH=残業を上限まで使ったときののべ実時間, satDays=必要土曜出勤日数
const overflowPlan = (reqH, headcount, factor, hoursPerWeek, hoursPerDay, daysPerWeek, maxOtPerDay) => {
  const f = Math.max(1, factor || 1);
  const regularCapH = headcount * hoursPerWeek / f;
  if (reqH <= regularCapH + 1e-6) return { over:false, excessH:0, otClockH:0, otPerPersonH:0, otMaxedClockH:0, satDays:0 };
  const excessH = reqH - regularCapH;
  const otDirectMaxWeek = headcount * (maxOtPerDay||0) * daysPerWeek / f;
  const otDirectUsed = Math.min(excessH, otDirectMaxWeek);
  const otClockH = otDirectUsed * f;
  const remainingH = excessH - otDirectMaxWeek;
  let satDays = 0;
  if (remainingH > 1e-6) { const satCapPerDay = headcount * hoursPerDay / f; satDays = satCapPerDay>0 ? Math.ceil(remainingH / satCapPerDay) : 0; }
  return { over:true, excessH, otClockH, otPerPersonH: headcount? otClockH/headcount : 0, otMaxedClockH: otDirectMaxWeek*f, satDays };
};

export { overflowPlan };
