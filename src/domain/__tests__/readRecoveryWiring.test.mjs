// 🔁 R39 部品の画面の配線(社内版だけ・domain/readRecovery.js を使う所)。決まりそのものは readRecovery.test.mjs(4アプリ同じ中身)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppPlus } from './appTextReader.mjs'; // 🚚 2026-11-30 社内版×分割版の合流: 移した先の字も足して読む(読む先だけ・期待は不変)
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');
const src = readAppPlus(join(ROOT, 'src', 'App.jsx'));

test('RW1 部品: 自動の読み直しは社内版のビルドだけ(いつものビルドは true に畳まれる)', () => {
  assert.match(src, /const onpremOnline = IS_ONPREM_BUILD \? useOnpremReadRecovery\(\{/);
  assert.match(src, /blocked: !!quotaBlock,/, '枠切れ(429)の間は読みに行かない');
  assert.match(src, /const r = await probeServerRead\(P, ns, col\);\s*\n\s*if \(r\.ok\) setReadErrors/, 'サーバの答えが届いた名札だけ下ろす');
});

test('RW2 部品: 控えだけの答え(fromCache)では帯を下ろさず、ロットの保存の門も開けない(社内版だけ)', () => {
  assert.match(src, /if \(!IS_ONPREM_BUILD \|\| !isLocalOnlySnap\(snap\)\) readOk\(colName\)/);
  assert.match(src, /if \(!IS_ONPREM_BUILD \|\| !isLocalOnlySnap\(snap\)\) readOk\('templates'\)/);
  assert.match(src, /if \(!IS_ONPREM_BUILD \|\| !isLocalOnlySnap\(snap\)\) readOk\('workers'\)/);
  assert.equal((src.match(/if \(!IS_ONPREM_BUILD \|\| !cached\) \{\n\s*setReadErrors\(prev => \(prev\.lots/g) || []).length, 2, 'ロットの窓2本(普段・過去)');
  assert.doesNotMatch(src, /\{ meter\(colName, snap\); readOk\(colName\);/, '守りの無い形が残っていない');
});

test('RW3 部品: つながらないだけなら穏やかな帯(控えを表示中)・それ以外は今までの赤い帯', () => {
  // 🔁 R39 の残り: 名札が無く、保管庫の係だけが「読めていない」と言う時(readBandKind = none)も穏やかな帯
  assert.match(src, /IS_ONPREM_BUILD && readBandKind\(readErrors, \{ online: onpremOnline \}\) !== 'error' \? \(/);
  assert.match(src, /data-read-band="offline"/);
  assert.match(src, /offlineBandDetail\(\{ saveStopped: !lotsLoaded \}\)/);
  assert.match(src, /🚨 データが読めていません（画面の件数は当てになりません）/, '赤い帯はそのまま残る');
});

test('RW4 部品(R39 の残り): 保管庫の層で読めなかった一覧(logs・plan_control など)も、つながったら読み直し、読めていない間は穏やかな帯に名前を出す(社内版だけ)', () => {
  assert.match(src, /import \{ readRetryOfProvider, unreadLabel \} from '\.\/data\/readRetry\.js';/);
  assert.match(src, /const DATA = \(db\) => \(IS_ONPREM_BUILD \? onpremWithReadRetry\(dataFor\(db, FS_EST\)\) : dataFor\(db, FS_EST\)\);/, '窓口を使う全部の読みが係を通る');
  assert.match(src, /const onpremUnread = IS_ONPREM_BUILD \? useOnpremUnreadLists\(db\) : null;/);
  assert.match(src, /\{\(IS_ONPREM_BUILD \? \(Object\.keys\(readErrors\)\.length > 0 \|\| onpremUnread\.length > 0\) : Object\.keys\(readErrors\)\.length > 0\) && !quotaBlock && /, '名札が無くても帯を出す(黙らない)');
  assert.match(src, /onpremUnread\.map\(u => unreadLabel\(u, APP_DATA_ID\)\)/, '帯に読めていない一覧の名前');
});
