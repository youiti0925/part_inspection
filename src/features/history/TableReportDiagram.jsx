// 目的: 「履歴 → 成績表の表の図」 成績表の寸法の表を図にして描く
// 入力: step・値(props)
// 出力: 描いた図(画面)
// 呼ぶ人: features/history の成績表の印刷
// 触る外の物: なし(描くだけ)
// 確かめ方: npm test・verify-move-proof・エミュレータで 履歴→成績表。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect } from 'react';

// --- ReportPreview: フルスクリーン成績表プレビュー (最終検査アプリ方式) ---
// 成績表テーブルモード用: 設定プレビューと同じスタイルの図に実測値を載せる + 計算結果を右側に表示
// 画像のアスペクト比は自前で検出してコンテナに適用 (設定プレビューと位置がずれない)
const TableReportDiagram = ({ config, measValues, calcResults, unitLabel }) => {
  const [imageAspect, setImageAspect] = useState(null);
  useEffect(() => {
    if (!config?.diagramImage) { setImageAspect(null); return; }
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) setImageAspect(img.naturalWidth / img.naturalHeight);
    };
    img.onerror = () => setImageAspect(null);
    img.src = config.diagramImage;
  }, [config?.diagramImage]);

  const inputs = config?.inputs || [];
  const arrows = config?.arrows || [];

  // 矢印評価
  const arrowResults = (arrows || []).map(arr => {
    const calcMap = {};
    (calcResults || []).forEach(cr => { if (cr?.id) calcMap[cr.id] = cr.result; });
    const allValues = { ...measValues, ...calcMap };
    const valA = Number(allValues[arr.sourceA]);
    const valB = Number(allValues[arr.sourceB]);
    const inputA = inputs.find(i => i.id === arr.sourceA);
    const inputB = inputs.find(i => i.id === arr.sourceB);
    let pos = arr.position;
    if (!pos) {
      if (inputA && inputB) pos = { x: (inputA.x + inputB.x) / 2, y: (inputA.y + inputB.y) / 2 };
      else pos = { x: 50, y: 50 };
    }
    if (!Number.isFinite(valA) || !Number.isFinite(valB)) return { ...arr, pos, dir: null };
    const threshold = Number(arr.threshold) || 0;
    const diff = valA - valB;
    let dir;
    if (Math.abs(diff) <= threshold) dir = 'equal';
    else if (diff > 0) dir = 'up';
    else dir = 'down';
    return { ...arr, pos, dir, diff };
  });

  return (
    <div className="flex flex-row gap-2 w-full items-start" style={{ pageBreakInside: 'avoid' }}>
      {/* 左 7割: 図 + 実測値 (コンパクト) */}
      <div className="flex-[7] min-w-0">
        {unitLabel && <div className="text-[8px] font-bold text-slate-600 mb-0.5">{unitLabel}</div>}
        <div
          className="relative bg-white border border-slate-200 rounded mx-auto"
          style={{
            ...(imageAspect ? { aspectRatio: String(imageAspect) } : { aspectRatio: '1 / 1' }),
            maxHeight: '70mm',
            width: '100%',
            ...(config?.diagramImage ? { backgroundImage: `url(${config.diagramImage})`, backgroundSize: 'contain', backgroundRepeat: 'no-repeat', backgroundPosition: 'center' } : {})
          }}
        >
          {!config?.diagramImage && config?.layout === 'circle-4point' && (
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
              <circle cx="50" cy="50" r="35" fill="none" stroke="#94a3b8" strokeWidth="0.5" strokeDasharray="2,2"/>
            </svg>
          )}
          {inputs.map(inp => {
            const val = measValues?.[inp.id];
            // 数値変換できない値 (空白・文字列等) は "---" 表示にして NaN を成績表に出さないようにする
            const numVal = Number(val);
            const isFilled = val != null && val !== '' && Number.isFinite(numVal);
            // 設定プレビューと同じ並び順 (上が値, 下がラベル) で位置を一致させる
            return (
              <div key={inp.id} className="absolute flex flex-col items-center" style={{ left: `${inp.x}%`, top: `${inp.y}%`, transform: 'translate(-50%, -50%)' }}>
                <div className={`text-xs font-mono font-bold rounded border px-1 py-0.5 whitespace-nowrap shadow-sm leading-none ${isFilled ? 'border-emerald-400 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-slate-100 text-slate-400'}`}>
                  {isFilled ? numVal.toFixed(3) : '---'}
                </div>
                <span className="text-[8px] font-bold text-slate-600 mt-0.5 bg-white/90 px-0.5 rounded leading-none whitespace-nowrap">{inp.label}</span>
              </div>
            );
          })}
          {arrowResults.filter(a => a.dir).map((ar, ai) => {
            const isUp = ar.dir === 'up';
            const isEq = ar.dir === 'equal';
            const ch = isEq ? '↔' : isUp ? '↗' : '↘';
            const color = isEq ? 'text-slate-700 bg-slate-100 border-slate-300' : isUp ? 'text-emerald-700 bg-emerald-100 border-emerald-400' : 'text-rose-700 bg-rose-100 border-rose-400';
            return (
              <div key={ai} className="absolute flex flex-col items-center z-20" style={{ left: `${ar.pos.x}%`, top: `${ar.pos.y}%`, transform: 'translate(-50%, -50%)' }}>
                <div className={`${color} text-base font-black px-1 rounded-full shadow border leading-none`}>{ch}</div>
                {ar.label && <span className="text-[7px] font-bold text-slate-700 bg-white/90 px-0.5 rounded mt-0.5 whitespace-nowrap shadow-sm">{ar.label}</span>}
              </div>
            );
          })}
        </div>
      </div>
      {/* 右 3割: 計算結果 (1〜6個は1列、7個以降は2列) */}
      <div className="flex-[3] min-w-[180px]">
        <div className="text-[8px] font-bold text-slate-500 mb-0.5 px-0.5">計算結果</div>
        {(calcResults || []).length === 0 && <div className="text-[8px] text-slate-400 px-1">未計算</div>}
        {(() => {
          const list = calcResults || [];
          // 6個以下なら1列横並び、7個以上なら全部 2列カード
          const useTwoCols = list.length >= 7;
          const fmt = v => (v == null || !Number.isFinite(v)) ? '?' : (v % 1 === 0 ? v.toString() : v.toFixed(4).replace(/\.?0+$/, ''));
          const buildRange = cr => {
            const hasNominal = cr.nominal !== undefined && cr.nominal !== 0;
            if (cr.toleranceEnabled === false) return '判定なし';
            if (hasNominal) {
              const upStr = cr.toleranceUpper >= 0 ? `+${fmt(cr.toleranceUpper)}` : fmt(cr.toleranceUpper);
              const lowStr = cr.toleranceLower >= 0 ? `+${fmt(cr.toleranceLower)}` : fmt(cr.toleranceLower);
              return `${fmt(cr.nominal)}${upStr}/${lowStr}`;
            }
            return `${fmt(cr.toleranceLower)}〜${fmt(cr.toleranceUpper)}`;
          };
          // 1列用 (横並び)
          const renderRow = (cr, ci) => {
            const rangeText = buildRange(cr);
            const rowBg = cr.isOk === false ? 'bg-rose-50' : cr.isOk ? 'bg-emerald-50' : '';
            return (
              <div key={cr.id || ci} className={`flex items-center gap-1 px-1 py-0.5 border-b border-slate-200 text-[8px] ${rowBg}`}>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-slate-700 truncate leading-tight" title={cr.label || '計算結果'}>{cr.label || '計算結果'}</div>
                  <div className="text-[6px] text-slate-400 truncate leading-tight">{rangeText}</div>
                </div>
                <div className="text-right whitespace-nowrap shrink-0">
                  <span className="font-mono font-black text-xs text-slate-800">{cr.result != null ? cr.result.toFixed(cr.precision ?? 3) : '---'}</span>
                  <span className="text-[6px] text-slate-500 ml-0.5">{cr.unit || ''}</span>
                </div>
                <div className="w-6 text-center shrink-0">
                  {cr.result != null && cr.isOk != null && (
                    <span className={`text-[7px] font-black px-1 rounded ${cr.isOk ? 'bg-emerald-200 text-emerald-800' : 'bg-rose-200 text-rose-800'}`}>{cr.isOk ? 'OK' : 'NG'}</span>
                  )}
                </div>
              </div>
            );
          };
          // 2列用 (縦並びカード・ラベル幅確保)
          const renderCard = (cr, ci) => {
            const rangeText = buildRange(cr);
            const bg = cr.isOk === false ? 'bg-rose-50 border-rose-200' : cr.isOk ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-slate-200';
            return (
              <div key={cr.id || ci} className={`px-1 py-0.5 border ${bg} rounded text-[8px]`}>
                <div className="font-bold text-slate-700 leading-tight break-words" title={cr.label || '計算結果'}>{cr.label || '計算結果'}</div>
                <div className="text-[6px] text-slate-400 leading-tight">{rangeText}</div>
                <div className="flex items-baseline justify-between gap-1 mt-0.5">
                  <span className="font-mono font-black text-xs text-slate-800 truncate">{cr.result != null ? cr.result.toFixed(cr.precision ?? 3) : '---'}<span className="text-[6px] text-slate-500 ml-0.5">{cr.unit || ''}</span></span>
                  {cr.result != null && cr.isOk != null && (
                    <span className={`text-[7px] font-black px-1 rounded shrink-0 ${cr.isOk ? 'bg-emerald-200 text-emerald-800' : 'bg-rose-200 text-rose-800'}`}>{cr.isOk ? 'OK' : 'NG'}</span>
                  )}
                </div>
              </div>
            );
          };
          if (useTwoCols) {
            return (
              <div className="grid grid-cols-2 gap-1">
                {list.map(renderCard)}
              </div>
            );
          }
          return <div>{list.map(renderRow)}</div>;
        })()}
      </div>
    </div>
  );
};

export { TableReportDiagram };
