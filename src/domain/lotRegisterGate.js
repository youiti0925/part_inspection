// 目的: 「入荷登録の閉じる判定と指図の揃え方」 入荷登録(新しいロット)の「画面を閉じてよいか」と文言を決める純関数・指図番号の揃え方(全角/半角・空白)。
// 入力: registerOutcome({ online, acked, visible, durableQueue, orderNo }) / 指図の文字列 / 控えの一覧。
// 出力: { close, tone, message }(文言はここだけで作る)。
// 呼ぶ人: src/offline/lotRegisterFlow.js(登録の流れ)・src/features/lots/InspectionListView.jsx(指図の検索)・src/App.jsx(保存した形)。
// 触る外の物: なし(純関数。画面・通信・保存先は触らない)。
// 確かめ方: node --test src/domain/__tests__/lotRegisterGate.test.mjs
//
// 背景(2026-12-13): 登録画面が閉じたのにロットが一覧に出ない不具合。切れている(と思っている)間は、サーバーの受け取りを
//   待たずに閉じていた。端末の保存(IndexedDB)が使えない時は、閉じた後に再起動すると黙って消えていた。
//   → 「サーバーが受け取った」「端末のディスクに待ち行列がある」のどちらかが確かな時だけ閉じる。

/** 指図番号の揃え方: 全角→半角(NFKC)・前後の空白を落とす・途中の連続空白は1つ。 */
export const normalizeOrderNo = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, ' ').trim();

/** 検索: 保存されている指図と検索語の両方を揃えてから「含む」で比べる(大文字小文字は区別しない)。検索語が空なら全部一致。 */
export const matchOrderNo = (stored, q) => {
  const needle = normalizeOrderNo(q).toLowerCase();
  if (!needle) return true;
  const hay = normalizeOrderNo(stored).toLowerCase();
  return !!hay && hay.includes(needle);
};

/**
 * 登録の結果から、画面を閉じるか・何を言うかを決める。
 * @param s.online       今つながっている(切れていない)か
 * @param s.acked        サーバーが受け取った答えが返ったか
 * @param s.visible      受け取った後、一覧のデータにそのロットが出たか
 * @param s.durableQueue 端末のディスクに待ち行列がある(本物の IndexedDB で確かめ済み)か
 * @param s.orderNo      文言に入れる指図
 * @param s.item         文言に入れる品目コード(部品検査。任意)
 * @returns {{close:boolean, tone:'ok'|'warn'|'queued'|'blocked'|'error', message:string}}
 */
export const registerOutcome = ({ online = true, acked = false, visible = false, durableQueue = false, orderNo = '', item = '' } = {}) => {
  // 部品検査: 指図に加えて品目コードも言う(どの登録か一目で分かる)。品目コードが無ければ指図だけ。
  const it = normalizeOrderNo(item);
  const o = normalizeOrderNo(orderNo) + (it ? ` / 品目コード ${it}` : '');
  if (acked) {
    return visible
      ? { close: true, tone: 'ok', message: `登録しました: 指図 ${o}` }
      // 保存はできている。もう一度登録すると二重になるので、画面は閉じて、再読み込みを促す。
      : { close: true, tone: 'warn', message: `サーバーには保存しましたが一覧に出ていません。再読み込みしてください（指図 ${o}）` };
  }
  if (!online) {
    return durableQueue
      ? { close: true, tone: 'queued', message: `📴 オフラインのため端末に保存しました。つながると送ります（指図 ${o}）` }
      : { close: false, tone: 'blocked', message: '📴 オフライン中で、この端末には保存できません。つながってから『登録実行』をもう一度押してください（入力はそのまま残しています）' };
  }
  return { close: false, tone: 'error', message: `サーバーが受け取ったことをまだ確認できていません。入力はそのまま残しています（指図 ${o}）。二重に登録しないよう、一覧を確かめてからもう一度押してください。` };
};

/** 端末の待ち行列に入れて閉じた登録が、あとでサーバーに断られた時の、消えずに残す文。 */
export const rejectedQueuedMessage = (orderNo, reason = '') =>
  `🚨 指図 ${normalizeOrderNo(orderNo)} は保存されていません。\nオフライン中に端末へ入れた登録が、つながった後にサーバーに受け付けられませんでした。\n`
  + `このロットは一覧にありません。もう一度「入荷登録」(検査対象の登録)から登録し直してください。${reason ? `\n（理由: ${String(reason).slice(0, 160)}）` : ''}`;

/** 控え(端末に残した「送信待ちの登録」)の出し入れ。形: { id, orderNo, at }。 */
export const LEDGER_KEY = 'lotRegisterPending-v1';
export const LEDGER_MAX_AGE_MS = 14 * 24 * 3600 * 1000;
export const parseLedger = (raw, now = Date.now()) => {
  let arr = [];
  try { arr = JSON.parse(raw || '[]'); } catch { arr = []; }
  return (Array.isArray(arr) ? arr : []).filter((r) => r && typeof r.id === 'string' && r.id && Number.isFinite(r.at) && now - r.at < LEDGER_MAX_AGE_MS);
};
export const ledgerAdd = (list, rec) => [...list.filter((r) => r.id !== rec.id), { id: rec.id, orderNo: normalizeOrderNo(rec.orderNo), at: rec.at }];
export const ledgerRemove = (list, id) => list.filter((r) => r.id !== id);

/**
 * 控えの1件を、サーバーの答えから判定する(つながっていて、待ち行列が0件の時だけ呼ぶ)。
 * @returns 'confirmed'(サーバーに在る) | 'rejected'(サーバーに無い=受け付けられなかった) | 'unknown'(まだ決めない)
 */
export const judgePendingRegister = ({ online, pendingCount, onServer }) => {
  if (!online || pendingCount !== 0) return 'unknown';
  if (onServer === true) return 'confirmed';
  if (onServer === false) return 'rejected';
  return 'unknown';
};
