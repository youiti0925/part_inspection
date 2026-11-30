#!/usr/bin/env node
// 目的: verify-import-direction の判定が本当に効くか(赤になる例と緑の例)を作り物の import で確かめる。
// 入力: なし(作り物の edges)。
// 出力: 標準出力・exit 0=全部合格。
// 呼ぶ人: scripts/check-all.mjs の第26段 / 手。
// 触る外の物: なし。
// 確かめ方: このファイルを実行する(node scripts/selftest-import-direction.mjs)。
import assert from 'node:assert/strict';
import { violationsOf, layerOf, edgesOf } from './verify-import-direction.mjs';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`  ✅ ${name}`); };
const v = (edges, o) => violationsOf(edges, { exceptions: [], featurePairs: [], ...o });

t('層の判定', () => {
  assert.equal(layerOf('src/App.firebase.jsx'), 'app');
  assert.equal(layerOf('src/features/video/A.jsx'), 'features:video');
  assert.equal(layerOf('src/ui/X.jsx'), 'ui');
  assert.equal(layerOf('src/VideoEditor.jsx'), 'shared');
  assert.equal(layerOf('src/domain/a/b.js'), 'domain');
});
t('緑: features→platform/domain/src直下/ui・platform→domain・ui→domain・App→下', () => {
  assert.deepEqual(v([
    ['src/features/a/X.jsx', 'src/platform/p.js'], ['src/features/a/X.jsx', 'src/domain/d.js'],
    ['src/features/a/X.jsx', 'src/VideoEditor.jsx'], ['src/features/a/X.jsx', 'src/ui/U.jsx'],
    ['src/features/a/X.jsx', 'src/features/a/Y.jsx'], ['src/platform/p.js', 'src/domain/d.js'],
    ['src/ui/U.jsx', 'src/domain/d.js'], ['src/App.firebase.jsx', 'src/features/a/X.jsx'], ['src/domain/d.js', 'src/domain/e.js'],
  ]), []);
});
t('赤: features→App', () => assert.equal(v([['src/features/a/X.jsx', 'src/App.firebase.jsx']]).length, 1));
t('赤: 機能→別の機能(表に無い組)・表に書けば緑(逆向きは赤)', () => {
  const e = [['src/features/insp/X.jsx', 'src/features/video/V.jsx']];
  assert.equal(v(e).length, 1);
  assert.equal(v(e, { featurePairs: [['insp', 'video']] }).length, 0);
  assert.equal(v([['src/features/video/V.jsx', 'src/features/insp/X.jsx']], { featurePairs: [['insp', 'video']] }).length, 1);
});
t('src/app は本体の層: features→src/app は赤・src/app→features は緑', () => {
  assert.equal(layerOf('src/app/x.js'), 'app');
  assert.equal(v([['src/features/a/X.jsx', 'src/app/s.js']]).length, 1);
  assert.equal(v([['src/app/s.js', 'src/features/a/X.jsx']]).length, 0);
});
t('実表: inspection→video・inspection→photos だけ緑(逆向き・他は赤)', () => {
  assert.equal(violationsOf([['src/features/inspection/X.jsx', 'src/features/video/VideoRecordModal.jsx'], ['src/features/inspection/X.jsx', 'src/features/photos/PhotoBits.jsx']], { exceptions: [] }).length, 0);
  assert.equal(violationsOf([['src/features/video/V.jsx', 'src/features/inspection/X.jsx']], { exceptions: [] }).length, 1);
  assert.equal(violationsOf([['src/features/inspection/X.jsx', 'src/features/history/H.jsx']], { exceptions: [] }).length, 1);
});
t('赤: platform→features・platform→App・platform→src直下', () => {
  assert.equal(v([['src/platform/p.js', 'src/features/a/X.jsx']]).length, 1);
  assert.equal(v([['src/platform/p.js', 'src/App.firebase.jsx']]).length, 1);
  assert.equal(v([['src/platform/p.js', 'src/VideoEditor.jsx']]).length, 1);
});
t('赤: domain→他の箱(platform・data)・ui→features・src直下→features・domain→App', () => {
  assert.equal(v([['src/domain/d.js', 'src/platform/p.js']]).length, 1);
  assert.equal(v([['src/domain/d.js', 'src/data/s.js']]).length, 1);
  assert.equal(v([['src/ui/U.jsx', 'src/features/a/X.jsx']]).length, 1);
  assert.equal(v([['src/LiveCamera.jsx', 'src/features/a/X.jsx']]).length, 1);
  assert.equal(v([['src/domain/d.js', 'src/App.firebase.jsx']]).length, 1);
});
t('例外の表に書いた組だけ緑', () => {
  const ex = [{ from: 'src/domain/d.js', to: 'src/data/s.js', why: 'x' }];
  assert.equal(v([['src/domain/d.js', 'src/data/s.js']], { exceptions: ex }).length, 0);
  assert.equal(v([['src/domain/d2.js', 'src/data/s.js']], { exceptions: ex }).length, 1);
});
t('実物の src を読めて、100本超の import を数えている(0本で緑にならない)', () => assert.ok(edgesOf().length > 100));

t('実表: platform/dataWindow.js→data の3本(provider・routes・productOps)だけ緑・他の data は赤・data→platform は元から対象外', () => {
  const ok = ['provider', 'routes', 'productOps'].map((n) => ['src/platform/dataWindow.js', `src/data/${n}.js`]);
  assert.equal(violationsOf(ok).length, 0);
  assert.equal(violationsOf([['src/platform/dataWindow.js', 'src/data/sentinels.js']]).length, 1);
  assert.equal(violationsOf([['src/platform/other.js', 'src/data/provider.js']]).length, 1);
});
console.log(`合格 ${n} 件`);
