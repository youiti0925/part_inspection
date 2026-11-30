// 目的: 「裏方(画面なし) → 通信の記録の箱」 設定›端末・容量『通信の記録』の元。通信の記録を貯める箱(リング)と個人情報の落とし方(リング)と、止まりかけの判定・再接続の上限の決め方。純関数だけ(画面も Firebase も知らない)。
// 入力: 記録1件 entry・記録の列 ring。
// 出力: ringPush=新しい列 / sanitize=個人情報を落とした1件 / shortMsg=エラーの文を60字で切った物。(判定・上限は connHealthJudge.js)
// 呼ぶ人: src/platform/connHealthRecorder.js(記録の配線)。
// 触る外の物: なし(純関数・時刻は引数で受ける)。
// 確かめ方: node --test src/domain/__tests__/connHealth.test.mjs

export const RING_MAX = 200;
export const RING_BYTES = 20000;
const SAFE_DOCS = ['config', 'words', 'workSchedule', 'push', 'master'];

/** 古い物から捨てて、件数と大きさ(JSON の長さ)の上限に収める。元の列は変えない。 */
export function ringPush(ring, entry, { max = RING_MAX, bytes = RING_BYTES } = {}) {
  const out = (Array.isArray(ring) ? ring : []).concat(entry == null ? [] : [entry]);
  while (out.length > max) out.shift();
  while (out.length > 1 && JSON.stringify(out).length > bytes) out.shift();
  return out;
}

const safeWord = (s, n = 40) => (typeof s === 'string' && new RegExp(`^[A-Za-z][A-Za-z0-9_.:-]{0,${n - 1}}$`).test(s) ? s : null);
/** エラーの文: 60字で切り、日本語などの連なりは … にし、4桁以上の数は # にする(品名・作業者名・伝票番号を残さない)。 */
export function shortMsg(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/[^\x20-\x7e]+/g, '…').replace(/\d{4,}/g, '#').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** 1件から個人情報を落とす。許した鍵・形だけ残す(未知の鍵・長い文字列・日本語は全部捨てる)。 */
export function sanitize(entry) {
  const e = entry && typeof entry === 'object' ? entry : {};
  const o = {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  if (num(e.t) !== null) o.t = num(e.t);
  const tab = safeWord(e.tab, 8); if (tab) o.tab = tab;
  const k = safeWord(e.k, 12); if (k) o.k = k;
  if (e.c !== undefined) o.c = typeof e.c === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(e.c) ? e.c : 'col';
  if (e.doc !== undefined) o.doc = SAFE_DOCS.includes(e.doc) ? e.doc : 'doc';
  if (typeof e.v === 'boolean') o.v = e.v;
  else if (num(e.v) !== null) o.v = num(e.v);
  else if (typeof e.v === 'string') { const v = safeWord(e.v, 24); o.v = v || '?'; }
  for (const key of ['age', 'n', 'len', 'tabs', 'sec']) if (num(e[key]) !== null) o[key] = num(e[key]);
  for (const key of ['code', 'a', 'r', 'perm', 'ver']) if (typeof e[key] === 'string') { const w = safeWord(e[key], 40); if (w) o[key] = w; }
  if (typeof e.msg === 'string') o.msg = shortMsg(e.msg);
  if (e.info && typeof e.info === 'object') { // boot の端末情報(ブラウザ・OS の短い名前だけ)
    const info = {};
    for (const key of ['persist', 'sw', 'perm', 'ua']) {
      const v = e.info[key];
      if (typeof v === 'boolean') info[key] = v;
      else if (typeof v === 'string') { const w = shortMsg(v).slice(0, 30); if (w) info[key] = w; }
    }
    o.info = info;
  }
  return o;
}
