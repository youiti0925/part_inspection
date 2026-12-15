// 🧾 品目×テンプレ単位の抜取／スキップの **配線** の見張り(部品検査・2026-09-06)。純関数の見張りは templateSkip.test.mjs。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeOf } from './_code.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const app = codeOf(path.resolve(HERE, '..', '..', 'App.jsx'));
const panel = codeOf(path.resolve(HERE, '..', '..', 'TemplateSkipPanel.jsx'));

test('K1 作業最適化に「抜取/スキップ」の札と画面(品目の言い方)。決めるのは管理者', () => {
  assert.ok(app.includes('data-optimize-tab="tskip"'), '札が無い');
  assert.match(app, /optimizeView === 'tskip' && <TemplateSkipPanel unitLabel="品目" lots=\{lots\} templates=\{templates\} settings=\{settings\} saveSettings=\{saveSettings\} canEdit=\{currentUserName === '管理者'\}/, '画面が無い／品目の言い方でない／管理者だけになっていない');
});

test('K2 ロット登録の4つの道(手入力・進捗取込・Excel上書き・Excel新規)の全部で判定し、該当なしの後ろに広げる', () => {
  const sites = [...app.matchAll(/\.\.\.templateSkipPatch\(\{ model[^}]*\}\)/g)];
  assert.equal(sites.length, 4, `判定している登録の道が ${sites.length}か所(4か所のはず)`);
  const helper = app.indexOf('const templateSkipPatch = (');
  assert.ok(helper >= 0, '判定の口(templateSkipPatch)が無い');
  const h = app.slice(helper, helper + 700);
  assert.match(h, /judged \|\| judgeTemplateSkip\(\{ model, templateId, lots, cfg: settings\?\.templateSkip \}\)/, '純関数で判定していない');
  assert.match(h, /tasks: buildTemplateSkippedTasks\(steps, qty, \{ at \}\)/, 'スキップの tasks を作っていない');
  assert.match(h, /templateSkip: \{ skip: true, key: j\.key, unit: j\.unit, streak: j\.streak, need: j\.need, every: j\.every, at, by: 'system' \}/, '根拠をロットに残していない');
  // 各所で 該当なし(buildProfileSkippedTasks)の直後に広げている
  for (const m of sites) {
    const before = app.slice(Math.max(0, m.index - 400), m.index);
    // 2026-09-26: 該当なしは profileSkippedPatch(空なら tasks のキーごと送らない)を通して広げる形に変えた(製品と同じ)
    assert.ok(before.includes('...profileSkippedPatch('), '該当なしの後ろに広げていない所がある(スキップが該当なしに上書きされる)');
  }
});

test('K3 検査リストに『スキップ』の札(グリッド・指図ごと)。ロットは消さない', () => {
  assert.ok(app.includes('data-lot-template-skip="1"'), 'グリッドのカードに札が無い');
  assert.match(app, /if \(isTemplateSkippedLot\(lot\)\) return \{ key: 'skip', label: 'スキップ（流すだけ）'/, '指図ごとの1枚の状態にスキップが無い');
});

test('K4 画面: 数字は domain の純関数から。時計を描画の中で読まない', () => {
  assert.ok(panel.includes("from './domain/templateSkip.js'"), '純関数を使っていない');
  assert.match(panel, /const nowMs = useMemo\(\(\) => latestCompletedMs\(lots\), \[lots\]\);/, '「今」を時計から読んでいる');
  assert.ok(panel.includes("unitLabel = '型式'"), '品目／型式の言い方を切り替える口が無い');
});

test('K5 複数行を回す道(進捗取込・Excel取込)は judgeBatch を通す(同じ回のロットを数える)', () => {
  assert.ok(app.includes('judgeBatch({ rows: createLots.map('), '進捗取込が judgeBatch を通していない');
  assert.ok(app.includes('const skipJudges = judgeBatch({ rows: skipRows, lots'), 'Excel取込が judgeBatch を通していない');
  const judged = [...app.matchAll(/judged: skipJudges\[/g)];
  assert.equal(judged.length, 3, `judgeBatch の答えを渡している道が ${judged.length}か所(進捗1・Excel上書き1・Excel新規1 の3か所のはず)`);
});

test('K6 Excel上書きは自分(excludeLotId)を数えず、全数に変わったら古いスキップを消す(根拠は残す)', () => {
  assert.match(app, /excludeLotId: p\.type === 'update' \? p\.existing\.id : null/, '上書きが自分を数えから外していない');
  assert.match(app, /revertPlanFor\(existing, \{ at: Date\.now\(\), reason: 'overwrite', keepKeys: newTaskKeys \}\)/, '上書きで古いスキップを戻していない');
});

test('K7 欠点を記録する道(NG・やり直し・不具合登録)から、未着手のスキップを全数へ戻す口(onNgRecorded→revertSkipsOnNg)を呼ぶ', () => {
  assert.ok(app.includes('onNgRecorded={revertSkipsOnNg}'), '作業画面に戻す口を渡していない');
  const calls = [...app.matchAll(/onNgRecorded\(lot\)/g)];
  assert.equal(calls.length, 3, `欠点を記録する道で戻す口を呼んでいる所が ${calls.length}か所(NG・やり直し・不具合登録の3か所のはず)`);
  assert.match(app, /lotsToRevertOnNg\(\{ lots, cfg: settings\?\.templateSkip, item: srcLot\.model, templateId: srcLot\.templateId/, '純関数で戻す物を決めていない');
});

test('K8 画面: 品目ごとの一覧(テンプレをまたぐ)と、品目単位の許可/絶対全数の書き口。テンプレの札は上書きだけ', () => {
  assert.ok(panel.includes('data-template-skip-items="1"'), '品目ごとの一覧が無い');
  assert.ok(panel.includes('itemSkipRows({ lots, cfg, nowMs'), '品目の数えを純関数から取っていない');
  assert.match(panel, /allowItem, neverItem \}, hist\('品目の許可の変更'/, '品目単位の許可を書く口が無い');
  assert.match(panel, /const policyOf = \(r\) => \(cfg\.never\[r\.key\] === true \? 'never' : cfg\.allow\[r\.key\] === true \? 'allow' : 'full'\)/, 'テンプレの札が上書きだけを見せていない');
});
