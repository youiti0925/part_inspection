// 目的: 「マスタ設定 → 品目マスタ」 選んだ品目コードに付いているテンプレートの一覧(規格番号・日数・全部入りか)と、テンプレを足す欄・設定を開く・外すボタン
// 入力: props(model・itemName(品名・省略可)・entries・templates・modelTemplates・openIdx・onOpen(idx)・onAdd(templateId)・onRemove(idx))
// 出力: 画面(JSX)。何も保存しない(足す・外す・開くは呼ぶ側の関数)
// 呼ぶ人: src/ModelMasterPanel.jsx
// 触る外の物: なし
// 確かめ方: npm test(model-master-summary.test.mjs)・エミュレータの品目マスタ画面(品目コードを選ぶと一番上に出る)
import { useState } from 'react';
import { entrySummaryOf, unusedTemplatesOf } from './domain/modelMasterSummary.js';

const DAY_LABELS = [['entryDaysBefore', '入荷'], ['shipDaysBefore', '出荷'], ['dueDaysBefore', 'Excel納期'], ['daysBefore', '入荷のみの行']];

// 日数の見せ方: 入っている物だけ「入荷3・出荷2」。主役の入荷・出荷が空なら「(出荷=既定)」を灰色で添える(警告色にしない)
const DaysText = ({ s }) => {
    const set = DAY_LABELS.filter(([k]) => s.days[k] !== null).map(([k, l]) => `${l}${s.days[k]}`);
    const dflt = [['entryDaysBefore', '入荷'], ['shipDaysBefore', '出荷']].filter(([k]) => s.days[k] === null).map(([, l]) => l);
    if (set.length === 0) return <span className="text-slate-500">日数 既定</span>;
    return <span className="text-slate-700">日数 {set.join('・')}{dflt.length ? <span className="text-slate-500">（{dflt.join('・')}＝既定）</span> : null}</span>;
};

const Row = ({ s, idx, open, onOpen, onRemove }) => (
    <div data-mm-summary-row={idx} data-mm-summary-complete={s.complete ? '1' : '0'} className={`rounded-lg border bg-white px-2.5 py-1.5 flex items-center gap-2 flex-wrap ${open ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-indigo-200'}`}>
        <div className="min-w-[11rem] flex-1">
            <div className="font-bold text-slate-800 break-words">
                <span className="inline-flex items-center justify-center bg-indigo-600 text-white text-xs font-black rounded-full w-5 h-5 mr-1.5 align-middle">{idx + 1}</span>
                {s.hasTemplate ? s.name : <span className="text-rose-700">テンプレートを選んでいません</span>}
                {s.complete && <span className="ml-1.5 fi-tap-text font-bold text-emerald-700">✓</span>}
                {s.dedicated && <span className="ml-1.5 fi-tap-text font-bold text-orange-700">✏専用</span>}
            </div>
            {s.hasTemplate && (
                <div className="fi-tap-text flex items-center gap-x-3 gap-y-0.5 flex-wrap">
                    {s.standardNo
                        ? <span className="font-mono text-slate-800">規格 {s.standardNo}{s.revision ? ` Rev ${s.revision}` : ''}</span>
                        : <span className="font-bold text-amber-700">規格 未記入</span>}
                    <DaysText s={s} />
                    {s.offSteps > 0 && <span className="text-slate-500">該当なし {s.offSteps}工程</span>}
                </div>
            )}
        </div>
        <button type="button" data-mm-summary-open={idx} onClick={() => onOpen(open ? null : idx)} className={`min-h-11 px-3 rounded border text-sm font-bold ${open ? 'bg-indigo-600 border-indigo-700 text-white' : 'bg-indigo-50 border-indigo-300 text-indigo-900 hover:bg-indigo-100'}`}>{open ? '設定を閉じる' : '設定を開く'}</button>
        <button type="button" data-mm-summary-remove={idx} onClick={() => onRemove(idx)} title="この品目コードから外す" className="min-h-11 px-2 rounded border border-slate-200 text-slate-500 hover:bg-slate-50 fi-tap-text">外す</button>
    </div>
);

const ModelTemplateSummary = ({ model, itemName = '', entries, templates, modelTemplates, openIdx, onOpen, onAdd, onRemove }) => {
    const [pick, setPick] = useState('');
    const list = Array.isArray(entries) ? entries : [];
    const sums = list.map(e => entrySummaryOf(e, { templates, modelTemplates, model }));
    const withTpl = sums.filter(s => s.hasTemplate);
    const full = withTpl.filter(s => s.complete).length;
    const blank = sums.length - withTpl.length;
    const unused = unusedTemplatesOf(list, templates);
    const add = () => { if (!pick) return; onAdd(pick); setPick(''); };
    return (
        <div data-mm-summary={model} className="mb-3 rounded-lg border-2 border-indigo-300 bg-indigo-50 p-2.5">
            <div className="text-sm font-bold text-indigo-900">
                📋 {model}{itemName ? <span className="font-normal"> {itemName}</span> : null} に付いているテンプレート {withTpl.length}本
                {withTpl.length > 0 && <span className="font-normal"> ─ 設定が全部入り {full} / 未入力あり {withTpl.length - full}</span>}
                {blank > 0 && <span className="font-normal text-rose-700">（未選択 {blank}行）</span>}
            </div>
            {list.length === 0 && <div className="fi-tap-text text-slate-600 mt-1">まだテンプレートが付いていません。下の「テンプレートを足す」から選んでください。</div>}
            {list.length > 0 && (
                <div className="mt-1.5 grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(27rem, 100%), 1fr))' }}>
                    {sums.map((s, i) => <Row key={i} s={s} idx={i} open={openIdx === i} onOpen={onOpen} onRemove={onRemove} />)}
                </div>
            )}
            <div className="mt-2 flex items-center gap-2 flex-wrap">
                <span className="fi-tap-text font-bold text-indigo-900">＋ テンプレートを足す:</span>
                {unused.length === 0 ? <span className="fi-tap-text text-slate-500">足せるテンプレートはもうありません</span> : (
                    <>
                        <select value={pick} onChange={e => setPick(e.target.value)} data-mm-summary-pick="1" className="flex-1 min-w-[12rem] max-w-md min-h-11 border-2 border-indigo-300 rounded-lg px-2 text-base bg-white">
                            <option value="">▼ まだ付いていないテンプレート</option>
                            {unused.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                        <button type="button" data-mm-summary-add="1" disabled={!pick} onClick={add} className="min-h-11 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-sm font-bold">足す</button>
                        <span className="fi-tap-text text-slate-500">（残り {unused.length}本）</span>
                    </>
                )}
            </div>
        </div>
    );
};

export { ModelTemplateSummary };
