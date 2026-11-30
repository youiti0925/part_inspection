// 目的: 「分析 → 工程分析 → 観察プランの編集」 工程ごとの観察プラン(測る要素・サンプル数)を編集する窓と、その使い方の説明の窓
// 入力: plan・templateId・stepKey・stepTitle・model・models・allPlans・saveData・deleteData・onClose(props)
// 出力: 描いた窓。保存は saveData('observationPlans')・削除は deleteData
// 呼ぶ人: src/App.jsx の ProcessAnalysisView(工程分析)
// 触る外の物: saveData/deleteData(props)経由で観察プランを書く(窓自体は直接保存しない)
// 確かめ方: npm test・verify-move-proof・エミュレータの分析→工程分析(scripts/shot-analysis-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState } from 'react';
import { Eye, ArrowUp, ArrowDown, Trash2 } from 'lucide-react';
import { generateId } from '../../domain/generateId.js';

// じっと見るモード=工程を要素作業に分けて観測するプランの編集(テンプレ本体は壊さず別コレクションに保存)
// じっと見るの使い方ガイド(3ステップ+具体例)。「使い方が謎」への対応=設定/計測/確認のどこで何をするかを明示。
const ObsHelpModal = ({ onClose }) => {
  const Where = ({ children, color }) => <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${color}`}>{children}</span>;
  return (
    <div className="fixed inset-0 z-[215] bg-black/50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full max-w-md max-h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="bg-blue-600 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <h3 className="font-bold flex items-center gap-2"><Eye className="w-5 h-5" /> じっと見るの使い方</h3>
          <button onClick={onClose} className="px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-bold">閉じる</button>
        </div>
        <div className="p-4 overflow-y-auto space-y-3 text-sm text-slate-700">
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-[12px] text-blue-900">
            <b>「じっと見る」</b>は、1つの工程を小さな動作（要素）に分けて、<b>どの動作が一番時間を食っているか</b>を見る機能です。改善の的（ボトルネック）が分かります。
          </div>
          <div className="space-y-2.5">
            <div className="flex gap-2">
              <div className="shrink-0 w-6 h-6 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-xs">1</div>
              <div className="flex-1"><div className="font-bold flex items-center gap-1.5"><Where color="bg-blue-100 text-blue-700">この画面で 設定</Where>要素に分ける</div>
                <div className="text-[12px] text-slate-600 mt-0.5">工程を選んで <b>「じっと見る（要素に分ける）」</b>→ 動作を順番に<b>2つ以上</b>登録（例: ①治具に取付 ②測る ③外す）→ 対象の品目コード/テンプレを選んで保存。</div></div>
            </div>
            <div className="flex gap-2">
              <div className="shrink-0 w-6 h-6 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-xs">2</div>
              <div className="flex-1"><div className="font-bold flex items-center gap-1.5"><Where color="bg-emerald-100 text-emerald-700">作業画面で 計測</Where>区切りながら計る</div>
                <div className="text-[12px] text-slate-600 mt-0.5">次にこの工程を<b>時間取り</b>すると、画面の上に要素ボタンが出ます。1つの動作が終わるたびに <b>「⏱ ○○ 完了 → 次の要素へ」</b> を押す。最後の動作はそのまま工程を完了。</div>
                <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1">※ 途中で一時停止・「作業の続き」にすると内訳は記録されず、工程の合計時間だけ残ります（最後まで一気に区切った時だけ内訳が付きます）。</div></div>
            </div>
            <div className="flex gap-2">
              <div className="shrink-0 w-6 h-6 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-xs">3</div>
              <div className="flex-1"><div className="font-bold flex items-center gap-1.5"><Where color="bg-blue-100 text-blue-700">この画面で 確認</Where>内訳を見る</div>
                <div className="text-[12px] text-slate-600 mt-0.5">何台か計ると、下の <b>「⑤ 要素別の内訳」</b> に各動作の時間と割合が出ます。<b>一番長い動作＝ボトルネック</b> → そこを「改善PDCA」で対策。</div></div>
            </div>
          </div>
          <div className="bg-slate-50 border rounded-lg p-2.5 text-[12px]">
            <div className="font-bold text-slate-700 mb-1">例</div>
            「測定」工程（1台 1:20）を ①治具に取付 ②測る ③外す に分けたら、<b>②測る が 50秒で一番長い</b>と分かる → 治具や手順を見直す的が決まる。
          </div>
          <div className="text-xs text-slate-500 leading-relaxed">
            <b>コツ:</b> 1要素は<b>6秒以上</b>（短すぎると人手で測れない）。始まり/終わりは<b>はっきりした目印</b>（機械の音・治具の掛け外し・工具を置く）で区切る。<b>手作業と機械の自動</b>は分ける。
          </div>
        </div>
      </div>
    </div>
  );
};

const ObservationPlanEditor = ({ plan, templateId, stepKey, stepTitle, model, models = [], allPlans = [], saveData, deleteData, onClose }) => {
  const [elements, setElements] = useState(() => (plan?.elements?.length ? plan.elements.map(e => ({ ...e })) : [{ id: generateId(), label: '' }, { id: generateId(), label: '' }]));
  const [scopeModel, setScopeModel] = useState(plan?.model || '');
  const [enabled, setEnabled] = useState(plan ? plan.enabled !== false : true);
  const [busy, setBusy] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const addEl = () => setElements(p => [...p, { id: generateId(), label: '' }]);
  const setLabel = (i, v) => setElements(p => p.map((e, j) => j === i ? { ...e, label: v } : e));
  const removeEl = (i) => setElements(p => p.filter((_, j) => j !== i));
  const move = (i, d) => setElements(p => { const a = [...p]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; });
  const save = async () => {
    const els = elements.filter(e => (e.label || '').trim()).map((e, i) => ({ id: e.id, label: e.label.trim(), order: i }));
    if (els.length < 2) { alert('要素を2つ以上入力してください（1つでは分割になりません）'); return; }
    setBusy(true);
    // 対象スコープ(全品目コード='' / 特定品目コード)ごとに別プラン。同一(templateId,stepKey,scope)の既存があればそのidを再利用(重複防止)、
    //   無ければ新規発番。スコープを変えた時に元スコープのプランをidごと上書きで壊さない。
    const targetScope = scopeModel || '';
    const same = (allPlans || []).find(p => p.templateId === templateId && p.stepKey === stepKey && (p.model || '') === targetScope);
    const id = same?.id || generateId();
    await saveData('observationPlans', id, { id, templateId, stepKey, stepTitle, model: targetScope, enabled, elements: els, updatedAt: Date.now() });
    setBusy(false); onClose();
  };
  const del = async () => { if (!plan?.id || !deleteData) return; if (!confirm('この観測プランを削除しますか？（記録済みの要素データは残ります）')) return; await deleteData('observationPlans', plan.id); onClose(); };
  return (
    <div className="fixed inset-0 z-[200] bg-black/50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full max-w-lg max-h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="bg-blue-600 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <h3 className="font-bold flex items-center gap-2"><Eye className="w-5 h-5" /> じっと見る — 「{stepTitle}」を要素に分ける</h3>
          <div className="flex items-center gap-1.5">
            <button onClick={() => setShowHelp(true)} className="px-2.5 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-bold">❓使い方</button>
            <button onClick={onClose} className="px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-bold">閉じる</button>
          </div>
        </div>
        {showHelp && <ObsHelpModal onClose={() => setShowHelp(false)} />}
        <div className="p-4 overflow-y-auto space-y-3 text-sm">
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-[12px] text-blue-900">
            この工程を、作業の中の小さな単位（要素）に分けて観測します。<b>合計は元の工程時間のまま</b>で、要素ごとの内訳も取れます。次に作業者がこの工程を計測すると、要素ごとの「区切り」ボタンが出ます。
          </div>
          <div>
            <div className="flex items-center justify-between mb-1"><label className="text-xs font-bold text-slate-600">要素（始まり→終わりの順に）</label><label className="flex items-center gap-1 text-xs text-slate-500"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />ON（作業画面で区切りボタンを出す）</label></div>
            <div className="space-y-1.5">
              {elements.map((e, i) => (
                <div key={e.id} className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-400 w-4">{i + 1}</span>
                  <input value={e.label} onChange={ev => setLabel(i, ev.target.value)} placeholder={i === 0 ? '例: 治具に取り付け' : (i === 1 ? '例: 測定' : '例: 取り外し・記録')} className="flex-1 border rounded p-1.5 text-sm" />
                  <button onClick={() => move(i, -1)} disabled={i === 0} className="text-slate-300 hover:text-slate-600 disabled:opacity-30"><ArrowUp className="w-4 h-4" /></button>
                  <button onClick={() => move(i, 1)} disabled={i === elements.length - 1} className="text-slate-300 hover:text-slate-600 disabled:opacity-30"><ArrowDown className="w-4 h-4" /></button>
                  <button onClick={() => removeEl(i)} className="text-slate-300 hover:text-rose-500"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </div>
            <button onClick={addEl} className="mt-1.5 text-xs px-2.5 py-1 border border-blue-200 bg-blue-50 text-blue-700 rounded font-bold">＋ 要素を追加</button>
          </div>
          <div className="text-xs text-slate-500 bg-slate-50 border rounded p-2 leading-relaxed">
            コツ：1要素は<b>6秒以上</b>（短すぎると人手で測れない）。始まり/終わりは<b>はっきりした目印</b>（機械の音・治具の掛け外し・工具を置く・手の方向転換）で区切る。<b>手作業と機械の自動</b>は分ける。
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-600">対象:</label>
            <select value={scopeModel} onChange={e => setScopeModel(e.target.value)} className="border rounded px-2 py-1 text-xs">
              <option value="">このテンプレの全品目コード</option>
              {models.map(m => <option key={m} value={m}>{m} だけ</option>)}
            </select>
          </div>
        </div>
        <div className="px-4 py-3 border-t flex items-center justify-between shrink-0">
          {plan?.id && deleteData ? <button onClick={del} className="text-xs text-rose-500 hover:text-rose-700 flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> プラン削除</button> : <span />}
          <button onClick={save} disabled={busy} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-sm">保存</button>
        </div>
      </div>
    </div>
  );
};

export { ObsHelpModal, ObservationPlanEditor };
