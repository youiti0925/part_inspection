// 🌱 社内システムの抜取情報の取り込み口(templateSkipSeed.js)。2026-12-15。
import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_COLUMN_MAP, readSeedRows, seedColumnsStatus, planTemplateSkipSeed, applyTemplateSkipSeed } from '../templateSkipSeed.js';
import { judgeTemplateSkip } from '../templateSkip.js';

const known = ['SS-100', 'RWE-160L,J', 'AB-1', 'ZZ-9'];

test('S-1 列が未確定なら「列が未確定です」と言って止まる(何も読まない・推測しない)', () => {
  assert.equal(seedColumnsStatus().ready, false);
  assert.ok(Object.values(SEED_COLUMN_MAP).every((v) => v === null), '列の対応表が推測で埋まっている');
  const r = readSeedRows([{ 品目: 'SS-100', 許可: '1' }]);
  assert.equal(r.ok, false); assert.equal(r.reason, 'columns-unconfirmed'); assert.match(r.message, /列が未確定です/);
  assert.ok(r.missing.length >= 3);
});

test('S-2 アプリに無い品目は unmatched に出す(黙って捨てない・枝番違いも別の品目)', () => {
  const p = planTemplateSkipSeed({ rows: [{ itemCode: 'NOPE-1', policy: 'allow' }, { itemCode: 'RWE-160L', policy: 'allow' }, { itemCode: 'SS-100', policy: 'allow' }], knownItems: known, cfg: null, at: 1 });
  assert.deepEqual(p.unmatched.map((u) => u.itemCode), ['NOPE-1', 'RWE-160L']);
  assert.equal(p.updates.length, 1);
});

test('S-3 不正値は invalid(連続実績が整数でない・範囲外・許可の値・空・重複)', () => {
  const rows = [
    { itemCode: 'SS-100', policy: 'allow', carryStreak: 1.5 }, { itemCode: 'AB-1', policy: 'allow', carryStreak: 1000 },
    { itemCode: 'ZZ-9', policy: 'maybe' }, { itemCode: '  ', policy: 'allow' }, { itemCode: 'RWE-160L,J', policy: null, carryStreak: null },
    { itemCode: 'SS-100', policy: 'never' },
  ];
  const p = planTemplateSkipSeed({ rows, knownItems: known, cfg: null });
  assert.equal(p.invalid.length, 6, JSON.stringify(p.invalid));
  assert.equal(p.updates.length, 0);
});

test('S-4 人が決めた品目は上書きしない(conflicts に出すだけ)。社内の許可を入れても全体の enabled は触らない', () => {
  const cfg = { enabled: false, allowItem: { 'SS-100': true }, history: [{ t: 1, by: '管理者', action: '品目の許可の変更', target: 'SS-100', detail: '許可(品目単位)' }] };
  const p = planTemplateSkipSeed({ rows: [{ itemCode: 'SS-100', policy: 'never' }, { itemCode: 'AB-1', policy: 'allow', carryStreak: 3 }, { itemCode: 'ZZ-9', policy: 'never' }], knownItems: known, cfg, at: 5 });
  assert.deepEqual(p.conflicts.map((c) => c.itemCode), ['SS-100']);
  const out = applyTemplateSkipSeed(cfg, p, { at: 5 });
  assert.equal(out.enabled, false, '取り込みが全体のスイッチを触っている');
  assert.equal(out.allowItem['SS-100'], true, '人の設定が上書きされた'); assert.equal(out.neverItem['SS-100'], undefined);
  assert.equal(out.allowItem['AB-1'], true); assert.equal(out.neverItem['ZZ-9'], true);
  assert.equal(out.seedByItem['AB-1'].carryStreak, 3);
  assert.equal(out.history[0].by, 'import'); assert.equal(out.history[0].action, 'seed');
  // 取り込んだ「許可」は enabled が OFF の間は何も減らさない
  assert.equal(judgeTemplateSkip({ model: 'AB-1', templateId: 'T', lots: [], cfg: out }).reason, 'off');
});

test('S-5 足し算が合う(行数 = updates + unmatched + invalid + conflicts)。合わなければ当てられない', () => {
  const rows = [{ itemCode: 'SS-100', policy: 'allow' }, { itemCode: 'X', policy: 'allow' }, { itemCode: '', policy: 'allow' }, { itemCode: 'AB-1', policy: 'bad' }];
  const p = planTemplateSkipSeed({ rows, knownItems: known });
  assert.equal(p.counts.total, 4); assert.equal(p.counts.updates + p.counts.unmatched + p.counts.invalid + p.counts.conflicts, 4); assert.equal(p.balanced, true);
  assert.throws(() => applyTemplateSkipSeed(null, { ...p, balanced: false }), /合いません/);
});

test('S-6 確定の後: 取り込み前→後で判定が変わった品目の一覧が出る', async () => {
  const { seedJudgmentChanges } = await import('../templateSkipSeed.js');
  const lots = [1, 2, 3].map((i) => ({ id: `L${i}`, model: 'AB-1', templateId: 'T1', status: 'completed', completedAt: i * 1e9, createdAt: i * 1e9, quantity: 1, tasks: {} }));
  const before = { enabled: false, default: { qualifyLots: 3, lotSkipEvery: 4 } };
  const p = planTemplateSkipSeed({ rows: [{ itemCode: 'AB-1', policy: 'allow' }], knownItems: known, cfg: before, at: 1 });
  const after = applyTemplateSkipSeed(before, p, { at: 1 });
  const ch = seedJudgmentChanges({ lots, before, after });
  assert.deepEqual(ch, [{ item: 'AB-1', before: 'not-allowed', after: 'skip' }]);
});
