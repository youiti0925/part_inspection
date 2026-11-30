// 目的: 「年間目標 → 今週のブリーフ」 年間目標の画面・起動時の自動送りが使う、週に1回のブリーフを作って共有棚へ保存する処理(プッシュを送る時もここ)
// 入力: generateWeeklyBrief(db, { lots, settings, contactSettings, currentUserName, force, push, pushTokens })・buildWeeklyBrief(組み立て)
// 出力: 共有棚 weekly_briefs へ保存した結果 { ok, reason }・端末に「この週は済み」の印
// 呼ぶ人: src/App.jsx(起動時の自動生成・年間目標の「今すぐ作る」)
// 触る外の物: Firestore(DATA を通した読み書き・製品のロットを全件ページングで読む=週1回・1端末だけ)・push(設定 weeklyBrief.enabled が true の時だけ送る)
// 確かめ方: npm test・verify-move-proof・エミュレータの分析→年間目標(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { ROW_DATA_WINS } from '../../data/provider.js';
import { NS as DATA_NS } from '../../data/routes.js';
import { fetchAllPaged } from '../../domain/goal/pager.js';
import { goalGapOf, candidateOf, planPortfolio } from '../../domain/goal/portfolioPlanner.js';
import { sendPushViaWorker } from '../../push.js';
import { IS_ONPREM_BUILD } from '../../onprem.js';
import { sendPush as onpremSendPush, pushReady as onpremPushReady } from '../../onpremPush.js';   // 🏢 社内版の通知(方式 pushMode で分ける)
import { DATA_DELETE } from '../../data/sentinels.js';
import { toMsAny, measureWindow } from '../../domain/measureWindow.js';
import { modelGroupsOf } from '../../domain/modelGroups.js';
import { pdcaFmtSec } from '../../domain/pdcaFormat.js';
import { crossStepRanking } from './profitRanking.js';
import { GOAL_DEFAULT_YEAR, goalAppSummary, goalCardYen, goalBankOf, GOAL_ENGINE_DEFAULTS, GOAL_SHARED_NS, fiscalYearOf, goalWeekKey, goalEngineOf } from './goalCalc.js';
import { DATA } from '../../platform/dataWindow.js';

const goalCardLastMs = (c) => {
  const logs = Array.isArray(c?.log) ? c.log : [];
  const lastLog = logs.length ? (logs[logs.length - 1]?.ts || 0) : 0;
  return Math.max(toMsAny(c?.updatedAt) || 0, lastLog || 0, c?.createdAt || 0);
};

// 「何をもって減らすか」の手段ヒント(決定論)。決め手が無い時も「なぜ良いポイントか」を必ず言う(清水の指示:
//   減らし方が無いなら無いで良いが、"ここは全部に効く良いポイントだから工夫を考えて"と伝わる形にする)。
const goalMethodHint = ({ stepTitle = '', cv = null }) => {
  const t = stepTitle || '';
  if (/測定|自動|分割/.test(t)) return '💡 減らし方: この時間の多くは機械が回っている時間＋待ちの疑いです。作業を急ぐのではなく、待っている間に他の台・他の工程を進める(並行作業)のが本命です。';
  if (cv != null && cv >= 0.4) return '💡 減らし方: 回によって時間がバラバラ＝やり方が揃っていません。一番速い回のやり方をエース動画に撮って標準にするのが近道です。';
  if (cv != null && cv > 0) return '💡 減らし方: 毎回同じだけ時間がかかる＝やり方そのものか目標の問題。じっと見る(要素分割)で中身を測るか、治具・置き場・手順の見直しを。';
  return '💡 決まった手はまだありません。ただし年間の時間が大きい山なので、ここに効く工夫は何でもそのまま利益になります。まず現場で「なぜ時間がかかるか」を1回観察するところから。';
};

// ブリーフ本体を組み立てる純関数。findings は fid キーの map。
const buildWeeklyBrief = ({ nowMs, fy, yearCfg, lots, settings, improvements, golden, parts = null, annualUnitsByModel, templates = null, engine = GOAL_ENGINE_DEFAULTS }) => {
  const charge = Number(yearCfg.chargePerHour) || GOAL_DEFAULT_YEAR.chargePerHour;
  const moneyTarget = Number(yearCfg.moneyTargetYen) || 0;
  const ctt = settings?.customTargetTimes || {};
  const groups = modelGroupsOf(settings);
  const sumProd = goalAppSummary(lots, settings, { nowMs, chargePerHour: charge, annualUnitsByModel, templates, autoLaborPct: engine.autoLaborPct });
  const sumGolden = golden ? goalAppSummary(golden.lots, golden.settings, { nowMs, chargePerHour: charge, autoLaborPct: engine.autoLaborPct }) : null;
  const goldenSuspect = !!(sumGolden && sumGolden.excessRatio > 0.3);
  // 最終検査カルテ: verified(30日定着済)だけが確定。効果あり直後は暫定。
  const gEff = golden ? (golden.improvements || []).filter(c => c && c.status === 'effective' && c.verdictFrozen?.yenPerYear > 0) : [];
  const goldenFixedYen = gEff.filter(c => (c.verifiedStage || 'provisional') === 'verified').reduce((s, c) => s + c.verdictFrozen.yenPerYear, 0);
  const goldenProvisionalYen = gEff.filter(c => (c.verifiedStage || 'provisional') === 'provisional').reduce((s, c) => s + c.verdictFrozen.yenPerYear, 0);
  // 部品検査も実合算(仕様4.6): 表示だけでなく候補在庫に入れる(稼働前=0のまま自動追従)
  const sumParts = parts ? goalAppSummary(parts.lots, parts.settings, { nowMs, chargePerHour: charge, autoLaborPct: engine.autoLaborPct }) : null;
  const bank = goalBankOf({ improvements, prodRows: sumProd.ranking.rows, goldenTotalSaveYen: sumGolden ? sumGolden.ranking.totalSaveYen : 0, includeGolden: true, annualUnitsByModel, charge, goldenFixedYen, goldenProvisionalYen, partsTotalSaveYen: sumParts ? sumParts.ranking.totalSaveYen : 0 });
  const findings = {};
  // ⏰ 停滞カルテ(催促)
  (improvements || []).forEach(c => {
    if (!c || !['plan', 'doing', 'measuring'].includes(c.status)) return;
    const days = Math.floor((nowMs - goalCardLastMs(c)) / 86400000);
    if (days < (engine.stallDays || 10)) return;
    findings[`stall-${c.id}`] = {
      type: 'stall', model: c.model || '', stepKey: c.stepKey || '', yen: 0,
      title: `⏰ カルテ「${c.model || ''}${c.templateName ? `〔${c.templateName}〕` : ''} ${c.stepTitle || ''}」が ${days}日 止まっています`,
      detail: `状態: ${c.status === 'plan' ? '計画のまま' : c.status === 'doing' ? '実施中' : '効果測定中'} / 担当: ${c.owner || '未定'} / 起票: ${new Date(c.createdAt || 0).toLocaleDateString('ja-JP')}。改善PDCAタブで進めるか、やらないなら「効果なし→完了」で閉じてください(放置が一番もったいない)。`,
    };
  });
  // 🧱 維持の見張り(効果あり定着後の悪化=崩れ)
  (improvements || []).forEach(c => {
    if (!c || c.status !== 'effective' || !c.verdictFrozen || (c.kpi && c.kpi !== 'time')) return;
    const after = Number(c.verdictFrozen.afterVal) || 0;
    if (after <= 0) return;
    const recent = measureWindow(lots, { model: c.model, stepKey: c.stepKey, templateId: c.templateId || undefined, customTargetTimes: ctt, modelGroups: groups, startMs: nowMs - 28 * 86400000, endMs: nowMs });
    if (recent.n < 3 || recent.median <= after * (1 + (engine.breakTolPct || 5) / 100)) return;
    const m = goalCardYen({ ...c, status: 'running' }, sumProd.ranking.rows, annualUnitsByModel, charge);
    const lossYen = Math.round((m.units || 0) * Math.max(0, recent.median - after) / 3600 * charge);
    findings[`break-${c.id}`] = {
      type: 'break', model: c.model || '', stepKey: c.stepKey || '', yen: lossYen,
      title: `🧱 定着したはずの「${c.model || ''}${c.templateName ? `〔${c.templateName}〕` : ''} ${c.stepTitle || ''}」が崩れています`,
      detail: `定着時 ${pdcaFmtSec(after)} → 直近4週 ${pdcaFmtSec(recent.median)}（${recent.n}台）。戻りっぱなしだと年 約¥${lossYen.toLocaleString()} を失います。現場で標準が守られているか確認を。`,
    };
  });
  // ⛰ 山(まだカルテ化していない原資の上位・価値下限つき・製品のみ=goldenは目標未較正のため出さない)
  sumProd.ranking.rows
    .filter(r => r.annualSaveYen >= (engine.mineMinYen ?? 20000) && !bank.rowBlocked(r))
    .slice(0, Math.max(1, engine.mineCount || 3))
    .forEach(r => {
      findings[`mine-${r.model}||${r.templateId || ''}||${r.stepKey}`] = {
        type: 'mine', model: r.model, stepKey: r.stepKey, stepTitle: r.stepTitle, yen: r.annualSaveYen,
        templateId: r.templateId || '', templateName: r.templateName || '',
        median: r.median, target: r.target, cv: r.cv ?? null,
        title: `⛰ ${r.model}${r.templateName ? `〔${r.templateName}〕` : ''} ${r.stepTitle}: 効けば 年 約¥${r.annualSaveYen.toLocaleString()}`,
        detail: `実績中央値 ${pdcaFmtSec(r.median)} / 目標 ${pdcaFmtSec(r.target)}（1台${pdcaFmtSec(r.reductionPerUnit)}の詰め代）× 年${r.annualUnits}台${r.annualUnitsSource === 'estimated' ? '(実測ペース推定)' : '(登録値)'}。`,
        hint: goalMethodHint({ stepTitle: r.stepTitle, cv: r.cv }),
      };
    });
  // 🔗 全部に効く共通ポイント(工程横断: 3型式以上に共通で年間コストが大きい工程の先頭1件)
  try {
    const cross = crossStepRanking(lots, settings, { startMs: sumProd.win.startMs, endMs: nowMs, ratePerHour: charge, reductionPct: (engine.commonPct || 10) / 100, annualUnitsByModel, byTemplate: true, templates, autoLaborPct: engine.autoLaborPct });
    const g0 = (cross.groups || []).filter(g => g.modelCount >= (engine.commonMinModels || 3))[0];
    if (g0 && g0.annualCostYen >= (engine.mineMinYen ?? 20000)) {
      findings[`common-${g0.title}`] = {
        type: 'common', model: '', stepKey: '', stepTitle: g0.title, yen: g0.saveByPctYen,
        title: `🔗 「${g0.title}」は${g0.modelCount}型式に共通 — 1つの改善が全部に効く良いポイント`,
        detail: `全型式合計で年 約${Math.round(g0.annualCostSec / 3600)}時間（¥${g0.annualCostYen.toLocaleString()}）かかっています。ここを${engine.commonPct || 10}%削るだけで年 約¥${g0.saveByPctYen.toLocaleString()}。`,
        hint: '💡 型式ごとではなく「この工程そのもの」への改善(共通の治具・置き場・手順書・段取りの工夫)を1つ考えれば、全部の型式で時間を稼げます。お金と時間を稼ぐ良いポイントです。',
      };
    }
  } catch { /* 横断計算が落ちてもブリーフ自体は出す */ }
  // 📈 兆し(コスト上位工程で直近4週が前4週より15%以上悪化)
  sumProd.ranking.rows
    .slice()
    .sort((a, b) => b.annualCostYen - a.annualCostYen)
    .slice(0, 15)
    .forEach(r => {
      const prev = measureWindow(lots, { model: r.model, stepKey: r.stepKey, templateId: r.templateId || undefined, customTargetTimes: ctt, modelGroups: groups, startMs: nowMs - 56 * 86400000, endMs: nowMs - 28 * 86400000 });
      const cur = measureWindow(lots, { model: r.model, stepKey: r.stepKey, templateId: r.templateId || undefined, customTargetTimes: ctt, modelGroups: groups, startMs: nowMs - 28 * 86400000, endMs: nowMs });
      if (prev.n < 3 || cur.n < 3 || cur.median <= prev.median * (1 + (engine.trendPct || 15) / 100)) return;
      if (Object.values(findings).filter(f => f.type === 'trend').length >= 3) return;
      findings[`trend-${r.model}||${r.templateId || ''}||${r.stepKey}`] = {
        type: 'trend', model: r.model, stepKey: r.stepKey, templateId: r.templateId || '', templateName: r.templateName || '', yen: 0,
        title: `📈 ${r.model}${r.templateName ? `〔${r.templateName}〕` : ''} ${r.stepTitle} がじわじわ遅くなっています`,
        detail: `前4週 ${pdcaFmtSec(prev.median)}（${prev.n}台）→ 直近4週 ${pdcaFmtSec(cur.median)}（${cur.n}台）= +${Math.round((cur.median / Math.max(1, prev.median) - 1) * 100)}%。原因が分かる人に一声かけてください。`,
      };
    });
  // 🥇 今週の最優先(原則1件) + 🧮逆算サマリ (Phase 2: 候補の大量表示でなく、目標不足から今週やる1件を決める)
  const gap = goalGapOf({
    moneyTargetYen: moneyTarget, chargePerHour: charge,
    baselineAnnualLaborSec: (sumProd.ranking.totalCostSec || 0) + (sumGolden ? sumGolden.ranking.totalCostSec : 0) + (sumParts ? sumParts.ranking.totalCostSec : 0),
    reductionPct: Number(yearCfg.reductionPct) || 10, verifiedFixedYen: bank.fixedYen,
  });
  const pfCands = [
    ...sumProd.ranking.rows.map(r => candidateOf(r, { appId: 'product' })),
    ...(sumGolden ? sumGolden.ranking.rows.map(r => candidateOf(r, { appId: 'golden', targetSuspect: goldenSuspect })) : []),
    ...(sumParts ? sumParts.ranking.rows.map(r => candidateOf(r, { appId: 'parts' })) : []),
  ];
  const pfOpen = new Set((improvements || []).filter(c => c && ['plan', 'doing', 'measuring'].includes(c.status)).map(c => `product||${c.model}||${c.templateId || ''}||${c.stepKey}`));
  const pf = planPortfolio({ candidates: pfCands, remainingHours: gap.remainingHours, successRatePct: engine.successRatePct, openKeys: pfOpen });
  const pick = pf.picked[0] || null;
  if (pick && pick.appId === 'product') {
    const row = sumProd.ranking.rows.find(r => r.model === pick.model && (r.templateId || '') === pick.templateId && r.stepKey === pick.stepKey) || null;
    findings[`pick-${pick.key}`] = {
      type: 'pick', model: pick.model, stepKey: pick.stepKey, templateId: pick.templateId, templateName: pick.templateName, stepTitle: pick.stepTitle,
      yen: pick.saveYen, grade: pick.grade, expectedHours: Math.round(pick.expectedHours), median: row?.median || 0, target: row?.target || 0, cv: row?.cv ?? null,
      title: `🥇 今週の最優先: ${pick.model}${pick.templateName ? `〔${pick.templateName}〕` : ''} ${pick.stepTitle}`,
      detail: `選定理由: 信頼度${pick.grade}の候補で期待効果が最大（年${Math.round(pick.saveHours)}h＝¥${pick.saveYen.toLocaleString()}・期待値${Math.round(pick.expectedHours)}h）。まだ不明: 遅い原因は未特定・目標時間が現場で妥当かは未確認。次の行動: 担当と期限を決めてカルテ化 → まず現場観察を1回。`,
      hint: goalMethodHint({ stepTitle: pick.stepTitle, cv: row?.cv }),
    };
  }
  // 🔁 定着崩れ(broken)は「要再計画」として催促に出す (Phase 3: 崩れっぱなしを放置しない)
  (improvements || []).forEach(c => {
    if (!c || c.status !== 'effective' || c.verifiedStage !== 'broken') return;
    findings[`replan-${c.id}`] = {
      type: 'stall', model: c.model || '', stepKey: c.stepKey || '', yen: 0,
      title: `🔁 要再計画: 「${c.model || ''}${c.templateName ? `〔${c.templateName}〕` : ''} ${c.stepTitle || ''}」の定着が崩れています`,
      detail: '30日確認で崩れが確定し、貯金箱の「確定」から外れています。対策をやり直して再度定着確認するか、効果なしで閉じてください。',
    };
  });
  // 🩺 データ品質の注意(捏造しないための正直な注記)
  const notices = [];
  const annualInputCount = Object.values(annualUnitsByModel || {}).filter(v => Number(v) > 0).length;
  if (annualInputCount === 0) notices.push('年間生産台数が未登録(0型式)のため金額は実測ペース推定です。経営分析タブで登録すると精度が上がります。');
  if (goldenSuspect) notices.push(`最終検査は実績が目標を${Math.round(sumGolden.excessRatio * 100)}%超過(目標未較正の疑い)のため、在庫金額は参考値・発見カードからは除外しています。`);
  if (golden == null) notices.push('最終検査のデータが読めなかったため、今回は製品のみで集計しています。');
  const stallN = Object.values(findings).filter(f => f.type === 'stall').length;
  return {
    fy: { key: fy.key, label: fy.label }, charge,
    goal: {
      moneyTargetYen: moneyTarget,
      fixedYen: bank.fixedYen, provisionalYen: bank.provisionalYen, runningYen: bank.runningYen, stockYen: bank.stockYen,
      byApp: {
        product: { fixedYen: bank.fixedProdYen, provisionalYen: bank.provisionalProdYen, stockYen: bank.stockProdYen },
        golden: { fixedYen: bank.fixedGoldenYen, provisionalYen: bank.provisionalGoldenYen, stockYen: bank.stockGoldenYen },
        parts: { fixedYen: 0, provisionalYen: 0, stockYen: bank.stockPartsYen },
      },
      remainYen: Math.max(0, moneyTarget - bank.fixedYen),
      elapsedPct: Math.max(0, Math.min(100, Math.round((nowMs - fy.startMs) / (fy.endMs - fy.startMs) * 100))),
    },
    findings, notices,
    // 🧮 逆算サマリ(週次凍結): 必要削減→残り→必要計画在庫→在庫の充足。golden側の表示にも使う。
    gap: {
      requiredHours: Math.round(gap.requiredHours), fixedHours: Math.round(gap.fixedHours), remainingHours: Math.round(gap.remainingHours),
      pipelineRequiredHours: Math.round(pf.pipelineRequiredHours), usableHours: Math.round(pf.totalUsableHours),
      sufficient: pf.sufficient, shortfallHours: Math.round(pf.shortfallHours), needsObservationCount: pf.needsObservation.length,
      successRatePct: Math.round(pf.successRatePct),
    },
    counts: { total: Object.keys(findings).length, stall: stallN },
  };
};

// 📬 P136 週次ブリーフの生成(部品版)。組み立て(buildWeeklyBrief)は製品と1文字同じ。
//   ⚠ブリーフは3アプリ共有の棚(goal-shared-v1/weekly_briefs/週の月曜)に1枚だけ。製品が作る物と同じ中身になるよう、
//     部品では「製品」の枠に **製品のロット・設定・カルテ** を読み、部品の自分のロットを parts の枠に入れる。
//   ⚠書き込み・プッシュをするので、部品の設定 weeklyBrief.enabled が true の時だけ動く(既定 OFF)。
//   ⚠製品のロットを全件ページングで読むので読み取りは重い(週1回・1端末だけ)。
const WEEKLY_BRIEF_PUSH_OF = (contactSettings) => {
  const p = (contactSettings && contactSettings.push) || {};
  return { vapidKey: String(p.vapidKey || '').trim(), workerUrl: String(p.workerUrl || '').trim() };
};

const generateWeeklyBrief = async (db, { lots, settings: partsSettings, contactSettings = null, currentUserName = '', force = false, push = false, pushTokens = [] }) => {
  const nowMs = Date.now();
  const wk = goalWeekKey(nowMs);
  const claim = `${currentUserName || 'x'}-${Math.random().toString(36).slice(2, 10)}`;
  const ex = await DATA(db).getOne(GOAL_SHARED_NS, 'weekly_briefs', wk);
  if (!force) {
    if (ex && ex.goal) return { ok: false, reason: 'exists' };
    await DATA(db).save(GOAL_SHARED_NS, 'weekly_briefs', wk, { weekKey: wk, building: claim, createdAt: nowMs });
    const chk = (await DATA(db).getOne(GOAL_SHARED_NS, 'weekly_briefs', wk)) || {};
    if (chk.building !== claim) return { ok: false, reason: 'lost-claim' };
  }
  const goalCfg = (await DATA(db).getOne(GOAL_SHARED_NS, 'settings', 'config')) || {};
  const engine = goalEngineOf(goalCfg);
  if (!force && !engine.briefEnabled) return { ok: false, reason: 'disabled' };
  const fy = fiscalYearOf(nowMs, Number(goalCfg.fiscalStartMonth) || 12);
  // 製品の設定・カルテ・テンプレ(製品が作る時と同じ入力にする)
  const [settings, improvements, templates] = await Promise.all([
    DATA(db).getOne(DATA_NS.product, 'settings', 'config').then(s => s || {}),
    DATA(db).getAll(DATA_NS.product, 'improvements', { map: ROW_DATA_WINS }).catch(() => []),
    DATA(db).getAll(DATA_NS.product, 'templates', { map: ROW_DATA_WINS }).catch(() => null),
  ]);
  const yearCfg = { ...GOAL_DEFAULT_YEAR, chargePerHour: Number(settings?.laborCostPerHour) || GOAL_DEFAULT_YEAR.chargePerHour, ...((goalCfg.years || {})[fy.key] || {}) };
  let golden = null;
  try {
    const [gs, gl, gi] = await Promise.all([
      DATA(db).getOne(DATA_NS.final, 'settings', 'config'),
      DATA(db).getAll(DATA_NS.final, 'lots', { map: ROW_DATA_WINS }),
      DATA(db).getAll(DATA_NS.final, 'improvements', { map: ROW_DATA_WINS }),
    ]);
    golden = { settings: gs || {}, lots: gl, improvements: gi };
  } catch { /* 最終が読めなくても作る */ }
  const parts = { settings: partsSettings || {}, lots: lots || [] };
  const annualUnitsByModel = (settings?.annualProduction && settings.annualProduction[fy.key]) || {};
  const r = await fetchAllPaged(async ({ cursor, pageSize }) => {
    const page = await DATA(db).getPage(DATA_NS.product, 'lots',
      { orderBy: [['createdAt', 'desc']], ...(cursor ? { after: cursor } : {}), limit: pageSize },
      { map: ROW_DATA_WINS });
    return { items: page.rows, nextCursor: page.cursor };
  });
  const brief = buildWeeklyBrief({ nowMs, fy, yearCfg, lots: r.items, settings, improvements, golden, parts, annualUnitsByModel, templates, engine });
  // ⚠merge では findings の旧キーが残る(部品の窓口に項目名指しの保存が無い)。前の findings の消えたキーを名指しで消す。
  const staleFindings = {};
  Object.keys((ex && ex.findings) || {}).forEach(k => { if (!(k in brief.findings)) staleFindings[k] = DATA_DELETE; });
  await DATA(db).save(GOAL_SHARED_NS, 'weekly_briefs', wk,
    { weekKey: wk, createdAt: nowMs, createdBy: currentUserName || '', building: DATA_DELETE, ...brief, findings: { ...staleFindings, ...brief.findings } });
  if (push && !engine.pushEnabled) {
    try { await DATA(db).save(GOAL_SHARED_NS, 'weekly_briefs', wk, { push: { sentAt: null, reason: '設定でプッシュOFF' } }); } catch { /* noop */ }
  } else if (push) {
    try {
      const cfg = WEEKLY_BRIEF_PUSH_OF(contactSettings);
      const targets = (pushTokens || []).filter(t => t && t.token && t.enabled !== false && t.admin === true);
      if ((IS_ONPREM_BUILD ? onpremPushReady(cfg) : (cfg.vapidKey && cfg.workerUrl)) && targets.length) {   // 🏢 2026-10-30 社内版も通知を送る(決定 D4・送り先は設定の Worker URL)・2026-10-31 方式(pushMode)で分ける
        const man = (n) => `${Math.round(n / 10000)}万`;
        await (IS_ONPREM_BUILD ? onpremSendPush : sendPushViaWorker)(cfg.workerUrl, {
          tokens: [...new Set(targets.map(t => t.token))],
          title: `🎯 今週の工場: 目標まであと ¥${man(brief.goal.remainYen)}`,
          body: `発見 ${brief.counts.total}件(うち催促 ${brief.counts.stall}件)。製品検査の 分析 → 🎯年間目標 で確認`,
          link: undefined, tag: `weekly-brief-${wk}`,
        });
        await DATA(db).save(GOAL_SHARED_NS, 'weekly_briefs', wk, { push: { sentAt: Date.now(), to: targets.length } });
      } else {
        await DATA(db).save(GOAL_SHARED_NS, 'weekly_briefs', wk, { push: { sentAt: null, reason: !cfg.workerUrl ? 'push未設定' : '管理者端末の登録なし' } });
      }
    } catch (e) { console.warn('週次ブリーフのプッシュに失敗(ブリーフ自体は作成済み)', e); }
  }
  return { ok: true, weekKey: wk };
};

export { generateWeeklyBrief };
