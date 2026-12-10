// 目的: 「裏方(画面なし) → 品目マスタの Excel 一括編集」 品目マスタ⇄Excelの行 の変換と、取り込みの判定(新規/更新/変更なし/エラー・変えた中身の一覧)を決める純関数
// 入力: masters(settings.modelMasters)・templates(共通テンプレ)・modelTemplates(品目コード専用テンプレ)・Excel の行(文字だけ)
// 出力: 書き出す行 masterToRows / 取り込みの計画 planModelMasterImport(次の品目マスタ全体・件数・変更一覧・エラー行)。何も書かない(書くのは呼ぶ側の saveSettings 1回)
// 呼ぶ人: src/ModelMasterExcelBar.jsx(画面)・src/modelMasterExcelIo.js(xlsx の読み書き)
// 触る外の物: なし(React も firebase も exceljs も読まない)
// 確かめ方: npm test(src/domain/__tests__/modelMasterExcel.test.mjs)
//
// Excel にする範囲: 1行 = 品目コード × テンプレ割り当て(settings.modelMasters[品目コード].templates[] の1件)。
//   鍵(変更しない) = 品目コード + テンプレID / 参考(変えても無視) = テンプレ名・品目コード専用テンプレの有無
//   編集できる = 品質規格番号・改訂・日数4つ・該当なしの工程(stepProfile の enabled:false)・品目コードの備考(各品目コードの最初の行)
//   Excel にしない(取り込んでも触らない・そのまま残す) = 旧規格由来の公差/条件(measurementOverrides/measurementConditions)・初期値・チェック項目・stepProfile の enabled 以外・作成日時
//   品目コード専用テンプレ(model_templates)の中身(工程の編集)は Excel にしない(画面の「編集」から)。有無だけ参考列に出す
// 削除は取り込みでは起きない(Excel に無い品目コード・テンプレ割り当ては残る)。品目コードの変更はしない(鍵=別の品目コードとして新規になる)。
import { deepCopyPlain } from './modelMasterCopy.js';

export const MM_XLSX_SHEET = '品目マスタ';
export const MM_XLSX_HEADER_ROW = 3; // 1行目=題・2行目=説明・3行目=列名・4行目から中身(全テンプレExcelと同じ)
export const MM_XLSX_FIRST_ROW = 4;
export const MM_DAY_MIN = -365;
export const MM_DAY_MAX = 365;
export const MM_DAY_KEYS = ['entryDaysBefore', 'shipDaysBefore', 'dueDaysBefore', 'daysBefore'];

/** 列(左から順)。lock=鍵・参考の列(変えても反映しない) */
export const MM_COLS = [
  { key: 'model', head: '品目コード', lock: true, width: 20 },
  { key: 'templateId', head: 'テンプレID', lock: true, width: 18 },
  { key: 'templateName', head: 'テンプレ名(参考)', lock: true, width: 24 },
  { key: 'standardNo', head: '品質規格番号', width: 16 },
  { key: 'revision', head: '改訂', width: 8 },
  { key: 'entryDaysBefore', head: '入荷〜検査締切の日数', width: 13 },
  { key: 'shipDaysBefore', head: '検査締切〜出荷日の日数', width: 13 },
  { key: 'dueDaysBefore', head: '検査締切〜納期(Excel)の日数', width: 15 },
  { key: 'daysBefore', head: '入荷日〜仮の検査締切の日数', width: 15 },
  { key: 'disabledSteps', head: '該当なしの工程', width: 30 },
  { key: 'dedicated', head: '品目コード専用テンプレ(参考)', lock: true, width: 14 },
  { key: 'note', head: '品目コードの備考', width: 30 },
];
const DAY_LABEL = { entryDaysBefore: '入荷〜検査締切の日数', shipDaysBefore: '検査締切〜出荷日の日数', dueDaysBefore: '検査締切〜納期(Excel)の日数', daysBefore: '入荷日〜仮の検査締切の日数' };

export const MM_EXPLAIN = '※この行より下を編集→「品目マスタ まとめて取込」で反映(確認の窓が出ます)。●1行=1つの品目コードの1つのテンプレ。●品目コード・テンプレIDは変更しない(鍵です。変えると別の品目コードとして新規になります)。●新しい行=品目コード+テンプレIDを書く(テンプレIDは「全テンプレExcel」か画面で確認)。テンプレIDが空で品目コードだけの行=品目コードだけ登録。'
  + '●日数は整数(' + MM_DAY_MIN + '〜' + MM_DAY_MAX + ')。空欄=既定に戻す。●該当なしの工程=「3:工程名」を改行で並べる(番号は工程の順・工程名だけでも可)。空欄=全部使う。●備考は各品目コードの最初の行に書く(空欄では消えません)。●Excelに無い品目コード・テンプレは削除されません(削除は画面で)。●品目コード専用テンプレの中身・公差・チェック項目はここでは編集しません(そのまま残ります)。';

// ---- 文字の掃除 -------------------------------------------------------------
const ZW = /[\u200b-\u200d\u2060\ufeff]/g;
/** セルの値→文字。前後の空白(全角・NBSP含む)と見えない文字を取る。null/undefined は ''。 */
export const cleanText = (v) => (v == null ? '' : String(v)).replace(ZW, '').replace(/\r\n?/g, '\n').trim();
const cleanLine = (v) => cleanText(v).replace(/\s*\n\s*/g, ' ');
const hasControlChar = (t) => [...t].some((ch) => ch.charCodeAt(0) < 32);
const nfkc = (s) => s.normalize('NFKC');
const looseKey = (s) => nfkc(String(s || '')).toLowerCase().replace(/[\s\u3000_\-\u2010-\u2015]/g, '');

/** 日数の字→ {ok, value(null=空欄)} */
export const parseDays = (raw) => {
  const s = nfkc(cleanLine(raw)).replace(/,/g, '');
  if (s === '') return { ok: true, value: null };
  if (/^=/.test(s)) return { ok: false, reason: '数式のまま(=で始まる)は取り込めません。値にしてください' };
  if (!/^[+-]?\d+(\.0+)?$/.test(s)) return { ok: false, reason: `日数「${s}」が整数ではありません` };
  const n = parseInt(s, 10);
  if (n < MM_DAY_MIN || n > MM_DAY_MAX) return { ok: false, reason: `日数「${s}」が範囲(${MM_DAY_MIN}〜${MM_DAY_MAX})の外です` };
  return { ok: true, value: n };
};

// ---- 工程(使う/該当なし) ----------------------------------------------------
/** この品目コード×テンプレで画面に出る工程(品目コード専用テンプレに工程があればそれ・無ければ共通テンプレ) */
export const effectiveSteps = (templates, modelTemplates, model, templateId) => {
  const ded = (Array.isArray(modelTemplates) ? modelTemplates : []).find((d) => d && d.model === model && d.templateId === templateId);
  if (ded && Array.isArray(ded.steps) && ded.steps.length > 0) return ded.steps;
  const tpl = (Array.isArray(templates) ? templates : []).find((t) => t && t.id === templateId);
  return tpl && Array.isArray(tpl.steps) ? tpl.steps : [];
};
const stepTitle = (s) => cleanLine(s && s.title);
const disabledIdsOf = (entry) => Object.entries((entry && entry.stepProfile) || {}).filter(([, p]) => p && p.enabled === false).map(([id]) => id);
/** 該当なしの工程 → セルの字(「番号:工程名」を改行で) */
export const disabledStepsText = (entry, steps) => {
  const off = new Set(disabledIdsOf(entry));
  return steps.map((s, i) => (off.has(s && s.id) ? `${i + 1}:${stepTitle(s)}` : null)).filter(Boolean).join('\n');
};
const disabledNamesOf = (entry, steps) => {
  const off = new Set(disabledIdsOf(entry));
  return steps.filter((s) => off.has(s && s.id)).map(stepTitle);
};
/** セルの字 → {ok, ids:Set} (工程名が無い/複数は ok:false) */
export const parseDisabledSteps = (raw, steps) => {
  const toks = cleanText(raw).split(/[\n;；]+/).map(cleanLine).filter(Boolean);
  const ids = new Set();
  for (const tok of toks) {
    if (/^=/.test(tok)) return { ok: false, reason: '数式のまま(=で始まる)は取り込めません。値にしてください' };
    const m = nfkc(tok).match(/^(\d+)\s*[:.]\s*(.+)$/);
    const wantName = m ? cleanLine(tok.slice(tok.search(/[:：.．]/) + 1)) : tok;
    const byNo = m ? steps[parseInt(m[1], 10) - 1] : null;
    if (byNo && stepTitle(byNo) === wantName && byNo.id) { ids.add(byNo.id); continue; }
    let same = steps.filter((s) => stepTitle(s) === wantName && s.id);
    if (same.length === 0 && m) same = steps.filter((s) => stepTitle(s) === tok && s.id); // 「2.5mm 確認」のように工程名が数字で始まる時
    if (same.length === 1) { ids.add(same[0].id); continue; }
    if (same.length > 1) return { ok: false, reason: `該当なしの工程「${wantName}」と同じ名前の工程が${same.length}つあります(「番号:工程名」で書いてください)` };
    return { ok: false, reason: `該当なしの工程「${wantName}」がこのテンプレの工程にありません` };
  }
  return { ok: true, ids };
};

// ---- マスタ → 行 ------------------------------------------------------------
const dayCell = (v) => (v == null || v === '' ? '' : String(v));
/** 品目マスタ → Excel の行(文字だけ)。Excel に無い物を作らない・品目コード順・テンプレは登録順 */
export const masterToRows = ({ masters, templates, modelTemplates }) => {
  const ms = masters && typeof masters === 'object' ? masters : {};
  const rows = [];
  for (const model of Object.keys(ms).filter((k) => ms[k] && typeof ms[k] === 'object').sort((a, b) => a.localeCompare(b, 'ja'))) {
    const m = ms[model];
    const entries = (Array.isArray(m.templates) ? m.templates : []).filter((e) => e && typeof e === 'object');
    const base = { model, note: typeof m.note === 'string' ? m.note : '' };
    if (entries.length === 0) { rows.push({ ...blankRow(), ...base }); continue; }
    entries.forEach((e, i) => {
      const steps = effectiveSteps(templates, modelTemplates, model, e.templateId || '');
      const tpl = (templates || []).find((t) => t && t.id === e.templateId);
      const ded = (modelTemplates || []).find((d) => d && d.model === model && d.templateId === e.templateId);
      rows.push({
        ...blankRow(), model, templateId: e.templateId || '', templateName: tpl ? (tpl.name || '') : (e.templateId ? '(テンプレが見つかりません)' : ''),
        standardNo: e.standardNo == null ? '' : String(e.standardNo), revision: e.revision == null ? '' : String(e.revision),
        entryDaysBefore: dayCell(e.entryDaysBefore), shipDaysBefore: dayCell(e.shipDaysBefore), dueDaysBefore: dayCell(e.dueDaysBefore), daysBefore: dayCell(e.daysBefore),
        disabledSteps: disabledStepsText(e, steps),
        dedicated: ded ? `あり(${Array.isArray(ded.steps) ? ded.steps.length : 0}工程)` : '',
        note: i === 0 ? base.note : '',
      });
    });
  }
  return rows;
};
const blankRow = () => Object.fromEntries(MM_COLS.map((c) => [c.key, '']));

// ---- 取り込みの計画 ---------------------------------------------------------
const fmtDay = (v) => (v == null ? '(空=既定)' : `${v}日`);
const fmtStr = (v) => (v === '' || v == null ? '(空)' : String(v));
const eqDay = (a, b) => (a == null || a === '' ? null : Number(a)) === (b == null || b === '' ? null : Number(b));

/**
 * 取り込みの計画を作る(何も書かない)。
 * @param rows [{ rowNo, cells:{ key: 文字 } }] cells に無い key=その列が Excel に無い=触らない
 * @returns { nextMasters, counts:{created,updated,unchanged,errors}, newModels, changes, errors, warnings, changedModels }
 *   nextMasters = 今の品目マスタ全部 + 変えた品目コード(Excel に無い品目コードは一切消さない)
 */
export const planModelMasterImport = ({ masters, templates, modelTemplates, rows, now }) => {
  const ms = masters && typeof masters === 'object' ? masters : {};
  const work = { ...ms }; // 触る品目コードだけ深いコピーに差し替える
  const tplIds = new Set((templates || []).filter((t) => t && t.id).map((t) => t.id));
  const touched = new Set();
  const errors = []; const changes = []; const warnings = []; const newModels = [];
  const counts = { created: 0, updated: 0, unchanged: 0, errors: 0 };
  const err = (rowNo, reason) => { errors.push({ rowNo, reason }); counts.errors++; };

  // 1) 行を読む(空行は飛ばす)
  const EDIT_KEYS = ['standardNo', 'revision', ...MM_DAY_KEYS, 'disabledSteps'];
  const items = [];
  for (const r of (Array.isArray(rows) ? rows : [])) {
    const c = (r && r.cells) || {};
    const has = (k) => Object.prototype.hasOwnProperty.call(c, k);
    const all = MM_COLS.map((col) => cleanText(c[col.key])).filter((x) => x !== '');
    if (all.length === 0) continue;
    items.push({ rowNo: r.rowNo, c, has, model: cleanLine(c.model), templateId: cleanLine(c.templateId), reasons: [] });
  }
  // 2) 1行ずつの形の確認
  for (const it of items) {
    const { c, has } = it;
    if (!it.model) it.reasons.push('品目コードが空です');
    else if (it.model.length > 100 || hasControlChar(it.model)) it.reasons.push('品目コードが長すぎるか使えない文字があります');
    if (/^=/.test(it.model) || /^=/.test(it.templateId)) it.reasons.push('数式のまま(=で始まる)は取り込めません。値にしてください');
    for (const k of ['standardNo', 'revision', 'note']) {
      if (has(k) && /^=/.test(cleanText(c[k]))) it.reasons.push('数式のまま(=で始まる)は取り込めません。値にしてください');
    }
    it.days = {};
    for (const k of MM_DAY_KEYS) {
      if (!has(k)) continue;
      const p = parseDays(c[k]);
      if (!p.ok) it.reasons.push(`${DAY_LABEL[k]}: ${p.reason}`); else it.days[k] = p.value;
    }
    it.hasData = EDIT_KEYS.some((k) => has(k) && cleanText(c[k]) !== '');
    it.modelOnly = !it.templateId && !it.hasData;
  }
  // 3) 同じ 品目コード×テンプレ が2行以上(どちらを採るか決められない→両方エラー)
  const seen = new Map();
  for (const it of items) {
    if (it.modelOnly || it.reasons.length || !it.model) continue;
    const k = it.model + '\u0000' + it.templateId; (seen.get(k) || seen.set(k, []).get(k)).push(it);
  }
  for (const list of seen.values()) {
    if (list.length > 1) list.forEach((it) => it.reasons.push(`同じ品目コード×テンプレIDの行が重複しています(${list.map((x) => x.rowNo + '行目').join('・')})`));
  }
  // 4) 同じ品目コードの備考が行ごとに違う
  const noteOf = new Map();
  for (const it of items) {
    if (it.reasons.length || !it.has('note')) continue;
    const n = cleanText(it.c.note); if (!n) continue;
    if (!noteOf.has(it.model)) noteOf.set(it.model, n);
    else if (noteOf.get(it.model) !== n) it.reasons.push('品目コードの備考が、同じ品目コードの別の行と違います(最初の行の備考だけにしてください)');
  }
  // 5) 反映の計画
  for (const it of items) {
    if (it.reasons.length) { err(it.rowNo, it.reasons.join('／')); continue; }
    const { model, templateId, c, has } = it;
    const exists = Object.prototype.hasOwnProperty.call(ms, model) && ms[model] && typeof ms[model] === 'object';
    const lines = [];
    const tplName = (templates || []).find((t) => t && t.id === templateId)?.name || '';
    let kind = 'unchanged';
    const note = has('note') ? cleanText(c.note) : '';
    // 新規チェック(エラーなら何も触らない)
    let curEntry = null; let idx = -1;
    if (exists) {
      const list = Array.isArray(ms[model].templates) ? ms[model].templates : [];
      idx = list.findIndex((e) => e && typeof e === 'object' && (e.templateId || '') === templateId);
      curEntry = idx >= 0 ? list[idx] : null;
    }
    if (!it.modelOnly && !curEntry) {
      if (!templateId) { err(it.rowNo, 'テンプレIDが空です(品目コードだけ登録するなら他の列も空に)'); continue; }
      if (!tplIds.has(templateId)) { err(it.rowNo, `テンプレID「${templateId}」が存在しません`); continue; }
    }
    // 工程(該当なし)
    let nextProfile = null; let dsLine = null;
    if (!it.modelOnly && has('disabledSteps')) {
      const steps = effectiveSteps(templates, modelTemplates, model, templateId);
      const before = curEntry ? disabledStepsText(curEntry, steps) : '';
      if (cleanText(c.disabledSteps) !== before) {
        const p = parseDisabledSteps(c.disabledSteps, steps);
        if (!p.ok) { err(it.rowNo, p.reason); continue; }
        const cur = { ...((curEntry && curEntry.stepProfile) || {}) };
        for (const s of steps) {
          if (!s || !s.id) continue;
          const wantOff = p.ids.has(s.id); const isOff = !!(cur[s.id] && cur[s.id].enabled === false);
          if (wantOff && !isOff) cur[s.id] = { ...(cur[s.id] || {}), enabled: false };
          else if (!wantOff && isOff) { const q = { ...cur[s.id] }; delete q.enabled; if (Object.keys(q).length) cur[s.id] = q; else delete cur[s.id]; }
        }
        nextProfile = cur;
        const after = steps.filter((s) => p.ids.has(s.id)).map(stepTitle);
        const bef = curEntry ? disabledNamesOf(curEntry, steps) : [];
        if (bef.join('\n') !== after.join('\n')) dsLine = `該当なしの工程: ${bef.length ? bef.join('、') : '(なし)'} → ${after.length ? after.join('、') : '(なし)'}`;
        else nextProfile = null;
      }
    }
    // 品目コード(新規/備考)。まず作業用の写し(cand)に書き、本当に変わった時だけ work に採る(変わらない品目コードは元の物のまま)
    let isNewModel = false;
    const wasTouched = touched.has(model);
    const cand = wasTouched ? work[model] : (exists ? deepCopyPlain(ms[model]) : { model, note: '', createdAt: now, updatedAt: now, templates: [] });
    if (!Array.isArray(cand.templates)) cand.templates = [];
    if (!exists && !wasTouched) {
      const sim = looseKey(model);
      const near = Object.keys(ms).find((k) => looseKey(k) === sim);
      if (near) warnings.push(`${it.rowNo}行目: 品目コード「${model}」は既にある「${near}」と大文字小文字・全角半角・空白・ハイフンだけの違いです(別の品目コードとして新規登録されます。同じ品目コードなら Excel の品目コードを直してください)`);
      newModels.push(model); kind = 'new'; isNewModel = true;
    }
    if (has('note') && note && note !== (typeof cand.note === 'string' ? cand.note : '')) {
      lines.push(`品目コードの備考: ${fmtStr(cand.note)} → ${note}`); cand.note = note; if (kind === 'unchanged') kind = 'update';
    }
    // テンプレ割り当て
    if (!it.modelOnly) {
      const list = cand.templates;
      const ei = list.findIndex((x) => x && typeof x === 'object' && (x.templateId || '') === templateId);
      const isNew = ei < 0;
      const e = isNew ? { templateId, standardNo: '', revision: '' } : list[ei];
      const before = { ...e };
      const set = (k, label, v, fmt) => {
        const strKey = k === 'standardNo' || k === 'revision';
        const was = isNew ? (strKey ? '' : null) : (before[k] == null ? (strKey ? '' : null) : before[k]);
        const same = strKey ? String(was) === String(v) : eqDay(was, v);
        if (same) return;
        e[k] = v; lines.push(isNew ? `${label}: ${fmt(v)}` : `${label}: ${fmt(was)} → ${fmt(v)}`);
      };
      if (has('standardNo')) set('standardNo', '品質規格番号', cleanLine(c.standardNo), fmtStr);
      if (has('revision')) set('revision', '改訂', cleanLine(c.revision), fmtStr);
      for (const k of MM_DAY_KEYS) if (has(k)) { const v = it.days[k]; if (!(isNew && v == null)) set(k, DAY_LABEL[k], v, fmtDay); }
      if (nextProfile) { if (Object.keys(nextProfile).length) e.stepProfile = nextProfile; else delete e.stepProfile; if (dsLine) lines.push(dsLine); }
      if (isNew) { list.push(e); kind = 'new'; lines.unshift('テンプレ割り当てを新規に追加'); }
      else if (lines.length && kind === 'unchanged') kind = 'update';
    }
    if (isNewModel) lines.unshift('品目コードを新規に登録');
    if (lines.length) { work[model] = cand; touched.add(model); }
    if (kind === 'new') counts.created++;
    else if (kind === 'update' || lines.length) { counts.updated++; kind = 'update'; }
    else counts.unchanged++;
    if (kind !== 'unchanged') changes.push({ rowNo: it.rowNo, model, templateId, templateName: tplName, kind, lines });
  }
  for (const m of touched) { work[m] = { ...work[m], updatedAt: now }; }
  return { nextMasters: work, counts, newModels, changes, errors, warnings, changedModels: [...touched] };
};
