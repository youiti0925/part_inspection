// 目的: 「操業シミュレーション → 結果の帯(差分・納期の衝突・対象外・再抽選)」 結果の差分(WhatIfDiffStrip)・納期の衝突(DueConflictStrip)・過去納期で対象外(StaleStrip)・再抽選の折りたたみ(ResampleFoldStrip)を出す小さな画面部品
// 入力: props(diff・conflicts・stale・resample・lotMetaById・templatesById ほか)
// 出力: 画面(各帯)。良し悪しの言葉は付けない
// 呼ぶ人: src/OperationsSimulationPanel.jsx(操業シミュレーション本体)
// 触る外の物: なし(画面だけ・開閉は帯の中の見せ方の state だけ)
// 確かめ方: npm test・verify-move-proof・エミュレータの操業シミュレーション(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の OperationsSimulationPanel.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { ItemNameTag } from '../partsItemName.jsx';
import { useState } from 'react';
import { tplNameOf } from '../../domain/workerPlan.js';

// ── 追記(2026-08-29 あら探し係): what-ifの引き直し差分の帯 ──────────────────
//   🚨 盤面係が <WhatIfDiffStrip> を使う所まで書いて **定義を書かずに** 終えていた。
//     未定義のまま描くと ReferenceError で ErrorBoundary が盤全体を覆う(白画面と同種)。
//     このリポジトリの eslint は JSX の未定義部品を見張らない(実測済み)ので、ここに実体を置く。
//   材料は buildResampleDiff の戻り値({rows, summary})だけ。null なら何も描かない
//   (「同じ土俵の通常が居るか」等の絞りは呼ぶ側 whatifResampleDiff が全部済ませている)。
//   🚨 契約§5: 差が0の物は「変わらない」に数えるだけで、良し悪しの言葉を付けない。
function WhatIfDiffStrip({ diff = null, lotMetaById = null }) {
  if (!diff || !diff.summary) return null;
  const rows = Array.isArray(diff.rows) ? diff.rows : [];
  const s = diff.summary;
  if (!s.judgedBoth) {
    return (
      <div className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-[12px] font-bold text-slate-600">
        🎲 通常との引き直し差分: 通常とこのシナリオの両方に判定の材料が揃ったロットが0件のため、差は出せません（片側だけの物は数えません）。
      </div>
    );
  }
  // 決まり12: 品目コード｜テンプレ。差分の行は orderNo/model しか運ばないので、テンプレ名は lotMetaById から引く。
  const nameOf = (r) => {
    const meta = (lotMetaById && lotMetaById.get(String(r.lotId))) || {};
    return `${r.orderNo || r.lotId} ${r.model || ''}｜${meta.tplName || 'テンプレ名なし'}`.trim();
  };
  const chipTone = (d) => (d < 0 ? 'bg-rose-50 border-rose-300 text-rose-700'
    : d > 0 ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
      : 'bg-white border-slate-300 text-slate-500');
  const PROV_NOTE = '仮の数字: この見立ての材料の過半が、本人ではなく全員の実測からの借り物です。幅は広めに見てください';
  return (
    <div className="rounded-lg border border-violet-200 bg-violet-50/60 px-3 py-2">
      <div className="text-[12.5px] font-black text-violet-800">
        🎲 通常との引き直し差分（納期までに収まった回数・10回中◯回）
        <span className="ml-2 text-[11.5px] font-bold text-slate-600">
          判定 {s.judgedBoth}件 ｜ <span className="text-rose-700">下がる {s.down}件</span> ｜ <span className="text-emerald-700">上がる {s.up}件</span> ｜ 変わらない {s.same}件
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {rows.slice(0, 14).map((r) => (
          <span
            key={r.lotId}
            title={`通常 ${r.baseHit}/${r.baseDraws}回 → このシナリオ ${r.scnHit}/${r.scnDraws}回${r.provisional ? `。${PROV_NOTE}` : ''}`}
            className={`text-[11.5px] font-black rounded px-1.5 py-0.5 border ${chipTone(r.delta)}`}
          >
            {nameOf(r)} 10回中{r.baseOf10}回→{r.scnOf10}回{r.delta !== 0 ? `（${r.delta > 0 ? '+' : ''}${r.delta}）` : ''}{r.provisional ? '※仮' : ''}
          </span>
        ))}
        {rows.length > 14 && <span className="fi-tap-text text-slate-500 self-center">…ほか{rows.length - 14}件（下がる物から順）</span>}
      </div>
      <div className="mt-1 fi-tap-text leading-snug text-slate-500">
        同じ土俵（同じ入力・基準時刻・範囲・日数・工数モード）で計算した「通常」との差だけを出しています。両方に判定の材料が揃ったロットだけ数え、片側だけの物は数えません。※仮＝材料の過半が全員の実測からの借り物です。
      </div>
    </div>
  );
}

function DueConflictStrip({ conflicts = [], templatesById = null }) {
  if (!conflicts.length) return null;
  return (
    <details className="rounded-lg border-2 border-rose-300 bg-rose-50 px-3 py-1.5">
      <summary className="flex min-h-11 cursor-pointer items-center fi-tap-text font-black text-rose-700">⚠ 納期の更新が必要 {conflicts.length}件 — 入荷が納期より後(矛盾)。入荷登録されたら納期も直す決まり(2026-08-28)</summary>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {conflicts.map((c) => (
          <span key={c.id} className="fi-tap-text font-bold bg-white border border-rose-300 text-rose-700 rounded px-1.5 py-0.5">{c.orderNo} {c.model}<ItemNameTag model={c.model} className="font-normal" />{`｜${tplNameOf(templatesById, c.templateId) || 'テンプレ名なし'}`}</span>
        ))}
      </div>
    </details>
  );
}

function StaleStrip({ stale = [], templatesById = null }) {
  if (!stale.length) return null;
  return (
    <details className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5">
      <summary className="flex min-h-11 cursor-pointer items-center fi-tap-text font-bold text-slate-600">過去納期のため対象外 {stale.length}件(処理済みか登録間違いの可能性。入荷登録が付けば自動で対象に戻ります)</summary>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {stale.map((c) => (
          <span key={c.id} className="fi-tap-text bg-white border border-slate-300 text-slate-500 rounded px-1.5 py-0.5">{c.orderNo} {c.model}<ItemNameTag model={c.model} className="font-normal" />{`｜${tplNameOf(templatesById, c.templateId) || 'テンプレ名なし'}`}</span>
        ))}
      </div>
    </details>
  );
}

function ResampleFoldStrip({ resample = null, lotById = null, templatesById = null }) {
  const [open, setOpen] = useState(false);
  const by = (resample && resample.byLot) || {};
  const rows = Object.keys(by)
    .map((id) => ({ id, r: by[id], lot: lotById ? lotById.get(String(id)) : null }))
    .filter((x) => x.r && x.r.ok !== false && x.r.onTime && Number(x.r.onTime.draws) > 0)
    .map((x) => ({ ...x, rate: x.r.onTime.hit / x.r.onTime.draws }))
    .sort((a, b) => a.rate - b.rate);
  const of10 = (x) => Math.round(x.rate * 10);
  const danger = rows.filter((x) => of10(x) <= 6);
  const warn = rows.filter((x) => of10(x) >= 7 && of10(x) <= 8);
  if (!rows.length) return null;
  const perfect = rows.filter((x) => of10(x) === 10).length;
  const nameOf = (x) => {
    const l = x.lot || {};
    return `${l.orderNo || x.id} ${l.model || ''}｜${tplNameOf(templatesById, l.templateId) || 'テンプレ名なし'}`.trim();
  };
  const provOf = (x) => {
    const p = (x.r && x.r.provenance) || {};
    const tc = p.tierCounts || {};
    return `実測から${x.r.onTime.draws}回試した(割付はS1の1本のまま・時間だけ引き直す近似)。材料の段: 本人×工程×品目コード${tc.tier1 || 0}件/本人×工程${tc.tier2 || 0}件/工程×品目コードの全員${tc.tier3 || 0}件/工程の全員${tc.tier4 || 0}件${p.usedRecentN ? `・各セル直近${p.usedRecentN}件まで` : ''}`;
  };
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        /* 🚨 2026-09-18 写しの実測: この1行は案A で **主役のすぐ下** へ移ったので、
           押す所が 32px・字が 11.5px だと決まり(44px・12px)を破る。rem の段へ直す。
           ⚠ 文言は1文字も変えていない。 */
        className="min-h-11 w-full text-left rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-1.5 text-2xs font-black text-indigo-800 hover:bg-indigo-50"
      >
        🎲 工数ばらつき試算: 判定{rows.length}件中{perfect}件が10/10
        <span className="ml-2 text-2xs font-bold text-cyan-700">{open ? '畳む' : '詳細を見る'}</span>
      </button>
      {open ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2">
          <div className="text-[12.5px] font-black text-indigo-800">
            🎲 納期の確からしさ(実測の引き直し・{resample.draws}回)
            <span className="ml-2 text-[11.5px] font-bold text-slate-600">判定 {rows.length}件 ｜ <span className="text-rose-700">10回中6回以下 {danger.length}件</span> ｜ <span className="text-amber-700">7〜8回 {warn.length}件</span></span>
            {resample && resample.skipped && resample.skipped.capped > 0 && (
              <span className="ml-2 fi-tap-text text-slate-500">※納期の遠い{resample.skipped.capped}件は今回は計算していません</span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {rows.slice(0, 14).map((x) => (
              <span key={x.id}
                title={provOf(x)}
                className={`text-[11.5px] font-black rounded px-1.5 py-0.5 border ${of10(x) <= 6 ? 'bg-rose-50 border-rose-300 text-rose-700' : of10(x) <= 8 ? 'bg-amber-50 border-amber-300 text-amber-800' : 'bg-white border-emerald-300 text-emerald-700'}`}>
                {nameOf(x)} 10回中{of10(x)}回
              </span>
            ))}
            {rows.length > 14 && <span className="fi-tap-text text-slate-500 self-center">…ほか{rows.length - 14}件(危ない順)</span>}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export { WhatIfDiffStrip, DueConflictStrip, StaleStrip, ResampleFoldStrip };
