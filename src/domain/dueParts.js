// 目的: 「連絡・管理・KPI・一覧・月報 → 納期の読み取り」 納期の文字を年月日に分け実在する日か確かめ日付・時刻の数にする
// 入力: 納期の文字(raw)
// 出力: 年月日の部品・Date・ミリ秒(読めなければ null)
// 呼ぶ人: src/App.jsx(連絡・管理・KPI・一覧・月報など)
// 触る外の物: なし(純粋な計算)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// 📅 実在する日付か(2/30・4/31・平年の2/29 を弾く)。UTC で作るので端末の帯に依らない。
//   ⚠ factoryCalendar.partsOfYmd と同じ書き方。片方だけ変えない。
const isRealYmd = (y, m, d) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

const parseDueParts = (raw) => {
  if (raw == null || raw === '') return null;
  if (raw instanceof Date) { return isNaN(raw.getTime()) ? null : { y: raw.getFullYear(), m: raw.getMonth() + 1, d: raw.getDate() }; }
  if (typeof raw === 'number' && isFinite(raw)) {
    if (raw > 10 && raw < 100000) { const dt = new Date(Math.round((raw - 25569) * 86400000)); return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }; }
    const dt = new Date(raw); return isNaN(dt.getTime()) ? null : { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate() };
  }
  let s = String(raw).trim();
  if (!s) return null;
  s = s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  if (/^\d{5}$/.test(s)) return parseDueParts(Number(s));
  s = s.replace(/[（(].*?[)）]/g, ' ').replace(/[（(].*$/, ' ');
  s = s.replace(/[年月]/g, '/').replace(/日/g, '').replace(/[.-]/g, '/').trim();
  s = s.replace(/\/+/g, '/').replace(/\/$/, '');
  const parts = s.split('/').map(x => x.trim()).filter(x => x !== '');
  const nums = parts.map(Number);
  if (!nums.length || nums.some(n => !isFinite(n))) return null;
  let y, m, d;
  if (nums.length >= 3) {
    if (String(parts[2]).length === 4) { y = nums[2]; m = nums[0]; d = nums[1]; }
    else { y = nums[0] < 100 ? 2000 + nums[0] : nums[0]; m = nums[1]; d = nums[2]; }
  } else if (nums.length === 2) { m = nums[0]; d = nums[1]; y = null; }
  else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (y == null) {
    const now = new Date(); const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let cand = new Date(now.getFullYear(), m - 1, d);
    if ((today0.getTime() - cand.getTime()) > 90 * 86400000) cand = new Date(now.getFullYear() + 1, m - 1, d);
    y = cand.getFullYear();
  }
  if (!isRealYmd(y, m, d)) return null;   // 2026/2/30 → 3/2 のような化けを止める(打ち間違いは「読めない」)
  return { y, m, d };
};

const dueDateObj = (raw) => { const p = parseDueParts(raw); return p ? new Date(p.y, p.m - 1, p.d) : null; };

const dueMsOf = (raw) => { const dt = dueDateObj(raw); return dt ? dt.getTime() : null; };

export { parseDueParts, dueMsOf };
