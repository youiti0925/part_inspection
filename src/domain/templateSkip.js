// ============================================================================
// 🧾 型式×テンプレ単位の 抜取／スキップ（製品検査・部品検査）— 純関数だけ
// ----------------------------------------------------------------------------
// 清水さん(2026-09-06):
//   「製品検査にも抜取とスキップ機能を追加してほしくて、こっちは項目毎じゃなくて 型式テンプレ毎で、
//     その作業中に不具合の有無で判定していきたい。SS系の型式は実際いまスキップだから、工程に流れて
//     きてもすぐ流して検査リストから削除している。部品検査にもこの機能が要る。今後このアプリを使う
//     時にこの機能がアプリ上に無いと負荷計算ができないから、今のうちに準備をしたい」
//
// 形(最終検査の項目ごとの抜取と同じ考え・単位だけ 型式×テンプレ):
//   ・判定の単位 = 型式 × テンプレート(key = `${model}::${templateId}`)
//   ・許可(allow)を与えた組だけが対象。既定は「与えていない」= 全数。絶対に減らさない(never)は常に全数。
//   ・条件 = 同じ組の完了ロットを新しい順に見て、欠点(NG)なしが 連続 qualifyLots 以上(既定 5)。
//     欠点が1件でも出たロットで連続は切れる(= その作業中の不具合の有無で判定)。
//   ・減らし方 = ロットごとのスキップ。ただし lotSkipEvery ロットに1回は全数(既定 4)。
//   ・スキップと決めたロットは **消さない**。全工程を「システム(抜取判定)」の skipped で作り、
//     検査リストには『スキップ』の札で残す(押して完了にするだけ)。→ 負荷計算(操業シミュレーション)は
//     残り工程 0 として数える(isDoneTask が skipped を「もう時間は掛からない」側に置く)。
//
// ⚠⚠ ここで時計を読まない(nowMs を受け取る)。数字を作らない(実測の分だけ)。
// ⚠ React も firebase も import しない(node --test で回す)。
// ============================================================================

const isObj = (v) => !!v && typeof v === 'object';
const str = (v) => String(v == null ? '' : v).trim();
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const toMs = (v) => { if (v == null || v === '') return 0; if (typeof v === 'number') return Number.isFinite(v) ? v : 0; if (typeof v === 'string') { const n = Date.parse(v); return Number.isFinite(n) ? n : 0; } if (isObj(v) && typeof v.seconds === 'number') return v.seconds * 1000; if (isObj(v) && typeof v.toMillis === 'function') { try { return v.toMillis(); } catch { return 0; } } return 0; };

export const TEMPLATE_SKIP_DEFAULT = Object.freeze({
  enabled: false,
  default: Object.freeze({
    qualifyLots: 5,     // 連続無欠点ロット数(同じ 型式×テンプレ)
    lotSkipEvery: 4,    // N ロットに1回は全数
  }),
  allow: Object.freeze({}),   // { [key]: true }
  never: Object.freeze({}),   // { [key]: true }  絶対に減らさない
  byKey: Object.freeze({}),   // { [key]: { qualifyLots, lotSkipEvery } } 組ごとの上書き
  // ── 品目コード単位(2026-12-15・テンプレをまたいで数える)。上の allow/never/byKey は「テンプレの上書き」として読み続ける ──
  allowItem: Object.freeze({}),  // { [品目コード]: true }
  neverItem: Object.freeze({}),  // { [品目コード]: true }  絶対に全数
  byItem: Object.freeze({}),     // { [品目コード]: { qualifyLots, lotSkipEvery } }
  seedByItem: Object.freeze({}), // { [品目コード]: { policy, carryStreak, importedAt, sourceRef } } 社内システムから入れた初期状態
  history: Object.freeze([]), // [{ t, by, action, target, detail }] 新しい順
});

export const templateSkipKey = (model, templateId) => `${str(model)}::${str(templateId)}`;

/** 設定の正規化。⚠ 壊れた値は既定へ(黙って 0 にしない)。 */
export const normalizeTemplateSkipCfg = (raw) => {
  const r = isObj(raw) ? raw : {};
  const d = isObj(r.default) ? r.default : {};
  const q = Math.trunc(num(d.qualifyLots, TEMPLATE_SKIP_DEFAULT.default.qualifyLots));
  const e = Math.trunc(num(d.lotSkipEvery, TEMPLATE_SKIP_DEFAULT.default.lotSkipEvery));
  return {
    enabled: r.enabled === true,
    default: { qualifyLots: q >= 1 ? q : TEMPLATE_SKIP_DEFAULT.default.qualifyLots, lotSkipEvery: e >= 2 ? e : TEMPLATE_SKIP_DEFAULT.default.lotSkipEvery },
    allow: isObj(r.allow) ? { ...r.allow } : {},
    never: isObj(r.never) ? { ...r.never } : {},
    byKey: isObj(r.byKey) ? { ...r.byKey } : {},
    allowItem: isObj(r.allowItem) ? { ...r.allowItem } : {},
    neverItem: isObj(r.neverItem) ? { ...r.neverItem } : {},
    byItem: isObj(r.byItem) ? { ...r.byItem } : {},
    seedByItem: isObj(r.seedByItem) ? { ...r.seedByItem } : {},
    history: Array.isArray(r.history) ? [...r.history] : [],
  };
};

/** その組に効く条件(組ごとの上書き → 全体既定)。 */
export const conditionsFor = (cfg, key) => {
  const c = normalizeTemplateSkipCfg(cfg);
  const o = isObj(c.byKey[key]) ? c.byKey[key] : {};
  const q = Math.trunc(num(o.qualifyLots, c.default.qualifyLots));
  const e = Math.trunc(num(o.lotSkipEvery, c.default.lotSkipEvery));
  return { qualifyLots: q >= 1 ? q : c.default.qualifyLots, lotSkipEvery: e >= 2 ? e : c.default.lotSkipEvery };
};

/** 品目コード単位の条件(品目ごとの上書き → 全体既定)。 */
export const conditionsForItem = (cfg, item) => {
  const c = normalizeTemplateSkipCfg(cfg);
  const o = isObj(c.byItem[item]) ? c.byItem[item] : {};
  const q = Math.trunc(num(o.qualifyLots, c.default.qualifyLots));
  const e = Math.trunc(num(o.lotSkipEvery, c.default.lotSkipEvery));
  return { qualifyLots: q >= 1 ? q : c.default.qualifyLots, lotSkipEvery: e >= 2 ? e : c.default.lotSkipEvery };
};

/** 品目コードの整え方。⚠ trim だけ(完全一致・枝番まで)。記号を消す normCode は使わない(RWE-160L,J と RWE-160L を混ぜない)。 */
export const itemCodeOf = (v) => str(v);

/**
 * ロットに欠点が1件でも在るか(2026-12-15 広げた)。次のどれか1つでも在れば「欠点あり」:
 *   ・lot.ngCount > 0 ／ タスクの status が ng・reworking・rework-done ／ タスクの reworks が1件以上 ／ タスクの ngCount > 0
 *   ・lot.interruptions に type==='defect'(不具合登録)が在る(清水さん Q2 おすすめ=数える・全数が増える側=安全)
 * ⚠ 手直しした欠点を「欠点なし」と数えない(NG → reworking → rework-done と変わっても欠点は欠点)。
 */
const NG_STATUSES = new Set(['ng', 'reworking', 'rework-done']);
export const lotHadNg = (lot) => {
  if (!isObj(lot)) return false;
  if (num(lot.ngCount, 0) > 0) return true;
  if (Array.isArray(lot.interruptions) && lot.interruptions.some((x) => isObj(x) && x.type === 'defect')) return true;
  const tasks = isObj(lot.tasks) ? Object.values(lot.tasks) : [];
  return tasks.some((t) => isObj(t) && (NG_STATUSES.has(t.status) || num(t.ngCount, 0) > 0 || (Array.isArray(t.reworks) && t.reworks.length > 0)));
};

/** このロットは「抜取判定でスキップした」ロットか。 */
export const isTemplateSkippedLot = (lot) => !!(isObj(lot) && isObj(lot.templateSkip) && lot.templateSkip.skip === true);

const completedMs = (l) => toMs(l.completedAt) || toMs(l.updatedAt) || toMs(l.entryAt) || toMs(l.createdAt);
const isCompleted = (l) => isObj(l) && (l.status === 'completed' || l.location === 'completed');

/**
 * その組の実績。完了ロットを新しい順に並べて数える。
 *   streak      … 直近から続く「欠点なしで **検査した**」完了ロットの数(スキップしたロットは数えない・切りもしない)
 *   sinceFull   … 直近の「検査した」完了ロットより後に、スキップで流したロットが何本続いているか(未完了も含む)
 *   lastNgAt    … 直近の欠点があったロットの完了時刻(無ければ null)
 *   inspected   … 検査した完了ロットの数(全期間)
 */
const streakOfRows = (key, rows) => {
  const done = rows.filter(isCompleted).sort((a, b) => completedMs(b) - completedMs(a));
  let streak = 0, lastNgAt = null, inspected = 0, broken = false;
  for (const l of done) {
    if (isTemplateSkippedLot(l)) continue;               // 流しただけ。数えも切りもしない
    inspected += 1;
    if (lotHadNg(l)) { if (!broken) { broken = true; lastNgAt = completedMs(l) || null; } continue; }
    if (!broken) streak += 1;
  }
  // 直近の「検査した」ロットより新しい物のうち、スキップで流した本数(完了・未完了とも)
  const newest = rows.slice().sort((a, b) => (completedMs(b) || toMs(b.createdAt)) - (completedMs(a) || toMs(a.createdAt)));
  let sinceFull = 0;
  for (const l of newest) { if (isTemplateSkippedLot(l)) sinceFull += 1; else break; }
  return { key, streak, sinceFull, lastNgAt, inspected, completed: done.length, total: rows.length };
};

const excludeSet = (excludeLotId, excludeLotIds) => {
  const s = new Set(Array.isArray(excludeLotIds) ? excludeLotIds : []);
  if (excludeLotId != null) s.add(excludeLotId);
  return s;
};

export const streakOf = (lots, key, { excludeLotId = null, excludeLotIds = null } = {}) => {
  const ex = excludeSet(excludeLotId, excludeLotIds);
  const rows = (Array.isArray(lots) ? lots : [])
    .filter((l) => isObj(l) && !ex.has(l.id) && templateSkipKey(l.model, l.templateId) === key);
  return streakOfRows(key, rows);
};

/**
 * 品目コード単位の実績(2026-12-15)。同じ品目コードの **全テンプレ** の完了ロットを1つの列として数える
 * (どのテンプレで欠点が出ても連続は切れる)。品目コードの比べ方は trim だけの完全一致(枝番まで)。
 * carryStreak(社内システムからの繰り越し)は、アプリの記録に欠点ありの完了ロットがまだ1件も無い間だけ足す。
 */
export const streakOfItem = (lots, item, { excludeLotId = null, excludeLotIds = null, carryStreak = null } = {}) => {
  const code = itemCodeOf(item);
  const ex = excludeSet(excludeLotId, excludeLotIds);
  const rows = (Array.isArray(lots) ? lots : [])
    .filter((l) => isObj(l) && !ex.has(l.id) && code !== '' && itemCodeOf(l.model) === code);
  const st = streakOfRows(`item:${code}`, rows);
  const carry = Math.trunc(num(carryStreak, 0));
  const carried = carry > 0 && st.lastNgAt == null && !rows.some((l) => isCompleted(l) && !isTemplateSkippedLot(l) && lotHadNg(l));
  return { ...st, appStreak: st.streak, carried: carried ? carry : 0, streak: st.streak + (carried ? carry : 0) };
};

/**
 * どの規則で決めるか(2026-12-15)。上から見て最初に当たった物。
 *   1 enabled でない→全数(off) 2 品目が空→全数(no-item) 3 never(テンプレ鍵 or 品目)→全数(never・どちらの段でも勝つ)
 *   4 テンプレの上書き allow[品目::テンプレ] → 単位=テンプレ(今と同じ) 5 allowItem[品目] → 単位=品目 6 無し→全数(not-allowed)
 * @returns {{ unit:'template'|'item'|null, reason:string, key:string, item:string, cond:{qualifyLots,lotSkipEvery} }}
 */
export const resolveSkipRule = (cfg, item, templateId) => {
  const c = normalizeTemplateSkipCfg(cfg);
  const code = itemCodeOf(item);
  const key = templateSkipKey(code, templateId);
  const out = (unit, reason, cond) => ({ unit, reason, key, item: code, cond });
  if (!c.enabled) return out(null, 'off', conditionsFor(c, key));
  if (code === '') return out(null, 'no-item', conditionsFor(c, key));
  if (c.never[key] === true || c.neverItem[code] === true) return out(null, 'never', conditionsFor(c, key));
  if (c.allow[key] === true) return out('template', 'allowed', conditionsFor(c, key));
  if (c.allowItem[code] === true) return out('item', 'allowed', conditionsForItem(c, code));
  return out(null, 'not-allowed', conditionsFor(c, key));
};

/**
 * 新しいロット(model, templateId)を いま作るなら スキップしてよいか。
 * @returns {{ skip:boolean, reason:string, key, streak, need, every, sinceFull, allowed, never, enabled }}
 *   reason: 'off' | 'no-item' | 'never' | 'not-allowed' | 'not-enough' | 'every-nth' | 'skip'
 */
export const judgeTemplateSkip = ({ model, templateId, lots = [], cfg = null, excludeLotId = null, excludeLotIds = null } = {}) => {
  const c = normalizeTemplateSkipCfg(cfg);
  const rule = resolveSkipRule(c, model, templateId);
  const { key, item } = rule;
  const unit = rule.unit || 'template';
  const cond = rule.cond;
  const seed = isObj(c.seedByItem[item]) ? c.seedByItem[item] : null;
  const st = unit === 'item'
    ? streakOfItem(lots, item, { excludeLotId, excludeLotIds, carryStreak: seed ? seed.carryStreak : null })
    : streakOf(lots, key, { excludeLotId, excludeLotIds });
  const base = { key, item, unit, streak: st.streak, need: cond.qualifyLots, every: cond.lotSkipEvery, sinceFull: st.sinceFull, lastNgAt: st.lastNgAt,
    allowed: c.allow[key] === true || (item !== '' && c.allowItem[item] === true), never: c.never[key] === true || (item !== '' && c.neverItem[item] === true), enabled: c.enabled };
  if (rule.reason !== 'allowed') return { ...base, skip: false, reason: rule.reason };
  if (st.streak < cond.qualifyLots) return { ...base, skip: false, reason: 'not-enough' };
  if (st.sinceFull >= cond.lotSkipEvery - 1) return { ...base, skip: false, reason: 'every-nth' };
  return { ...base, skip: true, reason: 'skip' };
};

/** スキップのタスクを作る「人」の名前(消してよいタスクの見分けにも使う=templateSkipRevert.js)。 */
export const TEMPLATE_SKIP_WORKER = 'システム(抜取判定)';

/**
 * 複数行をまとめて登録する時の判定(2026-12-15・H2/H3 の直し)。
 * 行を順に判定し、判定したロットを **仮のロットとして足しながら** 次の行を判定する
 * (同じ回で作るロットは画面の lots に入っていない。足さないと同じ品目の10行が10行ともスキップになり得る)。
 * 上書きの行は excludeLotId(今あるロット)を数えから外し、その仮のロットで置き換える(自分を数えない・古いスキップを数えない)。
 * @param {{ rows: Array<{model, templateId, excludeLotId?}>, lots: Array, cfg: object }} o
 * @returns {Array<object>} rows と同じ並びの judgeTemplateSkip の答え
 */
export const judgeBatch = ({ rows = [], lots = [], cfg = null } = {}) => {
  const list = Array.isArray(rows) ? rows : [];
  let pool = Array.isArray(lots) ? lots.slice() : [];
  const n = list.length;
  return list.map((row, i) => {
    const r = isObj(row) ? row : {};
    const ex = r.excludeLotId != null ? r.excludeLotId : null;
    if (ex != null) pool = pool.filter((l) => !(isObj(l) && l.id === ex));
    const j = judgeTemplateSkip({ model: r.model, templateId: r.templateId, lots: pool, cfg });
    // 仮のロット: 最も新しい(createdAt を大きく)・未完了。スキップなら templateSkip.skip で「流した本数」に数える。
    pool.push({ id: `__batch-${i}`, model: r.model, templateId: r.templateId, status: 'waiting', createdAt: 8.64e15 - (n - i),
      ...(j.skip ? { templateSkip: { skip: true } } : {}) });
    return j;
  });
};

export const JUDGE_REASON_TEXT = Object.freeze({
  off: '機能が停止中（全数）',
  'no-item': '品目コードが空（全数）',
  never: '絶対に減らさない（全数）',
  'not-allowed': '許可していない（全数）',
  'not-enough': '連続無欠点ロット数がまだ足りない（全数）',
  'every-nth': 'N ロットに1回の全数の番',
  skip: 'スキップ（検査せず流す）',
});

/**
 * スキップと決めたロットの tasks。全工程を「システム(抜取判定)」の skipped で作る。
 * ⚠ 形は 型式別プロファイルの該当なし(profileSkipped)と同じ並びに、samplingSkipped/templateSkipped を足した物。
 *   samplingSkipped = 時間の物差し(isStatTask)から外す印。isDoneTask は skipped を「もう時間は掛からない」側に置く。
 * ⚠ 工程が0件なら {}(呼ぶ側は tasks の鍵ごと送らない・空マップは既存の記録を消す)。
 */
export const buildTemplateSkippedTasks = (steps, qty, { at = null } = {}) => {
  const tasks = {};
  const n = Math.max(1, Math.trunc(num(qty, 1)));
  const base = { status: 'skipped', samplingSkipped: true, templateSkipped: true, duration: 0, startTime: null, firstStartTime: null, endTime: null, skipAt: at, workerName: TEMPLATE_SKIP_WORKER };
  (Array.isArray(steps) ? steps : []).forEach((s) => {
    if (!isObj(s) || s.id == null) return;
    if (s.lotOnce) { tasks[`${s.id}-lot-0`] = { ...base }; return; }
    for (let u = 0; u < n; u += 1) tasks[`${s.id}-${u}`] = { ...base };
  });
  return tasks;
};

/** 実測の秒(1台×工程)。⚠ 按分・スキップ・該当なし・0秒は数えない(最終検査の skipSavingSim と同じ決まり)。 */
const realSec = (t) => {
  if (!isObj(t) || t.status === 'skipped' || t.samplingSkipped || t.profileSkipped || t.autoNa) return 0;
  if (t.split || t.avgSplit || t.groupMeasured) return 0;
  const d = num(t.duration, 0);
  return d > 0 ? d : 0;
};

/**
 * 組ごとの一覧(画面用)。数字は完了ロットの実測だけから。
 * @returns {Array<{ key, model, templateId, completed, inspected, streak, lastNgAt, avgMinPerLot, lotsPerMonth, minPerMonth, judge, allowed, never }>}
 */
export const templateSkipRows = ({ lots = [], cfg = null, nowMs = 0, months = 3 } = {}) => {
  const c = normalizeTemplateSkipCfg(cfg);
  const byKey = new Map();
  const from = nowMs > 0 && months > 0 ? nowMs - months * 30 * 86400000 : 0;
  (Array.isArray(lots) ? lots : []).forEach((l) => {
    if (!isObj(l)) return;
    const key = templateSkipKey(l.model, l.templateId);
    const e = byKey.get(key) || { key, model: str(l.model), templateId: str(l.templateId), completed: 0, measuredLots: 0, sec: 0, recentLots: 0, active: 0 };
    if (isCompleted(l)) {
      e.completed += 1;
      const ms = completedMs(l);
      if (from && ms >= from) e.recentLots += 1;
      let s = 0;
      Object.values(isObj(l.tasks) ? l.tasks : {}).forEach((t) => { s += realSec(t); });
      if (s > 0) { e.sec += s; e.measuredLots += 1; }
    } else e.active += 1;
    byKey.set(key, e);
  });
  return [...byKey.values()].map((e) => {
    // 2026-12-15: 効く規則は「品目の許可」も含めて決める(画面は ON/OFF に関わらず実績を見せるので enabled は立てて読む)
    const rule = resolveSkipRule({ ...c, enabled: true }, e.model, e.templateId);
    const stT = streakOf(lots, e.key);
    const st = rule.unit === 'item' ? streakOfItem(lots, e.model, { carryStreak: isObj(c.seedByItem[e.model]) ? c.seedByItem[e.model].carryStreak : null }) : stT;
    const avgMinPerLot = e.measuredLots > 0 ? e.sec / e.measuredLots / 60 : null;
    const lotsPerMonth = from ? e.recentLots / months : null;
    const cond = rule.unit === 'item' ? rule.cond : conditionsFor(c, e.key);
    // 見込み(月): 4ロットに1回は全数なので、流れるロットの (every-1)/every がスキップ
    const shareSkipped = (cond.lotSkipEvery - 1) / cond.lotSkipEvery;
    const minPerMonth = (avgMinPerLot != null && lotsPerMonth != null) ? avgMinPerLot * lotsPerMonth * shareSkipped : null;
    const judge = judgeTemplateSkip({ model: e.model, templateId: e.templateId, lots, cfg: c });
    return { ...e, unit: rule.unit, streak: st.streak, inspected: stT.inspected, lastNgAt: st.lastNgAt, sinceFull: st.sinceFull, avgMinPerLot, lotsPerMonth, minPerMonth, judge, allowed: rule.unit !== null, never: rule.reason === 'never', cond };
  }).sort((a, b) => (b.minPerMonth || 0) - (a.minPerMonth || 0) || b.completed - a.completed);
};

/**
 * 品目コードごとの一覧(画面用・2026-12-15)。テンプレをまたいで数える。数字は完了ロットの実測だけから。
 * 割合 = (lotSkipEvery-1)/lotSkipEvery(templateSkipRows と同じ式)。**条件を満たしている品目だけ** minPerMonth を出す。
 * @returns {Array<{ item, completed, inspected, streak, carried, lastNgAt, avgMinPerLot, lotsPerMonth, minPerMonth, shareSkipped, judge, allowed, never, cond, overrides:string[], seed }>}
 */
export const itemSkipRows = ({ lots = [], cfg = null, nowMs = 0, months = 3 } = {}) => {
  const c = normalizeTemplateSkipCfg(cfg);
  const from = nowMs > 0 && months > 0 ? nowMs - months * 30 * 86400000 : 0;
  const by = new Map();
  (Array.isArray(lots) ? lots : []).forEach((l) => {
    if (!isObj(l)) return;
    const item = itemCodeOf(l.model);
    if (item === '') return;
    const e = by.get(item) || { item, completed: 0, measuredLots: 0, sec: 0, recentLots: 0, active: 0, templates: new Set(), latestMs: 0, latestTemplateId: '' };
    const ms = completedMs(l) || toMs(l.createdAt);
    if (ms >= e.latestMs) { e.latestMs = ms; e.latestTemplateId = str(l.templateId); }
    e.templates.add(str(l.templateId));
    if (isCompleted(l)) {
      e.completed += 1;
      if (from && completedMs(l) >= from) e.recentLots += 1;
      let sec = 0;
      Object.values(isObj(l.tasks) ? l.tasks : {}).forEach((t) => { sec += realSec(t); });
      if (sec > 0) { e.sec += sec; e.measuredLots += 1; }
    } else e.active += 1;
    by.set(item, e);
  });
  const overrideKeys = [...Object.keys(c.allow), ...Object.keys(c.never)];
  return [...by.values()].map((e) => {
    const seed = isObj(c.seedByItem[e.item]) ? c.seedByItem[e.item] : null;
    const st = streakOfItem(lots, e.item, { carryStreak: seed ? seed.carryStreak : null });
    const cond = conditionsForItem(c, e.item);
    const avgMinPerLot = e.measuredLots > 0 ? e.sec / e.measuredLots / 60 : null;
    const lotsPerMonth = from ? e.recentLots / months : null;
    const shareSkipped = (cond.lotSkipEvery - 1) / cond.lotSkipEvery;
    const allowed = c.allowItem[e.item] === true;
    const never = c.neverItem[e.item] === true;
    const ready = st.streak >= cond.qualifyLots;
    const minPerMonth = (ready && avgMinPerLot != null && lotsPerMonth != null) ? avgMinPerLot * lotsPerMonth * shareSkipped : null;
    const judge = judgeTemplateSkip({ model: e.item, templateId: e.latestTemplateId, lots, cfg: c });
    const overrides = [...new Set(overrideKeys)].filter((k) => k.startsWith(`${e.item}::`));
    return { item: e.item, completed: e.completed, active: e.active, templateCount: e.templates.size, inspected: st.inspected, streak: st.streak, carried: st.carried, lastNgAt: st.lastNgAt,
      avgMinPerLot, lotsPerMonth, minPerMonth, shareSkipped, judge, allowed, never, cond, overrides, seed };
  }).sort((a, b) => (b.minPerMonth || 0) - (a.minPerMonth || 0) || b.completed - a.completed || a.item.localeCompare(b.item));
};

/** 直近の完了時刻(画面が「今」の代わりに使う基準。時計を読まず、データから決める=同じ入力なら同じ答え)。 */
export const latestCompletedMs = (lots) => (Array.isArray(lots) ? lots : []).reduce((a, l) => Math.max(a, isCompleted(l) ? completedMs(l) : 0), 0);

/** 一覧の合計(いまの許可で減る見込み・全部許可した時の見込み)。数字は行の足し算だけ。 */
export const templateSkipSummary = (rows) => {
  const list = Array.isArray(rows) ? rows : [];
  const sum = (f) => list.reduce((a, r) => a + (f(r) ? (r.minPerMonth || 0) : 0), 0);
  return {
    combos: list.length,
    allowed: list.filter((r) => r.allowed && !r.never).length,
    never: list.filter((r) => r.never).length,
    readyNow: list.filter((r) => r.judge.reason === 'skip' || r.judge.reason === 'every-nth').length,
    minPerMonthAllowed: sum((r) => r.allowed && !r.never && r.streak >= r.cond.qualifyLots),
    minPerMonthIfAll: sum((r) => !r.never && r.streak >= r.cond.qualifyLots),
    minPerMonthCeiling: sum((r) => !r.never),
  };
};
