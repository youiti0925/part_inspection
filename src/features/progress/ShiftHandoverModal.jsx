// 目的: 「進捗 → シフトの引き継ぎ」 終業時に、当日の作業のまとめを見ながら引き継ぎメモを書き、ノートとして共有する窓
// 入力: props(lots・indirectWork・currentUserName・workers・saveData・onClose)
// 出力: 画面(当日の作業サマリーとメモ入力欄)。ノートの保存は渡された saveData が行う
// 呼ぶ人: src/App.jsx(終業時の「引き継ぎ」ボタン)
// 触る外の物: ノートの保存は渡された saveData に任せる(この窓から直接は書かない)
// 確かめ方: npm test・verify-move-proof・エミュレータで終業時の引き継ぎ窓を開く
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { FileText, X, Pause, PlayCircle, Save } from 'lucide-react';
import { localYMD } from '../../domain/ymdCsv.js';

// --- Daily Summary Modal ---
// ===========================
// シフト引継ぎモーダル
// 終業時に呼び出し、当日の作業サマリー + 引継ぎメモ入力 → ノートとして共有
// ===========================
const ShiftHandoverModal = ({ lots, indirectWork, currentUserName, workers, saveData, onClose }) => {
  const today = new Date();
  const todayStr = localYMD(today);
  const todayMs = today.setHours(0,0,0,0);
  const [memo, setMemo] = useState('');
  const myWorkerId = workers.find(w => w.name === currentUserName)?.id;

  // 自分が担当、または自分の作業記録があるロット
  // ⚠ここは日付では絞っていない(「今日触った」ではない)。当日の絞りは下の todayCompleted / totalMyWork で行う。
  const myLots = useMemo(() => {
    return lots.filter(lot => {
      // 自分が担当 OR tasks に自分のworkerNameがある
      if (lot.workerId === myWorkerId) return true;
      const tasks = Object.values(lot.tasks || {});
      if (tasks.some(t => t.workerName === currentUserName || t.workerId === myWorkerId)) return true;
      return false;
    });
  }, [lots, myWorkerId, currentUserName]);

  // 完了/進行中/未完了の分類
  const todayCompleted = myLots.filter(l => {
    if (!(l.status === 'completed' || l.location === 'completed')) return false;
    const t = (typeof l.updatedAt === 'number') ? l.updatedAt : (l.updatedAt?.seconds ? l.updatedAt.seconds * 1000 : 0);
    return t >= todayMs;
  });
  const inProgress = myLots.filter(l => l.status === 'processing' || l.status === 'paused');
  const incomplete = myLots.filter(l => !(l.status === 'completed' || l.location === 'completed') && l.status !== 'processing' && l.status !== 'paused');

  // 自分の今日の合計作業時間
  // 🚨 2026-08-23: ここに日付の条件が1つも無く、**全期間の合計** を「本日の実績」として出していた。
  //   lots は過去500件(LOTS_HISTORY_LIMIT)まで載るので、7.75h のはずの所に数百時間が出ていた。
  //   完了時刻で当日に絞る。完了時刻は endTime を最優先し、無い旧データは firstStartTime+duration で補う
  //   (完了タスクの startTime は保存時に必ず null へ潰されるので使えない)。
  //   どちらも無い＝完了時刻が分からないタスクは「今日」に数えない(分からない物を今日に足さない)。
  const totalMyWork = useMemo(() => {
    let sec = 0;
    lots.forEach(lot => {
      Object.values(lot.tasks || {}).forEach(t => {
        if (!t || t.status !== 'completed') return;
        if (t.workerName !== currentUserName && t.workerId !== myWorkerId) return;
        const endMs = Number(t.endTime) || 0;
        const fstMs = Number(t.firstStartTime) || 0;
        const doneAt = endMs || (fstMs ? fstMs + (Number(t.duration) || 0) * 1000 : 0);
        if (!doneAt || doneAt < todayMs) return;
        sec += (t.duration || 0);
      });
    });
    return sec;
  }, [lots, currentUserName, myWorkerId, todayMs]);

  const indirectToday = (indirectWork || []).filter(w => {
    if (w.workerName !== currentUserName) return false;
    return (w.startTime || 0) >= todayMs;
  });
  const indirectSec = indirectToday.reduce((s, w) => s + (w.duration || 0), 0);

  // 🚨 2026-08-17 と同じ形を塞ぐ: **保存を投げっぱなしのまま画面を閉じない**。
  //   引継ぎは「次のシフトの人がこれだけを頼りにする」物なので、届かないまま
  //   「保存しました」と言って閉じると、誰も引き継げないのに誰も気づけない。
  const [savingHandover, setSavingHandover] = useState(false);
  const handleSave = async () => {
    if (savingHandover) return; // ⚠二度押しで同じ引継ぎを2件作らない
    if (!memo.trim() && inProgress.length === 0 && incomplete.length === 0) {
      if (!confirm('引継ぎ事項が空です。このまま登録しますか？')) return;
    }
    // ノートとして共有 (isPersonal: false で全員に見える)
    const noteId = `handover_${Date.now()}_${Math.random().toString(36).slice(2,7)}`;
    const inProgressList = inProgress.map(l => `・${l.model} (${l.orderNo}) ${l.status === 'paused' ? '⏸️一時停止' : '▶️作業中'}`).join('\n');
    const content = [
      `📋 ${currentUserName} の引継ぎ (${todayStr})`,
      `本日の実績: 完了 ${todayCompleted.length}件 / 進行中 ${inProgress.length}件 / 未着手 ${incomplete.length}件`,
      `合計作業時間: 直接 ${(totalMyWork/3600).toFixed(1)}時間 + 間接 ${(indirectSec/3600).toFixed(1)}時間`,
      inProgressList ? `\n■ 引継ぎ対象 (進行中・一時停止):\n${inProgressList}` : '',
      memo.trim() ? `\n■ 引継ぎメモ:\n${memo.trim()}` : '',
    ].filter(Boolean).join('\n');
    setSavingHandover(true);
    try {
      // 🚨 **await する**。届く前に「保存しました」と言って閉じない。
      await saveData('notes', noteId, {
        content,
        author: currentUserName,
        isPersonal: false,
        isHandover: true,
        handoverDate: todayStr,
        createdAt: Date.now(),
      });
      alert('引継ぎを保存しました。次のシフトの担当者がノートで確認できます。');
      onClose();
    } catch (e) {
      // 🚨 **閉じない**。閉じると打った引継ぎメモが手元ごと消える。
      console.error('🚨 引継ぎが届かなかったので、画面はそのままにしました', e);
      alert('🚨 引継ぎがサーバに届きませんでした。\n\n'
        + `${(e && e.message) || e}\n\n`
        + 'この画面は **わざと閉じていません**。打った内容は残っています。\n'
        + 'つながってから、もう一度「保存」を押してください。');
    } finally {
      setSavingHandover(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="bg-blue-700 text-white p-4 flex justify-between items-center shrink-0">
          <h2 className="font-bold flex items-center gap-2 text-lg"><FileText className="w-5 h-5"/> シフト引継ぎ</h2>
          <button onClick={onClose} className="hover:bg-white/20 rounded p-1"><X className="w-5 h-5"/></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 本日のサマリー */}
          <div>
            <div className="text-xs font-bold text-slate-500 mb-2">本日の実績 ({currentUserName})</div>
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-center">
                <div className="text-xs text-emerald-600 font-bold">完了</div>
                <div className="text-2xl font-black text-emerald-700">{todayCompleted.length}</div>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-center">
                <div className="text-xs text-blue-600 font-bold">進行中・一時停止</div>
                <div className="text-2xl font-black text-blue-700">{inProgress.length}</div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
                <div className="text-xs text-slate-500 font-bold">合計時間</div>
                <div className="text-2xl font-black text-slate-700 font-mono">{((totalMyWork + indirectSec)/3600).toFixed(1)}h</div>
              </div>
            </div>
          </div>

          {/* 引継ぎ対象 */}
          {inProgress.length > 0 && (
            <div>
              <div className="text-xs font-bold text-slate-500 mb-2">引継ぎ対象 (進行中・一時停止のロット)</div>
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                {inProgress.map(l => (
                  <div key={l.id} className="flex items-center gap-2 text-sm">
                    {l.status === 'paused' ? <Pause className="w-4 h-4 text-amber-600"/> : <PlayCircle className="w-4 h-4 text-blue-600"/>}
                    <span className="font-bold">{l.model}</span>
                    <span className="text-slate-500 text-xs">({l.orderNo})</span>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded ${l.status === 'paused' ? 'bg-amber-200 text-amber-800' : 'bg-blue-200 text-blue-800'}`}>
                      {l.status === 'paused' ? '一時停止' : '作業中'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 引継ぎメモ */}
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">引継ぎメモ (任意)</label>
            <textarea
              value={memo}
              onChange={e => setMemo(e.target.value)}
              className="w-full border rounded-lg p-3 h-32 text-sm"
              placeholder="例: ロット123 の Step3 で気になる点あり、明日確認お願いします"
            />
            <p className="text-xs text-slate-400 mt-1">保存すると共有ノートに登録され、次のシフトの担当者が「ノート」タブで確認できます。</p>
          </div>
        </div>
        <div className="border-t p-4 flex justify-end gap-2 shrink-0">
          <button onClick={onClose} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-bold">キャンセル</button>
          <button onClick={handleSave} disabled={savingHandover} className="px-6 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-black flex items-center gap-2 shadow-md"><Save className="w-4 h-4"/> {savingHandover ? '保存中…' : '保存して引継ぎ'}</button>
        </div>
      </div>
    </div>
  );
};

export { ShiftHandoverModal };
