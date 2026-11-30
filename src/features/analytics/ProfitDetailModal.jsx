// 目的: 「分析 → 改善PDCA → 重点工程の詳細の窓」 儲けどころの1工程の根拠(集計に使ったロット・他型式の同工程との比較・年間の人件費と削減見込)を見せ、改善カルテ化の入口を出す
// 入力: props(row・lots・settings など)と、同じ機能の計算 profitDetail(profitRanking.js)
// 出力: 窓の表示(JSX)。保存はしない(カルテ化は親の関数 onCardize を呼ぶだけ)
// 呼ぶ人: src/features/analytics/ImprovementCardsPanel.jsx
// 触る外の物: なし(表示だけ)
// 確かめ方: npm test・エミュレータの画面比較(shot-analysis-k9.mjs の「改善PDCA_重点工程の詳細の窓」)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import { pdcaFmtSec, pdcaFmtDate } from '../../domain/pdcaFormat.js';
import { profitDetail } from './profitRanking.js';

// 重点工程の詳細モーダル: なぜ上位なのか + 計算の内訳(実数つき) + 類似比較 + 根拠データ(確認用)
const ProfitDetailModal = ({ row, lots = [], settings = {}, rate = 0, onClose, onCardize, alreadyCarded }) => {
  const detail = useMemo(() => profitDetail(lots, settings, { model: row.model, stepKey: row.stepKey, startMs: Date.now() - 365 * 86400000, endMs: Date.now() }), [lots, settings, row.model, row.stepKey]);
  const yen = (n) => `¥${Math.round(n).toLocaleString()}`;
  const hrs = (sec) => `${(sec / 3600).toFixed(1)}時間`;
  const gap = Math.abs(row.median - row.target);
  const overUnder = row.median > row.target ? '遅い' : (row.median < row.target ? '速い' : '同じ');
  const myCompIdx = detail.compares.findIndex(c => c.model === row.model);
  // compares は median 昇順(index 0 = 最速)。自分より速い品目コードの数 = 自分の位置 myCompIdx。
  // (旧: length-1-myCompIdx は「自分より遅い品目コードの数」を数えており速い/遅いが反転していた)
  const slowerThan = detail.compares.length > 1 ? Math.max(0, myCompIdx) : 0; // 自分より速い(=自分が遅れている)品目コードの数
  return (
    <div className="fixed inset-0 z-[210] bg-black/50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full max-w-2xl max-h-[92vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="bg-slate-800 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <h3 className="font-bold flex items-center gap-2 min-w-0"><TrendingUp className="w-5 h-5 shrink-0" /><span className="truncate">{row.model} ／ {row.stepTitle}</span></h3>
          <button onClick={onClose} className="px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-bold shrink-0">閉じる</button>
        </div>
        <div className="flex-1 min-h-0 p-4 overflow-y-auto space-y-4 text-sm text-slate-700">
          {/* なぜ上位か(一言) */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
            <div className="font-bold text-slate-800 mb-1">なぜこの工程が上位なのか</div>
            この工程は1年で合計 <b>{hrs(row.annualCostSec)}</b>{rate > 0 ? <>（人件費にすると <b>{yen(row.annualCostYen)}</b>）</> : null} かかっています。
            {row.hasTarget
              ? <> 1台あたり目標 {pdcaFmtSec(row.target)} に対し実績は {pdcaFmtSec(row.median)} で、目標より <b>{pdcaFmtSec(gap)} {overUnder}</b>です。{row.reductionPerUnit > 0 ? <> 目標まで縮めれば年 <b className="text-emerald-700">{hrs(row.annualSaveSec)}{rate > 0 ? `（${yen(row.annualSaveYen)}）` : ''}</b> 浮きます。</> : <> 既に目標より速いので、これ以上の短縮余地は小さいです（コストの山として把握用）。</>}</>
              : <> この工程は目標時間が未設定のため、削減見込は出していません（時間の山として把握用）。</>}
          </div>

          {/* 計算の内訳(実数つき) */}
          <div>
            <div className="font-bold text-slate-800 mb-1">計算の内訳（実際の数字）</div>
            <table className="w-full text-xs border-collapse">
              <tbody>
                <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500 w-1/2">① 年間台数{row.annualUnitsSource === 'actual' ? '（経営分析で登録した実台数）' : '（実績からの推定）'}</td><td className="py-1.5 text-right font-mono font-bold">{row.annualUnits.toLocaleString()} 台/年 <span className={`fi-tap-text font-bold px-1 rounded ${row.annualUnitsSource === 'actual' ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>{row.annualUnitsSource === 'actual' ? '登録値' : '推定'}</span></td></tr>
                {/* ⚠ここは「書いてある式で電卓を叩いたら画面の数字になる」ことが条件。
                    分子は row.n(教育中を除いた速さの標本数)ではなく row.execAll(実際にやった回数)。 */}
                {row.annualUnitsSource !== 'actual' && <tr className="border-b border-slate-100"><td className="py-1 text-slate-400 fi-tap-text" colSpan={2}>└ 台数の出し方: この期間に <b>実際にやった {(row.execAll || 0).toLocaleString()}回</b>{row.traineeN > 0 ? <>（うち🎓教育中 {row.traineeN.toLocaleString()}回。回数には含めます）</> : null} の実績ペースを365日換算した概算です（{(row.execAll || 0).toLocaleString()}回 × 365日 ÷ {(row.windowDays || 365).toLocaleString()}日 ＝ <b>{(row.measuredAnnual || 0).toLocaleString()}</b>／端数四捨五入）。経営分析タブで実際の年間生産台数を登録すると、この値が登録値に置き換わり金額が正確になります。</td></tr>}
                <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">② 1台あたりの時間（実績の中央値・{detail.srcLots.reduce((s, x) => s + x.count, 0)}台ぶん）</td><td className="py-1.5 text-right font-mono font-bold">{pdcaFmtSec(row.median)}</td></tr>
                <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">③ 年間の合計時間 ＝ ① × ②</td><td className="py-1.5 text-right font-mono font-bold">{hrs(row.annualCostSec)}</td></tr>
                {rate > 0 && <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">④ 年間人件費 ＝ ③ × 時給{yen(rate)}/時</td><td className="py-1.5 text-right font-mono font-bold">{yen(row.annualCostYen)}</td></tr>}
                <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">⑤ 1台あたりの目標</td><td className="py-1.5 text-right font-mono">{row.hasTarget ? pdcaFmtSec(row.target) : '未設定'}</td></tr>
                {row.hasTarget && <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">⑥ 1台あたりの短縮余地 ＝ ② − ⑤</td><td className="py-1.5 text-right font-mono">{row.reductionPerUnit > 0 ? pdcaFmtSec(row.reductionPerUnit) : '0（目標より速い）'}</td></tr>}
                {row.hasTarget && row.reductionPerUnit > 0 && <tr><td className="py-1.5 text-emerald-700 font-bold">⑦ 年間削減見込 ＝ ① × ⑥{rate > 0 ? ' × 時給' : ''}</td><td className="py-1.5 text-right font-mono font-bold text-emerald-700">{hrs(row.annualSaveSec)}{rate > 0 ? ` ＝ ${yen(row.annualSaveYen)}` : ''}</td></tr>}
              </tbody>
            </table>
            <div className="text-xs text-slate-400 mt-1">※ 中央値＝実績の真ん中の値（極端に速い/遅い台に引っぱられないため平均でなく中央値）。年間台数は直近1年の完了数。</div>
          </div>

          {/* 類似比較 */}
          {detail.compares.length > 1 && (
            <div>
              <div className="font-bold text-slate-800 mb-1">他の品目コードの同じ「{detail.titlePart}」と比べて</div>
              <div className="text-[12px] text-slate-600 mb-1">{slowerThan > 0 ? <>この品目コードは他より <b>{slowerThan}品目コードぶん遅い</b>方です。</> : <>この品目コードは同工程の中で速い方です。</>}（中央値が小さいほど速い）</div>
              <table className="w-full text-xs border-collapse">
                <thead><tr className="bg-slate-100 text-slate-500"><th className="px-2 py-1 text-left">品目コード</th><th className="px-2 py-1 text-right">1台の中央値</th><th className="px-2 py-1 text-right">台数</th></tr></thead>
                <tbody>{detail.compares.slice(0, 8).map((c, i) => (<tr key={i} className={`border-b border-slate-50 ${c.model === row.model ? 'bg-amber-50 font-bold' : ''}`}><td className="px-2 py-1">{c.model}{c.model === row.model ? '（この工程）' : ''}</td><td className="px-2 py-1 text-right font-mono">{pdcaFmtSec(c.median)}</td><td className="px-2 py-1 text-right font-mono text-slate-400">{c.n}</td></tr>))}</tbody>
              </table>
            </div>
          )}

          {/* 根拠データ(確認用) */}
          <div>
            <div className="font-bold text-slate-800 mb-1">根拠データ（この一覧から計算しています・確認用）</div>
            <div className="max-h-48 overflow-auto border rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-100 text-slate-500"><tr><th className="px-2 py-1 text-left">指図</th><th className="px-2 py-1 text-right">完了日</th><th className="px-2 py-1 text-right">台数</th><th className="px-2 py-1 text-right">この工程の中央値</th></tr></thead>
                <tbody>
                  {detail.srcLots.length === 0 && <tr><td colSpan={4} className="text-center text-slate-400 py-3">該当データなし</td></tr>}
                  {detail.srcLots.map((s, i) => (<tr key={i} className="border-b border-slate-50"><td className="px-2 py-1 font-mono">{s.orderNo}</td><td className="px-2 py-1 text-right text-slate-500">{pdcaFmtDate(s.completedAt)}</td><td className="px-2 py-1 text-right font-mono">{s.count}</td><td className="px-2 py-1 text-right font-mono">{pdcaFmtSec(s.median)}</td></tr>))}
                </tbody>
              </table>
            </div>
            <div className="text-xs text-slate-400 mt-1">指図 {detail.srcLots.length} 件・合計 {detail.srcLots.reduce((s, x) => s + x.count, 0)} 台。この台数と時間から上の②③を計算しています。</div>
          </div>

          {/* CTA */}
          <div className="flex justify-end pt-1">
            {alreadyCarded
              ? <span className="text-xs text-slate-400">この工程は改善カルテ作成済みです</span>
              : <button onClick={() => { onCardize(row); onClose(); }} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-sm">この工程を改善テーマにする（カルテ化）</button>}
          </div>
        </div>
      </div>
    </div>
  );
};

export { ProfitDetailModal };
