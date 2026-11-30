// 目的: 「ロット → 作業の割り当ての窓」 検査リストで選んだロットに担当者・エリアを決めて作業を始める多段の窓
// 入力: lot・workers・mapZones・currentUserName・onClose・saveData・setExecutionLotId
// 出力: 描いた窓の画面。確定でロットの担当・エリアを saveData で保存し作業画面を開く
// 呼ぶ人: src/App.jsx(検査リスト(InspectionListView))
// 触る外の物: saveData 経由でロットの保存(窓自体は直接触らない)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { settleOrQueued } from '../../offline/offlineBadge.js';
import { useState, useMemo } from 'react';
import { User, Ban, MapPin, Play } from 'lucide-react';
import { activeWorkersOf } from '../../domain/workerPause.js';
import { toDateShort } from '../../domain/reportText.js';
import { fmtDue } from '../../domain/dueFormat.js';

// 検査リストからロットを選択 → 担当者/エリア指定 → 作業開始 の多段フロー
// - 使用者選択 = 特定の作業者 (管理者/フリー以外): 「自分で作業しますか?」確認 → 自分に割当 → エリア選択 → 作業開始確認
// - 管理者/フリー: 「どの担当者?」選択 → 「エリアも指定?」(任意) → 作業開始確認
const LotAssignmentModal = ({ lot, workers, mapZones, currentUserName, onClose, saveData, setExecutionLotId }) => {
  const isWorkerMode = currentUserName && !['フリー', '管理者', ''].includes(currentUserName);
  const myWorker = useMemo(() => (workers || []).find(w => w.name === currentUserName), [workers, currentUserName]);

  // フロー: 'confirm-self' | 'pick-worker' | 'pick-zone' | 'confirm-start'
  const initialStep = isWorkerMode && myWorker ? 'confirm-self' : 'pick-worker';
  const [step, setStep] = useState(initialStep);
  const [selectedWorker, setSelectedWorker] = useState(myWorker || (lot?.workerId ? (workers || []).find(w => w.id === lot.workerId) : null));
  const [selectedZone, setSelectedZone] = useState(lot?.mapZoneId ? (mapZones || []).find(z => z.id === lot.mapZoneId) : null);
  const [busy, setBusy] = useState(false); // 二重クリック・遷移中の白画面防止

  // lot や mapZones が一時的に undefined になっても落ちないようガード
  if (!lot) return null;
  const safeMapZones = Array.isArray(mapZones) ? mapZones : [];
  // 🛌「どの担当者に作業させますか？」= これから割り当てる先。休止中の人は出さない。
  //   ⚠ここは名前の逆引きではないので、休止中を外しても過去の記録の名前は1文字も変わらない。
  const safeWorkers = activeWorkersOf(Array.isArray(workers) ? workers : []);

  const personalZones = safeMapZones.filter(z => !z.isPersonal || z.name === selectedWorker?.name).concat(
    safeMapZones.filter(z => z.isPersonal && z.name !== selectedWorker?.name)
  );
  // 重複排除
  const sortedZones = Array.from(new Map(personalZones.map(z => [z.id, z])).values());

  // 保存して次ステップへ。エラー時は alert を出して途中で抜けるため、
  // 呼び出し側で `await saveAndContinue(...); setStep(...);` と書くと
  // 保存失敗時にも遷移してしまう不具合があった (画面が白くなる原因の 1 つ)。
  // → 返り値で成功/失敗を返す形に修正。
  const saveAndContinue = async (updateData) => {
    if (busy) return false;
    setBusy(true);
    try {
      await settleOrQueued(saveData('lots', lot.id, updateData));   // 📴 切れている間は待ち行列に入れば先へ(担当・場所の窓を固めない)
      return true;
    } catch (e) {
      alert('保存失敗: ' + (e.message || e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleStartWork = () => {
    setExecutionLotId(lot.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[200] bg-black/50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
        {/* ヘッダー: ロット情報 */}
        <div className="border-b pb-3 mb-4">
          <div className="text-xs text-slate-500 font-bold">作業対象</div>
          <div className="text-xl font-bold text-slate-800">{lot.model} <span className="text-base font-normal text-slate-500">({lot.orderNo})</span></div>
          <div className="text-xs text-slate-500">{lot.quantity}台 / 入荷: {lot.entryAt ? toDateShort(lot.entryAt) : '-'} / 納期: {fmtDue(lot.dueDate) || '-'}</div>
        </div>

        {/* Step 1a: 担当者本人モード - 自分で作業確認 */}
        {step === 'confirm-self' && (
          <>
            <h3 className="text-lg font-bold mb-2">作業確認</h3>
            <p className="text-slate-700 mb-4">
              <span className="text-blue-600 font-bold">{currentUserName}</span> さんで作業しますか？
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={onClose} className="px-4 py-2 border rounded font-bold text-slate-600 hover:bg-slate-50">キャンセル</button>
              <button onClick={() => setStep('pick-worker')} className="px-4 py-2 bg-slate-200 text-slate-700 rounded font-bold hover:bg-slate-300" title="別の作業者を選ぶ">いいえ・別の人</button>
              <button disabled={busy || !myWorker} onClick={async () => {
                if (!myWorker) return;
                // 担当者割当時は location を 'planned' に正規化 (zone ID が入った旧データも修正)
                // ただし 'completed' なら触らない
                const newLocation = lot.location === 'completed' ? 'completed' : 'planned';
                const ok = await saveAndContinue({ workerId: myWorker.id, location: newLocation });
                if (ok) setStep('pick-zone');
              }} className="px-6 py-2 bg-emerald-600 disabled:bg-slate-300 text-white rounded font-bold shadow hover:bg-emerald-700">{busy ? '保存中…' : 'はい・進む'}</button>
            </div>
          </>
        )}

        {/* Step 1b: 担当者選択 (管理者・フリー or「別の人」選択時) */}
        {step === 'pick-worker' && (
          <>
            <h3 className="text-lg font-bold mb-2">どの担当者に作業させますか？</h3>
            <div className="grid grid-cols-2 gap-2 mb-4 max-h-72 overflow-y-auto">
              {safeWorkers.map(w => (
                <button key={w.id} type="button"
                  onClick={() => setSelectedWorker(w)}
                  className={`p-3 rounded-lg border-2 text-left font-bold transition-all ${selectedWorker?.id === w.id ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-200' : 'border-slate-200 hover:border-blue-300 bg-white'}`}>
                  <div className="flex items-center gap-2"><User className="w-4 h-4"/> {w.name}</div>
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={onClose} className="px-4 py-2 border rounded font-bold text-slate-600 hover:bg-slate-50">キャンセル</button>
              <button onClick={async () => {
                if (!selectedWorker) return;
                // 担当者割当時は location を 'planned' に正規化 (zone ID が入った旧データも修正)
                const newLocation = lot.location === 'completed' ? 'completed' : 'planned';
                const ok = await saveAndContinue({ workerId: selectedWorker.id, location: newLocation });
                if (ok) setStep('pick-zone');
              }} disabled={busy || !selectedWorker} className="px-6 py-2 bg-emerald-600 disabled:bg-slate-300 text-white rounded font-bold shadow hover:bg-emerald-700">{busy ? '保存中…' : '次へ'}</button>
            </div>
          </>
        )}

        {/* Step 2: エリア選択 */}
        {step === 'pick-zone' && (
          <>
            <h3 className="text-lg font-bold mb-2">どのエリアに移動しますか？</h3>
            <p className="text-xs text-slate-500 mb-2">「指定しない」を選ぶと、現在の場所のまま作業開始できます</p>
            <div className="grid grid-cols-2 gap-2 mb-4 max-h-72 overflow-y-auto">
              <button type="button" onClick={() => setSelectedZone(null)}
                className={`p-3 rounded-lg border-2 text-left font-bold transition-all ${selectedZone === null ? 'border-slate-500 bg-slate-50 ring-2 ring-slate-200' : 'border-slate-200 hover:border-slate-300 bg-white'}`}>
                <div className="flex items-center gap-2"><Ban className="w-4 h-4 text-slate-500"/> 指定しない</div>
              </button>
              {sortedZones.map(z => (
                <button key={z.id} type="button"
                  onClick={() => setSelectedZone(z)}
                  className={`p-3 rounded-lg border-2 text-left font-bold transition-all ${selectedZone?.id === z.id ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-200' : 'border-slate-200 hover:border-blue-300 bg-white'}`}>
                  <div className="flex items-center gap-2"><MapPin className="w-4 h-4"/> {z.name}{z.isPersonal && z.name === selectedWorker?.name && <span className="text-xs bg-blue-100 text-blue-700 px-1.5 rounded">担当エリア</span>}</div>
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setStep(initialStep)} className="px-4 py-2 border rounded font-bold text-slate-600 hover:bg-slate-50">戻る</button>
              <button disabled={busy} onClick={async () => {
                if (selectedZone) {
                  // location は 'planned' を維持 (作業予定リストに残るように)。zone は mapZoneId で管理。
                  // ※ 完了済みロットを再開する場合は location='completed' を保持
                  const newLocation = lot?.location === 'completed' ? 'completed' : 'planned';
                  const ok = await saveAndContinue({ mapZoneId: selectedZone.id, location: newLocation });
                  if (!ok) return;
                }
                setStep('confirm-start');
              }} className="px-6 py-2 bg-emerald-600 disabled:bg-slate-300 text-white rounded font-bold shadow hover:bg-emerald-700">{busy ? '保存中…' : '次へ'}</button>
            </div>
          </>
        )}

        {/* Step 3: 作業開始確認 */}
        {step === 'confirm-start' && (
          <>
            <h3 className="text-lg font-bold mb-2">そのまま作業を開始しますか？</h3>
            <div className="bg-slate-50 rounded p-3 mb-4 text-sm space-y-1">
              <div><span className="text-slate-500 font-bold w-16 inline-block">担当:</span> <span className="font-bold">{selectedWorker?.name || '未指定'}</span></div>
              <div><span className="text-slate-500 font-bold w-16 inline-block">エリア:</span> <span className="font-bold">{selectedZone?.name || '指定なし (現在の場所のまま)'}</span></div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setStep('pick-zone')} className="px-4 py-2 border rounded font-bold text-slate-600 hover:bg-slate-50">戻る</button>
              <button onClick={onClose} className="px-4 py-2 bg-slate-200 text-slate-700 rounded font-bold hover:bg-slate-300" title="作業は後で開始">割当だけ・閉じる</button>
              <button onClick={handleStartWork} className="px-6 py-2 bg-blue-600 text-white rounded font-bold shadow hover:bg-blue-700 flex items-center gap-2"><Play className="w-4 h-4"/>作業開始</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export { LotAssignmentModal };
