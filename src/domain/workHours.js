// 目的: 「勤務時間の計算 → 定時・残業・休憩から 1日の実働時間(分)を出す純粋な計算」 既定の勤務スケジュール・時刻文字の分への変換・休憩との重なり
// 入力: schedule(勤務スケジュール・省略可)・時刻の文字 "HH:MM"・2つの区間
// 出力: computeWorkHours = { regularMinutes, overtimeMinutes, totalMinutes, regularHours, overtimeHours, totalHours }・DEFAULT_WORK_SCHEDULE・timeStrToMinutes・overlapMinutes
// 呼ぶ人: src/App.jsx(作業画面・進捗・月次レポート・ガントなど)・今後 features/progress の月次レポート
// 触る外の物: なし(純粋な計算だけ・Firestore もネットも触らない)
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析 → 月次レポート と 全体進捗 の前後比較(scripts/shot-progress-k9.mjs)。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// === 勤務時間マスタ ===
// ユーザ会社の実態に合わせたデフォルト勤務スケジュール:
//  - 8:30 始業 → 10:00 (休憩 10分) → 12:00 (休憩 45分) → 15:00 (休憩 15分) → 17:00 定時
//  - 17:00 → 17:15 (休憩 15分) → 17:15 → 19:15 残業終わり
// 実働: 8:30〜17:00 = 8.5h - 休憩 1.166h = 7.333h (定時)
//       残業 17:15〜19:15 = 2h → 合計 9.333h (残業込み)
const DEFAULT_WORK_SCHEDULE = {
  dayStart: '08:30',
  dayEnd: '17:00',           // 定時終わり
  overtimeStart: '17:15',    // 残業開始 (定時終わり後の休憩明け)
  overtimeEnd: '19:15',      // 残業終わり (=2時間残業を想定)
  breaks: [
    { start: '10:00', end: '10:10', name: '10時休憩' },
    { start: '12:00', end: '12:45', name: '昼休憩' },
    { start: '15:00', end: '15:15', name: '15時休憩' },
    { start: '17:00', end: '17:15', name: '残業前休憩' },
  ],
  daysPerWeek: 5,
  daysPerMonth: 20,
  includeOvertimeInCapacity: false, // 負荷計算に残業時間を含めるか (デフォルトは定時のみ)
};

// "HH:MM" を当日 0:00 からの分数に変換
const timeStrToMinutes = (str) => {
  if (!str || typeof str !== 'string') return 0;
  const [h, m] = str.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return 0;
  return h * 60 + m;
};

// 区間 [aStart, aEnd] と [bStart, bEnd] の重なり (分) を返す
const overlapMinutes = (aStart, aEnd, bStart, bEnd) => {
  const s = Math.max(aStart, bStart);
  const e = Math.min(aEnd, bEnd);
  return Math.max(0, e - s);
};

// 勤務スケジュールから「1 日の実働時間」を計算 (分単位)
// 戻り値: { regularMinutes, overtimeMinutes, totalMinutes, regularHours, overtimeHours, totalHours }
const computeWorkHours = (schedule) => {
  const sch = { ...DEFAULT_WORK_SCHEDULE, ...(schedule || {}) };
  const dayStart = timeStrToMinutes(sch.dayStart);
  const dayEnd = timeStrToMinutes(sch.dayEnd);
  const overtimeStart = timeStrToMinutes(sch.overtimeStart);
  const overtimeEnd = timeStrToMinutes(sch.overtimeEnd);
  const breaks = (sch.breaks || []).map(b => ({ start: timeStrToMinutes(b.start), end: timeStrToMinutes(b.end) }));

  // 定時内の実働: dayStart 〜 dayEnd の総時間から、その期間と重なる休憩を引く
  const regularSpan = Math.max(0, dayEnd - dayStart);
  const regularBreakMin = breaks.reduce((acc, b) => acc + overlapMinutes(b.start, b.end, dayStart, dayEnd), 0);
  const regularMinutes = Math.max(0, regularSpan - regularBreakMin);

  // 残業時間の実働: overtimeStart 〜 overtimeEnd の総時間から、その期間と重なる休憩を引く
  let overtimeMinutes = 0;
  if (overtimeEnd > overtimeStart) {
    const overtimeSpan = overtimeEnd - overtimeStart;
    const overtimeBreakMin = breaks.reduce((acc, b) => acc + overlapMinutes(b.start, b.end, overtimeStart, overtimeEnd), 0);
    overtimeMinutes = Math.max(0, overtimeSpan - overtimeBreakMin);
  }

  const totalMinutes = regularMinutes + overtimeMinutes;
  return {
    regularMinutes,
    overtimeMinutes,
    totalMinutes,
    regularHours: regularMinutes / 60,
    overtimeHours: overtimeMinutes / 60,
    totalHours: totalMinutes / 60,
  };
};

export { DEFAULT_WORK_SCHEDULE, timeStrToMinutes, computeWorkHours };
