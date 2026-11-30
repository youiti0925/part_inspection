// 目的: 「操業シミュレーション → 小さな箱と窓(焦点の箱・ロット一覧・根拠)」 焦点を当てる箱(GearFocusBox)・ロット一覧の窓(LotListDialog)・根拠とデータ監査の折りたたみ(EvidenceCard)
// 入力: props(id・focus・req・lots・onClose・onPick・open・onToggle ほか)
// 出力: 画面(箱・窓・折りたたみ)。背景を押しても閉じるだけで何も確定しない
// 呼ぶ人: src/OperationsSimulationPanel.jsx(操業シミュレーション本体)
// 触る外の物: なし(画面だけ)
// 確かめ方: npm test・verify-move-proof・エミュレータの操業シミュレーション(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の OperationsSimulationPanel.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { ItemNameTag } from '../partsItemName.jsx';
import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { SoloDependencyPanel } from '../../SoloDependencyPanel.jsx';
import { tplNameOf } from '../../domain/workerPlan.js';

function GearFocusBox({ id, focus, title, children }) {
  const on = focus === id;
  const boxRef = useRef(null);
  useEffect(() => {
    if (!on) return undefined;
    // ⚠ 開いた物が画面の外だと「押しても何も起きない」に見える。必ず見える所まで送る
    //   （handleOpenEvidence と同じやり方。写しではなく、同じ形を踏襲しているだけ）。
    const t = setTimeout(() => {
      const el = boxRef.current;
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
    return () => clearTimeout(t);
  }, [on]);
  return (
    <div
      ref={boxRef}
      data-opsim-gear-section={id}
      data-opsim-gear-focus={on ? '1' : undefined}
      /* 🚨 scroll-mt … 引き出しの見出しは sticky で上に貼り付いている。それを見込んで
         止める位置を下げないと、「▼ ここです」の行が見出しの下へ潜って読めない（実測）。
         rem 段のクラスで指定（px 直書きをしない）。 */
      className={on ? 'scroll-mt-12 rounded-2xl border-2 border-amber-400 bg-amber-50 p-2' : undefined}
    >
      {on ? (
        <div className="mb-1.5 text-2xs font-black leading-snug text-amber-800">
          ▼ ここです：{title}
        </div>
      ) : null}
      {children}
    </div>
  );
}

function LotListDialog({ req, lots, onClose, onPick, templatesById = null }) {
  const ids = Array.isArray(req && req.lotIds) ? req.lotIds : [];
  const byId = new Map();
  (Array.isArray(lots) ? lots : []).forEach((l) => {
    const id = (l && (l.__id || l.id)) || '';
    if (id) byId.set(String(id), l);
  });
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-2xl max-h-[80vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={req.title}
      >
        <div className="shrink-0 flex items-center gap-2 border-b border-slate-200 px-3 py-2">
          <span className="text-sm font-black text-slate-800">{req.title}</span>
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-2xs font-black text-slate-600 tabular-nums">
            {ids.length}{req.unit || '件'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto min-h-11 px-3 rounded-lg border border-slate-300 bg-white text-2xs font-bold text-slate-700 hover:bg-slate-50"
          >
            閉じる
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-2">
          {ids.length === 0 ? (
            <div className="p-3 text-2xs text-slate-500">1件もありません。</div>
          ) : (
            <ul className="flex flex-col gap-1">
              {ids.map((id) => {
                const l = byId.get(String(id));
                return (
                  <li key={id}>
                    <button
                      type="button"
                      onClick={() => onPick && onPick(id)}
                      className="w-full text-left min-h-[44px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-cyan-50"
                    >
                      <span className="block text-xs font-bold text-slate-800">
                        {(l && l.model) || '（品目コードの記録がありません）'}
                        {l && l.model ? <ItemNameTag model={l.model} modelText={l.modelText} /> : null}
                        <span className="font-bold text-slate-500">{`｜${tplNameOf(templatesById, l && l.templateId) || 'テンプレ名なし'}`}</span>
                      </span>
                      <span className="block text-2xs text-slate-500">
                        {(l && l.orderNo) ? `指図 ${l.orderNo}・` : ''}
                        {(l && (l.quantity || 1)) || 1}台
                        {(l && l.dueDate) ? `・納期 ${l.dueDate}` : ''}
                        <span className="text-slate-400">（{id}）</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="shrink-0 border-t border-slate-200 px-3 py-1.5 text-2xs text-slate-500">
          この一覧は計算が返したロットIDをそのまま出しています（画面で数え直していません）。
          押すと、そのロットを盤で選びます。
        </div>
      </div>
    </div>
  );
}

function EvidenceCard({ open, onToggle, lots, templates, workers, innerRef }) {
  return (
    <div ref={innerRef} className="bg-white border border-slate-200 shadow-sm rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-50"
      >
        {open ? <ChevronDown className="w-4 h-4 shrink-0 text-cyan-600" /> : <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" />}
        <Search className="w-4 h-4 shrink-0 text-cyan-600" />
        <span className="min-w-0">
          <span className="block text-sm font-black leading-tight text-slate-800">根拠・データ監査</span>
          <span className="block mt-0.5 text-2xs leading-snug text-slate-500">
            この見立てが使っている「やった記録」を、工程ごとに数え直して見ます。開いて計算を押すまでは何も走りません。
          </span>
        </span>
      </button>
      {open ? (
        <div className="border-t border-slate-200 p-2.5">
          <SoloDependencyPanel lots={lots} templates={templates} workers={workers} />
        </div>
      ) : null}
    </div>
  );
}

export { GearFocusBox, LotListDialog, EvidenceCard };
