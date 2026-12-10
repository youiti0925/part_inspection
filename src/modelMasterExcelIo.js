// 目的: 「裏方(画面なし) → 品目マスタの xlsx の書き出し・読み込み」 品目マスタの行(modelMasterExcel.js)を xlsx にする/xlsx から文字の行に戻す。見た目は「全テンプレExcel」と同じ(題・説明・青い列名・4行目から)
// 入力: 書き出し=masters・templates・modelTemplates / 読み込み=File(.xlsx)
// 出力: 書き出し=xlsx のダウンロード(1回)・読み込み={ rows:[{rowNo,cells}], missing:[足りない列名] }
// 呼ぶ人: src/ModelMasterExcelBar.jsx
// 触る外の物: ExcelJS(動的 import)・ブラウザのダウンロード(a タグ)。ネットも Firebase も触らない
// 確かめ方: npm test(modelMasterExcelIo.test.mjs の往復)・エミュレータの品目マスタ画面
import { MM_COLS, MM_XLSX_SHEET, MM_XLSX_HEADER_ROW, MM_XLSX_FIRST_ROW, MM_EXPLAIN, masterToRows } from './domain/modelMasterExcel.js';
// ExcelJS は動的 import(初回バンドルから外す・App.jsx の loadExcelJS と同じ作り)
let _ExcelJS = null;
const loadExcelJS = async () => { if (_ExcelJS) return _ExcelJS; const mod = await import('exceljs'); _ExcelJS = mod.default || mod; return _ExcelJS; };

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const headNorm = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, '').replace(/[(（][^)）]*[)）]/g, '').replace(/\u3000/g, '');

/** セルの値→文字(数式は計算結果・リンクは字・リッチテキストはつなぐ。全テンプレExcelの読み方と同じ) */
export const cellText = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (v.text != null) return String(v.text);
    if (v.result != null) return String(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if (v.hyperlink) return String(v.text || v.hyperlink);
    if (v.formula) return '=' + v.formula; // 計算結果の無い数式は「数式のまま」として判定側が断る
    return '';
  }
  return String(v);
};

/** 列名の行を探す(3行目が普通・ずれても最初の10行から探す)。見つけたら {headerRow, colOf:{key:列番号}} */
export const findHeader = (cellsAt, maxRow = 10, maxCol = 40) => {
  const order = [MM_XLSX_HEADER_ROW, ...Array.from({ length: maxRow }, (_, i) => i + 1).filter((r) => r !== MM_XLSX_HEADER_ROW)];
  for (const r of order) {
    const colOf = {};
    for (let c = 1; c <= maxCol; c++) {
      const t = headNorm(cellsAt(r, c)); if (!t) continue;
      const col = MM_COLS.find((x) => headNorm(x.head) === t);
      if (col && colOf[col.key] == null) colOf[col.key] = c;
    }
    if (colOf.model != null && colOf.templateId != null) return { headerRow: r, colOf };
  }
  return null;
};

/** 品目マスタ → ExcelJS のブックを組む(ダウンロードと試験で共通) */
export const buildModelMasterWorkbook = (ExcelJS, { masters, templates, modelTemplates }) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(MM_XLSX_SHEET);
  const thin = { style: 'thin', color: { argb: 'FF000000' } };
  const bd = { top: thin, bottom: thin, left: thin, right: thin };
  const NC = MM_COLS.length;
  ws.mergeCells(1, 1, 1, NC);
  const t1 = ws.getCell('A1'); t1.value = '品目マスタ一覧（まとめて編集用）'; t1.font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, NC);
  const t2 = ws.getCell('A2'); t2.value = MM_EXPLAIN; t2.font = { italic: true, size: 9, color: { argb: 'FF666666' } };
  ws.getRow(2).height = 80; t2.alignment = { vertical: 'middle', wrapText: true };
  const hr = ws.getRow(MM_XLSX_HEADER_ROW);
  MM_COLS.forEach((col, i) => {
    const c = hr.getCell(i + 1); c.value = col.head; c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: col.lock ? 'FF64748B' : 'FF2563EB' } }; // 灰=変えない列・青=編集する列
    c.border = bd; c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    ws.getColumn(i + 1).width = col.width;
  });
  hr.height = 32;
  const rows = masterToRows({ masters, templates, modelTemplates });
  rows.forEach((r, ri) => {
    const row = ws.getRow(MM_XLSX_FIRST_ROW + ri);
    MM_COLS.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      const raw = r[col.key];
      cell.value = /^\d+$/.test(raw) || /^-\d+$/.test(raw) ? (col.key.endsWith('DaysBefore') || col.key === 'daysBefore' ? Number(raw) : raw) : raw; // 日数は数として・規格番号などは文字のまま
      cell.border = bd; cell.alignment = { vertical: 'middle', wrapText: col.key === 'disabledSteps' || col.key === 'note' };
      if (col.lock) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    });
  });
  ws.views = [{ state: 'frozen', ySplit: MM_XLSX_HEADER_ROW, xSplit: 1 }];
  return { wb, count: rows.length };
};

export const downloadModelMasterXlsx = async (data) => {
  const ExcelJS = await loadExcelJS();
  const { wb, count } = buildModelMasterWorkbook(ExcelJS, data);
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: XLSX_MIME }), '品目マスタ一覧.xlsx');
  return count;
};

export const downloadBlob = (blob, name) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};

/** xlsx(File か ArrayBuffer) → { rows, missing } 。列名の行が無ければ例外 */
export const readModelMasterXlsx = async (file) => {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(file && typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : file);
  const ws = wb.getWorksheet(MM_XLSX_SHEET) || wb.getWorksheet(1);
  if (!ws) throw new Error('シートが見つかりません');
  const h = findHeader((r, c) => cellText(ws.getRow(r).getCell(c).value));
  if (!h) throw new Error('列名の行(「品目コード」「テンプレID」)が見つかりません。「品目マスタを Excel でダウンロード」したファイルを使ってください');
  const rows = [];
  ws.eachRow((row, idx) => {
    if (idx <= h.headerRow) return;
    const cells = {};
    for (const [key, c] of Object.entries(h.colOf)) cells[key] = cellText(row.getCell(c).value);
    rows.push({ rowNo: idx, cells });
  });
  const missing = MM_COLS.filter((c) => h.colOf[c.key] == null && !c.lock).map((c) => c.head);
  return { rows, missing };
};
