// 目的: 「分析 → 提出前チェック・バックアップ」 提出前の点検(抜け・異常の洗い出し)と、全データのバックアップ書き出し・バックアップからの復元をする画面
// 入力: props(lots・templates・workers・settings・indirectWork・improvements・observationPlans・notes・announcements・logs・strictModeHistory・currentUserName・onRestore・db)
// 出力: 画面(点検の一覧・バックアップの書き出し・復元の取り込み欄)と、書き出すファイル(ダウンロード)
// 呼ぶ人: src/App.jsx の AnalysisView(分析の「提出前チェック・バックアップ」の札)
// 触る外の物: Firestore(DATA(db) を通した読み取り=バックアップの集め)・Cloud Storage の資料(読むだけ)・ダウンロードするファイル・復元の時は onRestore を呼ぶ
// 確かめ方: npm test・verify-move-proof・エミュレータの分析→提出前チェックとバックアップ(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo, useRef } from 'react';
import { DownloadCloud, Upload, ClipboardCheck } from 'lucide-react';
import { ROW_DATA_WINS } from '../../data/provider.js';
import { WS_FILE_COLLECTION, referencedWsFileIds } from '../../domain/fileOffload.js';
import { NOTE_IMAGE_COLLECTION, noteImageRefIdsOf } from '../../domain/noteImages.js';
import { DATA, APP_DATA_ID } from '../../platform/dataWindow.js';

const AuditBackupPanel = ({ lots = [], templates = [], workers = [], settings = {}, indirectWork = [], improvements = [], observationPlans = [], notes = [], announcements = [], logs = [], strictModeHistory = [], currentUserName = '', onRestore = null, db = null }) => {
  const toMs = (raw) => { if (raw == null) return null; if (typeof raw === 'number') return raw; if (raw.seconds) return raw.seconds * 1000; const t = new Date(raw).getTime(); return isNaN(t) ? null : t; };
  const isCompleted = (l) => l.status === 'completed' || l.location === 'completed';
  const ord = (l) => l.orderNo || l.id;

  const issues = useMemo(() => {
    const out = [];
    (lots || []).forEach(l => {
      const qty = l.quantity || 1; const steps = l.steps || []; let undone = false;
      steps.forEach((st, si) => {
        // ロット1回工程: 回数キー(lot-k)を走査。台キーで見ると「完了だが未処理」を誤検知するため必須分岐
        const isLO = !!st.lotOnce;
        const loKeys = isLO ? Object.keys(l.tasks || {}).filter(k => k.startsWith(`${st.id}-lot-`)) : null;
        const loopN = isLO ? Math.max(1, loKeys.length) : qty;
        for (let u = 0; u < loopN; u++) {
          const t = isLO ? (l.tasks || {})[`${st.id}-lot-${u}`] : ((l.tasks || {})[`${st.id}-${u}`] || (l.tasks || {})[`${si}-${u}`]);
          const lbl = isLO ? `${u + 1}回目` : `#${u + 1}`;
          if (!t) { if (isCompleted(l)) undone = true; continue; }
          const done = t.status === 'completed' || t.status === 'ng';
          if (done && (t.duration || 0) === 0) out.push({ sev: 'err', kind: '作業時間が0', lot: l, detail: `${st.title} ${lbl}` });
          else if (done && t.duration > 0 && t.duration < 5) out.push({ sev: 'warn', kind: '極端に短い時間', lot: l, detail: `${st.title} ${lbl} (${t.duration}秒)` });
          else if (done && t.duration > 14400) out.push({ sev: 'warn', kind: '極端に長い時間', lot: l, detail: `${st.title} ${lbl} (${(t.duration / 3600).toFixed(1)}h)` });
          if (t.firstStartTime && t.endTime && toMs(t.endTime) < toMs(t.firstStartTime)) out.push({ sev: 'err', kind: '時刻の逆転', lot: l, detail: `${st.title} ${lbl}` });
          if (isCompleted(l) && (t.status === 'waiting' || t.status === 'processing' || t.status === 'paused')) undone = true;
        }
      });
      if (isCompleted(l) && undone) out.push({ sev: 'err', kind: '完了だが未処理の工程あり', lot: l, detail: '' });
      if (!isCompleted(l) && !l.dueDate) out.push({ sev: 'warn', kind: '納期未設定(進行中)', lot: l, detail: '' });
    });
    return out;
  }, [lots]);

  const byKind = useMemo(() => { const m = {}; issues.forEach(i => { const k = m[i.kind] = m[i.kind] || { kind: i.kind, sev: i.sev, n: 0 }; k.n++; }); return Object.values(m).sort((a, b) => b.n - a.n); }, [issues]);
  const errCount = issues.filter(i => i.sev === 'err').length;
  const warnCount = issues.filter(i => i.sev === 'warn').length;

  const counts = { lots: lots.length, templates: templates.length, workers: workers.length, 間接作業: (indirectWork || []).length, 改善カルテ: (improvements || []).length, 観測プラン: (observationPlans || []).length, メモ: (notes || []).length, お知らせ: (announcements || []).length, ログ: (logs || []).length };

  // 📝🖼 メモ・お知らせの写真は本体には無く、note_images(1件=1枚)に別置きしてある(2026-08-31 SS-701)。
  //   🚨🚨 控えに入れ忘れると、戻した時に **札(imageRef)だけ残って写真が永久に出ない**。
  //     まさに「取っている≠戻せる」(2026-07-26)。だから控えにも移行用にも必ず同梱する。
  //   ⚠絞り込みの無い全件読み(getAll)は増やさない(読み取りの決まり)。
  //     **札が指している分だけ** 1枚ずつ読む(読む数 = 写真の付いた メモ+お知らせ の数)。
  //     札の無い迷子の1枚は、そもそもどの画面からも辿れないので控えの対象にしない。
  const noteImageRefIds = (noteRows, annRows) => noteImageRefIdsOf(noteRows, annRows);
  // 札の先の1枚を読む。⚠読めなかった札は **黙って捨てず** missing で返す(欠けを人に見せる為)。
  const fetchNoteImages = async (ids) => {
    const rows = [], missing = [];
    for (let i = 0; i < ids.length; i += 8) {          // 8枚ずつ(端末と回線をふさがない)
      const chunk = ids.slice(i, i + 8);
      const got = await Promise.all(chunk.map(async (id) => {
        try { return await DATA(db).getOne(APP_DATA_ID, NOTE_IMAGE_COLLECTION, id); } catch { return null; } // 読めない=欠けとして数える
      }));
      got.forEach((doc, k) => { if (doc && doc.image) rows.push({ id: chunk[k], ...doc }); else missing.push(chunk[k]); });
    }
    return { rows, missing };
  };

  const doBackup = async () => {
    // 🚨写真を読んでから書き出す(読めなくても控えは作る。件数は必ず meta に残す)。
    const imgIds = noteImageRefIds(notes, announcements);
    const imgs = await fetchNoteImages(imgIds);
    // 📄 P061 資料PDFの実体(work_standard_files)。札が指している分だけ1件ずつ読む(全件読みを増やさない)。
    const wsIds = [...referencedWsFileIds((settings && settings.workStandards) || [])];
    const wsRows = [], wsMissing = [];
    for (const id of wsIds) {
      try { const d = await DATA(db).getOne(APP_DATA_ID, WS_FILE_COLLECTION, id); if (d && d.data) wsRows.push({ id, ...d }); else wsMissing.push(id); } catch { wsMissing.push(id); }
    }
    const cnts = { ...counts, 'メモ/お知らせの写真': imgs.rows.length, '資料PDF': wsRows.length };
    const data = { meta: { app: 'parts-inspection', exportedAt: new Date().toISOString(), by: currentUserName || '', counts: cnts, noteImagesExpected: imgIds.length, noteImagesMissing: imgs.missing, workStandardFilesMissing: wsMissing }, settings, templates, workers, indirectWork, improvements, observationPlans, lots, notes, announcements, logs, note_images: imgs.rows, work_standard_files: wsRows };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url;
    a.download = `バックアップ_部品検査_${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    // 🚨欠けたまま「取れました」と言わない。
    if (wsMissing.length) alert(`🚨 資料PDF ${wsMissing.length}件が読めませんでした。この控えから戻すと、その資料は開けません。`);
    if (imgs.missing.length) alert(`🚨 メモ/お知らせの写真 ${imgs.missing.length}枚が読めませんでした。\nこの控えから戻すと、その ${imgs.missing.length}件は写真が出ません。\n（控えのファイル自体は保存しています）`);
    return { noteImages: imgs.rows.length, noteImagesMissing: imgs.missing.length };
  };

  // PocketBase移行用エクスポート: 全コレクションを「PocketBaseに取り込みやすい per-collection 配列」でダンプ。
  //   いつでも Firebase → PocketBase に移せる担保。取込はリポジトリの pb_import.mjs (JSON→PB API) で行う。
  //   settings は config レコード1件。各 collections[*] を PocketBase の同名コレクションへ。
  const exportForPocketBase = async () => {
    // strict_mode_history / help_images は遅延購読のため、移行時は Firestore から直接読み直して取りこぼしを防ぐ。
    let strictHist = strictModeHistory || [], helpImgs = [];
    try { strictHist = await DATA(db).getAll(APP_DATA_ID, 'strict_mode_history', { map: ROW_DATA_WINS }); } catch (e) { /* state フォールバック */ }
    try { helpImgs = await DATA(db).getAll(APP_DATA_ID, 'help_images', { map: ROW_DATA_WINS }); } catch (e) { /* 空フォールバック */ }
    // 📝🖼 メモ・お知らせの写真(note_images)。これが無いと移した先で **札だけ残って写真が出ない**。
    //   ⚠全件読みは増やさない。札が指している分だけ1枚ずつ読む(doBackup と同じ道)。
    const noteImgs = await fetchNoteImages(noteImageRefIds(notes, announcements));
    const data = {
      forPocketBase: true,
      schemaVersion: 1,
      app: 'parts-inspection',
      appDataId: 'parts-inspection-v1',
      exportedAt: new Date().toISOString(),
      by: currentUserName || '',
      counts: { ...counts, 'メモ/お知らせの写真': noteImgs.rows.length },
      noteImagesMissing: noteImgs.missing,
      collections: {
        settings: settings ? [{ id: 'config', ...settings }] : [],
        lots: lots || [],
        templates: templates || [],
        workers: workers || [],
        indirectWork: indirectWork || [],
        improvements: improvements || [],
        observationPlans: observationPlans || [],
        notes: notes || [],
        announcements: announcements || [],
        logs: logs || [],
        strict_mode_history: strictHist,
        help_images: helpImgs,
        note_images: noteImgs.rows,
      },
      note: 'PocketBase移行用。各 collections[<名前>] を PocketBase の同名コレクション(キー=実Firestore名)へ取り込む。settings は id="config" の1レコード。取込はリポジトリの pb_import.mjs（README_pocketbase移行.md 参照）。',
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url;
    a.download = `pocketbase移行_部品検査_${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // --- 復元(取り込み) UI ---
  const fileRef = useRef(null);
  const [rstPhase, setRstPhase] = useState('idle'); // idle | preview | running | done | error
  const [rst, setRst] = useState(null);
  const [rstConfirm, setRstConfirm] = useState('');
  const [rstChk, setRstChk] = useState(false);
  const [rstProg, setRstProg] = useState({ done: 0, total: 0 });
  const [rstMsg, setRstMsg] = useState('');
  // 📝🖼 note_images = メモ/お知らせの写真の実体。ここに載せないと「札だけ戻って写真が出ない」。
  const RST_LABELS = { lots: '検査ロット', templates: 'テンプレート', workers: '作業者', indirectWork: '間接作業', improvements: '改善カルテ', observationPlans: '観測プラン', notes: 'メモ', announcements: 'お知らせ', logs: 'ログ', note_images: 'メモ/お知らせの写真' };
  const curIdSet = (arr) => new Set((arr || []).map(x => x && x.id).filter(Boolean));
  const diffOf = (cur, bk) => {
    const cs = curIdSet(cur); let create = 0, over = 0;
    (bk || []).forEach(x => { if (!x || !x.id) return; if (cs.has(x.id)) over++; else create++; });
    const bkIds = new Set((bk || []).map(x => x && x.id).filter(Boolean)); let keep = 0; cs.forEach(id => { if (!bkIds.has(id)) keep++; });
    return { create, over, keep, n: (bk || []).length };
  };
  const onPickRestore = async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      const app = parsed && parsed.meta && parsed.meta.app;
      if (app && app !== 'parts-inspection') { setRst({ err: `このファイルは「${app}」用のバックアップです。部品検査アプリには取り込めません（データ破損防止のためブロックしました）。`, fileName: f.name }); setRstMsg(''); setRstPhase('error'); return; }
      if (!parsed || (!Array.isArray(parsed.lots) && !parsed.settings)) { setRst({ err: 'バックアップ形式ではないようです（lots / settings が見つかりません）。', fileName: f.name }); setRstMsg(''); setRstPhase('error'); return; }
      // 📝🖼 写真は購読していないので、いまの分は「メモ/お知らせの札が指している id」で数える(読みは増やさない)。
      const curNoteImgs = noteImageRefIds(notes, announcements).map((id) => ({ id }));
      const diff = { lots: diffOf(lots, parsed.lots), templates: diffOf(templates, parsed.templates), workers: diffOf(workers, parsed.workers), indirectWork: diffOf(indirectWork, parsed.indirectWork), improvements: diffOf(improvements, parsed.improvements), observationPlans: diffOf(observationPlans, parsed.observationPlans), note_images: diffOf(curNoteImgs, parsed.note_images) };
      setRst({ parsed, diff, fileName: f.name, meta: parsed.meta || {} }); setRstConfirm(''); setRstChk(false); setRstMsg(''); setRstPhase('preview');
    } catch (err) { setRst({ err: 'ファイルの読み込み/解析に失敗しました: ' + (err.message || err), fileName: f.name }); setRstMsg(''); setRstPhase('error'); }
    finally { if (fileRef.current) fileRef.current.value = ''; }
  };
  const doRestore = async () => {
    if (!rst || !rst.parsed || !onRestore) return;
    if (rstConfirm.trim() !== '復元' || !rstChk) return;
    setRstPhase('running'); setRstProg({ done: 0, total: 0 });
    try {
      await doBackup(); // 復元前に現状を自動バックアップ（ダウンロード。⚠写真を読む分だけ待つ）
      const r = await onRestore(rst.parsed, (done, total) => setRstProg({ done, total }));
      // 🚨 関所が止めたロットは **黙って飛ばさない**。「戻したつもり」を作らない(2026-07-26 の教訓)。
      const blockedN = (r && Array.isArray(r.blocked)) ? r.blocked.length : 0;
      // 🚨🖼 「取っている≠戻せる」。戻した後に **札の先を読み直して** 実体の無い札を数えている。
      const missImgN = (r && Array.isArray(r.missingImages)) ? r.missingImages.length : 0;
      setRstMsg(`復元が完了しました（${(r && r.total) || ''}件を書き込み）。画面のデータは自動で最新化されます。`
        + (blockedN ? `\n🚨 ただし ${blockedN}件のロットは、いまの検査記録が消えるため復元していません。` : '')
        + (missImgN ? `\n🚨 メモ/お知らせ ${missImgN}件は、写真の実体が見つかりません（札だけの状態です）。写真を含む控えから戻してください。` : '')); setRstPhase('done');
    } catch (err) { setRstMsg('復元中にエラーが発生しました: ' + (err.message || err) + '（復元前の自動バックアップは保存済みです）'); setRstPhase('error'); }
  };
  const rstReset = () => { setRstPhase('idle'); setRst(null); setRstMsg(''); setRstConfirm(''); setRstChk(false); };

  return (
    <div className="h-full overflow-auto p-1 space-y-3">
      {/* 全バックアップ */}
      <div className="bg-white rounded-xl border border-emerald-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <DownloadCloud className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <h3 className="font-bold text-slate-800 text-sm">全データ バックアップ（JSON書き出し）</h3>
              <div className="text-xs text-slate-500">検査ロット {counts.lots}件・テンプレ {counts.templates}・作業者 {counts.workers}・間接作業 {counts['間接作業']} ＋設定を1ファイルに保存。提出前/月末の保管に。</div>
            </div>
          </div>
          <button onClick={doBackup} className="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm bg-emerald-600 hover:bg-emerald-700 text-white"><DownloadCloud className="w-4 h-4" /> JSONで保存</button>
          <button onClick={exportForPocketBase} title="将来 Firebase から PocketBase へ移したくなった時のための、全コレクションのエクスポート（PocketBaseに取り込みやすい形）。いつでも逃げられる備え。" className="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm bg-slate-700 hover:bg-slate-800 text-white"><DownloadCloud className="w-4 h-4" /> PocketBase移行用</button>
        </div>
        <div className="text-xs text-slate-400 mt-2">※ 読み取りのみ（現在のデータには一切変更しません）。不良/軽微/気づきの報告はロット内に含まれます。復元(取り込み)は下の「データ復元」から、プレビュー＋確認の上で行えます。<br/>「PocketBase移行用」= 全データを PocketBase に取り込みやすい形で書き出します（いつでも Firebase から移れる備え。取り込みは別途スクリプトで）。</div>
      </div>

      {/* 復元(取り込み) */}
      <div className="bg-white rounded-xl border border-amber-200 p-4">
        <div className="flex items-center gap-2 mb-1">
          <Upload className="w-5 h-5 text-amber-600 shrink-0" />
          <h3 className="font-bold text-slate-800 text-sm">データ復元（バックアップから取り込み）</h3>
        </div>
        <div className="text-xs text-slate-500 mb-3">書き出したJSONを読み込み、<b>ID単位で上書き／追加</b>します。現在あってファイルに無いデータは<b>消しません</b>。実行直前に<b>現状を自動バックアップ</b>（ダウンロード）してから書き込みます。</div>

        {rstPhase === 'idle' && (
          <div>
            <input ref={fileRef} type="file" accept=".json,application/json" onChange={onPickRestore} className="hidden" />
            <button onClick={() => fileRef.current && fileRef.current.click()} className="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm bg-amber-600 hover:bg-amber-700 text-white"><Upload className="w-4 h-4" /> バックアップJSONを選択…</button>
          </div>
        )}

        {rstPhase === 'error' && (
          <div className="space-y-2">
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded p-2 whitespace-pre-wrap">{(rst && rst.err) || rstMsg}</div>
            <button onClick={rstReset} className="px-3 py-1.5 rounded text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">選び直す</button>
          </div>
        )}

        {rstPhase === 'preview' && rst && rst.parsed && (
          <div className="space-y-3">
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-2">ファイル: <b>{rst.fileName}</b>{rst.meta && rst.meta.exportedAt ? <> ／ 作成: {new Date(rst.meta.exportedAt).toLocaleString('ja-JP')}</> : null}{rst.meta && rst.meta.by ? <> ／ 担当: {rst.meta.by}</> : null}</div>
            <div className="overflow-auto border border-slate-100 rounded">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-100"><tr><th className="px-2 py-1.5 text-left font-bold border-b">種類</th><th className="px-2 py-1.5 text-right font-bold border-b">ファイル件数</th><th className="px-2 py-1.5 text-right font-bold border-b text-emerald-700">新規追加</th><th className="px-2 py-1.5 text-right font-bold border-b text-blue-700">上書き</th><th className="px-2 py-1.5 text-right font-bold border-b text-slate-400">据え置き</th></tr></thead>
                <tbody>
                  {Object.keys(RST_LABELS).map(k => { const d = (rst.diff && rst.diff[k]) || { n: 0, create: 0, over: 0, keep: 0 }; return (
                    <tr key={k} className="border-b border-slate-50"><td className="px-2 py-1 font-bold">{RST_LABELS[k]}</td><td className="px-2 py-1 text-right">{d.n}</td><td className="px-2 py-1 text-right text-emerald-700 font-bold">+{d.create}</td><td className="px-2 py-1 text-right text-blue-700 font-bold">{d.over}</td><td className="px-2 py-1 text-right text-slate-400">{d.keep}</td></tr>
                  ); })}
                  <tr><td className="px-2 py-1 font-bold">設定</td><td className="px-2 py-1 text-slate-500" colSpan={4}>設定を上書き（既存設定は保持）</td></tr>
                </tbody>
              </table>
            </div>
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">⚠ 「上書き」対象は内容が<b>このファイルの状態に置き換わります</b>。「据え置き」はファイルに無いため変更されません（削除もしません）。実行直前に現状を自動バックアップします。</div>
            <label className="flex items-center gap-2 text-xs text-slate-700 select-none"><input type="checkbox" checked={rstChk} onChange={e => setRstChk(e.target.checked)} className="w-4 h-4" />現在のデータを上書きすることを理解しました</label>
            <div className="flex items-center gap-2"><span className="text-xs text-slate-600">確認のため <b className="text-rose-600">復元</b> と入力:</span><input value={rstConfirm} onChange={e => setRstConfirm(e.target.value)} className="border border-slate-300 rounded px-2 py-1 text-xs w-28" placeholder="復元" /></div>
            <div className="flex items-center gap-2">
              <button onClick={doRestore} disabled={rstConfirm.trim() !== '復元' || !rstChk} className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow-sm ${rstConfirm.trim() === '復元' && rstChk ? 'bg-rose-600 hover:bg-rose-700 text-white' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}><Upload className="w-4 h-4" /> 復元を実行</button>
              <button onClick={rstReset} className="px-3 py-1.5 rounded text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">キャンセル</button>
            </div>
          </div>
        )}

        {rstPhase === 'running' && (
          <div className="space-y-2">
            <div className="text-xs text-slate-600 font-bold">復元中… {rstProg.done}/{rstProg.total}</div>
            <div className="w-full h-2 bg-slate-100 rounded overflow-hidden"><div className="h-full bg-amber-500 transition-all" style={{ width: `${rstProg.total ? Math.round(rstProg.done / rstProg.total * 100) : 0}%` }} /></div>
            <div className="text-xs text-slate-400">画面を閉じたり更新したりしないでください。</div>
          </div>
        )}

        {rstPhase === 'done' && (
          <div className="space-y-2">
            <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded p-2 whitespace-pre-wrap">✅ {rstMsg}</div>
            <button onClick={rstReset} className="px-3 py-1.5 rounded text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">閉じる</button>
          </div>
        )}
      </div>

      {/* 提出前チェック */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="flex items-center gap-2 mb-2">
          <ClipboardCheck className="w-5 h-5 text-blue-600" />
          <h3 className="font-bold text-slate-800 text-sm">提出前データ点検</h3>
          {errCount === 0 && warnCount === 0
            ? <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">問題なし 👍</span>
            : <span className="text-xs font-bold"><span className="text-rose-600">重大 {errCount}</span> <span className="text-amber-600">／ 注意 {warnCount}</span></span>}
        </div>
        {byKind.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {byKind.map(k => <span key={k.kind} className={`text-xs px-2 py-1 rounded-full font-bold ${k.sev === 'err' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>{k.kind}: {k.n}件</span>)}
          </div>
        )}
        <div className="overflow-auto max-h-[40vh] border border-slate-100 rounded">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-100"><tr><th className="px-2 py-1.5 text-left font-bold border-b">区分</th><th className="px-2 py-1.5 text-left font-bold border-b">指図No</th><th className="px-2 py-1.5 text-left font-bold border-b">品目コード</th><th className="px-2 py-1.5 text-left font-bold border-b">内容</th></tr></thead>
            <tbody>
              {issues.slice(0, 200).map((i, idx) => (
                <tr key={idx} className="border-b border-slate-50">
                  <td className="px-2 py-1 whitespace-nowrap"><span className={`font-bold ${i.sev === 'err' ? 'text-rose-600' : 'text-amber-600'}`}>{i.sev === 'err' ? '重大' : '注意'}</span> {i.kind}</td>
                  <td className="px-2 py-1 font-mono whitespace-nowrap">{ord(i.lot)}</td>
                  <td className="px-2 py-1 whitespace-nowrap">{i.lot.model}</td>
                  <td className="px-2 py-1 text-slate-500">{i.detail}</td>
                </tr>
              ))}
              {issues.length === 0 && <tr><td colSpan={4} className="px-2 py-8 text-center text-emerald-600">点検OK：欠損・矛盾は見つかりませんでした 👍</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="text-xs text-slate-400 mt-2">※ 点検は読み取りのみ。「重大」は提出前に修正推奨（作業時間0・時刻逆転・完了漏れ）。詳細修正はヘッダーの「要確認」(異常値検出)からも行えます。{issues.length > 200 ? '（先頭200件表示）' : ''}</div>
      </div>
    </div>
  );
};

export { AuditBackupPanel };
