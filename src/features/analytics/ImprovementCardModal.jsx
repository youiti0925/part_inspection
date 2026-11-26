// 目的: 「分析 → 改善カード」 改善の施策ごとに、前後の KPI の動き・判定・メモを見せて直せる窓
// 入力: card・lots・customTargetTimes・modelGroups・saveData・deleteData・currentUserName・onClose
// 出力: 描いた窓(保存と削除は渡された関数が行う)
// 呼ぶ人: src/App.jsx(分析画面の改善カード一覧)
// 触る外の物: なし(保存と削除は渡された関数へ)
// 確かめ方: npm test・verify-move-proof・エミュレータで 分析→改善カード
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import React, { useState, useMemo } from 'react';
import { ClipboardList, Trash2 } from 'lucide-react';
import { PDCA_KPIS, PDCA_MIN_N, computeVerdict } from '../../domain/goal/verdictEngine.js';
import { SUSTAIN_DAYS, qualityGuardOf, canCloseEffective, sustainCheckDue, sustainVerdict, cardStageOf } from '../../domain/goal/effectiveGate.js';
import { measureWindow } from '../../domain/measureWindow.js';
import { PDCA_STATUS_META, pdcaFmtSec, pdcaFmtDate, pdcaFmtDateTime, pdcaKpiDisplay } from '../../domain/pdcaFormat.js';
import { PdcaVerdictBadge, PdcaMiniTrend } from './pdcaParts.jsx';

// 改善カルテ 詳細モーダル: タイムライン + ベースライン/実施後の統計を並べ、効果判定・定着/再計画/差戻しまで
const ImprovementCardModal = ({ card, lots = [], customTargetTimes = {}, modelGroups = [], saveData, deleteData, currentUserName = '', onClose }) => {
  const [edit, setEdit] = useState({
    problem: card.problem || '', hypothesis: card.hypothesis || '', action: card.action || '',
    owner: card.owner || '', dueDate: card.dueDate || '', kpi: card.kpi || 'time',
    changeNote: card.changeNote || '', changeOld: card.changeOld || '', changeNew: card.changeNew || '',
  });
  const [busy, setBusy] = useState(false);
  // 30日定着確認ができるかを見る「いま」。描画のたびに Date.now() を呼ばない(開いた時刻で足りる)
  const [openedAt] = useState(() => Date.now());
  const isClosed = ['effective', 'noeffect', 'worse', 'rolledback'].includes(card.status);
  // 実施後の統計: 閉じたカルテは凍結値、それ以外はライブ計算
  const afterLive = useMemo(() => card.actionDate ? measureWindow(lots, { model: card.model, stepKey: card.stepKey, templateId: card.templateId || undefined, customTargetTimes, modelGroups, startMs: card.actionDate, endMs: Date.now() }) : null, [lots, card.actionDate, card.model, card.stepKey, card.templateId, customTargetTimes, modelGroups]);
  const after = (isClosed && card.afterFrozen) ? card.afterFrozen : afterLive;
  const verdict = useMemo(() => (card.actionDate && (card.actionBaseline || card.baseline)) ? ((isClosed && card.verdictFrozen) ? card.verdictFrozen : computeVerdict(card.actionBaseline || card.baseline, after, edit.kpi)) : null, [card, after, edit.kpi, isClosed]);

  const patch = async (p, logEntry) => {
    setBusy(true);
    const log = [...(card.log || [])];
    if (logEntry) log.push({ ts: Date.now(), by: currentUserName || '?', ...logEntry });
    // ⚠保存が例外を投げるようになったので、finally で必ず busy を戻す。
    //   戻さないとカードのボタンが全部押せないまま固まる(閉じて開き直すしかなくなる)。
    try { await saveData('improvements', card.id, { ...p, log }); }
    catch (e) { alert(`保存に失敗しました: ${e?.message || e}\n通信を確認してもう一度お試しください。`); }
    finally { setBusy(false); }
  };
  const savePlan = () => patch({ problem: edit.problem, hypothesis: edit.hypothesis, action: edit.action, owner: edit.owner, dueDate: edit.dueDate, kpi: edit.kpi, changeNote: edit.changeNote, changeOld: edit.changeOld, changeNew: edit.changeNew }, { type: 'edit', note: '計画/内容を編集' });
  const markDoing = () => patch({ status: 'doing' }, { type: 'status', note: '実施中に変更' });
  const recordAction = () => {
    // 既に実施日があるのに再度押すと効果測定がリセットされるため確認 (初回=actionDate無しは確認なし)
    if (card.actionDate && !confirm('対策実施日を今日に変更すると、これまでの効果測定がリセットされます。よろしいですか？')) return;
    const now = Date.now();
    // ⚠実施時ベースライン再凍結: 起票から実施まで日が空くと起票時の90日窓は「対策直前の状態」とズレる。
    //   効果判定は actionBaseline(実施直前90日) を使い、起票時の値は discoverySnapshot として証拠に残す(仕様4.7)。
    const abStart = now - 90 * 86400000;
    const abStat = measureWindow(lots, { model: card.model, stepKey: card.stepKey, templateId: card.templateId || undefined, customTargetTimes, modelGroups, startMs: abStart, endMs: now });
    const actionBaseline = { ...abStat, startMs: abStart, endMs: now };
    patch({
      status: 'measuring', actionDate: now, kpi: edit.kpi, changeNote: edit.changeNote, changeOld: edit.changeOld, changeNew: edit.changeNew,
      actionBaseline, discoverySnapshot: card.discoverySnapshot || card.baseline || null,
    }, { type: 'do', note: `対策を実施 (${edit.changeNote || '内容未記入'})・実施直前90日をベースラインに再凍結(中央値${pdcaFmtSec(actionBaseline.median)}・${actionBaseline.n}台)` });
  };
  const closeWith = (status) => {
    // 「効果あり/悪化」は実施後の標本が一定数たまるまで判定させない (無意味な0台凍結を防ぐ。defectRateは件数ベースなので除外)
    if (edit.kpi !== 'defectRate' && (status === 'effective' || status === 'worse') && (!afterLive || (afterLive.n || 0) < PDCA_MIN_N)) {
      alert(`実施後の標本が ${afterLive?.n || 0}台 です。${PDCA_MIN_N}台たまってから「効果あり／悪化」を判定してください。（「効果なし」「元に戻す」での完了は可能です）`);
      return;
    }
    // 実施後統計と判定を凍結して恒久エビデンス化 (窓情報も保存=後で率の再計算が可能)。kpiも永続化して凍結判定と一致させる。
    // ベースラインは実施時再凍結(actionBaseline)を最優先 (起票から実施まで空くと直前の状態とズレるため)。
    const before = card.actionBaseline || card.baseline;
    const frozen = afterLive ? { ...afterLive, startMs: card.actionDate, endMs: Date.now() } : null;
    const v = (before && frozen) ? computeVerdict(before, frozen, edit.kpi) : null;
    // 🚦効果確定ゲート: 「効果あり」は 自動判定improved+前後標本+品質ガード+必須項目 を全部通過した時だけ。
    //   (5%未満の小改善=flat が正の金額のまま確定へ入る抜け道と、前標本不足の抜け道をここで塞ぐ)
    let quality = null;
    if (status === 'effective') {
      quality = qualityGuardOf({
        beforeDefects: before?.defectCount || 0, beforeUnits: before?.unitsSeen ?? before?.n ?? 0,
        afterDefects: frozen?.defectCount || 0, afterUnits: frozen?.unitsSeen ?? frozen?.n ?? 0,
      });
      const gate = canCloseEffective({ verdict: v, before, after: frozen, quality, kpi: edit.kpi, action: card.action || edit.changeNote || card.changeNote || '', owner: card.owner || '', actionDate: card.actionDate });
      if (!gate.ok) {
        alert(`「効果あり」にはまだできません:\n・${gate.reasons.join('\n・')}\n\n(「効果なし」「悪化」「元に戻す」での完了は可能です)`);
        return;
      }
    }
    const label = PDCA_STATUS_META[status]?.label || status;
    patch({
      status, kpi: edit.kpi, afterFrozen: frozen, verdictFrozen: v, closedAt: Date.now(), closedBy: currentUserName || '?',
      ...(status === 'effective' ? { verifiedStage: 'provisional', qualityFrozen: quality } : {}),
    }, { type: 'close', note: `判定: ${label}${status === 'effective' ? '（暫定・30日定着確認待ち）' : ''}` });
  };
  // 🔁 30日定着確認: 効果あり(暫定)から30日後、直近4週の実測で定着していれば「確定」へ。崩れていたら「要再確認」。
  const sustainCheck = () => {
    const recent = measureWindow(lots, { model: card.model, stepKey: card.stepKey, templateId: card.templateId || undefined, customTargetTimes, modelGroups, startMs: Date.now() - 28 * 86400000, endMs: Date.now() });
    const sv = sustainVerdict({ afterVal: Number(card.verdictFrozen?.afterVal) || 0, recentMedian: recent.median, recentN: recent.n });
    if (sv.result === 'unknown') { alert(`まだ判定できません: ${sv.reason}`); return; }
    const label = sv.result === 'sustained' ? '✅ 定着を確認 → 確定に入ります' : `⚠ 崩れています: ${sv.reason}\n「要再確認」になり、確定から外れます`;
    if (!window.confirm(`30日定着確認\n定着時 ${pdcaFmtSec(Number(card.verdictFrozen?.afterVal) || 0)} → 直近4週 ${pdcaFmtSec(recent.median)}（${recent.n}台）\n\n${label}\nよろしいですか？`)) return;
    patch({
      verifiedStage: sv.result === 'sustained' ? 'verified' : 'broken',
      sustainedAt: Date.now(), sustainStat: { ...recent, startMs: Date.now() - 28 * 86400000, endMs: Date.now() },
    }, { type: 'sustain', note: sv.result === 'sustained' ? '30日定着確認OK → 確定' : `30日定着確認NG(${sv.reason}) → 要再確認` });
    // 定着チェックリスト(仕様7): 確定にしたら標準側も揃える(カルテと標準更新を切り離さない)
    if (sv.result === 'sustained') alert('✅ 確定にしました。仕上げの3点を忘れずに:\n① 目標時間をこの実測に更新（分析→目標時間・厳密モードへ）\n② テンプレ・工程手順を新しいやり方に更新\n③ 対象の作業者へ共有・教育');
  };
  const reopen = () => patch({ status: 'measuring', closedAt: null, closedBy: null, afterFrozen: null, verdictFrozen: null }, { type: 'status', note: '再オープン(効果測定中へ)' });
  const doDelete = async () => { if (!deleteData) return; if (!confirm('このカルテを削除しますか？(元に戻せません)')) return; await deleteData('improvements', card.id); onClose(); };

  const meta = PDCA_STATUS_META[card.status] || PDCA_STATUS_META.plan;
  const StatRows = ({ b, a, kpi }) => {
    const rows = [
      ['標本数', b ? `${b.n}台` : '—', a ? `${a.n}台` : '—'],
      ['中央値', b ? pdcaFmtSec(b.median) : '—', a ? pdcaFmtSec(a.median) : '—'],
      ['平均', b ? pdcaFmtSec(b.mean) : '—', a ? pdcaFmtSec(a.mean) : '—'],
      ['ばらつき σ', b ? pdcaFmtSec(b.sigma) : '—', a ? pdcaFmtSec(a.sigma) : '—'],
      ['変動係数 CV', b ? `${Math.round(b.cv * 100)}%` : '—', a ? `${Math.round(a.cv * 100)}%` : '—'],
      ['最小〜最大', b ? `${pdcaFmtSec(b.min)}〜${pdcaFmtSec(b.max)}` : '—', a ? `${pdcaFmtSec(a.min)}〜${pdcaFmtSec(a.max)}` : '—'],
      ['達成率', b && b.achievementRate != null ? `${b.achievementRate}%` : '—', a && a.achievementRate != null ? `${a.achievementRate}%` : '—'],
      ['目標内(台)', b ? `${b.within}/${b.n}` : '—', a ? `${a.within}/${a.n}` : '—'],
      ['不具合件数', b ? `${b.defectCount}件` : '—', a ? `${a.defectCount}件` : '—'],
    ];
    return (
      <table className="w-full text-xs border-collapse">
        <thead><tr className="bg-slate-100"><th className="px-2 py-1 text-left border">指標</th><th className="px-2 py-1 text-right border">改善前(ベースライン)</th><th className="px-2 py-1 text-right border">実施後</th></tr></thead>
        <tbody>{rows.map((r, i) => (<tr key={i}><td className="px-2 py-1 border text-slate-600">{r[0]}</td><td className="px-2 py-1 border text-right font-mono">{r[1]}</td><td className="px-2 py-1 border text-right font-mono font-bold">{r[2]}</td></tr>))}</tbody>
      </table>
    );
  };

  return (
    <div className="fixed inset-0 z-[200] bg-black/50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full max-w-3xl max-h-[92vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="bg-indigo-600 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <div className="font-bold flex items-center gap-2 truncate"><ClipboardList className="w-5 h-5 shrink-0" /> {card.model || '品目コード?'}{card.templateName ? <span className="text-xs font-normal opacity-80">〔{card.templateName}〕</span> : null} ／ {card.stepTitle || card.stepKey || '工程?'}</div>
            <div className="fi-tap-text opacity-80">主指標: {PDCA_KPIS[card.kpi] || PDCA_KPIS.time}{card.source?.label ? ` ・由来: ${card.source.label}` : ''}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`px-2 py-1 rounded text-xs font-bold border ${meta.color}`}>{meta.label}</span>
            <button onClick={onClose} className="px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-bold">閉じる</button>
          </div>
        </div>
        <div className="flex-1 min-h-0 p-4 overflow-y-auto space-y-4 text-sm">
          {/* タイムライン */}
          <div className="flex items-center gap-1 fi-tap-text flex-wrap bg-slate-50 border rounded-lg p-2">
            {[['検知', card.createdAt], ['計画', card.createdAt], ['実施', card.actionDate], ['効果測定', card.actionDate], ['判定', card.closedAt]].map((s, i) => (
              <React.Fragment key={i}>
                {i > 0 && <span className="text-slate-300">→</span>}
                <span className={`px-2 py-0.5 rounded ${s[1] ? 'bg-indigo-100 text-indigo-700 font-bold' : 'bg-slate-100 text-slate-400'}`}>{s[0]}{s[1] ? ` ${pdcaFmtDate(s[1])}` : ''}</span>
              </React.Fragment>
            ))}
            {verdict && <span className="ml-auto"><PdcaVerdictBadge v={verdict} /></span>}
          </div>

          {/* 計画(Plan) */}
          <div className="border rounded-lg p-3 space-y-2">
            <div className="text-xs font-bold text-slate-500 flex items-center justify-between">計画 (Plan)
              <select value={edit.kpi} onChange={e => setEdit(p => ({ ...p, kpi: e.target.value }))} className="border rounded px-1.5 py-0.5 fi-tap-text font-normal" disabled={isClosed}>
                {Object.entries(PDCA_KPIS).map(([k, v]) => <option key={k} value={k}>主指標: {v}</option>)}
              </select>
            </div>
            <div><label className="block fi-tap-text text-slate-400">問題 / 現状</label><textarea value={edit.problem} onChange={e => setEdit(p => ({ ...p, problem: e.target.value }))} rows={2} className="w-full border rounded p-1.5 text-xs" disabled={isClosed} placeholder="例: 準備工程が目標の1.7倍かかっている" /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="block fi-tap-text text-slate-400">仮説 (なぜ)</label><textarea value={edit.hypothesis} onChange={e => setEdit(p => ({ ...p, hypothesis: e.target.value }))} rows={2} className="w-full border rounded p-1.5 text-xs" disabled={isClosed} placeholder="例: 治具の位置が遠い" /></div>
              <div><label className="block fi-tap-text text-slate-400">対策 (どうする)</label><textarea value={edit.action} onChange={e => setEdit(p => ({ ...p, action: e.target.value }))} rows={2} className="w-full border rounded p-1.5 text-xs" disabled={isClosed} placeholder="例: 治具を手元へ移動・目標を見直す" /></div>
            </div>
            <div className="flex gap-2">
              <div className="flex-1"><label className="block fi-tap-text text-slate-400">担当</label><input value={edit.owner} onChange={e => setEdit(p => ({ ...p, owner: e.target.value }))} className="w-full border rounded p-1.5 text-xs" disabled={isClosed} /></div>
              <div><label className="block fi-tap-text text-slate-400">期限</label><input type="date" value={edit.dueDate} onChange={e => setEdit(p => ({ ...p, dueDate: e.target.value }))} className="border rounded p-1.5 text-xs" disabled={isClosed} /></div>
            </div>
            {!isClosed && <button onClick={savePlan} disabled={busy} className="text-xs px-3 py-1.5 bg-slate-700 text-white rounded font-bold">計画を保存</button>}
          </div>

          {/* ベースライン + 実施後 の比較 (エビデンス) */}
          <div className="border rounded-lg p-3 space-y-2">
            <div className="text-xs font-bold text-slate-500">エビデンス: 改善前 → 実施後</div>
            <div className="fi-tap-text text-slate-400">
              ベースライン期間: {card.baseline ? `${pdcaFmtDate(card.baseline.startMs)} 〜 ${pdcaFmtDate(card.baseline.endMs)}` : '—'}
              {card.actionDate ? ` ／ 実施後: ${pdcaFmtDate(card.actionDate)} 〜 ${isClosed && card.closedAt ? pdcaFmtDate(card.closedAt) : '現在'}` : ' ／ 実施後: 未実施'}
            </div>
            {card.actionBaseline && <div className="fi-tap-text text-slate-400 mb-1">改善前=対策実施直前の90日（起票時の値は監査ログに保存）</div>}
            <StatRows b={card.actionBaseline || card.baseline} a={after} kpi={edit.kpi} />
            <div className="pt-1">
              <div className="fi-tap-text text-slate-400 mb-0.5">月次推移 ({PDCA_KPIS[edit.kpi] || PDCA_KPIS.time}) — 対策実施を境に色が変わります</div>
              <PdcaMiniTrend lots={lots} model={card.model} stepKey={card.stepKey} templateId={card.templateId || ''} kpi={edit.kpi} customTargetTimes={customTargetTimes} modelGroups={modelGroups} actionDate={card.actionDate} />
            </div>
            {verdict && (
              <div className="flex items-center gap-2 text-xs bg-slate-50 border rounded p-2">
                <PdcaVerdictBadge v={verdict} />
                <span className="text-slate-600">{verdict.label}: {pdcaKpiDisplay(card.actionBaseline || card.baseline, edit.kpi)} → {pdcaKpiDisplay(after, edit.kpi)}{verdict.reason ? ` (${verdict.reason})` : ''}</span>
              </div>
            )}
          </div>

          {/* 実施(Do) */}
          {!isClosed && (
            <div className="border rounded-lg p-3 space-y-2 bg-blue-50/40">
              <div className="text-xs font-bold text-slate-500">実施 (Do) — 対策を行った記録</div>
              <div className="grid grid-cols-3 gap-2">
                <div><label className="block fi-tap-text text-slate-400">変更前</label><input value={edit.changeOld} onChange={e => setEdit(p => ({ ...p, changeOld: e.target.value }))} className="w-full border rounded p-1.5 text-xs" placeholder="例 目標300s" /></div>
                <div><label className="block fi-tap-text text-slate-400">変更後</label><input value={edit.changeNew} onChange={e => setEdit(p => ({ ...p, changeNew: e.target.value }))} className="w-full border rounded p-1.5 text-xs" placeholder="例 目標240s" /></div>
                <div><label className="block fi-tap-text text-slate-400">内容メモ</label><input value={edit.changeNote} onChange={e => setEdit(p => ({ ...p, changeNote: e.target.value }))} className="w-full border rounded p-1.5 text-xs" placeholder="治具移動 等" /></div>
              </div>
              <div className="flex gap-2">
                {card.status === 'plan' && <button onClick={markDoing} disabled={busy} className="text-xs px-3 py-1.5 bg-blue-600 text-white rounded font-bold">実施中にする</button>}
                <button onClick={recordAction} disabled={busy} className="text-xs px-3 py-1.5 bg-amber-600 text-white rounded font-bold">対策を実施した(今日) → 効果測定へ</button>
              </div>
              <div className="fi-tap-text text-slate-400">「対策を実施した」を押すと、その日を境に before/after を自動測定します。{after && after.n < PDCA_MIN_N ? `(実施後 ${after.n}台・${PDCA_MIN_N}台たまると判定可)` : ''}</div>
            </div>
          )}

          {/* 判定(Act) */}
          {card.actionDate && !isClosed && (
            <div className="border rounded-lg p-3 space-y-2 bg-emerald-50/40">
              <div className="text-xs font-bold text-slate-500">判定 (Act) — 効果を見て次へ</div>
              <div className="flex gap-2 flex-wrap">
                <button onClick={() => closeWith('effective')} disabled={busy} className="text-xs px-3 py-1.5 bg-emerald-600 text-white rounded font-bold">効果あり → 定着(標準化)</button>
                <button onClick={() => closeWith('noeffect')} disabled={busy} className="text-xs px-3 py-1.5 bg-slate-500 text-white rounded font-bold">効果なし → 完了</button>
                <button onClick={() => closeWith('worse')} disabled={busy} className="text-xs px-3 py-1.5 bg-rose-600 text-white rounded font-bold">悪化 → 完了</button>
                <button onClick={() => closeWith('rolledback')} disabled={busy} className="text-xs px-3 py-1.5 bg-purple-600 text-white rounded font-bold">元に戻す(差し戻し)</button>
              </div>
              <div className="fi-tap-text text-slate-400">判定すると実施後の統計が「恒久エビデンス」として凍結保存され、いつでも見返せます。</div>
            </div>
          )}
          {isClosed && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-slate-500">判定: {pdcaFmtDateTime(card.closedAt)} ・ {card.closedBy}</span>
                {card.status === 'effective' && (
                  cardStageOf(card) === 'verified' ? <span className="fi-tap-text px-2 py-0.5 rounded bg-emerald-600 text-white font-bold">✅ 確定（30日定着済）</span>
                  : cardStageOf(card) === 'broken' ? <span className="fi-tap-text px-2 py-0.5 rounded bg-rose-500 text-white font-bold">⚠ 要再確認（定着崩れ）</span>
                  : <span className="fi-tap-text px-2 py-0.5 rounded bg-teal-500 text-white font-bold">⏳ 暫定（30日定着確認待ち）</span>
                )}
                {!busy && <button onClick={reopen} className="fi-tap-text px-2 py-1 border rounded text-slate-600 hover:bg-slate-50">再オープン</button>}
              </div>
              {card.status === 'effective' && cardStageOf(card) === 'provisional' && (
                sustainCheckDue(card, openedAt)
                  ? <button onClick={sustainCheck} disabled={busy} className="text-xs px-3 py-1.5 bg-emerald-600 text-white rounded font-bold">🔁 30日定着確認をする（直近4週の実測で判定）</button>
                  : <div className="fi-tap-text text-slate-400">判定から{SUSTAIN_DAYS}日たつと「30日定着確認」ができます（確認して定着していれば貯金箱の「確定」に入ります）。</div>
              )}
              {card.status === 'effective' && cardStageOf(card) === 'broken' && (
                <button onClick={sustainCheck} disabled={busy} className="text-xs px-3 py-1.5 bg-amber-500 text-white rounded font-bold">🔁 再度 定着確認をする</button>
              )}
            </div>
          )}

          {/* 監査ログ(タイムライン) */}
          {Array.isArray(card.log) && card.log.length > 0 && (
            <div className="border rounded-lg p-3">
              <div className="text-xs font-bold text-slate-500 mb-1">記録 (監査ログ)</div>
              <div className="space-y-1">
                {[...card.log].reverse().map((e, i) => (
                  <div key={i} className="fi-tap-text flex items-start gap-2"><span className="text-slate-400 font-mono shrink-0">{pdcaFmtDateTime(e.ts)}</span><span className="text-slate-700">{e.note || e.type}</span><span className="text-slate-400 ml-auto shrink-0">{e.by}</span></div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-between pt-1">
            <span className="fi-tap-text text-slate-400">作成: {pdcaFmtDateTime(card.createdAt)} ・ {card.createdBy}</span>
            {deleteData && <button onClick={doDelete} className="text-xs text-rose-500 hover:text-rose-700 flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> 削除</button>}
          </div>
        </div>
      </div>
    </div>
  );
};

export { ImprovementCardModal };
