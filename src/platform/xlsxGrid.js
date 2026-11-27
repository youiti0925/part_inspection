// 目的: 「裏方(画面なし) → xlsx(Google スプレッドシート由来など ExcelJS で読めない物)を JSZip で直に読む」 列の記号 "B3" を {col,row} にする小関数と、指定シート(無ければ先頭)を「1始まり行×1始まり列」の文字列の表にする読み手
// 入力: xlsxRefToRC_pl(ref)・readXlsxGridWithJSZip_pl(buf, 優先するシート名)
// 出力: {col,row} / 文字列の表(読むだけ・書き込み無し)
// 呼ぶ人: src/App.jsx(入荷登録の取り込み・進捗表の読み)・src/features/analytics/KpiDetailView.jsx(進捗表から月次の読み)
// 触る外の物: JSZip(platform/jszipLoader.js 経由)・DOMParser(ブラウザの部品)。ネットも Firestore も触らない
// 確かめ方: npm test・verify-move-proof・エミュレータで進捗表・入荷登録の取り込み(未実施なら README に書く)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { loadJSZip } from './jszipLoader.js';

// ===== ExcelJS が読めない xlsx (Google スプレッドシート由来など) のフォールバック (製品から移植) =====
// 列参照 "B3" → { col:2, row:3 }
const xlsxRefToRC_pl = (ref) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref || '');
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { col: c, row: parseInt(m[2], 10) };
};

// JSZip + DOMParser で xlsx を直接読み、指定シート(無ければ先頭)を「1始まり行×1始まり列」の文字列グリッドにする。
const readXlsxGridWithJSZip_pl = async (buf, preferredSheetName) => {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(buf);
  const readXml = async (p) => { const f = zip.file(p); return f ? await f.async('string') : null; };
  const parser = new DOMParser();
  const RELNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const shared = [];
  const sstXml = await readXml('xl/sharedStrings.xml');
  if (sstXml) {
    const sdoc = parser.parseFromString(sstXml, 'application/xml');
    sdoc.querySelectorAll('si').forEach(si => {
      let text = '';
      si.querySelectorAll('t').forEach(t => { text += t.textContent || ''; });
      shared.push(text);
    });
  }
  const wbXml = await readXml('xl/workbook.xml');
  if (!wbXml) throw new Error('workbook.xml が見つかりません');
  const wdoc = parser.parseFromString(wbXml, 'application/xml');
  const relsXml = await readXml('xl/_rels/workbook.xml.rels');
  const relMap = {};
  if (relsXml) {
    const rdoc = parser.parseFromString(relsXml, 'application/xml');
    rdoc.querySelectorAll('Relationship').forEach(r => { relMap[r.getAttribute('Id')] = r.getAttribute('Target'); });
  }
  const sheetEls = [...wdoc.getElementsByTagName('sheet')];
  const ridOf = (el) => el.getAttributeNS(RELNS, 'id') || el.getAttribute('r:id') || el.getAttribute('id');
  let chosen = (preferredSheetName && sheetEls.find(s => s.getAttribute('name') === preferredSheetName)) || sheetEls[0];
  let targetPath = 'xl/worksheets/sheet1.xml';
  if (chosen) {
    let tgt = relMap[ridOf(chosen)];
    if (tgt) {
      tgt = tgt.replace(/^\.\//, '');
      targetPath = tgt.startsWith('/') ? tgt.slice(1) : (tgt.startsWith('xl/') ? tgt : 'xl/' + tgt);
    }
  }
  let sheetXml = await readXml(targetPath);
  if (!sheetXml) sheetXml = await readXml('xl/worksheets/sheet1.xml');
  if (!sheetXml) throw new Error('シートXMLが見つかりません');
  const doc = parser.parseFromString(sheetXml, 'application/xml');
  const grid = [];
  const rowEls = doc.getElementsByTagName('row');
  for (let ri = 0; ri < rowEls.length; ri++) {
    const rowEl = rowEls[ri];
    const rNum = parseInt(rowEl.getAttribute('r'), 10) || (ri + 1);
    const cells = [];
    const cEls = rowEl.getElementsByTagName('c');
    for (let ci = 0; ci < cEls.length; ci++) {
      const cEl = cEls[ci];
      const pos = xlsxRefToRC_pl(cEl.getAttribute('r'));
      const colNum = pos ? pos.col : (ci + 1);
      const type = cEl.getAttribute('t');
      let val = '';
      const vEl = cEl.getElementsByTagName('v')[0];
      const isEl = cEl.getElementsByTagName('is')[0];
      if (type === 's') { const idx = parseInt(vEl ? vEl.textContent : '', 10); val = (shared[idx] != null) ? shared[idx] : ''; }
      else if (type === 'inlineStr' && isEl) { const ts = isEl.getElementsByTagName('t'); for (let k = 0; k < ts.length; k++) val += ts[k].textContent || ''; }
      else { val = vEl ? (vEl.textContent || '') : ''; }
      cells[colNum] = val;
    }
    grid[rNum] = cells;
  }
  return grid;
};

export { xlsxRefToRC_pl, readXlsxGridWithJSZip_pl };
