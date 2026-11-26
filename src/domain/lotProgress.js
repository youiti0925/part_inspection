// 目的: 「裏方(画面なし) → ロットの進み具合」 ロットの進み具合(computeLotProgress)・時刻の表示(formatHHMM)・処理中か(checkLotProcessing)・未割り当てか(isUnassignedLot)
// 入力: lot ほか
// 出力: 進み具合・文字・真偽
// 呼ぶ人: src/App.jsx・src/features/lots/ のロットカード・一覧・地図
// 触る外の物: 何も触らない(純関数)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { lotOnceKeysOf } from './lotOnce.js';

// === 進捗・ETA・遅延の計算ヘルパー ===
// ロットの進捗状況を一元計算 (LotCard / ProgressOverview / 遅延アラート 共通利用)
const computeLotProgress = (lot) => {
  if (!lot || !lot.steps || lot.steps.length === 0) return null;

  let totalTasks = 0;
  let completedCount = 0;
  let totalCompletedDuration = 0;
  const tasks = lot.tasks || {};

  lot.steps.forEach((step, sIdx) => {
    if (step.lotOnce) {
      // ロット1回工程: 分母は実施回数 (最低1回)。台数では数えない。
      const keys = lotOnceKeysOf(tasks, step);
      const n = Math.max(1, keys.length);
      totalTasks += n;
      keys.forEach(k => { const t = tasks[k]; if (t && (t.status === 'completed' || t.status === 'skipped')) { completedCount++; totalCompletedDuration += (t.duration || 0); } });
      return;
    }
    totalTasks += (lot.quantity || 1);
    for (let u = 0; u < (lot.quantity || 1); u++) {
      const t = (step.id && tasks[`${step.id}-${u}`]) || tasks[`${sIdx}-${u}`];
      if (t && (t.status === 'completed' || t.status === 'skipped')) {
        completedCount++;
        totalCompletedDuration += (t.duration || 0);
      }
    }
  });

  const progressPct = totalTasks > 0 ? Math.round((completedCount / totalTasks) * 100) : 0;
  const remainingTasks = totalTasks - completedCount;

  // 平均タスク時間 (完了済みタスクから算出、なければ targetTime ベース)
  let avgTaskTime;
  if (completedCount > 0) {
    avgTaskTime = totalCompletedDuration / completedCount;
  } else {
    const targetSum = lot.steps.reduce((s, st) => s + (st.targetTime || 60), 0);
    avgTaskTime = targetSum / lot.steps.length;
  }

  // 開始時刻 (Firestore Timestamp / number / undefined どれでも対応)
  // 「予測時間の開始」は 実際に作業を開始した時刻 (workStartTime) のみを使用する。
  // 入荷時刻や登録時刻をフォールバックに使うと、まだ着手していないロットでも
  // 過去の時刻が「開始」として表示されて紛らわしいため、未開始は 0 を返す。
  const toMs = (v) => { if (!v) return 0; if (typeof v === 'number') return v; if (v.seconds) return v.seconds * 1000; if (v.toMillis) return v.toMillis(); const t = new Date(v).getTime(); return isNaN(t) ? 0 : t; };
  const startMs = toMs(lot.workStartTime);

  // 予測完了時刻 (ETA)
  const remainingSec = remainingTasks * avgTaskTime;
  const etaMs = Date.now() + remainingSec * 1000;

  // 標準予定時刻 (targetTime ベースで純粋に算出された理想完了時刻)
  // 未開始の場合は「今すぐ着手した場合の理想完了時刻」を採用する
  const standardDurationSec = lot.steps.reduce((s, st) => s + (st.lotOnce ? 0 : (st.targetTime || 60)), 0) * (lot.quantity || 1)
    + lot.steps.reduce((s, st) => s + (st.lotOnce ? (st.targetTime || 60) : 0), 0); // ロット1回工程は×1
  const standardStartMs = startMs || Date.now();
  const standardEtaMs = standardStartMs + standardDurationSec * 1000;

  // 遅延判定: ETA が標準予定より 30分以上後なら warning, 1時間以上後なら critical
  const delayMs = etaMs - standardEtaMs;
  let delayLevel = 'ontime';
  if (delayMs > 60 * 60 * 1000) delayLevel = 'critical';
  else if (delayMs > 30 * 60 * 1000) delayLevel = 'warning';
  else if (delayMs < -10 * 60 * 1000) delayLevel = 'ahead';

  // 完了済みなら ETA は完了時刻、遅延なし
  const isCompleted = lot.status === 'completed' || lot.location === 'completed';
  if (isCompleted) {
    delayLevel = 'completed';
  }

  return {
    totalTasks, completedCount, progressPct, remainingTasks,
    avgTaskTime, startMs, etaMs, standardEtaMs, delayMs, delayLevel,
    isCompleted, isProcessing: lot.status === 'processing',
  };
};

// 時刻を HH:MM 形式で
const formatHHMM = (ms) => {
  if (!ms) return '--:--';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
};

// 「作業中」判定の共通化: lot.status === 'processing' か、カスタムモードで個別タスクが processing
const checkLotProcessing = (lot) => {
  if (!lot) return false;
  if (lot.status === 'processing') return true;
  const tasks = lot.tasks || {};
  for (const k in tasks) {
    if (tasks[k] && tasks[k].status === 'processing') return true;
  }
  return false;
};

// 作業者の予定/実績/進行中の時間を集計するヘルパー
// === 未該当 / 未割当 判定 (現場マップ・作業予定・分析タブで使用) ===
// 「マップの未該当エリア」「作業予定の未割当カラム」「分析タブの未割当グループ」は
// 完全に同じロットを表示する必要がある。判定は一箇所に集約。
//
// === 「未該当」の正確な定義 (2026-05-30 修正) ===
// 含まれる条件 (どちらか満たす):
//   1) mapZoneId === 'zone_unassigned' (明示的に未該当へ移動)
//   2) mapZoneId 未設定 AND workerId 未設定 (どこにも置かれてない真の未割当)
//
// ※ 旧定義に含まれていた `!workerId && location === 'planned'` は削除した:
//    これだと「ゾーンに移動済みだが担当者未割当」のロットが未該当に居続けてしまい、
//    現場マップ未該当→他ゾーンへの移動が機能しないバグの原因だった (ユーザー指摘 2026-05-30)。
//    mapZoneId が他ゾーンに設定されていたら、もう未該当ではない。
//
// 除外:
//   - 完了 (status='completed' or location='completed')
//   - 入荷待ち (location='arrival')
//   - 他ゾーンに配置済み (mapZoneId が zone_unassigned 以外に設定されている) ← 重要
const isUnassignedLot = (l) => {
  if (!l) return false;
  if (l.status === 'completed' || l.location === 'completed') return false;
  if (l.location === 'arrival') return false;
  if (l.mapZoneId === 'zone_unassigned') return true;
  // mapZoneId が他ゾーンに設定されている = 未該当ではない (他ゾーンに表示される)
  if (l.mapZoneId) return false;
  // ゾーン未設定 (どこにも置かれていない) かつ 作業者未割当 → 真の未該当
  if (!l.workerId) return true;
  return false;
};

export { computeLotProgress, formatHHMM, checkLotProcessing, isUnassignedLot };
