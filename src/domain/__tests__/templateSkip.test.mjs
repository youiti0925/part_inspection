// 🧾 型式×テンプレ単位の抜取／スキップ(templateSkip.js)の見張り。2026-09-06。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  templateSkipKey, normalizeTemplateSkipCfg, conditionsFor, lotHadNg, isTemplateSkippedLot, streakOf,
  judgeTemplateSkip, judgeBatch, resolveSkipRule, streakOfItem, buildTemplateSkippedTasks, templateSkipRows, templateSkipSummary, TEMPLATE_SKIP_DEFAULT,
} from '../templateSkip.js';

const DAY = 86400000;
const T0 = Date.UTC(2026, 8, 1);
const lot = (i, { model = 'SS-100', templateId = 'T1', ng = false, skip = false, done = true, qty = 2, sec = 600 } = {}) => {
  const tasks = {};
  for (let u = 0; u < qty; u++) tasks[`s1-${u}`] = skip
    ? { status: 'skipped', samplingSkipped: true, templateSkipped: true, duration: 0 }
    : { status: ng && u === 0 ? 'ng' : 'completed', duration: sec };
  return { id: `L${i}`, model, templateId, quantity: qty, status: done ? 'completed' : 'waiting', completedAt: done ? T0 + i * DAY : null, createdAt: T0 + i * DAY, tasks, ...(skip ? { templateSkip: { skip: true } } : {}) };
};
const cfgOn = (extra = {}) => ({ enabled: true, allow: { [templateSkipKey('SS-100', 'T1')]: true }, default: { qualifyLots: 3, lotSkipEvery: 4 }, ...extra });

test('T1 鍵は 型式::テンプレ。設定は壊れた値を既定へ戻す', () => {
  assert.equal(templateSkipKey(' SS-100 ', 'T1'), 'SS-100::T1');
  const c = normalizeTemplateSkipCfg({ enabled: 'yes', default: { qualifyLots: 0, lotSkipEvery: 1 } });
  assert.equal(c.enabled, false, '文字の enabled を true にしている');
  assert.deepEqual(c.default, { qualifyLots: TEMPLATE_SKIP_DEFAULT.default.qualifyLots, lotSkipEvery: TEMPLATE_SKIP_DEFAULT.default.lotSkipEvery });
  assert.deepEqual(conditionsFor({ byKey: { 'A::B': { qualifyLots: 7 } } }, 'A::B'), { qualifyLots: 7, lotSkipEvery: 4 }, '組ごとの上書きが効かない');
});

test('T2 欠点(NG)の読み方はタスクの status と ngCount。スキップしたロットは templateSkip.skip で見分ける', () => {
  assert.equal(lotHadNg(lot(1)), false);
  assert.equal(lotHadNg(lot(1, { ng: true })), true);
  assert.equal(lotHadNg({ tasks: {}, ngCount: 2 }), true);
  assert.equal(isTemplateSkippedLot(lot(1, { skip: true })), true);
  assert.equal(isTemplateSkippedLot(lot(1)), false);
});

test('T3 連続無欠点は新しい順に数え、NG で切れる。スキップで流したロットは数えも切りもしない', () => {
  const lots = [lot(1), lot(2), lot(3, { ng: true }), lot(4), lot(5), lot(6, { skip: true })];
  const st = streakOf(lots, 'SS-100::T1');
  assert.equal(st.streak, 2, 'NG(3)より後の 4,5 の2本のはず');
  assert.equal(st.sinceFull, 1, '直近の検査ロットより後にスキップが1本');
  assert.equal(st.inspected, 5);
  assert.equal(st.lastNgAt, T0 + 3 * DAY);
  assert.equal(streakOf(lots, 'XX::T1').streak, 0, '別の組を混ぜている');
});

test('T4 判定: 停止中／絶対に減らさない／許可なし／条件不足 は全数。そろえばスキップ。Nロットに1回は全数', () => {
  const lots = [lot(1), lot(2), lot(3), lot(4)];
  const key = 'SS-100::T1';
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots, cfg: { enabled: false, allow: { [key]: true } } }).reason, 'off');
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots, cfg: cfgOn({ never: { [key]: true } }) }).reason, 'never');
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots, cfg: cfgOn({ allow: {} }) }).reason, 'not-allowed');
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: [lot(1), lot(2)], cfg: cfgOn() }).reason, 'not-enough');
  const j = judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots, cfg: cfgOn() });
  assert.equal(j.reason, 'skip'); assert.equal(j.skip, true); assert.equal(j.streak, 4); assert.equal(j.need, 3);
  // 3本スキップで流した後(4ロットに1回)は全数の番
  const withSkips = [...lots, lot(5, { skip: true }), lot(6, { skip: true }), lot(7, { skip: true, done: false })];
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: withSkips, cfg: cfgOn() }).reason, 'every-nth');
  // NG が出たら次から全数(連続が切れる)
  const afterNg = [...lots, lot(5, { ng: true })];
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: afterNg, cfg: cfgOn() }).reason, 'not-enough');
});

test('T5 スキップのロットの tasks は全工程 skipped(システム)。lotOnce は lot 鍵1つ。工程0件なら {}', () => {
  const tasks = buildTemplateSkippedTasks([{ id: 'a' }, { id: 'b', lotOnce: true }], 3, { at: 123 });
  assert.deepEqual(Object.keys(tasks).sort(), ['a-0', 'a-1', 'a-2', 'b-lot-0']);
  assert.equal(tasks['a-0'].status, 'skipped');
  assert.equal(tasks['a-0'].samplingSkipped, true, '時間の物差しから外す印が無い');
  assert.equal(tasks['a-0'].templateSkipped, true);
  assert.equal(tasks['a-0'].workerName, 'システム(抜取判定)');
  assert.equal(tasks['a-0'].skipAt, 123);
  assert.deepEqual(buildTemplateSkippedTasks([], 2), {});
});

test('T6 一覧と合計: 数字は実測の分だけ。月の見込み = 1ロットの平均分 × 月のロット数 × (N-1)/N', () => {
  const now = T0 + 10 * DAY;
  const lots = [lot(1, { sec: 600 }), lot(2, { sec: 600 }), lot(3, { sec: 600 }), lot(4, { sec: 600 }), lot(9, { model: 'ZZ-1', sec: 300 })];
  const rows = templateSkipRows({ lots, cfg: cfgOn(), nowMs: now, months: 3 });
  const r = rows.find((x) => x.key === 'SS-100::T1');
  assert.equal(r.completed, 4);
  assert.equal(r.avgMinPerLot, 20, '2台×600秒=1200秒=20分のはず');
  assert.equal(r.lotsPerMonth, 4 / 3);
  assert.ok(Math.abs(r.minPerMonth - 20 * (4 / 3) * 0.75) < 1e-9, '月の見込みの式が違う');
  assert.equal(r.judge.reason, 'skip');
  const sm = templateSkipSummary(rows);
  assert.equal(sm.combos, 2); assert.equal(sm.allowed, 1);
  assert.ok(sm.minPerMonthAllowed > 0 && sm.minPerMonthIfAll >= sm.minPerMonthAllowed);
});

// ───────── 2026-12-15 品目コード単位(テンプレをまたいで数える) ─────────
const itemCfg = (extra = {}) => ({ enabled: true, allowItem: { 'SS-100': true }, default: { qualifyLots: 3, lotSkipEvery: 4 }, ...extra });
const withTask = (l, t) => ({ ...l, tasks: { 's1-0': { duration: 600, ...t } } });

test('T7 手直しした欠点(rework-done・reworking・reworks・不具合登録)も欠点と数える', () => {
  assert.equal(lotHadNg(withTask(lot(1), { status: 'rework-done' })), true, 'rework-done を欠点なしと数えている');
  assert.equal(lotHadNg(withTask(lot(1), { status: 'reworking' })), true);
  assert.equal(lotHadNg(withTask(lot(1), { status: 'completed', reworks: [{ at: 1 }] })), true);
  assert.equal(lotHadNg({ ...lot(1), interruptions: [{ type: 'defect' }] }), true, '不具合登録(Q2)を数えていない');
  assert.equal(lotHadNg({ ...lot(1), interruptions: [{ type: 'break' }] }), false);
  assert.equal(lotHadNg(withTask(lot(1), { status: 'completed', reworks: [] })), false);
});

test('T8 品目単位はテンプレをまたいで数え、別テンプレの欠点で切れる', () => {
  const lots = [lot(1, { templateId: 'T1' }), lot(2, { templateId: 'T2' }), lot(3, { templateId: 'T3' })];
  const j = judgeTemplateSkip({ model: 'SS-100', templateId: 'T9', lots, cfg: itemCfg() });
  assert.equal(j.unit, 'item'); assert.equal(j.streak, 3); assert.equal(j.skip, true);
  const cut = [lot(1, { templateId: 'T1' }), lot(2, { templateId: 'T2', ng: true }), lot(3, { templateId: 'T3' })];
  const j2 = judgeTemplateSkip({ model: 'SS-100', templateId: 'T9', lots: cut, cfg: itemCfg() });
  assert.equal(j2.streak, 1, '別テンプレの欠点で切れていない'); assert.equal(j2.reason, 'not-enough');
});

test('T9 never は品目でもテンプレでも勝つ(allow の後ろに回さない)', () => {
  const lots = [lot(1), lot(2), lot(3), lot(4)];
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots, cfg: itemCfg({ neverItem: { 'SS-100': true } }) }).reason, 'never');
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots, cfg: itemCfg({ never: { 'SS-100::T1': true } }) }).reason, 'never');
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots, cfg: cfgOn({ neverItem: { 'SS-100': true } }) }).reason, 'never', 'テンプレの allow が品目の never に勝っている');
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots, cfg: itemCfg({ never: { 'SS-100::T1': true }, allow: { 'SS-100::T1': true } }) }).reason, 'never');
});

test('T10 テンプレの上書き(allow 品目::テンプレ)は品目より先・条件は byKey', () => {
  const r = resolveSkipRule(itemCfg({ allow: { 'SS-100::T1': true }, byKey: { 'SS-100::T1': { qualifyLots: 2 } }, byItem: { 'SS-100': { qualifyLots: 9 } } }), 'SS-100', 'T1');
  assert.equal(r.unit, 'template'); assert.equal(r.cond.qualifyLots, 2);
  const r2 = resolveSkipRule(itemCfg({ byItem: { 'SS-100': { qualifyLots: 9 } } }), 'SS-100', 'T2');
  assert.equal(r2.unit, 'item'); assert.equal(r2.cond.qualifyLots, 9, '品目の条件(byItem)が効かない');
});

test('T11 品目コードが空なら全数(no-item)', () => {
  const j = judgeTemplateSkip({ model: '  ', templateId: 'T1', lots: [lot(1), lot(2), lot(3)], cfg: itemCfg({ allowItem: { '': true }, allow: { '::T1': true } }) });
  assert.equal(j.reason, 'no-item'); assert.equal(j.skip, false);
});

test('T12 品目コードは枝番まで完全一致(RWE-160L と RWE-160L,J を混ぜない)', () => {
  const lots = [lot(1, { model: 'RWE-160L,J' }), lot(2, { model: 'RWE-160L,J' }), lot(3, { model: 'RWE-160L,J' })];
  assert.equal(streakOfItem(lots, 'RWE-160L').streak, 0, '枝番違いを同じ品目と数えている');
  assert.equal(streakOfItem(lots, 'RWE-160L,J').streak, 3);
  const j = judgeTemplateSkip({ model: 'RWE-160L', templateId: 'T1', lots, cfg: { enabled: true, allowItem: { 'RWE-160L': true }, default: { qualifyLots: 3, lotSkipEvery: 4 } } });
  assert.equal(j.reason, 'not-enough');
});

test('T-M1 移行: 今の allow(SS-100::T1) の設定は新しい判定でも全く同じ reason を返す', () => {
  const lots = [lot(1), lot(2), lot(3), lot(4)];
  const key = 'SS-100::T1';
  const cases = [
    [{ enabled: false, allow: { [key]: true } }, lots, 'off'],
    [cfgOn({ never: { [key]: true } }), lots, 'never'],
    [cfgOn({ allow: {} }), lots, 'not-allowed'],
    [cfgOn(), [lot(1), lot(2)], 'not-enough'],
    [cfgOn(), lots, 'skip'],
    [cfgOn(), [...lots, lot(5, { skip: true }), lot(6, { skip: true }), lot(7, { skip: true, done: false })], 'every-nth'],
  ];
  for (const [cfg, ls, want] of cases) {
    const j = judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: ls, cfg });
    assert.equal(j.reason, want); if (want !== 'off' && want !== 'not-allowed') assert.equal(j.unit === 'template' || want === 'never', true);
  }
});

test('T15 初期状態の繰り越し: アプリに欠点ありの完了ロットが無い間だけ連続に足す・欠点が出たら捨てる', () => {
  const cfg = itemCfg({ seedByItem: { 'SS-100': { policy: 'allow', carryStreak: 2 } } });
  const j = judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: [lot(1)], cfg });
  assert.equal(j.streak, 3); assert.equal(j.skip, true);
  const j2 = judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: [lot(1, { ng: true }), lot(2)], cfg });
  assert.equal(j2.streak, 1, '欠点が出たのに繰り越しが残っている');
});

test('T13 一括判定: 同じ品目を10行入れても4本目は全数(同じ回のロットを数える)', () => {
  const past = [lot(1), lot(2), lot(3), lot(4)];
  const rows = Array.from({ length: 10 }, () => ({ model: 'SS-100', templateId: 'T1' }));
  const js = judgeBatch({ rows, lots: past, cfg: cfgOn() });
  assert.deepEqual(js.map((j) => j.reason), ['skip', 'skip', 'skip', 'every-nth', 'skip', 'skip', 'skip', 'every-nth', 'skip', 'skip']);
  // 画面の lots を渡して1行ずつ別々に判定する(旧)と、10行ともスキップになる=これが穴だった
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: past, cfg: cfgOn() }).skip, true);
});

test('T14 上書きは自分を数えない: 前回スキップの自分が sinceFull に入らない', () => {
  const self = lot(5, { skip: true, done: false });
  const past = [lot(1), lot(2), lot(3), lot(4), lot(6, { skip: true }), lot(7, { skip: true }), self];
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: past, cfg: cfgOn() }).reason, 'every-nth');
  assert.equal(judgeTemplateSkip({ model: 'SS-100', templateId: 'T1', lots: past, cfg: cfgOn(), excludeLotId: self.id }).reason, 'skip');
  const js = judgeBatch({ rows: [{ model: 'SS-100', templateId: 'T1', excludeLotId: self.id }], lots: past, cfg: cfgOn() });
  assert.equal(js[0].reason, 'skip', '一括判定が自分を数えている');
});

test('T16 品目の一覧: テンプレをまたいで数える・条件がそろった品目だけ月の見込みを出す・割合は (N-1)/N', async () => {
  const { itemSkipRows } = await import('../templateSkip.js');
  const now = T0 + 10 * DAY;
  const lots = [lot(1, { templateId: 'T1' }), lot(2, { templateId: 'T2' }), lot(3, { templateId: 'T3' }), lot(4, { model: 'ZZ-1' })];
  const rows = itemSkipRows({ lots, cfg: itemCfg(), nowMs: now, months: 3 });
  const a = rows.find((r) => r.item === 'SS-100');
  assert.equal(a.streak, 3); assert.equal(a.templateCount, 3); assert.equal(a.shareSkipped, 0.75); assert.equal(a.allowed, true);
  assert.ok(a.minPerMonth > 0, '条件がそろった品目に見込みが無い');
  const z = rows.find((r) => r.item === 'ZZ-1');
  assert.equal(z.minPerMonth, null, '条件の足りない品目に数字を作っている');
  assert.equal(z.allowed, false);
});
