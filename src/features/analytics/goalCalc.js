// 目的: 「分析 → 年間目標・今週のブリーフの計算」 年度の区切り・目標の既定値・改善の貯金箱・実ペース換算・型式あたりの見方・週の鍵(goalAppSummary・goalPerUnitLens・goalBankOf・fiscalYearOf・goalWeekKey など)
// 入力: ロットの配列・設定・改善カード・年度や期間のオプション(どれも引数。通信も保存もしない)
// 出力: 年度・金額・週の鍵・集計の行(純関数の返り値。画面 GoalLayerView と今週のブリーフが同じ計算を使う)
// 呼ぶ人: src/App.jsx(GoalLayerView・generateWeeklyBrief・buildWeeklyBrief・本体の目標の集計)
// 触る外の物: なし(計算だけ。自動工程の判定を呼ぶ profitRanking.js を読むので domain ではなくこの機能フォルダに置く)
// 確かめ方: npm test・node scripts/verify-move-proof.mjs --only src/features/analytics/goalCalc.js
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { cardStageOf } from '../../domain/goal/effectiveGate.js';
import { toMsAny, isStatTask } from '../../domain/measureWindow.js';
import { profitRanking } from './profitRanking.js';

// ===== 📬 P136 製品 App.jsx の 🎯年間目標の部品(週次ブリーフが使う分だけ)を1文字同じで写した(2026-09-27) =====
const GOAL_SHARED_NS = 'goal-shared-v1';

const GOAL_DEFAULT_YEAR = { reductionPct: 10, moneyTargetYen: 1000000, chargePerHour: 2800 };

// 年度: 既定は12月開始〜11月終わり(設定で変更可)。年度キーは「終わる年」(例: 2025/12/1〜2026/11/30 → "2026")。
const fiscalYearOf = (nowMs, startMonth = 12) => {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const sm = Math.min(12, Math.max(1, Number(startMonth) || 12));
  const startYear = (m >= sm) ? y : y - 1;
  const startMs = new Date(startYear, sm - 1, 1).getTime();
  const endMs = new Date(startYear + 1, sm - 1, 1).getTime() - 1;
  const key = String(sm === 1 ? startYear : startYear + 1);
  const endMonth = sm === 1 ? 12 : sm - 1;
  return { key, startMs, endMs, label: `${key}年度（${startYear}/${sm}〜${sm === 1 ? startYear : startYear + 1}/${endMonth}）` };
};

// 記録データの開始時刻: 完了タスクの最古 endTime (無ければロット完了時刻)。年間換算の窓決めに使う。
const dataStartMsOf = (lots) => {
  let min = Infinity;
  (lots || []).forEach(l => {
    const lotMs = toMsAny(l.completedAt) || toMsAny(l.updatedAt);
    Object.values(l.tasks || {}).forEach(t => {
      if (!t || (t.status !== 'completed' && t.status !== 'ng')) return;
      if (!isStatTask(t)) return; // 🎓ものさしに使う記録の開始時刻なので、教育中/抜取スキップは数えない
      if ((t.duration || 0) <= 0) return;
      const ms = toMsAny(t.endTime) || lotMs;
      if (ms != null && ms > 0 && ms < min) min = ms;
    });
  });
  return isFinite(min) ? min : null;
};

// ⚠年間換算の要: 365日窓だと、データがまだ浅い時期(実測: 2026年は5月開始)に「年間◯円」が1/4等に過小化する。
//   → 直近90日(データがそれより浅ければ有る分だけ)の実測ペース×365で年換算する。登録年間台数(経営分析)があれば最優先(profitRanking側で処理)。
const goalMeasureWindow = (lots, nowMs) => {
  const dataStartMs = dataStartMsOf(lots);
  const start90 = nowMs - 90 * 86400000;
  const startMs = dataStartMs != null ? Math.max(dataStartMs, start90) : start90;
  return { startMs, endMs: nowMs, days: Math.max(7, (nowMs - startMs) / 86400000), dataStartMs };
};

// 1アプリ分の目標視点サマリ: 既存 profitRanking を「実ペース窓」で呼ぶだけ(数式は重点工程ランキングと同一・検証済み)。
// excessRatio = 原資÷年間コスト。大きすぎる(>0.3)時は目標時間の未較正を疑う(最終検査で実測57%)。
const goalAppSummary = (lots, settings, { nowMs, chargePerHour, annualUnitsByModel = null, templates = null, autoLaborPct = 100 }) => {
  const win = goalMeasureWindow(lots, nowMs);
  // byTemplate: 型式×テンプレ×工程 単位で集計 (テンプレ概念の無いアプリ=最終検査はtemplateId空で従来と同じ束になる)
  const ranking = profitRanking(lots, settings, { startMs: win.startMs, endMs: win.endMs, ratePerHour: chargePerHour, lowFreq: 0, annualUnitsByModel, byTemplate: true, templates, autoLaborPct });
  const excessRatio = ranking.totalCostSec > 0 ? ranking.totalSaveSec / ranking.totalCostSec : 0;
  return { win, ranking, excessRatio };
};

// 改善カルテの金額換算: 1台あたり短縮秒 × 年間台数 × チャージ。
//   確定(effective) = 凍結before/afterの実測差。実施中 = 目標まで詰めた場合の見込み(原資と同じ式)。時間KPI以外のカルテは金額換算しない(捏造しない)。
const goalCardYen = (card, rows, annualUnitsByModel, chargePerHour) => {
  if (card.kpi && card.kpi !== 'time') return { kind: 'nonTime', yen: 0, perUnitSec: 0, units: 0 };
  // rows は 型式×テンプレ×工程 単位。カルテにテンプレがあればその行だけ、無ければ(旧カルテ)全テンプレ行の合算。
  const all = rows.filter(r => r.model === card.model && r.stepKey === card.stepKey);
  const tplRows = card.templateId ? all.filter(r => (r.templateId || '') === card.templateId) : all;
  const rowsM = tplRows.length ? tplRows : all;
  const sumUnits = rowsM.reduce((s, r) => s + r.annualUnits, 0);
  const reg = annualUnitsByModel && Number(annualUnitsByModel[card.model]);
  // 行の annualUnits は登録台数を按分済み。行が無い時だけ登録台数を直接使う(旧挙動の温存)。
  const units = sumUnits > 0 ? sumUnits : ((reg > 0) ? reg : 0);
  if (card.status === 'effective' && card.verdictFrozen && card.baseline) {
    const b = Number(card.verdictFrozen.beforeVal ?? card.baseline.median) || 0;
    const a = Number(card.verdictFrozen.afterVal) || 0;
    const per = Math.max(0, b - a);
    return { kind: 'fixed', yen: Math.round(units * per / 3600 * chargePerHour), perUnitSec: per, units };
  }
  const per = sumUnits > 0 ? rowsM.reduce((s, r) => s + r.annualSaveSec, 0) / sumUnits : 0;
  return { kind: 'running', yen: Math.round(units * per / 3600 * chargePerHour), perUnitSec: per, units };
};

// 貯金箱の集計 (🎯タブと週次ブリーフの両方がこの1関数を使う=数字が食い違わない)。
const goalBankOf = ({ improvements, prodRows, goldenTotalSaveYen = 0, includeGolden = true, annualUnitsByModel, charge, goldenFixedYen = 0, goldenProvisionalYen = 0, partsTotalSaveYen = 0 }) => {
  // 確定(verified)=効果あり判定+30日定着確認済みだけ。効果あり直後は暫定(provisional)。定着崩れ(broken)はどちらにも入れない。
  const fixed = [], provisional = [], broken = [], running = [];
  (improvements || []).forEach(c => {
    if (!c || !c.model || !c.stepKey) return;
    if (c.status === 'effective') {
      const m = goalCardYen(c, prodRows, annualUnitsByModel, charge);
      if (m.kind !== 'fixed') return;
      const stage = cardStageOf(c);
      if (stage === 'verified') fixed.push({ c, m });
      else if (stage === 'broken') broken.push({ c, m });
      else provisional.push({ c, m });
    }
    else if (['plan', 'doing', 'measuring'].includes(c.status)) { const m = goalCardYen(c, prodRows, annualUnitsByModel, charge); if (m.kind === 'running') running.push({ c, m }); }
  });
  // 進行中カルテと同じ場所の在庫は二重計上しない。テンプレ付きカルテはそのテンプレ行だけ、旧カルテ(テンプレ無し)は全テンプレ行を塞ぐ。
  const openKeys = new Set(running.map(x => x.c.templateId ? `${x.c.model}||${x.c.templateId}||${x.c.stepKey}` : `${x.c.model}||${x.c.stepKey}`));
  const rowBlocked = (r) => openKeys.has(`${r.model}||${r.stepKey}`) || openKeys.has(`${r.model}||${r.templateId || ''}||${r.stepKey}`);
  const stockProdYen = prodRows.filter(r => !rowBlocked(r)).reduce((s, r) => s + r.annualSaveYen, 0);
  const stockGoldenYen = includeGolden ? goldenTotalSaveYen : 0;
  // 確定 = 製品のverifiedカルテ + 最終検査のverifiedカルテ。暫定は別バケツ(混ぜて「達成」と呼ばない)。
  const fixedProdYen = fixed.reduce((s, x) => s + x.m.yen, 0);
  const provisionalProdYen = provisional.reduce((s, x) => s + x.m.yen, 0);
  return {
    fixed, provisional, broken, running, openKeys, rowBlocked,
    fixedProdYen, fixedGoldenYen: goldenFixedYen,
    fixedYen: fixedProdYen + (goldenFixedYen || 0),
    provisionalProdYen, provisionalGoldenYen: goldenProvisionalYen,
    provisionalYen: provisionalProdYen + (goldenProvisionalYen || 0),
    runningYen: running.reduce((s, x) => s + x.m.yen, 0),
    stockProdYen, stockGoldenYen, stockPartsYen: partsTotalSaveYen || 0,
    stockYen: stockProdYen + stockGoldenYen + (partsTotalSaveYen || 0),
  };
};

// ===== 🔔 改善エンジン: 週次ブリーフ (自動巡回 → 発見 → 催促 → プッシュ) =====
// 週1回、その週最初にアプリを開いた端末が1回だけ生成する。docId=週の月曜日付で決め打ち
//   (多端末の二重生成/二重送信を物理的に防ぐ・完了連絡の教訓と同方式)。生成物は共有docなので全端末で同じ物が見える。
// カルテ化/却下の「人の判断」も brief doc の decisions(map) に共有保存する(端末ローカルに置かない・配列にしない)。
const goalWeekKey = (nowMs) => {
  const d = new Date(nowMs);
  const dow = (d.getDay() + 6) % 7; // 月曜=0
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
  return `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`;
};

// エンジンの細かい設定(3アプリ共有 goal-shared-v1 の engine map・⚙目標の設定から変更可)。ここは既定値。
const GOAL_ENGINE_DEFAULTS = {
  stallDays: 10,        // ⏰催促: カルテがこの日数動かなければ催促
  mineMinYen: 20000,    // ⛰価値下限: 年この金額未満の原資は出さない(目標に効かないカードで埋めない)
  mineCount: 3,         // ⛰山の件数: 1回のブリーフに出す原資カードの数
  breakTolPct: 5,       // 🧱崩れ: 定着後の中央値が+この%を超えて悪化したら警告
  trendPct: 15,         // 📈兆し: 直近4週が前4週より+この%以上遅くなったら警告
  commonMinModels: 3,   // 🔗共通ポイント: 何型式以上に共通する工程を対象にするか
  commonPct: 10,        // 🔗共通ポイント: 「◯%削ったら」の仮定%
  autoLaborPct: 100,    // 🤖自動運転中の人拘束率%: 100=全額人件費(従来・上限値)。現場実態に合わせて下げると純自動時間が人件費から外れる
  successRatePct: 70,   // 🧮改善の成功率%: 必要計画在庫=残り÷成功率 (全候補は成功しない前提の割増・仕様2)
  maxActive: 3,         // 🚦同時進行カルテの上限: 超えたら新規より停滞解消を優先(仕様5.2)
  briefEnabled: true,   // 📬週次ブリーフの自動生成
  pushEnabled: true,    // 🔔管理者へのプッシュ
};

const goalEngineOf = (goalCfg) => ({ ...GOAL_ENGINE_DEFAULTS, ...((goalCfg && goalCfg.engine) || {}) });

export { GOAL_SHARED_NS, GOAL_DEFAULT_YEAR, fiscalYearOf, goalAppSummary, goalCardYen, goalBankOf, goalWeekKey, GOAL_ENGINE_DEFAULTS, goalEngineOf };
