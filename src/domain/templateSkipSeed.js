// ============================================================================
// 🌱 社内システムの抜取情報(初期状態)の取り込み口(2026-12-15・純関数だけ)
// ----------------------------------------------------------------------------
//  1行 = 1品目コード: { itemCode, policy: 'allow'|'never'|null, carryStreak: 0..999|null, sourceRef }
//  🚨 元のファイル・列・「許可/全数」の値の読み方は **未確定**(清水さんが後で渡す)。推測で埋めない。
//     SEED_COLUMN_MAP / SEED_POLICY_VALUES が1つでも null の間、readSeedRows は「列が未確定です」と言って止まる。
//  🚨 人が決めた設定は上書きしない(conflicts に出すだけ)。社内の「許可」は allowItem に入れるが、全体の enabled は触らない(OFFのまま)。
//  🚨 品目コードは trim だけの完全一致(枝番まで)。アプリに無い品目は黙って捨てず unmatched に出す。
//  ⚠ 時計は at で受け取る。React/firebase を import しない。
// ============================================================================
import { normalizeTemplateSkipCfg, itemCodeOf, itemSkipRows } from './templateSkip.js';

const isObj = (v) => !!v && typeof v === 'object';

/** 列の対応表。null = 未確定(決まるまで取り込みは止まる)。⚠ 列名を推測で入れない。 */
export const SEED_COLUMN_MAP = Object.freeze({ itemCode: null, policy: null, carryStreak: null });
/** 「許可」「絶対全数」を表すファイル上の値。null = 未確定。 */
export const SEED_POLICY_VALUES = Object.freeze({ allow: null, never: null });

/** 列が決まっているか。 */
export const seedColumnsStatus = (map = SEED_COLUMN_MAP, values = SEED_POLICY_VALUES) => {
  const missing = [
    ...Object.entries(map || {}).filter(([, v]) => v == null || String(v).trim() === '').map(([k]) => `列:${k}`),
    ...Object.entries(values || {}).filter(([, v]) => v == null || String(v).trim() === '').map(([k]) => `値:${k}`),
  ];
  for (const k of ['itemCode', 'policy', 'carryStreak']) if (!(map && k in map)) missing.push(`列:${k}`);
  return { ready: missing.length === 0, missing };
};

/**
 * ファイルの生の行(列名→値)を入力の形へ直す。列が未確定なら **何も読まずに止まる**。
 * @returns {{ ok:false, reason:'columns-unconfirmed', message, missing }|{ ok:true, rows }}
 */
export const readSeedRows = (rawRows, map = SEED_COLUMN_MAP, values = SEED_POLICY_VALUES) => {
  const st = seedColumnsStatus(map, values);
  if (!st.ready) return { ok: false, reason: 'columns-unconfirmed', message: '列が未確定です（元のファイルと列が決まるまで取り込みは止まっています）', missing: st.missing };
  const rows = (Array.isArray(rawRows) ? rawRows : []).map((r, i) => {
    const o = isObj(r) ? r : {};
    const pv = o[map.policy];
    const policy = pv == null || String(pv).trim() === '' ? null : (String(pv).trim() === String(values.allow).trim() ? 'allow' : String(pv).trim() === String(values.never).trim() ? 'never' : `?${String(pv)}`);
    const cv = o[map.carryStreak];
    const carryStreak = cv == null || String(cv).trim() === '' ? null : Number(cv);
    return { itemCode: o[map.itemCode], policy, carryStreak, sourceRef: `行${i + 1}` };
  });
  return { ok: true, rows };
};

const humanDecided = (cfg, item) => {
  const hist = cfg.history || [];
  const byHuman = hist.some((h) => isObj(h) && h.target === item && h.by !== 'import' && /品目の許可の変更/.test(String(h.action || '')));
  const fromImport = hist.some((h) => isObj(h) && h.target === item && h.by === 'import' && h.action === 'seed');
  const hasValue = cfg.allowItem[item] === true || cfg.neverItem[item] === true;
  return byHuman || (hasValue && !fromImport);
};

/**
 * 取り込みの計画(書かない)。
 * @returns {{ updates, unmatched, invalid, conflicts, counts:{ total, updates, unmatched, invalid, conflicts }, balanced:boolean }}
 *   total = updates + unmatched + invalid + conflicts でなければ balanced=false(呼ぶ側は止める)。
 */
export const planTemplateSkipSeed = ({ rows = [], knownItems = [], cfg = null, at = null } = {}) => {
  const c = normalizeTemplateSkipCfg(cfg);
  const known = new Set((Array.isArray(knownItems) ? knownItems : knownItems instanceof Set ? [...knownItems] : []).map(itemCodeOf));
  const list = Array.isArray(rows) ? rows : [];
  const updates = [], unmatched = [], invalid = [], conflicts = [];
  const seen = new Set();
  list.forEach((r, i) => {
    const o = isObj(r) ? r : {};
    const item = itemCodeOf(o.itemCode);
    const ref = o.sourceRef != null ? String(o.sourceRef) : `行${i + 1}`;
    const bad = (why) => invalid.push({ itemCode: item, sourceRef: ref, why });
    if (item === '') return bad('品目コードが空');
    if (seen.has(item)) return bad('同じ品目コードが2行以上ある');
    seen.add(item);
    const policy = o.policy == null ? null : o.policy;
    if (policy !== null && policy !== 'allow' && policy !== 'never') return bad('許可/絶対全数の値が決まった値でない');
    const cs = o.carryStreak;
    if (cs !== null && cs !== undefined && !(Number.isInteger(cs) && cs >= 0 && cs <= 999)) return bad('連続実績が 0〜999 の整数でない');
    const carryStreak = cs === undefined ? null : cs;
    if (policy === null && carryStreak === null) return bad('許可も連続実績も分からない行');
    if (!known.has(item)) return void unmatched.push({ itemCode: item, sourceRef: ref });
    if (humanDecided(c, item)) return void conflicts.push({ itemCode: item, sourceRef: ref, existing: c.neverItem[item] === true ? 'never' : c.allowItem[item] === true ? 'allow' : 'full', incoming: policy });
    updates.push({ itemCode: item, policy, carryStreak, sourceRef: ref, importedAt: at });
  });
  const counts = { total: list.length, updates: updates.length, unmatched: unmatched.length, invalid: invalid.length, conflicts: conflicts.length };
  return { updates, unmatched, invalid, conflicts, counts, balanced: counts.total === counts.updates + counts.unmatched + counts.invalid + counts.conflicts };
};

/**
 * 計画を設定へ当てる(確定を押した後)。⚠ enabled は触らない(OFF のまま・ON は清水さんが押す)。
 * never → neverItem(全数側)。allow → allowItem。history に { by:'import', action:'seed', target:品目, detail } を積む。
 */
export const applyTemplateSkipSeed = (cfg, plan, { at = null } = {}) => {
  const c = normalizeTemplateSkipCfg(cfg);
  if (!plan || plan.balanced !== true) throw new Error('取り込みの数が合いません(足し算が合わない)ので止めました');
  const allowItem = { ...c.allowItem }, neverItem = { ...c.neverItem }, seedByItem = { ...c.seedByItem };
  const entries = [];
  for (const u of plan.updates) {
    if (u.policy === 'never') { delete allowItem[u.itemCode]; neverItem[u.itemCode] = true; }
    else if (u.policy === 'allow') { delete neverItem[u.itemCode]; allowItem[u.itemCode] = true; }
    seedByItem[u.itemCode] = { policy: u.policy, carryStreak: u.carryStreak, importedAt: at, sourceRef: u.sourceRef };
    entries.push({ t: at, by: 'import', action: 'seed', target: u.itemCode, detail: `policy=${u.policy == null ? '—' : u.policy} carry=${u.carryStreak == null ? '—' : u.carryStreak} ${u.sourceRef}` });
  }
  return { ...c, allowItem, neverItem, seedByItem, history: [...entries.reverse(), ...c.history].slice(0, 200) };
};

/**
 * 取り込み前→後で「いま新規が来たら」の判定が変わった品目の一覧(確定の後の確かめ用)。
 * ⚠ 全体が OFF の間は reason が 'off' のままなので、変わりを見る時は enabled を立てた写しで比べる(本物の設定は触らない)。
 */
export const seedJudgmentChanges = ({ lots = [], before = null, after = null } = {}) => {
  const on = (cfg) => ({ ...normalizeTemplateSkipCfg(cfg), enabled: true });
  const b = new Map(itemSkipRows({ lots, cfg: on(before) }).map((r) => [r.item, r]));
  return itemSkipRows({ lots, cfg: on(after) })
    .filter((r) => { const o = b.get(r.item); return !o || o.judge.reason !== r.judge.reason || o.judge.skip !== r.judge.skip; })
    .map((r) => ({ item: r.item, before: b.get(r.item)?.judge.reason ?? null, after: r.judge.reason }));
};
