import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probeIdb, firestoreDbOnDisk, confirmDurableCache } from '../../offline/durableCache.js';

// 最小の偽 IndexedDB(open → upgrade → success → transaction.complete)
const fakeIdb = ({ failOpen = false, throwOnAccess = false, names = [], noDatabases = false } = {}) => {
  const idb = {
    open() {
      const req = {};
      setTimeout(() => {
        if (failOpen) { req.error = { name: 'UnknownError' }; req.onerror && req.onerror(); return; }
        req.result = {
          createObjectStore() {},
          transaction() { const tx = { objectStore: () => ({ put() { setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); } }) }; return tx; },
          close() {},
        };
        req.onupgradeneeded && req.onupgradeneeded();
        req.onsuccess && req.onsuccess();
      }, 0);
      return req;
    },
    deleteDatabase() {},
  };
  if (!noDatabases) idb.databases = async () => names.map((name) => ({ name }));
  if (throwOnAccess) return { open() { throw new Error('IndexedDB blocked (test)'); } };
  return idb;
};

test('probeIdb: 書ける → ok / 開けない・投げる・無い → ok:false と理由', async () => {
  assert.equal((await probeIdb({ idb: fakeIdb() })).ok, true);
  const f = await probeIdb({ idb: fakeIdb({ failOpen: true }) });
  assert.equal(f.ok, false); assert.match(f.reason, /開けない/);
  assert.equal((await probeIdb({ idb: fakeIdb({ throwOnAccess: true }) })).ok, false);
  assert.equal((await probeIdb({ idb: null })).ok, false);
});

test('firestoreDbOnDisk: 在る/無い/調べられない', async () => {
  const name = 'firestore/[DEFAULT]/proj/main';
  assert.equal(await firestoreDbOnDisk('proj', { idb: fakeIdb({ names: [name] }) }), true);
  assert.equal(await firestoreDbOnDisk('proj', { idb: fakeIdb({ names: [] }) }), false);
  assert.equal(await firestoreDbOnDisk('proj', { idb: fakeIdb({ noDatabases: true }) }), null);
});

test('confirmDurableCache: ディスクに書けない(メモリ控え)なら persistent を true にしない', async () => {
  const flag = { persistent: false };
  const ok = await confirmDurableCache(true, 'proj', flag, { idb: fakeIdb({ failOpen: true }), watchMs: 0 });
  assert.equal(ok, false); assert.equal(flag.persistent, false);
});
