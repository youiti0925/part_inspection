// 目的: 「分析 → 工程分析レポートのグラフ(SVG の文字列)」 パレート・点図・推移・棒・要素の SVG を作り、PNG にもできる
// 入力: 各グラフの行(rows)・値(values)・目標・大きさ(w/h)・時間の書式(fmt)
// 出力: SVG の文字列(svgToPng だけは PNG の dataURL を返す Promise)
// 呼ぶ人: src/App.jsx の ProcessAnalysisView(工程分析の PDF・Excel の書き出し)
// 触る外の物: svgToPng だけ画面の canvas と Image を一時的に使う(通信・保存はしない)・他は純粋
// 確かめ方: npm test・verify-move-proof・エミュレータの分析→工程分析(scripts/shot-analysis-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { pdcaFmtSec, statsOf, medianOf } from '../../domain/pdcaFormat.js';

// === 工程分析レポート用のグラフ生成(SVG文字列を返す純関数) ===
//   画面の div/SVG と同じ「見やすく加工したグラフ」を、PDF(インラインSVG) と Excel(SVG→PNG) で共用する。
//   Chart.js 等は使わない(バンドル維持)。少数n(2〜20)でも破綻しない設計。
const svgEsc = (s) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const SVG_FONT = "'Yu Gothic','Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif";

const svgWrap = (w, h, inner) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" font-family="${SVG_FONT}"><rect width="${w}" height="${h}" fill="#ffffff"/>${inner}</svg>`;

// 工程別パレート: 棒=年間合計時間(降順) + 折線=累積% + 80%基準線。どの工程が「時間の山」かを一目で。
const svgPareto = (rows, { w = 760, h = 320, fmt = pdcaFmtSec } = {}) => {
  const data = (rows || []).filter(r => r.totalSec > 0);
  if (!data.length) return '';
  const n = data.length, padL = 50, padR = 50, padT = 22, padB = 70;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const maxTot = Math.max(...data.map(r => r.totalSec));
  const slot = plotW / n, barW = Math.min(46, slot * 0.6);
  const cx = (i) => padL + slot * i + slot / 2;
  const yBar = (v) => padT + plotH - (v / maxTot) * plotH;
  const yCum = (p) => padT + plotH - (p / 100) * plotH;
  let s = '';
  for (let g = 0; g <= 4; g++) { const yy = padT + plotH * g / 4; s += `<line x1="${padL}" y1="${yy}" x2="${w - padR}" y2="${yy}" stroke="#eef2f7" stroke-width="1"/><text x="${padL - 5}" y="${yy + 3}" font-size="8" fill="#94a3b8" text-anchor="end">${(maxTot * (4 - g) / 4 / 3600).toFixed(1)}</text>`; }
  // 累積%線/80%基準線は工程が2つ以上のときだけ(1工程ではパレートにならない)
  if (n >= 2) { const y80 = yCum(80); s += `<line x1="${padL}" y1="${y80}" x2="${w - padR}" y2="${y80}" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="5 3"/><text x="${w - padR + 3}" y="${y80 + 3}" font-size="8.5" fill="#d97706">80%</text>`; }
  data.forEach((r, i) => {
    const bx = cx(i) - barW / 2, by = yBar(r.totalSec), bh = padT + plotH - by;
    const col = r.target > 0 ? (r.median <= r.target ? '#22c55e' : (r.median <= r.target * 1.1 ? '#eab308' : '#ef4444')) : '#3b82f6';
    s += `<rect x="${bx}" y="${by}" width="${barW}" height="${Math.max(0, bh)}" fill="${col}" rx="2"/>`;
    s += `<text x="${cx(i)}" y="${by - 12}" font-size="9" fill="#64748b" text-anchor="middle">${i + 1}</text>`; // 順位番号(モノクロでも序列が残る)
    s += `<text x="${cx(i)}" y="${by - 3}" font-size="8.5" fill="#334155" text-anchor="middle" font-weight="bold">${(r.totalSec / 3600).toFixed(1)}h</text>`;
    const lab = (r.stepTitle || '').length > 8 ? (r.stepTitle.slice(0, 7) + '…') : (r.stepTitle || '');
    s += `<text x="${cx(i)}" y="${padT + plotH + 13}" font-size="8.5" fill="#334155" text-anchor="end" transform="rotate(-30 ${cx(i)} ${padT + plotH + 13})">${svgEsc(lab)}</text>`;
  });
  if (n >= 2) {
    let path = ''; data.forEach((r, i) => { path += (i === 0 ? 'M' : 'L') + cx(i).toFixed(1) + ' ' + yCum(r.cumPct).toFixed(1) + ' '; });
    s += `<path d="${path}" fill="none" stroke="#ea580c" stroke-width="2"/>`;
    data.forEach((r, i) => { s += `<circle cx="${cx(i)}" cy="${yCum(r.cumPct)}" r="2.6" fill="#ea580c"/>` + (i % Math.ceil(n / 8) === 0 || i === n - 1 ? `<text x="${cx(i)}" y="${yCum(r.cumPct) - 5}" font-size="7.5" fill="#9a3412" text-anchor="middle">${r.cumPct}%</text>` : ''); });
    s += `<text x="${w - padR + 4}" y="${padT - 7}" font-size="9" fill="#9a3412" text-anchor="end">累積%</text>`;
  }
  s += `<text x="${padL - 4}" y="${padT - 7}" font-size="9" fill="#64748b">合計(h)</text>`;
  s += `<text x="${padL}" y="${h - 4}" font-size="8.5" fill="#94a3b8">棒=年間合計時間(色=目標比 緑◯/黄やや/赤超・番号=順位)・折線=累積% (左の工程ほど直す効果大)</text>`;
  return svgWrap(w, h, s);
};

// 個別値プロット(ばらつき): 横一本に全台の点+中央値の太線+目標の点線。少数nでも見やすい(箱ひげ/ヒスト不要)。
const svgStrip = (values, target, { w = 720, h = 130, fmt = pdcaFmtSec } = {}) => {
  const ds = (values || []).filter(v => v > 0); if (!ds.length) return '';
  const st = statsOf(ds);
  const padL = 16, padR = 16, baseY = Math.round(h * 0.56);
  let lo = Math.min(st.min, target > 0 ? target : st.min), hi = Math.max(st.max, target > 0 ? target : st.max);
  const span0 = hi - lo || 1; lo -= span0 * 0.1; hi += span0 * 0.1; if (hi <= lo) hi = lo + 1;
  const x = (v) => padL + (v - lo) / (hi - lo) * (w - padL - padR);
  const binW = (hi - lo) / 48, stk = {};
  const pts = ds.map(v => { const key = Math.round((v - lo) / binW); const sc = (stk[key] = (stk[key] || 0)); stk[key]++; return { v, cx: x(v), stack: sc }; });
  // 積層が高いと点が枠外に出るので、積層最大に応じてオフセットを縮める保険(調査指摘)
  const maxStack = Math.max(0, ...pts.map(p => p.stack));
  const off = Math.min(9, Math.max(4, (baseY - 26) / Math.max(1, maxStack)));
  let s = `<line x1="${padL}" y1="${baseY}" x2="${w - padR}" y2="${baseY}" stroke="#cbd5e1" stroke-width="1"/>`;
  if (st.q1 != null && st.q3 != null) s += `<rect x="${x(st.q1)}" y="${baseY - 13}" width="${Math.max(1, x(st.q3) - x(st.q1))}" height="26" fill="#3b82f6" opacity="0.12"/><text x="${(x(st.q1) + x(st.q3)) / 2}" y="${baseY - 16}" font-size="8" fill="#64748b" text-anchor="middle">多くの台がこの幅</text>`;
  if (target > 0) s += `<line x1="${x(target)}" y1="14" x2="${x(target)}" y2="${baseY + 7}" stroke="#e11d48" stroke-width="1.5" stroke-dasharray="3 3"/><text x="${x(target)}" y="11" font-size="9" fill="#e11d48" text-anchor="middle" font-weight="bold">目標 ${fmt(target)}</text>`;
  pts.forEach(p => { const over = target > 0 && p.v > target; s += `<circle cx="${p.cx}" cy="${baseY - p.stack * off}" r="4.2" fill="${over ? '#e11d48' : '#2563eb'}" opacity="0.85"/>`; });
  s += `<line x1="${x(st.median)}" y1="${baseY - 22}" x2="${x(st.median)}" y2="${baseY + 7}" stroke="#0f172a" stroke-width="3"/><text x="${Math.min(w - 34, Math.max(34, x(st.median)))}" y="${h - 6}" font-size="10" fill="#0f172a" text-anchor="middle" font-weight="bold">真ん中 ${fmt(st.median)}</text>`;
  s += `<text x="${x(st.min)}" y="${baseY + 19}" font-size="8" fill="#94a3b8" text-anchor="middle">${fmt(st.min)}</text><text x="${x(st.max)}" y="${baseY + 19}" font-size="8" fill="#94a3b8" text-anchor="middle">${fmt(st.max)}</text>`;
  return svgWrap(w, h, s);
};

// 月別推移(ランチャート): 中央値の折線+点+全体中央値の中心線。速くなっている/遅くなっているの傾向。
const svgTrend = (trend, target, { w = 720, h = 150, fmt = pdcaFmtSec } = {}) => {
  const d = (trend || []).filter(t => t.median > 0); if (d.length < 2) return '';
  const padL = 44, padR = 14, padT = 16, padB = 26, plotW = w - padL - padR, plotH = h - padT - padB;
  const vals = d.map(t => t.median).concat(target > 0 ? [target] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals); const sp = hi - lo || 1; lo -= sp * 0.12; hi += sp * 0.12; if (hi <= lo) hi = lo + 1;
  const x = (i) => padL + (d.length === 1 ? plotW / 2 : plotW * i / (d.length - 1));
  const y = (v) => padT + plotH - (v - lo) / (hi - lo) * plotH;
  const center = medianOf(d.map(t => t.median));
  let s = '';
  for (let g = 0; g <= 3; g++) { const yy = padT + plotH * g / 3; s += `<line x1="${padL}" y1="${yy}" x2="${w - padR}" y2="${yy}" stroke="#eef2f7"/><text x="${padL - 4}" y="${yy + 3}" font-size="8" fill="#94a3b8" text-anchor="end">${fmt(Math.round(hi - (hi - lo) * g / 3))}</text>`; }
  if (target > 0) s += `<line x1="${padL}" y1="${y(target)}" x2="${w - padR}" y2="${y(target)}" stroke="#e11d48" stroke-width="1" stroke-dasharray="3 3"/><text x="${w - padR}" y="${y(target) - 3}" font-size="8" fill="#e11d48" text-anchor="end">目標</text>`;
  s += `<line x1="${padL}" y1="${y(center)}" x2="${w - padR}" y2="${y(center)}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 2"/>`;
  let path = ''; d.forEach((t, i) => { path += (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(t.median).toFixed(1) + ' '; });
  s += `<path d="${path}" fill="none" stroke="#059669" stroke-width="2.2"/>`;
  d.forEach((t, i) => { s += `<circle cx="${x(i)}" cy="${y(t.median)}" r="3" fill="#059669"/><text x="${x(i)}" y="${y(t.median) - 6}" font-size="7.5" fill="#047857" text-anchor="middle">${fmt(t.median)}</text><text x="${x(i)}" y="${h - 8}" font-size="8" fill="#64748b" text-anchor="middle">${svgEsc(t.label)}</text>`; });
  return svgWrap(w, h, s);
};

// 横棒(作業者別など): ラベル+棒+値。速い順/小さい順。
const svgBars = (rows, { w = 720, rowH = 22, color = '#0d9488', fmt = pdcaFmtSec, max = 0, target = 0 } = {}) => {
  const d = (rows || []).filter(r => r.value > 0); if (!d.length) return '';
  const h = 12 + d.length * rowH, padL = 110, padR = 70, plotW = w - padL - padR;
  const mx = max || Math.max(...d.map(r => r.value), target > 0 ? target : 0);
  let s = '';
  // 共通基準=目標の縦線(これより右に出た人=目標未達がひと目で分かる: 調査指摘)
  if (target > 0 && target <= mx) { const tx = padL + target / mx * plotW; s += `<line x1="${tx}" y1="4" x2="${tx}" y2="${h - 4}" stroke="#e11d48" stroke-width="1.2" stroke-dasharray="3 3"/><text x="${tx}" y="${h - 1}" font-size="8" fill="#e11d48" text-anchor="middle">目標</text>`; }
  d.forEach((r, i) => {
    const yy = 8 + i * rowH; const bw = Math.max(2, r.value / mx * plotW);
    s += `<text x="${padL - 6}" y="${yy + rowH / 2 + 1}" font-size="9.5" fill="#334155" text-anchor="end">${svgEsc((r.label || '').length > 12 ? r.label.slice(0, 11) + '…' : r.label)}</text>`;
    s += `<rect x="${padL}" y="${yy + 3}" width="${bw}" height="${rowH - 8}" fill="${target > 0 && r.value > target ? '#e11d48' : color}" rx="2"/>`;
    s += `<text x="${padL + bw + 5}" y="${yy + rowH / 2 + 1}" font-size="9" fill="#475569">${fmt(r.value)}${r.n ? '・' + r.n + '台' : ''}</text>`;
  });
  return svgWrap(w, h, s);
};

// 要素別の内訳(積み上げ帯): 工程の「中身」の構成。一番長い要素=ボトルネック。合計時間も明記(調査指摘=100%帯だけにしない)。
const svgElement = (rows, { w = 720, fmt = pdcaFmtSec } = {}) => {
  const d = (rows || []).filter(r => r.median > 0); if (!d.length) return '';
  const total = d.reduce((s, r) => s + r.median, 0) || 1;
  const padL = 14, padR = 14, barY = 26, barH = 30, plotW = w - padL - padR;
  const palette = ['#2563eb', '#0ea5e9', '#14b8a6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'];
  let x = padL, s = `<text x="${padL}" y="18" font-size="9.5" fill="#334155" font-weight="bold">要素の合計 ${fmt(total)}（一番長い要素＝ボトルネック）</text>`;
  d.forEach((r, i) => { const segW = r.median / total * plotW; const col = palette[i % palette.length];
    s += `<rect x="${x.toFixed(1)}" y="${barY}" width="${segW.toFixed(1)}" height="${barH}" fill="${col}"/>`;
    if (segW > 34) s += `<text x="${(x + segW / 2).toFixed(1)}" y="${barY + barH / 2 + 3}" font-size="9" fill="#ffffff" text-anchor="middle" font-weight="bold">${r.sharePct}%</text>`;
    x += segW;
  });
  // 凡例(折り返し)
  let lx = padL, ly = barY + barH + 14;
  d.forEach((r, i) => { const col = palette[i % palette.length]; const label = `${svgEsc(r.label)} ${fmt(r.median)}`; const wEst = 16 + label.length * 7.2;
    if (lx + wEst > w - padR) { lx = padL; ly += 16; }
    s += `<rect x="${lx}" y="${ly - 8}" width="9" height="9" fill="${col}"/><text x="${lx + 13}" y="${ly}" font-size="8.8" fill="#334155">${label}</text>`;
    lx += wEst;
  });
  return svgWrap(w, barY + barH + 14 + (ly - (barY + barH + 14)) + 14, s);
};

// SVG文字列→PNG dataURL (Excel埋め込み用)。canvasに描いて2倍解像度で出力。失敗時 null。
const svgToPng = (svg, w, h) => new Promise((resolve) => {
  try {
    if (!svg) { resolve(null); return; }
    const img = new Image();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      try {
        const scale = 2, canvas = document.createElement('canvas');
        canvas.width = w * scale; canvas.height = h * scale;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale); ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL('image/png');
        URL.revokeObjectURL(url); resolve(out);
      } catch { URL.revokeObjectURL(url); resolve(null); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  } catch { resolve(null); }
});

export { svgPareto, svgStrip, svgTrend, svgBars, svgElement, svgToPng };
