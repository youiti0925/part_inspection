// 目的: 「実データ分析の窓(読み取り専用)」 1コンボ(型式×テンプレ)の完了ロットの実際の作業順を見比べ、改善シグナルを見せる
// 入力: props(combo・lots・settings・onClose・currentStrict・onMakeStrict・onSetGuide・onEditTemplate)
// 出力: 窓の表示(JSX)。何も書き換えない(ボタンは親の関数を呼ぶだけ)
// 呼ぶ人: src/App.jsx(作業最適化の分析のコンボを選んだ時)
// 触る外の物: なし(表示だけ)
// 確かめ方: npm test・エミュレータの画面比較(K9)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { X, Lightbulb } from 'lucide-react';
import { MultiUnitGantt } from '../../StrictModeManager.jsx';
import { sameGroupModels } from '../../domain/groupOfModel.js';
import { analyzeLotsForReview } from './workOrderCalc.js';

// 実データ分析モーダル(読み取り専用): 1コンボの全ロットの実作業順を見比べ、改善シグナルを出す。
const WorkOrderReviewModal = ({ combo, lots = [], settings = {}, onClose, currentStrict = null, onMakeStrict, onSetGuide, onEditTemplate }) => {
  const data = useMemo(() => {
    if (!combo) return null;
    const groupModels = sameGroupModels(combo.model, settings);
    const completed = (lots || []).filter(l => l.status === 'completed' && groupModels.includes(l.model) && l.templateId === combo.templateId);
    const sample = completed.find(l => l.steps && l.steps.length) || completed[0];
    if (!sample) return { empty: true };
    return { ...analyzeLotsForReview(sample.steps, completed), grouped: groupModels.length > 1, groupModels, qty: sample.quantity || 1 };
  }, [combo, lots, settings]);
  const [openLots, setOpenLots] = useState({});
  // 現場の「気づき・改善」(type:'improvement') をこのコンボの全ロットから集める(完了/進行中問わず)。
  const improvements = useMemo(() => {
    if (!combo) return [];
    const groupModels = sameGroupModels(combo.model, settings);
    const comboLots = (lots || []).filter(l => groupModels.includes(l.model) && l.templateId === combo.templateId);
    const out = [];
    comboLots.forEach(l => (l.interruptions || []).forEach(it => { if (it.type === 'improvement') out.push({ ...it, lotOrderNo: l.orderNo, lotModel: l.model }); }));
    return out.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }, [combo, lots, settings]);
  const IMPROVE_LABELS = { split: '細分化', add: '追加', change: '変更', remove: '削除', order: '順番変更', other: 'その他' };
  if (!combo) return null;
  const fmtDate = (ts) => ts ? new Date(ts).toLocaleDateString() : '-';
  const ok = data && !data.empty && data.lotsWithTime > 0;
  const unneeded = ok ? Object.entries(data.skipRate).filter(([, v]) => v.pct >= 50).sort((a, b) => b[1].pct - a[1].pct) : [];
  const batchSig = ok ? Object.entries(data.blockAgg).filter(([, v]) => v.pct >= 50).sort((a, b) => b[1].pct - a[1].pct) : [];
  const orderVaries = ok && data.orderSignatures.length > 1;
  return (
    <div className="fixed inset-0 z-[140] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-3 border-b bg-gradient-to-r from-indigo-50 to-slate-50 flex items-center justify-between">
          <div>
            <div className="text-xs text-indigo-700 font-bold">実データ分析（読み取り専用）</div>
            <div className="text-lg font-black text-slate-800">{combo.model} <span className="text-sm font-normal text-slate-500">× {combo.templateName}</span></div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-200 rounded-lg"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-auto p-4 space-y-4">
          {!ok ? (
            <div className="text-center text-slate-400 py-12">時刻データのある完了ロットがありません。</div>
          ) : (<>
            <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2 border">
              完了 {data.totalLots}ロット / 時刻データあり <b>{data.lotsWithTime}</b>ロット / {data.qty}台
              {data.grouped && <span className="ml-2 text-indigo-600">（品目グループ {data.groupModels.length}品目コードを合算）</span>}
            </div>
            <div>
              <div className="font-bold text-sm text-slate-700 mb-1">① 作業順の揃い具合</div>
              <div className="text-xs text-slate-500 mb-1">テンプレ順: {data.tmplTitles.join(' › ')}</div>
              {orderVaries
                ? <div className="text-xs text-rose-700 font-bold mb-1">⚠ ロットで作業順がバラついています（{data.orderSignatures.length}パターン）</div>
                : <div className="text-xs text-emerald-700 font-bold mb-1">✓ 全ロットが同じ作業順</div>}
              <div className="space-y-1">
                {data.orderSignatures.map((p, i) => (
                  <div key={i} className="text-xs flex items-start gap-2">
                    <span className="bg-slate-200 px-1.5 rounded font-bold shrink-0">{p.n}ロット</span>
                    <span className="text-slate-700">{p.sig}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="font-bold text-sm text-slate-700 mb-1">② 各ロットの実作業順（<span className="text-indigo-700">▦=全台まとめ</span> / <span className="text-purple-700">紫=自動測定</span>）</div>
              <div className="space-y-1.5">
                {data.perLot.map((p, i) => (
                  <div key={i} className="border rounded-lg p-2 bg-white">
                    <div className="flex items-center gap-2 text-xs mb-1 flex-wrap">
                      <span className="font-bold text-slate-700">指図{p.orderNo}</span>
                      <span className="text-slate-400">{p.model} / {p.qty}台 / {fmtDate(p.completedAt)}</span>
                      {p.matchesTemplate ? <span className="text-emerald-600 font-bold">✓テンプレ通り</span> : <span className="text-rose-600 font-bold">⚠順序ちがい</span>}
                      {p.ganttUnits && p.ganttUnits.length > 0 && (
                        <button onClick={() => setOpenLots(o => ({ ...o, [p.orderNo]: !o[p.orderNo] }))} className="ml-auto text-xs text-indigo-600 hover:underline font-bold">{openLots[p.orderNo] ? '台ごとの流れを閉じる' : '台ごとの作業の流れ▼'}</button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {p.actualOrder.map((t, j) => (
                        <span key={j} className={`px-1.5 py-0.5 rounded text-xs border ${data.autoTitles.includes(t) ? 'bg-purple-50 border-purple-300 text-purple-700' : p.blocks[t] ? 'bg-indigo-100 border-indigo-300 text-indigo-800 font-bold' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                          {p.blocks[t] ? '▦' : ''}{t}
                        </span>
                      ))}
                    </div>
                    {openLots[p.orderNo] && p.ganttUnits && (
                      <div className="mt-2 bg-slate-50 rounded border p-2 max-h-72 overflow-auto">
                        <div className="text-xs text-slate-500 mb-1 flex items-center gap-2"><span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 bg-blue-500 rounded-sm inline-block" />手動</span><span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 bg-violet-500 rounded-sm inline-block" />自動測定</span> ／ 同じ横軸＝並行作業が見える</div>
                        <MultiUnitGantt lot={{ orderNo: p.orderNo, units: p.ganttUnits }} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="font-bold text-sm text-slate-700 mb-1">③ 改善シグナル（データ根拠）</div>
              <div className="space-y-1 text-xs">
                {orderVaries && <div className="bg-amber-50 border border-amber-200 rounded p-2">🔀 <b>順番がばらつく</b>：②で入れ替わってる工程を比べ、速い順に揃える/テンプレ変更を検討。</div>}
                {batchSig.length > 0 && <div className="bg-indigo-50 border border-indigo-200 rounded p-2">▦ <b>まとめ作業</b>：{batchSig.map(([t, v]) => `${t}(${v.b}/${v.n}ロット${v.confident ? '・確定' : '・参考'})`).join('・')} → テンプレで“まとめ”/上に集約を検討。</div>}
                {unneeded.length > 0 && <div className="bg-rose-50 border border-rose-200 rounded p-2">🗑 <b>不要工程の候補</b>：{unneeded.map(([t, v]) => `${t}(該当なし ${v.sk}/${v.tot}台=${v.pct}%)`).join('・')} → テンプレから外す検討。</div>}
                {!orderVaries && batchSig.length === 0 && unneeded.length === 0 && <div className="text-slate-400">目立つ改善シグナルなし（安定）。</div>}
              </div>
            </div>
          </>)}
          {/* ④ 現場の気づき・改善(工程追加・変更の手がかり) ― 時刻データの有無に関係なく表示 */}
          <div>
            <div className="font-bold text-sm text-slate-700 mb-1 flex items-center gap-1"><Lightbulb className="w-4 h-4 text-indigo-600" /> 現場の気づき・改善（工程の追加・変更の手がかり）</div>
            {improvements.length === 0
              ? <div className="text-xs text-slate-400">まだありません。作業画面の「気づき・改善」から、工程の細分化・追加・変更などを理由つきで残せます（＝工程“追加”の手がかりはここから）。</div>
              : <div className="space-y-1">
                {improvements.map((it, i) => {
                  const reason = (it.label || '').split('：').slice(1).join('：').trim() || it.label || '';
                  return (
                    <div key={i} className="text-xs border border-indigo-100 bg-indigo-50/40 rounded p-1.5 flex items-start gap-2">
                      <span className="bg-indigo-600 text-white px-1.5 py-0.5 rounded font-bold shrink-0">{IMPROVE_LABELS[it.improvementKind] || '改善'}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-slate-700">{it.targetStepTitle && <b className="text-indigo-700">[{it.targetStepTitle}] </b>}{reason}</div>
                        <div className="text-xs text-slate-400">{it.workerName || '?'}・指図{it.lotOrderNo}・{it.timestamp ? new Date(it.timestamp).toLocaleDateString() : ''}</div>
                      </div>
                    </div>
                  );
                })}
              </div>}
          </div>
        </div>
        <div className="px-4 py-2.5 border-t bg-slate-50">
          <div className="text-xs text-slate-500 mb-1.5">見て納得したら、ここから動かす（厳密化・様子見は履歴に残ります）：</div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => { onMakeStrict && onMakeStrict(); onClose && onClose(); }} disabled={currentStrict === true}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${currentStrict === true ? 'bg-rose-100 text-rose-400 border-rose-200 cursor-default' : 'bg-rose-600 text-white border-rose-700 hover:bg-rose-700'}`}>
              {currentStrict === true ? '✓ この順番を厳密化中' : '🔒 この順番を厳密化'}
            </button>
            <button onClick={() => onEditTemplate && onEditTemplate()} className="px-3 py-1.5 rounded-lg text-xs font-bold border bg-indigo-600 text-white border-indigo-700 hover:bg-indigo-700">✏️ テンプレを改善（並べ替え・追加・削除）</button>
            <button onClick={() => { onSetGuide && onSetGuide(); onClose && onClose(); }} disabled={currentStrict === false}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${currentStrict === false ? 'bg-slate-200 text-slate-400 border-slate-200 cursor-default' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}>👀 ガイドで様子見</button>
          </div>
          <div className="mt-2 text-xs text-slate-500 bg-amber-50 border border-amber-200 rounded p-1.5">
            💡 <b>工程の「追加」は時間データからは出ません</b>（既にあてる工程しか記録されないので）。追加の手がかりは現場の<b>「軽微不良・改善提案・不具合・クレーム」</b>です（ヘッダーの「不良/クレーム」やノート）。＝<b>並べ替え・削除・まとめ＝この時間データから／追加＝現場の声から</b>、と出どころが違います。
          </div>
        </div>
      </div>
    </div>
  );
};

export { WorkOrderReviewModal };
