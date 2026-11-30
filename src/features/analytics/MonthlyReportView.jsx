// 目的: 「分析 → 月次レポート(会社提出用)」 月初の作業計画報告書(PLAN)と月末の業務実績報告書(ACTUAL)を、実データだけで集計して画面に出し・PDF(印刷)と Excel(多シート)で書き出す(算出できない指標は「—」にして数値を捏造しない)
// 入力: lots・workers・settings・customTargetTimes・targetTimeHistory・improvements・currentUserName・templates・indirectWork・onSaveSettings・minorReports(台帳)
// 出力: 描いた月次レポートの画面・PDF(ブラウザの印刷)・Excel(ExcelJS で組んでダウンロード)
// 呼ぶ人: src/App.jsx(分析タブの 月次レポート)
// 触る外の物: Excel のダウンロード(ブラウザ内で作る・外へは送らない)・提出先などの設定の保存は渡された onSaveSettings だけ
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析 → 記録・出力 → 月次レポート の前後比較(scripts/shot-progress-k9.mjs)・単独1宣言で 600 行を超えるため丸ごと(size 台帳に例外として記す)。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useMemo, useRef } from 'react';
import { FileSpreadsheet, Printer, FileText, ClipboardList } from 'lucide-react';
import { PDCA_KPIS, pdcaWindowDays } from '../../domain/goal/verdictEngine.js';
import { collectQualityRows, filterQuality, sourceNote } from '../../domain/qualitySources.js';
import { isDirectOther } from '../../domain/directWork.js';
import { loadExcelJS } from '../../platform/excelJsLoader.js';
import { getEffectiveTargetTime } from '../../domain/measureWindow.js';
import { modelGroupsOf } from '../../domain/modelGroups.js';
import { overflowPlan } from '../../domain/overflowPlan.js';
import { PDCA_STATUS_META, pdcaKpiDisplay } from '../../domain/pdcaFormat.js';
import { computeWorkHours } from '../../domain/workHours.js';
import { calculateLotEstimatedTime } from '../../domain/lotEstimatedTime.js';
import { localYMD } from '../../domain/ymdCsv.js';

// =====================================================================================
// 月次レポート (会社提出用) — 月初「作業計画報告書」(PLAN) + 月末「業務実績報告書」(ACTUAL)
// ・実データのみ使用。算出不能な指標は「—」または省略 (数値の捏造はしない)。
// ・PDF (ブラウザ印刷) + Excel (多シート) の両方を出力。
// ・PLAN は lot.dueDate ベースで当月の予定を集計、ACTUAL は lot.completedAt ベースで当月の実績を集計。
// =====================================================================================
const MonthlyReportView = ({ lots = [], workers = [], settings = {}, customTargetTimes = {}, targetTimeHistory = [], improvements = [], currentUserName = '', templates = [], indirectWork = [], onSaveSettings, minorReports = [] }) => {
  // ---- 月選択 (既定: 当月) ----
  const ymNow = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const [selectedMonth, setSelectedMonth] = useState(ymNow());
  // ---- 提出先 / 部署名 (settings に永続化) + 所感 (永続化しない) ----
  const [orgName, setOrgName] = useState(settings?.reportOrgName || '');
  const [deptName, setDeptName] = useState(settings?.reportDeptName || '');
  const [comment, setComment] = useState('');
  // settings 側が後から読み込まれた場合に初期反映 (ユーザ未編集時のみ)
  const orgTouched = useRef(false);
  const deptTouched = useRef(false);
  useEffect(() => { if (!orgTouched.current && settings?.reportOrgName != null) setOrgName(settings.reportOrgName); }, [settings?.reportOrgName]);
  useEffect(() => { if (!deptTouched.current && settings?.reportDeptName != null) setDeptName(settings.reportDeptName); }, [settings?.reportDeptName]);

  const persistOrg = (v) => { orgTouched.current = true; setOrgName(v); };
  const persistDept = (v) => { deptTouched.current = true; setDeptName(v); };
  const commitOrgDept = () => { if (onSaveSettings) onSaveSettings({ reportOrgName: orgName, reportDeptName: deptName }); };

  // ---- 月の範囲 (ローカルタイム) ----
  const monthRange = useMemo(() => {
    const [yy, mm] = selectedMonth.split('-').map(Number);
    const year = yy || new Date().getFullYear();
    const monNum = mm || (new Date().getMonth() + 1);
    const start = new Date(year, monNum - 1, 1, 0, 0, 0, 0);
    const end = new Date(year, monNum, 0, 23, 59, 59, 999); // 月末日
    return { year, monNum, start, end, startMs: start.getTime(), endMs: end.getTime() };
  }, [selectedMonth]);
  const inMonth = (ts) => { if (ts == null) return false; const t = (typeof ts === 'number') ? ts : new Date(ts).getTime(); return !isNaN(t) && t >= monthRange.startMs && t <= monthRange.endMs; };

  // ---- 勤務時間マスタから稼働能力を算出 (ProgressOverviewView と同一ロジック) ----
  const workHours = useMemo(() => computeWorkHours(settings?.workSchedule), [settings?.workSchedule]);
  const includeOT = settings?.workSchedule?.includeOvertimeInCapacity ?? false;
  const HOURS_PER_DAY = settings?.workloadHoursPerDay ?? (includeOT ? workHours.totalHours : workHours.regularHours);
  const DAYS_PER_WEEK = settings?.workloadDaysPerWeek || settings?.workSchedule?.daysPerWeek || 5;
  const HOURS_PER_WEEK = HOURS_PER_DAY * DAYS_PER_WEEK;
  // 在籍(有効)人数: マスタ上書きがあれば優先、なければ登録作業者数
  const registeredWorkers = workers.length || 0;
  const overrideWorkers = settings?.workloadEffectiveWorkers;
  const effectiveWorkers = (overrideWorkers && Number(overrideWorkers) > 0) ? Number(overrideWorkers) : registeredWorkers;
  const capacityWorkers = effectiveWorkers || 1; // 0除算回避用
  // 間接作業を加味した実効直工キャパ (ProgressOverviewView と同一の前提)
  // 🧮 P151 係数を仕事量に掛けるかの口(settings.operationPolicy.applyIndirectFactor)。
  //   既定: 部品は今までどおり掛ける(false と選んだ時だけ掛けない)。製品の既定(掛けない)に揃えるかは清水さんの判断待ち。
  const factor = settings?.operationPolicy?.applyIndirectFactor === false ? 1 : (Number(settings?.indirectFactor) || 1);
  const capLevels = settings?.capLevels || { yoyu: 50, tekisei: 85, manKado: 100 };
  // 1人1日の最大残業時間 (超過分を残業/土曜出勤に振り分ける計算で使用)。ProgressOverviewView と同一の前提。
  const maxOtPerDay = (settings?.maxOvertimeHoursPerDay != null && Number(settings.maxOvertimeHoursPerDay) >= 0) ? Number(settings.maxOvertimeHoursPerDay) : 2.0;
  const teamCapacityWeekH = capacityWorkers * HOURS_PER_WEEK / factor; // 実効直工キャパ h/週

  // ---- ロットの中間/完品 分類 (ProgressOverviewView と同一ロジック) ----
  const categorizeLot = (lot) => {
    const tpl = templates.find(t => t.id === lot.templateId);
    const tplName = tpl?.name || (lot.templateId === 'demo' ? '詳細デモ手順' : '');
    return tplName.includes('中間') ? 'intermediate' : 'final';
  };
  const CATEGORY_LABELS = { intermediate: '中間検査', final: '完品検査' };

  // ---- 当月の Monday ベース週バケット (再実装) ----
  const monthWeeks = useMemo(() => {
    // 月初を含む週の月曜から、月末を含む週の月曜まで
    const firstMon = new Date(monthRange.start);
    const dow0 = firstMon.getDay(); const diff0 = dow0 === 0 ? -6 : 1 - dow0;
    firstMon.setDate(firstMon.getDate() + diff0); firstMon.setHours(0, 0, 0, 0);
    const weeks = [];
    let cur = new Date(firstMon);
    let guard = 0;
    while (cur.getTime() <= monthRange.endMs && guard < 8) {
      const ws = new Date(cur);
      const we = new Date(cur); we.setDate(we.getDate() + 6); we.setHours(23, 59, 59, 999);
      const labelFrom = `${ws.getMonth() + 1}/${ws.getDate()}`;
      const labelTo = `${we.getMonth() + 1}/${we.getDate()}`;
      weeks.push({ start: ws, end: we, startMs: ws.getTime(), endMs: we.getTime(), label: `${labelFrom}〜${labelTo}` });
      cur.setDate(cur.getDate() + 7);
      guard++;
    }
    return weeks;
  }, [monthRange]);

  // 日付(Date)がどの週バケットに入るか
  const weekIndexOf = (dateMs) => monthWeeks.findIndex(w => dateMs >= w.startMs && dateMs <= w.endMs);

  // =====================================================================================
  // PLAN: 当月予定 (lot.dueDate が当月のロット)。完了済みは「予定」から除外する。
  // =====================================================================================
  const planData = useMemo(() => {
    const mg = modelGroupsOf(settings); // 品目グループ較正を見積もりにも適用(達成率の目標基準と一致させる)
    const activeLots = lots.filter(l => l.status !== 'completed' && l.location !== 'completed');
    const monthLots = activeLots.filter(l => l.dueDate && inMonth(new Date(l.dueDate).getTime()));
    let totalSec = 0, totalQty = 0;
    let noDueInfo = 0; // 当月外だが納期未設定で進行中(参考表示用): ここでは当月集計に含めない
    // 週次バケット
    const weeks = monthWeeks.map(w => ({
      ...w, lots: 0, qty: 0, sec: 0,
      byCategory: { intermediate: { lots: 0, qty: 0, sec: 0 }, final: { lots: 0, qty: 0, sec: 0 } },
    }));
    let overdueCount = 0, overdueSec = 0; // 当月内だが本日より前の納期(納期超過)
    const todayMs = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); })();
    // 品目別予定
    const modelMap = {}; // model -> { qty, sec, lots }
    monthLots.forEach(lot => {
      const sec = calculateLotEstimatedTime(lot, customTargetTimes, mg);
      const qty = lot.quantity || 1;
      totalSec += sec; totalQty += qty;
      const dueMs = new Date(lot.dueDate).setHours(0, 0, 0, 0);
      if (dueMs < todayMs) { overdueCount++; overdueSec += sec; }
      const wi = weekIndexOf(new Date(lot.dueDate).setHours(12, 0, 0, 0));
      if (wi >= 0) {
        const wk = weeks[wi];
        wk.lots++; wk.qty += qty; wk.sec += sec;
        const cat = categorizeLot(lot);
        wk.byCategory[cat].lots++; wk.byCategory[cat].qty += qty; wk.byCategory[cat].sec += sec;
      }
      const m = lot.model || '(品目コード未設定)';
      if (!modelMap[m]) modelMap[m] = { model: m, qty: 0, sec: 0, lots: 0 };
      modelMap[m].qty += qty; modelMap[m].sec += sec; modelMap[m].lots++;
    });
    // 納期未設定で進行中のロット (当月の計画に乗らない注意喚起)
    const noDueLots = activeLots.filter(l => !l.dueDate);
    noDueInfo = noDueLots.length;
    const noDueSec = noDueLots.reduce((a, l) => a + calculateLotEstimatedTime(l, customTargetTimes, mg), 0);

    const byModel = Object.values(modelMap).sort((a, b) => b.sec - a.sec);
    const totalHours = totalSec / 3600;
    // 必要人数(間接込み) = 直工必要人数 × factor。ProgressOverviewView と同一ロジック。
    // 週平均必要人数 = 当月総工数h / (実働週数 × 週稼働h) × factor  ※週次必要人数の平均
    const weekReqs = weeks.map(w => ((w.sec / 3600) / HOURS_PER_WEEK) * factor);
    const avgReqWorkers = weeks.length ? ((totalHours / weeks.length) / HOURS_PER_WEEK) * factor : 0;
    // 通常勤務(実効直工キャパ)超過分を残業/土曜出勤でこなす週次プラン (ProgressOverviewView と同一ロジック)
    const HOURS_PER_DAY_LOCAL = HOURS_PER_WEEK / (DAYS_PER_WEEK || 5);
    const weekPlans = weeks.map(w => overflowPlan(w.sec / 3600, capacityWorkers, factor, HOURS_PER_WEEK, HOURS_PER_DAY_LOCAL, DAYS_PER_WEEK, maxOtPerDay));
    // 当月合計: 超過した週の残業のべ時間と土曜出勤日数を合算
    const overflow = weekPlans.reduce((acc, pl) => {
      if (pl.over) { acc.any = true; acc.otClockH += pl.otClockH; acc.satDays += pl.satDays; }
      return acc;
    }, { any: false, otClockH: 0, satDays: 0 });
    // 余力判定 (稼働率% = 週平均必要人数 / 在籍人数 × 100 を capLevels で判定)
    const capLevel = (req, cap) => {
      const util = cap > 0 ? (req / cap) * 100 : 0;
      if (util < capLevels.yoyu) return '余裕あり';
      if (util < capLevels.tekisei) return '適正';
      if (util <= capLevels.manKado) return '満稼働';
      return '人員不足';
    };
    return {
      lotCount: monthLots.length, totalQty, totalSec, totalHours,
      weeks, weekReqs, weekPlans, overflow, avgReqWorkers, byModel,
      overdueCount, overdueSec, noDueInfo, noDueSec,
      capacityLabel: capLevel(avgReqWorkers, capacityWorkers),
    };
  }, [lots, customTargetTimes, settings, monthWeeks, monthRange, templates, HOURS_PER_WEEK, DAYS_PER_WEEK, capacityWorkers, factor, capLevels, maxOtPerDay]);

  // =====================================================================================
  // ACTUAL: 当月実績 (lot.completedAt が当月の完了ロット)
  // =====================================================================================
  const lotWorkSec = (lot) => {
    const fromTasks = Object.values(lot.tasks || {}).reduce((s, t) => s + (t && t.status === 'completed' ? (t.duration || 0) : 0), 0);
    if (fromTasks > 0) return fromTasks;
    return Math.floor((lot.totalWorkTime || 0) / 1000);
  };
  const actualData = useMemo(() => {
    const completed = lots.filter(l => (l.status === 'completed' || l.location === 'completed') && inMonth(l.completedAt));
    let totalSec = 0, totalQty = 0;
    const weeks = monthWeeks.map(w => ({ ...w, lots: 0, qty: 0, sec: 0 }));
    const modelMap = {}; // model -> { qty, sec, lots }
    const workerMap = {}; // name -> { qty, sec, lots, ng, rework }
    completed.forEach(lot => {
      const sec = lotWorkSec(lot);
      const qty = lot.quantity || 1;
      totalSec += sec; totalQty += qty;
      const wi = weekIndexOf(lot.completedAt);
      if (wi >= 0) { weeks[wi].lots++; weeks[wi].qty += qty; weeks[wi].sec += sec; }
      const m = lot.model || '(品目コード未設定)';
      if (!modelMap[m]) modelMap[m] = { model: m, qty: 0, sec: 0, lots: 0, targetSec: 0, hasTarget: false };
      modelMap[m].qty += qty; modelMap[m].sec += sec; modelMap[m].lots++;
      // 目標工数 (品目別較正値があるロットのみ): 1台あたり目標 × 数量
      let perUnitTarget = 0, lotOnceTarget = 0; // ロット1回工程は台数を掛けない
      (lot.steps || []).forEach(step => {
        const tt = getEffectiveTargetTime(step, lot.model, customTargetTimes, modelGroupsOf(settings));
        if (step?.lotOnce) lotOnceTarget += tt; else perUnitTarget += tt;
      });
      if (perUnitTarget > 0 || lotOnceTarget > 0) { modelMap[m].targetSec += perUnitTarget * qty + lotOnceTarget; modelMap[m].hasTarget = true; }
      // 作業者別: ロット担当者 (lot.workerName / workerId) に台数を計上。
      // 工数は各タスクの workerName 単位で割り振る (タスクに作業者名がある場合)。
      const lotWorkerName = (workers.find(x => x.id === lot.workerId)?.name) || lot.workerName || (workers.find(x => x.id === lot.workerName)?.name) || '不明';
      if (!workerMap[lotWorkerName]) workerMap[lotWorkerName] = { name: lotWorkerName, qty: 0, sec: 0, lots: 0, ng: 0, rework: 0 };
      workerMap[lotWorkerName].qty += qty; workerMap[lotWorkerName].lots++;
      // タスク単位で工数・NG・手直しを作業者へ集計
      Object.values(lot.tasks || {}).forEach(t => {
        if (!t) return;
        const tw = (workers.find(x => x.id === t.workerName)?.name) || t.workerName || lotWorkerName;
        if (!workerMap[tw]) workerMap[tw] = { name: tw, qty: 0, sec: 0, lots: 0, ng: 0, rework: 0 };
        if (t.status === 'completed') workerMap[tw].sec += (t.duration || 0);
        if (t.status === 'ng') workerMap[tw].ng += 1;
        if (Array.isArray(t.reworks)) workerMap[tw].rework += t.reworks.length;
      });
    });
    const byModel = Object.values(modelMap).sort((a, b) => b.sec - a.sec);
    const byWorker = Object.values(workerMap).sort((a, b) => b.sec - a.sec);
    const activeWorkerCount = byWorker.filter(w => w.sec > 0 || w.qty > 0).length;
    const totalHours = totalSec / 3600;
    const perWorkerHours = activeWorkerCount ? totalHours / activeWorkerCount : 0;
    const hasNgRework = byWorker.some(w => w.ng > 0 || w.rework > 0);
    return {
      lotCount: completed.length, totalQty, totalSec, totalHours,
      weeks, byModel, byWorker, activeWorkerCount, perWorkerHours, hasNgRework,
    };
  }, [lots, workers, customTargetTimes, settings, monthWeeks, monthRange, templates]);

  // ---- 直間比率 (当月) : 直工 = 当月完了ロットの完了タスク duration、間接 = 当月の indirectWork ----
  const directIndirect = useMemo(() => {
    const completed = lots.filter(l => (l.status === 'completed' || l.location === 'completed') && inMonth(l.completedAt));
    let directSec = 0;
    completed.forEach(lot => { Object.values(lot.tasks || {}).forEach(t => { if (t && t.status === 'completed' && t.duration > 0) directSec += t.duration; }); });
    let indirectSec = 0;
    const catMap = {};
    (indirectWork || []).forEach(w => {
      const ts = w.endTime || w.startTime || w.timestamp;
      if (!inMonth(ts)) return;
      const dur = w.duration || 0;
      if (dur <= 0) return;
      if (isDirectOther(w)) return; // 🔧 X8 直工その他は間接に混ぜない(製品と同じ)
      indirectSec += dur;
      const c = w.category || 'その他';
      catMap[c] = (catMap[c] || 0) + dur;
    });
    const total = directSec + indirectSec;
    const hasData = total > 0;
    return {
      hasData, directSec, indirectSec, total,
      directPct: total > 0 ? (directSec / total) * 100 : 0,
      indirectPct: total > 0 ? (indirectSec / total) * 100 : 0,
      categories: Object.entries(catMap).sort((a, b) => b[1] - a[1]).map(([name, sec]) => ({ name, sec })),
    };
  }, [lots, indirectWork, monthRange]);

  // =====================================================================================
  // QUALITY: 当月の不具合(defect) / 軽微不良(complaint) / 気づき改善(improvement)
  // =====================================================================================
  const qualityData = useMemo(() => {
    const IMPROVE_LABELS = { split: '細分化', add: '追加', change: '変更', remove: '削除', order: '順番変更', other: 'その他' };
    const resolveWorker = (nameOrId) => (workers.find(x => x.id === nameOrId)?.name) || nameOrId || '不明';
    const defects = [], complaints = [], improvements = [];
    const dModel = {}, dStep = {}, dProc = {};
    const cLabel = {}, cStep = {};
    const iKind = {}, iStep = {};
    // ⚠3ソース(検査中 interruptions / NG判定 task.ngReason / 台帳 minor_reports)を1本に合流。
    //   ここが interruptions だけだったので、会社提出の月次レポートが分析タブより少なく出ていた
    //   (実測: 2026-05 の軽微不良+気づき 41件 vs 49件 = 8件・16.3%の過少。台帳18件は全件0)。
    // ⚠期間の判定は既存の inMonth をそのまま使う(月の境界の解釈を勝手に変えない)。
    // ⚠サンプル(台帳 sample:true)は入れない。提出する書類に作り物の記録を混ぜない。
    const _q = collectQualityRows({ lots, ledger: minorReports });
    const _all = filterQuality(_q.rows, { includeSample: true }).filter(r => inMonth(r.timestamp));
    const _rows = _all.filter(r => !r.sample);
    const _note = sourceNote(_rows, { mergedNg: _q.mergedNg, excludedSample: _all.length - _rows.length });
    _rows.forEach(r => {
      const wname = resolveWorker(r.workerName);
      const base = { id: r.id, timestamp: r.timestamp, label: r.content, workerName: wname, source: r.srcLabel,
        causeProcess: r.causeProcess, stepInfo: r.stepTitle ? { title: r.stepTitle } : null,
        lot: { id: r.lotId, model: r.model, orderNo: r.orderNo } };
      if (r.kind === 'defect') {
        defects.push(base);
        const m = r.model || '不明'; dModel[m] = (dModel[m] || 0) + 1;
        const st = r.stepTitle || '全体'; dStep[st] = (dStep[st] || 0) + 1;
        const cp = r.causeProcess || '未指定'; dProc[cp] = (dProc[cp] || 0) + 1;
      } else if (r.kind === 'complaint') {
        const main = (r.content || '').split(' : ')[0] || 'その他';
        const sub = (r.content || '').split(' : ').slice(1).join(' : ');
        complaints.push({ ...base, mainLabel: main, subLabel: sub });
        cLabel[main] = (cLabel[main] || 0) + 1;
        const st = r.stepTitle || '全体'; cStep[st] = (cStep[st] || 0) + 1;
      } else {
        const kindLabel = IMPROVE_LABELS[r.improvementKind] || 'その他';
        const reason = (r.content || '').split('：').slice(1).join('：').trim() || r.content || '';
        improvements.push({ ...base, kindLabel, reason });
        iKind[kindLabel] = (iKind[kindLabel] || 0) + 1;
        const st = r.stepTitle || '全体'; iStep[st] = (iStep[st] || 0) + 1;
      }
    });
    const sortObj = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
    return {
      defects: defects.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
      complaints: complaints.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
      improvements: improvements.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
      defectModels: sortObj(dModel), defectSteps: sortObj(dStep), defectProcesses: sortObj(dProc),
      complaintLabels: sortObj(cLabel), complaintSteps: sortObj(cStep),
      improveKinds: sortObj(iKind), improveSteps: sortObj(iStep),
      sourceNote: _note, // ⚠どの出所を何件数えたか。PDFにもそのまま出す(黙って数を変えない)
    };
    // ⚠minorReports を依存に足す。忘れると台帳へ登録しても月報が古い件数のまま出る。
  }, [lots, workers, monthRange, minorReports]);

  // 改善PDCA(改善カルテ)の当月集計: 作成/実施/判定/定着/効果なし + 削減時間・不具合減
  const pdcaData = useMemo(() => {
    const all = improvements || [];
    const created = all.filter(c => inMonth(c.createdAt));
    const acted = all.filter(c => c.actionDate && inMonth(c.actionDate));
    const judged = all.filter(c => c.closedAt && inMonth(c.closedAt));
    const effective = judged.filter(c => c.status === 'effective');
    const noeffect = judged.filter(c => c.status === 'noeffect' || c.status === 'worse');
    const running = all.filter(c => ['plan', 'doing', 'measuring'].includes(c.status));
    let savedSec = 0, defectCut = 0;
    effective.forEach(c => {
      const b = c.baseline, a = c.afterFrozen;
      if (!(b && a)) return;
      // 削減時間: 工程時間(time)を主指標にしたカルテのみ(σ/達成率/不具合は時間削減として計上しない)
      if ((c.kpi || 'time') === 'time') savedSec += Math.max(0, (b.median || 0) - (a.median || 0)) * (a.n || 0);
      // 不具合減: 不具合(defectRate)を主指標にしたカルテのみ。窓長が違うので「1日あたり件数」差→30日換算
      if (c.kpi === 'defectRate') {
        const bDays = pdcaWindowDays(b), aDays = pdcaWindowDays(a);
        const cutPerDay = Math.max(0, (b.defectCount || 0) / bDays - (a.defectCount || 0) / aDays);
        defectCut += Math.round(cutPerDay * 30);
      }
    });
    return { createdN: created.length, actedN: acted.length, judgedN: judged.length, effectiveN: effective.length, noeffectN: noeffect.length, runningN: running.length, savedHours: savedSec / 3600, defectCut, effective, noeffect };
  }, [improvements, monthRange]);

  // ---- TARGET TIME 更新履歴 (当月) — TargetTimeHistoryPanel と同じく行にフラット化 ----
  const targetUpdates = useMemo(() => {
    const rows = [];
    (targetTimeHistory || []).filter(h => inMonth(h.timestamp)).sort((a, b) => b.timestamp - a.timestamp).forEach(h => {
      (h.updates || []).forEach(u => rows.push({ ...u, timestamp: h.timestamp, by: h.by, targetType: h.targetType, targetValue: h.targetValue }));
    });
    return rows;
  }, [targetTimeHistory, monthRange]);

  // ---- フォーマッタ ----
  const hrs = (sec) => (sec == null || isNaN(sec)) ? '—' : (sec / 3600).toFixed(1);
  const hrsH = (sec) => (sec == null || isNaN(sec)) ? '—' : `${(sec / 3600).toFixed(1)}h`;
  const num1 = (n) => (n == null || isNaN(n)) ? '—' : Number(n).toFixed(1);
  const todayStr = localYMD(new Date());
  const monthTitle = `${monthRange.year}年${monthRange.monNum}月`;
  const planTitle = `${monthTitle} 月次 作業計画報告書`;
  const actualTitle = `${monthTitle} 月次 業務実績報告書`;
  const fmtDateTime = (ts) => { const d = new Date(ts); return isNaN(d) ? '—' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const fmtDate = (ts) => { const d = new Date(ts); return isNaN(d) ? '—' : `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`; };

  // =====================================================================================
  // PDF 出力 (ブラウザ印刷)
  // =====================================================================================
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pdfStyle = `<style>
    @page { size: A4; margin: 14mm; }
    body { font-family: 'Segoe UI','Hiragino Sans','Yu Gothic','Meiryo',sans-serif; color:#1e293b; font-size:11px; line-height:1.5; }
    .doc-title { text-align:center; font-size:19px; font-weight:800; letter-spacing:1px; margin:0 0 4px; }
    .doc-sub { text-align:center; font-size:11px; color:#475569; margin-bottom:14px; }
    .meta-table { width:100%; border-collapse:collapse; margin-bottom:16px; font-size:11px; }
    .meta-table td { border:1px solid #cbd5e1; padding:5px 8px; }
    .meta-table td.lbl { background:#f1f5f9; font-weight:700; width:90px; white-space:nowrap; }
    h2 { font-size:13px; margin:18px 0 7px; padding:4px 8px; background:#1e293b; color:#fff; border-radius:3px; }
    h3 { font-size:12px; margin:12px 0 5px; color:#334155; border-left:4px solid #64748b; padding-left:7px; }
    table.data { width:100%; border-collapse:collapse; margin-bottom:12px; font-size:10.5px; }
    table.data th { background:#e2e8f0; color:#1e293b; border:1px solid #94a3b8; padding:4px 6px; text-align:center; font-weight:700; }
    table.data td { border:1px solid #cbd5e1; padding:4px 6px; vertical-align:top; }
    table.data td.r { text-align:right; }
    table.data td.c { text-align:center; }
    table.data tr:nth-child(even) td { background:#f8fafc; }
    .kpi-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:14px; }
    .kpi { border:1px solid #cbd5e1; border-radius:6px; padding:8px 10px; }
    .kpi .v { font-size:20px; font-weight:800; }
    .kpi .l { font-size:9.5px; color:#64748b; }
    .note { font-size:9.5px; color:#475569; background:#f8fafc; border:1px solid #e2e8f0; border-radius:4px; padding:8px 10px; }
    .note li { margin-bottom:2px; }
    .comment-box { border:1px solid #cbd5e1; border-radius:4px; padding:8px 10px; min-height:48px; white-space:pre-wrap; font-size:11px; margin-bottom:12px; }
    .muted { color:#94a3b8; text-align:center; padding:8px; }
    .footer { margin-top:22px; border-top:1px solid #cbd5e1; padding-top:6px; font-size:9.5px; color:#64748b; display:flex; justify-content:space-between; }
    @media print { body { -webkit-print-color-adjust:exact; print-color-adjust:exact; } h2 { break-after:avoid; } table.data { break-inside:auto; } tr { break-inside:avoid; } }
  </style>`;

  const headerBlock = () => `
    <div class="doc-sub">${esc(orgName || '')}${orgName && deptName ? ' / ' : ''}${esc(deptName || '')}</div>
    <table class="meta-table">
      <tr><td class="lbl">対象月</td><td>${esc(monthTitle)}</td><td class="lbl">作成日</td><td>${esc(todayStr)}</td></tr>
      <tr><td class="lbl">提出先</td><td>${esc(orgName || '—')}</td><td class="lbl">作成者</td><td>${esc(currentUserName || '—')}</td></tr>
      <tr><td class="lbl">グループ/部署</td><td colspan="3">${esc(deptName || '—')}</td></tr>
    </table>`;

  const footerBlock = (kind) => `<div class="footer"><span>作成日: ${esc(todayStr)}　作成者: ${esc(currentUserName || '—')}</span><span>部品検査Webアプリ — ${esc(kind)}</span></div>`;

  const openPrint = (title, inner) => {
    const pw = window.open('', '_blank');
    if (!pw) { alert('ポップアップがブロックされています。ブラウザのポップアップを許可してください。'); return; }
    pw.document.write(`<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title>${pdfStyle}</head><body>${inner}${footerBlock(title)}</body></html>`);
    pw.document.close();
    setTimeout(() => pw.print(), 500);
  };

  const buildPlanPdf = () => {
    const p = planData;
    let body = `<div class="doc-title">${esc(planTitle)}</div>${headerBlock()}`;
    // §1 サマリー
    body += `<h2>§1 当月予定 サマリー</h2><div class="kpi-grid">
      <div class="kpi"><div class="v">${p.lotCount}</div><div class="l">当月予定ロット数</div></div>
      <div class="kpi"><div class="v">${p.totalQty}</div><div class="l">予定台数</div></div>
      <div class="kpi"><div class="v">${num1(p.totalHours)}<span style="font-size:12px">h</span></div><div class="l">予定総工数</div></div>
      <div class="kpi"><div class="v">${num1(p.avgReqWorkers)}<span style="font-size:12px">名</span></div><div class="l">週平均必要人数</div></div>
      <div class="kpi"><div class="v">${effectiveWorkers}<span style="font-size:12px">名</span></div><div class="l">在籍(有効)人数</div></div>
      <div class="kpi"><div class="v" style="font-size:16px">${esc(p.capacityLabel)}</div><div class="l">余力判定</div></div>
    </div>`;
    body += `<div class="note">実効直工キャパ: <b>${teamCapacityWeekH.toFixed(1)}h/週</b>${factor !== 1 ? ` (間接込み係数 ${factor.toFixed(2)} を適用)` : ''} ／ 必要人数は間接作業を加味した値です。</div>`;
    if (p.overdueCount > 0) body += `<div class="note" style="margin-top:6px">※ 当月納期のうち <b>納期超過</b> (本日より前の納期) ロット: ${p.overdueCount}件 (${num1(p.overdueSec / 3600)}h)</div>`;
    if (p.noDueInfo > 0) body += `<div class="note" style="margin-top:6px">※ <b>納期未設定</b>で進行中のロット: ${p.noDueInfo}件 (${num1(p.noDueSec / 3600)}h) — 当月計画には含まれていません。納期設定を推奨します。</div>`;
    // §2 週次計画
    body += `<h2>§2 週次計画</h2><table class="data"><thead><tr><th>週 (期間)</th><th>ロット数</th><th>台数</th><th>予定工数(h)</th><th>必要人数</th><th>中間 (台/h)</th><th>完品 (台/h)</th><th>要残業/土曜</th></tr></thead><tbody>`;
    if (p.weeks.every(w => w.lots === 0)) body += `<tr><td colspan="8" class="muted">該当なし</td></tr>`;
    else p.weeks.forEach((w, i) => {
      const pl = p.weekPlans[i];
      const otCell = (pl && pl.over) ? `残業のべ${num1(pl.otClockH)}h${pl.satDays > 0 ? ` ＋ 土曜${pl.satDays}日` : ''}` : '—';
      body += `<tr><td>${esc(w.label)}</td><td class="r">${w.lots}</td><td class="r">${w.qty}</td><td class="r">${num1(w.sec / 3600)}</td><td class="r">${num1(p.weekReqs[i])}</td><td class="r">${w.byCategory.intermediate.qty} / ${num1(w.byCategory.intermediate.sec / 3600)}</td><td class="r">${w.byCategory.final.qty} / ${num1(w.byCategory.final.sec / 3600)}</td><td class="r">${esc(otCell)}</td></tr>`;
    });
    body += `</tbody></table>`;
    // §2 当月の超過対応サマリー
    if (p.overflow.any) body += `<div class="note" style="border-color:#fecaca;background:#fef2f2;color:#9f1239">当月をこなすには（通常勤務に加えて）: <b>残業 のべ ${num1(p.overflow.otClockH)} h ＋ 土曜出勤 ${p.overflow.satDays} 日</b> → これで全件処理可能 (1人1日の最大残業 ${num1(maxOtPerDay)}h で算出)。</div>`;
    else body += `<div class="note" style="border-color:#bbf7d0;background:#f0fdf4;color:#166534">通常勤務内で処理可能（残業・土曜は不要）。</div>`;
    // §3 品目別予定
    body += `<h2>§3 品目別 予定内訳</h2><table class="data"><thead><tr><th>品目コード</th><th>ロット数</th><th>台数</th><th>予定工数(h)</th></tr></thead><tbody>`;
    if (p.byModel.length === 0) body += `<tr><td colspan="4" class="muted">該当なし</td></tr>`;
    else p.byModel.forEach(m => { body += `<tr><td>${esc(m.model)}</td><td class="r">${m.lots}</td><td class="r">${m.qty}</td><td class="r">${num1(m.sec / 3600)}</td></tr>`; });
    body += `</tbody></table>`;
    // §4 注記
    body += `<h2>§4 算出根拠注記</h2><div class="note"><ul style="margin:0;padding-left:16px">
      <li>予定工数 = 各ロットの工程目標時間(品目別較正値があれば優先) × 数量 の合計。</li>
      <li>週次は各ロットの<b>納期(dueDate)</b>を基準に月曜始まりの週へ割り当て。</li>
      <li>必要人数 = 週予定工数(h) ÷ 週稼働時間(${num1(HOURS_PER_WEEK)}h/週 = ${num1(HOURS_PER_DAY)}h/日 × ${DAYS_PER_WEEK}日) × 間接込み係数(${factor.toFixed(2)})。間接作業(段取り・運搬・検査準備等)を加味した実効値です。</li>
      <li>実効直工キャパ = 在籍${effectiveWorkers}名 × ${num1(HOURS_PER_WEEK)}h/週 ÷ 係数${factor.toFixed(2)} = <b>${teamCapacityWeekH.toFixed(1)}h/週</b>。</li>
      <li>余力判定 = 稼働率(週平均必要人数 ÷ 在籍(有効)人数 ${effectiveWorkers}名 × 100) で判定 (${capLevels.yoyu}%未満:余裕あり / ${capLevels.tekisei}%未満:適正 / ${capLevels.manKado}%以下:満稼働 / 超過:人員不足)。</li>
      <li>要残業/土曜 = 週予定工数が実効直工キャパを超える場合、まず残業(上限 1人1日 ${num1(maxOtPerDay)}h × ${DAYS_PER_WEEK}日)で処理し、なお不足する分を土曜出勤(1日=実効直工キャパ ÷ ${DAYS_PER_WEEK})で算出。残業のべ時間は実拘束時間(間接込み)。</li>
      <li>完了済みロットは予定から除外。納期未設定ロットは当月集計対象外。</li>
    </ul></div>`;
    openPrint(planTitle, body);
  };

  const buildActualPdf = () => {
    const a = actualData;
    const q = qualityData;
    let body = `<div class="doc-title">${esc(actualTitle)}</div>${headerBlock()}`;
    // §1 実績サマリー
    body += `<h2>§1 実績サマリー</h2><div class="kpi-grid">
      <div class="kpi"><div class="v">${a.lotCount}</div><div class="l">完了ロット数</div></div>
      <div class="kpi"><div class="v">${a.totalQty}</div><div class="l">完了台数</div></div>
      <div class="kpi"><div class="v">${num1(a.totalHours)}<span style="font-size:12px">h</span></div><div class="l">実作業総工数</div></div>
      <div class="kpi"><div class="v">${a.activeWorkerCount}<span style="font-size:12px">名</span></div><div class="l">稼働作業者数</div></div>
      <div class="kpi"><div class="v">${a.activeWorkerCount ? num1(a.perWorkerHours) : '—'}<span style="font-size:12px">h</span></div><div class="l">1人当たり工数</div></div>`;
    if (directIndirect.hasData) body += `<div class="kpi"><div class="v">${num1(directIndirect.directPct)}<span style="font-size:12px">%</span></div><div class="l">直工比率 (直${num1(directIndirect.directSec / 3600)}h / 間${num1(directIndirect.indirectSec / 3600)}h)</div></div>`;
    body += `</div>`;
    // §2 週次実績
    body += `<h2>§2 週次実績</h2><table class="data"><thead><tr><th>週 (期間)</th><th>完了ロット数</th><th>完了台数</th><th>実工数(h)</th></tr></thead><tbody>`;
    if (a.weeks.every(w => w.lots === 0)) body += `<tr><td colspan="4" class="muted">該当なし</td></tr>`;
    else a.weeks.forEach(w => { body += `<tr><td>${esc(w.label)}</td><td class="r">${w.lots}</td><td class="r">${w.qty}</td><td class="r">${num1(w.sec / 3600)}</td></tr>`; });
    body += `</tbody></table>`;
    // §3 品目別実績
    body += `<h2>§3 品目別 実績</h2><table class="data"><thead><tr><th>品目コード</th><th>完了台数</th><th>実工数(h)</th><th>目標比 (%)</th></tr></thead><tbody>`;
    if (a.byModel.length === 0) body += `<tr><td colspan="4" class="muted">該当なし</td></tr>`;
    else a.byModel.forEach(m => {
      const ratio = (m.hasTarget && m.targetSec > 0) ? `${num1((m.sec / m.targetSec) * 100)}%` : '—';
      body += `<tr><td>${esc(m.model)}</td><td class="r">${m.qty}</td><td class="r">${num1(m.sec / 3600)}</td><td class="r">${ratio}</td></tr>`;
    });
    body += `</tbody></table>`;
    // §4 作業者別実績
    body += `<h2>§4 作業者別 実績</h2><table class="data"><thead><tr><th>作業者</th><th>完了台数</th><th>実工数(h)</th>${a.hasNgRework ? '<th>NG件数</th><th>手直し回数</th>' : ''}</tr></thead><tbody>`;
    if (a.byWorker.length === 0) body += `<tr><td colspan="${a.hasNgRework ? 5 : 3}" class="muted">該当なし</td></tr>`;
    else a.byWorker.forEach(w => {
      body += `<tr><td>${esc(w.name)}</td><td class="r">${w.qty}</td><td class="r">${num1(w.sec / 3600)}</td>${a.hasNgRework ? `<td class="r">${w.ng}</td><td class="r">${w.rework}</td>` : ''}</tr>`;
    });
    body += `</tbody></table>`;
    // §5 品質サマリー
    body += `<h2>§5 品質サマリー</h2><p class="muted" style="margin:0 0 6px">${esc(q.sourceNote || '')}</p><div class="kpi-grid">
      <div class="kpi"><div class="v" style="color:#dc2626">${q.defects.length}</div><div class="l">不具合 (件)</div></div>
      <div class="kpi"><div class="v" style="color:#7c3aed">${q.complaints.length}</div><div class="l">軽微不良 (件)</div></div>
      <div class="kpi"><div class="v" style="color:#4f46e5">${q.improvements.length}</div><div class="l">気づき・改善 (件)</div></div>
    </div>`;
    const topList = (arr, label) => arr.length ? `<h3>${esc(label)} 上位</h3><table class="data"><thead><tr><th>${esc(label)}</th><th>件数</th></tr></thead><tbody>${arr.slice(0, 5).map(x => `<tr><td>${esc(x.name)}</td><td class="r">${x.count}</td></tr>`).join('')}</tbody></table>` : '';
    // 不具合
    body += `<h3>不具合 明細</h3>`;
    body += topList(q.defectModels, '品目別') + topList(q.defectSteps, '工程別') + topList(q.defectProcesses, '原因工程別');
    body += `<table class="data"><thead><tr><th>日付</th><th>品目コード</th><th>工程</th><th>内容</th><th>原因工程</th><th>報告者</th></tr></thead><tbody>`;
    if (q.defects.length === 0) body += `<tr><td colspan="6" class="muted">該当なし</td></tr>`;
    else q.defects.forEach(d => { body += `<tr><td>${esc(fmtDate(d.timestamp))}</td><td>${esc(d.lot?.model)}</td><td>${esc(d.stepInfo?.title || '全体')}</td><td>${esc(d.label)}</td><td>${esc(d.causeProcess || '未指定')}</td><td>${esc(d.workerName)}</td></tr>`; });
    body += `</tbody></table>`;
    // 軽微不良
    body += `<h3>軽微不良 明細</h3>`;
    body += topList(q.complaintLabels, 'カテゴリ別') + topList(q.complaintSteps, '工程別');
    body += `<table class="data"><thead><tr><th>日付</th><th>品目コード</th><th>工程</th><th>カテゴリ</th><th>内容</th><th>報告者</th></tr></thead><tbody>`;
    if (q.complaints.length === 0) body += `<tr><td colspan="6" class="muted">該当なし</td></tr>`;
    else q.complaints.forEach(c => { body += `<tr><td>${esc(fmtDate(c.timestamp))}</td><td>${esc(c.lot?.model)}</td><td>${esc(c.stepInfo?.title || '全体')}</td><td>${esc(c.mainLabel)}</td><td>${esc(c.subLabel)}</td><td>${esc(c.workerName)}</td></tr>`; });
    body += `</tbody></table>`;
    // 気づき・改善
    body += `<h3>気づき・改善 明細</h3>`;
    body += `<table class="data"><thead><tr><th>日付</th><th>種類</th><th>対象工程</th><th>理由</th><th>品目コード</th><th>報告者</th></tr></thead><tbody>`;
    if (q.improvements.length === 0) body += `<tr><td colspan="6" class="muted">該当なし</td></tr>`;
    else q.improvements.forEach(im => { body += `<tr><td>${esc(fmtDate(im.timestamp))}</td><td>${esc(im.kindLabel)}</td><td>${esc(im.targetStepTitle || '—')}</td><td>${esc(im.reason)}</td><td>${esc(im.model || im.lot?.model || '—')}</td><td>${esc(im.workerName)}</td></tr>`; });
    body += `</tbody></table>`;
    // §6 目標時間の更新
    body += `<h2>§6 目標時間の更新</h2>`;
    body += `<table class="data"><thead><tr><th>日時</th><th>品目コード(対象)</th><th>工程</th><th>旧→新(秒)</th><th>戦略</th><th>エビデンス</th><th>更新者</th></tr></thead><tbody>`;
    if (targetUpdates.length === 0) body += `<tr><td colspan="7" class="muted">当月の目標時間更新はありません</td></tr>`;
    else targetUpdates.forEach(u => {
      const ev = u.evidence ? `期間:${esc(u.evidence.periodLabel || '—')} / ${u.evidence.validCount ?? '—'}件 / 平均${u.evidence.mean ?? '—'}s${u.evidence.stdDev != null ? ` / ±${u.evidence.stdDev}s` : ''}` : '—';
      const target = `${u.targetType === 'app' ? '[外観図]' : '[品目コード]'} ${esc(u.targetValue)}`;
      body += `<tr><td>${esc(fmtDateTime(u.timestamp))}</td><td>${target}</td><td>${esc(u.category ? `[${u.category}] ` : '')}${esc(u.title)}</td><td class="c">${u.oldTime}s → ${u.newTime}s</td><td>${esc(u.strategyName || '—')}</td><td style="font-size:9.5px">${ev}</td><td>${esc(u.by || '—')}</td></tr>`;
    });
    body += `</tbody></table>`;
    if (targetUpdates.length > 0) body += `<div class="note">当月は ${targetUpdates.length} 件の目標時間を更新しました。各行の「旧→新(秒)」が変更内容、「エビデンス」が変更根拠 (対象期間の実績サンプル数・平均・標準偏差) です。</div>`;
    // §7 改善PDCA(改善カルテ)
    body += `<h2>§7 改善PDCA（改善カルテ）</h2>`;
    body += `<div class="kpi-grid">
      <div class="kpi"><div class="v">${pdcaData.createdN}</div><div class="l">当月 起票</div></div>
      <div class="kpi"><div class="v" style="color:#2563eb">${pdcaData.actedN}</div><div class="l">当月 実施</div></div>
      <div class="kpi"><div class="v" style="color:#059669">${pdcaData.effectiveN}</div><div class="l">定着(効果あり)</div></div>
      <div class="kpi"><div class="v" style="color:#059669">${pdcaData.savedHours >= 0.1 ? pdcaData.savedHours.toFixed(1) + 'h' : '—'}</div><div class="l">削減時間(当月確定分)</div></div>
      <div class="kpi"><div class="v" style="color:#e11d48">${pdcaData.defectCut || 0}</div><div class="l">不具合減(月換算)</div></div>
    </div>`;
    const pdcaVL = { improved: '改善', worse: '悪化', flat: '横ばい', insufficient: '標本不足' };
    const monthCards = [...pdcaData.effective, ...pdcaData.noeffect];
    body += `<table class="data"><thead><tr><th>品目コード</th><th>工程</th><th>主指標</th><th>改善前→実施後</th><th>判定</th><th>実施日</th><th>担当</th><th>由来</th></tr></thead><tbody>`;
    if (monthCards.length === 0) body += `<tr><td colspan="8" class="muted">当月に判定した改善はありません</td></tr>`;
    else monthCards.forEach(c => {
      const v = c.verdictFrozen; const res = PDCA_STATUS_META[c.status]?.label || '';
      body += `<tr><td>${esc(c.model || '—')}</td><td>${esc(c.stepTitle || c.stepKey || '—')}</td><td>${esc(PDCA_KPIS[c.kpi] || PDCA_KPIS.time)}</td><td class="c">${esc(pdcaKpiDisplay(c.baseline, c.kpi || 'time'))} → ${esc(pdcaKpiDisplay(c.afterFrozen, c.kpi || 'time'))}${v && v.deltaPct != null ? ` (${v.deltaPct > 0 ? '+' : ''}${v.deltaPct}%)` : ''}</td><td>${esc(res)}${v ? ` / ${esc(pdcaVL[v.result] || '')}` : ''}</td><td>${esc(fmtDate(c.actionDate))}</td><td>${esc(c.owner || '—')}</td><td style="font-size:9.5px">${esc(c.source?.label || '—')}</td></tr>`;
    });
    body += `</tbody></table>`;
    body += `<div class="note">改善PDCA=問題発見→対策→<b>対策実施日の前後で同じ工程の実績を自動比較</b>し効果を判定。「改善前→実施後」は主指標(中央値/達成率等)の変化、「判定」は定着/効果なし。進行中 ${pdcaData.runningN} 件。</div>`;
    // §8 所感 + 注記
    body += `<h2>§8 所感</h2><div class="comment-box">${comment ? esc(comment) : '<span style="color:#94a3b8">（記載なし）</span>'}</div>`;
    body += `<h3>算出根拠注記</h3><div class="note"><ul style="margin:0;padding-left:16px">
      <li>実作業工数 = 完了ロットの完了タスク所要時間(duration)の合計。タスク記録が無い場合はロット総作業時間で代替。</li>
      <li>集計対象 = <b>完了日(completedAt)</b>が当月内の完了ロット。週次は完了日を月曜始まりの週へ割り当て。</li>
      <li>目標比(%) = 実工数 ÷ 目標工数 × 100。目標工数が未設定の品目コードは「—」。</li>
      <li>1人当たり工数 = 実作業総工数 ÷ 稼働作業者数。NG件数・手直し回数はタスク記録に基づく。</li>
      <li>品質・気づき改善は当月内に報告された記録 (タイムスタンプ基準) を集計。</li>
    </ul></div>`;
    openPrint(actualTitle, body);
  };

  // =====================================================================================
  // Excel 出力 (多シート)
  // =====================================================================================
  const xlStyle = (ExcelJS) => {
    const thin = { style: 'thin', color: { argb: 'FF94A3B8' } };
    const allBorder = { top: thin, bottom: thin, left: thin, right: thin };
    const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    const headerFont = { bold: true, color: { argb: 'FF1E293B' } };
    return { allBorder, headerFill, headerFont };
  };
  const addHeaderRow = (ws, R, cols, st) => {
    cols.forEach((h, i) => { const c = ws.getRow(R).getCell(i + 1); c.value = h; c.font = st.headerFont; c.fill = st.headerFill; c.border = st.allBorder; c.alignment = { horizontal: 'center' }; });
    return R + 1;
  };
  const addDataRow = (ws, R, vals, st, rightCols = []) => {
    vals.forEach((v, i) => { const c = ws.getRow(R).getCell(i + 1); c.value = v; c.border = st.allBorder; if (rightCols.includes(i)) c.alignment = { horizontal: 'right' }; });
    return R + 1;
  };
  const titleRow = (ws, R, text, span) => { ws.mergeCells(R, 1, R, span); const c = ws.getRow(R).getCell(1); c.value = text; c.font = { size: 13, bold: true }; return R + 1; };

  const buildPlanExcel = async () => {
    const ExcelJS = await loadExcelJS();
    const st = xlStyle(ExcelJS);
    const wb = new ExcelJS.Workbook();
    const p = planData;
    // サマリー
    const s1 = wb.addWorksheet('計画サマリー');
    let R = 1;
    R = titleRow(s1, R, planTitle, 4); R++;
    R = addDataRow(s1, R, ['提出先', orgName || '—', 'グループ/部署', deptName || '—'], st);
    R = addDataRow(s1, R, ['対象月', monthTitle, '作成日', todayStr], st);
    R = addDataRow(s1, R, ['作成者', currentUserName || '—', '', ''], st);
    R++;
    R = addHeaderRow(s1, R, ['指標', '値'], st);
    [['当月予定ロット数', p.lotCount], ['予定台数', p.totalQty], ['予定総工数(h)', Number(p.totalHours.toFixed(1))], ['間接込み係数', factor], ['実効直工キャパ(h/週)', Number(teamCapacityWeekH.toFixed(1))], ['週平均必要人数', Number(p.avgReqWorkers.toFixed(1))], ['在籍(有効)人数', effectiveWorkers], ['余力判定', p.capacityLabel], ['納期超過ロット', p.overdueCount], ['納期未設定(進行中)', p.noDueInfo]].forEach(row => { R = addDataRow(s1, R, row, st, [1]); });
    s1.getColumn(1).width = 22; s1.getColumn(2).width = 18; s1.getColumn(3).width = 16; s1.getColumn(4).width = 18;
    // 週次計画
    const s2 = wb.addWorksheet('週次計画');
    R = 1; R = titleRow(s2, R, `週次計画 (${monthTitle})`, 11); R++;
    R = addHeaderRow(s2, R, ['週(期間)', 'ロット数', '台数', '予定工数(h)', '必要人数', '中間台数', '中間工数(h)', '完品台数', '完品工数(h)', '要残業のべ(h)', '土曜出勤(日)'], st);
    if (p.weeks.every(w => w.lots === 0)) R = addDataRow(s2, R, ['該当なし', '', '', '', '', '', '', '', '', '', ''], st);
    else p.weeks.forEach((w, i) => { const pl = p.weekPlans[i]; R = addDataRow(s2, R, [w.label, w.lots, w.qty, Number((w.sec / 3600).toFixed(1)), Number(p.weekReqs[i].toFixed(1)), w.byCategory.intermediate.qty, Number((w.byCategory.intermediate.sec / 3600).toFixed(1)), w.byCategory.final.qty, Number((w.byCategory.final.sec / 3600).toFixed(1)), (pl && pl.over) ? Number(pl.otClockH.toFixed(1)) : 0, (pl && pl.over) ? pl.satDays : 0], st, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); });
    R++;
    // 当月の超過対応サマリー
    if (p.overflow.any) R = addDataRow(s2, R, ['当月をこなすには（通常勤務に加えて）', `残業 のべ ${Number(p.overflow.otClockH.toFixed(1))} h ＋ 土曜出勤 ${p.overflow.satDays} 日 → 全件処理可能`], st);
    else R = addDataRow(s2, R, ['当月の超過対応', '通常勤務内で処理可能（残業・土曜は不要）'], st);
    s2.getColumn(1).width = 18; for (let i = 2; i <= 9; i++) s2.getColumn(i).width = 12; s2.getColumn(10).width = 14; s2.getColumn(11).width = 12;
    // 品目別予定
    const s3 = wb.addWorksheet('品目別予定');
    R = 1; R = titleRow(s3, R, `品目別 予定内訳 (${monthTitle})`, 4); R++;
    R = addHeaderRow(s3, R, ['品目コード', 'ロット数', '台数', '予定工数(h)'], st);
    if (p.byModel.length === 0) R = addDataRow(s3, R, ['該当なし', '', '', ''], st);
    else p.byModel.forEach(m => { R = addDataRow(s3, R, [m.model, m.lots, m.qty, Number((m.sec / 3600).toFixed(1))], st, [1, 2, 3]); });
    s3.getColumn(1).width = 26; s3.getColumn(2).width = 12; s3.getColumn(3).width = 12; s3.getColumn(4).width = 14;
    await downloadWb(wb, `月次作業計画_${selectedMonth}.xlsx`);
  };

  const buildActualExcel = async () => {
    const ExcelJS = await loadExcelJS();
    const st = xlStyle(ExcelJS);
    const wb = new ExcelJS.Workbook();
    const a = actualData; const q = qualityData;
    // サマリー
    const s1 = wb.addWorksheet('実績サマリー');
    let R = 1;
    R = titleRow(s1, R, actualTitle, 4); R++;
    R = addDataRow(s1, R, ['提出先', orgName || '—', 'グループ/部署', deptName || '—'], st);
    R = addDataRow(s1, R, ['対象月', monthTitle, '作成日', todayStr], st);
    R = addDataRow(s1, R, ['作成者', currentUserName || '—', '', ''], st);
    R++;
    R = addHeaderRow(s1, R, ['指標', '値'], st);
    const summaryRows = [['完了ロット数', a.lotCount], ['完了台数', a.totalQty], ['実作業総工数(h)', Number(a.totalHours.toFixed(1))], ['稼働作業者数', a.activeWorkerCount], ['1人当たり工数(h)', a.activeWorkerCount ? Number(a.perWorkerHours.toFixed(1)) : '—']];
    if (directIndirect.hasData) { summaryRows.push(['直工比率(%)', Number(directIndirect.directPct.toFixed(1))]); summaryRows.push(['直工工数(h)', Number((directIndirect.directSec / 3600).toFixed(1))]); summaryRows.push(['間接工数(h)', Number((directIndirect.indirectSec / 3600).toFixed(1))]); }
    summaryRows.forEach(row => { R = addDataRow(s1, R, row, st, [1]); });
    const r1End = R; // s1(実績サマリー)の末尾(次の空き行)。所感はここ基準で書く(R は以降 s2..s8 で使い回されるため)。
    s1.getColumn(1).width = 22; s1.getColumn(2).width = 18; s1.getColumn(3).width = 16; s1.getColumn(4).width = 18;
    // 週次実績
    const s2 = wb.addWorksheet('週次実績');
    R = 1; R = titleRow(s2, R, `週次実績 (${monthTitle})`, 4); R++;
    R = addHeaderRow(s2, R, ['週(期間)', '完了ロット数', '完了台数', '実工数(h)'], st);
    if (a.weeks.every(w => w.lots === 0)) R = addDataRow(s2, R, ['該当なし', '', '', ''], st);
    else a.weeks.forEach(w => { R = addDataRow(s2, R, [w.label, w.lots, w.qty, Number((w.sec / 3600).toFixed(1))], st, [1, 2, 3]); });
    s2.getColumn(1).width = 18; s2.getColumn(2).width = 14; s2.getColumn(3).width = 12; s2.getColumn(4).width = 12;
    // 品目別実績
    const s3 = wb.addWorksheet('品目別実績');
    R = 1; R = titleRow(s3, R, `品目別 実績 (${monthTitle})`, 4); R++;
    R = addHeaderRow(s3, R, ['品目コード', '完了台数', '実工数(h)', '目標比(%)'], st);
    if (a.byModel.length === 0) R = addDataRow(s3, R, ['該当なし', '', '', ''], st);
    else a.byModel.forEach(m => { const ratio = (m.hasTarget && m.targetSec > 0) ? Number(((m.sec / m.targetSec) * 100).toFixed(1)) : '—'; R = addDataRow(s3, R, [m.model, m.qty, Number((m.sec / 3600).toFixed(1)), ratio], st, [1, 2, 3]); });
    s3.getColumn(1).width = 26; s3.getColumn(2).width = 12; s3.getColumn(3).width = 12; s3.getColumn(4).width = 12;
    // 作業者別
    const s4 = wb.addWorksheet('作業者別実績');
    R = 1; R = titleRow(s4, R, `作業者別 実績 (${monthTitle})`, 5); R++;
    R = addHeaderRow(s4, R, ['作業者', '完了台数', '実工数(h)', 'NG件数', '手直し回数'], st);
    if (a.byWorker.length === 0) R = addDataRow(s4, R, ['該当なし', '', '', '', ''], st);
    else a.byWorker.forEach(w => { R = addDataRow(s4, R, [w.name, w.qty, Number((w.sec / 3600).toFixed(1)), w.ng, w.rework], st, [1, 2, 3, 4]); });
    s4.getColumn(1).width = 16; for (let i = 2; i <= 5; i++) s4.getColumn(i).width = 12;
    // 不具合
    const s5 = wb.addWorksheet('不具合');
    R = 1; R = titleRow(s5, R, `不具合 (${monthTitle}) — ${q.defects.length}件`, 6); R++;
    R = addHeaderRow(s5, R, ['日付', '品目コード', '工程', '内容', '原因工程', '報告者'], st);
    if (q.defects.length === 0) R = addDataRow(s5, R, ['該当なし', '', '', '', '', ''], st);
    else q.defects.forEach(d => { R = addDataRow(s5, R, [fmtDate(d.timestamp), d.lot?.model || '', d.stepInfo?.title || '全体', d.label || '', d.causeProcess || '未指定', d.workerName || ''], st); });
    [14, 16, 16, 30, 12, 12].forEach((w, i) => { s5.getColumn(i + 1).width = w; });
    // 軽微不良
    const s6 = wb.addWorksheet('軽微不良');
    R = 1; R = titleRow(s6, R, `軽微不良 (${monthTitle}) — ${q.complaints.length}件`, 6); R++;
    R = addHeaderRow(s6, R, ['日付', '品目コード', '工程', 'カテゴリ', '内容', '報告者'], st);
    if (q.complaints.length === 0) R = addDataRow(s6, R, ['該当なし', '', '', '', '', ''], st);
    else q.complaints.forEach(c => { R = addDataRow(s6, R, [fmtDate(c.timestamp), c.lot?.model || '', c.stepInfo?.title || '全体', c.mainLabel, c.subLabel, c.workerName || ''], st); });
    [14, 16, 16, 16, 30, 12].forEach((w, i) => { s6.getColumn(i + 1).width = w; });
    // 気づき改善
    const s7 = wb.addWorksheet('気づき改善');
    R = 1; R = titleRow(s7, R, `気づき・改善 (${monthTitle}) — ${q.improvements.length}件`, 6); R++;
    R = addHeaderRow(s7, R, ['日付', '種類', '対象工程', '理由', '品目コード', '報告者'], st);
    if (q.improvements.length === 0) R = addDataRow(s7, R, ['該当なし', '', '', '', '', ''], st);
    else q.improvements.forEach(im => { R = addDataRow(s7, R, [fmtDate(im.timestamp), im.kindLabel, im.targetStepTitle || '—', im.reason, im.model || im.lot?.model || '—', im.workerName || ''], st); });
    [14, 12, 18, 32, 16, 12].forEach((w, i) => { s7.getColumn(i + 1).width = w; });
    // 目標時間更新
    const s8 = wb.addWorksheet('目標時間更新');
    R = 1; R = titleRow(s8, R, `目標時間の更新 (${monthTitle}) — ${targetUpdates.length}件`, 9); R++;
    R = addHeaderRow(s8, R, ['日時', '対象種別', '対象', '工程', '旧(秒)', '新(秒)', '戦略', 'エビデンス', '更新者'], st);
    if (targetUpdates.length === 0) R = addDataRow(s8, R, ['当月の更新なし', '', '', '', '', '', '', '', ''], st);
    else targetUpdates.forEach(u => {
      const ev = u.evidence ? `期間:${u.evidence.periodLabel || '—'} / ${u.evidence.validCount ?? '—'}件 / 平均${u.evidence.mean ?? '—'}s${u.evidence.stdDev != null ? ` / ±${u.evidence.stdDev}s` : ''}` : '—';
      R = addDataRow(s8, R, [fmtDateTime(u.timestamp), u.targetType === 'app' ? '外観図' : '品目コード', u.targetValue || '', `${u.category ? `[${u.category}] ` : ''}${u.title || ''}`, u.oldTime, u.newTime, u.strategyName || '—', ev, u.by || '—'], st, [4, 5]);
    });
    [18, 10, 16, 22, 9, 9, 12, 40, 12].forEach((w, i) => { s8.getColumn(i + 1).width = w; });
    // PDCA改善(改善カルテ)
    const s9 = wb.addWorksheet('PDCA改善');
    let R9 = 1;
    R9 = titleRow(s9, R9, `改善PDCA（${monthTitle}）`, 8); R9++;
    R9 = addDataRow(s9, R9, [`起票 ${pdcaData.createdN} / 実施 ${pdcaData.actedN} / 定着 ${pdcaData.effectiveN} / 効果なし ${pdcaData.noeffectN} / 進行中 ${pdcaData.runningN}`, '', '', '', '', '', '', ''], st);
    R9 = addDataRow(s9, R9, [`削減時間(当月確定分): ${pdcaData.savedHours >= 0.1 ? pdcaData.savedHours.toFixed(1) + 'h' : '—'} / 不具合減(月換算): ${pdcaData.defectCut || 0}件`, '', '', '', '', '', '', ''], st); R9++;
    R9 = addHeaderRow(s9, R9, ['品目コード', '工程', '主指標', '改善前', '実施後', '変化%', '判定', '実施日'], st);
    const monthCards9 = [...pdcaData.effective, ...pdcaData.noeffect];
    if (monthCards9.length === 0) R9 = addDataRow(s9, R9, ['当月に判定した改善はありません', '', '', '', '', '', '', ''], st);
    else monthCards9.forEach(c => {
      const v = c.verdictFrozen;
      R9 = addDataRow(s9, R9, [c.model || '—', c.stepTitle || c.stepKey || '—', PDCA_KPIS[c.kpi] || PDCA_KPIS.time, pdcaKpiDisplay(c.baseline, c.kpi || 'time'), pdcaKpiDisplay(c.afterFrozen, c.kpi || 'time'), v && v.deltaPct != null ? `${v.deltaPct > 0 ? '+' : ''}${v.deltaPct}%` : '—', PDCA_STATUS_META[c.status]?.label || '', fmtDate(c.actionDate)], st);
    });
    [16, 22, 14, 12, 12, 10, 16, 12].forEach((w, i) => { s9.getColumn(i + 1).width = w; });
    // 所感(s1 実績サマリーの末尾直下に置く。R は s8 構築後の値なので使うと指標表を破壊する=r1End基準にする)
    if (comment) { const cr = r1End + 1; const cell = s1.getRow(cr).getCell(1); s1.mergeCells(cr, 1, cr, 4); cell.value = `所感: ${comment}`; cell.alignment = { wrapText: true, vertical: 'top' }; cell.font = { italic: true }; }
    await downloadWb(wb, `月次業務実績_${selectedMonth}.xlsx`);
  };

  const downloadWb = async (wb, filename) => {
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // =====================================================================================
  // 画面 (UI)
  // =====================================================================================
  const Btn = ({ onClick, color, icon: Icon, children }) => (
    <button onClick={onClick} className={`px-3 py-2 rounded-lg text-sm font-bold text-white flex items-center gap-1.5 shadow-sm ${color}`}>
      <Icon className="w-4 h-4" /> {children}
    </button>
  );
  const a = actualData; const p = planData; const q = qualityData;

  return (
    <div data-fs="tables" className="h-full overflow-y-auto bg-slate-50 p-4">
      <div className="max-w-screen-xl mx-auto space-y-4">
        {/* ヘッダ */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4">
          <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2 mb-1"><FileText className="w-6 h-6 text-blue-600" /> 月次レポート <span className="text-xs font-normal text-slate-400">(会社提出用)</span></h2>
          <p className="text-xs text-slate-500 mb-3">対象月を選び、<b>月初の作業計画報告書</b>と<b>月末の業務実績報告書</b>を PDF / Excel で出力します。すべて実データに基づきます。</p>
          <div data-band="monthly-head" className="flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">対象月</label>
              <input type="month" value={selectedMonth} onChange={e => setSelectedMonth(e.target.value)} className="border border-slate-300 rounded px-3 py-1.5 font-bold text-slate-700" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">提出先</label>
              <input type="text" value={orgName} onChange={e => persistOrg(e.target.value)} onBlur={commitOrgDept} placeholder="例: ○○製作所" className="border border-slate-300 rounded px-3 py-1.5 text-sm w-48" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">グループ / 部署名</label>
              <input type="text" value={deptName} onChange={e => persistDept(e.target.value)} onBlur={commitOrgDept} placeholder="例: 品質保証部 検査課" className="border border-slate-300 rounded px-3 py-1.5 text-sm w-56" />
            </div>
            <div className="text-xs text-slate-500">作成者: <b className="text-slate-700">{currentUserName || '—'}</b> / 作成日: <b className="text-slate-700">{todayStr}</b></div>
            {/* 🧹 2026-09-07: 「出力:」だけの箱(本番実測 70px・中身47%)を、この対象月の行へ合体した(決まり1・3)。押す物・文言はそのまま。
                🧹 2026-09-08: ml-auto をやめた。max-w-screen-xl(1280px)で必ず2行目へ折り返し、その行の左に 659px(53%)の空きが
                出ていた(1366px で実測)。決まり1の⚠「内側の空きが幅の25%を超えたら直す」。
                ⚠ ml-auto をここへ戻さない(見張り: ui-density-parts-gaps.test.mjs UG1)。 */}
            <div data-band="monthly-export" className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-bold text-slate-600">出力:</span>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2 py-1 rounded">月初・作業計画</span>
                <Btn onClick={buildPlanPdf} color="bg-rose-600 hover:bg-rose-700" icon={Printer}>PDF</Btn>
                <Btn onClick={buildPlanExcel} color="bg-emerald-600 hover:bg-emerald-700" icon={FileSpreadsheet}>Excel</Btn>
              </div>
              <div className="w-px h-8 bg-slate-200" />
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-teal-700 bg-teal-50 px-2 py-1 rounded">月末・業務実績</span>
                <Btn onClick={buildActualPdf} color="bg-rose-600 hover:bg-rose-700" icon={Printer}>PDF</Btn>
                <Btn onClick={buildActualExcel} color="bg-emerald-600 hover:bg-emerald-700" icon={FileSpreadsheet}>Excel</Btn>
              </div>
            </div>
          </div>
        </div>

        {/* 所感 */}
        {/* 🧹 空欄が 150px を使っていた(本番実測)。入れ物を 88px 以下へ。中身は1文字も消していない(2026-09-07) */}
        <div data-tight="shokan" className="bg-white rounded-xl border border-slate-200 shadow-sm px-3 py-1.5">
          <label className="block text-xs font-bold text-slate-600 mb-1">所感 (実績報告書 §8 に記載 — 任意)</label>
          <textarea value={comment} onChange={e => setComment(e.target.value)} rows={2} placeholder="当月の総括・特記事項・次月への課題などを記入してください。" className="block w-full min-h-[2.75rem] border border-slate-300 rounded px-2 py-1 text-sm" />
        </div>

        {/* プレビュー: 2カラム */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* PLAN プレビュー */}
          <div className="bg-white rounded-xl border border-blue-200 shadow-sm overflow-hidden">
            <div className="bg-blue-600 text-white px-4 py-2.5 font-bold text-sm flex items-center gap-2"><FileText className="w-4 h-4" /> 月初レポート プレビュー</div>
            <div className="p-4 space-y-3">
              <div className="text-center font-bold text-slate-800 text-base">{planTitle}</div>
              <div className="grid grid-cols-3 gap-2">
                {[['予定ロット', p.lotCount, '件'], ['予定台数', p.totalQty, '台'], ['予定総工数', num1(p.totalHours), 'h'], ['週平均必要人数', num1(p.avgReqWorkers), '名'], ['在籍人数', effectiveWorkers, '名'], ['余力判定', p.capacityLabel, '']].map(([l, v, u], i) => (
                  <div key={i} className="border border-slate-200 rounded-lg p-2 text-center bg-slate-50">
                    <div className="text-xs text-slate-500">{l}</div>
                    <div className="text-lg font-black text-slate-800">{v}<span className="text-xs font-normal ml-0.5">{u}</span></div>
                  </div>
                ))}
              </div>
              <div className="text-xs text-slate-500 bg-indigo-50/60 border border-indigo-100 rounded px-2 py-1.5">
                実効直工キャパ <span className="font-bold text-slate-700">{teamCapacityWeekH.toFixed(1)}h/週</span>
                {factor !== 1 && <span className="text-indigo-600"> (間接込み係数 {factor.toFixed(2)})</span>}
                <span className="text-slate-400"> ・必要人数は間接作業を加味した値</span>
              </div>
              <div>
                <div className="text-xs font-bold text-slate-600 mb-1">週次計画</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead><tr className="bg-slate-100 text-slate-600"><th className="border border-slate-200 px-1.5 py-1">週</th><th className="border border-slate-200 px-1.5 py-1">ロット</th><th className="border border-slate-200 px-1.5 py-1">台数</th><th className="border border-slate-200 px-1.5 py-1">工数h</th><th className="border border-slate-200 px-1.5 py-1">必要人数</th><th className="border border-slate-200 px-1.5 py-1">残業/土曜</th></tr></thead>
                    <tbody>
                      {p.weeks.every(w => w.lots === 0) ? <tr><td colSpan={6} className="text-center text-slate-400 py-3">該当なし</td></tr> :
                        p.weeks.map((w, i) => {
                          const pl = p.weekPlans[i];
                          return (
                          <tr key={i} className="even:bg-slate-50"><td className="border border-slate-200 px-1.5 py-1 whitespace-nowrap">{w.label}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{w.lots}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{w.qty}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{num1(w.sec / 3600)}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{num1(p.weekReqs[i])}</td><td className={`border border-slate-200 px-1.5 py-1 text-right whitespace-nowrap ${pl && pl.over ? 'text-rose-700 font-bold' : 'text-slate-300'}`}>{pl && pl.over ? `残業${num1(pl.otClockH)}h${pl.satDays > 0 ? ` ＋土${pl.satDays}日` : ''}` : '—'}</td></tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
                {p.overflow.any ? (
                  <div className="mt-1.5 text-xs bg-rose-50 border border-rose-200 rounded px-2 py-1.5 text-rose-800">
                    当月をこなすには（通常勤務に加えて）: <span className="font-bold">残業 のべ {num1(p.overflow.otClockH)} h ＋ 土曜出勤 {p.overflow.satDays} 日</span> → これで全件処理可能
                  </div>
                ) : (
                  <div className="mt-1.5 text-xs bg-emerald-50 border border-emerald-200 rounded px-2 py-1.5 text-emerald-800">
                    通常勤務内で処理可能（残業・土曜は不要）
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs font-bold text-slate-600 mb-1">品目別 予定 (上位)</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead><tr className="bg-slate-100 text-slate-600"><th className="border border-slate-200 px-1.5 py-1 text-left">品目コード</th><th className="border border-slate-200 px-1.5 py-1">台数</th><th className="border border-slate-200 px-1.5 py-1">工数h</th></tr></thead>
                    <tbody>
                      {p.byModel.length === 0 ? <tr><td colSpan={3} className="text-center text-slate-400 py-3">該当なし</td></tr> :
                        p.byModel.slice(0, 6).map((m, i) => (
                          <tr key={i} className="even:bg-slate-50"><td className="border border-slate-200 px-1.5 py-1 truncate max-w-[140px]" title={m.model}>{m.model}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{m.qty}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{num1(m.sec / 3600)}</td></tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {(p.overdueCount > 0 || p.noDueInfo > 0) && (
                <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
                  {p.overdueCount > 0 && <div>納期超過: {p.overdueCount}件 ({num1(p.overdueSec / 3600)}h)</div>}
                  {p.noDueInfo > 0 && <div>納期未設定(進行中): {p.noDueInfo}件 — 計画対象外</div>}
                </div>
              )}
            </div>
          </div>

          {/* ACTUAL プレビュー */}
          <div className="bg-white rounded-xl border border-teal-200 shadow-sm overflow-hidden">
            <div className="bg-teal-600 text-white px-4 py-2.5 font-bold text-sm flex items-center gap-2"><FileText className="w-4 h-4" /> 月末レポート プレビュー</div>
            <div className="p-4 space-y-3">
              <div className="text-center font-bold text-slate-800 text-base">{actualTitle}</div>
              <div className="grid grid-cols-3 gap-2">
                {[['完了ロット', a.lotCount, '件'], ['完了台数', a.totalQty, '台'], ['実総工数', num1(a.totalHours), 'h'], ['稼働作業者', a.activeWorkerCount, '名'], ['1人当工数', a.activeWorkerCount ? num1(a.perWorkerHours) : '—', 'h'], ['直工比率', directIndirect.hasData ? num1(directIndirect.directPct) : '—', directIndirect.hasData ? '%' : '']].map(([l, v, u], i) => (
                  <div key={i} className="border border-slate-200 rounded-lg p-2 text-center bg-slate-50">
                    <div className="text-xs text-slate-500">{l}</div>
                    <div className="text-lg font-black text-slate-800">{v}<span className="text-xs font-normal ml-0.5">{u}</span></div>
                  </div>
                ))}
              </div>
              <div>
                <div className="text-xs font-bold text-slate-600 mb-1">週次実績</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead><tr className="bg-slate-100 text-slate-600"><th className="border border-slate-200 px-1.5 py-1">週</th><th className="border border-slate-200 px-1.5 py-1">完了ロット</th><th className="border border-slate-200 px-1.5 py-1">台数</th><th className="border border-slate-200 px-1.5 py-1">実工数h</th></tr></thead>
                    <tbody>
                      {a.weeks.every(w => w.lots === 0) ? <tr><td colSpan={4} className="text-center text-slate-400 py-3">該当なし</td></tr> :
                        a.weeks.map((w, i) => (
                          <tr key={i} className="even:bg-slate-50"><td className="border border-slate-200 px-1.5 py-1 whitespace-nowrap">{w.label}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{w.lots}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{w.qty}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{num1(w.sec / 3600)}</td></tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <div className="text-xs font-bold text-slate-600 mb-1">作業者別 実績 (上位)</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead><tr className="bg-slate-100 text-slate-600"><th className="border border-slate-200 px-1.5 py-1 text-left">作業者</th><th className="border border-slate-200 px-1.5 py-1">台数</th><th className="border border-slate-200 px-1.5 py-1">工数h</th>{a.hasNgRework && <th className="border border-slate-200 px-1.5 py-1">NG</th>}{a.hasNgRework && <th className="border border-slate-200 px-1.5 py-1">手直し</th>}</tr></thead>
                    <tbody>
                      {a.byWorker.length === 0 ? <tr><td colSpan={a.hasNgRework ? 5 : 3} className="text-center text-slate-400 py-3">該当なし</td></tr> :
                        a.byWorker.slice(0, 6).map((w, i) => (
                          <tr key={i} className="even:bg-slate-50"><td className="border border-slate-200 px-1.5 py-1">{w.name}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{w.qty}</td><td className="border border-slate-200 px-1.5 py-1 text-right">{num1(w.sec / 3600)}</td>{a.hasNgRework && <td className="border border-slate-200 px-1.5 py-1 text-right">{w.ng}</td>}{a.hasNgRework && <td className="border border-slate-200 px-1.5 py-1 text-right">{w.rework}</td>}</tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="border border-rose-200 bg-rose-50 rounded-lg p-2 text-center"><div className="text-xs text-rose-600">不具合</div><div className="text-lg font-black text-rose-700">{q.defects.length}<span className="text-xs font-normal">件</span></div></div>
                <div className="border border-purple-200 bg-purple-50 rounded-lg p-2 text-center"><div className="text-xs text-purple-600">軽微不良</div><div className="text-lg font-black text-purple-700">{q.complaints.length}<span className="text-xs font-normal">件</span></div></div>
                <div className="border border-indigo-200 bg-indigo-50 rounded-lg p-2 text-center"><div className="text-xs text-indigo-600">気づき改善</div><div className="text-lg font-black text-indigo-700">{q.improvements.length}<span className="text-xs font-normal">件</span></div></div>
              </div>
              {/* 改善PDCA(改善カルテ) 当月サマリー */}
              <div className="mt-2 border border-emerald-200 bg-emerald-50/60 rounded-lg p-2">
                <div className="text-xs font-bold text-emerald-800 mb-1 flex items-center gap-1"><ClipboardList className="w-3.5 h-3.5"/> 改善PDCA（当月）</div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-center">
                  <div className="bg-white rounded p-1"><div className="text-xs text-slate-500">起票</div><div className="text-base font-black text-slate-700">{pdcaData.createdN}</div></div>
                  <div className="bg-white rounded p-1"><div className="text-xs text-slate-500">実施</div><div className="text-base font-black text-blue-700">{pdcaData.actedN}</div></div>
                  <div className="bg-white rounded p-1"><div className="text-xs text-slate-500">定着</div><div className="text-base font-black text-emerald-700">{pdcaData.effectiveN}</div></div>
                  <div className="bg-white rounded p-1"><div className="text-xs text-slate-500">削減(確定分)</div><div className="text-sm font-black text-emerald-700">{pdcaData.savedHours >= 0.1 ? `${pdcaData.savedHours.toFixed(1)}h` : '—'}</div></div>
                  <div className="bg-white rounded p-1"><div className="text-xs text-slate-500">不具合減(月)</div><div className="text-base font-black text-rose-700">{pdcaData.defectCut || 0}</div></div>
                </div>
                <div className="text-xs text-slate-500 mt-1">進行中 {pdcaData.runningN}件 ・ 効果なし完了 {pdcaData.noeffectN}件</div>
              </div>
              <div className="text-xs text-slate-600">
                <span className="font-bold">当月の目標時間更新:</span> {targetUpdates.length > 0 ? `${targetUpdates.length}件` : 'なし'}
                {targetUpdates.length > 0 && <span className="text-slate-400"> (詳細はPDF/Excel §6)</span>}
              </div>
            </div>
          </div>
        </div>
        <div className="text-xs text-slate-400 text-center pb-4">※ プレビューは主要な表のみを表示しています。完全版 (注記・全明細・品質詳細・目標時間更新一覧) は PDF / Excel に含まれます。</div>
      </div>
    </div>
  );
};

export { MonthlyReportView };
