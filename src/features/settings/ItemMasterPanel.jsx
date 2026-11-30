// 目的: 「マスタ設定 → 品目マスタ(品目コードと品名の登録)」 品目コードと品名の名簿を足す・直す・消す画面(ロットに在って未登録の品目も拾う)
// 入力: props(lots・itemMaster・saveSettings)
// 出力: 画面(登録済み一覧・未登録の品目・追加と編集の入力欄)。設定 itemMaster の保存は渡された saveSettings が行う
// 呼ぶ人: src/App.jsx の TemplatesView(マスタ設定の品目マスタの札)
// 触る外の物: 設定の保存は渡された saveSettings に任せる(消す時は配列パス __deleteMapKeys で消す・品目コードにドットが入るため)
// 確かめ方: npm test・verify-move-proof・エミュレータのマスタ設定(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { Tag, Download, Upload, Plus, AlertTriangle, AlertOctagon, Save, Pencil, Trash2 } from 'lucide-react';
import { normalizeItemCode, normalizeItemName, normalizeItemMaster, itemMasterRows, unregisteredItems, itemNameConflicts, withItem, withoutItem } from '../../domain/itemMaster.js';
import { loadExcelJS } from '../../platform/excelJsLoader.js';

// 🏷 品目名簿 (品目コード → 品名)。2026-09-21
//   清水さん「型式が品目コード(部品単体のコード)と品名という品目テキストになったぐらいで、
//            品目テキストという枠が必要なぐらいかなって思ってる」
//   🚨 直す前は settings.itemMaster を **読む所が3箇所あるのに書く所が1つも無かった**。
//      名簿は「在るのに永久に空」で、品名は毎回手打ち → 同じ品目コードでも人によって品名がばらついていた。
//   ⚠ 品目コードにはドットが入る (MB-200.5)。消す時は必ず配列パス(__deleteMapKeys)で。
const ItemMasterPanel = ({ lots = [], itemMaster = {}, saveSettings }) => {
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState(null);   // { code, name } 編集中の1行
  const [draft, setDraft] = useState({});         // 未登録の行に打ち込んだ品名 { [code]: name }
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  const rows = useMemo(() => itemMasterRows(itemMaster, lots), [itemMaster, lots]);
  const missing = useMemo(() => unregisteredItems(itemMaster, lots), [itemMaster, lots]);
  const conflicts = useMemo(() => itemNameConflicts(itemMaster, lots), [itemMaster, lots]);

  const put = async (code, name, tag) => {
    const next = withItem(itemMaster, code, name);
    if (!next) { setErr('品目コードと品名の両方が要ります'); return; }
    setErr(''); setBusy(tag || code);
    try {
      await saveSettings({ itemMaster: next });
      setDraft((d) => { const n = { ...d }; delete n[normalizeItemCode(code)]; return n; });
    } catch (e) {
      setErr(e?.message || '名簿の保存に失敗しました');
    } finally { setBusy(''); }
  };

  const addNew = async () => {
    const code = normalizeItemCode(newCode);
    if (itemMaster && Object.prototype.hasOwnProperty.call(itemMaster, code)) {
      if (!window.confirm(`品目コード「${code}」は名簿にもう在ります。\n品名を「${normalizeItemName(newName)}」に書き換えますか？`)) return;
    }
    await put(newCode, newName, '__new');
    if (withItem(itemMaster, newCode, newName)) { setNewCode(''); setNewName(''); }
  };

  const remove = async (code) => {
    if (!window.confirm(`品目コード「${code}」を名簿から消しますか？\n※ ロットに入っている品名はそのまま残ります。`)) return;
    setErr(''); setBusy(code);
    try {
      // ⚠ ドットが入るので配列パスで消す。'itemMaster.MB-200.5' では何も消えない。
      await saveSettings({ itemMaster: withoutItem(itemMaster, code), __deleteMapKeys: [['itemMaster', String(code)]] });
    } catch (e) {
      setErr(e?.message || '名簿からの削除に失敗しました');
    } finally { setBusy(''); }
  };

  // 📥📤 P029 既定: 名簿は Excel(2列: 品目コード・品名)で書き出し/読み込みもできる。
  //   読み込みは「足す◯件/書き換え◯件」を見せて確かめてから保存。Excel に無いコードは消さない(足すだけ)。
  const exportExcel = async () => {
    setErr(''); setBusy('__xlsx');
    try {
      const ExcelJS = await loadExcelJS();
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('品目名簿');
      ws.addRow(['品目コード', '品名']);
      Object.entries(normalizeItemMaster(itemMaster)).sort((a, b) => a[0].localeCompare(b[0], 'ja'))
        .forEach(([c, n]) => ws.addRow([c, n]));
      ws.getColumn(1).width = 24; ws.getColumn(2).width = 40;
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a'); a.href = url; a.download = `品目名簿_${new Date().toISOString().slice(0, 10)}.xlsx`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setErr(e?.message || '書き出しに失敗しました');
    } finally { setBusy(''); }
  };
  const importExcel = async (file) => {
    if (!file) return;
    setErr(''); setBusy('__xlsx');
    try {
      const ExcelJS = await loadExcelJS();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets[0];
      if (!ws) throw new Error('シートが見つかりません');
      const cellText = (v) => (v && typeof v === 'object') ? (v.text ?? v.result ?? (Array.isArray(v.richText) ? v.richText.map(r => r.text).join('') : '')) : (v ?? '');
      const cur = normalizeItemMaster(itemMaster);
      let next = { ...(itemMaster || {}) }; let add = 0; let upd = 0;
      ws.eachRow((row, i) => {
        const code = normalizeItemCode(String(cellText(row.getCell(1).value)));
        const name = normalizeItemName(String(cellText(row.getCell(2).value)));
        if (i === 1 && /品目コード/.test(code)) return;
        if (!code || !name) return;
        if (!Object.prototype.hasOwnProperty.call(cur, code)) add++;
        else if (cur[code] !== name) upd++;
        else return;
        next = withItem(next, code, name) || next;
      });
      if (add + upd === 0) { window.alert('名簿と違う行はありませんでした(何も変えません)。'); return; }
      if (!window.confirm(`品目名簿を読み込みます。
足す: ${add}件 / 書き換え: ${upd}件
(Excel に無い品目コードは消しません)
保存しますか？`)) return;
      await saveSettings({ itemMaster: next });
    } catch (e) {
      setErr(e?.message || '読み込みに失敗しました');
    } finally { setBusy(''); }
  };

  const BTN = 'min-h-11 px-3 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-40';

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-3" data-item-master-panel>
      <h3 className="text-base font-bold mb-2 flex items-center gap-2 text-slate-800">
        <Tag className="w-5 h-5 text-amber-600" /> 品目名簿（品目コード → 品名）
        <span className="text-xs font-normal text-slate-500">{rows.length} 件</span>
      </h3>
      <p className="text-xs text-slate-500 mb-3">
        品目コードに<b>品名（品目テキスト）</b>を1回だけ登録しておくと、ロットの登録でも Excel の取込でも
        <b>品名が自動で入ります</b>。毎回手で打たなくて済み、同じ品目コードで品名がばらつかなくなります。<br />
        <span className="text-slate-400">※ ロットに品名が直接入っている時は、そちらが優先されます（名簿は空欄を埋めるだけ）。</span>
      </p>

      {err ? (
        <div className="mb-3 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{err}</div>
      ) : null}

      <div className="flex flex-wrap gap-2 mb-3" data-item-master-excel>
        <button type="button" onClick={exportExcel} disabled={busy === '__xlsx'} className={`${BTN} bg-white border border-slate-300 text-slate-700`}>
          <Download className="w-4 h-4" /> Excel に書き出す
        </button>
        <label className={`${BTN} bg-white border border-slate-300 text-slate-700 cursor-pointer`}>
          <Upload className="w-4 h-4" /> Excel から読み込む(2列: 品目コード・品名)
          <input type="file" accept=".xlsx" className="hidden min-h-11" disabled={busy === '__xlsx'}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; importExcel(f); }} />
        </label>
      </div>

      {/* 追加 */}
      <div className="flex flex-wrap items-end gap-2 mb-4 border rounded-lg p-2.5 bg-slate-50">
        <label className="flex flex-col gap-1 min-w-0 flex-1">
          <span className="text-xs font-bold text-slate-600">品目コード</span>
          <input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="例: MB-200.5"
            className="border rounded-lg p-2 text-sm bg-white min-h-11 w-full" />
        </label>
        <label className="flex flex-col gap-1 min-w-0 flex-[2]">
          <span className="text-xs font-bold text-slate-600">品名（品目テキスト）</span>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="例: ベアリングハウジング Ｌ"
            onKeyDown={(e) => { if (e.key === 'Enter') addNew(); }}
            className="border rounded-lg p-2 text-sm bg-white min-h-11 w-full" />
        </label>
        <button type="button" onClick={addNew} disabled={busy === '__new' || !normalizeItemCode(newCode) || !normalizeItemName(newName)}
          className={`${BTN} bg-amber-600 hover:bg-amber-700 text-white`}>
          <Plus className="w-4 h-4" /> 名簿へ入れる
        </button>
      </div>

      {/* 名簿に無い品目コード */}
      {missing.length > 0 && (
        <div className="mb-4 border border-amber-300 bg-amber-50 rounded-lg p-2.5">
          <div className="text-sm font-bold text-amber-900 mb-1 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" /> 名簿に無い品目コード {missing.length} 件
          </div>
          <p className="text-xs text-amber-800 mb-2">
            ロットには出てくるのに名簿に載っていない品目コードです。ロットが名乗っている品名を候補に入れてあります。
            中身を確かめてから入れてください。
          </p>
          <div className="space-y-1.5">
            {missing.map((m) => {
              const v = draft[m.code] != null ? draft[m.code] : m.suggestedName;
              return (
                <div key={m.code} className="flex flex-wrap items-center gap-2 bg-white border border-amber-200 rounded-lg p-2">
                  <span className="font-mono text-sm font-bold text-slate-800 truncate max-w-[14rem]">{m.code}</span>
                  <span className="text-xs text-slate-500">ロット {m.lotCount} 件</span>
                  <input value={v} onChange={(e) => setDraft((d) => ({ ...d, [m.code]: e.target.value }))}
                    placeholder={m.suggestions.length > 1 ? `候補: ${m.suggestions.join(' / ')}` : '品名を入れてください'}
                    className="border rounded-lg p-2 text-sm bg-white min-h-11 flex-1 min-w-0" />
                  <button type="button" onClick={() => put(m.code, v)} disabled={busy === m.code || !normalizeItemName(v)}
                    className={`${BTN} bg-amber-600 hover:bg-amber-700 text-white`}>
                    <Plus className="w-4 h-4" /> 入れる
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 名簿と食い違っている品名 */}
      {conflicts.length > 0 && (
        <div className="mb-4 border border-rose-300 bg-rose-50 rounded-lg p-2.5">
          <div className="text-sm font-bold text-rose-900 mb-1 flex items-center gap-1.5">
            <AlertOctagon className="w-4 h-4" /> 名簿と品名が違うロットがある {conflicts.length} 件
          </div>
          <p className="text-xs text-rose-800 mb-2">
            同じ品目コードなのに、名簿と違う品名で登録されているロットです。<b>どちらが正しいかは人が決めてください</b>
            （ロットの品名は自動では書き換えません）。
          </p>
          <div className="space-y-1.5">
            {conflicts.map((c) => (
              <div key={c.code} className="flex flex-wrap items-center gap-2 bg-white border border-rose-200 rounded-lg p-2">
                <span className="font-mono text-sm font-bold text-slate-800 truncate max-w-[14rem]">{c.code}</span>
                <span className="text-xs text-slate-600">名簿: <b className="text-slate-800">{c.masterName}</b></span>
                <span className="text-xs text-rose-700">
                  ロット: {c.lotNames.map((x) => `${x.name}（${x.lotCount}件）`).join(' / ')}
                </span>
                {c.lotNames.length === 1 && (
                  <button type="button" onClick={() => put(c.code, c.lotNames[0].name)} disabled={busy === c.code}
                    className={`${BTN} bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 ml-auto`}>
                    名簿をロットに合わせる
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 一覧 */}
      {rows.length === 0 ? (
        <div className="text-sm text-slate-500 border border-dashed rounded-lg p-4 text-center">
          名簿はまだ空です。上の欄か、「名簿に無い品目コード」から入れてください。
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
          {rows.map((r) => {
            const isEdit = editing && editing.code === r.code;
            return (
              <div key={r.code} className="flex items-center gap-2 border rounded-lg p-2 bg-white">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-sm font-bold text-slate-800 truncate" title={r.code}>{r.code}</div>
                  {isEdit ? (
                    <input value={editing.name} autoFocus
                      onChange={(e) => setEditing({ code: r.code, name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && normalizeItemName(editing.name)) { put(r.code, editing.name); setEditing(null); }
                        if (e.key === 'Escape') setEditing(null);
                      }}
                      className="border rounded-lg p-1.5 text-sm bg-white min-h-11 w-full mt-0.5" />
                  ) : (
                    <div className="text-sm text-slate-600 truncate" title={r.name}>{r.name}</div>
                  )}
                </div>
                <span className="text-xs text-slate-400 shrink-0">{r.lotCount} 件</span>
                {isEdit ? (
                  <>
                    <button type="button" onClick={() => { put(r.code, editing.name); setEditing(null); }}
                      disabled={!normalizeItemName(editing.name)}
                      className={`${BTN} bg-emerald-600 hover:bg-emerald-700 text-white shrink-0`}>
                      <Save className="w-4 h-4" /> 保存
                    </button>
                    <button type="button" onClick={() => setEditing(null)}
                      className={`${BTN} bg-white border text-slate-600 hover:bg-slate-50 shrink-0`}>やめる</button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => setEditing({ code: r.code, name: r.name })} title="品名を直す"
                      className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 shrink-0">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => remove(r.code)} disabled={busy === r.code} title="名簿から消す"
                      className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 shrink-0 disabled:opacity-40">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export { ItemMasterPanel };
