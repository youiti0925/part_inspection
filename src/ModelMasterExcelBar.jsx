// 目的: 「マスタ設定 → 品目マスタ(Excel で一括編集)」 品目マスタを Excel でダウンロード・まとめて取込(確認の窓 → 反映 → 元に戻す)のボタンと窓
// 入力: props(masters・templates・modelTemplates・saveSettings・deleteSettingsFields)
// 出力: 画面(JSX)。書くのは「反映」を押した後の saveSettings({ modelMasters }) 1回だけ(品目マスタの今の編集と同じ道)。削除は取り込みでは起きない
// 呼ぶ人: src/ModelMasterPanel.jsx
// 触る外の物: ブラウザのダウンロード(xlsx・反映前の JSON)。保存は props の saveSettings
// 確かめ方: npm test(modelMasterExcel.test.mjs・model-master-excel-wiring.test.mjs)・エミュレータの品目マスタ画面
import { useRef, useState } from 'react';
import { FileSpreadsheet, FileUp } from 'lucide-react';
import { planModelMasterImport } from './domain/modelMasterExcel.js';
import { downloadModelMasterXlsx, readModelMasterXlsx, downloadBlob } from './modelMasterExcelIo.js';

const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };
const msgOf = (e) => (e && e.message) || String(e);
const KIND = { new: ['新規', 'bg-emerald-100 text-emerald-800 border-emerald-300'], update: ['更新', 'bg-sky-100 text-sky-800 border-sky-300'] };

const ModelMasterExcelBar = ({ masters, templates, modelTemplates = [], saveSettings, deleteSettingsFields = null }) => {
    const inputRef = useRef(null);
    const [dlg, setDlg] = useState(null);   // { fileName, rows, missing, plan }
    const [backup, setBackup] = useState(true);
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(null); // { text, undo:{ prev, newModels, wrote } }
    const planOf = (rows) => planModelMasterImport({ masters, templates, modelTemplates, rows, now: Date.now() });

    const download = async () => {
        try { await downloadModelMasterXlsx({ masters, templates, modelTemplates }); }
        catch (err) { console.error(err); alert('品目マスタExcelの生成に失敗しました: ' + msgOf(err)); }
    };
    const onFile = async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
            const { rows, missing } = await readModelMasterXlsx(file);
            const plan = planOf(rows);
            if (!rows.length) { alert('有効なデータが見つかりませんでした（4行目以降を確認）'); }
            else { setDone(null); setDlg({ fileName: file.name, rows, missing, plan }); }
        } catch (err) { console.error(err); alert('品目マスタの取込に失敗しました: ' + msgOf(err)); }
        e.target.value = '';
    };
    const apply = async () => {
        if (!dlg || busy) return;
        const fresh = planOf(dlg.rows);
        if (JSON.stringify(fresh.changes) !== JSON.stringify(dlg.plan.changes) || JSON.stringify(fresh.errors) !== JSON.stringify(dlg.plan.errors)) {
            setDlg({ ...dlg, plan: fresh }); alert('確認のあいだに品目マスタが変わったので、中身を出し直しました。もう一度ご確認ください。'); return;
        }
        const p = dlg.plan;
        if (p.counts.created + p.counts.updated === 0) return;
        setBusy(true);
        try {
            if (backup) downloadBlob(new Blob([JSON.stringify(masters, null, 1)], { type: 'application/json' }), `品目マスタ_反映前_${stamp()}.json`);
            await saveSettings({ modelMasters: p.nextMasters }); // 書くのはここ1回だけ(品目マスタの今の編集と同じ道)
            const prev = {}; p.changedModels.forEach((m) => { if (masters[m]) prev[m] = masters[m]; });
            const wrote = {}; p.changedModels.forEach((m) => { wrote[m] = p.nextMasters[m].updatedAt; });
            setDone({ text: `反映しました(新規${p.counts.created}件・更新${p.counts.updated}件・変更なし${p.counts.unchanged}件${p.counts.errors ? `・エラー${p.counts.errors}件は反映していません` : ''})`, undo: { prev, newModels: p.newModels, wrote } });
            setDlg(null);
        } catch (err) { console.error(err); alert('品目マスタの反映に失敗しました: ' + msgOf(err) + '\n何も反映していない可能性があります。通信を確かめて、もう一度お試しください。'); }
        finally { setBusy(false); }
    };
    const undo = async () => {
        if (!done || !done.undo || busy) return;
        const { prev, newModels, wrote } = done.undo;
        const moved = Object.keys(wrote).filter((m) => masters[m] && masters[m].updatedAt !== wrote[m]);
        if (moved.length && !confirm(`取込のあとに「${moved.join('、')}」が編集されています。元に戻すと、そのあとの編集も消えます。戻しますか？`)) return;
        setBusy(true);
        try {
            if (Object.keys(prev).length) await saveSettings({ modelMasters: { ...masters, ...prev } });
            if (newModels.length && typeof deleteSettingsFields === 'function') await deleteSettingsFields(newModels.map((m) => ['modelMasters', m]));
            setDone({ text: '取込を元に戻しました(取込で足した品目コードは消し、変えた品目コードは取込前の中身に戻しました)', undo: null });
        } catch (err) { console.error(err); alert('元に戻せませんでした: ' + msgOf(err)); }
        finally { setBusy(false); }
    };

    const p = dlg && dlg.plan;
    return (
        <div className="flex flex-wrap items-center gap-2 mb-3" data-mm-xlsx-bar="1">
            <button type="button" onClick={download} data-mm-xlsx="download" className="min-h-11 text-xs flex items-center gap-1 bg-indigo-600 text-white px-3 rounded border border-indigo-700 hover:bg-indigo-700 font-bold"><FileSpreadsheet className="w-4 h-4"/> 品目マスタを Excel でダウンロード</button>
            <label className="min-h-11 text-xs flex items-center gap-1 cursor-pointer bg-indigo-50 text-indigo-700 px-3 rounded border border-indigo-200 hover:bg-indigo-100 font-bold"><FileUp className="w-4 h-4"/> まとめて取込<input type="file" ref={inputRef} accept=".xlsx" onChange={onFile} data-mm-xlsx="file" className="hidden"/></label>
            <span className="fi-tap-text text-slate-500">Excel で日数・規格番号などをまとめて直せます(Excel に無い品目コードは消えません)</span>
            {done && (
                <div data-mm-xlsx="done" className="basis-full rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 fi-tap-text text-emerald-900 flex flex-wrap items-center gap-2">
                    <span className="font-bold">{done.text}</span>
                    {done.undo && <button type="button" onClick={undo} disabled={busy} data-mm-xlsx="undo" className="min-h-11 px-3 rounded border-2 border-emerald-500 bg-white font-black">元に戻す</button>}
                    <button type="button" onClick={() => setDone(null)} className="min-h-11 px-3 rounded border border-slate-300 bg-white">閉じる</button>
                </div>
            )}
            {dlg && p && (
                <div className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-3" data-mm-xlsx="dialog" role="dialog" aria-modal="true">
                    <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
                        <div className="px-4 py-3 border-b">
                            <div className="font-bold text-lg">品目マスタ まとめて取込の確認</div>
                            <div className="fi-tap-text text-slate-500 truncate">{dlg.fileName}</div>
                            <div className="mt-1.5 flex flex-wrap gap-1.5 text-sm font-bold" data-mm-xlsx="counts">
                                <span className="px-2 py-0.5 rounded border bg-emerald-50 text-emerald-800 border-emerald-300">新規 {p.counts.created}件</span>
                                <span className="px-2 py-0.5 rounded border bg-sky-50 text-sky-800 border-sky-300">更新 {p.counts.updated}件</span>
                                <span className="px-2 py-0.5 rounded border bg-slate-50 text-slate-700 border-slate-300">変更なし {p.counts.unchanged}件</span>
                                <span className={`px-2 py-0.5 rounded border ${p.counts.errors ? 'bg-rose-50 text-rose-800 border-rose-300' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>エラー {p.counts.errors}件</span>
                            </div>
                        </div>
                        <div className="px-4 py-2 overflow-y-auto flex-1 space-y-2 text-sm">
                            {dlg.missing.length > 0 && <div className="rounded border border-amber-300 bg-amber-50 px-2 py-1 fi-tap-text text-amber-900">Excel に無い列: {dlg.missing.join('、')}(その列は変えません)</div>}
                            {p.errors.length > 0 && (
                                <div data-mm-xlsx="errors" className="rounded border-2 border-rose-300 bg-rose-50 px-2 py-1.5">
                                    <div className="font-bold text-rose-900">エラーの行(この行は反映しません)</div>
                                    <ul className="list-disc pl-5 fi-tap-text text-rose-900">{p.errors.map((er, i) => <li key={i}><b>{er.rowNo}行目</b> {er.reason}</li>)}</ul>
                                </div>
                            )}
                            {p.warnings.length > 0 && <div className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 fi-tap-text text-amber-900">{p.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}</div>}
                            {p.changes.length === 0 ? <div className="text-slate-500 py-3 text-center">変える中身はありません</div> : (
                                <div data-mm-xlsx="changes">
                                    <div className="font-bold text-slate-700 mb-1">変える中身</div>
                                    {p.changes.map((ch, i) => (
                                        <div key={i} className="rounded border border-slate-200 px-2 py-1 mb-1">
                                            <div className="flex items-center gap-2 flex-wrap"><span className={`fi-tap-text font-black px-1.5 rounded border ${KIND[ch.kind][1]}`}>{KIND[ch.kind][0]}</span><b className="font-mono">{ch.model}</b><span className="fi-tap-text text-slate-500">{ch.templateName || ch.templateId || '(品目コードだけ)'}</span><span className="fi-tap-text text-slate-500 ml-2">{ch.rowNo}行目</span></div>
                                            <ul className="list-disc pl-5 fi-tap-text text-slate-800">{ch.lines.map((l, j) => <li key={j} className="whitespace-pre-wrap">{l}</li>)}</ul>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="fi-tap-text text-slate-500">Excel に無い品目コード・テンプレ割り当ては消しません。品目コード専用テンプレの中身・公差・チェック項目はそのまま残ります。</div>
                        </div>
                        <div className="px-4 py-3 border-t flex flex-wrap items-center gap-2">
                            <label className="fi-tap-text flex items-center gap-1 mr-auto cursor-pointer"><input type="checkbox" checked={backup} onChange={(e) => setBackup(e.target.checked)} data-mm-xlsx="backup"/> 反映前の品目マスタを JSON で保存する</label>
                            <button type="button" onClick={() => setDlg(null)} data-mm-xlsx="cancel" className="min-h-11 px-4 rounded border border-slate-300 bg-white font-bold">キャンセル</button>
                            <button type="button" onClick={apply} disabled={busy || p.counts.created + p.counts.updated === 0} data-mm-xlsx="apply" className="min-h-11 px-4 rounded bg-indigo-600 text-white font-black disabled:opacity-40">{p.counts.errors ? 'エラー以外を反映' : '反映'}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
export { ModelMasterExcelBar };
