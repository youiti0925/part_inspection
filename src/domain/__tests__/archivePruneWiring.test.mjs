// 部品検査: deleteData(ロット)が過去の取り寄せ(archiveLotsRef)から先に外し、失敗したら戻す配線を実コードの字で見張る。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const APP = fs.readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = APP.indexOf('const deleteData = async (col, id) => {');
const body = APP.slice(at, APP.indexOf('\n   };\n', at));

test('AP1 deleteData: ロットなら書く前に archiveLotsRef から外し(一覧を組み直し)、失敗したら戻す', () => {
  assert.ok(at > 0, 'deleteData が見つかりません');
  const drop = body.indexOf("col === 'lots' ? dropFromArchiveRef(archiveLotsRef, id, syncArchive) : null");
  const rm = body.indexOf('await DATA(db).remove(APP_DATA_ID, col, id);');
  const restore = body.indexOf('restoreToArchiveRef(archiveLotsRef, archGone, syncArchive)');
  assert.ok(drop > 0 && rm > drop, '外すのが削除より後ろ、または無い');
  assert.ok(restore > rm, '失敗時に戻していない');
  assert.match(APP, /const syncArchive = \(\) => \{ recomputeRawLots\(\); setArchiveLots\(archiveLotsRef\.current\); \};/);
  assert.ok(APP.includes("from './domain/archivePrune.js'"));
});
