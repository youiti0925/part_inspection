// 目的: 「マスタ設定 → 品目ごとの公差・基準値の上書き」 工程テンプレートは1本のまま、品目コードごとに測定の基準値・公差を変える設定の画面
// 入力: props(templates・lots・measurementOverrides・saveSettings)
// 出力: 画面(テンプレ・品目コードの選択と、基準値・公差の入力欄)。設定 measurementOverrides[品目][工程][計算] の保存は渡された saveSettings が行う
// 呼ぶ人: src/App.jsx の TemplatesView(マスタ設定の測定設定の札)
// 触る外の物: 設定の保存は渡された saveSettings に任せる(この画面から直接は書かない)
// 確かめ方: npm test・verify-move-proof・エミュレータのマスタ設定(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { Ruler, Trash2 } from 'lucide-react';

// ===========================
// 品目別 公差・基準値オーバーライド設定パネル
// ===========================
// 工程テンプレートは1本だが、品目コードによって公差や基準値が変わるケースに対応
// データ構造: measurementOverrides[model][stepId][calcId] = { nominal, toleranceUpper, toleranceLower, toleranceEnabled }
// ロット作成時 (handleAddLot) に model に該当するオーバーライドが自動適用される
const MeasurementOverridesPanel = ({ templates, lots, measurementOverrides, saveSettings }) => {
    const [selectedTemplateId, setSelectedTemplateId] = useState('');
    const [selectedModel, setSelectedModel] = useState('');
    const [newModelInput, setNewModelInput] = useState('');

    // 利用可能な品目コード: ロットから抽出 + 既にオーバーライドが定義されてる品目コード
    const knownModels = useMemo(() => {
        const set = new Set();
        (lots || []).forEach(l => { if (l.model) set.add(l.model); });
        Object.keys(measurementOverrides || {}).forEach(m => set.add(m));
        return Array.from(set).sort();
    }, [lots, measurementOverrides]);

    // 選択されたテンプレートの測定工程一覧
    const measurementSteps = useMemo(() => {
        const tpl = templates.find(t => t.id === selectedTemplateId);
        if (!tpl) return [];
        return (tpl.steps || []).filter(s => s.type === 'measurement' && s.measurementConfig);
    }, [templates, selectedTemplateId]);

    const updateOverride = (model, stepId, calcId, patch) => {
        const next = { ...(measurementOverrides || {}) };
        next[model] = { ...(next[model] || {}) };
        next[model][stepId] = { ...(next[model][stepId] || {}) };
        const cur = next[model][stepId][calcId] || {};
        const merged = { ...cur, ...patch };
        // 全フィールドが空/デフォルトなら削除
        const isEmpty = (merged.nominal === undefined || merged.nominal === null || merged.nominal === '')
            && (merged.toleranceUpper === undefined || merged.toleranceUpper === '')
            && (merged.toleranceLower === undefined || merged.toleranceLower === '')
            && (merged.toleranceEnabled === undefined);
        // ⚠消す時は「消す印」(__deleteMapKeys)を明示。merge:true は「送らなかったキー」を消さないので、
        //   単に next から delete しただけでは次の同期で古いオーバーライドが復活する。
        const dead = [];
        if (isEmpty) {
            delete next[model][stepId][calcId];
            dead.push(['measurementOverrides', model, stepId, calcId]);
            if (Object.keys(next[model][stepId]).length === 0) { delete next[model][stepId]; dead.push(['measurementOverrides', model, stepId]); }
            if (Object.keys(next[model]).length === 0) { delete next[model]; dead.push(['measurementOverrides', model]); }
        } else {
            next[model][stepId][calcId] = merged;
        }
        saveSettings({ measurementOverrides: next, ...(dead.length ? { __deleteMapKeys: dead } : {}) });
    };

    const removeModel = (model) => {
        if (!confirm(`品目コード「${model}」のオーバーライド設定を全て削除しますか？`)) return;
        const next = { ...(measurementOverrides || {}) };
        delete next[model];
        saveSettings({ measurementOverrides: next, __deleteMapKeys: [['measurementOverrides', model]] });
        if (selectedModel === model) setSelectedModel('');
    };

    const addNewModel = () => {
        const m = newModelInput.trim();
        if (!m) return;
        setSelectedModel(m);
        setNewModelInput('');
    };

    return (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <h3 className="text-lg font-bold mb-2 flex items-center gap-2 text-slate-800">
                <Ruler className="w-5 h-5 text-teal-600" /> 品目別 公差・基準値オーバーライド
            </h3>
            <p className="text-xs text-slate-500 mb-4">
                工程テンプレは1本だが、品目コードによって公差や基準値が変わる場合に使用。<br/>
                空欄 = テンプレのデフォルト値を使用。
                <span className="text-teal-700 font-bold ml-1">既存ロットには影響なし</span>。新規ロット作成時のみ適用されます。
            </p>

            {/* テンプレート & 品目コード 選択 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">対象テンプレート</label>
                    <select
                        value={selectedTemplateId}
                        onChange={e => setSelectedTemplateId(e.target.value)}
                        className="w-full border rounded p-2 text-sm bg-slate-50"
                    >
                        <option value="">-- テンプレート選択 --</option>
                        {[...templates].sort((a, b) => new Intl.Collator('ja').compare(a.name || '', b.name || '')).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">対象品目コード</label>
                    <div className="flex gap-1">
                        <select
                            value={selectedModel}
                            onChange={e => setSelectedModel(e.target.value)}
                            className="flex-1 border rounded p-2 text-sm bg-slate-50"
                        >
                            <option value="">-- 品目コード選択 --</option>
                            {knownModels.map(m => <option key={m} value={m}>{m}{measurementOverrides[m] ? ' ●' : ''}</option>)}
                        </select>
                        <input
                            value={newModelInput}
                            onChange={e => setNewModelInput(e.target.value)}
                            placeholder="新規品目コード"
                            className="w-28 border rounded p-2 text-sm"
                        />
                        <button type="button" onClick={addNewModel} disabled={!newModelInput.trim()} className="bg-teal-500 hover:bg-teal-600 disabled:bg-slate-300 text-white px-3 py-2 rounded text-sm font-bold">追加</button>
                    </div>
                </div>
            </div>

            {/* 編集テーブル */}
            {selectedTemplateId && selectedModel ? (
                measurementSteps.length === 0 ? (
                    <div className="text-sm text-slate-400 py-4 text-center bg-slate-50 rounded">
                        このテンプレートに測定タイプの工程がありません
                    </div>
                ) : (
                    <div className="space-y-3">
                        {measurementSteps.map(step => {
                            const calcs = step.measurementConfig.calculations || [];
                            return (
                                <div key={step.id} className="border rounded-lg overflow-hidden">
                                    <div className="bg-slate-50 px-3 py-2 text-sm font-bold text-slate-700">
                                        工程: {step.title}
                                    </div>
                                    <table className="w-full text-xs">
                                        <thead className="bg-slate-100 text-slate-600">
                                            <tr>
                                                <th className="p-2 text-left font-bold">計算</th>
                                                <th className="p-2 text-right font-bold">基準値</th>
                                                <th className="p-2 text-right font-bold">上限公差(+)</th>
                                                <th className="p-2 text-right font-bold">下限公差(-)</th>
                                                <th className="p-2 text-center font-bold">判定</th>
                                                <th className="p-2 text-center font-bold">テンプレ値</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {calcs.map(calc => {
                                                const ov = measurementOverrides[selectedModel]?.[step.id]?.[calc.id] || {};
                                                const fmt = v => (v == null || v === '') ? '' : v;
                                                return (
                                                    <tr key={calc.id} className="hover:bg-blue-50/30">
                                                        <td className="p-2 font-bold text-slate-700">{calc.label || calc.id}</td>
                                                        <td className="p-2">
                                                            <input
                                                                type="number" step="any"
                                                                value={fmt(ov.nominal)}
                                                                onChange={e => updateOverride(selectedModel, step.id, calc.id, { nominal: e.target.value === '' ? undefined : Number(e.target.value) })}
                                                                placeholder={calc.nominal != null ? String(calc.nominal) : '(0)'}
                                                                className="w-20 border rounded p-1 text-right font-mono"
                                                            />
                                                        </td>
                                                        <td className="p-2">
                                                            <input
                                                                type="number" step="0.001"
                                                                value={fmt(ov.toleranceUpper)}
                                                                onChange={e => updateOverride(selectedModel, step.id, calc.id, { toleranceUpper: e.target.value === '' ? undefined : Number(e.target.value) })}
                                                                placeholder={String(calc.toleranceUpper ?? '')}
                                                                className="w-20 border rounded p-1 text-right font-mono"
                                                            />
                                                        </td>
                                                        <td className="p-2">
                                                            <input
                                                                type="number" step="0.001"
                                                                value={fmt(ov.toleranceLower)}
                                                                onChange={e => updateOverride(selectedModel, step.id, calc.id, { toleranceLower: e.target.value === '' ? undefined : Number(e.target.value) })}
                                                                placeholder={String(calc.toleranceLower ?? '')}
                                                                className="w-20 border rounded p-1 text-right font-mono"
                                                            />
                                                        </td>
                                                        <td className="p-2 text-center">
                                                            <select
                                                                value={ov.toleranceEnabled === undefined ? 'default' : (ov.toleranceEnabled ? 'on' : 'off')}
                                                                onChange={e => {
                                                                    const v = e.target.value;
                                                                    updateOverride(selectedModel, step.id, calc.id, { toleranceEnabled: v === 'default' ? undefined : (v === 'on') });
                                                                }}
                                                                className="border rounded p-1 text-xs"
                                                            >
                                                                <option value="default">デフォルト</option>
                                                                <option value="on">ON (判定する)</option>
                                                                <option value="off">OFF (記録のみ)</option>
                                                            </select>
                                                        </td>
                                                        <td className="p-2 text-center text-slate-400 text-xs">
                                                            <div>基: {calc.nominal ?? 0}</div>
                                                            <div>±: {calc.toleranceLower}〜{calc.toleranceUpper}</div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            {calcs.length === 0 && (
                                                <tr><td colSpan={6} className="p-3 text-center text-slate-400">この工程には計算設定がありません</td></tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            );
                        })}
                        <div className="flex justify-end pt-2">
                            <button type="button" onClick={() => removeModel(selectedModel)} className="text-xs bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 px-3 py-1.5 rounded font-bold flex items-center gap-1">
                                <Trash2 className="w-3 h-3" /> 「{selectedModel}」のオーバーライドを全削除
                            </button>
                        </div>
                    </div>
                )
            ) : (
                <div className="text-sm text-slate-400 py-6 text-center bg-slate-50 rounded">
                    テンプレートと品目コードを選択してください
                </div>
            )}

            {/* 設定済みオーバーライド一覧 */}
            {Object.keys(measurementOverrides || {}).length > 0 && (
                <div className="mt-6 pt-4 border-t">
                    <div className="text-xs font-bold text-slate-500 mb-2">設定済みオーバーライド ({Object.keys(measurementOverrides).length} 品目コード)</div>
                    <div className="flex flex-wrap gap-2">
                        {Object.entries(measurementOverrides).map(([m, data]) => {
                            const count = Object.values(data).reduce((s, st) => s + Object.keys(st).length, 0);
                            return (
                                <div key={m} className="bg-teal-50 border border-teal-200 rounded px-2 py-1 text-xs flex items-center gap-2">
                                    <span className="font-bold text-teal-800">{m}</span>
                                    <span className="text-teal-600">({count}件)</span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

export { MeasurementOverridesPanel };
