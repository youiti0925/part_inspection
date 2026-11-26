// 目的: 「操業シミュレーション → 仮定の入力(前提カード)」 シナリオの仮定(欠勤する人・日数・OJT の人と工程ほか)を入れるカード(AssumptionCard)と部品(CardBox・PickerRow・NoticeBar)。入れた値は元のデータへ書き戻さない
// 入力: props(canEdit・workerNames・processOptions・scenarioKey・absence*・ojt*・各変更の関数 ほか)
// 出力: 画面(仮定の入力欄と注意の帯)。値は渡された関数で返す
// 呼ぶ人: src/OperationsSimulationPanel.jsx(操業シミュレーション本体)
// 触る外の物: なし(画面だけ・元のデータへは書かない)
// 確かめ方: npm test・verify-move-proof・エミュレータの操業シミュレーション(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の OperationsSimulationPanel.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { GraduationCap, Info, RefreshCw, CalendarOff, ArrowLeftRight } from 'lucide-react';
import { REALISM_DEFAULT } from '../realism.js';
import { ABSENCE_DAY_CHOICES, OVERTIME_EXTRA_CHOICES, SELECT_CLASS } from './panelBits.js';
import { RealismBox } from './RealismBox.jsx';

function CardBox({ icon: Icon, title, sub, right, children, className = '' }) {
  return (
    <div className={`bg-white border border-slate-200 shadow-sm rounded-xl overflow-hidden ${className}`}>
      {/* 📐 2026-09-18 夜: 見出し＋説明2行で約64px。1行にする(説明は切れたら title で全文)。 */}
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-1">
        {Icon ? <Icon className="w-4 h-4 shrink-0 text-cyan-600" /> : null}
        <div className="flex min-w-0 flex-1 items-baseline gap-x-2">
          <div className="shrink-0 text-sm font-black leading-tight text-slate-800">{title}</div>
          {sub ? <div className="min-w-0 truncate text-2xs leading-snug text-slate-500" title={typeof sub === 'string' ? sub : undefined}>{sub}</div> : null}
        </div>
        {right ? <div className="ml-auto shrink-0">{right}</div> : null}
      </div>
      {children}
    </div>
  );
}

function PickerRow({ label, children, note }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-2xs font-bold text-slate-500">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
      {note ? <span className="text-2xs leading-snug text-slate-500">{note}</span> : null}
    </div>
  );
}

function NoticeBar({ tone = 'slate', icon: Icon, children }) {
  const tones = {
    slate: 'border-slate-200 bg-slate-50 text-slate-600',
    rose: 'border-rose-300 bg-rose-50 text-rose-700',
    amber: 'border-amber-300 bg-amber-50 text-amber-800',
    cyan: 'border-cyan-200 bg-cyan-50 text-cyan-700',
  };
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-2xs leading-snug ${tones[tone] || tones.slate}`}>
      {Icon ? <Icon className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : null}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function AssumptionCard({
  canEdit, workerNames, processOptions,
  scenarioKey, absenceName, absenceDays, ojtName, ojtProcess,
  onAbsenceName, onAbsenceDays, onOjtName, onOjtProcess, onRerun, stepHoursText,
  // 🚨 2026-08-24: 1品目コード=1人 と 2人でできる工程。ここだけは **設定として保存する**
  //   （他の仮定はこの画面の中だけ）。保存先は settings/config の中の opsim。
  soloMode = false, twoPersonKeys = [], onSoloMode = null, onTwoPersonKeys = null, saving = false, saveError = '',
  // 追記(2026-08-29 契約C2/C3): 残業の量(3択)と、人の任せ替え(誰の仕事を→誰に任せるか)。
  overtimeExtra = 'full', onOvertimeExtra = null,
  swapFrom = '', swapTo = '', onSwapFrom = null, onSwapTo = null, swapNote = '',
  // 🏭 2026-09-06: 作業する区画(エリア)の定員。行は zoneCapacity.js が作る(ここでは数え直さない)。
  zoneRows = [], onZoneCap = null,
  // 🎛 2026-09-07: 本物に近づける8つの設定。🚨 既定は全部 OFF・箱は畳んだ状態。
  //   realismFacts の文も equipRows も **純関数が作った物** を受け取るだけ(ここで数えない)。
  realism = REALISM_DEFAULT, onRealism = null, realismOpen = false, onRealismToggle = null,
  realismFacts = null, equipRows = [], onEquipCap = null,
  // ⚙ 2026-09-22 割付の決まり(opsimRules)。RealismBox へそのまま渡す
  rules = null, onRule = null,
  // 👥 2026-09-10: 分担の区切り。⚠ 読み方(既定 'unit' と 未登録の見分け)は readOpsimHandoff ただ1本。
  handoff = null, onHandoff = null,
  // 🧵🚩 2026-09-10 23:30: ロットは持ったら最後まで／優先度の区分。読み方は readOpsimLotFocus / readOpsimPriorityClass。
  lotFocus = null, onLotFocus = null, priorityClass = null, onPriorityClass = null,
  templatePrefMode = null, onTemplatePrefMode = null,
}) {
  const absenceOn = scenarioKey === 'absence';
  const ojtOn = scenarioKey === 'ojt';
  const overtimeOn = scenarioKey === 'overtime';
  const swapOn = scenarioKey === 'swap';
  return (
    <CardBox
      icon={GraduationCap}
      title="仮定を置いて比べる"
      sub="ここで入れた値は、この画面の中だけの仮定です。正式な力量や名簿へは書き戻しません。"
      right={(
        <button
          type="button"
          onClick={onRerun}
          className="inline-flex items-center gap-1 min-h-11 px-2.5 rounded-lg border border-slate-300 bg-white text-2xs font-bold text-slate-600 hover:border-cyan-400 hover:text-cyan-700"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          もう一度計算
        </button>
      )}
    >
      <div className="flex flex-col gap-3 px-3 py-2.5">
        <PickerRow
          label="休みにする人と日数（シナリオ「誰か休み」で効きます）"
          note={absenceOn && !absenceName ? '誰を休みにするか選んでください。選ぶまでは「通常」と同じ結果です。' : ''}
        >
          <CalendarOff className={`w-3.5 h-3.5 shrink-0 ${absenceOn ? 'text-amber-600' : 'text-slate-300'}`} />
          <select
            className={SELECT_CLASS}
            disabled={!canEdit}
            value={absenceName}
            onChange={(e) => onAbsenceName(e.target.value)}
            aria-label="休みにする人"
          >
            <option value="">（選んでいません）</option>
            {workerNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <select
            className={SELECT_CLASS}
            disabled={!canEdit}
            value={String(absenceDays)}
            onChange={(e) => onAbsenceDays(Number(e.target.value) || 1)}
            aria-label="休みにする日数"
          >
            {ABSENCE_DAY_CHOICES.map((d) => <option key={d} value={String(d)}>{`きょうから ${d}日`}</option>)}
          </select>
        </PickerRow>

        <PickerRow
          label="単独でできる様になったと仮定する人と工程（シナリオ「後継者が単独可になった後」で効きます）"
          note={ojtOn && (!ojtName || !ojtProcess) ? '人と工程の両方を選ぶと効きます。選ぶまでは「通常」と同じ結果です。' : ''}
        >
          <GraduationCap className={`w-3.5 h-3.5 shrink-0 ${ojtOn ? 'text-cyan-600' : 'text-slate-300'}`} />
          <select
            className={SELECT_CLASS}
            disabled={!canEdit}
            value={ojtName}
            onChange={(e) => onOjtName(e.target.value)}
            aria-label="仮に単独で任せる人"
          >
            <option value="">（選んでいません）</option>
            {workerNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <select
            className={`${SELECT_CLASS} w-full sm:w-auto sm:max-w-[22rem] truncate`}
            disabled={!canEdit || processOptions.length === 0}
            value={ojtProcess}
            onChange={(e) => onOjtProcess(e.target.value)}
            aria-label="仮に単独で任せる工程"
          >
            <option value="">{processOptions.length ? '（選んでいません）' : '（計算するとここに工程が出ます）'}</option>
            {processOptions.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </PickerRow>

        {/* ── 追記(2026-08-29 契約C2): 残業の量。既定=満額(従来どおり) ─────────────── */}
        <PickerRow
          label="残業の量（シナリオ「残業」で効きます）"
          note="満額は1日の直接作業を540分として数えます。＋30分/＋60分は定時に足した分だけで、満額の540分は超えません。"
        >
          {OVERTIME_EXTRA_CHOICES.map((c) => (
            <button
              key={c.key}
              type="button"
              disabled={!canEdit}
              title={c.hint}
              onClick={() => { if (typeof onOvertimeExtra === 'function') onOvertimeExtra(c.key); }}
              className={`min-h-[40px] rounded-lg border px-2.5 text-xs font-bold disabled:opacity-40 ${overtimeExtra === c.key
                ? (overtimeOn ? 'border-cyan-500 bg-cyan-50 text-cyan-700' : 'border-slate-400 bg-slate-100 text-slate-600')
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {c.label}
            </button>
          ))}
        </PickerRow>

        {/* ── 追記(2026-08-29 契約C3): 人の任せ替え ─────────────────────────────── */}
        <PickerRow
          label="人の任せ替え（シナリオ「人の任せ替え」で効きます）"
          note={swapNote}
        >
          <ArrowLeftRight className={`w-3.5 h-3.5 shrink-0 ${swapOn ? 'text-violet-600' : 'text-slate-300'}`} />
          <select
            className={SELECT_CLASS}
            disabled={!canEdit}
            value={swapFrom}
            onChange={(e) => { if (typeof onSwapFrom === 'function') onSwapFrom(e.target.value); }}
            aria-label="誰の仕事を"
          >
            <option value="">誰の仕事を（選んでいません）</option>
            {workerNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <span className="text-2xs font-bold text-slate-500">→</span>
          <select
            className={SELECT_CLASS}
            disabled={!canEdit}
            value={swapTo}
            onChange={(e) => { if (typeof onSwapTo === 'function') onSwapTo(e.target.value); }}
            aria-label="誰に任せるか"
          >
            <option value="">誰に任せるか（選んでいません）</option>
            {workerNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </PickerRow>

        {/* ── 1品目コード=1人 と 2人でできる工程（🚨 ここだけは設定として保存する）───────── */}
        <div className="rounded-xl border border-violet-200 bg-violet-50/50 px-3 py-2.5 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="text-2xs font-black text-violet-800">人の付け方の決まりごと</span>
            <span className="ml-auto text-2xs text-slate-500">
              {saving ? '保存しています…' : 'ここだけは設定として残します'}
            </span>
          </div>

          {/* 🚨 保存の失敗を黙って飲み込まない。押したのに残っていない、が一番こわい。 */}
          {saveError ? (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-2 py-1.5 text-2xs text-rose-700">
              <b className="block">保存できませんでした</b>
              <span className="block mt-0.5 break-words">{saveError}</span>
            </div>
          ) : null}

          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0"
              disabled={!canEdit}
              checked={!!soloMode}
              onChange={(e) => { if (typeof onSoloMode === 'function') onSoloMode(e.target.checked); }}
            />
            <span className="min-w-0">
              <span className="block text-2xs font-black text-slate-700">1つの品目コードは1人で</span>
              {soloMode ? (
                <span className="block mt-0.5 text-2xs font-bold leading-snug text-violet-700">
                  いま ON です。下の結果は、この決まりごとを入れて計算した物です。
                  ⚠ 見出し（守れる／守れない）は変わらない事があります。効くのは
                  「誰にいつ回すか」なので、変わるのは人の付き方と終わる時刻です。
                  実データで確かめた変化: 手が付いた件数 838件 → 841件。
                </span>
              ) : null}
              <span className="block mt-0.5 text-2xs leading-snug text-slate-500">
                🚨 意味は「<b>同じ品目コードを同時に2人が触らない</b>」です。
                「その品目コードは最初に触った人が最後まで全部持つ」ではありません。
                どちらを指しているか決まっていないので、いまは前者で計算します。
                違う場合は言ってください。
              </span>
            </span>
          </label>

          <div className="flex flex-col gap-1">
            <span className="text-2xs font-black text-slate-700">2人でできる工程（複数選べます）</span>
            <span className="text-2xs leading-snug text-slate-500">
              🚨 選ぶと「その工程は2人を同時に押さえる」だけになります。
              <b>かかる時間は縮めません</b>（2人だと何倍早いかを測っていないので、
              勝手に縮めると測っていない数字を作る事になります）。
              もう1人の手が空いていない間は、その工程を始めません。
            </span>
            <select
              multiple
              size={Math.min(6, Math.max(3, processOptions.length))}
              className={`${SELECT_CLASS} w-full`}
              disabled={!canEdit || processOptions.length === 0}
              value={Array.isArray(twoPersonKeys) ? twoPersonKeys : []}
              onChange={(e) => {
                const picked = [...e.target.selectedOptions].map((o) => o.value);
                if (typeof onTwoPersonKeys === 'function') onTwoPersonKeys(picked);
              }}
              aria-label="2人でできる工程"
            >
              {processOptions.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            {processOptions.length === 0 ? (
              <span className="text-2xs text-slate-400">計算するとここに工程が出ます。</span>
            ) : null}
            {(Array.isArray(twoPersonKeys) ? twoPersonKeys.length : 0) === 0 ? (
              <span className="text-2xs text-slate-400">
                いまは1件も選んでいません。選ぶまでは、いままでと同じ計算です。
              </span>
            ) : null}
          </div>

          {/* 🏭 作業する区画(エリア)の定員。清水さん(2026-09-06)「作業している場所が被ってる人いたわ」。
              ⚠ 文字を増やさない: 名前・過去の最大・定員 の3列だけ。説明は1行。 */}
          <div className="flex flex-col gap-1" data-opsim-zone-cap={zoneRows.length}>
            <span className="text-2xs font-black text-slate-700">🏭 作業する場所（区画）の定員</span>
            <span className="text-2xs leading-snug text-slate-500">
              同じ区画に同時に立てる人数。空欄＝<b>過去の実測</b>（その区画で同時に居た最大人数）をそのまま使います。
            </span>
            {zoneRows.length === 0 ? (
              <span className="text-2xs text-slate-400">区画がまだありません（エリアマップで作ると出ます）。</span>
            ) : (
              <div className="max-h-44 overflow-y-auto rounded border border-slate-200">
                <table className="w-full text-2xs">
                  <thead className="sticky top-0 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-1.5 py-1 text-left font-bold">区画</th>
                      <th className="px-1.5 py-1 text-right font-bold">過去の最大</th>
                      <th className="px-1.5 py-1 text-right font-bold">定員</th>
                    </tr>
                  </thead>
                  <tbody>
                    {zoneRows.map((z) => (
                      <tr key={z.zoneId} className="border-t border-slate-100" data-opsim-zone-row={z.zoneId} title={z.note}>
                        <td className="px-1.5 py-0.5 text-slate-700">
                          {z.name}
                          <span className={`ml-1 rounded px-1 font-bold ${z.source === 'manual' ? 'bg-violet-100 text-violet-700' : z.source === 'observed' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            {z.source === 'manual' ? '決めた' : z.source === 'observed' ? '実測' : '制限なし'}
                          </span>
                        </td>
                        <td className="px-1.5 py-0.5 text-right font-mono text-slate-500">
                          {z.observedMax == null ? '—' : `${z.observedMax}人`}
                          <span className="ml-1 text-slate-300">{z.segments > 0 ? `/${z.segments}回` : ''}</span>
                        </td>
                        <td className="px-1.5 py-0.5 text-right">
                          <input
                            type="number"
                            min="1"
                            className="w-14 rounded border border-slate-300 px-1 py-0.5 text-right"
                            disabled={!canEdit || typeof onZoneCap !== 'function'}
                            defaultValue={z.source === 'manual' ? String(z.cap) : ''}
                            placeholder={z.observedMax == null ? '—' : String(z.observedMax)}
                            data-opsim-zone-input={z.zoneId}
                            onBlur={(e) => {
                              if (typeof onZoneCap !== 'function') return;
                              const t = String(e.target.value || '').trim();
                              if (t === '') { onZoneCap(z.zoneId, null); return; }
                              const n = Number(t);
                              if (!Number.isInteger(n) || n < 1) {
                                window.alert('定員は1以上の整数で入れてください（空欄にすると過去の実測に戻ります）。');
                                e.target.value = z.source === 'manual' ? String(z.cap) : '';
                                return;
                              }
                              onZoneCap(z.zoneId, n);
                            }}
                            aria-label={`${z.name} の定員`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* 🎛 本物に近づける設定（2026-09-07）。区画の定員のすぐ下＝同じ並びに置く。
            🚨 8つとも既定 OFF。何も選ばない間は、この画面の他の数字が1つも変わらない。 */}
        <RealismBox
          canEdit={canEdit}
          rules={rules}
          onRule={onRule}
          open={realismOpen}
          onToggle={onRealismToggle}
          cfg={realism}
          onRealism={(patch) => { if (typeof onRealism === 'function') onRealism(patch); }}
          facts={realismFacts}
          equipRows={equipRows}
          onEquipCap={onEquipCap}
          handoff={handoff}
          onHandoff={onHandoff}
          lotFocus={lotFocus}
          onLotFocus={onLotFocus}
          priorityClass={priorityClass}
          onPriorityClass={onPriorityClass}
          templatePrefMode={templatePrefMode}
          onTemplatePrefMode={onTemplatePrefMode}
        />

        {!canEdit ? (
          <NoticeBar tone="slate" icon={Info}>
            仮定の入力は、ヘッダー左上で使用者を選ぶと使えます。この画面はどの場合も、データへ書き込みを1件もしません。
          </NoticeBar>
        ) : null}

        {stepHoursText ? (
          <div className="text-2xs leading-snug text-slate-500">{stepHoursText}</div>
        ) : null}
      </div>
    </CardBox>
  );
}

export { CardBox, NoticeBar, AssumptionCard };
