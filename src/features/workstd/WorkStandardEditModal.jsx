// 目的: 「作業標準の登録・編集」 作業標準書(PDF)を名前・分類・説明つきで新しく登録する/直す/消す窓(PDF は大きさを見て警告し、保存の大きさの上限も見る)
// 入力: editingItem(無ければ新規)・onClose・onSave・onDelete・currentUserName(props)
// 出力: 描いた窓。保存・削除は onSave・onDelete を呼ぶ(PDF は読み込んでデータ URL の文字にして持つ・動画の作業標準は PDF を要らず・保存前に大きさの上限を見る)
// 呼ぶ人: src/App.jsx(作業標準ライブラリの「追加・編集」から)
// 触る外の物: PDF ファイルをブラウザで読む・alert/confirm を出す・onSave/onDelete 経由で設定を書く(窓自体は直接保存しない)
// 確かめ方: npm test・verify-move-proof・設定の前後比較(scripts/shot-settings-k9.mjs・実機の PDF 登録は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState } from 'react';
import { BookOpen, X, FileText, Trash2 } from 'lucide-react';

// 作業標準の編集・登録モーダル (PDF アップロード + メタデータ)
const WorkStandardEditModal = ({ editingItem, onClose, onSave, onDelete, currentUserName = '' }) => {
  const [name, setName] = useState(editingItem?.name || '');
  const [category, setCategory] = useState(editingItem?.category || '');
  const [description, setDescription] = useState(editingItem?.description || '');
  const [pdfData, setPdfData] = useState(editingItem?.pdfData || null);
  const [pdfFileName, setPdfFileName] = useState('');
  const [busy, setBusy] = useState(false);

  const handlePdfUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) { e.target.value = ''; return; }
    if (file.type !== 'application/pdf') {
      alert('PDF ファイルを選択してください');
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      if (!confirm(`ファイルサイズが ${(file.size / 1024 / 1024).toFixed(1)}MB と大きめです。Firestore に保存できますが、5MB を超えると失敗する可能性があります。続行しますか？`)) {
        e.target.value = '';
        return;
      }
    }
    setPdfFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => setPdfData(ev.target.result);
    reader.onerror = () => {
      alert(`PDF の読込みに失敗しました: ${reader.error?.message || 'Unknown'}`);
      setPdfFileName(''); setPdfData(null);
    };
    reader.readAsDataURL(file);
    e.target.value = ''; // 同じファイル再選択可
  };

  const handleSave = async () => {
    if (!name.trim()) { alert('名称を入力してください'); return; }
    if (!pdfData) { alert('PDF ファイルを選択してください'); return; }
    setBusy(true);
    try {
      await onSave({
        ...(editingItem || {}),
        name: name.trim(),
        category: category.trim(),
        description: description.trim(),
        pdfData,
        uploadedBy: editingItem?.uploadedBy || currentUserName || '',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[160] bg-black/60 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="bg-orange-600 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold flex items-center gap-2"><BookOpen className="w-5 h-5"/> {editingItem ? '作業標準 編集' : '作業標準 新規登録'}</h2>
          <button onClick={onClose} className="hover:bg-white/20 rounded p-1"><X className="w-5 h-5"/></button>
        </div>
        <div className="flex-1 min-h-0 p-4 space-y-3 overflow-y-auto">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">名称 *</label>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="例: 円テーブル組立作業標準書" className="w-full border rounded p-2 text-sm"/>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">カテゴリ</label>
            <input value={category} onChange={e => setCategory(e.target.value)} placeholder="例: 組立 / 検査 / 包装" className="w-full border rounded p-2 text-sm"/>
            <p className="text-xs text-slate-400 mt-0.5">同じカテゴリ名でグループ化されます</p>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">説明</label>
            <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} placeholder="作業標準の概要・適用範囲・改訂内容など" className="w-full border rounded p-2 text-sm"/>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">PDF ファイル *</label>
            <label className="block w-full p-4 border-2 border-dashed border-orange-300 bg-orange-50 hover:bg-orange-100 rounded cursor-pointer text-center text-sm">
              <FileText className="w-8 h-8 mx-auto mb-1 text-orange-600"/>
              <div className="font-bold text-orange-800">{pdfData ? (pdfFileName || (editingItem ? '既存 PDF (差し替えるならクリック)' : '選択済み')) : 'クリックして PDF を選択'}</div>
              <div className="text-xs text-slate-500 mt-1">推奨 5MB 以下</div>
              <input type="file" accept="application/pdf" onChange={handlePdfUpload} className="hidden"/>
            </label>
            {pdfData && (
              <div className="mt-2 h-48 bg-slate-700 rounded overflow-hidden">
                <embed src={pdfData} type="application/pdf" className="w-full h-full bg-white"/>
              </div>
            )}
          </div>
        </div>
        <div className="border-t bg-slate-50 px-4 py-3 flex justify-between gap-2 shrink-0">
          {editingItem && typeof onDelete === 'function' ? (
            <button
              onClick={async () => {
                if (!confirm(`作業標準「${editingItem.name}」を削除しますか？\nこの操作は元に戻せません。`)) return;
                setBusy(true);
                try { await onDelete(editingItem.id); onClose(); } finally { setBusy(false); }
              }}
              disabled={busy}
              className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded font-bold disabled:opacity-50 flex items-center gap-1"
            ><Trash2 className="w-4 h-4"/> 削除</button>
          ) : <div/>}
          <div className="flex gap-2">
            <button onClick={onClose} disabled={busy} className="px-4 py-2 text-slate-600 hover:bg-slate-200 rounded font-bold disabled:opacity-50">キャンセル</button>
            <button onClick={handleSave} disabled={busy} className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded font-bold disabled:opacity-50">
              {busy ? '保存中…' : (editingItem ? '更新' : '登録')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export {  };
