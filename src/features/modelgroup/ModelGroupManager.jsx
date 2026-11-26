// 目的: 「型式グループ管理」 同じ製品・工程の型式を束ねて、作業順と目標時間を共有する管理者専用の画面(グループの追加・名前変更・型式の出し入れ・目標時間の一回きりコピー)
// 入力: lots・settings・saveSettings(props)
// 出力: 描いた画面。グループの変更は saveSettings({ modelGroups }) 、目標時間のコピーは saveSettings({ customTargetTimes }) で保存
// 呼ぶ人: src/App.jsx(最適化の「型式グループ」タブ・管理者のときだけ)
// 触る外の物: saveSettings 経由で設定を書く・alert/confirm を出す(画面自体は直接触らない)
// 確かめ方: npm test(master-propagate-wiring)・verify-move-proof・設定の前後比較(scripts/shot-settings-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { Layers, Plus, Trash2, Copy } from 'lucide-react';
import { generateId } from '../../domain/generateId.js';

// 品目グループ管理: 同じ製品・工程の品目コードを束ねてデータ共有(作業順・目標時間)。管理者専用。
const ModelGroupManager = ({ lots = [], settings = {}, saveSettings }) => {
  const groups = settings.modelGroups || [];
  const allModels = useMemo(() => [...new Set((lots || []).map(l => (l.model || '').trim()).filter(Boolean))].sort(), [lots]);
  const completedCountByModel = useMemo(() => { const c = {}; (lots || []).forEach(l => { if (l.status === 'completed' && l.model) c[l.model] = (c[l.model] || 0) + 1; }); return c; }, [lots]);
  const groupOf = (m) => groups.find(g => (g.models || []).includes(m));
  const save = (ng) => saveSettings({ modelGroups: ng });
  const addGroup = () => save([...groups, { id: generateId(), name: 'グループ' + (groups.length + 1), models: [] }]);
  const rename = (id, name) => save(groups.map(g => g.id === id ? { ...g, name } : g));
  const del = (id) => save(groups.filter(g => g.id !== id));
  const toggle = (gid, model) => {
    // 1品目コード1グループ: 他グループから外してから対象グループへ入れる
    save(groups.map(g => {
      if (g.id === gid) { const has = (g.models || []).includes(model); return { ...g, models: has ? g.models.filter(m => m !== model) : [...(g.models || []), model] }; }
      return { ...g, models: (g.models || []).filter(m => m !== model) };
    }));
  };
  const ungrouped = allModels.filter(m => !groupOf(m));
  // 目標時間の一回きりコピー(立ち上げ用)
  const ctt = settings.customTargetTimes || {};
  const calCount = (m) => Object.keys(ctt[`model_${m}`] || {}).length;
  const [copyFrom, setCopyFrom] = useState('');
  const [copyTo, setCopyTo] = useState('');
  const doCopy = () => {
    if (!copyFrom || !copyTo || copyFrom === copyTo) return;
    const src = ctt[`model_${copyFrom}`];
    if (!src || !Object.keys(src).length) { alert('コピー元に目標時間の較正値がありません。'); return; }
    if (calCount(copyTo) > 0 && !confirm(`${copyTo} には既に較正値があります。上書きしますか？`)) return;
    saveSettings({ customTargetTimes: { ...ctt, [`model_${copyTo}`]: { ...src } } });
    alert(`${copyFrom} の目標時間を ${copyTo} にコピーしました（${Object.keys(src).length}工程）。`);
  };
  return (
    <div className="bg-white rounded-xl border p-4 h-full overflow-auto">
      <div className="flex items-start justify-between mb-3 gap-3">
        <div>
          <div className="text-lg font-black text-slate-800 flex items-center gap-2"><Layers className="w-5 h-5 text-indigo-600" /> 品目グループ（データ共有）</div>
          <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">同じ製品で品目コード（サイズ・L/R 等）が違うものを束ねると、<b>作業順</b>と<b>目標時間</b>のデータを<b>合算</b>して解析します。<br />名前が変わっても同じグループに入れれば引き継げます。<b>1品目コードは1グループ</b>まで。数字 = 完了ロット数。</div>
        </div>
        <button onClick={addGroup} className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-sm flex items-center gap-1 shrink-0"><Plus className="w-4 h-4" /> グループ追加</button>
      </div>
      {groups.length === 0 && <div className="text-center text-slate-400 py-6 text-sm border border-dashed rounded-lg mb-3">まだグループがありません。「グループ追加」で作り、下の品目コードを選んでください。</div>}
      <div className="space-y-3">
        {groups.map(g => {
          const totalLots = (g.models || []).reduce((a, m) => a + (completedCountByModel[m] || 0), 0);
          return (
            <div key={g.id} className="border rounded-lg p-3 bg-slate-50">
              <div className="flex items-center gap-2 mb-2">
                <input value={g.name} onChange={e => rename(g.id, e.target.value)} className="font-bold text-sm border rounded px-2 py-1 bg-white flex-1 max-w-xs" />
                <span className="text-xs text-slate-500">{(g.models || []).length}品目コード・完了{totalLots}ロット合算</span>
                <button onClick={() => del(g.id)} className="ml-auto text-rose-500 hover:bg-rose-50 rounded p-1" title="グループ削除"><Trash2 className="w-4 h-4" /></button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {allModels.map(m => {
                  const inThis = (g.models || []).includes(m);
                  const other = groupOf(m); const inOther = other && other.id !== g.id;
                  return (
                    <button key={m} onClick={() => toggle(g.id, m)} disabled={inOther} title={inOther ? `「${other.name}」に所属中` : ''}
                      className={`px-2 py-1 rounded text-xs font-bold border ${inThis ? 'bg-indigo-600 text-white border-indigo-600' : inOther ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed line-through' : 'bg-white text-slate-600 border-slate-300 hover:bg-indigo-50'}`}>
                      {m}{completedCountByModel[m] ? <span className="opacity-60 ml-0.5">({completedCountByModel[m]})</span> : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {groups.length > 0 && ungrouped.length > 0 && (
        <div className="mt-3 text-xs text-slate-400">未所属の品目コード {ungrouped.length} 件はそれぞれ単独で解析されます。</div>
      )}
      {/* 目標時間の一回きりコピー(立ち上げ用) */}
      <div className="mt-4 pt-3 border-t">
        <div className="text-sm font-bold text-slate-700 mb-1 flex items-center gap-1"><Copy className="w-4 h-4 text-indigo-600" /> 目標時間を別品目コードにコピー（一回きり）</div>
        <div className="text-xs text-slate-500 mb-2">立ち上げ時など、ある品目コードの較正済み目標時間を別品目コードへ複製。以後は別々に育ちます。<br />（グループ化していれば自動で引き継ぐので、こちらは“グループにしないが一回だけ流用したい”時用）</div>
        <div className="flex items-center gap-2 flex-wrap">
          <select value={copyFrom} onChange={e => setCopyFrom(e.target.value)} className="border rounded px-2 py-1 text-sm">
            <option value="">コピー元…</option>
            {allModels.map(m => <option key={m} value={m}>{m}（{calCount(m)}工程）</option>)}
          </select>
          <span className="text-slate-400">→</span>
          <select value={copyTo} onChange={e => setCopyTo(e.target.value)} className="border rounded px-2 py-1 text-sm">
            <option value="">コピー先…</option>
            {allModels.map(m => <option key={m} value={m}>{m}（{calCount(m)}工程）</option>)}
          </select>
          <button onClick={doCopy} disabled={!copyFrom || !copyTo || copyFrom === copyTo} className="px-3 py-1 bg-indigo-600 disabled:bg-slate-300 text-white rounded font-bold text-sm">コピー</button>
        </div>
      </div>
    </div>
  );
};

export { ModelGroupManager };
