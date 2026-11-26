// 目的: 「履歴 → 測定値の直し」 完了ロットの測定値を開いて直す窓
// 入力: lot・step・onSave・onClose(props)
// 出力: 直した測定値(onSave へ)
// 呼ぶ人: src/App.jsx の HistoryView
// 触る外の物: なし(保存は onSave へ渡すだけ)
// 確かめ方: npm test・verify-move-proof・エミュレータで 履歴→測定の直し。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect } from 'react';
import { Ruler, X } from 'lucide-react';
import { collectCrossStepValues, calculateMeasurementResults } from '../../domain/measurementCalc.js';

// --- EditMeasurementModal: 測定結果の編集 ---
const EditMeasurementModal = ({ lot, onClose, onSave }) => {
  const [localMR, setLocalMR] = useState(() => JSON.parse(JSON.stringify(lot.measurementResults || {})));
  // 🚨 直した欄の鍵だけを覚える(2026-08-30 / EditTimeModal と同じ形)。
  //   測定結果の鍵は 1台につき2つある: `工程id-台` (計算結果) と `工程id-台-values` (打った数字)。
  //   両方を控える。丸ごと送ると、開いてからの間に他の端末が直した別の台の値を古い写しで押し戻す。
  const [dirtyKeys, setDirtyKeys] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  // 🚨 サーバと合わせ直す(2026-08-30)。開いた瞬間の写しのまま居座ると、
  //   保存が1件も届いていなくても画面はずっと「済み」に見える(2026-08-17 の事故を見えなくした形)。
  //   ⚠ 直した欄(dirtyKeys)だけは手元の値を守る。人が打っている途中の値をサーバの姿で消さない。
  useEffect(() => {
    const server = lot.measurementResults || {};
    setLocalMR(prev => {
      const next = JSON.parse(JSON.stringify(server));
      dirtyKeys.forEach(k => { const cur = prev[k]; if (cur) next[k] = cur; });
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [lot.measurementResults, dirtyKeys]);
  const steps = lot.steps || [];
  const measSteps = steps.filter(s => s.type === 'measurement' && s.measurementConfig);

  const updateValue = (stepId, unitIdx, inputId, rawVal) => {
    const key = `${stepId}-${unitIdx}`;
    const valuesKey = `${key}-values`;
    const newMR = { ...localMR };
    const prevValues = newMR[valuesKey] || newMR[key]?.values || {};
    const newValues = { ...prevValues, [inputId]: rawVal === '' ? null : parseFloat(rawVal) };
    newMR[valuesKey] = newValues;

    // 再計算: 他工程の値を参照する式(cross-step)があるため、作業画面と同様に crossVals を渡す。
    // crossVals は編集中の newMR から引く(同モーダル内で他工程も直した場合の一巡遅れ回避)。collectCrossStepValues が現工程は除外する。
    const step = measSteps.find(s => s.id === stepId);
    if (step) {
      const crossVals = collectCrossStepValues({ ...lot, measurementResults: newMR }, stepId);
      const calcResults = calculateMeasurementResults(newValues, step.measurementConfig, crossVals);
      newMR[key] = { values: newValues, calcResults, timestamp: Date.now() };
    }
    setLocalMR(newMR);
    // 打った数字と、その台の計算結果。どちらも「この端末が直した物」として控える。
    setDirtyKeys(prev => { const n = new Set(prev); n.add(valuesKey); n.add(key); return n; });
  };

  // ⚠ この画面は「完了履歴のロットを机上で直す」場所なので await してよい(現場の検査動線ではない)。
  //   失敗したら **閉じない**。閉じると打ち直した値が丸ごと消える(2026-08-21 と同じ形)。
  //   ⚠ 失敗の知らせは saveData 側が出している(控えを残す + 同期エラー表示)。ここは二重に出さない。
  const handleSave = async () => {
    if (saving) return;
    // 保存前に全工程×全台を依存順(steps順=上流が先)で一巡再計算する。
    //   updateValue は編集中工程の calcResults だけ直すため、上流値を参照する下流工程(cross-step)の calcResults/isOk が
    //   古いまま残り、成績表・達成率の合否がずれる。多段依存に備えて2巡し陳腐化を解消する。
    const server = lot.measurementResults || {};
    const finalMR = JSON.parse(JSON.stringify(localMR));
    // 🚨 送る鍵の一覧。人が直した欄(dirtyKeys)に加えて、
    //   **上流を直したせいで計算結果が変わった下流の台** も入れる。ここを入れないと
    //   サーバに古い合否が残る(前は丸ごと送っていたので、たまたま直っていた)。
    const send = new Set(dirtyKeys);
    for (let pass = 0; pass < 2; pass++) {
      measSteps.forEach(step => {
        for (let u = 0; u < (lot.quantity || 1); u++) {
          const key = `${step.id}-${u}`;
          const values = finalMR[`${key}-values`] || finalMR[key]?.values;
          if (!values) continue; // 未入力の台は触らない
          const crossVals = collectCrossStepValues({ ...lot, measurementResults: finalMR }, step.id);
          const calcResults = calculateMeasurementResults(values, step.measurementConfig, crossVals);
          const nextCell = { ...(finalMR[key] || {}), values, calcResults, timestamp: finalMR[key]?.timestamp || Date.now() };
          if (JSON.stringify(nextCell) !== JSON.stringify(server[key])) send.add(key);
          finalMR[key] = nextCell;
        }
      });
    }
    // 🚨 直した所が1つも無ければ 1バイトも書かない(空マップを送るとサーバ側が丸ごと空になる)。
    const keys = Array.from(send).filter(k => finalMR[k] !== undefined);
    if (!keys.length) { onClose(); return; }
    const edited = {};
    keys.forEach(k => { edited[k] = finalMR[k]; });
    setSaving(true);
    try {
      await onSave({ measurementResults: edited });
      setSaving(false);
      onClose();
    } catch (e) {
      setSaving(false);
      console.error('測定結果の保存に失敗しました(画面は開いたままにします)', e);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="p-4 border-b bg-slate-50 font-bold flex justify-between items-center">
          <div className="flex items-center gap-2"><Ruler className="w-5 h-5 text-emerald-600" /> 測定結果の編集: {lot.orderNo}</div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {measSteps.length === 0 ? (
            <div className="text-center text-slate-400 py-10">この作業には測定項目がありません</div>
          ) : measSteps.map(step => {
            const config = step.measurementConfig;
            const inputs = config.inputs || [];
            const calcs = config.calculations || [{ id: 'default', label: '計算結果', method: config.calculation, toleranceUpper: config.toleranceUpper, toleranceLower: config.toleranceLower, unit: config.unit }];

            return (
              <div key={step.id} className="border rounded-lg overflow-hidden">
                <div className="bg-blue-50 px-3 py-2 font-bold text-sm border-b">{step.title}</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50">
                        <th className="p-2 text-left border-b font-bold w-32">入力項目</th>
                        {Array.from({ length: lot.quantity || 1 }).map((_, i) => (
                          <th key={i} className="p-2 text-center border-b font-bold">
                            #{i+1} {lot.unitSerialNumbers?.[i] ? <span className="font-normal text-slate-400">({lot.unitSerialNumbers[i]})</span> : ''}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {inputs.map(inp => (
                        <tr key={inp.id} className="border-b">
                          <td className="p-2 font-bold text-slate-700">{inp.label}</td>
                          {Array.from({ length: lot.quantity || 1 }).map((_, i) => {
                            const key = `${step.id}-${i}`;
                            const meas = localMR[key] || localMR[step.id];
                            const val = meas?.values?.[inp.id] ?? localMR[`${key}-values`]?.[inp.id] ?? '';
                            return (
                              <td key={i} className="p-1 text-center">
                                <input
                                  type="number" step="any"
                                  value={val === null ? '' : val}
                                  onChange={e => updateValue(step.id, i, inp.id, e.target.value)}
                                  className="w-20 border rounded p-1 text-center font-mono text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      {/* 計算結果表示 */}
                      {calcs.map(calc => (
                        <tr key={calc.id} className="bg-yellow-50 border-b">
                          <td className="p-2 font-bold text-blue-800">
                            {calc.label || '計算結果'}
                            {calc.toleranceLower != null && calc.toleranceUpper != null && (
                              <div className="text-xs font-normal text-slate-500">{calc.toleranceLower}~{calc.toleranceUpper} {calc.unit || ''}</div>
                            )}
                          </td>
                          {Array.from({ length: lot.quantity || 1 }).map((_, i) => {
                            const key = `${step.id}-${i}`;
                            const meas = localMR[key];
                            const cr = meas?.calcResults?.find(c => c.id === calc.id) || meas?.calcResults?.[0];
                            return (
                              <td key={i} className="p-2 text-center font-mono font-bold">
                                {cr && cr.result != null ? (
                                  <span className={cr.isOk ? 'text-green-700' : 'text-red-600'}>
                                    {cr.result.toFixed(cr.precision ?? 3)} <span className="text-xs">{cr.isOk ? 'OK' : 'NG'}</span>
                                  </span>
                                ) : '-'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
        <div className="p-4 border-t flex justify-end items-center gap-2 bg-slate-50">
          <span className="mr-auto text-xs text-slate-500">{dirtyKeys.size > 0 ? '直した欄だけを保存します' : '直した欄はありません'}</span>
          <button onClick={onClose} disabled={saving} className="px-4 py-2 text-slate-600 font-bold border rounded hover:bg-white disabled:opacity-50">キャンセル</button>
          <button onClick={handleSave} disabled={saving} className="px-6 py-2 bg-emerald-600 text-white font-bold rounded shadow hover:bg-emerald-700 disabled:bg-slate-400">{saving ? '保存中…' : '保存して更新'}</button>
        </div>
      </div>
    </div>
  );
};

export { EditMeasurementModal };
