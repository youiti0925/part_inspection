// 目的: 「裏方(画面なし) → 通信の止まりかけの判定と再接続の上限」 設定›端末・容量『通信の記録』の自動再接続の決め方。純関数だけ(画面も Firebase も知らない)。
// 入力: 今の様子 state(購読ごとの fromCache・未送信・online・見えているか・⏸の段 など)・再接続の履歴 history・今の時刻 now。
// 出力: judge={verdict,signal,action} / allowAction={ok,reason} / noteTick={slept,gapMs} / summarize=カード用の表 / 閾値 T・上限 LIMITS。
// 呼ぶ人: src/platform/connHealthRecorder.js(30秒の時計・別チャンクで読む)・src/ui/ConnHealthCard.jsx(表)。
// 触る外の物: なし(純関数・時刻は引数で受ける)。
// 確かめ方: node --test src/domain/__tests__/connHealth.test.mjs

/** 判定に入る前に待つ・判定の閾値(ミリ秒)。設計 docs/設計_通信の記録と自動再接続_1125.md の表のとおり。 */
export const T = {
  grace: 90000, // 起動・復帰・online から待つ時間
  fcStale: 90000, // サーバに繋がった購読の fromCache=true がこれ続いたら止まりかけ
  unsent: 180000, // 未送信がこれ続いたら止まりかけ
  afterAct: 60000, // 再接続の後に fromCache=false が来るのを待つ時間
  sleepVisible: 90000, // 30秒の時計がこれ以上飛んだら眠りと見る(見えている時)
  sleepHidden: 150000, // 隠れている間は時計が間引かれるので長く見る
};
/** 再接続の上限。net-cycle=通信の止め直し(清水さん本人の承認 11-25: 5分に1回・1日12回)。 */
export const LIMITS = {
  'net-cycle': { gapMs: 5 * 60000, perDay: 12 },
  resubscribe: { gapMs: 30 * 60000, perDay: 3 },
};
const DEAD_CODES = ['unavailable', 'internal', 'unknown'];

const dayStart = (now) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** 再接続してよいか(間隔と1日の上限・0時で数え直し)。history=[{action,at}]。 */
export function allowAction(history, action, now) {
  const lim = LIMITS[action];
  if (!lim) return { ok: false, reason: 'unknown' };
  const mine = (Array.isArray(history) ? history : []).filter((h) => h && h.action === action && Number.isFinite(h.at));
  const last = mine.reduce((m, h) => Math.max(m, h.at), 0);
  if (last && now - last < lim.gapMs) return { ok: false, reason: 'gap' };
  if (mine.filter((h) => h.at >= dayStart(now)).length >= lim.perDay) return { ok: false, reason: 'day' };
  return { ok: true, reason: '' };
}

/** 30秒の時計の飛び(眠り)を見る。lastTick=0 は初回。 */
export function noteTick(lastTick, now, hidden) {
  if (!lastTick) return { slept: false, gapMs: 0 };
  const gapMs = now - lastTick;
  return { slept: gapMs >= (hidden ? T.sleepHidden : T.sleepVisible), gapMs };
}

const lastOf = (history, action) => (history || []).reduce((m, h) => (h && h.action === action ? Math.max(m, h.at) : m), 0);

/**
 * 止まりかけの判定。action は「してよい」ものだけを返す(上限・条件は中で見る)。
 * state={online,visible,pause,quotaBlocked,since,persistent,tabs,unsent,unsentSince,history,pendingAct,
 *        subs:[{name,fromCache,fcTrueSince,reliable,cacheOnly,errCode,dead}]}
 * reliable=includeMetadataChanges つきの購読(fromCache の変わりが必ず届く物だけ判定に使う)。cacheOnly=控えだけの購読(判定の外)。
 */
export function judge(state, now) {
  const s = state || {};
  const hold = (signal) => ({ verdict: 'ok', signal, action: 'none' });
  if (s.online === false) return hold('offline');
  if (s.visible === false) return hold('hidden');
  if (s.pause && s.pause !== 'none') return hold('paused');
  if (s.quotaBlocked) return hold('quota');
  if (!s.since || now - s.since < T.grace) return hold('grace');
  const subs = (s.subs || []).filter((x) => x && !x.cacheOnly);
  if (subs.some((x) => x.errCode === 'permission-denied' || x.errCode === 'resource-exhausted')) return hold('denied');
  const rel = subs.filter((x) => x.reliable && !x.dead);
  const healthy = rel.filter((x) => x.fromCache === false);
  const stuck = rel.filter((x) => x.fromCache === true && x.fcTrueSince && now - x.fcTrueSince >= T.fcStale);
  const dead = subs.filter((x) => x.dead && DEAD_CODES.includes(x.errCode));
  const unsentLong = s.unsent > 0 && s.unsentSince && now - s.unsentSince >= T.unsent;
  const stuckNow = (stuck.length > 0 && healthy.length === 0) || dead.length > 0 || !!unsentLong;
  if (!stuckNow) {
    if (s.pendingAct && healthy.length > 0) return { verdict: 'ok', signal: 'recovered', action: 'none' };
    return { verdict: 'quiet', signal: 'quiet', action: 'none' };
  }
  const signal = dead.length ? 'dead-sub' : (stuck.length ? 'fromcache-stuck' : 'unsent-long');
  const h = s.history || [];
  const lastNet = lastOf(h, 'net-cycle');
  const lastResub = lastOf(h, 'resubscribe');
  const sinceAct = Math.max(lastNet, lastResub);
  const noUnsent = !(s.unsent > 0);
  const resub = () => {
    if (!noUnsent) return { verdict: 'stalled', signal: signal + ':unsent', action: 'badge' };
    return allowAction(h, 'resubscribe', now).ok ? { verdict: 'stalled', signal, action: 'resubscribe' } : { verdict: 'stalled', signal: signal + ':limit', action: 'badge' };
  };
  // ②の後も直らない → ③ 札
  if (lastResub && lastResub >= lastNet && now - lastResub >= T.afterAct) return { verdict: 'stalled', signal: signal + ':after-resub', action: 'badge' };
  if (sinceAct && now - sinceAct < T.afterAct) return { verdict: 'suspect', signal: 'wait-after-act', action: 'none' };
  // ①の後60秒直らない → ②
  if (lastNet && now - lastNet >= T.afterAct && lastNet > (s.since || 0)) return resub();
  if (dead.length) return resub();
  const canNet = (!s.persistent && s.unsent > 0) ? false : (signal !== 'unsent-long' || !!s.persistent);
  if ((s.tabs || 1) >= 2 || !canNet) return resub(); // 複数タブでは止め直しを飛ばす(効きは未確認・設計)
  const a = allowAction(h, 'net-cycle', now);
  if (a.ok) return { verdict: 'suspect', signal, action: 'net-cycle' };
  if (a.reason === 'gap') return { verdict: 'suspect', signal: signal + ':limit-gap', action: 'none' };
  return resub(); // 1日の上限 → ②へ
}

/** カード用の表(購読ごとの名前・最後に来てからの秒・fromCache・エラー)。写す用の文字は recorder 側。 */
export function summarize(live, now) {
  return (Array.isArray(live) ? live : []).map((x) => ({
    name: x.name,
    ageSec: x.lastAt ? Math.max(0, Math.round((now - x.lastAt) / 1000)) : null,
    fromCache: x.fromCache === undefined ? null : x.fromCache,
    serverAgeSec: x.lastServerAt ? Math.max(0, Math.round((now - x.lastServerAt) / 1000)) : null,
    err: x.errCode || '',
    kind: x.cacheOnly ? '控えだけ' : (x.reliable ? '判定に使う' : '参考'),
  }));
}
