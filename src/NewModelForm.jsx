// 目的: 「マスタ設定 → 品目マスタ(新しい品目コードの登録欄)」 品目マスタの「新しい品目コードを登録」の欄(品目コード・他の品目コードからコピー・登録ボタン)。コピー元を選んでも、登録ボタンを押すまで何も書かない
// 入力: props(masters・knownModels・modelTemplates・nameOf(品名・省略可)・onCreate(品目コード, コピー元) → 登録できたら true)
// 出力: 画面(JSX)。書き込みはしない(onCreate の先=ModelMasterPanel の saveSettings ただ1本)
// 呼ぶ人: src/ModelMasterPanel.jsx
// 触る外の物: なし
// 確かめ方: npm test(src/domain/__tests__/model-copy-wiring.test.mjs)・エミュレータの品目マスタ画面
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { copySourceModels, describeCopy } from './domain/modelMasterCopy.js';

const NewModelForm = ({ masters, knownModels, modelTemplates = [], nameOf = () => '', onCreate }) => {
    const [name, setName] = useState('');
    const [copyFrom, setCopyFrom] = useState('');
    const sources = copySourceModels(masters);
    const src = copyFrom && masters[copyFrom] ? copyFrom : ''; // 消えた品目コードを選んだままにしない
    const d = src ? describeCopy(masters[src], modelTemplates, src) : null;
    const [busy, setBusy] = useState(false); // 専用テンプレを書く間は2度押させない
    const create = async () => {
        if (!name.trim() || busy) return;
        setBusy(true);
        try { if (await onCreate(name, src)) { setName(''); setCopyFrom(''); } } finally { setBusy(false); }
    };
    return (
        <div className="flex flex-wrap items-end gap-1.5" data-mm-new-model="1">
            <label className="flex-1 min-w-[9rem] sm:flex-none">
                <span className="block fi-tap-text font-bold text-slate-600 mb-0.5">新しい品目コード</span>
                <input value={name} onChange={e => setName(e.target.value)} list="mm-known-models"
                    onKeyDown={e => { if (e.key === 'Enter') create(); }}
                    placeholder="品目コード" className="w-full sm:w-40 min-h-11 border rounded-lg px-2 text-sm"/>
            </label>
            <datalist id="mm-known-models">
                {knownModels.filter(m => !masters[m]).map(m => <option key={m} value={m}>{nameOf(m)}</option>)}
            </datalist>
            {sources.length > 0 && (
                <label className="flex-1 min-w-[9rem] sm:flex-none">
                    <span className="block fi-tap-text font-bold text-slate-600 mb-0.5">他の品目コードからコピー（なくてもOK）</span>
                    <select value={src} onChange={e => setCopyFrom(e.target.value)} data-mm-copy-from="1"
                        className="w-full sm:w-44 min-h-11 border rounded-lg px-2 text-sm bg-white">
                        <option value="">コピーしない（空で始める）</option>
                        {sources.map(m => <option key={m} value={m}>{m}{nameOf(m) ? ` ${nameOf(m)}` : ''}</option>)}
                    </select>
                </label>
            )}
            <button type="button" onClick={create} disabled={!name.trim() || busy}
                className="min-h-11 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white px-3 rounded-lg text-sm font-bold shadow flex items-center gap-1 whitespace-nowrap">
                <Plus className="w-4 h-4" /> 品目コードを登録
            </button>
            {d && (
                <p data-mm-copy-note="1" className="basis-full fi-tap-text text-slate-600">
                    「{src}」のテンプレ設定 {d.entries}件（規格番号・日数・使う/該当なし）をコピーして登録します。{d.dedicated ? `品目コード専用テンプレ ${d.dedicated}件もコピーします。` : ''}品目コード・ロット・実績・品目コードグループ・目標時間はコピーしません。「品目コードを登録」を押すまで何も保存されません。
                </p>
            )}
        </div>
    );
};

export { NewModelForm };
