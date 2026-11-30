// 🔌 2026-11-30 社内版×分割版の合流: グループの口で開いた時、platform へ移った名前空間(APP_DATA_ID・OPSIM_SHELF_NS)がグループの物になる。
// ⚠読み込みの前に「社内版のビルドのふり」と、同じ口の onprem-config.json を返す偽の XHR を置く(1ファイル1プロセス・通信なし)。
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.__ONPREM__ = true;
globalThis.document = { baseURI: 'https://kensa.local:8449/' };
globalThis.XMLHttpRequest = class {
  open(method, url) { this.url = url; }
  send() { this.status = 200; this.responseText = JSON.stringify({ url: '', group: { key: 'machine_a', type: 'parts', ns: 'parts-g-machine_a-v1', commander: 'machine', state: 'active' } }); }
};

test('SG1 グループの口: 名前空間と共有の棚はグループ自身の物(今の棚へ落ちない)', async () => {
  const win = await import('../../platform/dataWindow.js');
  assert.equal(win.APP_DATA_ID, 'parts-g-machine_a-v1');
  assert.equal(win.OPSIM_SHELF_NS, 'parts-g-machine_a-v1');
});
