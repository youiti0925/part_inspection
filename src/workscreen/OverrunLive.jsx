// 目的: 「作業画面(時間取り) → 画面の外枠ゲージ」と「目標時間を超えそう/超えた帯」を、本体を描き直さずに毎秒更新する。
// 入力: tick(真の間だけ毎秒)・runningAt(nowMs → 自分の作業中の一覧。App の myRunningAt)・oaCfg・formatTime・oaBlinkCls。
// 出力: 枠の SVG と帯(元の App.jsx の JSX と1文字も変えない)。何も作業中でなければ何も出さない。
// 呼ぶ人: src/App.jsx の WorkExecutionModal(custom の return の先頭)。
// 触る外の物: LiveNow.js の共有の時計だけ。保存・通信なし。
// 確かめ方: node --test src/domain/__tests__/workOverrunLive.test.mjs
import { useNow } from './LiveNow.js';

export default function OverrunLive({ tick, runningAt, oaCfg, formatTime, oaBlinkCls }) {
  const now = useNow(!!tick);
  const myRunning = runningAt(now);
  const myOverruns = myRunning.filter(r => r.warn);
  const worstOverrun = myOverruns[0] || null;
  const gaugeWorst = myRunning[0] || null; // 一番切迫している作業 → 画面外枠ゲージに反映
  return (
    <>
        {/* 画面外枠ゲージ (円形ゲージの画面全体版): 経過時間が枠として上辺中央から時計回りに「塗られていく」。
            一周 = 超過しきい値(overPct)。超過したら枠全体が超過色になり、明るい帯が回り続ける(回転速度/帯の長さは設定)。
            設定(oaCfg): gaugeEnabled / gaugeColor(進行中の色) / gaugeWidth(太さ) / gaugeTrack(下地) / gaugeRotate / gaugeCometLen */}
        {gaugeWorst && oaCfg.gaugeEnabled !== false && (() => {
          const filled = Math.min(100, gaugeWorst.pct / (oaCfg.overPct || 100) * 100);
          const color = gaugeWorst.warn ? oaCfg.warnColor : (oaCfg.gaugeColor || '#10B981');
          const gw = Math.max(8, Math.min(60, oaCfg.gaugeWidth || 24));
          const rotDur = { slow: '2.6s', normal: '1.6s', fast: '0.8s' }[oaCfg.gaugeRotate || 'normal'] || null; // 'none'→null=回転なし
          const cometLen = Math.max(6, Math.min(45, oaCfg.gaugeCometLen || 18));
          return (
            <svg className="fixed inset-0 z-[105] pointer-events-none w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
              {gaugeWorst.over ? (
                rotDur ? (
                  <>
                    {/* 超過: 枠全体が超過色 + 明るい帯が時計回りに回転し続ける */}
                    <path d="M50 0 H100 V100 H0 V0 H50" pathLength="100" fill="none" stroke={oaCfg.overColor} strokeWidth={gw} vectorEffect="non-scaling-stroke" opacity="0.45" />
                    <path className="oa-rotate" style={{ animationDuration: rotDur }} d="M50 0 H100 V100 H0 V0 H50" pathLength="100" fill="none" stroke={oaCfg.overColor} strokeWidth={gw} vectorEffect="non-scaling-stroke" strokeDasharray={`${cometLen} ${100 - cometLen}`} strokeLinecap="round" />
                  </>
                ) : (
                  /* 回転なし設定: 全周を超過色で点灯 (点滅はoverBlink設定) */
                  <path className={oaBlinkCls(oaCfg.overBlink)} d="M50 0 H100 V100 H0 V0 H50" pathLength="100" fill="none" stroke={oaCfg.overColor} strokeWidth={gw} vectorEffect="non-scaling-stroke" />
                )
              ) : (
                <>
                  {/* 進行中: うっすら下地(設定で非表示可) + 経過分が時計回りに塗られていく */}
                  {oaCfg.gaugeTrack !== false && <path d="M50 0 H100 V100 H0 V0 H50" pathLength="100" fill="none" stroke={color} strokeWidth={gw} vectorEffect="non-scaling-stroke" opacity="0.12" />}
                  <path className={gaugeWorst.warn ? oaBlinkCls(oaCfg.warnBlink) : ''} d="M50 0 H100 V100 H0 V0 H50" pathLength="100" fill="none" stroke={color} strokeWidth={gw} vectorEffect="non-scaling-stroke" strokeDasharray="100 100" strokeDashoffset={100 - filled} style={{ transition: 'stroke 0.5s, stroke-dashoffset 0.95s linear' }} />
                </>
              )}
            </svg>
          );
        })()}
        {worstOverrun && oaCfg.screenEffect && (
          <div className={`fixed top-0 left-1/2 -translate-x-1/2 z-[106] pointer-events-none px-5 py-2 rounded-b-2xl shadow-2xl text-white font-black text-sm flex items-center gap-2 ${oaBlinkCls(worstOverrun.over ? oaCfg.overBlink : oaCfg.warnBlink)}`} style={{ backgroundColor: worstOverrun.over ? oaCfg.overColor : oaCfg.warnColor }}>
            ⏰ {worstOverrun.over ? '目標時間オーバー！' : 'まもなく目標時間'}：{worstOverrun.title}{worstOverrun.isLot ? '' : ` #${worstOverrun.u + 1}`} — {formatTime(worstOverrun.sec)} / 目標{formatTime(worstOverrun.tgt)}{myOverruns.length > 1 ? ` （他${myOverruns.length - 1}件）` : ''}
          </div>
        )}
    </>
  );
}
