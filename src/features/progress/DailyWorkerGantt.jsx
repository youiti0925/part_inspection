// 目的: 「全体進捗 → 作業者の1日のガント(作業中・待機・アイドル)」 1日の作業者の動きを時間軸で見せ、週次・月次の必要時間と必要人数も出す
// 入力: props(lots・workers・workSchedule・factoryCalendar)
// 出力: 画面(JSX)。見るだけで保存しない
// 呼ぶ人: src/App.jsx(全体進捗の画面 ProgressOverviewView の中)
// 触る外の物: なし(表示だけ)
// 確かめ方: npm test・エミュレータの画面比較(shot-progress-k9.mjs の全体進捗)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useMemo } from 'react';
import { Activity, User } from 'lucide-react';
import { makeIsWorkday } from '../../domain/factoryCalendar.js';
import { formatTime } from '../../domain/formatTime.js';
import { DEFAULT_WORK_SCHEDULE, timeStrToMinutes } from '../../domain/workHours.js';

// ===========================
// 全体進捗ビュー: 作業者中心の現状ビュー + 納期ベース週次/月次仕事量
// 入荷タイミングが不確かなので、納期から逆算した負荷見積もりに方針転換。
// ・各作業者の現状 (作業中/待機/アイドル) を一目で把握 → 次の指示を判断
// ・週次/月次の必要時間と必要人数を可視化 → 採用判断・残業計画に活用
// ===========================
// 1日の作業者活動を時間軸で可視化するガントチャート
const DailyWorkerGantt = ({ lots, workers, workSchedule, factoryCalendar = null }) => {
  const localDateStr = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const [selectedDate, setSelectedDate] = useState(() => localDateStr(new Date()));
  const [tick, setTick] = useState(0);
  // 1分毎に再描画 (進行中タスクのバーを延ばす)
  useEffect(() => {
    const iv = setInterval(() => setTick(t => t + 1), 60000);
    return () => clearInterval(iv);
  }, []);

  // 今日 / 選択日が今日か (workerActivities useMemo より前に必要 — TDZ 回避)。ローカル日付で統一 (UTC変換で1日ズレるのを防ぐ)
  const todayStr = localDateStr(new Date());
  const isToday = selectedDate === todayStr;

  const sch = { ...DEFAULT_WORK_SCHEDULE, ...(workSchedule || {}) };
  const bizStartMin = timeStrToMinutes(sch.dayStart);
  const schDayEndMin = timeStrToMinutes(sch.dayEnd);
  const schOvertimeEndMin = sch.overtimeEnd ? timeStrToMinutes(sch.overtimeEnd) : schDayEndMin;
  const includeOT = sch.includeOvertimeInCapacity ?? false;
  const bizEndMin = includeOT ? schOvertimeEndMin : schDayEndMin;
  const selectedDayBase = new Date(`${selectedDate}T00:00:00`).getTime();
  const toLocalDateStr = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

  // 自動工程判定 (executionMode='batch' or 工程名に「自動」を含む)
  const isAutoStep = (step) => step?.executionMode === 'batch' || (step?.title || '').includes('自動');

  // === 純粋表示: 各タスク(項目×台)を、記録された実開始→実終了でそのまま配置する ===
  //   start = firstStartTime || startTime / end = 進行中/修正中:現在 / endTime || (start+所要)
  //   このアプリは task.workerName が無いため、ロットの担当(lot.workerId)に全タスクを帰属させる。
  //   開始時刻が無いタスクは時間軸に置けないので除外し「時刻記録なし」として数える。
  const buildTaskBars = (lot) => {
    const tasks = lot.tasks || {}; const steps = lot.steps || []; const qty = lot.quantity || 1;
    const auto = [], manual = []; let noTimeCount = 0;
    steps.forEach((step, sIdx) => {
      const au = isAutoStep(step);
      for (let u = 0; u < qty; u++) {
        const t = tasks[`${step?.id}-${u}`] || tasks[`${sIdx}-${u}`];
        if (!t) continue;
        const done = t.status === 'completed' || t.status === 'ng' || t.status === 'reworking' || t.status === 'rework-done';
        const start = (typeof t.firstStartTime === 'number') ? t.firstStartTime
          : (typeof t.startTime === 'number') ? t.startTime : null;
        if (start == null) { if (done && (t.duration || 0) > 0) noTimeCount++; continue; }
        let end;
        if (t.status === 'processing' || t.status === 'reworking') end = Date.now();
        else if (typeof t.endTime === 'number') end = t.endTime;
        else end = start + (t.duration || 0) * 1000;
        if (!(end > start)) end = start + Math.max(t.duration || 0, 1) * 1000;
        (au ? auto : manual).push({ start, end, status: t.status, stepTitle: step.title, unit: u + 1, dur: t.duration || 0, orderNo: lot.orderNo, model: lot.model, isAuto: au });
      }
    });
    return { auto, manual, noTimeCount };
  };
  // 時刻が重なるバーだけ縦に積む (greedy サブレーン割当)
  const packLanes = (bars) => {
    const sorted = [...bars].sort((a, b) => a.start - b.start || a.end - b.end);
    const laneEnds = [];
    sorted.forEach(bar => {
      let lane = laneEnds.findIndex(e => e <= bar.start);
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(bar.end); } else { laneEnds[lane] = bar.end; }
      bar.lane = lane;
    });
    return { bars: sorted, laneCount: Math.max(1, laneEnds.length) };
  };
  // 同一タイムスタンプ(一括補正等)で同時刻に刻まれた項目は1本に集約し、無駄な段積みを防ぐ
  const mergeSameSpan = (arr) => {
    const groups = new Map();
    arr.forEach(b => { const k = `${Math.round(b.start/1000)}_${Math.round(b.end/1000)}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); });
    const out = [];
    groups.forEach(g => {
      if (g.length === 1) { out.push(g[0]); return; }
      const names = g.map(x => `${x.stepTitle} #${x.unit}`);
      out.push({ ...g[0], count: g.length, label: `同時刻に記録された ${g.length} 項目`, lotInfo: `${g[0].orderNo} ${g[0].model} / ${names.slice(0,4).join('、')}${g.length>4?` 他${g.length-4}項目`:''}` });
    });
    return out;
  };

  // 軸 = 当日の実バーの最小開始〜最大終了 (分単位フィット)。実バーが無ければ営業時間。
  const dayBounds = (() => {
    let minS = null, maxE = null;
    (workers || []).forEach(w => (lots || []).filter(l => l.workerId === w.id).forEach(lot => {
      const { auto, manual } = buildTaskBars(lot);
      [...auto, ...manual].forEach(b => { if (toLocalDateStr(b.start) !== selectedDate) return; if (minS == null || b.start < minS) minS = b.start; if (maxE == null || b.end > maxE) maxE = b.end; });
    }));
    return { minS, maxE };
  })();
  let dayStartMin, dayEndMin;
  if (dayBounds.minS != null && dayBounds.maxE != null) {
    const sMin = (dayBounds.minS - selectedDayBase) / 60000, eMin = (dayBounds.maxE - selectedDayBase) / 60000;
    const pad = Math.max(10, (eMin - sMin) * 0.08);
    dayStartMin = Math.max(0, Math.floor((sMin - pad) / 15) * 15);
    dayEndMin = Math.ceil((eMin + pad) / 15) * 15;
    if (dayEndMin - dayStartMin < 30) dayEndMin = dayStartMin + 30;
  } else { dayStartMin = bizStartMin; dayEndMin = bizEndMin; }
  const totalMin = Math.max(30, dayEndMin - dayStartMin);
  const dayStartMs = selectedDayBase + dayStartMin * 60000;
  const dayEndMs = selectedDayBase + dayEndMin * 60000;

  const realBreaks = (sch.breaks || []).map(b => ({
    start: selectedDayBase + timeStrToMinutes(b.start) * 60000,
    end: selectedDayBase + timeStrToMinutes(b.end) * 60000,
    name: b.name || '休憩',
  }));
  const breaks = [
    ...realBreaks,
    { start: 0, end: dayStartMs, name: '勤務時間外 (始業前)' },
    { start: dayEndMs, end: Number.MAX_SAFE_INTEGER, name: '勤務時間外 (終業後)' },
  ];

  // 完了時刻 (ms) を取得するヘルパー
  const getCompletedMs = (lot) => {
    const raw = lot?.completedAt || lot?.updatedAt;
    if (!raw) return null;
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'object' && raw.seconds) return raw.seconds * 1000;
    const d = new Date(raw).getTime();
    return isNaN(d) ? null : d;
  };
  // ロット内のタスクから 自動/手動 の duration 合計を返す
  // 新フィールド firstStartTime/endTime/firstWorkStartTime があれば「実時刻」を返す
  const lotDurationsBy = (lot) => {
    const tasks = lot.tasks || {};
    const steps = lot.steps || [];
    const qty = lot.quantity || 1;
    let autoSec = 0, manualSec = 0;
    let hasRealStartTime = false;
    // 真の開始時刻と終了時刻 (タスクの firstStartTime/endTime のうち最小・最大)
    let earliestStartMs = null;
    let latestEndMs = null;
    steps.forEach((step, sIdx) => {
      const auto = isAutoStep(step);
      for (let u = 0; u < qty; u++) {
        const t = tasks[`${step?.id}-${u}`] || tasks[`${sIdx}-${u}`];
        if (!t) continue;
        const dur = t.duration || 0;
        if ((t.status === 'completed' || t.status === 'ng') && dur > 0) {
          if (auto) autoSec += dur; else manualSec += dur;
          if (t.startTime || t.firstStartTime) hasRealStartTime = true;
        }
        // タスクの実時刻を集計 (時間取りの本分: 開始/終了は必ず残す)
        if (typeof t.firstStartTime === 'number') {
          if (earliestStartMs === null || t.firstStartTime < earliestStartMs) earliestStartMs = t.firstStartTime;
        } else if (typeof t.startTime === 'number') {
          if (earliestStartMs === null || t.startTime < earliestStartMs) earliestStartMs = t.startTime;
        }
        if (typeof t.endTime === 'number') {
          if (latestEndMs === null || t.endTime > latestEndMs) latestEndMs = t.endTime;
        }
      }
    });
    // lot.firstWorkStartTime も候補に
    if (typeof lot.firstWorkStartTime === 'number') {
      if (earliestStartMs === null || lot.firstWorkStartTime < earliestStartMs) earliestStartMs = lot.firstWorkStartTime;
      hasRealStartTime = true;
    }
    return { autoSec, manualSec, hasRealStartTime, earliestStartMs, latestEndMs };
  };
  // 休憩を避けて end から逆方向に durSec を配置 → セグメント分割を返す
  const placeBackwards = (end, durSec, breaks, lowerLimit) => {
    const segments = [];
    let pos = end;
    let remaining = durSec * 1000;
    let safety = 100;
    while (remaining > 0 && safety-- > 0) {
      // 現在位置が休憩中 (例: 終業後 17:00 以降に anchor がある場合) なら、休憩開始時刻まで戻す
      const currentBreak = breaks.find(b => b.start < pos && b.end >= pos);
      if (currentBreak) { pos = currentBreak.start; continue; }
      // pos より前で重ならない最近の休憩
      const nextBreak = breaks.filter(b => b.end <= pos).sort((a,b) => b.end - a.end)[0];
      const lower = nextBreak ? nextBreak.end : lowerLimit;
      const available = pos - lower;
      if (available >= remaining) {
        segments.unshift({ start: pos - remaining, end: pos });
        remaining = 0;
        break;
      }
      if (available > 0) {
        segments.unshift({ start: lower, end: pos });
        remaining -= available;
      }
      if (!nextBreak || nextBreak.start <= lowerLimit) break;
      pos = nextBreak.start;
    }
    return segments;
  };
  // 休憩を避けて start から順方向に durSec を配置
  const placeForward = (start, durSec, breaks, upperLimit) => {
    const segments = [];
    let pos = Math.max(start, 0);
    let remaining = durSec * 1000;
    let safety = 100;
    while (remaining > 0 && safety-- > 0) {
      const nextBreak = breaks.filter(b => b.start >= pos).sort((a,b) => a.start - b.start)[0];
      const upper = nextBreak ? nextBreak.start : upperLimit;
      // pos が休憩中なら休憩終わりまで進める
      const currentBreak = breaks.find(b => b.start <= pos && b.end > pos);
      if (currentBreak) { pos = currentBreak.end; continue; }
      const available = upper - pos;
      if (available >= remaining) {
        segments.push({ start: pos, end: pos + remaining });
        remaining = 0;
        break;
      }
      if (available > 0) {
        segments.push({ start: pos, end: upper });
        remaining -= available;
      }
      if (!nextBreak || nextBreak.end >= upperLimit) break;
      pos = nextBreak.end;
    }
    return segments;
  };

  // === 各作業者のガントブロックを集計 ===
  // 設計:
  //   - 1ロット = 自動レーンに1〜数本 + 手動レーンに1〜数本 (休憩で分割される場合)
  //   - 自動と手動は同じ時間帯に並行進行 (作業者は自動を回しながら手動を進める)
  //   - 完了ロットは completedAt を「ロット作業終了時刻」とし、自動/手動の duration を逆算
  //   - ロット同士は重ねない: 完了時刻降順に並べ、前のロットの開始時刻が次のロットの完了時刻になる
  //   - 休憩時間は配置から除外 (休憩中はバーが入らない)
  //   - 完了タスクで startTime が null の場合は「時刻は推定」マークを付ける
  //   - 予定 (未着手) は実績の右側に、休憩を避けつつロット単位で配置
  const workerActivities = useMemo(() => {
    const breaksMs = breaks; // already computed above as ms ranges
    // 実績バーの和集合 (秒) = 休憩除外・自動/手動の並行を考慮した実労働時間
    const unionSec = (bars) => {
      const iv = bars.filter(b => !b.isPlanned).map(b => [b.start, b.end]).sort((a, b) => a[0] - b[0]);
      let total = 0, curS = null, curE = null;
      iv.forEach(([s, e]) => { if (curS === null) { curS = s; curE = e; } else if (s <= curE) { curE = Math.max(curE, e); } else { total += curE - curS; curS = s; curE = e; } });
      if (curS !== null) total += curE - curS;
      return Math.round(total / 1000);
    };
    const mergeActual = (arr) => { const act = arr.filter(b => !b.isPlanned); const pl = arr.filter(b => b.isPlanned); return [...mergeSameSpan(act), ...pl]; };
    return (workers || []).map(worker => {
      const autoRaw = [], manualRaw = [];
      let autoLaborSec = 0, manualLaborSec = 0, taskCount = 0, lotCountPlanned = 0, noTimeCount = 0;
      const workerLots = (lots || []).filter(l => l.workerId === worker.id);

      // === 実績: 各タスク(項目×台)を、記録された実開始→実終了でそのまま配置する(再構成しない) ===
      workerLots.forEach(lot => {
        const { auto, manual, noTimeCount: ntc } = buildTaskBars(lot);
        // 時刻の無い記録は日付が分からないので、その日に触ったロット(その日に時刻の在る記録か、その日に完了)の分だけ数える(製品 70de730 と同じ)
        const touchedThatDay = [...auto, ...manual].some(b => toLocalDateStr(b.start) === selectedDate)
          || (typeof lot.completedAt === 'number' && toLocalDateStr(lot.completedAt) === selectedDate);
        if (touchedThatDay) noTimeCount += ntc;
        const pushBar = (b, arr) => {
          if (toLocalDateStr(b.start) !== selectedDate) return;
          const startStr = new Date(b.start).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
          const endStr = new Date(b.end).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
          const color = b.isAuto
            ? (b.status === 'processing' ? 'bg-purple-500' : 'bg-purple-400')
            : (b.status === 'ng' ? 'bg-rose-500' : b.status === 'reworking' ? 'bg-orange-500' : b.status === 'processing' ? 'bg-blue-500' : 'bg-emerald-500');
          const borderColor = b.isAuto ? 'border-purple-700'
            : (b.status === 'ng' ? 'border-rose-700' : b.status === 'reworking' ? 'border-orange-700' : b.status === 'processing' ? 'border-blue-700' : 'border-emerald-700');
          arr.push({ start: b.start, end: b.end, type: b.status, isPlanned: false, status: b.status, color, borderColor,
            stepTitle: b.stepTitle, unit: b.unit, orderNo: b.orderNo, model: b.model,
            label: `${b.orderNo} ${b.model} / ${b.stepTitle} #${b.unit}台目`,
            lotInfo: `${startStr}〜${endStr} (実所要 ${Math.max(1, Math.round(b.dur))}秒)` });
          if (b.isAuto) autoLaborSec += b.dur; else manualLaborSec += b.dur;
          taskCount++;
        };
        auto.forEach(b => pushBar(b, autoRaw));
        manual.forEach(b => pushBar(b, manualRaw));
      });

      // === 予定 (未着手) — 当日/未来のみ。実バーの最後 or 現在時刻から前方に概算配置 ===
      // 工場の暦が休みの日は予定の破線を置かない(実績はそのまま出す)
      const selectedIsWorkday = makeIsWorkday(factoryCalendar)(new Date(`${selectedDate}T12:00:00`).getTime());
      if (selectedDate >= todayStr && selectedIsWorkday) {
        const now = Date.now();
        const lastEnd = [...autoRaw, ...manualRaw].reduce((mx, b) => Math.max(mx, b.end), 0);
        let planCursor = (selectedDate === todayStr && now >= dayStartMs && now <= dayEndMs) ? Math.max(lastEnd, now) : (lastEnd > 0 ? lastEnd : dayStartMs);
        const plannedLots = workerLots.filter(l => l.status !== 'completed').sort((a, b) => (a.entryAt || a.createdAt || 0) - (b.entryAt || b.createdAt || 0));
        plannedLots.forEach(lot => {
          const tasks = lot.tasks || {}; const steps = lot.steps || []; const qty = lot.quantity || 1;
          let autoSec = 0, manualSec = 0;
          steps.forEach((step, sIdx) => { const au = isAutoStep(step); for (let u = 0; u < qty; u++) { const t = tasks[`${step?.id}-${u}`] || tasks[`${sIdx}-${u}`]; if (t && (t.status==='completed'||t.status==='skipped'||t.status==='processing'||t.status==='ng'||t.status==='reworking'||t.status==='rework-done')) continue; if (au) autoSec += (step.targetTime || 60); else manualSec += (step.targetTime || 60); } });
          if (autoSec === 0 && manualSec === 0) return;
          const baseLabel = `${lot.orderNo} ${lot.model} (予定)`;
          if (autoSec > 0) { placeForward(planCursor, autoSec, breaksMs, dayEndMs).forEach(seg => { if (seg.end<=dayStartMs||seg.start>=dayEndMs) return; autoRaw.push({ start: Math.max(seg.start,dayStartMs), end: Math.min(seg.end,dayEndMs), type:'planned', isPlanned:true, status:'planned', color:'bg-purple-200', borderColor:'border-purple-400', label: `${baseLabel} / 自動工程 計${Math.round(autoSec/60)}分`, lotInfo: `${qty}台 × 自動 (概算)` }); }); }
          if (manualSec > 0) { placeForward(planCursor, manualSec, breaksMs, dayEndMs).forEach(seg => { if (seg.end<=dayStartMs||seg.start>=dayEndMs) return; manualRaw.push({ start: Math.max(seg.start,dayStartMs), end: Math.min(seg.end,dayEndMs), type:'planned', isPlanned:true, status:'planned', color:'bg-blue-200', borderColor:'border-blue-400', label: `${baseLabel} / 手動工程 計${Math.round(manualSec/60)}分`, lotInfo: `${qty}台 × 手動 (概算)` }); }); }
          lotCountPlanned++;
          planCursor = [...autoRaw, ...manualRaw].filter(b => b.isPlanned).reduce((mx, b) => Math.max(mx, b.end), planCursor);
        });
      }

      const realLaborSec = unionSec([...autoRaw, ...manualRaw]);
      const autoPacked = packLanes(mergeActual(autoRaw));
      const manualPacked = packLanes(mergeActual(manualRaw));
      return { worker, autoBlocks: autoPacked.bars, autoLaneCount: autoPacked.laneCount, manualBlocks: manualPacked.bars, manualLaneCount: manualPacked.laneCount, realLaborSec, autoLaborSec, manualLaborSec, taskCount, lotCountActual: taskCount, lotCountPlanned, noTimeCount };
    });
  }, [workers, lots, dayStartMs, dayEndMs, tick, todayStr, selectedDate, factoryCalendar]);

  const totalActuals = workerActivities.reduce((sum, w) => sum + (w.taskCount || 0), 0);
  const totalPlanned = workerActivities.reduce((sum, w) => sum + (w.lotCountPlanned || 0), 0);
  const totalNoTime = workerActivities.reduce((sum, w) => sum + (w.noTimeCount || 0), 0);
  const totalActivities = totalActuals + totalPlanned;

  // 時刻ラベル用 (表示幅に応じて間隔を自動: 狭いほど細かく)
  const markStep = totalMin <= 90 ? 15 : totalMin <= 240 ? 30 : 60;
  const hourMarks = [];
  for (let m = Math.ceil(dayStartMin / markStep) * markStep; m <= dayEndMin; m += markStep) {
    const left = ((m - dayStartMin) / totalMin) * 100;
    hourMarks.push({ left, label: `${String(Math.floor(m / 60)).padStart(2,'0')}:${String(((m % 60) + 60) % 60).padStart(2,'0')}` });
  }

  // 現在時刻のライン (選択日が今日の時のみ) — today/todayStr/isToday は冒頭で定義済
  const nowMin = isToday ? (new Date().getHours() * 60 + new Date().getMinutes()) : null;
  const nowLeft = (nowMin != null && nowMin >= dayStartMin && nowMin <= dayEndMin)
    ? ((nowMin - dayStartMin) / totalMin) * 100 : null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm">
      <div className="p-3 border-b flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-lg flex items-center gap-2"><Activity className="w-5 h-5 text-emerald-600"/> 作業者タイムライン <span className="text-xs font-normal text-slate-500">(各項目の実際の開始〜終了時刻)</span></h3>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={e => setSelectedDate(e.target.value)}
            className="border rounded px-2 py-1 text-sm bg-slate-50 font-mono"
          />
          <button onClick={() => setSelectedDate(todayStr)} className="text-xs bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 px-2 py-1 rounded font-bold">今日</button>
          <span className="text-xs text-slate-500">実績 {totalActuals}件 / 予定 {totalPlanned}件</span>
        </div>
      </div>
      <div className="p-3">
        {workers.length === 0 ? (
          <div className="text-center text-slate-400 py-8">作業者が登録されていません</div>
        ) : (
          <div className="space-y-1">
            {/* 時刻ヘッダ */}
            <div className="flex gap-2 items-center mb-1">
              <div className="w-24 shrink-0"></div>
              <div className="flex-1 relative h-5 border-b border-slate-200">
                {hourMarks.map(m => (
                  <div key={m.label} className="absolute top-0 bottom-0 border-l border-slate-300 text-xs text-slate-500 pl-0.5 font-mono" style={{ left: `${m.left}%` }}>{m.label}</div>
                ))}
                {/* 休憩のグレー帯 */}
                {breaks.map((b, i) => {
                  const bStartMin = (b.start - new Date(`${selectedDate}T00:00:00`).getTime()) / 60000;
                  const bEndMin = (b.end - new Date(`${selectedDate}T00:00:00`).getTime()) / 60000;
                  if (bEndMin < dayStartMin || bStartMin > dayEndMin) return null;
                  const left = Math.max(0, ((bStartMin - dayStartMin) / totalMin) * 100);
                  const width = Math.min(100 - left, ((bEndMin - bStartMin) / totalMin) * 100);
                  return <div key={i} className="absolute top-0 bottom-0 bg-slate-200/50" style={{ left: `${left}%`, width: `${width}%` }} title={b.name}/>;
                })}
              </div>
            </div>
            {/* 各作業者の行: 上=自動レーン (紫系) / 下=手動レーン (青/緑系)。同じ時刻に両方バーが並べば「並列作業」が可視化される。
                予定 (未着手) は半透明 + 点線枠で実績の右に配置。 */}
            {workerActivities.map(({ worker, autoBlocks, autoLaneCount, manualBlocks, manualLaneCount, realLaborSec, autoLaborSec, manualLaborSec, taskCount, lotCountPlanned, noTimeCount }) => {
              const laneH = 16;
              const renderBlock = (b, i, laneClass) => {
                const startMinOfDay = (b.start - selectedDayBase) / 60000;
                const endMinOfDay = (b.end - selectedDayBase) / 60000;
                const left = ((startMinOfDay - dayStartMin) / totalMin) * 100;
                const rawWidth = ((endMinOfDay - startMinOfDay) / totalMin) * 100;
                const width = Math.max(rawWidth, 0.6);
                const startTimeStr = new Date(b.start).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
                const endTimeStr = new Date(b.end).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
                const isPlanned = b.isPlanned;
                return (
                  <div
                    key={`${laneClass}-${i}`}
                    className={`absolute ${b.color} ${b.status === 'processing' || b.status === 'reworking' ? 'animate-pulse ring-1 ring-blue-300' : ''} border ${b.borderColor} ${isPlanned ? 'border-dashed opacity-70' : 'shadow-sm'} ${b.count > 1 ? 'ring-1 ring-white' : ''} rounded cursor-help flex items-center justify-center overflow-hidden`}
                    style={{ left: `${Math.max(0, left)}%`, width: `${Math.min(100 - Math.max(0, left), width)}%`, minWidth: b.count > 1 ? '16px' : '5px', top: `${b.lane * laneH + 1}px`, height: `${laneH - 2}px` }}
                    title={`${startTimeStr}〜${endTimeStr}${isPlanned ? ' [予定]' : ''}\n${b.label}\n${b.lotInfo}`}
                  >
                    {b.count > 1 && <span className="text-[8px] leading-none font-black text-white">{b.count}</span>}
                  </div>
                );
              };
              const renderBreaksAndLines = (keyPrefix) => (
                <>
                  {breaks.map((b, i) => {
                    const bStartMin = (b.start - new Date(`${selectedDate}T00:00:00`).getTime()) / 60000;
                    const bEndMin = (b.end - new Date(`${selectedDate}T00:00:00`).getTime()) / 60000;
                    if (bEndMin < dayStartMin || bStartMin > dayEndMin) return null;
                    const left = Math.max(0, ((bStartMin - dayStartMin) / totalMin) * 100);
                    const width = Math.min(100 - left, ((bEndMin - bStartMin) / totalMin) * 100);
                    return <div key={`${keyPrefix}-brk-${i}`} className="absolute top-0 bottom-0 bg-slate-200/40" style={{ left: `${left}%`, width: `${width}%` }} title={b.name}/>;
                  })}
                  {hourMarks.map(m => (
                    <div key={`${keyPrefix}-hl-${m.label}`} className="absolute top-0 bottom-0 border-l border-slate-200" style={{ left: `${m.left}%` }}/>
                  ))}
                </>
              );
              return (
              <div key={worker.id} className="flex gap-2 items-stretch border-b border-slate-100 pb-1">
                {/* 作業者サマリ: 実労働時間 (休憩除外, 自動と手動の最大) と 完了/予定 ロット数 */}
                <div className="w-32 shrink-0 flex flex-col justify-center gap-0.5">
                  <div className="flex items-center gap-1">
                    <div className="w-5 h-5 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center"><User className="w-3 h-3"/></div>
                    <span className="text-xs font-bold text-slate-700 truncate" title={worker.name}>{worker.name}</span>
                  </div>
                  <div className="text-xs text-slate-700 ml-6 leading-tight font-mono font-bold" title="実労働時間 (休憩除外・自動と手動の並行進行を考慮)">
                    実労 {formatTime(realLaborSec)}
                  </div>
                  <div className="text-xs text-slate-500 ml-6 leading-tight font-mono">
                    自{formatTime(autoLaborSec)} / 手{formatTime(manualLaborSec)}
                  </div>
                  <div className="text-xs text-slate-400 ml-6 leading-tight">
                    {taskCount}項目 / 予{lotCountPlanned}ロット
                  </div>
                  {noTimeCount > 0 && (
                    <div className="text-xs text-amber-500 ml-6 leading-tight font-bold" title="この日に触ったロットのうち、開始時刻が記録されていないため時間軸に置けない項目の数(作業していない時間ではありません)">時刻の記録なし {noTimeCount}項目</div>
                  )}
                </div>
                <div className="flex-1 flex flex-col gap-0.5">
                  {/* 自動レーン */}
                  <div className="relative bg-purple-50/40 rounded border border-purple-100 overflow-hidden" style={{ height: `${Math.max(1, autoLaneCount) * laneH + 2}px` }}>
                    {renderBreaksAndLines('auto')}
                    {autoBlocks.map((b, i) => renderBlock(b, i, 'auto'))}
                    {nowLeft != null && (<div className="absolute top-0 bottom-0 border-l-2 border-rose-500 z-10" style={{ left: `${nowLeft}%` }}/>)}
                    <div className="absolute left-1 top-0.5 text-[8px] text-purple-400 font-bold pointer-events-none">自動</div>
                  </div>
                  {/* 手動レーン */}
                  <div className="relative bg-blue-50/40 rounded border border-blue-100 overflow-hidden" style={{ height: `${Math.max(1, manualLaneCount) * laneH + 2}px` }}>
                    {renderBreaksAndLines('manual')}
                    {manualBlocks.map((b, i) => renderBlock(b, i, 'manual'))}
                    {nowLeft != null && (
                      <div className="absolute top-0 bottom-0 border-l-2 border-rose-500 z-10" style={{ left: `${nowLeft}%` }} title="現在時刻">
                        <div className="absolute -bottom-1 -translate-x-1/2 left-0 w-2 h-2 bg-rose-500 rounded-full"/>
                      </div>
                    )}
                    <div className="absolute left-1 top-0.5 text-[8px] text-blue-400 font-bold pointer-events-none">手動</div>
                  </div>
                </div>
              </div>
            );})}
          </div>
        )}
        {/* 凡例 */}
        <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1"><span className="inline-block w-3 h-2 rounded bg-purple-400"/>自動工程 (完了)</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-3 h-2 rounded bg-purple-500"/>自動工程 (進行中)</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-3 h-2 rounded bg-emerald-500"/>手動工程 (完了)</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-3 h-2 rounded bg-blue-500 animate-pulse"/>手動 (進行中)</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-3 h-2 rounded bg-orange-500"/>修正作業</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-3 h-2 rounded bg-rose-500"/>NG/再作業</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-3 h-2 border border-dashed border-slate-400 bg-slate-100"/>予定 (未着手)</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-3 h-2 rounded bg-slate-200"/>休憩</span>
          <span className="ml-auto text-xs text-slate-400">各バー=1項目の実開始〜実終了。同時刻に自動+手動が並ぶ＝並列作業。{totalNoTime > 0 ? ` 時刻記録のない ${totalNoTime} 項目は非表示。` : ''}</span>
        </div>
      </div>
    </div>
  );
};

export { DailyWorkerGantt };
