// 目的: 「操業シミュレーション → 本物に近づける設定」 畳める1つの箱(RealismBox)で、欠勤・残業・分担などの「現実に近づける」設定を並べて選ばせる(実測の文は呼ぶ側が渡す・箱は置くだけ)
// 入力: props(canEdit・open・onToggle・cfg・onRealism・facts ほか)
// 出力: 画面(設定の行と選択欄)。選んだ値は渡された onRealism などで返す
// 呼ぶ人: src/opsim/panel/AssumptionCard.jsx(前提カード)
// 触る外の物: なし(画面だけ・値は渡された関数に返す)
// 確かめ方: npm test・verify-move-proof・エミュレータの操業シミュレーション(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の OperationsSimulationPanel.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { ChevronDown, ChevronRight } from 'lucide-react';
import { OPSIM_RULES } from '../../domain/opsimRules.js';
import { REALISM_DEFAULT, MAX_LEAD_DAYS, REALISM_3_CHOICES, REALISM_ONOFF_CHOICES, REALISM_EQUIP_CHOICES, normalizeCapInput, normalizeLeadInput, HANDOFF_CHOICES, HANDOFF_FACT, HANDOFF_DEFAULT_NOTE, readOpsimHandoff, LOT_FOCUS_CHOICES, LOT_FOCUS_LABEL, PRIORITY_CLASS_LABEL, LOT_FOCUS_FACT, PRIORITY_CLASS_FACT, LOT_FOCUS_DEFAULT_NOTE, readOpsimLotFocus, readOpsimPriorityClass, TEMPLATE_PREF_MODE_CHOICES, TEMPLATE_PREF_MODE_LABEL, TEMPLATE_PREF_MODE_FACT, readOpsimTemplatePrefMode } from '../realism.js';
import { REALISM_TAP } from './panelBits.js';

function RealismPicks({ name, value, choices, onPick, canEdit }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {choices.map((c) => (
        <button
          key={c.key}
          type="button"
          disabled={!canEdit}
          style={REALISM_TAP}
          data-opsim-realism-pick={`${name}:${c.key}`}
          onClick={() => { if (typeof onPick === 'function') onPick(c.key); }}
          className={`fi-tap-text rounded-lg border px-2.5 text-xs font-bold disabled:opacity-40 ${String(value) === c.key
            ? 'border-cyan-500 bg-cyan-50 text-cyan-700'
            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

function RealismRow({ name, label, fact, children }) {
  return (
    <div className="flex flex-col gap-1 border-t border-slate-200 pt-2 first:border-t-0 first:pt-0" data-opsim-realism-row={name}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 text-xs font-black text-slate-700">{label}</span>
        {/* 🚨 2026-09-10: ここは `ml-auto shrink-0` だった。札が長い行(👥 分担の区切り)で
            中身 793px が枠 258px からはみ出し、**いま効いている札そのものが窓の外**で
            押せなくなっていた(確かめ役が実測)。2026-09-09 の「details 窓が overflow-hidden に
            切られて入口自体が無かった」と同じ形。縮める・折り返すの2つを許す。 */}
        <div className="ml-auto flex min-w-0 flex-wrap justify-end gap-1.5" data-opsim-realism-picks={name}>{children}</div>
      </div>
      <span className="text-xs leading-snug text-slate-500" data-opsim-realism-fact={name}>{fact}</span>
    </div>
  );
}

function RealismBox({
  canEdit, open, onToggle, cfg, onRealism, facts,
  equipRows = [], onEquipCap = null,
  // 👥 分担の区切り。⚠ 8つの 🎛 と違って **既定でも効く**(既定 'unit'＝清水さんの指定)。
  handoff = null, onHandoff = null,
  // 🧵🚩 ロットは持ったら最後まで／優先度の区分。⚠ これも **既定でも効く**(既定 ON＝清水さんの指定)。
  lotFocus = null, onLotFocus = null, priorityClass = null, onPriorityClass = null,
  // 👤 2026-09-17 「このテンプレを優先」の強さ。読み方は readOpsimTemplatePrefMode ただ1本。
  templatePrefMode = null, onTemplatePrefMode = null,
  // ⚙ 2026-09-22 割付の決まり(opsimRules)。読み方は readOpsimRules ただ1本。ここでは渡された物を出すだけ
  rules = null, onRule = null,
}) {
  const c = cfg || REALISM_DEFAULT;
  const tpm = templatePrefMode || readOpsimTemplatePrefMode(null);
  const f = facts || {};
  // 🚨 渡っていない時も「未登録＝既定」の形で読む(readOpsimHandoff ただ1本。ここで既定を書かない)。
  const h = handoff || readOpsimHandoff(null);
  const lf = lotFocus || readOpsimLotFocus(null);
  const pc = priorityClass || readOpsimPriorityClass(null);
  const onOffKey = (on) => (on ? 'on' : 'off');
  const line = (k) => (typeof f[k] === 'string' && f[k] ? f[k] : '開くと、ここに過去の実測が出ます。');
  return (
    <div className="rounded-xl border border-cyan-200 bg-cyan-50/40" data-opsim-realism-box="1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!!open}
        style={REALISM_TAP}
        data-opsim-realism-toggle="1"
        className="flex w-full items-center gap-2 px-3 py-2 text-left"
      >
        {open ? <ChevronDown className="w-4 h-4 shrink-0 text-cyan-600" /> : <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" />}
        <span className="min-w-0">
          <span className="block text-xs font-black text-slate-800">🎛 本物に近づける設定</span>
          <span className="block text-xs leading-snug text-slate-500">
            選んだ物だけが計算に効きます（🎛 の8つは いまは <b>使わない</b>）。
            👥 分担の区切り・🧵 ロットは持ったら最後まで・🚩 優先度の区分 は 既定でも効きます。
          </span>
        </span>
      </button>

      {open ? (
        <div className="flex flex-col gap-2 border-t border-cyan-200 px-3 py-2.5">
          {/* 👥 分担の区切り（2026-09-10 清水さん「後分担するときはできたら一台毎で区切る感じじゃないと
              だめだからね、区切りの良いところで分担ならOKね」「こういう設定もいるからね」）。
              🚨 下の8つと違い **既定でも効く**（既定 'unit'）。黙って効かせない為に、まだ誰も
                選んでいない時は札の横に「既定（清水さんの指定）」を出す（⚙ の根拠にも1行出る）。
              🚨 札の言葉は handoff.js の物をそのまま（ここで書き直さない）。 */}
          <RealismRow name="handoff" label="👥 分担の区切り" fact={HANDOFF_FACT}>
            <div className="flex flex-wrap items-center gap-1.5">
              <RealismPicks
                name="handoff" canEdit={canEdit} choices={HANDOFF_CHOICES}
                value={h.mode} onPick={(v) => { if (typeof onHandoff === 'function') onHandoff(v); }}
              />
              {h.registered ? null : (
                <span
                  className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800"
                  data-opsim-handoff-default="1"
                >
                  {HANDOFF_DEFAULT_NOTE}
                </span>
              )}
            </div>
          </RealismRow>

          {/* 🧵 ロットは持ったら最後まで（2026-09-10 23:30 清水さん「なんでこんなぐちゃぐちゃの仕事になるの？
              これならロット処理して次のロットでいいでしょ」）。
              🚨 既定 ON(清水さんの指定)。エンジンは scenario.lotFocus が無ければ1行も動かないので、渡すのはこの画面。
              🚨 まだ誰も選んでいない時は「既定（清水さんの指定）」の札(⚙ の根拠にも1行出る)。
              ⚠ 言葉(見出し・実測・既定の札)は realism.js の物をそのまま(ここで書き直さない)。 */}
          <RealismRow name="lotFocus" label={LOT_FOCUS_LABEL} fact={LOT_FOCUS_FACT}>
            <div className="flex flex-wrap items-center gap-1.5">
              <RealismPicks
                name="lotFocus" canEdit={canEdit} choices={LOT_FOCUS_CHOICES}
                value={onOffKey(lf.on)} onPick={(v) => { if (typeof onLotFocus === 'function') onLotFocus(v === 'on'); }}
              />
              {lf.registered ? null : (
                <span
                  className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800"
                  data-opsim-lot-focus-default="1"
                >
                  {LOT_FOCUS_DEFAULT_NOTE}
                </span>
              )}
            </div>
          </RealismRow>

          {/* 👤 「このテンプレを優先」の強さ(2026-09-17 清水さん「優先されているのかまったくわからん」)。
              既定は「順番だけ」(今まで)。「その人を待つ」にすると scenario.templatePrefMode='reserve' が載る。
              効いた件数は 手が空く帯の「優先テンプレの仕事 N件中 M件」(templatePrefStats)。 */}
          <RealismRow name="templatePrefMode" label={TEMPLATE_PREF_MODE_LABEL} fact={TEMPLATE_PREF_MODE_FACT}>
            <div className="flex flex-wrap items-center gap-1.5">
              <RealismPicks
                name="templatePrefMode" canEdit={canEdit} choices={TEMPLATE_PREF_MODE_CHOICES}
                value={tpm.mode} onPick={(v) => { if (typeof onTemplatePrefMode === 'function') onTemplatePrefMode(v === 'reserve' ? 'reserve' : 'order'); }}
              />
              {tpm.registered ? null : (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-600" data-opsim-template-pref-default="1">既定（順番だけ）</span>
              )}
            </div>
          </RealismRow>

          {/* 🚩 優先度の区分を割付の先頭に（清水さん「優先度で通常と特注と緊急にして、緊急＞特注＞通常」）。
              🚨 既定 ON。scenario.priorityClass が無ければエンジンは優先度を読まない(いままでどおり)。 */}
          {/* ⚙ 2026-09-22 清水さん「AとBとか色々カスタマイズできるようにして…設定にないから設定できるようにしておいて」
              決まりの一覧・言葉・既定は opsimRules.js ただ1本。既定のままなら計算は今までと同じ */}
          {rules && OPSIM_RULES.map((r) => (
            <RealismRow key={r.key} name={`rule-${r.key}`} label={`${r.icon} ${r.label}`} fact={r.fact}>
              <div className="flex flex-wrap items-center gap-1.5" data-opsim-rule={r.key} data-opsim-rule-value={String(rules[r.key].value)}>
                <RealismPicks
                  name={`rule-${r.key}`} canEdit={canEdit} choices={r.choices.map((c) => ({ key: String(c.key), label: c.label + (c.key === rules[r.key].default ? '（既定）' : '') }))}
                  value={String(rules[r.key].value)} onPick={(v) => { if (typeof onRule === 'function') onRule(r.key, r.choices.find((c) => String(c.key) === v)?.key ?? rules[r.key].default); }}
                />
              </div>
            </RealismRow>
          ))}
          <RealismRow name="priorityClass" label={PRIORITY_CLASS_LABEL} fact={PRIORITY_CLASS_FACT}>
            <div className="flex flex-wrap items-center gap-1.5">
              <RealismPicks
                name="priorityClass" canEdit={canEdit} choices={LOT_FOCUS_CHOICES}
                value={onOffKey(pc.on)} onPick={(v) => { if (typeof onPriorityClass === 'function') onPriorityClass(v === 'on'); }}
              />
              {pc.registered ? null : (
                <span
                  className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800"
                  data-opsim-priority-class-default="1"
                >
                  {LOT_FOCUS_DEFAULT_NOTE}
                </span>
              )}
            </div>
          </RealismRow>

          {/* ① 入荷の遅れのクセ */}
          <RealismRow name="arrivalHabit" label="① 入荷の遅れのクセ" fact={line('arrivalHabit')}>
            <RealismPicks
              name="arrivalHabit" canEdit={canEdit} choices={REALISM_3_CHOICES}
              value={c.arrivalHabit} onPick={(v) => onRealism({ arrivalHabit: v })}
            />
          </RealismRow>

          {/* ② 設備の取り合い */}
          <RealismRow name="equipment" label="② 設備の取り合い" fact={line('equipment')}>
            <RealismPicks
              name="equipment" canEdit={canEdit} choices={REALISM_EQUIP_CHOICES}
              value={c.equipment} onPick={(v) => onRealism({ equipment: v })}
            />
          </RealismRow>

          {/* 手で入れる を選んだ時だけ、設備ごとの定員の表を出す。⚠ 列は3つだけ。 */}
          {c.equipment === 'manual' ? (
            <div className="flex flex-col gap-1" data-opsim-equip-cap={equipRows.length}>
              {equipRows.length === 0 ? (
                <span className="text-xs text-slate-400">設備がまだありません（検査表の工程に設備を入れると出ます）。</span>
              ) : (
                <div className="max-h-44 overflow-y-auto rounded border border-slate-200 bg-white">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-1.5 py-1 text-left font-bold">設備</th>
                        <th className="px-1.5 py-1 text-right font-bold">過去の最大</th>
                        <th className="px-1.5 py-1 text-right font-bold">定員</th>
                      </tr>
                    </thead>
                    <tbody>
                      {equipRows.map((e) => (
                        <tr key={e.equipmentId} className="border-t border-slate-100" data-opsim-equip-row={e.equipmentId} title={e.note}>
                          <td className="px-1.5 py-0.5 text-slate-700">{e.name}</td>
                          <td className="px-1.5 py-0.5 text-right font-mono text-slate-500">
                            {e.observedMax == null ? '—' : `${e.observedMax}台`}
                            <span className="ml-1 text-slate-300">{e.segments > 0 ? `/${e.segments}回` : ''}</span>
                          </td>
                          <td className="px-1.5 py-0.5 text-right">
                            <input
                              type="number"
                              min="1"
                              className="w-14 rounded border border-slate-300 px-1 py-0.5 text-right text-xs"
                              disabled={!canEdit || typeof onEquipCap !== 'function'}
                              defaultValue={e.source === 'setting' ? String(e.cap) : ''}
                              placeholder={e.observedMax == null ? '—' : String(e.observedMax)}
                              data-opsim-equip-input={e.equipmentId}
                              onBlur={(ev) => {
                                if (typeof onEquipCap !== 'function') return;
                                const got = normalizeCapInput(ev.target.value);
                                if (!got.ok) {
                                  window.alert('定員は1以上の整数で入れてください（空欄にすると過去の実測に戻ります）。');
                                  ev.target.value = e.source === 'setting' ? String(e.cap) : '';
                                  return;
                                }
                                onEquipCap(e.equipmentId, got.cap);
                              }}
                              aria-label={`${e.name} の定員`}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}

          {/* ③ 分納を分けて積む */}
          <RealismRow name="splitArrival" label="③ 分納を分けて積む" fact={line('splitArrival')}>
            <RealismPicks
              name="splitArrival" canEdit={canEdit} choices={REALISM_ONOFF_CHOICES}
              value={c.splitArrival ? 'on' : 'off'} onPick={(v) => onRealism({ splitArrival: v === 'on' })}
            />
          </RealismRow>

          {/* ④ 出荷日から逆算した締切 */}
          <RealismRow name="shipDeadline" label="④ 出荷日から逆算した締切" fact={line('shipDeadline')}>
            <div className="flex flex-wrap items-center gap-1.5">
              <RealismPicks
                name="shipDeadline" canEdit={canEdit} choices={REALISM_ONOFF_CHOICES}
                value={c.shipDeadline ? 'on' : 'off'} onPick={(v) => onRealism({ shipDeadline: v === 'on' })}
              />
              {c.shipDeadline ? (
                <label className="flex items-center gap-1 text-xs font-bold text-slate-600">
                  梱包など
                  <input
                    type="number"
                    min="0"
                    max={String(MAX_LEAD_DAYS)}
                    className="w-14 rounded border border-slate-300 px-1 py-0.5 text-right text-xs"
                    style={REALISM_TAP}
                    disabled={!canEdit}
                    defaultValue={String(c.shipLeadDays)}
                    data-opsim-realism-lead="1"
                    onBlur={(ev) => {
                      const got = normalizeLeadInput(ev.target.value);
                      if (!got.ok) {
                        window.alert(`梱包などにかかる日数は 0〜${MAX_LEAD_DAYS} の整数で入れてください。`);
                        ev.target.value = String(c.shipLeadDays);
                        return;
                      }
                      onRealism({ shipLeadDays: got.days });
                    }}
                    aria-label="梱包などにかかる営業日数"
                  />
                  営業日前
                </label>
              ) : null}
            </div>
          </RealismRow>

          {/* ⑤ 修正(リワーク)の発生率 */}
          <RealismRow name="rework" label="⑤ 修正（やり直し）の発生率" fact={line('rework')}>
            <RealismPicks
              name="rework" canEdit={canEdit} choices={REALISM_3_CHOICES}
              value={c.rework} onPick={(v) => onRealism({ rework: v })}
            />
          </RealismRow>

          {/* ⑥ 中断(部品待ち・不良対応) */}
          <RealismRow name="interruption" label="⑥ 中断（部品待ち・不良対応）" fact={line('interruption')}>
            <RealismPicks
              name="interruption" canEdit={canEdit} choices={REALISM_3_CHOICES}
              value={c.interruption} onPick={(v) => onRealism({ interruption: v })}
            />
          </RealismRow>

          {/* ⑦ 人ごとの速さ */}
          <RealismRow name="workerSpeed" label="⑦ 人ごとの速さ" fact={line('workerSpeed')}>
            <RealismPicks
              name="workerSpeed" canEdit={canEdit} choices={REALISM_ONOFF_CHOICES}
              value={c.workerSpeed ? 'on' : 'off'} onPick={(v) => onRealism({ workerSpeed: v === 'on' })}
            />
          </RealismRow>

          {/* ⑧ 段取り替え */}
          <RealismRow name="setupChange" label="⑧ 段取り替え" fact={line('setupChange')}>
            <RealismPicks
              name="setupChange" canEdit={canEdit} choices={REALISM_ONOFF_CHOICES}
              value={c.setupChange ? 'on' : 'off'} onPick={(v) => onRealism({ setupChange: v === 'on' })}
            />
          </RealismRow>
        </div>
      ) : null}
    </div>
  );
}

export { RealismBox };
