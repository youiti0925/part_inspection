// 目的: 「裏方(画面なし) → 作業の経過時間と工程の目標秒」 作業の経過秒の計算・経過の表示文字・ロットの工程の目標秒を引く関数
// 入力: task・lot・step ほか
// 出力: 秒・表示の文字
// 呼ぶ人: src/App.jsx・src/features/lots/ のロットカード・一覧
// 触る外の物: 何も触らない(純関数)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { isWorkdayYmd } from './factoryCalendar.js';
import { getEffectiveTargetTime } from './measureWindow.js';
import { DEFAULT_WORK_SCHEDULE, timeStrToMinutes } from './workHours.js';

// 2つのタイムスタンプ間の「勤務時間内」だけの経過時間を秒で返す。
// 会社外時間 (夜間/休憩中/土日) はカウントしない。
//   schedule.daysPerWeek <= 5 の場合は土日除外
//   includeOvertime=true で残業時間 (19:15まで) も含める
const computeElapsedWorkSeconds = (startMs, endMs, schedule, includeOvertime = true) => {
  if (!startMs || !endMs || endMs <= startMs) return 0;
  const sch = { ...DEFAULT_WORK_SCHEDULE, ...(schedule || {}) };
  const dayStartMin = timeStrToMinutes(sch.dayStart);
  // 残業込みなら overtimeEnd まで、定時のみなら dayEnd まで
  const dayEndMin = (includeOvertime && sch.overtimeEnd) ? timeStrToMinutes(sch.overtimeEnd) : timeStrToMinutes(sch.dayEnd);
  const breaks = (sch.breaks || []).map(b => ({ start: timeStrToMinutes(b.start), end: timeStrToMinutes(b.end) }));
  const excludeWeekend = (sch.daysPerWeek || 5) <= 5;

  let totalSec = 0;
  // 日付ループ
  const startDate = new Date(startMs);
  const endDate = new Date(endMs);
  const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const lastDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());

  // 🚨 工場の暦(祝日・全社休業・休日出勤)。schedule に載っていれば効く。
  //   登録が空なら「土日だけ休み」= 今までと1ミリも同じ答え。
  //   ⚠ 週の形(何曜日に働くか)の持ち主は勤務表(daysPerWeek)のまま。暦は登録した日だけを上書きする。
  const factoryCalendar = sch.factoryCalendar || null;
  const baseWorkdays = excludeWeekend ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
  const calWithBase = { ...(factoryCalendar || {}), workdays: baseWorkdays };
  const pad2 = (n) => String(n).padStart(2, '0');
  const isFactoryOpen = (day) => isWorkdayYmd(`${day.getFullYear()}-${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`, calWithBase);

  while (cursor.getTime() <= lastDay.getTime()) {
    if (!isFactoryOpen(cursor)) {
      cursor.setDate(cursor.getDate() + 1);
      continue;
    }
    // この日の勤務時間レンジ (ms)
    const dayWorkStart = new Date(cursor); dayWorkStart.setHours(0, dayStartMin, 0, 0);
    const dayWorkEnd = new Date(cursor); dayWorkEnd.setHours(0, dayEndMin, 0, 0);
    // 計測範囲との重なり
    const overlapStart = Math.max(startMs, dayWorkStart.getTime());
    const overlapEnd = Math.min(endMs, dayWorkEnd.getTime());
    if (overlapEnd > overlapStart) {
      let overlapMs = overlapEnd - overlapStart;
      // 重なった範囲内の休憩を差し引く
      for (const b of breaks) {
        const breakStart = new Date(cursor); breakStart.setHours(0, b.start, 0, 0);
        const breakEnd = new Date(cursor); breakEnd.setHours(0, b.end, 0, 0);
        const bOverlap = Math.max(0, Math.min(overlapEnd, breakEnd.getTime()) - Math.max(overlapStart, breakStart.getTime()));
        overlapMs -= bOverlap;
      }
      totalSec += Math.max(0, overlapMs) / 1000;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return Math.floor(totalSec);
};

// 停止理由の経過時間を勤務時間内ベースで HH:MM 形式に整形 (m分 or HhMm)
const formatWorkElapsed = (startMs, schedule) => {
  if (!startMs) return '';
  const sec = computeElapsedWorkSeconds(startMs, Date.now(), schedule);
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}分`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}h${m}m` : `${h}h`;
};

// 予定(残): 未着手分 + 進行中の残り見込み
// 実績(済): 「本日」完了した分 + 進行中の経過時間
//   完了ロットは completedAt(無ければ updatedAt)が今日のものだけを実績に数える。
//   全期間の完了を積むと、予定が空の作業者でも昔の完了分が実績に出続けて
//   「予定なしなのに実績だけ数字」になる(=ユーザー指摘)。当日分に限定して整合させる。
const targetSecOfStep = (lot) => (step) => getEffectiveTargetTime(step, lot?.model, null, null);

export { formatWorkElapsed, targetSecOfStep };
