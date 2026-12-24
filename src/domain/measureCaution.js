// 目的: 測定値の打ち間違い(小数点の位置)と「規格の端に近い」を、その場で気づけるようにする決まり。音声の数字を1つずつ受け取る決まりも持つ
// 入力: 入力欄の並び・今の値・前回までの値・計算結果・音声の認識結果
// 出力: 注意の一覧 / 端に近いかどうか / 新しく言い終わった言葉
// 呼ぶ人: src/App.jsx の MeasurementInputPanel(測定値を入れる画面)
// 触る外の物: なし(純関数。保存も通信もしない。合否の判定は1つも変えない)
// 確かめ方: node --test src/domain/__tests__/measureCaution.test.mjs

const toNum = (v) => {
  if (v === '' || v === null || v === undefined || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** 有効数字の桁数(0.012 → 2, 100.012 → 6)。桁の少ない値どうしは10倍がふつうに起きるので、比べる相手にしない。 */
const digitsOf = (n) => String(Math.abs(n)).replace(/e.*$/, '').replace('.', '').replace(/^0+/, '').length;

/** 比が 10倍・100倍・1/10・1/100(±5%)なら「小数点の位置違い」の形。 */
const isDecimalSlip = (a, b) => {
  if (!a || !b) return false;
  const r = Math.abs(a / b);
  return [100, 10, 0.1, 0.01].some((k) => Math.abs(r / k - 1) <= 0.05);
};

/**
 * 小数点の打ち間違いに見える値を返す。**止めない・直さない**(人が見て決める)。
 *   ・前回までの同じ欄の値と比べて、ちょうど10倍・100倍ずれている
 *   ・前回が無い時は、同じ画面のほかの値がよくそろっている(差が5%以内・3つ以上)のに、1つだけ10倍・100倍ずれている
 * 選ぶ欄(combobox)は打ち間違いが起きないので見ない。
 */
export const findMeasureCautions = ({ inputs = [], values = {}, pastValues = [] } = {}) => {
  const typed = (inputs || []).filter((i) => i && i.inputType !== 'combobox');
  const now = typed.map((i) => ({ id: i.id, label: i.label || '', n: toNum(values?.[i.id]) })).filter((x) => x.n !== null && x.n !== 0);
  const out = [];
  for (const x of now) {
    const past = (pastValues || []).map((p) => toNum(p?.[x.id])).filter((n) => n !== null && n !== 0 && digitsOf(n) >= 3);
    if (past.length) {
      // 1回でも似た値が前にあれば、その欄ではふつうの値
      const seen = past.some((p) => Math.abs(x.n / p - 1) <= 0.5);
      const hit = past.find((p) => isDecimalSlip(x.n, p));
      if (!seen && hit !== undefined) out.push({ id: x.id, label: x.label, value: x.n, compare: hit, by: 'past' });
      continue;
    }
    const peers = now.filter((o) => o.id !== x.id).map((o) => o.n);
    if (peers.length < 3 || peers.some((p) => digitsOf(p) < 3)) continue;
    const hi = Math.max(...peers), lo = Math.min(...peers);
    if (lo <= 0 || hi / lo > 1.05) continue;
    if (isDecimalSlip(x.n, lo)) out.push({ id: x.id, label: x.label, value: x.n, compare: lo, by: 'peers' });
  }
  return out;
};

export const cautionText = (c) => c.by === 'past'
  ? `${c.label || 'この値'}: ${c.value} は前回(${c.compare})と桁が違います。小数点を確かめてください`
  : `${c.label || 'この値'}: ${c.value} だけ、ほかの値(${c.compare})と桁が違います。小数点を確かめてください`;

/** 規格の幅のうち、端からこの割合の中に入ったら「端に近い」と出す。 */
export const NEAR_LIMIT_RATIO = 0.1;

/**
 * 合格だが規格の端に近い時だけ 'upper' / 'lower' を返す。合否は変えない。
 * 振れ・平面度のように下限が0の規格は、0に近いほど良いので下の端は見ない。
 */
export const nearLimitOf = (cr) => {
  if (!cr || cr.isOk !== true || cr.toleranceEnabled === false) return null;
  const v = toNum(cr.result), lo = toNum(cr.lowerLimit), hi = toNum(cr.upperLimit);
  if (v === null || lo === null || hi === null || hi <= lo) return null;
  const edge = (hi - lo) * NEAR_LIMIT_RATIO;
  const EPS = (hi - lo) * 1e-9;
  if (hi - v <= edge + EPS) return 'upper';
  if (lo !== 0 && v - lo <= edge + EPS) return 'lower';
  return null;
};

/**
 * 音声認識の結果から「今回 新しく言い終わった言葉」だけを取り出す。
 * 以前は最初からの言葉を全部つないで読んでいたので、2つ目の数字が1つ目とくっついていた。
 */
export const newFinalTranscripts = (event) => {
  const res = event?.results;
  if (!res) return [];
  const out = [];
  for (let i = Number(event.resultIndex) || 0; i < res.length; i++) {
    if (res[i]?.isFinal && res[i][0]?.transcript) out.push(String(res[i][0].transcript).trim());
  }
  return out.filter(Boolean);
};

/** 初期値・前回の値を入れる時、もう入っている値と変わってしまう欄の数。 */
export const countOverwrites = (values, incoming, inputs) => (inputs || []).filter((i) => {
  const a = values?.[i.id], b = incoming?.[i.id];
  if (a === '' || a === null || a === undefined) return false;
  if (b === '' || b === null || b === undefined) return false;
  return String(a) !== String(b);
}).length;
