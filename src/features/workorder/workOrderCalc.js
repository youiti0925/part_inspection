// 目的: 「作業最適化 → 作業順の分析の計算」 analyzeWorkOrder(完了ロットから工程の順番・所要・自動工程の間にできる別作業を出す)と analyzeLotsForReview(1コンボの完了ロットを実際の作業順で見比べる・読み取り専用)
// 入力: 工程の配列(steps)・完了ロットの配列(completedLots)・オプション(数量・既定の目標時間)
// 出力: analyzeWorkOrder=工程ごとの標準順・自動工程の間の並行作業の案ほか / analyzeLotsForReview=ロットごとの実際の順・揃い具合・逸脱・改善シグナル
// 呼ぶ人: src/App.jsx(作業画面の次の一手・厳密モードの計算)・src/features/workorder/WorkOrderReviewModal.jsx
// 触る外の物: なし(計算だけ。自動工程の判定は platform/stepMasterIndex.js の isAutoStep を呼ぶ)
// 確かめ方: npm test・node scripts/verify-move-proof.mjs --only src/features/workorder/workOrderCalc.js
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { isAutoStep } from '../../platform/stepMasterIndex.js';

const analyzeWorkOrder = (steps = [], completedLots = [], opts = {}) => {
  // 共通判定(workExecution.js・製品と同じ)。作業画面の開始の見張りと同じ物で数える(最適順・厳密モードと食い違わない)
  const stepKeyOf = (s, idx) => s?.id || `idx-${idx}`;
  const fallback = opts.fallbackTargetTime ?? 60;
  const quantity = opts.quantity || 1;

  // 工程をタイトルで突き合わせるヘルパー。実データは同じテンプレでもロットごとに step.id・工程順が違うため、
  //   id 直引きだと別ロットを取りこぼす。→ タイトルで一致させて全ロットを正しく拾う。
  const lotMaps = completedLots.map(lot => {
    const idByTitle = {}, idxByTitle = {};
    (lot.steps || []).forEach((s, i) => { const t = (s?.title || '').trim(); if (t && !(t in idByTitle)) { idByTitle[t] = s?.id || null; idxByTitle[t] = i; } });
    return { lot, idByTitle, idxByTitle, qty: lot.quantity || 1 };
  });
  // タスクキーは3形式(id系 / 旧式数値 ${idx}-${u} / lotOnce)。id直引きだけだと、id無し工程や
  //   旧式数値キーで保存された完了ロットの実績を取りこぼす(他集計は両キー対応)。→ 数値indexにフォールバック。
  const taskOfTitle = (entry, title, u) => {
    const t = (title || '').trim();
    if (!(t in entry.idxByTitle)) return undefined;
    const id = entry.idByTitle[t];
    const i = entry.idxByTitle[t];
    const tasks = entry.lot.tasks || {};
    return (id != null && tasks[`${id}-${u}`] !== undefined) ? tasks[`${id}-${u}`] : tasks[`${i}-${u}`];
  };
  // 時刻(firstStartTime)があるロットだけを「時間・並列・まとめ」解析の対象にする。無いロットは件数だけ残す(隠さない)。
  const timedEntries = lotMaps.filter(entry => {
    for (const s of (entry.lot.steps || [])) { for (let u = 0; u < entry.qty; u++) { if (taskOfTitle(entry, s.title, u)?.firstStartTime) return true; } }
    return false;
  });

  // 1. 工程ごとの実績平均時間 (タイトルで突き合わせ・全ロット対象)
  const stepStats = {};
  steps.forEach((step, idx) => {
    const k = stepKeyOf(step, idx);
    const durations = [];
    lotMaps.forEach(entry => {
      for (let u = 0; u < entry.qty; u++) {
        const t = taskOfTitle(entry, step.title, u);
        if (t && (t.status === 'completed' || t.status === 'ng') && t.duration > 0) durations.push(t.duration);
      }
    });
    const avg = durations.length > 0
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : (step.targetTime || fallback);
    const sorted = [...durations].sort((a, b) => a - b);
    const median = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : avg;
    stepStats[k] = { step, idx, key: k, avgSec: avg, medianSec: median, sampleCount: durations.length, isAuto: isAutoStep(step) };
  });

  // 2. 実績ベース並列観測 (時刻ありロットのみ・タイトル突き合わせ)
  const parallelObservations = {};  // { autoStepKey: { manualStepKey: count } }
  timedEntries.forEach(entry => {
    const qty = entry.qty;
    steps.forEach((aStep, ai) => {
      if (!isAutoStep(aStep)) return;
      for (let au = 0; au < qty; au++) {
        const at = taskOfTitle(entry, aStep.title, au);
        if (!at?.firstStartTime || !at?.endTime) continue;
        const aStart = at.firstStartTime, aEnd = at.endTime;
        steps.forEach((mStep, mi) => {
          if (mi === ai || isAutoStep(mStep)) return;
          for (let mu = 0; mu < qty; mu++) {
            if (mu === au) continue;  // ★ 同じ台の手動は物理的に並列不可、除外
            const mt = taskOfTitle(entry, mStep.title, mu);
            if (!mt?.firstStartTime || !mt?.endTime) continue;
            const overlap = Math.min(aEnd, mt.endTime) - Math.max(aStart, mt.firstStartTime);
            if (overlap > 1000) {
              const ak = stepKeyOf(aStep, ai);
              const mk = stepKeyOf(mStep, mi);
              if (!parallelObservations[ak]) parallelObservations[ak] = {};
              parallelObservations[ak][mk] = (parallelObservations[ak][mk] || 0) + 1;
            }
          }
        });
      }
    });
  });

  // 2.5 「まとめて作業(工程まとめ)」検出 — 定義(B): その工程を“全台ぶん連続でやってから”次の工程へ。
  //   全タスクを firstStartTime 昇順に並べ、各工程の台がその順番列で“連続して固まっているか”を blockScore で判定。
  //   blockScore = 台数 / (その工程の台が占める順位の幅)。1.0=完全に連続(まとめ)。低い=他工程と入れ替わり(並行ゾーン)。
  //   同時スタート(まとめて開始ボタン)も連続も、どちらも高 blockScore になり拾える。時刻ありロットのみ対象。
  const BLOCK_THRESHOLD = 0.7;
  const batchObservations = {};
  steps.forEach((step, idx) => { if (!isAutoStep(step)) batchObservations[stepKeyOf(step, idx)] = { batchedLots: 0, totalLots: 0, batchRate: 0, typicalUnits: 0 }; });
  timedEntries.forEach(entry => {
    const qty = entry.qty;
    if (qty < 2) return;
    const events = [];
    steps.forEach((step) => {
      for (let u = 0; u < qty; u++) { const t = taskOfTitle(entry, step.title, u); if (t?.firstStartTime && (t.status === 'completed' || t.status === 'ng')) events.push({ title: (step.title || '').trim(), fst: t.firstStartTime }); }
    });
    if (events.length < 2) return;
    events.sort((a, b) => a.fst - b.fst);
    const posByTitle = {};
    events.forEach((e, i) => { (posByTitle[e.title] = posByTitle[e.title] || []).push(i); });
    steps.forEach((step, idx) => {
      if (isAutoStep(step)) return;
      const obs = batchObservations[stepKeyOf(step, idx)];
      const pos = posByTitle[(step.title || '').trim()];
      if (!obs || !pos || pos.length < 2) return;
      obs.totalLots++;
      const span = pos[pos.length - 1] - pos[0] + 1;
      if (pos.length / span >= BLOCK_THRESHOLD) { obs.batchedLots++; obs.typicalUnits += pos.length; }
    });
  });
  Object.values(batchObservations).forEach(o => {
    o.batchRate = o.totalLots > 0 ? o.batchedLots / o.totalLots : 0;
    o.typicalUnits = o.batchedLots > 0 ? Math.round(o.typicalUnits / o.batchedLots) : 0;
  });

  // 3. 並列候補の決定 (現実的)
  //    候補に入る条件 (どちらか満たす):
  //      (a) 過去実績で この自動工程との並行が観測されている (= 物理的に可能と証明済)
  //      (b) テンプレで step.workResource が null/空 = 機械独立 (= 機械占有しないので並行可)
  //          + step.parallelSafe === true (旧フラグも互換維持)
  //    workResource が 'measurement-machine' などにセットされている工程は 機械を共有するので並列候補から除外。
  //    タグが未設定の工程は「不明 → 安全側で除外」(過去実績で観測されていれば例外的に通る)
  const opportunities = [];
  steps.forEach((autoStep, autoIdx) => {
    if (!isAutoStep(autoStep)) return;
    const autoKey = stepKeyOf(autoStep, autoIdx);
    const autoSec = stepStats[autoKey].avgSec;
    // 自動工程の占有リソース (default 'measurement-machine' を想定)
    const autoResource = autoStep.workResource || 'measurement-machine';

    // この自動工程に対する候補手動工程
    const observedPartners = parallelObservations[autoKey] || {};
    const candidateManualSteps = steps
      .map((s, i) => ({ step: s, idx: i }))
      .filter(({ step, idx }) => !isAutoStep(step))
      .filter(({ step, idx }) => {
        const k = stepKeyOf(step, idx);
        // (a) 実証済: 過去に並行観測あり → 物理的に可能と確認済
        if (observedPartners[k] > 0) return true;
        // (b1) 明示「機械独立」: workResource が null/空文字 = 機械を使わない → 並行可
        //   ただしテンプレが古くて workResource フィールド自体が無い場合は判定不能 → 除外
        if (step.workResource === null || step.workResource === '') return true;
        // (b2) リソース競合チェック: 占有リソースが自動工程と異なる → 並行可
        if (step.workResource && step.workResource !== autoResource) return true;
        // (b3) 旧フラグ互換
        if (step.parallelSafe === true) return true;
        return false;
      })
      .map(({ step, idx }) => ({
        step,
        idx,
        key: stepKeyOf(step, idx),
        avgSec: stepStats[stepKeyOf(step, idx)].avgSec,
        evidence: observedPartners[stepKeyOf(step, idx)] > 0 ? 'observed' :
                  (step.workResource === null || step.workResource === '') ? 'machine-independent' :
                  step.workResource && step.workResource !== autoResource ? 'different-resource' : 'flag',
        observedCount: observedPartners[stepKeyOf(step, idx)] || 0,
      }));

    // 各台ごとに「他の台でこの時間内にやれる作業」を生成
    // ルール: 他の台について、テンプレ順の先頭から走査して「並列可」のものだけ追加し、
    //        「並列不可 (機械占有 etc)」にぶつかった瞬間に その台の探索を打ち切る。
    //        理由: その不可工程をやらないと先に進めない (例: 測定準備をやらないと測定できない)。
    //        これが「2台目の表順の上から攻める」の物理的に正しい実装。
    const candidateKeys = new Set(candidateManualSteps.map(c => c.key));
    const candidateMap = new Map(candidateManualSteps.map(c => [c.key, c]));
    for (let autoUnit = 0; autoUnit < quantity; autoUnit++) {
      const parallelTasks = [];
      let filledSec = 0;
      for (let otherUnit = 0; otherUnit < quantity; otherUnit++) {
        if (otherUnit === autoUnit) continue;
        // この otherUnit について、テンプレ順の先頭から走査
        let blocked = false;
        for (const step of steps) {
          if (blocked) break;
          if (isAutoStep(step)) {
            // 他の台の自動工程に到達 = それ以降の工程は その自動を終わらせないと進めない → 打ち切り
            blocked = true;
            break;
          }
          const sIdx = steps.indexOf(step);
          const sKey = stepKeyOf(step, sIdx);
          if (!candidateKeys.has(sKey)) {
            // 並列不可な工程に当たった = 機械占有等 → ここで打ち切り (後の工程は前段に依存)
            blocked = true;
            break;
          }
          // 並列可: この工程を提案リストに加える
          const c = candidateMap.get(sKey);
          if (filledSec + c.avgSec > autoSec * 1.1) {
            // 時間枠オーバー → これは入らないが、まだ他に空きがあれば他の台で試す
            break;
          }
          parallelTasks.push({
            step: c.step,
            unitIdx: otherUnit,
            durationSec: c.avgSec,
            stepKey: c.key,
            evidence: c.evidence,
            observedCount: c.observedCount,
          });
          filledSec += c.avgSec;
        }
        if (filledSec >= autoSec) break;  // 自動の時間を埋めきった
      }
      opportunities.push({
        autoStep,
        autoUnitIdx: autoUnit,
        autoDurationSec: autoSec,
        parallelTasks,
        filledSec,
        utilizationPct: autoSec > 0 ? Math.round((filledSec / autoSec) * 100) : 0,
        hasCandidates: candidateManualSteps.length > 0,
      });
    }
  });

  // 想定時短: 並列化していなければ単純合計、並列化すれば「自動の時間 = 並列分」分得する
  const totalManualSec = Object.values(stepStats).filter(s => !s.isAuto).reduce((a, s) => a + s.avgSec, 0) * quantity;
  const totalAutoSec = Object.values(stepStats).filter(s => s.isAuto).reduce((a, s) => a + s.avgSec, 0) * quantity;
  const serialTotal = totalManualSec + totalAutoSec;
  const savedSec = opportunities.reduce((acc, op) => acc + op.filledSec, 0);
  const optimalTotal = Math.max(0, serialTotal - savedSec);

  return {
    stepStats,
    opportunities,            // ← 自動工程ごとに「他の台でやれる作業」
    parallelObservations,
    batchObservations,        // ← 新: 工程ごとの「まとめて作業」実績
    serialTotalSec: serialTotal,
    optimalTotalSec: optimalTotal,
    timeSavedSec: savedSec,
    timeSavedPercent: serialTotal > 0 ? Math.round((savedSec / serialTotal) * 100) : 0,
    sampleLotCount: completedLots.length,
    lotsWithTime: timedEntries.length,          // ← 時刻データがあり実際に解析できたロット数
    lotsNoTime: completedLots.length - timedEntries.length, // ← 時刻なしで解析から外れたロット数
    quantity,
    autoCount: Object.values(stepStats).filter(s => s.isAuto).length,
    manualCount: Object.values(stepStats).filter(s => !s.isAuto).length,
    // 「十分」= 時刻ありロットが3件以上(件数だけでなく実データで判定)
    hasEnoughData: timedEntries.length >= 3,
  };
};

// === 実データ分析(読み取り専用): 1コンボの完了ロットを「実際の作業順」で見比べる =========
// 目的: 各ロットが実際どう動いたかを並べて、揃い具合・逸脱・改善シグナルを“見えるように”する。
// 何も書き換えない。判断材料を出すだけ。
const analyzeLotsForReview = (steps = [], completedLots = []) => {
  const isAuto = isAutoStep; // 共通判定(workExecution.js・製品と同じ)
  const lotMaps = completedLots.map(lot => {
    const idByTitle = {}, idxByTitle = {}; (lot.steps || []).forEach((s, i) => { const t = (s?.title || '').trim(); if (t && !(t in idByTitle)) { idByTitle[t] = s?.id || null; idxByTitle[t] = i; } });
    return { lot, idByTitle, idxByTitle, qty: lot.quantity || 1 };
  });
  // id系→旧式数値キーへフォールバック(id無し工程・旧フォーマット保存ロットを取りこぼさない)。
  const taskOf = (e, title, u) => { const t = (title || '').trim(); if (!(t in e.idxByTitle)) return undefined; const id = e.idByTitle[t]; const i = e.idxByTitle[t]; const tasks = e.lot.tasks || {}; return (id != null && tasks[`${id}-${u}`] !== undefined) ? tasks[`${id}-${u}`] : tasks[`${i}-${u}`]; };
  const tmplTitles = steps.map(s => (s.title || '').trim());
  const autoTitles = new Set(steps.filter(isAuto).map(s => (s.title || '').trim()));

  const perLot = [];
  lotMaps.forEach(e => {
    const evs = [];
    steps.forEach(s => { for (let u = 0; u < e.qty; u++) { const t = taskOf(e, s.title, u); if (t?.firstStartTime && (t.status === 'completed' || t.status === 'ng')) evs.push({ title: (s.title || '').trim(), fst: t.firstStartTime }); } });
    if (evs.length < 2) return;
    evs.sort((a, b) => a.fst - b.fst);
    const posByTitle = {}; evs.forEach((ev, i) => { (posByTitle[ev.title] = posByTitle[ev.title] || []).push(i); });
    const med = (arr) => arr[Math.floor(arr.length / 2)];
    const actualOrder = tmplTitles.filter(t => posByTitle[t]).slice().sort((a, b) => med(posByTitle[a]) - med(posByTitle[b]));
    const tmplOrderTimed = tmplTitles.filter(t => posByTitle[t]);
    const matchesTemplate = JSON.stringify(actualOrder) === JSON.stringify(tmplOrderTimed);
    const blocks = {}; Object.entries(posByTitle).forEach(([t, pos]) => { if (pos.length < 2) return; const span = pos[pos.length - 1] - pos[0] + 1; blocks[t] = (pos.length / span >= 0.7); });
    // 台ごとの実作業(ガント用): MultiUnitGantt が期待する {unitNo, ok, steps:[{title,dur,isAuto,start,end}]}
    const ganttUnits = [];
    for (let u = 0; u < e.qty; u++) {
      const us = [];
      steps.forEach(s => { const t = taskOf(e, s.title, u); if (t?.firstStartTime && t?.endTime) us.push({ title: (s.title || '').trim(), dur: t.duration || 0, isAuto: isAuto(s), start: t.firstStartTime, end: t.endTime }); });
      if (us.length) ganttUnits.push({ unitNo: u + 1, ok: true, steps: us });
    }
    perLot.push({ orderNo: e.lot.orderNo, model: e.lot.model, qty: e.qty, completedAt: e.lot.completedAt, actualOrder, matchesTemplate, blocks, ganttUnits });
  });
  perLot.sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));

  // 該当なし率(不要工程候補)
  const skipRate = {};
  steps.forEach(s => { const t = (s.title || '').trim(); let sk = 0, tot = 0; lotMaps.forEach(e => { for (let u = 0; u < e.qty; u++) { const x = taskOf(e, s.title, u); if (x && (x.status === 'completed' || x.status === 'ng' || x.status === 'skipped')) { tot++; if (x.status === 'skipped') sk++; } } }); if (tot > 0) skipRate[t] = { sk, tot, pct: Math.round(sk / tot * 100) }; });
  // まとめ率(blockScoreベース)
  const blockAgg = {};
  tmplTitles.forEach(t => { if (autoTitles.has(t)) return; let b = 0, n = 0; perLot.forEach(p => { if (t in p.blocks) { n++; if (p.blocks[t]) b++; } }); if (n > 0) blockAgg[t] = { b, n, pct: Math.round(b / n * 100), confident: n >= 3 && (b / n) >= 0.7 }; });
  // 作業順パターン(揃い具合)
  const sigs = {}; perLot.forEach(p => { const s = p.actualOrder.join(' > '); (sigs[s] = sigs[s] || { n: 0, lots: [] }); sigs[s].n++; sigs[s].lots.push(p.orderNo); });
  const orderSignatures = Object.entries(sigs).map(([sig, v]) => ({ sig, n: v.n, lots: v.lots })).sort((a, b) => b.n - a.n);

  return { perLot, tmplTitles, autoTitles: [...autoTitles], skipRate, blockAgg, orderSignatures, lotsWithTime: perLot.length, totalLots: completedLots.length };
};

export { analyzeWorkOrder, analyzeLotsForReview };
