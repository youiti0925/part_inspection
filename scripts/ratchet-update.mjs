// 目的: 歯止めの台帳(size/perf/headers)を「悪い方向へ」書き直す時に、理由(20字以上)を必須にし、台帳の履歴欄へ日付つきで残す共通部品。
// 入力: コマンドラインの --reason "理由" / --reason=理由・書き直しが悪い方向か(true/false)・前の台帳。
// 出力: 理由の検査結果と、履歴欄(_履歴)を足した配列。
// 呼ぶ人: scripts/verify-size-baseline.mjs・verify-perf-baseline.mjs・verify-headers.mjs の --update。
// 触る外の物: なし(純関数だけ)。
// 確かめ方: node scripts/selftest-ratchet-update.mjs
export const MIN_REASON = 20;

export function reasonFromArgv(argv) {
  const i = argv.findIndex((a) => a === '--reason' || a.startsWith('--reason='));
  if (i < 0) return '';
  return (argv[i].startsWith('--reason=') ? argv[i].slice(9) : (argv[i + 1] || '')).trim();
}

/** 悪い方向の更新(raising)は理由が MIN_REASON 字以上要る。減る方向は理由不要。 */
export function checkReason(raising, reason) {
  if (!raising) return { ok: true };
  if ([...reason].length >= MIN_REASON) return { ok: true };
  return { ok: false, msg: `台帳を上げる(増えた分を受け入れる)更新には --reason "${MIN_REASON}字以上の理由" が要ります(今: ${[...reason].length}字)。減る方向の更新は理由不要。` };
}

/** 台帳の _履歴 と _注記 を引き継ぎ、理由があれば日付つきで足した _履歴 を返す。 */
export function carryHistory(prevDoc, reason, today, what) {
  const hist = Array.isArray(prevDoc && prevDoc._履歴) ? [...prevDoc._履歴] : [];
  if (reason) hist.push(`${today} ${what} ${reason}`);
  return hist;
}
