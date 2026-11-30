// 目的: 「分析」 札の入れ物(最上位の画面) 達成率・目標・工程分析・改善カード・成長・工数金額・提出前チェックなど分析のモードを切り替えて出す(目標の道具箱 GOAL_KIT を同居)
// 入力: props(lots・logs・workers・saveData・deleteData・settings・saveSettings・currentUserName・minorReports・indirectWork・improvements・observationPlans・templates・notes・announcements・strictModeHistory・onRestore・db・anomalies・onGoOptimize・wide・onToggleWide・parentTabs)
// 出力: 画面(分析のモードの切替と、各モードの画面)。保存・復元は props の関数経由
// 呼ぶ人: src/App.jsx(activeTab が 'analysis' の時)
// 触る外の物: 各モードの画面が持つ(保存は props の関数・読みは DATA(db) 経由)。この入れ物自体は Firestore を直接は読まない
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析の全モード(scripts/shot-parts-k9.mjs の 25 場面)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { Filter, CalendarDays, Pencil, X, TrendingUp, Activity, BarChart3, Target, ClipboardCheck, AlertTriangle, Megaphone, Users, Zap, ShieldCheck, ClipboardList, FileText, FileSpreadsheet, Printer, Minimize2, Maximize2, Tag, CheckSquare, User, Trash2, Lightbulb, Layers, Timer, CheckCircle2 } from 'lucide-react';
import { resolveItemName } from '../../domain/itemMaster.js';
import { settleSaveBriefly, mayCloseAfterSave, SAVE_REFUSED_MESSAGE } from '../../domain/settleSave.js';
import { intWritePatch, intDeletePatch } from '../../domain/interruptionLog.js';
import ReworkAnalysisPanel from '../../ReworkAnalysisPanel.jsx';
import MinorReportLedgerModal from '../../MinorReportLedgerModal.jsx';
import { taskTimeQualityOf, hasUsableInterval } from '../../domain/taskTimeQuality.js';
import { MarkedPhoto } from '../../workscreen/DefectPhotoMarks.jsx';
import { isDirectOther } from '../../domain/directWork.js';
import { GoalLayerView } from '../../goal/GoalLayerView.jsx';
import RotaryMeasurementsPanel from '../../RotaryMeasurements.jsx';
import { loadExcelJS } from '../../platform/excelJsLoader.js';
import { formatTime } from '../../domain/formatTime.js';
import { localYM } from '../../domain/localYM.js';
import { lotOnceKeysOf } from '../../domain/lotOnce.js';
import { toMsAny, isStatTask, measureWindow, getEffectiveTargetTime } from '../../domain/measureWindow.js';
import { modelGroupsOf } from '../../domain/modelGroups.js';
import { pdcaFmtSec } from '../../domain/pdcaFormat.js';
import { DEFAULT_DEFECT_PROCESS_OPTIONS } from '../../domain/settingsDefaultOptions.js';
import { calculateLotEstimatedTime } from '../../domain/lotEstimatedTime.js';
import { localYMD } from '../../domain/ymdCsv.js';
import { isAutoStep } from '../../platform/stepMasterIndex.js';
import { AchievementRateView } from './AchievementRateView.jsx';
import { AIDeepAnalysisSection } from './AIDeepAnalysisSection.jsx';
import { ANALYSIS_GROUPS } from './analysisGroups.js';
import { DataExportCenter } from './DataExportCenter.jsx';
import { LotTimeTable } from './LotTimeTable.jsx';
import { ManagerDashboard } from './ManagerDashboard.jsx';
import { MonthlyReportView } from './MonthlyReportView.jsx';
import { profitRanking, crossStepRanking, enumerateModelTplSteps } from './profitRanking.js';
import { GrowthView } from './GrowthView.jsx';
import { DATA } from '../../platform/dataWindow.js';
import { AuditBackupPanel } from './AuditBackupPanel.jsx';
import { KpiDetailView } from './KpiDetailView.jsx';
import { ProcessInsightsTab } from './ProcessInsightsTab.jsx';
import { EmptyDataHint } from './EmptyDataHint.jsx';
import { ImprovementCardsPanel } from './ImprovementCardsPanel.jsx';
import { ProcessAnalysisView } from './ProcessAnalysisView.jsx';

// 🎯 P166 年間目標タブへ渡す計算(App の中の同じ関数を渡す・2つ持たない)。
const GOAL_KIT = { toMsAny, isStatTask, profitRanking, crossStepRanking, measureWindow, modelGroupsOf, enumerateModelTplSteps, pdcaFmtSec, loadExcelJS };

const AnalysisView = ({ lots, logs, workers, saveData, deleteData = null, settings, saveSettings, currentUserName = '', minorReports = [], indirectWork = [], improvements = [], observationPlans = [], templates = [], notes = [], announcements = [], strictModeHistory = [], onRestore = null, db = null, anomalies = [], onGoOptimize = null, wide = false, onToggleWide = null, parentTabs = null }) => {
  // デフォルトは process (工程改善分析)。旧 'daily' は全体進捗タブと重複していたため削除済み
  const [showLedger, setShowLedger] = useState(false); // 📒 軽微不良・改善 台帳の窓
  const [activeMode, setActiveMode] = useState('process-analysis'); // 既定=工程分析(データを見る土台)。グループは activeMode から導出
  const activeGroup = ANALYSIS_GROUPS.find(g => g.tabs.some(t => t.k === activeMode)) || ANALYSIS_GROUPS[0];
  const [selectedModel, setSelectedModel] = useState('all');
  const [targetTolerance, setTargetTolerance] = useState(20); // % for USL/LSL (analysisData の Excel/PDF 出力で使用)
  // 旧 filterMode/filterStartDate/filterEndDate と isInFilterPeriod は削除。
  // 全タブ共通で defectFilter* と isInDefectPeriod を使う。
  const [defectFilterMonth, setDefectFilterMonth] = useState(localYM(new Date()));
  const [defectFilterMode, setDefectFilterMode] = useState('month');
  const [defectFilterStart, setDefectFilterStart] = useState(localYMD(new Date()).slice(0, 8) + '01');
  const [defectFilterEnd, setDefectFilterEnd] = useState(localYMD(new Date()));
  // ===== 🔎 P043 期間のほかの絞り込み(製品 32567〜 を写した)。端末ローカルの表示条件(人の判断ではない)
  //   ⚠センチネルは 'all'。dimText だけは空文字が「未指定」。
  const [dimModel, setDimModel] = useState('all');   // 値=品目コード
  const [dimStep, setDimStep] = useState('all');
  const [dimCause, setDimCause] = useState('all');   // 原因工程。不具合タブのみ
  const [dimLabel, setDimLabel] = useState('all');   // 内容カテゴリ(完全一致)
  const [dimText, setDimText] = useState('');        // 内容のフリーワード(部分一致)
  const [dimSrc, setDimSrc] = useState('all');       // 出所 'all'|'interruption'|'ng'|'minor'
  const clearDims = () => { setDimModel('all'); setDimStep('all'); setDimCause('all'); setDimLabel('all'); setDimText(''); setDimSrc('all'); };
  // ⚠正規化はここ1か所。集計のバケツ名とフィルタの比較値を同じ文字列にする
  const normModel = (v) => (v && String(v).trim()) || '不明';
  const normStep = (v) => (v && String(v).trim()) || '全体';
  const normCause = (v) => (v && String(v).trim()) || '未指定';
  const mainLabelOf = (v) => (String(v || '').split(' : ')[0].trim()) || 'その他';
  const normText = (v) => String(v || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const dimTextQ = normText(dimText);
  // ⚠絞るのはソースの入口(当期・前期間・月別推移を同時に絞る)
  const matchesDefectDim = (row) => {
    if (dimSrc !== 'all' && (row._src || 'interruption') !== dimSrc) return false;
    if (dimModel !== 'all' && normModel(row.model) !== dimModel) return false;
    if (dimStep !== 'all' && normStep(row.stepTitle) !== dimStep) return false;
    if (dimCause !== 'all' && normCause(row.causeProcess) !== dimCause) return false;
    if (dimLabel !== 'all' && mainLabelOf(row.label) !== dimLabel) return false;
    if (dimTextQ && !normText(row.label).includes(dimTextQ)) return false;
    return true;
  };
  const matchesSoftDim = (row) => {
    if (dimSrc !== 'all' && (row._src || 'interruption') !== dimSrc) return false;
    if (dimModel !== 'all' && normModel(row.model) !== dimModel) return false;
    if (dimStep !== 'all' && normStep(row.stepTitle) !== dimStep) return false;
    if (dimLabel !== 'all' && mainLabelOf(row.label) !== dimLabel) return false;
    if (dimTextQ && !normText(row.label).includes(dimTextQ)) return false;
    return true;
  };
  // 気づき・改善: 内容カテゴリは当てない(区切りが全角「：」で mainLabelOf と一致しない)
  const matchesImproveDim = (row) => {
    if (dimSrc !== 'all' && (row._src || 'interruption') !== dimSrc) return false;
    if (dimModel !== 'all' && normModel(row.model) !== dimModel) return false;
    if (dimStep !== 'all' && normStep(row.stepTitle) !== dimStep) return false;
    if (dimTextQ && !normText(row.label).includes(dimTextQ)) return false;
    return true;
  };
  const isInDefectPeriod = (timestamp) => {
    if (!timestamp) return false;
    const d = new Date(timestamp);
    if (defectFilterMode === 'month') {
      try { return localYM(d) === defectFilterMonth; } catch { return false; }
    }
    const startMs = new Date(defectFilterStart + 'T00:00:00').getTime();
    const endMs = new Date(defectFilterEnd + 'T23:59:59').getTime();
    return d.getTime() >= startMs && d.getTime() <= endMs;
  };
  const isInFilterPeriod = (timestamp) => {
    // analysisData は status==='completed' な lot を扱う。timestamp なしは true (除外しない)。
    if (!timestamp) return true;
    return isInDefectPeriod(timestamp);
  };
  // 2026-08-30 直した所(製品検査アプリと同じ物を同時に直した):
  //   analysisData の deps に期間の4つが入っていなかった。
  //   ① 中では isInFilterPeriod → isInDefectPeriod が defectFilterMode/Month/Start/End を読んでいる
  //   ② lots は親の useMemo なので**参照が安定** = 月を変えても deps が変わらない
  //   ③ よって月を変えても前の期間の集計を返し続ける。
  //   ⚠この部品アプリ側は警告が見えていた(製品側は規則名なしの `// eslint-disable-line` で
  //     警告ごと消えていた)。見えていても誰も見ていなかった、という所が同じ。
  //   兄弟の defectStats/complaintStats は下で4つとも並べてある。ここだけ外れていた。
  //
  // 🚨 ただし **いま画面には出ていない**(2026-08-30 実測):
  //   analysisData を使うのは activeMode === 'process' の3か所(画面・Excel・PDF)だけ。
  //   だが ANALYSIS_GROUPS のタブに 'process' は無く、activeMode の初期値は 'process-analysis'、
  //   setActiveMode に渡るのはタブ一覧の t.k と 'pdca' だけ。つまり 'process' へは到達しない。
  //   → 実害は出ていない。**眠っている欠陥**を、起きた時に正しい様に直しただけ。
  //   ⚠残すのか消すのかは別の判断。勝手に消さず人に諮る事。
  //   → 期間を1本の文字列にまとめて deps に入れる(文字列なので毎レンダー新しい参照にならない)。
  //   🚨片方のアプリだけ直さない事。製品検査アプリ側も同じ日に直してある。
  const defectPeriodKey = `${defectFilterMode}|${defectFilterMonth}|${defectFilterStart}|${defectFilterEnd}`;

  // 前期間 (前月 or 同じ長さの直前期間) を計算するヘルパー — defectStats/complaintStats より前に定義必須 (TDZ 回避)
  const getPrevPeriodChecker = () => {
    if (defectFilterMode === 'month') {
      const [yStr, mStr] = (defectFilterMonth || '').split('-');
      const y = Number(yStr), m = Number(mStr);
      if (!y || !m) return () => false;
      const prevDate = new Date(y, m - 2, 1); // 前月
      const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth()+1).padStart(2,'0')}`;
      return (ts) => {
        if (!ts) return false;
        try { return localYM(new Date(ts)) === prevYm; } catch { return false; }
      };
    }
    const startMs = new Date(defectFilterStart + 'T00:00:00').getTime();
    const endMs = new Date(defectFilterEnd + 'T23:59:59').getTime();
    const span = endMs - startMs;
    const prevEnd = startMs - 1;
    const prevStart = prevEnd - span;
    return (ts) => {
      if (!ts) return false;
      const t = new Date(ts).getTime();
      return t >= prevStart && t <= prevEnd;
    };
  };


  const analysisData = useMemo(() => {
    // Basic filtering
    let filtered = lots.filter(l => (l.status === 'completed' || l.location === 'completed') && isInFilterPeriod(toMsAny(l.completedAt) || toMsAny(l.updatedAt) || l.createdAt));
    if (selectedModel !== 'all') {
        filtered = filtered.filter(l => l.model === selectedModel);
    }
    
    // Group by Model for Distribution
    const modelStats = {};
    filtered.forEach(lot => {
        if (!modelStats[lot.model]) modelStats[lot.model] = { times: [], target: 0 };
        
        const totalQty = lot.quantity || 1;
        let unitTimes = [];

        if (lot.tasks) {
            // Custom Mode: Sum up durations for each unit across all steps
            // structure: "stepIdx-unitIdx": { duration: ... }
            const unitTotals = {};
            Object.entries(lot.tasks).forEach(([key, task]) => {
                if (task.status === 'completed') {
                    if (key.includes('-lot-')) return; // ロット1回工程は台単位の分布に混ぜない (幻のunit'lot'防止)
                    const [_, uIdx] = key.split('-');
                    unitTotals[uIdx] = (unitTotals[uIdx] || 0) + task.duration;
                }
            });
            unitTimes = Object.values(unitTotals);
        } else {
            // Sequential Mode: Total time / Quantity (Distributed equally)
            const totalTimeSec = (lot.totalWorkTime || 0) / 1000;
            const avgTime = totalTimeSec / totalQty;
            unitTimes = Array(totalQty).fill(avgTime);
        }

        // Add to stats (実績側で lot-once を除外しているため、目標も lotOnce 分を除いて1台あたりに揃える)
        const lotOnceTargetSec = (lot.steps || []).reduce((s, st) => s + (st?.lotOnce ? getEffectiveTargetTime(st, lot.model, null) : 0), 0);
        const target = (calculateLotEstimatedTime(lot) - lotOnceTargetSec) / totalQty; // Target per unit
        
        if (target > 0) {
            modelStats[lot.model].target = target;
            modelStats[lot.model].times.push(...unitTimes);
        }
    });

    // Calculate CPK & Histogram
    const reports = Object.keys(modelStats).map(model => {
        const { times, target } = modelStats[model];
        if (times.length < 2) return null;

        const avg = times.reduce((a,b)=>a+b,0) / times.length;
        const variance = times.reduce((a,b)=>a + Math.pow(b-avg, 2), 0) / (times.length - 1);
        const stdDev = Math.sqrt(variance);

        const usl = target * (1 + targetTolerance/100);
        const lsl = target * (1 - targetTolerance/100);

        // stdDev 0 (全データ同一値) のゼロ除算/Infinity 回避
        let cpk;
        if (!Number.isFinite(stdDev) || stdDev === 0) {
            // 完全に揃っているか、計算不能。USL/LSL 範囲内なら 999、外なら 0 として表示用に正規化
            cpk = (avg >= lsl && avg <= usl) ? 999 : 0;
        } else {
            const cpu = (usl - avg) / (3 * stdDev);
            const cpl = (avg - lsl) / (3 * stdDev);
            cpk = Math.min(cpu, cpl);
            if (!Number.isFinite(cpk)) cpk = 0;
        }

        // Histogram buckets
        const min = Math.min(...times);
        const max = Math.max(...times);
        const step = (max - min) / 10 || 1;
        const buckets = Array(10).fill(0);
        times.forEach(t => {
            const idx = Math.min(Math.floor((t - min) / step), 9);
            buckets[idx]++;
        });

        return { model, avg, stdDev, cpk, target, count: times.length, buckets, min, max, step };
    }).filter(Boolean);

    return reports;
    // ⚠defectPeriodKey = 期間の4つをまとめた文字列(上で作っている)。これが無いと期間が効かない。
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isInFilterPeriod は毎レンダー作り直される関数。中身が読む値は defectPeriodKey で代表させている
  }, [lots, selectedModel, targetTolerance, defectPeriodKey]);

  // Daily Worker Progress
  const workerProgress = useMemo(() => {
     return workers.map(w => {
         const todayPlanned = lots.filter(l => l.location === 'planned' && l.workerId === w.id);
         const todayDone = lots.filter(l => l.location === 'completed' && l.workerId === w.id); // In reality, filter by date
         
         const plannedSec = todayPlanned.reduce((a,l) => a + calculateLotEstimatedTime(l), 0);
         const doneSec = todayDone.reduce((a,l) => a + calculateLotEstimatedTime(l), 0); // Use estimated for progress base
         const actualDoneSec = todayDone.reduce((a,l) => a + (l.totalWorkTime||0)/1000, 0);

         return { ...w, plannedSec, doneSec, actualDoneSec };
     });
  }, [lots, workers]);

  // --- Defect Analysis ---
  // ※ defectFilter* と isInDefectPeriod は冒頭で定義済 (analysisData より前に必要なため)
  const [expandedDefectImage, setExpandedDefectImage] = useState(null);
  const [editModal, setEditModal] = useState({ isOpen: false, type: null, data: null, lotId: null });
  // ⚠送っている間は押させない(二度押しで同じ修正を2回投げる)。閉じるのは届いてから。
  const [savingEdit, setSavingEdit] = useState(false);
  const [editLabel, setEditLabel] = useState('');
  const [editCauseProcess, setEditCauseProcess] = useState('');
  const [editPhotos, setEditPhotos] = useState([]);
  const defectProcessOptions = settings?.defectProcessOptions || DEFAULT_DEFECT_PROCESS_OPTIONS;

  const defectStats = useMemo(() => {
    let totalCompletedLots = 0;
    let defectLotCount = 0;
    // 🚨 2026-08-23: 不具合率の分子。分母(totalCompletedLots)と同じ母集団=「期間内に完了したロット」だけ数える。
    //   defectLotCount は作業中・一時停止・待機のロットも含むので、率の分子には使えない(100%超えが出ていた)。
    let defectCompletedLotCount = 0;
    const defects = [];
    const modelCounts = {};
    const stepCounts = {};
    const workerCounts = {};
    const processCounts = {};
    const monthlyCounts = {}; // YYYY-MM → count (期間フィルタ内のみ。trendには使わない)
    const monthlyCountsAll = {}; // YYYY-MM → count (全期間。月別推移グラフ=直近12ヶ月はこちらを使う=期間フィルタで潰れない)
    let prevCount = 0;
    const isInPrev = getPrevPeriodChecker();

    lots.forEach(lot => {
      // 完了時刻を最優先(updatedAtはserverTimestampで編集の度に動く+Firestore Timestampは要数値化)。
      const lotTime = toMsAny(lot.completedAt) || toMsAny(lot.updatedAt) || toMsAny(lot.entryAt) || toMsAny(lot.createdAt);
      // 前期間カウント (件数比較用) + 月別推移用の全期間カウント (期間フィルタに依存しない)
      const lotDefectsAll = (lot.interruptions || []).filter(i => i.type === 'defect' && matchesDefectDim({ _src: 'interruption', model: lot.model, stepTitle: i.stepInfo ? i.stepInfo.title : '', causeProcess: i.causeProcess, label: i.label })); // 🔎 P043
      lotDefectsAll.forEach(d => {
        if (isInPrev(d.timestamp)) prevCount++;
        if (d.timestamp) { const dd = new Date(d.timestamp); const ym = `${dd.getFullYear()}-${String(dd.getMonth()+1).padStart(2,'0')}`; monthlyCountsAll[ym] = (monthlyCountsAll[ym] || 0) + 1; }
      });
      // 率の分母(完了ロット数)はロット完了月で数える。※不具合自体は下で「不具合のtimestamp」で期間を絞る。
      const isCompletedLot = (lot.status === 'completed' || lot.location === 'completed');
      const lotInPeriod = isInDefectPeriod(lotTime);
      if (lotInPeriod && isCompletedLot && (dimModel === 'all' || normModel(lot.model) === dimModel)) totalCompletedLots++; // 🔎 P043 分母は品目コードでだけ絞れる
      // 不具合は「不具合自身の発生時刻」で期間フィルタする (ロットの updatedAt で丸ごと落とさない=登録したのに出ないバグの根本対策。complaintStats と対称)。
      const lotDefects = lotDefectsAll.filter(d => isInDefectPeriod(d.timestamp));
      if (lotDefects.length > 0) {
        defectLotCount++; // ← 全状態のロット(作業中・一時停止も含む)。一覧・品目別/工程別の件数は今まで通り全部拾う=隠さない。
        // 🚨 2026-08-23: 率の分子だけは分母と同じ母集団(期間内に完了したロット)で数え直す。
        if (lotInPeriod && isCompletedLot) defectCompletedLotCount++;
        lotDefects.forEach(d => {
          // workerName が ID(過去データ)でも名前に解決して表示・集計する
          const wname = (workers.find(x => x.id === d.workerName)?.name) || d.workerName || '不明';
          defects.push({ ...d, lot, workerName: wname });
          const m = lot.model || '不明';
          modelCounts[m] = (modelCounts[m] || 0) + 1;
          const st = d.stepInfo ? d.stepInfo.title : '全体';
          stepCounts[st] = (stepCounts[st] || 0) + 1;
          workerCounts[wname] = (workerCounts[wname] || 0) + 1;
          const cp = d.causeProcess || '未指定';
          processCounts[cp] = (processCounts[cp] || 0) + 1;
          if (d.timestamp) {
            const dd = new Date(d.timestamp);
            const ym = `${dd.getFullYear()}-${String(dd.getMonth()+1).padStart(2,'0')}`;
            monthlyCounts[ym] = (monthlyCounts[ym] || 0) + 1;
          }
        });
      }
    });

    // 不具合率 = 期間内に完了したロットのうち不具合が出たロット ÷ 期間内に完了したロット。
    // ⚠戻り値は必ず **数値**。以前は分母>0で文字列(.toFixed)・分母0で数値0 を返しており、Excel に文字として入って足し算できなかった。
    const defectRate = totalCompletedLots > 0 ? Number(((defectCompletedLotCount / totalCompletedLots) * 100).toFixed(1)) : 0;
    const sortObj = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
    // 月別推移: 直近 12ヶ月
    const trendMonths = [];
    {
      const now = new Date();
      for (let i = 11; i >= 0; i--) {
        const dd = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const ym = `${dd.getFullYear()}-${String(dd.getMonth()+1).padStart(2,'0')}`;
        trendMonths.push({ ym, label: `${dd.getMonth()+1}月`, count: monthlyCountsAll[ym] || 0 });
      }
    }
    const diff = defects.length - prevCount;
    const diffRate = prevCount > 0 ? ((diff / prevCount) * 100) : (defects.length > 0 ? 100 : 0);
    return { totalCompletedLots, defectLotCount, defectCompletedLotCount, totalDefects: defects.length, defectRate, defects: defects.sort((a, b) => b.timestamp - a.timestamp), models: sortObj(modelCounts), steps: sortObj(stepCounts), workers: sortObj(workerCounts), processes: sortObj(processCounts), trendMonths, prevCount, diff, diffRate, srcSeen: ['interruption'] };
  }, [lots, workers, defectFilterMonth, defectFilterMode, defectFilterStart, defectFilterEnd, dimModel, dimStep, dimCause, dimLabel, dimText, dimSrc]); // eslint-disable-line react-hooks/exhaustive-deps

  const complaintStats = useMemo(() => {
    const complaints = [];
    const labelCounts = {};
    const stepCounts = {};
    const workerCounts = {};
    const modelCounts = {};
    const monthlyCounts = {}; // YYYY-MM → count (期間フィルタ内のみ)
    const monthlyCountsAll = {}; // YYYY-MM → count (全期間。月別推移グラフ=直近12ヶ月はこちらを使う)
    const dayCounts = {}; // YYYY-MM-DD → count (1日平均算出用)
    let minTs = Infinity, maxTs = -Infinity;
    let prevCount = 0;
    const isInPrev = getPrevPeriodChecker();
    const complaintSrcSeen = new Set(); // 🔎 P043 実際に合流した出所

    lots.forEach(lot => {
      const lotComplaints = (lot.interruptions || []).filter(i => i.type === 'complaint').map(i => ({ ...i, _src: 'interruption' }));
      // カスタムモードの NG判定(理由あり) を軽微不良として合成する(製品と同じ)。
      //   task.ngReason はどの集計にも入っておらず、「NG→理由記入」した分が丸ごと欠けていた。元データは変えず読むだけ。
      const _steps = lot.steps || [];
      const _titleForKey = (key) => { for (const s of _steps) { if (s?.id && String(key).startsWith(`${s.id}-`)) return s.title || '全体'; } const m = /^(\d+)-/.exec(String(key)); if (m && _steps[+m[1]]) return _steps[+m[1]].title || '全体'; return '全体'; };
      const ngComplaints = Object.entries(lot.tasks || {})
        .filter(([, t]) => t && typeof t.ngReason === 'string' && t.ngReason.trim())
        .map(([key, t]) => ({ id: `ng:${lot.id}:${key}`, type: 'complaint', _src: 'ng', source: 'NG判定', label: t.ngReason.trim(), timestamp: toMsAny(t.ngAt) || toMsAny(t.endTime) || null, stepInfo: { title: _titleForKey(key) }, workerName: t.workerName || '' }));
      [...lotComplaints, ...ngComplaints].forEach(c => {
        complaintSrcSeen.add(c._src || 'interruption');
        if (!matchesSoftDim({ _src: c._src, model: lot.model, stepTitle: c.stepInfo ? c.stepInfo.title : '', label: c.label })) return; // 🔎 P043
        // 月別推移用の全期間カウント (期間フィルタに依存しない)
        if (c.timestamp) { const d0 = new Date(c.timestamp); const ym0 = `${d0.getFullYear()}-${String(d0.getMonth()+1).padStart(2,'0')}`; monthlyCountsAll[ym0] = (monthlyCountsAll[ym0] || 0) + 1; }
        if (isInDefectPeriod(c.timestamp)) {
          const wname = (workers.find(x => x.id === c.workerName)?.name) || c.workerName || '不明';
          complaints.push({ ...c, lot, workerName: wname });
          const mainLabel = (c.label || '').split(' : ')[0] || 'その他';
          labelCounts[mainLabel] = (labelCounts[mainLabel] || 0) + 1;
          const st = c.stepInfo ? c.stepInfo.title : '全体';
          stepCounts[st] = (stepCounts[st] || 0) + 1;
          workerCounts[wname] = (workerCounts[wname] || 0) + 1;
          const m = lot.model || '不明';
          modelCounts[m] = (modelCounts[m] || 0) + 1;
          if (c.timestamp) {
            const d = new Date(c.timestamp);
            const ym = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
            const ymd = `${ym}-${String(d.getDate()).padStart(2,'0')}`;
            monthlyCounts[ym] = (monthlyCounts[ym] || 0) + 1;
            dayCounts[ymd] = (dayCounts[ymd] || 0) + 1;
            if (c.timestamp < minTs) minTs = c.timestamp;
            if (c.timestamp > maxTs) maxTs = c.timestamp;
          }
        } else if (isInPrev(c.timestamp)) {
          prevCount++;
        }
      });
    });

    // 台帳(minor_reports)の軽微不良も合流(ロット非依存の単独記録・いつでも登録した分)。
    (minorReports || []).filter(r => r && r.type === 'complaint').forEach(r => {
      const lot = { id: r.id, model: r.model || '不明', modelText: r.modelText || '', orderNo: r.orderNo || '' };
      const c = { id: r.id, _src: 'minor', type: 'complaint', label: r.content || '', timestamp: toMsAny(r.timestamp), stepInfo: r.stepTitle ? { title: r.stepTitle } : null, workerName: r.workerName || '', source: '台帳', sample: !!r.sample };
      complaintSrcSeen.add('minor');
      if (!matchesSoftDim({ _src: 'minor', model: r.model, stepTitle: r.stepTitle, label: c.label })) return; // 🔎 P043
      if (c.timestamp) { const d0 = new Date(c.timestamp); const ym0 = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}`; monthlyCountsAll[ym0] = (monthlyCountsAll[ym0] || 0) + 1; }
      if (isInDefectPeriod(c.timestamp)) {
        const wname = (workers.find(x => x.id === c.workerName)?.name) || c.workerName || '不明';
        complaints.push({ ...c, lot, workerName: wname });
        const mainLabel = ((c.label || '').split(' : ')[0] || 'その他');
        labelCounts[mainLabel] = (labelCounts[mainLabel] || 0) + 1;
        const st = (c.stepInfo ? c.stepInfo.title : '全体');
        stepCounts[st] = (stepCounts[st] || 0) + 1;
        workerCounts[wname] = (workerCounts[wname] || 0) + 1;
        const m = (lot.model || '不明');
        modelCounts[m] = (modelCounts[m] || 0) + 1;
        if (c.timestamp) { const d = new Date(c.timestamp); const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; const ymd = `${ym}-${String(d.getDate()).padStart(2, '0')}`; monthlyCounts[ym] = (monthlyCounts[ym] || 0) + 1; dayCounts[ymd] = (dayCounts[ymd] || 0) + 1; if (c.timestamp < minTs) minTs = c.timestamp; if (c.timestamp > maxTs) maxTs = c.timestamp; }
      } else if (isInPrev(c.timestamp)) { prevCount++; }
    });

    const sortObj = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
    // 月別推移: 直近 12ヶ月分を出す (データが少なくても枠は作る)
    const trendMonths = [];
    {
      const now = new Date();
      for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
        trendMonths.push({ ym, label: `${d.getMonth()+1}月`, count: monthlyCountsAll[ym] || 0 });
      }
    }
    // 1日平均件数: フィルタ期間の日数 (実際にデータがあった範囲) で割る
    let avgPerDay = 0;
    if (complaints.length > 0 && minTs !== Infinity) {
      const spanDays = Math.max(1, Math.ceil((maxTs - minTs) / (24*60*60*1000)) + 1);
      avgPerDay = complaints.length / spanDays;
    }
    // 前期間比 (件数の増減)
    const diff = complaints.length - prevCount;
    const diffRate = prevCount > 0 ? ((diff / prevCount) * 100) : (complaints.length > 0 ? 100 : 0);
    return {
      totalComplaints: complaints.length,
      complaints: complaints.sort((a, b) => b.timestamp - a.timestamp),
      labels: sortObj(labelCounts),
      steps: sortObj(stepCounts),
      workers: sortObj(workerCounts),
      models: sortObj(modelCounts),
      trendMonths,
      avgPerDay,
      prevCount,
      diff,
      diffRate,
      srcSeen: [...complaintSrcSeen],
    };
  }, [lots, workers, defectFilterMonth, defectFilterMode, defectFilterStart, defectFilterEnd, minorReports, dimModel, dimStep, dimLabel, dimText, dimSrc]); // eslint-disable-line react-hooks/exhaustive-deps

  // 気づき・改善(type='improvement') の集計。タブ名「軽微不良・改善提案」の“改善”側。
  //   軽微不良(complaint)とは別概念(工程の提案)なので complaintStats とは分けて集計し、同タブ内に別セクションで出す。
  const improvementStats = useMemo(() => {
    const IMPROVE_LABELS = { split: '細分化', add: '追加', change: '変更', remove: '削除', order: '順番変更', other: 'その他' };
    const items = [];
    const kindCounts = {}, stepCounts = {}, modelCounts = {}, workerCounts = {};
    lots.forEach(lot => {
      (lot.interruptions || []).filter(i => i.type === 'improvement').forEach(im => {
        if (!isInDefectPeriod(im.timestamp)) return;
        if (!matchesImproveDim({ _src: 'interruption', model: lot.model, stepTitle: im.stepInfo?.title || im.targetStepTitle || '', label: im.label })) return; // 🔎 P043
        const wname = (workers.find(x => x.id === im.workerName)?.name) || im.workerName || '不明';
        const kindLabel = IMPROVE_LABELS[im.improvementKind] || 'その他';
        const st = im.stepInfo?.title || im.targetStepTitle || '全体';
        const m = lot.model || '不明';
        items.push({ ...im, lot, workerName: wname, kindLabel, stepTitle: st });
        kindCounts[kindLabel] = (kindCounts[kindLabel] || 0) + 1;
        stepCounts[st] = (stepCounts[st] || 0) + 1;
        modelCounts[m] = (modelCounts[m] || 0) + 1;
        workerCounts[wname] = (workerCounts[wname] || 0) + 1;
      });
    });
    const sortObj = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
    return {
      total: items.length,
      items: items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
      kinds: sortObj(kindCounts), steps: sortObj(stepCounts), models: sortObj(modelCounts), workers: sortObj(workerCounts),
    };
  }, [lots, workers, defectFilterMonth, defectFilterMode, defectFilterStart, defectFilterEnd, dimModel, dimStep, dimText, dimSrc]); // eslint-disable-line react-hooks/exhaustive-deps

  const defectFilterLabel = defectFilterMode === 'month' ? defectFilterMonth : `${defectFilterStart} ~ ${defectFilterEnd}`;
  const defectFilterSuffix = defectFilterMode === 'month' ? defectFilterMonth : `${defectFilterStart}_${defectFilterEnd}`;
  // ===== 🔎 P043 絞り込みの選択肢(全期間の実データから)・見出し・率を出してよいか(製品 33120〜33195)
  const SRC_LABELS = { interruption: '検査中の記録', ng: 'NG判定', minor: '台帳' };
  const dimOptions = useMemo(() => {
    const models = new Set(), stepsD = new Set(), stepsC = new Set(), causes = new Set(), labelsD = new Set(), labelsC = new Set();
    (lots || []).forEach(lot => {
      (lot.interruptions || []).forEach(i => {
        if (!i) return;
        models.add(normModel(lot.model));
        if (i.type === 'defect') { stepsD.add(normStep(i.stepInfo?.title)); causes.add(normCause(i.causeProcess)); labelsD.add(mainLabelOf(i.label)); }
        else if (i.type === 'complaint') { stepsC.add(normStep(i.stepInfo?.title)); labelsC.add(mainLabelOf(i.label)); }
        else if (i.type === 'improvement') { stepsC.add(normStep(i.stepInfo?.title || i.targetStepTitle)); }
      });
      Object.values(lot.tasks || {}).forEach(t => {
        if (t && typeof t.ngReason === 'string' && t.ngReason.trim()) { models.add(normModel(lot.model)); labelsC.add(mainLabelOf(t.ngReason)); }
      });
    });
    (minorReports || []).forEach(r => {
      if (!r) return;
      models.add(normModel(r.model));
      if (r.type === 'complaint') { stepsC.add(normStep(r.stepTitle)); labelsC.add(mainLabelOf(r.content)); }
    });
    (settings?.defectProcessOptions || []).forEach(c => causes.add(normCause(c)));
    (settings?.complaintOptions || []).forEach(c => labelsC.add(mainLabelOf(c)));
    const TAIL = ['不明', '全体', '未指定', 'その他'];
    const srt = (set) => [...set].filter(Boolean).sort((a, b) => {
      const ta = TAIL.includes(a), tb = TAIL.includes(b);
      if (ta !== tb) return ta ? 1 : -1;
      return String(a).localeCompare(String(b), 'ja');
    });
    return { models: srt(models), stepsD: srt(stepsD), stepsC: srt(stepsC), causes: srt(causes), labelsD: srt(labelsD), labelsC: srt(labelsC) };
  }, [lots, minorReports, settings?.defectProcessOptions, settings?.complaintOptions]);
  // 品目コードの表示 = 「品目コード｜品名」(値は品目コードのまま)
  const itemLabelOf = (code) => { if (!code || code === '不明') return code; const nm = resolveItemName(code, '', settings?.itemMaster); return nm ? `${code}｜${nm}` : code; };
  const dimParts = [];
  if (dimModel !== 'all') dimParts.push(`品目コード=${dimModel}`);
  if (dimStep !== 'all') dimParts.push(`工程=${dimStep}`);
  if (dimCause !== 'all') dimParts.push(`原因工程=${dimCause}`);
  if (dimLabel !== 'all') dimParts.push(`内容=${dimLabel}`);
  if (dimText.trim()) dimParts.push(`内容に「${dimText.trim()}」を含む`);
  if (dimSrc !== 'all') dimParts.push(`出所=${SRC_LABELS[dimSrc] || dimSrc}`);
  const isDimActive = dimParts.length > 0;
  const dimSummaryLabel = dimParts.join(' / ');
  // 率カードを出してよいか。⚠分母(完了ロット)を絞れるのは品目コードだけ
  const rateScope = {
    modelScoped: dimModel !== 'all',
    otherDimActive: dimStep !== 'all' || dimCause !== 'all' || dimLabel !== 'all' || !!dimText.trim() || dimSrc !== 'all',
  };
  // 🔎 期間以外の絞り込み(品目コード・工程・原因工程・内容・出所)。不具合分析/軽微不良タブでだけ出す
  const renderDefectDimensionUI = () => {
    const isDefectTab = activeMode === 'defects';
    const steps = isDefectTab ? dimOptions.stepsD : dimOptions.stepsC;
    const labels = isDefectTab ? dimOptions.labelsD : dimOptions.labelsC;
    const seen = (isDefectTab ? defectStats.srcSeen : complaintStats.srcSeen) || [];
    const srcIds = ['interruption', 'ng', 'minor'].filter(id => seen.includes(id) || dimSrc === id);
    const sel = 'border rounded px-2 min-h-11 text-xs font-bold bg-white text-slate-700 max-w-[14rem]';
    const cap = (v) => (String(v).length > 28 ? String(v).slice(0, 28) + '…' : v);
    return (
      <div className="flex flex-col gap-1.5 bg-white p-2 rounded-lg border shadow-sm">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-black text-slate-500 flex items-center gap-1"><Filter className="w-3.5 h-3.5" />しぼり込み</span>
          <select value={dimModel} onChange={e => setDimModel(e.target.value)} className={sel} title="品目コード">
            <option value="all">品目コード: すべて</option>
            {dimOptions.models.map(m => <option key={m} value={m}>{cap(itemLabelOf(m))}</option>)}
          </select>
          <select value={dimStep} onChange={e => setDimStep(e.target.value)} className={sel} title="工程">
            <option value="all">工程: すべて</option>
            {steps.map(m => <option key={m} value={m}>{cap(m)}</option>)}
          </select>
          {isDefectTab && (
            <select value={dimCause} onChange={e => setDimCause(e.target.value)} className={sel} title="原因工程">
              <option value="all">原因工程: すべて</option>
              {dimOptions.causes.map(m => <option key={m} value={m}>{cap(m)}</option>)}
            </select>
          )}
          {!isDefectTab && (
            <select value={dimLabel} onChange={e => setDimLabel(e.target.value)} className={sel} title="内容(カテゴリ)">
              <option value="all">内容: すべて</option>
              {labels.map(m => <option key={m} value={m}>{cap(m)}</option>)}
            </select>
          )}
          <input value={dimText} onChange={e => setDimText(e.target.value)} placeholder="内容に含む文字で探す"
            className="border rounded px-2 min-h-11 text-xs w-44 outline-none focus:border-blue-400" />
          {srcIds.length > 1 && (
            <select value={dimSrc} onChange={e => setDimSrc(e.target.value)} className={sel} title="出所">
              <option value="all">出所: すべて</option>
              {srcIds.map(id => <option key={id} value={id}>{SRC_LABELS[id]}</option>)}
            </select>
          )}
          {isDimActive && (
            <button onClick={clearDims} className="px-2.5 min-h-11 rounded-full text-xs font-black bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200">解除</button>
          )}
        </div>
        {isDimActive && (
          <div className="fi-tap-text font-black text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
            絞り込み中: {dimSummaryLabel}{rateScope.otherDimActive && activeMode === 'defects' ? '(不具合率は分母=完了ロットを工程・内容では絞れないので「—」)' : ''}
          </div>
        )}
      </div>
    );
  };

  // 🚨 中断(不具合・待ち)の削除は **ロットの記録そのもの** を書き換える。
  //   投げっぱなしにすると、届かなかった時に画面だけ消えた事になり、
  //   人は「消したはず」と思ったまま次へ行く。届いた事を確かめてから知らせる。
  const triggerDeleteInterruption = async (interruptionId, lotId, typeName) => {
    if (!confirm(`この${typeName}を削除しますか？`)) return;
    const lot = lots.find(l => l.id === lotId);
    if (lot) {
      // ⚠配列から抜いて丸ごと書き戻さない。作業画面が握っている古い配列ですぐ復活する。消したことを共有に1件書く。
      // ⚠3秒だけ待つ(settleSaveBriefly)。電波が無い時は送信待ちとして進め、拒否された時だけ知らせる。
      const target = (lot.interruptions || []).find(i => i && i.id === interruptionId);
      if (target) {
        let r;
        try { r = await settleSaveBriefly(saveData('lots', lotId, intDeletePatch(target, currentUserName))); }
        catch (e) { console.error('🚨 削除がサーバに届きませんでした', e); alert(SAVE_REFUSED_MESSAGE); return; }
        if (!mayCloseAfterSave(r)) { alert(SAVE_REFUSED_MESSAGE); return; }
      }
    }
  };

  const triggerEditInterruption = (data, lotId, type) => {
    setEditLabel(data.label || '');
    setEditCauseProcess(data.causeProcess || '');
    setEditPhotos(data.photos ? [...data.photos] : []);
    setEditModal({ isOpen: true, type, data, lotId });
  };

  const saveEditInterruption = async () => {
    if (savingEdit) return;
    const { data, lotId, type } = editModal;
    const lot = lots.find(l => l.id === lotId);
    if (!lot) return;
    const cur = (lot.interruptions || []).find(i => i && i.id === data.id);
    if (!cur) return;
    const updatedOne = [cur].map(i => {
      if (type === 'defect') {
        const updated = { ...i, label: editLabel };
        if (editCauseProcess) updated.causeProcess = editCauseProcess; else delete updated.causeProcess;
        if (editPhotos.length > 0) updated.photos = editPhotos; else delete updated.photos;
        return updated;
      }
      return { ...i, label: editLabel };
    })[0];
    // 🚨 **届いてから閉じる**。先に閉じると、打ち直した内容が手元ごと消える。
    setSavingEdit(true);
    try {
      // ⚠1件だけ書く(intWritePatch)。3秒だけ待ち、送信待ちなら閉じ、拒否なら閉じない。
      const r = await settleSaveBriefly(saveData('lots', lotId, intWritePatch(cur, updatedOne)));
      if (!mayCloseAfterSave(r)) { alert(SAVE_REFUSED_MESSAGE); return; }
      setEditModal({ isOpen: false, type: null, data: null, lotId: null });
    } catch (e) {
      // 🚨 **閉じない**。打った内容は窓に残っているので、送り直せる。
      console.error('🚨 修正がサーバに届かなかったので、窓はそのままにしました', e);
      alert('🚨 修正がサーバに届きませんでした。\n\n'
        + `${(e && e.message) || e}\n\n`
        + 'この窓は **わざと閉じていません**。打った内容は残っています。\n'
        + 'つながってから、もう一度「保存」を押してください。');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDefectExcel = async () => {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('不具合分析');
    const thin = { style: 'thin', color: { argb: 'FF000000' } };
    const allBorder = { top: thin, bottom: thin, left: thin, right: thin };
    const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
    let R = 1;
    ws.mergeCells(R, 1, R, 8);
    ws.getRow(R).getCell(1).value = `不具合分析レポート (${defectFilterLabel})`;
    ws.getRow(R).getCell(1).font = { size: 14, bold: true };
    R += 2;
    // 🚨 2026-08-23: 率だけ分子が別の母集団だったので、分子(完了ロットのうち不具合有)も並べて出す。
    [['完了ロット数', defectStats.totalCompletedLots], ['不具合発生ロット数(全状態)', defectStats.defectLotCount], ['不具合の出た完了ロット(率の分子)', defectStats.defectCompletedLotCount], ['不具合発生率', rateScope.otherDimActive ? '—(分母=完了ロットは工程・内容では絞れません)' : `${defectStats.defectRate}%`], ['不具合総数', defectStats.totalDefects]].forEach(([label, value]) => {
      const r = ws.getRow(R); r.getCell(1).value = label; r.getCell(1).font = { bold: true }; r.getCell(1).border = allBorder; r.getCell(1).fill = headerFill;
      r.getCell(2).value = value; r.getCell(2).border = allBorder; R++;
    });
    R += 1;
    [{ title: '品目別 ワースト', data: defectStats.models }, { title: '項目別 ワースト', data: defectStats.steps }, { title: '原因工程別 ワースト', data: defectStats.processes }, { title: '報告者別', data: defectStats.workers }].forEach(({ title, data }) => {
      ws.getRow(R).getCell(1).value = title; ws.getRow(R).getCell(1).font = { bold: true }; R++;
      data.forEach(({ name, count }) => { ws.getRow(R).getCell(1).value = name; ws.getRow(R).getCell(1).border = allBorder; ws.getRow(R).getCell(2).value = `${count}件`; ws.getRow(R).getCell(2).border = allBorder; R++; });
      R++;
    });
    ws.getRow(R).getCell(1).value = '報告履歴'; ws.getRow(R).getCell(1).font = { bold: true, size: 12 }; R++;
    ['日時', '品目コード', '指図番号', '報告項目', '内容', '原因工程', '写真枚数', '報告者'].forEach((h, i) => {
      const c = ws.getRow(R).getCell(i + 1); c.value = h; c.font = { bold: true }; c.border = allBorder; c.fill = headerFill;
    });
    R++;
    defectStats.defects.forEach(d => {
      const dateStr = d.timestamp ? new Date(d.timestamp).toLocaleString() : '-';
      [dateStr, d.lot?.model || '', d.lot?.orderNo || '', d.stepInfo?.title || '全体', d.label || '', d.causeProcess || '', d.photos ? d.photos.length : 0, d.workerName || ''].forEach((v, i) => {
        const c = ws.getRow(R).getCell(i + 1); c.value = v; c.border = allBorder;
      });
      R++;
    });
    [20, 15, 15, 25, 30, 12, 10, 12].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `不具合分析_${defectFilterSuffix}.xlsx`; link.click();
  };

  const renderDefectFilterUI = () => (
    <div className="flex items-center gap-3 bg-white p-2 rounded-lg border shadow-sm flex-wrap">
      <div className="flex bg-slate-100 rounded p-0.5">
        <button onClick={() => setDefectFilterMode('month')} className={`px-2 py-1 text-xs font-bold rounded ${defectFilterMode === 'month' ? 'bg-white shadow text-blue-600' : 'text-slate-500'}`}>月単位</button>
        <button onClick={() => setDefectFilterMode('range')} className={`px-2 py-1 text-xs font-bold rounded ${defectFilterMode === 'range' ? 'bg-white shadow text-blue-600' : 'text-slate-500'}`}>期間指定</button>
      </div>
      {defectFilterMode === 'month' ? (
        <div className="flex items-center gap-2"><CalendarDays className="w-5 h-5 text-slate-500" /><input type="month" value={defectFilterMonth} onChange={(e) => setDefectFilterMonth(e.target.value)} className="font-bold text-slate-700 bg-transparent outline-none" /></div>
      ) : (
        <div className="flex items-center gap-2 text-sm"><CalendarDays className="w-5 h-5 text-slate-500" /><input type="date" value={defectFilterStart} onChange={(e) => setDefectFilterStart(e.target.value)} className="font-bold text-slate-700 bg-transparent outline-none border rounded px-2 py-1" /><span className="text-slate-400">~</span><input type="date" value={defectFilterEnd} onChange={(e) => setDefectFilterEnd(e.target.value)} className="font-bold text-slate-700 bg-transparent outline-none border rounded px-2 py-1" /></div>
      )}
    </div>
  );

  return (
    <div data-fs="tables" className="h-full flex flex-col bg-slate-50 overflow-hidden">
       {/* Edit Modal */}
       {editModal.isOpen && (
         <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4 backdrop-blur-sm" onClick={() => setEditModal({ isOpen: false, type: null, data: null, lotId: null })}>
           <div className="bg-white rounded-xl p-6 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
             <h3 className="font-bold text-lg mb-4 flex items-center gap-2 text-blue-600"><Pencil className="w-5 h-5" /> {editModal.type === 'defect' ? '不具合報告の編集' : '軽微不良の編集'}</h3>
             {editModal.type === 'defect' && defectProcessOptions.length > 0 && (
               <div className="mb-4"><div className="text-sm font-bold text-slate-700 mb-2">原因工程</div><div className="flex flex-wrap gap-2">
                 {defectProcessOptions.map(opt => (<button key={opt} onClick={() => setEditCauseProcess(editCauseProcess === opt ? '' : opt)} className={`px-3 py-1.5 rounded-full text-sm font-bold border transition-colors ${editCauseProcess === opt ? 'bg-rose-600 text-white border-rose-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-rose-50'}`}>{opt}</button>))}
               </div></div>
             )}
             <div className="mb-4"><div className="text-sm font-bold text-slate-700 mb-2">内容</div><textarea className="w-full border rounded p-3 h-28 text-sm" value={editLabel} onChange={e => setEditLabel(e.target.value)} /></div>
             <div className="flex justify-end gap-2">
               <button onClick={() => setEditModal({ isOpen: false, type: null, data: null, lotId: null })} className="px-4 py-2 border rounded font-bold text-slate-600 hover:bg-slate-50">キャンセル</button>
               <button onClick={saveEditInterruption} disabled={savingEdit} className="px-6 py-2 bg-blue-600 text-white rounded font-bold shadow hover:bg-blue-700 disabled:opacity-50">{savingEdit ? '保存中…' : '保存'}</button>
             </div>
           </div>
         </div>
       )}
       {/* Expanded Defect Image */}
       {expandedDefectImage && (
         <div className="fixed inset-0 z-[80] bg-black/90 flex flex-col p-4 items-center justify-center cursor-pointer" onClick={() => setExpandedDefectImage(null)}>
           <div className="absolute top-4 right-4 text-white hover:text-slate-300"><X className="w-10 h-10" /></div>
           <div className="flex gap-4 flex-wrap justify-center items-center max-w-full max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
             {/* ✍ P112 印つきの写真は { photos, marks }。印を写真の上に重ねる */}
             {(Array.isArray(expandedDefectImage) ? expandedDefectImage : (expandedDefectImage && Array.isArray(expandedDefectImage.photos) ? expandedDefectImage.photos : [expandedDefectImage])).map((src, idx) => (
               <MarkedPhoto key={idx} src={src} marks={(expandedDefectImage && Array.isArray(expandedDefectImage.marks) && expandedDefectImage.marks[idx]) || []} imgClassName="max-h-[80vh] max-w-[45vw] object-contain rounded-lg shadow-lg" />
             ))}
           </div>
         </div>
       )}
       {/* Header Tabs
           🚨 2026-09-07: 帯を4段→2段へ畳んだ(上のナビと合わせて3本)。札の名前・順番・押した時の行き先は1つも変えていない(並べ方だけ)。
             帯1 = [分析 | 作業最適化(親タブ)] │ 大分類(5つ) … 右端に 出力(Excel / PDF)
             帯2 = 見出し + 小分類 … 右端に 月単位 / 期間指定
           ⚠ この2本を分けたり、1つの押す物のために行を足したりしない(見張り: src/domain/__tests__/ui-density-parts.test.mjs)。 */}
       <div data-band="analysis-header" className="bg-white border-b px-6 py-2 flex flex-col gap-2 shrink-0">
          {/* 帯1: 親タブ(分析 | 作業最適化) │ 大分類(5つ) … 右端に 出力 */}
          {/* ⤢広く使う の間は 帯1(親タブ・大分類)を隠す(製品と同じ)。⤢ボタンは帯2に在るので戻る道は消えない。 */}
          <div data-band="analysis-top" className={`flex items-center gap-2 flex-wrap${wide ? ' hidden' : ''}`}>
              {/* 親タブ(分析 / 作業最適化)は App 側から受け取ってこの帯へ入れる。専用の行は作らない。
                  ⚠ 渡って来ない時(単体で使う時)は App 側が今までどおり自分の帯で出す。行き先を消さない。 */}
              {/* ⚠ data-fs-reset: この画面は data-fs="tables"(テーブル・リストの文字サイズ 70〜160%)の中。
                  親タブはここへ **合流させて置いただけ** で、合流の前は区画の外に在り いつも 100% だった。
                  打ち消さないと 70% で 9.8px(決まり7 の 12px 割れ)・作業最適化の同じ札と大きさが変わる。 */}
              {parentTabs && (<><div data-fs-reset="1" className="flex items-center gap-1">{parentTabs}</div><div className="h-7 w-px bg-slate-300 mx-1" /></>)}
              {/* 大分類 (5つ) */}
              <div className="flex bg-slate-200 p-1 rounded-lg flex-wrap">
                   {ANALYSIS_GROUPS.map(g => {
                     const vis = g.tabs.filter(t => !t.admin || currentUserName === '管理者');
                     if (vis.length === 0) return null;
                     const on = activeGroup.key === g.key;
                     return <button key={g.key} onClick={() => setActiveMode(vis[0].k)} className={`px-3 py-2 rounded-md text-sm font-bold ${on ? 'bg-white shadow text-slate-800' : 'text-slate-500 hover:text-slate-700'}`}>{g.label}</button>;
                   })}
                 </div>
          </div>
          {/* 帯2: 見出し + 小分類 … 右端に 共通フィルタ UI: 月単位 / 期間指定 (全タブ共有)。
              旧コードでは「今月/期間指定」と「月単位/期間指定」が別 state で並列表示されて混乱の元だった。 */}
          {/* 🚨 2026-09-08 P4: この帯に relative を付けた。下の「指標の意味」の吹き出しの **位置の土台** にする為。
              前の土台は details 自身(幅118px)だった。帯が折り返して details が2行目の左端(左41px)へ落ちると
              right-0 の吹き出しの左端が **-325px**(画面の外)になり、祖先の overflow:hidden で横スクロールも効かず
              4つの指標の説明の 2/3 が読めなかった(911 / 900 / 800px の写しで実測)。
              土台をこの帯(画面いっぱいの幅)へ移すと、right-0 は **帯の右端** = 画面の右端の内側に固定される。
              ⚠ この relative を外さない・details へ relative を戻さない(見張り: ui-density-parts-p4.test.mjs)。
              ⚠ この帯へ absolute の子を新しく足す時は、土台がこの帯になる事に気を付ける。 */}
          <div data-band="analysis-sub" className="relative flex items-center gap-2 flex-wrap">
            {/* タイトルは activeMode に応じて切り替え (旧「生産性分析」固定は削除) */}
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-1.5 whitespace-nowrap">
              {activeMode === 'process' && (<><TrendingUp className="w-5 h-5 text-blue-600"/> 工程改善分析</>)}
              {activeMode === 'dashboard' && (<><Activity className="w-5 h-5 text-blue-600"/> 管理者ダッシュボード</>)}
              {activeMode === 'process-analysis' && (<><BarChart3 className="w-5 h-5 text-blue-600"/> 工程分析（データを見る）</>)}
              {activeMode === 'kpi' && (<><TrendingUp className="w-5 h-5 text-indigo-600"/> 経営分析（KPI詳細）</>)}
              {activeMode === 'achievement' && (<><Target className="w-5 h-5 text-emerald-600"/> 達成率分析</>)}
              {activeMode === 'audit' && (<><ClipboardCheck className="w-5 h-5 text-emerald-600"/> 提出前チェック・バックアップ</>)}
              {activeMode === 'defects' && (<><AlertTriangle className="w-5 h-5 text-rose-600"/> 不具合分析</>)}
              {activeMode === 'complaints' && (<><Megaphone className="w-5 h-5 text-purple-600"/> 軽微不良・改善提案</>)}
              {activeMode === 'direct-indirect' && (<><Activity className="w-5 h-5 text-teal-600"/> 直間分析</>)}
              {/* 🧹 2026-09-08 Q2: 帯2に「作業者評価」が2回出ていた(この見出しの文字 + すぐ右の小分類の押せる札)。
                  設計 決まり3・清水さん「無駄が多い」。残すのは **押せる札の方**(押すと今までどおり作業者評価の中身が出る)。
                  見出しは 人のアイコン(絵札)だけ を残す。文言「作業者評価」は
                    ・小分類の札 ANALYSIS_GROUPS の { k: 'worker-eval', l: '作業者評価' }
                    ・PDF 出力の見出し title = '作業者評価'
                  に在るので1文字も失っていない(見張り: _guard_strings.mjs で 3回→2回 の1件だけ)。
                  ⚠ ここへ「作業者評価」の文字を戻さない(見張り: ui-density-parts-dup.test.mjs UD1)。
                  ⚠ <>…</> の形は外さない。ui-density-parts.test.mjs UD7 が `&& (<>` で見出しを15本と数えている。 */}
              {activeMode === 'worker-eval' && (<><Users className="w-5 h-5 text-amber-600"/></>)}
              {activeMode === 'improvement' && (<><Zap className="w-5 h-5 text-indigo-600"/> AI洞察・乖離アラート</>)}
              {activeMode === 'anomaly' && (<><AlertTriangle className="w-5 h-5 text-amber-600"/> ① データを正す（要確認）</>)}
              {activeMode === 'standardize' && (<><ShieldCheck className="w-5 h-5 text-indigo-600"/> ⑤ 基準を固める（定着）</>)}
              {activeMode === 'goal' && (<>🎯 年間目標（3アプリ合算・部品は見るだけ）</>)}
              {activeMode === 'pdca' && (<><ClipboardList className="w-5 h-5 text-indigo-600"/> 改善PDCA (改善カルテ)</>)}
              {activeMode === 'monthly' && (<><FileText className="w-5 h-5 text-slate-700"/> 月次レポート</>)}
            </h2>
            {/* 小分類: 選択中グループのサブタブ (前は大分類の下に別の行だった。帯1本ぶん詰めた) */}
            <div className="flex gap-1 flex-wrap">
                   {activeGroup.tabs.filter(t => !t.admin || currentUserName === '管理者').map(t => (
                     <button key={t.k} onClick={() => setActiveMode(t.k)} className={`px-3 py-1.5 rounded-md text-xs font-bold border ${activeMode === t.k ? `bg-white shadow ${t.color} border-slate-300` : 'text-slate-500 border-transparent hover:bg-slate-100'}`}>{t.l}</button>
                   ))}
            </div>
            {/* 🧹 2026-09-08: ml-auto(右端へ飛ばす)をやめた。小分類が1〜2個の大分類(① データを正す・⑤ 基準を固める・人・配分)では
                左端の見出しと右端の 月単位/期間指定 の間に 47〜55% の空きが出ていた(1366px・本番の dist の CSS を当てて実測)。
                決まり1の⚠「右端に1個・左端に1個・真ん中は空 も無駄(内側の空きが幅の25%を超えたら直す)」。
                ⚠ ml-auto をここへ戻さない(見張り: ui-density-parts-gaps.test.mjs UG1)。 */}
            <div className="flex items-center gap-3 flex-wrap">
              {renderDefectFilterUI()}
            </div>
            {(activeMode === 'defects' || activeMode === 'complaints') && <div className="w-full">{renderDefectDimensionUI()}</div>}
            {/* 🧹 2026-09-08 P3: 出力(Excel / PDF)を 帯1 の右端(ml-auto)から **この帯の中へ移した**(設計 決まり1「移す」)。
                本番の写し・1366×768 の実測で 帯2 は 中身43%/50px(左に 552px・右に 732px の空き)だった。
                ⚠ ml-auto は付けない(UG1: 右端へ飛ばすと真ん中が空く)。絞り込みのすぐ右へ **詰めて** 置く。
                ⚠ ボタンの中身・押した時の行き先・出す条件(!['monthly',…].includes(activeMode))は1文字も変えていない。 */}
              {!['monthly', 'dashboard', 'export', 'kpi', 'audit', 'achievement', 'rotary', 'pdca', 'process-analysis', 'anomaly', 'standardize', 'growth'].includes(activeMode) && (
              <div className="flex gap-1 border rounded-lg overflow-hidden">
                {/* Excel エクスポート: 現在のタブのデータを出力する。タブ別に列・データを切替 */}
                <button onClick={async ()=>{
                  const ExcelJS = await loadExcelJS();
                  const wb = new ExcelJS.Workbook();
                  const dateStr = localYMD(new Date());
                  const styleHeader = (row) => { row.font = { bold: true, color: { argb: 'FFFFFFFF' } }; row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } }; };
                  if (activeMode === 'process') {
                    const ws = wb.addWorksheet('工程改善分析');
                    ws.addRow(['品目コード','平均時間(s)','目標時間(s)','標準偏差','Cpk','サンプル数']);
                    analysisData.forEach(r => ws.addRow([r.model, Number(r.avg.toFixed(1)), r.target, Number(r.stdDev.toFixed(1)), Number(r.cpk.toFixed(2)), r.count]));
                    styleHeader(ws.getRow(1));
                    ws.columns.forEach(c => c.width = 14);
                  } else if (activeMode === 'defects') {
                    const ws = wb.addWorksheet('不具合明細');
                    ws.addRow(['日時','品目コード','指図番号','工程','不具合内容','原因工程','作業者','対応時間(秒)']);
                    defectStats.defects.forEach(d => {
                      const dt = d.timestamp ? new Date(d.timestamp).toLocaleString('ja-JP') : '-';
                      ws.addRow([dt, d.lot?.model || '', d.lot?.orderNo || '', d.stepInfo?.title || '全体', d.label || '', d.causeProcess || '', d.workerName || '', d.duration || 0]);
                    });
                    styleHeader(ws.getRow(1));
                    ws.columns.forEach(c => c.width = 18);
                    // サマリーシート
                    const sm = wb.addWorksheet('不具合サマリー');
                    sm.addRow(['指標','値']); sm.addRow(['完了ロット数', defectStats.totalCompletedLots]); sm.addRow(['不具合発生ロット(全状態)', defectStats.defectLotCount]); sm.addRow(['不具合の出た完了ロット(率の分子)', defectStats.defectCompletedLotCount]); sm.addRow(['不具合率(%)', rateScope.otherDimActive ? '—(分母は工程・内容では絞れません)' : defectStats.defectRate]); if (isDimActive) sm.addRow(['絞り込み', dimSummaryLabel]); sm.addRow(['総件数', defectStats.totalDefects]);
                    styleHeader(sm.getRow(1));
                    sm.addRow([]); sm.addRow(['品目別','件数']); defectStats.models.forEach(x => sm.addRow([x.name, x.count]));
                    sm.addRow([]); sm.addRow(['工程別','件数']); defectStats.steps.forEach(x => sm.addRow([x.name, x.count]));
                    sm.addRow([]); sm.addRow(['作業者別','件数']); defectStats.workers.forEach(x => sm.addRow([x.name, x.count]));
                    sm.addRow([]); sm.addRow(['原因工程別','件数']); defectStats.processes.forEach(x => sm.addRow([x.name, x.count]));
                  } else if (activeMode === 'complaints') {
                    const ws = wb.addWorksheet('軽微不良明細');
                    ws.addRow(['日時','品目コード','指図番号','工程','カテゴリ/内容','作業者','備考']);
                    complaintStats.complaints.forEach(c => {
                      const dt = c.timestamp ? new Date(c.timestamp).toLocaleString('ja-JP') : '-';
                      const parts = (c.label || '').split(' : ');
                      const main = parts[0] || '';
                      const sub = parts.slice(1).join(' : ');
                      ws.addRow([dt, c.lot?.model || '', c.lot?.orderNo || '', c.stepInfo?.title || '全体', main, c.workerName || '', sub]);
                    });
                    styleHeader(ws.getRow(1));
                    ws.columns.forEach(c => c.width = 18);
                    const sm = wb.addWorksheet('軽微不良サマリー');
                    sm.addRow(['カテゴリ','件数']); complaintStats.labels.forEach(x => sm.addRow([x.name, x.count]));
                    sm.addRow([]); sm.addRow(['工程別','件数']); complaintStats.steps.forEach(x => sm.addRow([x.name, x.count]));
                    sm.addRow([]); sm.addRow(['作業者別','件数']); complaintStats.workers.forEach(x => sm.addRow([x.name, x.count]));
                    styleHeader(sm.getRow(1));
                  } else if (activeMode === 'direct-indirect') {
                    let directTotal = 0, indirectTotal = 0;
                    const catBreak = {};
                    lots.forEach(lot => { if (!lot.tasks) return; Object.values(lot.tasks).forEach(t => { if (t.duration > 0) directTotal += t.duration; }); });
                    // 🔧 X8 直工その他(検査以外の直接作業)は直工側に足す。間接に混ぜない(製品と同じ)
                    let directOtherTotal = 0;
                    indirectWork.forEach(w => { if (w.duration > 0) { if (isDirectOther(w)) { directOtherTotal += w.duration; } else { indirectTotal += w.duration; catBreak[w.category] = (catBreak[w.category]||0) + w.duration; } } });
                    directTotal += directOtherTotal;
                    const ws = wb.addWorksheet('直間分析');
                    ws.addRow(['区分','時間(秒)','時間(h)']);
                    ws.addRow(['直工', directTotal, Number((directTotal/3600).toFixed(2))]);
                    ws.addRow(['間接', indirectTotal, Number((indirectTotal/3600).toFixed(2))]);
                    ws.addRow([]); ws.addRow(['間接ジャンル','時間(秒)','時間(h)']);
                    Object.entries(catBreak).sort((a,b)=>b[1]-a[1]).forEach(([c,s]) => ws.addRow([c, s, Number((s/3600).toFixed(2))]));
                    styleHeader(ws.getRow(1));
                  } else {
                    const ws = wb.addWorksheet('分析');
                    ws.addRow(['このタブはエクスポート未対応です']);
                  }
                  const buf = await wb.xlsx.writeBuffer();
                  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
                  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${activeMode}_${dateStr}.xlsx`; a.click();
                }} className="px-3 py-1.5 text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 flex items-center gap-1"><FileSpreadsheet className="w-3 h-3"/> Excel</button>
                {/* PDF エクスポート: タブ別に内容を切り替え */}
                <button onClick={() => {
                  const pw = window.open('', '_blank');
                  if (!pw) { alert('ポップアップがブロックされています'); return; }
                  const now = new Date().toLocaleString('ja-JP');
                  const period = defectFilterMode === 'month' ? defectFilterMonth : `${defectFilterStart} 〜 ${defectFilterEnd}`;
                  const baseStyle = `<style>
                    @page { size: A4; margin: 15mm; }
                    body { font-family: 'Segoe UI', 'Hiragino Sans', sans-serif; font-size: 11px; color: #1e293b; max-width: 210mm; margin: 0 auto; padding: 20px; }
                    h1 { font-size: 18px; border-bottom: 3px solid #3b82f6; padding-bottom: 8px; margin-bottom: 16px; }
                    h2 { font-size: 14px; color: #3b82f6; margin-top: 20px; margin-bottom: 8px; border-left: 4px solid #3b82f6; padding-left: 8px; }
                    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 10px; }
                    th { background: #1e293b; color: white; padding: 6px 8px; text-align: left; font-size: 10px; }
                    td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
                    tr:nth-child(even) { background: #f8fafc; }
                    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
                    .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; text-align: center; }
                    .kpi-val { font-size: 24px; font-weight: 900; }
                    .kpi-label { font-size: 9px; color: #64748b; margin-top: 2px; }
                    .footer { margin-top: 20px; text-align: center; font-size: 9px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 8px; }
                    .meta { display:flex;justify-content:space-between;font-size:10px;color:#64748b;margin-bottom:16px }
                    @media print { body { padding: 0; } }
                  </style>`;
                  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
                  let title = '', body = '';
                  if (activeMode === 'process') {
                    title = '工程改善分析';
                    const prodRows = analysisData.map(r => `<tr><td>${esc(r.model)}</td><td style="text-align:right">${r.avg.toFixed(1)}s</td><td style="text-align:right">${r.target}s</td><td style="text-align:right">${r.stdDev.toFixed(1)}</td><td style="text-align:right">${r.cpk.toFixed(2)}</td><td style="text-align:right">${r.count}</td></tr>`).join('');
                    body = `<h2>サマリー</h2><div class="kpi-grid"><div class="kpi"><div class="kpi-val" style="color:#3b82f6">${analysisData.length}</div><div class="kpi-label">分析品目コード数</div></div><div class="kpi"><div class="kpi-val" style="color:#059669">${analysisData.reduce((a,r)=>a+r.count,0)}</div><div class="kpi-label">総サンプル数</div></div></div><h2>品目別 工程分析</h2><table><thead><tr><th>品目コード</th><th style="text-align:right">平均(s)</th><th style="text-align:right">目標(s)</th><th style="text-align:right">σ</th><th style="text-align:right">Cpk</th><th style="text-align:right">N</th></tr></thead><tbody>${prodRows || '<tr><td colspan="6" style="text-align:center;color:#94a3b8">データなし</td></tr>'}</tbody></table>`;
                  } else if (activeMode === 'defects') {
                    title = '不具合分析';
                    const dRows = defectStats.defects.map(d => `<tr><td>${d.timestamp ? new Date(d.timestamp).toLocaleString('ja-JP') : '-'}</td><td>${esc(d.lot?.model)}</td><td>${esc(d.lot?.orderNo)}</td><td>${esc(d.stepInfo?.title || '全体')}</td><td>${esc(d.label)}</td><td>${esc(d.causeProcess)}</td><td>${esc(d.workerName)}</td></tr>`).join('');
                    const summary = (arr, title) => arr.length ? `<h2>${title}</h2><table><thead><tr><th>${title}</th><th style="text-align:right">件数</th></tr></thead><tbody>${arr.map(x => `<tr><td>${esc(x.name)}</td><td style="text-align:right">${x.count}</td></tr>`).join('')}</tbody></table>` : '';
                    body = `<h2>サマリー</h2><div class="kpi-grid"><div class="kpi"><div class="kpi-val" style="color:#3b82f6">${defectStats.totalCompletedLots}</div><div class="kpi-label">完了ロット数</div></div><div class="kpi"><div class="kpi-val" style="color:#dc2626">${defectStats.defectLotCount}</div><div class="kpi-label">不具合ロット(全状態)</div></div><div class="kpi"><div class="kpi-val" style="color:#dc2626">${defectStats.defectRate}%</div><div class="kpi-label">不具合率 (完了 ${defectStats.defectCompletedLotCount}/${defectStats.totalCompletedLots}件)</div></div><div class="kpi"><div class="kpi-val" style="color:#dc2626">${defectStats.totalDefects}</div><div class="kpi-label">総件数</div></div></div>${summary(defectStats.models,'品目別')}${summary(defectStats.steps,'工程別')}${summary(defectStats.workers,'作業者別')}${summary(defectStats.processes,'原因工程別')}<h2>明細</h2><table><thead><tr><th>日時</th><th>品目コード</th><th>指図</th><th>工程</th><th>内容</th><th>原因工程</th><th>作業者</th></tr></thead><tbody>${dRows || '<tr><td colspan="7" style="text-align:center;color:#94a3b8">データなし</td></tr>'}</tbody></table>`;
                  } else if (activeMode === 'complaints') {
                    title = '軽微不良・改善提案';
                    const cRows = complaintStats.complaints.map(c => {
                      const parts = (c.label || '').split(' : ');
                      return `<tr><td>${c.timestamp ? new Date(c.timestamp).toLocaleString('ja-JP') : '-'}</td><td>${esc(c.lot?.model)}</td><td>${esc(c.lot?.orderNo)}</td><td>${esc(c.stepInfo?.title || '全体')}</td><td>${esc(parts[0])}</td><td>${esc(parts.slice(1).join(' : '))}</td><td>${esc(c.workerName)}</td></tr>`;
                    }).join('');
                    const summary = (arr, t) => arr.length ? `<h2>${t}</h2><table><thead><tr><th>${t}</th><th style="text-align:right">件数</th></tr></thead><tbody>${arr.map(x => `<tr><td>${esc(x.name)}</td><td style="text-align:right">${x.count}</td></tr>`).join('')}</tbody></table>` : '';
                    body = `<h2>サマリー</h2><div class="kpi-grid"><div class="kpi"><div class="kpi-val" style="color:#7c3aed">${complaintStats.totalComplaints}</div><div class="kpi-label">総件数</div></div><div class="kpi"><div class="kpi-val" style="color:#7c3aed">${complaintStats.labels.length}</div><div class="kpi-label">カテゴリ数</div></div><div class="kpi"><div class="kpi-val" style="color:#7c3aed">${complaintStats.workers.length}</div><div class="kpi-label">投稿者数</div></div><div class="kpi"><div class="kpi-val" style="color:#7c3aed">${complaintStats.steps.length}</div><div class="kpi-label">関連工程数</div></div></div>${summary(complaintStats.labels,'カテゴリ別')}${summary(complaintStats.steps,'工程別')}${summary(complaintStats.workers,'投稿者別')}<h2>明細</h2><table><thead><tr><th>日時</th><th>品目コード</th><th>指図</th><th>工程</th><th>カテゴリ</th><th>内容</th><th>作業者</th></tr></thead><tbody>${cRows || '<tr><td colspan="7" style="text-align:center;color:#94a3b8">データなし</td></tr>'}</tbody></table>`;
                  } else if (activeMode === 'direct-indirect') {
                    title = '直間分析';
                    let directTotal = 0, indirectTotal = 0;
                    const catBreak = {};
                    lots.forEach(lot => { if (!lot.tasks) return; Object.values(lot.tasks).forEach(t => { if (t.duration > 0) directTotal += t.duration; }); });
                    // 🔧 X8 直工その他(検査以外の直接作業)は直工側に足す。間接に混ぜない(製品と同じ)
                    let directOtherTotal = 0;
                    indirectWork.forEach(w => { if (w.duration > 0) { if (isDirectOther(w)) { directOtherTotal += w.duration; } else { indirectTotal += w.duration; catBreak[w.category] = (catBreak[w.category]||0) + w.duration; } } });
                    directTotal += directOtherTotal;
                    const totalSec = directTotal + indirectTotal;
                    const diRatio = totalSec > 0 ? ((directTotal/totalSec)*100).toFixed(1) : '0';
                    const catRows = Object.entries(catBreak).sort((a,b)=>b[1]-a[1]).map(([c,s]) => `<tr><td>${esc(c)}</td><td style="text-align:right">${formatTime(s)}</td><td style="text-align:right">${(s/3600).toFixed(1)}h</td></tr>`).join('');
                    body = `<h2>サマリー</h2><div class="kpi-grid"><div class="kpi"><div class="kpi-val" style="color:#3b82f6">${(directTotal/3600).toFixed(1)}h</div><div class="kpi-label">直工</div></div><div class="kpi"><div class="kpi-val" style="color:#d97706">${(indirectTotal/3600).toFixed(1)}h</div><div class="kpi-label">間接</div></div><div class="kpi"><div class="kpi-val" style="color:#7c3aed">${diRatio}%</div><div class="kpi-label">直工比率</div></div><div class="kpi"><div class="kpi-val" style="color:#1e293b">${(totalSec/3600).toFixed(1)}h</div><div class="kpi-label">総作業時間</div></div></div>${catRows ? `<h2>間接ジャンル別内訳</h2><table><thead><tr><th>ジャンル</th><th style="text-align:right">時間</th><th style="text-align:right">時間(h)</th></tr></thead><tbody>${catRows}</tbody></table>` : ''}`;
                  } else if (activeMode === 'worker-eval') {
                    title = '作業者評価';
                    body = '<p style="color:#64748b">作業者評価の詳細レポート出力は現在対応中です。画面を印刷してください。</p>';
                  }
                  pw.document.write(`<!DOCTYPE html><html><head><title>${esc(title)}</title>${baseStyle}</head><body><h1>${esc(title)}</h1><div class="meta"><span>期間: ${esc(period)}</span><span>出力日時: ${esc(now)}</span></div>${body}<div class="footer">部品検査Webアプリ — ${esc(title)}</div></body></html>`);
                  pw.document.close();
                  setTimeout(() => pw.print(), 500);
                }} className="px-3 py-1.5 text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 flex items-center gap-1"><Printer className="w-3 h-3"/> PDF</button>
              </div>
              )}
            {/* 🧹 2026-09-08 P3: 「指標の意味」(評価指標の定義)を **中身の一番下から この帯の中へ移した**(設計 決まり1「移す」・決まり5)。
                理由: 帯2 は 中身43%/50px(右に 732px の空き)、一方 中身の一番下に この1行だけの帯が 46px 積んであった。
                ⚠ 文は1文字も消していない。開くと 今までと同じ4つの指標の説明が全部出る(吹き出しにしたので画面は伸びない)。
                ⚠ 10px の字は 12px へ **大きく** した(決まり7)。字そのものは1文字も変えていない。
                ⚠ 吹き出しは right-0(1366px で画面の外へ出さない・UG4 と同じ形)。
                🚨 2026-09-08 P4 で **位置の土台を details から 帯2 へ移した**。写しの実測(幅を7通り変えて測った):
                   直す前 … 1366/1100/940px は 左391→右874 で画面の中。ところが 911px で帯が折り返して
                            details が2行目の左端(左41px)へ落ち、吹き出しは **左-325→右158px**。
                            祖先(h-full flex flex-col bg-slate-50 overflow-hidden)が横スクロールを止めるので、
                            4つの指標の説明の 2/3 が **どうやっても読めなかった**。
                            911px は 1366px の現場のノートPCで ブラウザ拡大150% にした時の幅、781px は 175%。
                   直した後 … 土台が 帯2(画面いっぱいの幅)なので、right-0 は帯の右端。7通り全部で
                            左は 0以上・右は画面幅の内側(下の見張りが毎回この7通りを数える)。
                ⚠ details から relative を外したのはその為。戻すと画面の外へ出る。
                ⚠ 幅の上限は max-w-full(= 帯の幅)。画面いっぱいの vw ではなく **帯** に合わせる。
                   理由: この画面は data-fs="tables" の中で、文字サイズの設定は zoom で効く(115%で実測)。
                   zoom の中では 100vw も一緒に伸びるので calc(100vw-3rem) は画面より広くなり、上限にならない。 */}
            {activeMode === 'worker-eval' && (
            <details data-fold="worker-eval-metrics" className="bg-slate-50 rounded-xl border">
              <summary className="flex min-h-[2.75rem] cursor-pointer select-none list-none items-center gap-1 px-4 text-xs font-bold text-slate-600">指標の意味 <span className="text-slate-400">▼</span></summary>
              <div className="absolute right-0 top-full mt-1 z-30 w-[420px] max-w-full bg-white border rounded-xl shadow-lg px-4 py-3">
                   <div className="text-sm font-bold text-slate-700 mb-2">評価指標の定義</div>
                   <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-600">
                     <div><span className="font-bold text-blue-600">平均タスク時間</span>: 期間内に完了したタスクの所要時間平均。全作業者の平均と比較した％を表示。</div>
                     <div><span className="font-bold text-emerald-600">目標達成率</span>: 工程に設定された targetTime 以内に完了したタスクの割合。targetTime 未設定の工程は除外。</div>
                     <div><span className="font-bold text-purple-600">並列作業率</span>: 自動工程 (executionMode=batch or 工程名に「自動」を含む) の合計時間のうち、同じ作業者が別の手動工程を進めていた時間の割合。<span className="text-xs">※ロット境界を越えて検出 (例: ロットAの自動加工中にロットBの梱包)</span></div>
                     <div><span className="font-bold text-amber-600">最速記録 / NG発見</span>: 全作業者中で最速タイムを持つ工程数 / 期間内に NG 判定した件数 (品質意識)。</div>
                   </div>
                   <div className="text-xs text-slate-400 mt-2">※ 順位は <span className="font-bold">目標達成率</span> 優先、次に <span className="font-bold">平均タスク時間</span> (速い順)。期間は上部のフィルタで変更可能。</div>
              </div>
            </details>
            )}
            {/* 🚨 2026-09-08 PC2/PC3: 本番でだけ出る「右が空いた帯」2本を埋める。
                本番・1366×768 の実測(親が本番を読むだけで測った数):
                  ① データを正す（要確認） … 帯2 の中身 **54%**(46px)。右に 628px の空き。
                  ⑤ 基準を固める（定着）   … 帯2 の中身 **51%**(46px)。右に 669px の空き。
                写しでは この2画面の中身に本番のデータが要る箱が出ない為、担当の写しでは 0本 と出ていた。
                設計 決まり1「占めない帯は隣の帯へ入れる／右へ物を移す」・決まり3「1つの物のために行を作らない」。
                直し: 中身の一番上に在った **説明の箱** を この帯の右へ移し、
                      閉じている時は **1行の読み方 + ？**、押すと **元の箱がそのまま** 出る。
                🚨 文言は1文字も消していない・変えていない(下の <div> の中は移す前と同じ字)。
                   ただし ① の箱だけ text-xs → text-xs にした(決まり7「文字 12px 以上」。11px は前から割れていた)。
                ⚠ flex-1 で **残りの幅を全部埋める**。ml-auto(右端へ飛ばす)は使わない(UG1)。
                ⚠ 吹き出しは right-0 + max-w-full。土台は この帯(data-band="analysis-sub" の relative)。
                   details 自身に position を付けない(付けると 24px の土台になり、帯が折り返した時に画面の外へ出る。P4 の実測)。
                見張り: src/domain/__tests__/ui-density-parts-prod3.test.mjs (PC1〜PC5)。 */}
            {/* 🚨 幅の下限は 画面の広さで2段。写しで幅を16通り測って決めた(実測):
                  ・下限が無い(flex-1 だけ) … 幅900px で ？ が **46px** まで縮み、もう少し狭いと決まり7 の 44px を割る
                  ・下限が 7rem(112px)だけ  … 幅 820〜960px で 帯が 50px → **109px**(2行になる)。
                                              911px は現場の 1366px ノートPC の拡大150%、781px は 175%。
                  → 広い時(xl = 1280px 以上)は 7rem で「読み方」の1行を出し、
                    狭い時は 3rem(48px。44px 以上)まで縮めて **帯を1行のまま** 収める。
                ⚠ 下限を 44px 未満にしない・xl の下限を外さない(見張り: ui-density-parts-prod3.test.mjs PC3)。
                ⚠ この説明は **「activeMode が anomaly か standardize なら」の行より前** に置く。
                   かっこの中(式の途中)へ入れると、波かっこの説明が JSX の子ではなく
                   「オブジェクトの書き出し」と読まれ、画面が丸ごと出なくなる
                   (2026-09-08 実測: 写しで分析の画面が真っ白になり、scripts/verify-prod3-bands.mjs が
                    「分析の札が見つかりません」と赤にした。字の見張りは comment を落として読むので気付けない)。 */}
            {(activeMode === 'anomaly' || activeMode === 'standardize') && (
            <details data-fold="analysis-sub-howto" className="min-w-[3rem] xl:min-w-[7rem] flex-1 bg-slate-50 rounded-xl border">
              <summary className="flex min-h-[2.75rem] cursor-pointer select-none list-none items-center gap-1 px-3 text-xs font-bold text-slate-600">
                <span className="truncate">{activeMode === 'anomaly'
                  ? '読み方: 怪しい値のセルをタップ →「目標で埋める / 実時間を手入力 / 📦該当なし / そのまま」'
                  : '読み方: ③④で効果が出たら、基準時間を更新して作業順を固定する'}</span>
                <span className="text-slate-400 shrink-0">？</span>
              </summary>
              <div className="absolute right-0 top-full mt-1 z-30 w-[420px] max-w-full bg-white border rounded-xl shadow-lg px-4 py-3">
                {activeMode === 'anomaly' && (
                <div className="text-xs text-slate-600 bg-amber-50 border border-amber-200 rounded-lg p-2.5 leading-relaxed">
                  <b>まず土台＝データを正す。</b>0秒・4時間超・時刻矛盾などの<b>怪しい値</b>を直すか「<b className="text-amber-700">該当なし(対象外)</b>」にしてから、②で分析します（汚れたデータだと分析が嘘になります）。<br/>
                  セルをタップ →「目標で埋める / 実時間を手入力 / 📦該当なし / そのまま」。<b>工程名タップ</b>で「#2以降をまとめて該当なし」（ロットで1回だけの工程の過去データ向け）。
                </div>
                )}
                {activeMode === 'standardize' && (
                <div className="text-sm text-slate-600 bg-indigo-50 border border-indigo-200 rounded-lg p-3 leading-relaxed">
                  改善（③④）で効果が出たら、<b>その成果を「標準」に反映して定着</b>させます。基準時間を更新し、安定した作業順を固定します。
                </div>
                )}
              </div>
            </details>
            )}
            {/* ⤢ 広く使う: 上のバー・大分類の帯を畳んで中身だけにする(製品と同じ)。
                ⚠既定はOFF(今までどおり)。押した人にだけ効き、この端末に覚える(localStorage)。
                ⚠畳んでいる間もこのボタンは必ず見える = 戻る道が消えない。 */}
            {onToggleWide && (
              <button
                onClick={onToggleWide}
                data-wide-toggle={wide ? 'on' : 'off'}
                title={wide ? '元に戻す（上のバー・中タブ・グループを出す）' : '広く使う（上のバー・中タブ・グループを畳んで中身を広げる）'}
                className={`ml-auto shrink-0 min-h-11 min-w-11 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 ${wide ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
              >
                {wide ? <Minimize2 className="w-5 h-5"/> : <Maximize2 className="w-5 h-5"/>}
                <span className="hidden lg:inline whitespace-nowrap">{wide ? '元に戻す' : '広く使う'}</span>
              </button>
            )}
          </div>
       </div>

       <div className="flex-1 overflow-y-auto p-6">
          {/* 「本日の生産状況」タブ (workerProgress) は全体進捗ビューと機能が重複するため削除した。
              activeMode='daily' 状態のロットを開いていた場合のために、初期値は 'process' に変更済み。 */}

           {/* Defect Analysis Tab — KPI + チャート化 */}
           {activeMode === 'defects' && (() => {
             const ds = defectStats;
             const maxModel = Math.max(1, ...ds.models.map(x => x.count));
             const maxStep = Math.max(1, ...ds.steps.map(x => x.count));
             const maxProc = Math.max(1, ...ds.processes.map(x => x.count));
             const maxWorker = Math.max(1, ...ds.workers.map(x => x.count));
             const maxMonth = Math.max(1, ...ds.trendMonths.map(x => x.count));
             return (
             <div className="space-y-6">
               {/* フィルタUIはヘッダーに統一済 */}

               {/* KPI 4枚 */}
               <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                 <div className="bg-white border-2 border-slate-200 p-4 rounded-xl shadow-sm">
                   <div className="text-xs font-bold text-slate-500 mb-1">完了ロット数</div>
                   <div className="text-3xl font-black text-slate-800">{ds.totalCompletedLots}<span className="text-sm font-normal ml-1">件</span></div>
                 </div>
                 <div className="bg-gradient-to-br from-rose-50 to-rose-100 border-2 border-rose-200 p-4 rounded-xl shadow-sm">
                   <div className="text-xs font-bold text-rose-600 mb-1">不具合発生ロット</div>
                   <div className="text-3xl font-black text-rose-700">{ds.defectLotCount}<span className="text-sm font-normal ml-1">件</span></div>
                   {/* 🚨 2026-08-23: 何を数えた数字かを画面に書く(この数は完了していないロットも含む) */}
                   <div className="text-xs text-rose-600/80 mt-0.5">作業中・一時停止も含む全ロット</div>
                 </div>
                 <div className="bg-gradient-to-br from-amber-50 to-amber-100 border-2 border-amber-200 p-4 rounded-xl shadow-sm">
                   <div className="text-xs font-bold text-amber-700 mb-1">不具合率</div>
                   <div className="text-3xl font-black text-amber-700">{rateScope.otherDimActive ? '—' : <>{ds.defectRate}<span className="text-sm font-normal ml-1">%</span></>}</div>
                   {rateScope.modelScoped && <div className="fi-tap-text text-amber-600 mt-0.5">分母＝品目コード「{dimModel}」の完了ロット</div>}
                   {/* 🚨 2026-08-23: 分子と分母を必ず添える(以前は分子だけ母集団が違い100%超えが出た) */}
                   <div className="text-xs text-amber-700/80 mt-0.5">完了ロット {ds.defectCompletedLotCount} / {ds.totalCompletedLots} 件</div>
                 </div>
                 <div className="bg-white border-2 border-slate-200 p-4 rounded-xl shadow-sm">
                   <div className="text-xs font-bold text-slate-500 mb-1 flex items-center justify-between">
                     <span>不具合総件数</span>
                     {ds.prevCount > 0 || ds.totalDefects > 0 ? (
                       <span className={`text-xs font-black px-1.5 py-0.5 rounded ${ds.diff > 0 ? 'bg-rose-200 text-rose-800' : ds.diff < 0 ? 'bg-emerald-200 text-emerald-800' : 'bg-slate-200 text-slate-600'}`} title={`前期間: ${ds.prevCount}件`}>
                         {ds.diff > 0 ? '▲' : ds.diff < 0 ? '▼' : '—'} {Math.abs(ds.diff)}件 ({ds.diffRate > 0 ? '+' : ''}{ds.diffRate.toFixed(0)}%)
                       </span>
                     ) : null}
                   </div>
                   <div className="text-3xl font-black text-slate-700">{ds.totalDefects}<span className="text-sm font-normal ml-1">件</span></div>
                   <div className="text-xs text-slate-500 mt-1">前期間 {ds.prevCount}件</div>
                 </div>
               </div>

               {/* 月別推移 */}
               <div className="bg-white rounded-xl shadow-sm border p-4">
                 <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><Activity className="w-4 h-4 text-rose-600"/> 月別推移 (直近12ヶ月)</h3>
                 <div className="flex items-end gap-1 h-32">
                   {ds.trendMonths.map((m, i) => {
                     const h = (m.count / maxMonth) * 100;
                     const isHighlight = m.count === maxMonth && m.count > 0;
                     return (
                       <div key={i} className="flex-1 flex flex-col items-center justify-end gap-1 group">
                         <div className="text-xs font-mono font-bold text-slate-600">{m.count}</div>
                         <div className={`w-full rounded-t transition-all ${isHighlight ? 'bg-rose-600' : 'bg-rose-300 group-hover:bg-rose-400'}`} style={{ height: `${Math.max(2, h)}%`, minHeight: m.count > 0 ? '4px' : '2px' }}/>
                         <div className="text-xs text-slate-500 mt-0.5">{m.label}</div>
                       </div>
                     );
                   })}
                 </div>
               </div>

               {/* 品目別 + 工程別 */}
               <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                 <div className="bg-white rounded-xl shadow-sm border p-4">
                   <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><Tag className="w-4 h-4 text-rose-600"/> 品目別ワースト</h3>
                   <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                     {ds.models.length === 0 && <div className="text-center text-slate-400 text-sm py-8">データなし</div>}
                     {ds.models.map((m, i) => {
                       const pct = (m.count / maxModel) * 100;
                       const ratio = Math.round(m.count / Math.max(1, ds.totalDefects) * 100);
                       return (
                         <div key={i} className="flex items-center gap-2">
                           <span className="text-xs font-bold text-slate-700 w-32 truncate shrink-0" title={m.name}>{i+1}. {m.name}</span>
                           <div className="flex-1 bg-slate-100 rounded-full h-6 relative overflow-hidden">
                             <div className="h-full bg-gradient-to-r from-rose-500 to-rose-600 rounded-full transition-all" style={{ width: `${pct}%` }}/>
                             <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">{m.count}件 <span className="text-xs opacity-70 ml-1">({ratio}%)</span></div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 </div>
                 <div className="bg-white rounded-xl shadow-sm border p-4">
                   <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><CheckSquare className="w-4 h-4 text-blue-600"/> 項目別ワースト</h3>
                   <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                     {ds.steps.length === 0 && <div className="text-center text-slate-400 text-sm py-8">データなし</div>}
                     {ds.steps.map((s, i) => {
                       const pct = (s.count / maxStep) * 100;
                       const ratio = Math.round(s.count / Math.max(1, ds.totalDefects) * 100);
                       return (
                         <div key={i} className="flex items-center gap-2">
                           <span className="text-xs font-bold text-slate-700 w-32 truncate shrink-0" title={s.name}>{i+1}. {s.name}</span>
                           <div className="flex-1 bg-slate-100 rounded-full h-6 relative overflow-hidden">
                             <div className="h-full bg-gradient-to-r from-blue-500 to-blue-600 rounded-full transition-all" style={{ width: `${pct}%` }}/>
                             <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">{s.count}件 <span className="text-xs opacity-70 ml-1">({ratio}%)</span></div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 </div>
               </div>

               {/* 原因工程別 + 報告者別 */}
               <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                 <div className="bg-white rounded-xl shadow-sm border p-4">
                   <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-orange-600"/> 原因工程別</h3>
                   <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                     {ds.processes.length === 0 && <div className="text-center text-slate-400 text-sm py-8">データなし</div>}
                     {ds.processes.map((p, i) => {
                       const pct = (p.count / maxProc) * 100;
                       const ratio = Math.round(p.count / Math.max(1, ds.totalDefects) * 100);
                       return (
                         <div key={i} className="flex items-center gap-2">
                           <span className="text-xs font-bold text-slate-700 w-32 truncate shrink-0" title={p.name}>{i+1}. {p.name}</span>
                           <div className="flex-1 bg-slate-100 rounded-full h-6 relative overflow-hidden">
                             <div className="h-full bg-gradient-to-r from-orange-500 to-orange-600 rounded-full transition-all" style={{ width: `${pct}%` }}/>
                             <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">{p.count}件 <span className="text-xs opacity-70 ml-1">({ratio}%)</span></div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 </div>
                 <div className="bg-white rounded-xl shadow-sm border p-4">
                   <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><User className="w-4 h-4 text-amber-600"/> 報告者別</h3>
                   <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                     {ds.workers.length === 0 && <div className="text-center text-slate-400 text-sm py-8">データなし</div>}
                     {ds.workers.map((w, i) => {
                       const pct = (w.count / maxWorker) * 100;
                       return (
                         <div key={i} className="flex items-center gap-2">
                           <span className="text-xs font-bold text-slate-700 w-32 truncate shrink-0">{w.name}</span>
                           <div className="flex-1 bg-slate-100 rounded-full h-6 relative overflow-hidden">
                             <div className="h-full bg-gradient-to-r from-amber-400 to-amber-500 rounded-full transition-all" style={{ width: `${pct}%` }}/>
                             <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">{w.count}件</div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 </div>
               </div>

               <div className="bg-white rounded-xl shadow-sm border flex flex-col min-h-[15rem] overflow-hidden">
                 <div className="p-4 border-b font-bold text-slate-700 bg-slate-50 flex justify-between items-center">
                   <span>報告履歴</span>
                   <div className="flex items-center gap-2">
                     <button onClick={handleDefectExcel} className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded text-xs font-bold flex items-center gap-1 shadow-sm"><FileSpreadsheet className="w-4 h-4" /> Excel</button>
                   </div>
                 </div>
                 <div className="overflow-y-auto p-0 flex-1">
                   <table className="w-full text-left border-collapse text-sm">
                     <thead className="sticky top-0 bg-slate-50 shadow-sm z-10 text-slate-500">
                       <tr className="border-b">
                         <th className="p-3 font-bold">日時</th>
                         <th className="p-3 font-bold">品目コード</th>
                         <th className="p-3 font-bold">指図番号</th>
                         <th className="p-3 font-bold">報告項目</th>
                         <th className="p-3 font-bold">内容</th>
                         <th className="p-3 font-bold">原因工程</th>
                         <th className="p-3 font-bold">写真</th>
                         <th className="p-3 font-bold">報告者</th>
                         <th className="p-3 font-bold text-center">操作</th>
                       </tr>
                     </thead>
                     <tbody>
                       {defectStats.defects.map((d, i) => (
                         <tr key={i} className="border-b hover:bg-rose-50 transition-colors">
                           <td className="p-3 text-xs text-slate-500 whitespace-nowrap">{d.timestamp ? new Date(d.timestamp).toLocaleString() : '-'}</td>
                           <td className="p-3 font-bold text-slate-800 whitespace-nowrap">{d.lot?.model || ''}</td>
                           <td className="p-3 text-xs text-slate-400">{d.lot?.orderNo || ''}</td>
                           <td className="p-3 text-xs">{d.stepInfo?.title || '全体'}</td>
                           <td className="p-3 text-rose-600 font-bold whitespace-pre-wrap">{d.label || ''}</td>
                           <td className="p-3 text-xs font-bold whitespace-nowrap">{d.causeProcess ? <span className="bg-orange-100 text-orange-700 px-2 py-0.5 rounded">{d.causeProcess}</span> : '-'}</td>
                           <td className="p-3 text-center">{d.photos && d.photos.length > 0 ? <button onClick={() => setExpandedDefectImage(Array.isArray(d.photoMarks) ? { photos: d.photos, marks: d.photoMarks } : d.photos)} className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded text-xs font-bold hover:bg-blue-200">{d.photos.length}枚</button> : '-'}</td>
                           <td className="p-3 text-xs text-slate-600 whitespace-nowrap">{d.workerName || ''}</td>
                           <td className="p-3 text-center">
                             <div className="flex items-center justify-center gap-1">
                               <button onClick={() => triggerEditInterruption(d, d.lot.id, 'defect')} className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded" title="編集"><Pencil className="w-4 h-4" /></button>
                               <button onClick={() => triggerDeleteInterruption(d.id, d.lot.id, '不具合報告')} className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded" title="削除"><Trash2 className="w-4 h-4" /></button>
                             </div>
                           </td>
                         </tr>
                       ))}
                       {defectStats.defects.length === 0 && <tr><td colSpan="9" className="p-8 text-center text-slate-400">不具合報告はありません</td></tr>}
                     </tbody>
                   </table>
                 </div>
               </div>
               {/* 🔁 やり直し(再作業)の中身(製品と同じ表・部品は品目コード｜品名で出す) */}
               <ReworkAnalysisPanel lots={lots} templates={templates} settings={settings} isInPeriod={isInDefectPeriod} />
             </div>
             );
           })()}

           {/* Complaints / Observations Tab — KPI + 横棒チャート + 月別推移 + 詳細 */}
           {/* 📒 台帳(ロットに紐づかない記録を いつでも登録・後から直す) */}
           {showLedger && <MinorReportLedgerModal reports={minorReports} lots={lots} workers={workers} currentUserName={currentUserName} saveData={saveData} deleteData={deleteData} itemMaster={settings?.itemMaster || {}} onClose={() => setShowLedger(false)} />}
           {activeMode === 'complaints' && (
             <div className="flex justify-end mb-2">
               <button onClick={() => setShowLedger(true)} className="px-3 py-1.5 rounded-lg text-xs font-black text-white bg-purple-600 hover:bg-purple-700 flex items-center gap-1.5"><Megaphone className="w-4 h-4"/> いつでも登録・台帳（全{minorReports.length}件）</button>
             </div>
           )}
           {activeMode === 'complaints' && (() => {
             const cs = complaintStats;
             const maxLabel = Math.max(1, ...cs.labels.map(x => x.count));
             const maxStep = Math.max(1, ...cs.steps.map(x => x.count));
             const maxWorker = Math.max(1, ...cs.workers.map(x => x.count));
             const maxModel = Math.max(1, ...cs.models.map(x => x.count));
             const maxMonth = Math.max(1, ...cs.trendMonths.map(x => x.count));
             const topLabel = cs.labels[0];
             const topStep = cs.steps[0];
             const topReporter = cs.workers[0];
             return (
             <div className="space-y-6">
               {/* フィルタUIはヘッダーに統一済 */}

               {/* KPI: 4枚カード */}
               <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                 <div className="bg-gradient-to-br from-purple-50 to-purple-100 border-2 border-purple-200 p-4 rounded-xl shadow-sm">
                   <div className="text-xs font-bold text-purple-600 mb-1 flex items-center justify-between">
                     <span>総報告数</span>
                     {cs.prevCount > 0 || cs.totalComplaints > 0 ? (
                       <span className={`text-xs font-black px-1.5 py-0.5 rounded ${cs.diff > 0 ? 'bg-rose-200 text-rose-800' : cs.diff < 0 ? 'bg-emerald-200 text-emerald-800' : 'bg-slate-200 text-slate-600'}`} title={`前期間: ${cs.prevCount}件`}>
                         {cs.diff > 0 ? '▲' : cs.diff < 0 ? '▼' : '—'} {Math.abs(cs.diff)}件 ({cs.diffRate > 0 ? '+' : ''}{cs.diffRate.toFixed(0)}%)
                       </span>
                     ) : null}
                   </div>
                   <div className="text-3xl font-black text-purple-700">{cs.totalComplaints}<span className="text-sm font-normal ml-1">件</span></div>
                   <div className="text-xs text-purple-500 mt-1">{cs.avgPerDay > 0 ? `1日平均 ${cs.avgPerDay.toFixed(1)}件 / 前期間 ${cs.prevCount}件` : `前期間 ${cs.prevCount}件`}</div>
                 </div>
                 <div className="bg-white border-2 border-slate-200 p-4 rounded-xl shadow-sm">
                   <div className="text-xs font-bold text-slate-500 mb-1">最多カテゴリ</div>
                   <div className="text-lg font-black text-slate-800 truncate" title={topLabel?.name}>{topLabel?.name || '—'}</div>
                   <div className="text-xs text-slate-500 mt-1">{topLabel ? `${topLabel.count}件 (${Math.round(topLabel.count / Math.max(1, cs.totalComplaints) * 100)}%)` : '—'}</div>
                 </div>
                 <div className="bg-white border-2 border-slate-200 p-4 rounded-xl shadow-sm">
                   <div className="text-xs font-bold text-slate-500 mb-1">最多発生工程</div>
                   <div className="text-lg font-black text-slate-800 truncate" title={topStep?.name}>{topStep?.name || '—'}</div>
                   <div className="text-xs text-slate-500 mt-1">{topStep ? `${topStep.count}件 (${Math.round(topStep.count / Math.max(1, cs.totalComplaints) * 100)}%)` : '—'}</div>
                 </div>
                 <div className="bg-white border-2 border-slate-200 p-4 rounded-xl shadow-sm">
                   <div className="text-xs font-bold text-slate-500 mb-1">トップ報告者</div>
                   <div className="text-lg font-black text-slate-800 truncate" title={topReporter?.name}>{topReporter?.name || '—'}</div>
                   <div className="text-xs text-slate-500 mt-1">{topReporter ? `${topReporter.count}件 / 全${cs.workers.length}名` : '—'}</div>
                 </div>
               </div>

               {/* 気づき・改善(工程の提案) ― 軽微不良(品質)とは別概念。タブ名「軽微不良・改善提案」の“改善”側をここに出す。 */}
               <div className="bg-white rounded-xl shadow-sm border-2 border-indigo-200 p-4">
                 <h3 className="font-bold text-indigo-700 mb-2 flex items-center gap-2"><Lightbulb className="w-4 h-4"/> 気づき・改善（工程の提案） <span className="text-indigo-500">{improvementStats.total}件</span></h3>
                 <div className="text-xs text-slate-500 mb-2">作業画面の「気づき・改善」で残した工程の提案（細分化/追加/変更/削除/順番）。軽微不良（品質の不良）とは別物です。</div>
                 {improvementStats.total === 0 ? (
                   <div className="text-slate-400 text-sm py-3">この期間の気づき・改善はありません。</div>
                 ) : (
                   <div className="space-y-3">
                     <div className="flex flex-wrap gap-1.5">
                       {improvementStats.kinds.map((k, i) => (<span key={i} className="text-xs bg-indigo-50 border border-indigo-200 text-indigo-700 rounded px-2 py-0.5 font-bold">{k.name} {k.count}</span>))}
                     </div>
                     <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 border-t border-slate-100">
                       {improvementStats.items.map((im, i) => (
                         <div key={im.id || i} className="py-2 flex items-start gap-2 text-xs">
                           <span className="bg-indigo-600 text-white text-xs font-bold px-1.5 py-0.5 rounded shrink-0">{im.kindLabel}</span>
                           <div className="flex-1 min-w-0">
                             <div className="text-slate-800 whitespace-pre-wrap break-words">{im.label || '内容未記載'}</div>
                             <div className="text-xs text-slate-400 mt-0.5">{im.stepTitle} · {im.lot?.model || ''} · {im.lot?.orderNo || ''} · {im.workerName} · {im.timestamp ? new Date(im.timestamp).toLocaleDateString('ja-JP') : ''}</div>
                           </div>
                           <button onClick={() => triggerDeleteInterruption(im.id, im.lot?.id, '気づき・改善')} className="text-slate-300 hover:text-rose-500 shrink-0" title="削除"><Trash2 className="w-3.5 h-3.5"/></button>
                         </div>
                       ))}
                     </div>
                   </div>
                 )}
               </div>

               {/* 月別推移バー */}
               <div className="bg-white rounded-xl shadow-sm border p-4">
                 <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><Activity className="w-4 h-4 text-purple-600"/> 月別推移 (直近12ヶ月)</h3>
                 <div className="flex items-end gap-1 h-32">
                   {cs.trendMonths.map((m, i) => {
                     const h = (m.count / maxMonth) * 100;
                     const isHighlight = m.count === maxMonth && m.count > 0;
                     return (
                       <div key={i} className="flex-1 flex flex-col items-center justify-end gap-1 group">
                         <div className="text-xs font-mono font-bold text-slate-600">{m.count}</div>
                         <div className={`w-full rounded-t transition-all ${isHighlight ? 'bg-purple-600' : 'bg-purple-300 group-hover:bg-purple-400'}`} style={{ height: `${Math.max(2, h)}%`, minHeight: m.count > 0 ? '4px' : '2px' }}/>
                         <div className="text-xs text-slate-500 mt-0.5">{m.label}</div>
                       </div>
                     );
                   })}
                 </div>
               </div>

               {/* カテゴリ別 + 工程別 横棒チャート */}
               <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                 <div className="bg-white rounded-xl shadow-sm border p-4">
                   <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><Megaphone className="w-4 h-4 text-purple-600"/> カテゴリ別 (件数順)</h3>
                   <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                     {cs.labels.length === 0 && <div className="text-center text-slate-400 text-sm py-8">データなし</div>}
                     {cs.labels.map((m, i) => {
                       const pct = (m.count / maxLabel) * 100;
                       const ratioOfTotal = Math.round(m.count / Math.max(1, cs.totalComplaints) * 100);
                       return (
                         <div key={i} className="flex items-center gap-2">
                           <span className="text-xs font-bold text-slate-700 w-32 truncate shrink-0" title={m.name}>{m.name}</span>
                           <div className="flex-1 bg-slate-100 rounded-full h-6 relative overflow-hidden">
                             <div className="h-full bg-gradient-to-r from-purple-500 to-purple-600 rounded-full transition-all" style={{ width: `${pct}%` }}/>
                             <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">{m.count}件 <span className="text-xs opacity-70 ml-1">({ratioOfTotal}%)</span></div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 </div>
                 <div className="bg-white rounded-xl shadow-sm border p-4">
                   <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><CheckSquare className="w-4 h-4 text-blue-600"/> 工程別 (件数順)</h3>
                   <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                     {cs.steps.length === 0 && <div className="text-center text-slate-400 text-sm py-8">データなし</div>}
                     {cs.steps.map((s, i) => {
                       const pct = (s.count / maxStep) * 100;
                       const ratio = Math.round(s.count / Math.max(1, cs.totalComplaints) * 100);
                       return (
                         <div key={i} className="flex items-center gap-2">
                           <span className="text-xs font-bold text-slate-700 w-32 truncate shrink-0" title={s.name}>{s.name}</span>
                           <div className="flex-1 bg-slate-100 rounded-full h-6 relative overflow-hidden">
                             <div className="h-full bg-gradient-to-r from-blue-500 to-blue-600 rounded-full transition-all" style={{ width: `${pct}%` }}/>
                             <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">{s.count}件 <span className="text-xs opacity-70 ml-1">({ratio}%)</span></div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 </div>
               </div>

               {/* 報告者別 + 品目別 */}
               <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                 <div className="bg-white rounded-xl shadow-sm border p-4">
                   <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><User className="w-4 h-4 text-amber-600"/> 報告者別</h3>
                   <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                     {cs.workers.length === 0 && <div className="text-center text-slate-400 text-sm py-8">データなし</div>}
                     {cs.workers.map((w, i) => {
                       const pct = (w.count / maxWorker) * 100;
                       return (
                         <div key={i} className="flex items-center gap-2">
                           <span className="text-xs font-bold text-slate-700 w-32 truncate shrink-0">{w.name}</span>
                           <div className="flex-1 bg-slate-100 rounded-full h-6 relative overflow-hidden">
                             <div className="h-full bg-gradient-to-r from-amber-400 to-amber-500 rounded-full transition-all" style={{ width: `${pct}%` }}/>
                             <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">{w.count}件</div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 </div>
                 <div className="bg-white rounded-xl shadow-sm border p-4">
                   <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2"><Tag className="w-4 h-4 text-emerald-600"/> 品目別</h3>
                   <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                     {cs.models.length === 0 && <div className="text-center text-slate-400 text-sm py-8">データなし</div>}
                     {cs.models.map((m, i) => {
                       const pct = (m.count / maxModel) * 100;
                       const ratio = Math.round(m.count / Math.max(1, cs.totalComplaints) * 100);
                       return (
                         <div key={i} className="flex items-center gap-2">
                           <span className="text-xs font-bold text-slate-700 w-32 truncate shrink-0" title={m.name}>{m.name}</span>
                           <div className="flex-1 bg-slate-100 rounded-full h-6 relative overflow-hidden">
                             <div className="h-full bg-gradient-to-r from-emerald-500 to-emerald-600 rounded-full transition-all" style={{ width: `${pct}%` }}/>
                             <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">{m.count}件 <span className="text-xs opacity-70 ml-1">({ratio}%)</span></div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 </div>
               </div>

               {/* 詳細テーブル */}
               <div className="bg-white rounded-xl shadow-sm border flex flex-col min-h-[15rem] overflow-hidden">
                 <div className="p-4 border-b font-bold text-slate-700 bg-slate-50 flex justify-between items-center">
                   <span className="flex items-center gap-2"><FileSpreadsheet className="w-4 h-4 text-slate-500"/> 詳細一覧 ({cs.totalComplaints}件)</span>
                 </div>
                 <div className="overflow-y-auto p-0 flex-1 max-h-96">
                   <table className="w-full text-left border-collapse text-sm">
                     <thead className="sticky top-0 bg-slate-50 shadow-sm z-10 text-slate-500">
                       <tr className="border-b">
                         <th className="p-3 font-bold">日時</th>
                         <th className="p-3 font-bold">品目コード / 指図</th>
                         <th className="p-3 font-bold">工程</th>
                         <th className="p-3 font-bold">内容</th>
                         <th className="p-3 font-bold">報告者</th>
                         <th className="p-3 font-bold text-center">操作</th>
                       </tr>
                     </thead>
                     <tbody>
                       {cs.complaints.map((d, i) => (
                         <tr key={i} className="border-b hover:bg-purple-50 transition-colors">
                           <td className="p-3 text-xs text-slate-500 whitespace-nowrap">{d.timestamp ? new Date(d.timestamp).toLocaleString() : '-'}</td>
                           <td className="p-3 font-bold text-slate-800 whitespace-nowrap">{d.lot?.model || ''} <span className="text-xs text-slate-400 ml-1 font-normal">{d.lot?.orderNo || ''}</span></td>
                           <td className="p-3 text-xs">{d.stepInfo?.title || '全体'}</td>
                           <td className="p-3 text-purple-700 font-bold whitespace-pre-wrap">{d.label || ''}</td>
                           <td className="p-3 text-xs text-slate-600 whitespace-nowrap">{d.workerName || ''}</td>
                           <td className="p-3 text-center">
                             <div className="flex items-center justify-center gap-1">
                               {/* NG判定から合流した行は中断の記録ではない(作業画面の NG 理由)ので、ここでは直さない・消さない */}
                               {d._src === 'ng' ? <span className="fi-tap-text text-rose-600 font-bold" title="作業画面の NG判定の理由から数えています">NG判定</span> : d._src === 'minor' ? <button onClick={() => setShowLedger(true)} className="fi-tap-text text-purple-700 font-bold underline" title="台帳の記録は台帳の窓で直します">台帳</button> : (<>
                               <button onClick={() => triggerEditInterruption(d, d.lot.id, 'complaint')} className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded" title="編集"><Pencil className="w-4 h-4" /></button>
                               <button onClick={() => triggerDeleteInterruption(d.id, d.lot.id, '軽微不良')} className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded" title="削除"><Trash2 className="w-4 h-4" /></button>
                               </>)}
                             </div>
                           </td>
                         </tr>
                       ))}
                       {cs.complaints.length === 0 && <tr><td colSpan="6" className="p-8 text-center text-slate-400">報告はありません</td></tr>}
                     </tbody>
                   </table>
                 </div>
               </div>
             </div>
             );
           })()}

           {activeMode === 'process' && (
             <ProcessInsightsTab
               lots={lots}
               workers={workers}
               customTargetTimes={settings.customTargetTimes || {}}
               onSaveSettings={saveSettings}
               targetTimeHistory={settings.targetTimeHistory || []}
               settings={settings}
               saveData={saveData}
               currentUserName={currentUserName}
             />
           )}

           {activeMode === 'direct-indirect' && (() => {
             // 共通フィルタ (defectFilter*) を使う。月単位なら当月、範囲指定なら期間指定。
             let fromTs, toTs;
             if (defectFilterMode === 'month') {
               const [yStr, mStr] = (defectFilterMonth || '').split('-');
               const y = Number(yStr), m = Number(mStr);
               fromTs = new Date(y, m - 1, 1); fromTs.setHours(0,0,0,0);
               toTs = new Date(y, m, 0); toTs.setHours(23,59,59,999); // 月末
             } else {
               fromTs = new Date(defectFilterStart); fromTs.setHours(0,0,0,0);
               toTs = new Date(defectFilterEnd); toTs.setHours(23,59,59,999);
             }

             // 直工集計（作業者別）
             const workerDirect = {};
             lots.forEach(lot => {
               if (!lot.tasks) return;
               Object.entries(lot.tasks).forEach(([key, task]) => {
                 if (!task.duration || task.duration <= 0 || !task.workerName) return;
                 const taskEnd = (task.startTime || lot.workStartTime || lot.createdAt || 0) + (task.duration * 1000);
                 if (taskEnd < fromTs.getTime() || taskEnd > toTs.getTime() + 86400000) return;
                 workerDirect[task.workerName] = (workerDirect[task.workerName] || 0) + task.duration;
               });
             });
             // 間接集計（作業者別・ジャンル別）
             const workerIndirect = {};
             const catTotals = {};
             indirectWork.forEach(w => {
               if (!w.workerName || !w.duration) return;
               if (w.startTime < fromTs.getTime() || w.startTime > toTs.getTime() + 86400000) return;
               if (isDirectOther(w)) return; // 🔧 X8 直工その他は「間接」に混ぜない(製品と同じ)
               workerIndirect[w.workerName] = (workerIndirect[w.workerName] || 0) + w.duration;
               catTotals[w.category] = (catTotals[w.category] || 0) + w.duration;
             });
             const allNames = [...new Set([...Object.keys(workerDirect), ...Object.keys(workerIndirect)])];
             const totalDirect = Object.values(workerDirect).reduce((a, b) => a + b, 0);
             const totalIndirect = Object.values(workerIndirect).reduce((a, b) => a + b, 0);
             const totalAll = totalDirect + totalIndirect;
             const directRatio = totalAll > 0 ? (totalDirect / totalAll) * 100 : 0;
             const catEntries = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
             const maxCat = catEntries.length > 0 ? catEntries[0][1] : 1;

             return (
               <div className="space-y-6">
                 {/* 期間はヘッダーの共通フィルタで指定 */}
                 {/* 全体直間比率 */}
                 <div className="bg-white rounded-xl border shadow-sm p-5">
                   <h3 className="font-bold text-slate-800 mb-3">全体の直間比率</h3>
                   <div className="flex h-10 rounded-lg overflow-hidden mb-3">
                     {totalDirect > 0 && <div className="bg-blue-500 flex items-center justify-center text-white text-sm font-bold" style={{width: `${directRatio}%`}}>直工 {directRatio.toFixed(0)}%</div>}
                     {totalIndirect > 0 && <div className="bg-amber-500 flex items-center justify-center text-white text-sm font-bold" style={{width: `${100-directRatio}%`}}>間接 {(100-directRatio).toFixed(0)}%</div>}
                     {totalAll === 0 && <div className="bg-slate-200 flex-1 flex items-center justify-center text-slate-400 text-sm">データなし</div>}
                   </div>
                   <div className="grid grid-cols-3 gap-3 text-center">
                     <div className="bg-blue-50 rounded-lg p-2"><div className="text-xs text-blue-500 font-bold">直工合計</div><div className="text-lg font-black text-blue-700 font-mono">{(totalDirect/3600).toFixed(1)}h</div></div>
                     <div className="bg-amber-50 rounded-lg p-2"><div className="text-xs text-amber-500 font-bold">間接合計</div><div className="text-lg font-black text-amber-700 font-mono">{(totalIndirect/3600).toFixed(1)}h</div></div>
                     <div className="bg-purple-50 rounded-lg p-2"><div className="text-xs text-purple-500 font-bold">直工比率</div><div className="text-lg font-black text-purple-700 font-mono">{directRatio.toFixed(1)}%</div></div>
                   </div>
                 </div>
                 {/* 間接ジャンル別 */}
                 <div className="bg-white rounded-xl border shadow-sm p-5">
                   <h3 className="font-bold text-slate-800 mb-3">間接作業 ジャンル別内訳</h3>
                   {catEntries.length > 0 ? catEntries.map(([cat, sec]) => (
                     <div key={cat} className="flex items-center gap-2 mb-2">
                       <span className="text-xs font-bold text-slate-600 w-16 text-right shrink-0">{cat}</span>
                       <div className="flex-1 bg-slate-100 rounded-full h-6 overflow-hidden"><div className="h-full bg-amber-500 rounded-full flex items-center pl-2" style={{width: `${(sec/maxCat)*100}%`}}><span className="text-xs text-white font-bold">{formatTime(sec)}</span></div></div>
                       <span className="text-xs text-slate-400 w-12 text-right font-mono">{(sec/3600).toFixed(1)}h</span>
                     </div>
                   )) : <div className="text-center text-slate-400 text-sm py-4">データなし</div>}
                 </div>
                 {/* 作業者別 */}
                 <div className="bg-white rounded-xl border shadow-sm p-5">
                   <h3 className="font-bold text-slate-800 mb-3">作業者別 直間比率</h3>
                   {allNames.map(name => {
                     const d = workerDirect[name] || 0, ind = workerIndirect[name] || 0, t = d + ind;
                     const dr = t > 0 ? (d / t) * 100 : 0;
                     return (
                       <div key={name} className="mb-3">
                         <div className="flex justify-between text-xs mb-1"><span className="font-bold">{name}</span><span className="text-slate-400">直工{dr.toFixed(0)}% / 合計{(t/3600).toFixed(2)}h</span></div>
                         <div className="flex h-5 rounded overflow-hidden">{d > 0 && <div className="bg-blue-500" style={{width: `${dr}%`}}/>}{ind > 0 && <div className="bg-amber-500" style={{width: `${100-dr}%`}}/>}</div>
                       </div>
                     );
                   })}
                   {allNames.length === 0 && <div className="text-center text-slate-400 text-sm py-4">データなし</div>}
                 </div>
               </div>
             );
           })()}

           {activeMode === 'worker-eval' && (() => {
             // 作業者別の評価データ生成 (エビデンスベース)
             // 期間フィルタを反映: 完了が isInDefectPeriod に該当するロットのみ
             const completedLots = lots.filter(l => l.status === 'completed' && isInDefectPeriod(toMsAny(l.completedAt) || toMsAny(l.updatedAt)));

             // 自動工程の判定は上の階の isAutoStep(マスタ索引つき・製品と同じ)を使う

             // === 記録の質の件数(taskTimeQualityOf を画面へ・製品と同じ数え方) ===
             //   確定=作業区間あり / 推定=開始〜終了だけ(時間の手入力もここ) / 低信頼=記録が矛盾 / 記録不足=時刻なし
             //   ⚠件数を数えるだけ。並列作業率の式は変えない。
             const timeQualityStats = (() => {
               const c = { confirmed: 0, estimated: 0, unreliable: 0, missing: 0, usable: 0, total: 0 };
               completedLots.forEach(lot => {
                 Object.values(lot.tasks || {}).forEach(t => {
                   if (!t || (t.status !== 'completed' && t.status !== 'ng')) return;
                   c.total++;
                   c[taskTimeQualityOf(t).quality]++;
                   if (hasUsableInterval(t)) c.usable++;
                 });
               });
               return c;
             })();

             // === 1) 工程別の全社ベースタイム (平均) と最速タイムを事前算出 ===
             const stepGlobalTimes = {}; // stepKey → { times: [], targetTime }
             completedLots.forEach(lot => {
               const tasks = lot.tasks || {};
               (lot.steps || []).forEach((step, sIdx) => {
                 const sk = `${lot.model}-${step.title}`;
                 if (!stepGlobalTimes[sk]) stepGlobalTimes[sk] = { times: [], targetTime: step.targetTime || 0 };
                 const tListG = step.lotOnce
                   ? lotOnceKeysOf(tasks, step).map(k => tasks[k])
                   : Array.from({ length: lot.quantity || 1 }, (_, u) => tasks[`${step?.id}-${u}`] || tasks[`${sIdx}-${u}`]);
                 tListG.forEach(t => {
                   const dur = t?.duration;
                   if (dur && dur > 0) stepGlobalTimes[sk].times.push(dur);
                 });
               });
             });
             const stepGlobalMin = {};
             Object.entries(stepGlobalTimes).forEach(([k, v]) => {
               if (v.times.length === 0) return;
               stepGlobalMin[k] = Math.min(...v.times);
             });

             // === 2) 作業者ごとに「自動工程の時間範囲」と「手動工程の時間範囲」を集める ===
             //    これによりロット境界を越えた並列作業 (例: ロットAの自動加工中にロットBの手動作業) を検出
             const intervalsByWorker = {}; // wid -> { auto: [{s,e}], manual: [{s,e,label}] }
             const ensureBucket = (wid) => {
               if (!intervalsByWorker[wid]) intervalsByWorker[wid] = { auto: [], manual: [] };
               return intervalsByWorker[wid];
             };
             completedLots.forEach(lot => {
               const tasks = lot.tasks || {};
               const steps = lot.steps || [];
               const qty = lot.quantity || 1;
               steps.forEach((step, sIdx) => {
                 const auto = isAutoStep(step);
                 const tListI = step.lotOnce
                   ? lotOnceKeysOf(tasks, step).map(k => tasks[k])
                   : Array.from({ length: qty }, (_, u) => tasks[`${step?.id}-${u}`] || tasks[`${sIdx}-${u}`]);
                 tListI.forEach(t => {
                   if (!t || !t.startTime || !t.duration) return;
                   // 作業者ID: task.workerName 優先 → lot.workerId
                   const taskWid = t.workerName ? (workers.find(w => w.name === t.workerName)?.id) : null;
                   const wid = taskWid || lot.workerId;
                   if (!wid) return;
                   const interval = { s: t.startTime, e: t.startTime + t.duration * 1000, lot: lot.orderNo, step: step.title };
                   const bucket = ensureBucket(wid);
                   if (auto) bucket.auto.push(interval);
                   else bucket.manual.push(interval);
                 });
               });
               // monitoring interruption も auto レンジに含める
               (lot.interruptions || []).filter(i => i.type === 'monitoring' && i.startTime).forEach(i => {
                 const wid = lot.workerId;
                 if (!wid) return;
                 const interval = { s: i.startTime, e: i.endTime || (i.startTime + (i.duration || 0) * 1000), lot: lot.orderNo, step: i.label || '監視' };
                 ensureBucket(wid).auto.push(interval);
               });
             });

             // === 3) 作業者ごとの集計 ===
             const workerStats = workers.map(w => {
               const wLots = completedLots.filter(l => l.workerId === w.id);
               let totalTasks = 0, completedTasks = 0, totalDuration = 0;
               let ngCount = 0, reworkTime = 0;
               let onTargetCount = 0, onTargetOpportunities = 0;
               let bestTimeStepCount = 0;
               const stepTimes = {};
               const fastestStepsList = [];

               wLots.forEach(lot => {
                 const tasks = lot.tasks || {};
                 const steps = lot.steps || [];
                 const qty = lot.quantity || 1;
                 const getTask = (step, sIdx, uIdx) => tasks[`${step?.id}-${uIdx}`] || tasks[`${sIdx}-${uIdx}`];
                 steps.forEach((step, sIdx) => {
                   const stepKey = `${lot.model}-${step.title}`;
                   if (!stepTimes[stepKey]) stepTimes[stepKey] = [];
                   const tListE = step.lotOnce
                     ? lotOnceKeysOf(tasks, step).map(k => tasks[k])
                     : Array.from({ length: qty }, (_, uIdx) => getTask(step, sIdx, uIdx));
                   tListE.forEach(task => {
                     if (!task) return;
                     totalTasks++;
                     if (task.status === 'completed' || task.status === 'ng') completedTasks++;
                     const dur = task.duration || 0;
                     totalDuration += dur;
                     if (dur > 0) stepTimes[stepKey].push(dur);
                     if (step.targetTime && step.targetTime > 0 && dur > 0) {
                       onTargetOpportunities++;
                       if (dur <= step.targetTime) onTargetCount++;
                     }
                     if (task.reworks?.length > 0) {
                       ngCount += 1;
                       reworkTime += (task.reworks || []).reduce((a, r) => a + (r.duration || 0), 0);
                     }
                   });
                 });
               });

               // 工程別 最速記録
               Object.entries(stepTimes).forEach(([k, times]) => {
                 if (times.length === 0) return;
                 const myBest = Math.min(...times);
                 const globalBest = stepGlobalMin[k];
                 if (globalBest && myBest <= globalBest) {
                   bestTimeStepCount++;
                   fastestStepsList.push(k.split('-').slice(1).join('-'));
                 }
               });

               // === 並列作業: 自動工程の時間中に手動工程をやっていた秒数を集計 ===
               // ロット境界を越えて検出 (例: ロットAの自動加工中にロットBの梱包)
               const { auto: autoIntervals = [], manual: manualIntervals = [] } = intervalsByWorker[w.id] || {};
               let parallelMs = 0;
               let autoTotalMs = 0;
               autoIntervals.forEach(a => {
                 autoTotalMs += (a.e - a.s);
                 manualIntervals.forEach(m => {
                   const overlapStart = Math.max(a.s, m.s);
                   const overlapEnd = Math.min(a.e, m.e);
                   if (overlapEnd > overlapStart) parallelMs += (overlapEnd - overlapStart);
                 });
               });
               // 同じ自動レンジに複数の手動が重なる場合の二重計上を防ぐため、parallelMs は autoTotalMs を超えない
               parallelMs = Math.min(parallelMs, autoTotalMs);

               const avgTime = completedTasks > 0 ? totalDuration / completedTasks : 0;
               const parallelRate = autoTotalMs > 0 ? (parallelMs / autoTotalMs) * 100 : 0;
               const parallelSec = Math.round(parallelMs / 1000);
               const autoTotalSec = Math.round(autoTotalMs / 1000);
               const onTargetRate = onTargetOpportunities > 0 ? (onTargetCount / onTargetOpportunities) * 100 : 0;

               return {
                 ...w, lotCount: wLots.length, totalTasks, completedTasks, avgTime, totalDuration,
                 parallelRate, parallelSec, autoTotalSec,
                 onTargetRate, onTargetCount, onTargetOpportunities,
                 bestTimeStepCount, fastestStepsList: fastestStepsList.slice(0, 3),
                 ngCount, reworkTime, stepTimes,
               };
             }).filter(w => w.completedTasks > 0);

             // === 4) 全作業者の平均 (ベンチマーク) ===
             const allTaskCount = workerStats.reduce((a, w) => a + w.completedTasks, 0);
             const allTotalDur = workerStats.reduce((a, w) => a + w.totalDuration, 0);
             const groupAvgTime = allTaskCount > 0 ? allTotalDur / allTaskCount : 0;
             // 並列作業: 自動工程時間が一定以上の作業者だけで平均 (1分未満は分母から除外)
             const parallelEligible = workerStats.filter(w => w.autoTotalSec >= 60);
             const groupAvgParallel = parallelEligible.length > 0
               ? parallelEligible.reduce((a, w) => a + w.parallelRate, 0) / parallelEligible.length
               : 0;
             const groupAvgOnTarget = workerStats.length > 0
               ? workerStats.reduce((a, w) => a + w.onTargetRate, 0) / workerStats.length
               : 0;
             const groupAvgNg = workerStats.length > 0
               ? workerStats.reduce((a, w) => a + w.ngCount, 0) / workerStats.length
               : 0;

             // 各作業者に「強み・改善ポイント」を生成 (具体的な根拠つき)
             workerStats.forEach(w => {
               const insights = []; // { type: 'strength'|'gap', text }
               // 速度
               if (groupAvgTime > 0 && w.avgTime > 0) {
                 const speedDiffPct = ((groupAvgTime - w.avgTime) / groupAvgTime) * 100;
                 if (speedDiffPct >= 10) insights.push({ type: 'strength', text: `作業速度が全体平均より ${speedDiffPct.toFixed(0)}% 速い (${formatTime(Math.round(w.avgTime))} vs 平均${formatTime(Math.round(groupAvgTime))})` });
                 else if (speedDiffPct <= -10) insights.push({ type: 'gap', text: `作業速度が全体平均より ${Math.abs(speedDiffPct).toFixed(0)}% 遅い (${formatTime(Math.round(w.avgTime))} vs 平均${formatTime(Math.round(groupAvgTime))}) — 工程改善の余地` });
               }
               // 目標達成率
               if (w.onTargetOpportunities >= 3) {
                 if (w.onTargetRate >= 80) insights.push({ type: 'strength', text: `目標タイム達成率 ${w.onTargetRate.toFixed(0)}% (${w.onTargetCount}/${w.onTargetOpportunities}タスク)` });
                 else if (w.onTargetRate < 50) insights.push({ type: 'gap', text: `目標タイム達成率 ${w.onTargetRate.toFixed(0)}% (${w.onTargetCount}/${w.onTargetOpportunities}タスク) — 半分以下` });
               }
               // 並列作業 (自動工程中に手動工程を進めた時間 ÷ 自動工程の合計時間)
               if (w.autoTotalSec >= 60) {
                 if (w.parallelRate >= 70) insights.push({ type: 'strength', text: `並列作業 ${w.parallelRate.toFixed(0)}% (自動${formatTime(w.autoTotalSec)} のうち ${formatTime(w.parallelSec)} で別工程進行)` });
                 else if (w.parallelRate <= 30) insights.push({ type: 'gap', text: `並列作業 ${w.parallelRate.toFixed(0)}% (自動${formatTime(w.autoTotalSec)} のうち ${formatTime(w.parallelSec)} のみ) — 自動測定中に他工程を進める余地` });
               }
               // 最速
               if (w.bestTimeStepCount > 0) insights.push({ type: 'strength', text: `${w.bestTimeStepCount}工程で全作業者中の最速記録 (${w.fastestStepsList.join(' / ') || '—'})` });
               // 品質: NG発見数が平均以上か (NGを見つけることは品質意識の表れ)
               if (groupAvgNg > 0 && w.ngCount > groupAvgNg * 1.2) insights.push({ type: 'strength', text: `NG発見 ${w.ngCount}件 (平均 ${groupAvgNg.toFixed(1)}件より多い) — 品質意識が高い` });
               if (w.reworkTime > 0 && w.completedTasks > 0) {
                 const reworkRatio = w.reworkTime / w.totalDuration;
                 if (reworkRatio > 0.2) insights.push({ type: 'gap', text: `修正作業に${formatTime(w.reworkTime)} (作業時間の${(reworkRatio*100).toFixed(0)}%) — 初回品質向上の余地` });
               }
               w.insights = insights;
             });

             // 並び順: 1) 目標達成率 → 2) 平均速度 (速い順)
             workerStats.sort((a, b) => {
               if (b.onTargetRate !== a.onTargetRate) return b.onTargetRate - a.onTargetRate;
               return a.avgTime - b.avgTime;
             });

             return (
               <div className="space-y-6">
                 {/* 📋 記録の質 — 実測(作業区間)と推定を混ぜないための件数(製品と同じ帯) */}
                 <div className="bg-indigo-50 border border-indigo-300 rounded-xl p-3 text-xs" data-time-quality-band>
                   <div className="font-bold text-indigo-800 mb-1">📋 この期間の記録の質（完了タスク {timeQualityStats.total.toLocaleString()} 件）</div>
                   <div className="flex flex-wrap gap-1.5">
                     <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">確定 {timeQualityStats.confirmed.toLocaleString()}</span>
                     <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">推定 {timeQualityStats.estimated.toLocaleString()}</span>
                     <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 font-bold">低信頼 {timeQualityStats.unreliable.toLocaleString()}</span>
                     <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-bold">記録不足 {timeQualityStats.missing.toLocaleString()}</span>
                   </div>
                   <div className="text-slate-600 mt-1 leading-relaxed">
                     部品検査は まだ作業の打刻の区間を残していないので、<b>確定は当面 0件</b>です。下の数字は<b>推定</b>（開始〜終了からの再構成・時間の手入力を含む）です。
                     <b>実測と推定は精度が違うので合計しません。</b>
                   </div>
                 </div>
                 {/* 概要 (ベンチマーク) */}
                 <div className="bg-gradient-to-br from-slate-50 to-slate-100 border-2 border-slate-200 rounded-xl p-4">
                   <div className="text-sm font-bold text-slate-700 mb-2 flex items-center gap-2"><Users className="w-4 h-4"/> 全体ベンチマーク (期間内・完了ロット {completedLots.length}件)</div>
                   <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                     <div className="bg-white p-2 rounded">
                       <div className="text-slate-500 font-bold">平均タスク時間</div>
                       <div className="font-black text-slate-800 text-lg">{formatTime(Math.round(groupAvgTime))}</div>
                       <div className="text-xs text-slate-400">{allTaskCount}タスクの平均</div>
                     </div>
                     <div className="bg-white p-2 rounded">
                       <div className="text-slate-500 font-bold">目標達成率 平均</div>
                       <div className="font-black text-slate-800 text-lg">{groupAvgOnTarget.toFixed(0)}%</div>
                       <div className="text-xs text-slate-400">targetTime 以内の割合</div>
                     </div>
                     <div className="bg-white p-2 rounded">
                       <div className="text-slate-500 font-bold">並列作業率 平均</div>
                       <div className="font-black text-slate-800 text-lg">{groupAvgParallel.toFixed(0)}%</div>
                       <div className="text-xs text-slate-400">自動工程中の他工程進行</div>
                     </div>
                     <div className="bg-white p-2 rounded">
                       <div className="text-slate-500 font-bold">NG発見 平均</div>
                       <div className="font-black text-slate-800 text-lg">{groupAvgNg.toFixed(1)}件</div>
                       <div className="text-xs text-slate-400">1人あたり</div>
                     </div>
                   </div>
                 </div>

                 {/* 作業者カード (ベンチマーク比較 + 強み・課題) */}
                 <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-4">
                   {workerStats.map((w, idx) => {
                     const speedDiff = groupAvgTime > 0 && w.avgTime > 0 ? ((groupAvgTime - w.avgTime) / groupAvgTime) * 100 : 0;
                     const onTargetDiff = w.onTargetRate - groupAvgOnTarget;
                     const parallelDiff = w.parallelRate - groupAvgParallel;
                     return (
                     <div key={w.id} className="bg-white rounded-xl shadow-sm border-2 p-5 border-slate-200">
                       <div className="flex items-center gap-3 mb-3 pb-3 border-b">
                         <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 font-black text-xl">{w.name?.[0] || '?'}</div>
                         <div className="flex-1 min-w-0">
                           <div className="font-black text-lg text-slate-800">{w.name}</div>
                           <div className="text-xs text-slate-500">期間内: {w.lotCount}ロット / {w.completedTasks}タスク完了 / 計 {formatTime(Math.round(w.totalDuration))}</div>
                         </div>
                         <div className="text-right shrink-0">
                           <div className="text-xs text-slate-400 font-bold">順位</div>
                           <div className="text-2xl font-black text-amber-500">#{idx + 1}</div>
                         </div>
                       </div>

                       {/* 4 指標 (実数 + 全体平均比) */}
                       <div className="grid grid-cols-2 gap-2 mb-3">
                         <div className="bg-blue-50 border border-blue-200 p-2 rounded-lg">
                           <div className="text-xs text-blue-600 font-bold mb-0.5">平均タスク時間</div>
                           <div className="font-black text-blue-700 text-lg">{formatTime(Math.round(w.avgTime))}</div>
                           <div className={`text-xs font-bold ${speedDiff >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                             {speedDiff >= 0 ? '▲' : '▼'} 平均比 {speedDiff >= 0 ? '+' : ''}{speedDiff.toFixed(0)}%
                           </div>
                         </div>
                         <div className="bg-emerald-50 border border-emerald-200 p-2 rounded-lg">
                           <div className="text-xs text-emerald-600 font-bold mb-0.5">目標達成率</div>
                           <div className="font-black text-emerald-700 text-lg">{w.onTargetRate.toFixed(0)}%</div>
                           <div className="text-xs text-emerald-500">{w.onTargetCount}/{w.onTargetOpportunities}タスク {onTargetDiff !== 0 && `(${onTargetDiff > 0 ? '+' : ''}${onTargetDiff.toFixed(0)}pt)`}</div>
                         </div>
                         <div className="bg-purple-50 border border-purple-200 p-2 rounded-lg">
                           <div className="text-xs text-purple-600 font-bold mb-0.5">並列作業率</div>
                           <div className="font-black text-purple-700 text-lg">{w.parallelRate.toFixed(0)}%</div>
                           <div className="text-xs text-purple-500">自動{formatTime(w.autoTotalSec)}中{formatTime(w.parallelSec)} {parallelDiff !== 0 && `(${parallelDiff > 0 ? '+' : ''}${parallelDiff.toFixed(0)}pt)`}</div>
                         </div>
                         <div className="bg-amber-50 border border-amber-200 p-2 rounded-lg">
                           <div className="text-xs text-amber-600 font-bold mb-0.5">最速記録 / NG発見</div>
                           <div className="font-black text-amber-700 text-lg">{w.bestTimeStepCount}<span className="text-xs">工程</span> / {w.ngCount}<span className="text-xs">件</span></div>
                           <div className="text-xs text-amber-500">{w.fastestStepsList.length > 0 ? `最速: ${w.fastestStepsList.slice(0,2).join(',')}` : '—'}</div>
                         </div>
                       </div>

                       {/* 強み・改善ポイント (根拠つき) */}
                       <div className="space-y-1.5">
                         <div className="text-xs font-bold text-slate-500">▼ 強み・改善ポイント</div>
                         {w.insights.length === 0 && <div className="text-xs text-slate-400 italic">特筆すべき傾向はありません</div>}
                         {w.insights.map((ins, i) => (
                           <div key={i} className={`text-xs px-2 py-1 rounded ${ins.type === 'strength' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
                             <span className="font-bold mr-1">{ins.type === 'strength' ? '◎ 強み:' : '△ 課題:'}</span>{ins.text}
                           </div>
                         ))}
                       </div>
                     </div>
                     );
                   })}
                 </div>

                 {workerStats.length === 0 && <EmptyDataHint text="評価データがありません (期間内の完了ロットが必要です)" />}

               </div>
             );
           })()}

           {activeMode === 'improvement' && (() => {
             const completedLots = lots.filter(l => l.status === 'completed' && isInDefectPeriod(toMsAny(l.completedAt) || toMsAny(l.updatedAt)));

             // === 1) 不要工程あぶり出し ===
             // 各工程の「該当なし率」「不良発生数」「平均時間」を集計し、削除候補をランキング
             // テンプレ単位で分析: 同テンプレで使われてる工程のうち、 80%以上 該当なしのもの = 高確率で削除候補
             const stepStats = {};  // key=`${templateId}::${stepId}` → { templateId, templateName, step, totalAppearances, skippedCount, ngCount, completedDurations, isAuto }
             completedLots.forEach(lot => {
               const tplId = lot.templateId || 'unknown';
               const tpl = templates.find(t => t.id === tplId);
               (lot.steps || []).forEach((step, sIdx) => {
                 const stepKey = `${tplId}::${step.id}`;
                 if (!stepStats[stepKey]) {
                   stepStats[stepKey] = {
                     templateId: tplId,
                     templateName: tpl?.name || '(テンプレ削除済)',
                     step,
                     totalAppearances: 0,
                     skippedCount: 0,
                     ngCount: 0,
                     completedCount: 0,
                     completedDurations: [],
                     isAuto: isAutoStep(step),
                   };
                 }
                 const s = stepStats[stepKey];
                 // ロット1回工程は回数キー(lot-k)、通常工程は台数キー
                 const tListR = step.lotOnce
                   ? lotOnceKeysOf(lot.tasks || {}, step).map(k => lot.tasks?.[k])
                   : Array.from({ length: lot.quantity || 1 }, (_, u) => lot.tasks?.[`${step.id}-${u}`] || lot.tasks?.[`${sIdx}-${u}`]);
                 tListR.forEach(t => {
                   if (!t) return;
                   s.totalAppearances++;
                   if (t.status === 'skipped') s.skippedCount++;
                   else if (t.status === 'ng') s.ngCount++;
                   else if (t.status === 'completed') { s.completedCount++; if (t.duration > 0) s.completedDurations.push(t.duration); }
                 });
               });
             });
             // ランキング: 削除スコア = 該当なし率(*100) - 不良率(*50). NG多い工程は削除しない方がいい。
             const removalCandidates = Object.values(stepStats).map(s => {
               const skipRate = s.totalAppearances > 0 ? (s.skippedCount / s.totalAppearances) : 0;
               const ngRate = s.totalAppearances > 0 ? (s.ngCount / s.totalAppearances) : 0;
               const avgDuration = s.completedDurations.length > 0 ? Math.round(s.completedDurations.reduce((a, b) => a + b, 0) / s.completedDurations.length) : 0;
               const removalScore = skipRate * 100 - ngRate * 50;
               // 完了かつ常にゼロ秒近い = 形骸化してる
               const isFormality = avgDuration > 0 && avgDuration < 10 && s.completedCount >= 5;
               return {
                 ...s,
                 skipRate: Math.round(skipRate * 100),
                 ngRate: Math.round(ngRate * 100),
                 avgDuration,
                 removalScore: Math.round(removalScore),
                 isFormality,
               };
             }).filter(s => s.totalAppearances >= 3).sort((a, b) => b.removalScore - a.removalScore);

             // === 2) 作業者スキル差: 同じ工程を作業者別比較 ===
             const stepWorkerTimes = {}; // key=stepTitle → { [workerId]: [durations] }
             completedLots.forEach(lot => {
               if (!lot.workerId) return;
               (lot.steps || []).forEach((step, sIdx) => {
                 const title = step.title || `step-${sIdx}`;
                 if (!stepWorkerTimes[title]) stepWorkerTimes[title] = { isAuto: isAutoStep(step), byWorker: {} };
                 const tListW = step.lotOnce
                   ? lotOnceKeysOf(lot.tasks || {}, step).map(k => lot.tasks?.[k])
                   : Array.from({ length: lot.quantity || 1 }, (_, u) => lot.tasks?.[`${step.id}-${u}`] || lot.tasks?.[`${sIdx}-${u}`]);
                 tListW.forEach(t => {
                   if (!t || t.status !== 'completed' || !t.duration) return;
                   if (!stepWorkerTimes[title].byWorker[lot.workerId]) stepWorkerTimes[title].byWorker[lot.workerId] = [];
                   stepWorkerTimes[title].byWorker[lot.workerId].push(t.duration);
                 });
               });
             });
             // スキル差ランキング: max/min 比率が大きい工程 = 教育機会大
             const skillGaps = Object.entries(stepWorkerTimes).map(([title, { isAuto, byWorker }]) => {
               const workerAvgs = Object.entries(byWorker)
                 .filter(([, durs]) => durs.length >= 2)
                 .map(([wid, durs]) => {
                   const avg = durs.reduce((a, b) => a + b, 0) / durs.length;
                   const worker = workers.find(w => w.id === wid);
                   return { workerId: wid, workerName: worker?.name || wid.slice(0, 6), avg, sampleCount: durs.length, min: Math.min(...durs), max: Math.max(...durs) };
                 }).sort((a, b) => a.avg - b.avg);
               if (workerAvgs.length < 2) return null;
               const fastest = workerAvgs[0];
               const slowest = workerAvgs[workerAvgs.length - 1];
               const ratio = slowest.avg / fastest.avg;
               return { title, isAuto, workerAvgs, fastest, slowest, ratio, gapPct: Math.round((ratio - 1) * 100) };
             }).filter(Boolean).sort((a, b) => b.ratio - a.ratio);

             // === 3) 並列実績ヒートマップ ===
             // (自動工程キー, 手動工程キー) ペアの並列実行回数
             const parallelPairs = {};  // `${autoTitle}::${manualTitle}` → count
             completedLots.forEach(lot => {
               const stepById = new Map((lot.steps || []).map(s => [s.id, s]));
               const taskEvents = []; // { stepId, start, end }
               Object.entries(lot.tasks || {}).forEach(([k, t]) => {
                 if (!t.firstStartTime || !t.endTime) return;
                 const parts = k.split('-');
                 const unitIdxStr = parts.pop();
                 let stepIdOrIdx = parts.join('-');
                 // ロット1回キー `${id}-lot-${k}` は pop 後 `${id}-lot` になるため正規化
                 if (stepIdOrIdx.endsWith('-lot')) stepIdOrIdx = stepIdOrIdx.slice(0, -4);
                 const step = stepById.get(stepIdOrIdx) || (lot.steps || [])[parseInt(stepIdOrIdx)];
                 if (!step) return;
                 taskEvents.push({ stepTitle: step.title, isAuto: isAutoStep(step), start: t.firstStartTime, end: t.endTime });
               });
               // ペアごとに重複検出
               for (let i = 0; i < taskEvents.length; i++) {
                 for (let j = i + 1; j < taskEvents.length; j++) {
                   const a = taskEvents[i], b = taskEvents[j];
                   const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
                   if (overlap < 5000) continue; // 5秒未満は誤差
                   // 自動 + 手動 のペアのみカウント
                   if (a.isAuto && !b.isAuto) parallelPairs[`${a.stepTitle}::${b.stepTitle}`] = (parallelPairs[`${a.stepTitle}::${b.stepTitle}`] || 0) + 1;
                   else if (!a.isAuto && b.isAuto) parallelPairs[`${b.stepTitle}::${a.stepTitle}`] = (parallelPairs[`${b.stepTitle}::${a.stepTitle}`] || 0) + 1;
                 }
               }
             });
             const parallelRanking = Object.entries(parallelPairs)
               .map(([k, count]) => { const [autoStep, manualStep] = k.split('::'); return { autoStep, manualStep, count }; })
               .sort((a, b) => b.count - a.count);

             // === 【D】作業者スキル係数 ===
             // 各作業者について「標準(全作業者中央値)に対する自分の実績の比」の中央値を係数とする。
             // 係数 < 1.0 = 速い / > 1.0 = 遅い。ETA・割当計画に使える指標。
             const stepMedians = {}; // stepTitle → 全作業者の中央値
             const stepWorkerSamples = {}; // stepTitle → { workerId: [durations] }
             completedLots.forEach(lot => {
               if (!lot.workerId) return;
               (lot.steps || []).forEach((step, sIdx) => {
                 if (isAutoStep(step)) return; // 手動のみ (自動は機械時間なのでスキル無関係)
                 const title = step.title;
                 const tListS = step.lotOnce
                   ? lotOnceKeysOf(lot.tasks || {}, step).map(k => lot.tasks?.[k])
                   : Array.from({ length: lot.quantity || 1 }, (_, u) => lot.tasks?.[`${step.id}-${u}`] || lot.tasks?.[`${sIdx}-${u}`]);
                 tListS.forEach(t => {
                   if (!t || t.status !== 'completed' || !t.duration) return;
                   if (!stepWorkerSamples[title]) stepWorkerSamples[title] = {};
                   if (!stepWorkerSamples[title][lot.workerId]) stepWorkerSamples[title][lot.workerId] = [];
                   stepWorkerSamples[title][lot.workerId].push(t.duration);
                 });
               });
             });
             const medianOf = (arr) => { if (!arr.length) return 0; const s = [...arr].sort((a,b)=>a-b); return s[Math.floor(s.length/2)]; };
             Object.entries(stepWorkerSamples).forEach(([title, byW]) => {
               const allDur = Object.values(byW).flat();
               stepMedians[title] = medianOf(allDur);
             });
             const workerSkillFactors = (workers || []).map(w => {
               const ratios = [];
               let sampleTotal = 0;
               Object.entries(stepWorkerSamples).forEach(([title, byW]) => {
                 const myDurs = byW[w.id];
                 const stdMed = stepMedians[title];
                 if (myDurs && myDurs.length >= 2 && stdMed > 0) {
                   ratios.push(medianOf(myDurs) / stdMed);
                   sampleTotal += myDurs.length;
                 }
               });
               if (ratios.length === 0) return null;
               const factor = medianOf(ratios);
               return { workerId: w.id, name: w.name, factor, stepCount: ratios.length, sampleTotal };
             }).filter(Boolean).sort((a, b) => a.factor - b.factor);

             // === 【F】ボトルネック分析 ===
             // 各工程の「フロー全体への寄与時間」= 平均時間 × 総実施回数。
             // 寄与が大きい = そこを改善すれば全体が一番速くなる律速工程。
             const bottleneckMap = {}; // title → { title, isAuto, avgSec, count, totalContribSec }
             completedLots.forEach(lot => {
               (lot.steps || []).forEach((step, sIdx) => {
                 const title = step.title;
                 const tListB = step.lotOnce
                   ? lotOnceKeysOf(lot.tasks || {}, step).map(k => lot.tasks?.[k])
                   : Array.from({ length: lot.quantity || 1 }, (_, u) => lot.tasks?.[`${step.id}-${u}`] || lot.tasks?.[`${sIdx}-${u}`]);
                 tListB.forEach(t => {
                   if (!t || t.status !== 'completed' || !t.duration) return;
                   if (!bottleneckMap[title]) bottleneckMap[title] = { title, isAuto: isAutoStep(step), durations: [], count: 0 };
                   bottleneckMap[title].durations.push(t.duration);
                   bottleneckMap[title].count++;
                 });
               });
             });
             const bottlenecks = Object.values(bottleneckMap).map(b => {
               const avgSec = Math.round(b.durations.reduce((a, c) => a + c, 0) / b.durations.length);
               return { title: b.title, isAuto: b.isAuto, avgSec, count: b.count, totalContribSec: avgSec * b.count };
             }).sort((a, b) => b.totalContribSec - a.totalContribSec);
             const totalAllContrib = bottlenecks.reduce((a, b) => a + b.totalContribSec, 0);

             const fmtSec = (s) => s >= 60 ? `${Math.floor(s/60)}分${s%60>0?(s%60)+'秒':''}` : `${s}秒`;

             // AI 分析用ペイロード (上位データのみ送信)
             const aiPayload = {
               removalCandidates: removalCandidates.slice(0, 20).map(s => ({
                 templateName: s.templateName,
                 title: s.step.title,
                 isAuto: s.isAuto,
                 skipRate: s.skipRate,
                 ngRate: s.ngRate,
                 avgDuration: s.avgDuration,
                 totalAppearances: s.totalAppearances,
                 isFormality: s.isFormality,
               })),
               skillGaps: skillGaps.slice(0, 15).map(g => ({
                 title: g.title,
                 isAuto: g.isAuto,
                 fastestWorker: g.fastest.workerName,
                 fastestAvgSec: Math.round(g.fastest.avg),
                 slowestWorker: g.slowest.workerName,
                 slowestAvgSec: Math.round(g.slowest.avg),
                 gapPct: g.gapPct,
               })),
               parallelRanking: parallelRanking.slice(0, 15),
               workerSkillFactors: workerSkillFactors.map(w => ({ name: w.name, factor: Number(w.factor.toFixed(2)), stepCount: w.stepCount })),
               bottlenecks: bottlenecks.slice(0, 10).map(b => ({ title: b.title, isAuto: b.isAuto, avgSec: b.avgSec, count: b.count, totalContribSec: b.totalContribSec })),
               stats: {
                 completedLotCount: completedLots.length,
                 totalRemovalCandidates: removalCandidates.length,
                 totalSkillGaps: skillGaps.length,
                 totalParallelPairs: parallelRanking.length,
               },
             };

             return (
               <div className="space-y-8">
                 {/* ガイド */}
                 <div className="bg-indigo-50 border-l-4 border-indigo-500 rounded-r-lg p-3 text-sm text-indigo-900">
                   <div className="font-bold flex items-center gap-2 mb-1"><Zap className="w-4 h-4"/> 改善ヒント</div>
                   <div className="text-xs leading-relaxed">時間取りデータから自動的に「削除候補の工程」「スキル差の大きい工程」「並列実績のあるペア」を抽出して表示します。<br/>これらを元にテンプレートを精錬したり、教育・改善活動の優先順位を決めましょう。</div>
                 </div>

                 {/* === AI 深掘り分析 === */}
                 <AIDeepAnalysisSection payload={aiPayload}/>

                 {/* === 不要工程あぶり出し === */}
                 <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                   <div className="flex items-center justify-between mb-3">
                     <div>
                       <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2"><Trash2 className="w-5 h-5 text-rose-500"/> 不要工程候補 (該当なし率 + 形骸化検出)</h3>
                       <div className="text-xs text-slate-500 mt-1">「該当なし」率が高い、または完了時間がほぼゼロの工程 = テンプレから削除を検討してもいい候補</div>
                     </div>
                   </div>
                   {removalCandidates.length === 0 ? (
                     <div className="text-slate-400 py-6 text-center">分析できる工程がありません (期間内に完了ロット 1件以上必要)</div>
                   ) : (
                     <div className="overflow-x-auto">
                       <table className="w-full text-sm border-collapse">
                         <thead>
                           <tr className="bg-slate-50 border-b-2 border-slate-200">
                             <th className="p-2 text-left font-bold">工程</th>
                             <th className="p-2 text-left font-bold text-xs">テンプレ</th>
                             <th className="p-2 text-right font-bold text-xs">該当なし率</th>
                             <th className="p-2 text-right font-bold text-xs">不良率</th>
                             <th className="p-2 text-right font-bold text-xs">平均時間</th>
                             <th className="p-2 text-right font-bold text-xs">出現回数</th>
                             <th className="p-2 text-left font-bold text-xs">判定</th>
                           </tr>
                         </thead>
                         <tbody>
                           {removalCandidates.slice(0, 30).map((s, i) => {
                             const verdict = s.skipRate >= 80 ? '🔴 削除強推奨' : s.skipRate >= 50 ? '🟠 条件付き表示推奨' : s.isFormality ? '🟡 形骸化の疑い (時間ゼロ)' : s.ngRate >= 20 ? '✅ 残すべき (NG多)' : '🟢 通常';
                             const bg = s.skipRate >= 80 ? 'bg-rose-50' : s.skipRate >= 50 ? 'bg-amber-50' : '';
                             return (
                               <tr key={i} className={`border-b border-slate-100 ${bg}`}>
                                 <td className="p-2 font-bold text-slate-800 flex items-center gap-1">
                                   {s.isAuto && <span className="bg-purple-500 text-white text-xs font-bold px-1 rounded">自動</span>}
                                   {s.step.title}
                                 </td>
                                 <td className="p-2 text-xs text-slate-500 truncate max-w-[200px]">{s.templateName}</td>
                                 <td className="p-2 text-right font-mono"><span className={s.skipRate >= 80 ? 'text-rose-700 font-bold' : s.skipRate >= 50 ? 'text-amber-700 font-bold' : 'text-slate-600'}>{s.skipRate}%</span></td>
                                 <td className="p-2 text-right font-mono"><span className={s.ngRate >= 20 ? 'text-rose-700 font-bold' : 'text-slate-500'}>{s.ngRate}%</span></td>
                                 <td className="p-2 text-right font-mono text-xs">{s.avgDuration > 0 ? fmtSec(s.avgDuration) : '–'}</td>
                                 <td className="p-2 text-right font-mono text-xs text-slate-500">{s.totalAppearances}</td>
                                 <td className="p-2 text-xs">{verdict}</td>
                               </tr>
                             );
                           })}
                         </tbody>
                       </table>
                       {removalCandidates.length > 30 && <div className="text-xs text-slate-400 mt-2 text-center">他 {removalCandidates.length - 30} 件 (上位30件のみ表示)</div>}
                     </div>
                   )}
                 </div>

                 {/* === 作業者スキル差 === */}
                 <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                   <div className="flex items-center justify-between mb-3">
                     <div>
                       <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2"><Users className="w-5 h-5 text-amber-500"/> 作業者スキル差 (教育機会の発見)</h3>
                       <div className="text-xs text-slate-500 mt-1">同じ工程の作業時間を作業者別比較。差が大きい = 早い人が遅い人に教えられる機会</div>
                     </div>
                   </div>
                   {skillGaps.length === 0 ? (
                     <div className="text-slate-400 py-6 text-center">2人以上の作業者データが揃った工程がありません</div>
                   ) : (
                     <div className="space-y-2">
                       {skillGaps.slice(0, 15).map((g, i) => (
                         <div key={i} className="border border-slate-200 rounded-lg p-3 bg-slate-50/30">
                           <div className="flex items-center justify-between mb-2">
                             <div className="font-bold text-slate-800 flex items-center gap-1">
                               {g.isAuto && <span className="bg-purple-500 text-white text-xs font-bold px-1 rounded">自動</span>}
                               {g.title}
                             </div>
                             <div className="text-xs">
                               <span className="bg-rose-100 text-rose-700 font-bold px-2 py-0.5 rounded-full">{g.gapPct > 0 ? `+${g.gapPct}%差` : '同等'}</span>
                             </div>
                           </div>
                           <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-xs">
                             {g.workerAvgs.map((w, wi) => {
                               const isFast = wi === 0;
                               const isSlow = wi === g.workerAvgs.length - 1 && g.workerAvgs.length > 1;
                               const bar = Math.round((w.avg / g.slowest.avg) * 100);
                               return (
                                 <div key={wi} className="flex items-center gap-2">
                                   <span className={`w-16 truncate font-bold ${isFast ? 'text-emerald-700' : isSlow ? 'text-rose-700' : 'text-slate-600'}`}>{isFast ? '🏆 ' : isSlow ? '🐢 ' : ''}{w.workerName}</span>
                                   <div className="flex-1 bg-slate-200 rounded-full h-3 overflow-hidden">
                                     <div className={`h-full ${isFast ? 'bg-emerald-500' : isSlow ? 'bg-rose-500' : 'bg-amber-500'}`} style={{ width: `${bar}%` }}></div>
                                   </div>
                                   <span className="font-mono text-slate-700 w-16 text-right">{fmtSec(Math.round(w.avg))}</span>
                                   <span className="text-xs text-slate-400 w-12 text-right">n={w.sampleCount}</span>
                                 </div>
                               );
                             })}
                           </div>
                         </div>
                       ))}
                     </div>
                   )}
                 </div>

                 {/* === 並列実績ヒートマップ === */}
                 <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                   <div className="flex items-center justify-between mb-3">
                     <div>
                       <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2"><Layers className="w-5 h-5 text-purple-500"/> 並列実績 (自動工程 × 手動工程)</h3>
                       <div className="text-xs text-slate-500 mt-1">実際に並列で実施された組合せ。回数が多い = 実証済みの効率的な作業パターン</div>
                     </div>
                   </div>
                   {parallelRanking.length === 0 ? (
                     <div className="text-slate-400 py-6 text-center">並列実績データがまだ蓄積されていません<br/><span className="text-xs">※ タスクに firstStartTime/endTime が記録された期間のデータが必要</span></div>
                   ) : (
                     <div className="overflow-x-auto">
                       <table className="w-full text-sm border-collapse">
                         <thead>
                           <tr className="bg-purple-50 border-b-2 border-purple-200">
                             <th className="p-2 text-left font-bold text-xs">🔧 自動工程</th>
                             <th className="p-2 text-left font-bold text-xs">📝 並行された手動工程</th>
                             <th className="p-2 text-right font-bold text-xs">実証回数</th>
                             <th className="p-2 text-left font-bold text-xs">頻度バー</th>
                           </tr>
                         </thead>
                         <tbody>
                           {parallelRanking.slice(0, 30).map((p, i) => {
                             const maxCount = parallelRanking[0]?.count || 1;
                             const barPct = Math.round((p.count / maxCount) * 100);
                             return (
                               <tr key={i} className="border-b border-slate-100 hover:bg-purple-50/30">
                                 <td className="p-2 font-bold text-purple-800">{p.autoStep}</td>
                                 <td className="p-2 text-slate-700">{p.manualStep}</td>
                                 <td className="p-2 text-right font-mono font-bold">{p.count}回</td>
                                 <td className="p-2">
                                   <div className="bg-slate-100 rounded-full h-2 w-32">
                                     <div className="h-full bg-purple-500 rounded-full" style={{ width: `${barPct}%` }}></div>
                                   </div>
                                 </td>
                               </tr>
                             );
                           })}
                         </tbody>
                       </table>
                     </div>
                   )}
                 </div>

                 {/* === 【D】作業者スキル係数 === */}
                 <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                   <div className="mb-3">
                     <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2"><Users className="w-5 h-5 text-blue-500"/> 作業者スキル係数 (標準比)</h3>
                     <div className="text-xs text-slate-500 mt-1">全工程の「標準時間(全員中央値)に対する自分の実績」の中央値。<b>1.0未満=速い / 超過=遅い</b>。割当計画・ETAの精度向上に使えます。</div>
                   </div>
                   {workerSkillFactors.length === 0 ? (
                     <div className="text-slate-400 py-6 text-center text-sm">2件以上の実績がある作業者データがありません</div>
                   ) : (
                     <div className="space-y-2">
                       {workerSkillFactors.map((w, i) => {
                         const pct = Math.round(w.factor * 100);
                         const isFast = w.factor < 0.9;
                         const isSlow = w.factor > 1.15;
                         const barW = Math.min(100, Math.round(w.factor / (workerSkillFactors[workerSkillFactors.length-1]?.factor || 2) * 100));
                         return (
                           <div key={i} className="flex items-center gap-2">
                             <span className={`w-20 truncate font-bold text-sm ${isFast ? 'text-emerald-700' : isSlow ? 'text-rose-700' : 'text-slate-600'}`}>
                               {isFast ? '🏆 ' : isSlow ? '🐢 ' : ''}{w.name}
                             </span>
                             <div className="flex-1 bg-slate-100 rounded-full h-5 overflow-hidden relative">
                               <div className={`h-full ${isFast ? 'bg-emerald-500' : isSlow ? 'bg-rose-500' : 'bg-blue-400'}`} style={{ width: `${barW}%` }}/>
                               <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">
                                 ×{w.factor.toFixed(2)} <span className="opacity-60 ml-1">({pct}%)</span>
                               </div>
                             </div>
                             <span className="text-xs text-slate-400 w-24 text-right">{w.stepCount}工程 / {w.sampleTotal}件</span>
                           </div>
                         );
                       })}
                       <div className="text-xs text-slate-500 mt-2 bg-slate-50 rounded p-2 leading-relaxed">
                         💡 例: 係数 0.7 の作業者は標準より3割速い → その人に任せれば ETA は目標×0.7。逆に 1.8 の新人は教育機会。<br/>
                         この係数は今後 ETA・割当計画の精度向上に活用予定 (【D】応用フェーズ)。
                       </div>
                     </div>
                   )}
                 </div>

                 {/* === 【F】ボトルネック分析 === */}
                 <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
                   <div className="mb-3">
                     <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2"><Timer className="w-5 h-5 text-rose-500"/> ボトルネック工程 (改善インパクト順)</h3>
                     <div className="text-xs text-slate-500 mt-1">「平均時間 × 総実施回数 = フロー全体への寄与時間」が大きい順。<b>上位を改善すれば全体が最も速くなる</b>律速工程です。</div>
                   </div>
                   {bottlenecks.length === 0 ? (
                     <div className="text-slate-400 py-6 text-center text-sm">完了データがありません</div>
                   ) : (
                     <div className="space-y-1.5">
                       {bottlenecks.slice(0, 12).map((b, i) => {
                         const sharePct = totalAllContrib > 0 ? Math.round(b.totalContribSec / totalAllContrib * 100) : 0;
                         const barW = bottlenecks[0] ? Math.round(b.totalContribSec / bottlenecks[0].totalContribSec * 100) : 0;
                         return (
                           <div key={i} className="flex items-center gap-2 text-xs">
                             <span className="w-5 text-center font-black text-slate-400">{i+1}</span>
                             <span className="w-40 truncate font-bold text-slate-700 flex items-center gap-1" title={b.title}>
                               {b.isAuto && <span className="bg-purple-500 text-white text-[8px] px-1 rounded shrink-0">自動</span>}
                               {b.title}
                             </span>
                             <div className="flex-1 bg-slate-100 rounded-full h-5 overflow-hidden relative">
                               <div className={`h-full ${i < 3 ? 'bg-rose-500' : 'bg-slate-400'}`} style={{ width: `${barW}%` }}/>
                               <div className="absolute inset-0 flex items-center px-2 text-xs font-bold text-slate-700">
                                 寄与 {fmtSec(b.totalContribSec)} <span className="opacity-60 ml-1">({sharePct}%)</span>
                               </div>
                             </div>
                             <span className="text-xs text-slate-400 w-28 text-right">平均{fmtSec(b.avgSec)} × {b.count}回</span>
                           </div>
                         );
                       })}
                       <div className="text-xs text-slate-500 mt-2 bg-slate-50 rounded p-2 leading-relaxed">
                         💡 上位3つ(赤)が改善の最優先。<b>自動工程</b>がボトルネックなら → オススメ順で並列吸収。<b>手動工程</b>なら → 標準化・教育・治具改善。
                       </div>
                     </div>
                   )}
                 </div>
               </div>
             );
           })()}

           {activeMode === 'monthly' && <MonthlyReportView lots={lots} workers={workers} settings={settings} customTargetTimes={settings.customTargetTimes || {}} targetTimeHistory={settings.targetTimeHistory || []} improvements={improvements} currentUserName={currentUserName} templates={templates} indirectWork={indirectWork} onSaveSettings={saveSettings} minorReports={minorReports} />}
           {activeMode === 'export' && <DataExportCenter lots={lots} workers={workers} indirectWork={indirectWork} settings={settings} currentUserName={currentUserName} saveSettings={saveSettings} minorReports={minorReports} />}
           {activeMode === 'rotary' && <RotaryMeasurementsPanel db={db} />}
           {activeMode === 'dashboard' && <ManagerDashboard lots={lots} settings={settings} minorReports={minorReports} />}
           {/* 🎓 E32 教育・伸び: 新人の級・検定。判定は保存せず履歴から毎回導出する (src/domain/traineeProgress.js) */}
           {activeMode === 'growth' && <GrowthView lots={lots} workers={workers} settings={settings} saveSettings={saveSettings} saveData={saveData} templates={templates} currentUserName={currentUserName} />}
           {activeMode === 'kpi' && <KpiDetailView lots={lots} settings={settings} saveSettings={saveSettings} currentUserName={currentUserName} />}
           {activeMode === 'achievement' && <AchievementRateView lots={lots} customTargetTimes={settings.customTargetTimes || {}} settings={settings} templates={templates} />}
           {activeMode === 'process-analysis' && <ProcessAnalysisView lots={lots} settings={settings} workers={workers} templates={templates} customTargetTimes={settings.customTargetTimes || {}} modelGroups={modelGroupsOf(settings)} observationPlans={observationPlans} improvements={improvements} saveData={saveData} deleteData={deleteData} currentUserName={currentUserName} onGoToPdca={() => setActiveMode('pdca')} />}
           {activeMode === 'goal' && <GoalLayerView lots={lots} settings={settings} db={db} DATA={DATA} templates={templates} kit={GOAL_KIT} />}
           {activeMode === 'pdca' && <ImprovementCardsPanel improvements={improvements} lots={lots} settings={settings} saveData={saveData} deleteData={deleteData} customTargetTimes={settings.customTargetTimes || {}} modelGroups={modelGroupsOf(settings)} currentUserName={currentUserName} templates={templates} />}
           {activeMode === 'audit' && <AuditBackupPanel lots={lots} templates={templates} workers={workers} settings={settings} indirectWork={indirectWork} improvements={improvements} observationPlans={observationPlans} notes={notes} announcements={announcements} logs={logs} strictModeHistory={strictModeHistory} currentUserName={currentUserName} onRestore={onRestore} db={db} />}
           {/* ① データを正す: 要確認(異常値・該当なし)。ヘッダーの浮いたバッジと同じ中身を流れの先頭に置く。 */}
           {activeMode === 'anomaly' && (
             <div className="space-y-3">
               {/* 🚨 2026-09-08 PC2: 説明の箱(2行)は **帯2 の右へ移した**(data-fold="analysis-sub-howto")。
                   ここから消したのではない。1文字も変えずに ？ の中へ入れてある。
                   理由: 本番の実測で 帯2(① データを正す)は 中身54%・右が空。設計 決まり1「隣と合体するか右へ物を移す」。
                   ⚠ この箱をここへ戻すと 帯2 の右がまた空く(見張り: ui-density-parts-prod3.test.mjs PC2/PC3)。 */}
               {anomalies.length === 0
                 /* 🧹 2026-09-08 PC1: 本番でだけ出る箱(写しには異常値の元になるデータが無いので出ない)。
                    本番・1366×768 の実測で **1行の為に 176px**(py-12 の上下 96px + w-12 h-12 の丸 48px + mb-2 8px + 文字 24px)。
                    直した形: 1行の帯(py-2 の上下 16px + わく 2px + 文字 24px = 42px ≤ 64px)。
                    🚨 文言は1文字も変えていない(「怪しい値はありません — データはクリーンです 🎉」)。
                       喜びの印(🎉)も 緑の✔の絵(CheckCircle2)も残す。絵を 48px → 20px にして横に並べただけ。
                    ⚠ py-12 / w-12 h-12 へ戻さない(見張り: ui-density-parts-prod3.test.mjs PC1)。 */
                 ? <div data-empty-clean="anomaly" className="flex items-center justify-center gap-2 py-2 text-emerald-600 bg-emerald-50 border border-emerald-200 rounded-lg"><CheckCircle2 className="w-5 h-5 shrink-0" /> 怪しい値はありません — データはクリーンです 🎉</div>
                 : [...new Set(anomalies.map(a => a.lotId))].map(lotId => { const lot = lots.find(l => l.id === lotId); if (!lot) return null; return <LotTimeTable key={lotId} lot={lot} onSaveTasks={(nt) => saveData('lots', lotId, { tasks: nt })} />; })}
             </div>
           )}
           {/* ⑤ 基準を固める: 目標時間最適化・厳密モード(別画面)へ。改善が定着したらここで標準を更新/固定。 */}
           {activeMode === 'standardize' && (
             <div className="max-w-2xl mx-auto space-y-3">
               {/* 🚨 2026-09-08 PC2: 説明の箱は **帯2 の右へ移した**(data-fold="analysis-sub-howto")。
                   ここから消したのではない。1文字も変えずに ？ の中へ入れてある。
                   理由: 本番の実測で 帯2(⑤ 基準を固める)は 中身51%・右が空。設計 決まり1「右へ物を移す」。
                   ⚠ この箱をここへ戻すと 帯2 の右がまた空く(見張り: ui-density-parts-prod3.test.mjs PC2/PC3)。 */}
               <button onClick={() => onGoOptimize && onGoOptimize('target')} className="w-full text-left bg-white border-2 border-indigo-200 hover:border-indigo-400 rounded-xl p-4 flex items-center gap-3 transition">
                 <div className="bg-indigo-100 p-2.5 rounded-lg shrink-0"><Target className="w-6 h-6 text-indigo-600" /></div>
                 <div className="flex-1"><div className="font-black text-slate-800">目標時間最適化 →</div><div className="text-xs text-slate-500 mt-0.5">実績に合わせて基準時間（目標）を更新。誰が・いつ・何を・根拠つきで管理。</div></div>
               </button>
               <button onClick={() => onGoOptimize && onGoOptimize('strict')} className="w-full text-left bg-white border-2 border-rose-200 hover:border-rose-400 rounded-xl p-4 flex items-center gap-3 transition">
                 <div className="bg-rose-100 p-2.5 rounded-lg shrink-0"><ShieldCheck className="w-6 h-6 text-rose-600" /></div>
                 <div className="flex-1"><div className="font-black text-slate-800">厳密モード →</div><div className="text-xs text-slate-500 mt-0.5">十分データが貯まった品目コードで、最適な作業順を「1台目から順番」に固定し、飛ばしを防ぐ。</div></div>
               </button>
             </div>
           )}
        </div>
     </div>
   );
 };

export { AnalysisView };
