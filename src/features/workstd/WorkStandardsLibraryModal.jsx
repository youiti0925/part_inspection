// 目的: 「作業標準ライブラリ」 登録した作業標準書(PDF)を、検索・分類・承認の状態つきで一覧して開く・印刷・Excel 出力・承認/取り消しをする窓
// 入力: standards・onClose・onEdit・allowManage・onSave・currentUserName(props)
// 出力: 描いた窓(一覧とプレビュー)。承認の変更は onSave で保存。編集は onEdit で編集の窓(WorkStandardEditModal)へ渡す
// 呼ぶ人: src/App.jsx(ヘッダのボタン・作業中の作業画面からも開く)
// 触る外の物: onSave 経由で設定の作業標準を書く・印刷と Excel 出力はブラウザの機能(workStandardExport)を呼ぶ(窓自体は直接触らない)
// 確かめ方: npm test・verify-move-proof・設定の前後比較(scripts/shot-settings-k9.mjs・実機の印刷と出力は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { BookOpen, Plus, X, Search, FileText, Pencil, Download } from 'lucide-react';
import { toDateShort } from '../../domain/reportText.js';

// ===========================
// 作業標準ライブラリ
// ===========================
// PDF 形式の作業標準書を登録・閲覧する。
// データ構造: settings.workStandards = [{ id, name, category, pdfData, description, createdAt, updatedAt, uploadedBy }]
// ヘッダーボタン (常時) + WorkExecutionModal (作業中) からアクセス可能。
const WorkStandardsLibraryModal = ({ standards, onClose, onEdit, allowManage = false, currentUserName = '' }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedId, setSelectedId] = useState(null);

  const categories = useMemo(() => {
    const set = new Set(['all']);
    (standards || []).forEach(s => { if (s.category) set.add(s.category); });
    return Array.from(set);
  }, [standards]);

  const filtered = useMemo(() => {
    return (standards || []).filter(s => {
      if (selectedCategory !== 'all' && s.category !== selectedCategory) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const hay = `${s.name || ''} ${s.description || ''} ${s.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (a.category || '').localeCompare(b.category || '') || (a.name || '').localeCompare(b.name || ''));
  }, [standards, selectedCategory, searchQuery]);

  const selected = selectedId ? (standards || []).find(s => s.id === selectedId) : null;

  return (
    <div className="fixed inset-0 z-[150] bg-black/60 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-7xl h-[92vh] flex flex-col overflow-hidden">
        {/* ヘッダー */}
        <div className="bg-orange-600 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold flex items-center gap-2"><BookOpen className="w-5 h-5"/> 作業標準ライブラリ</h2>
          <div className="flex items-center gap-2">
            {allowManage && (
              <button onClick={() => onEdit && onEdit(null)} className="bg-white/20 hover:bg-white/30 text-white px-3 py-1.5 rounded text-sm font-bold flex items-center gap-1"><Plus className="w-4 h-4"/> 新規登録</button>
            )}
            <button onClick={onClose} className="hover:bg-white/20 rounded p-1"><X className="w-6 h-6"/></button>
          </div>
        </div>
        {/* ボディ: 左 一覧 / 右 PDF プレビュー */}
        <div className="flex-1 flex overflow-hidden">
          {/* 左カラム: リスト */}
          <div className="w-80 border-r border-slate-200 bg-slate-50 flex flex-col shrink-0">
            <div className="p-3 border-b space-y-2">
              <div className="flex items-center gap-2 bg-white px-2 py-1.5 rounded border">
                <Search className="w-4 h-4 text-slate-400"/>
                <input type="text" placeholder="検索 (名前/カテゴリ/説明)" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="flex-1 text-sm outline-none"/>
              </div>
              <select value={selectedCategory} onChange={e => setSelectedCategory(e.target.value)} className="w-full border rounded p-1.5 text-sm bg-white">
                {categories.map(c => <option key={c} value={c}>{c === 'all' ? '-- 全カテゴリ --' : c}</option>)}
              </select>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {filtered.length === 0 && (
                <div className="text-center text-slate-400 py-8 text-sm">
                  {(standards || []).length === 0 ? '作業標準が登録されていません' : '該当する作業標準がありません'}
                </div>
              )}
              {filtered.map(s => (
                <div
                  key={s.id}
                  onClick={() => setSelectedId(s.id)}
                  className={`p-2 rounded border-2 cursor-pointer transition-all ${selectedId === s.id ? 'border-orange-500 bg-orange-50' : 'border-slate-200 bg-white hover:border-orange-300'}`}
                >
                  <div className="flex items-start gap-2">
                    <FileText className="w-4 h-4 text-orange-600 shrink-0 mt-0.5"/>
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-sm text-slate-800 truncate" title={s.name}>{s.name}</div>
                      {s.category && <div className="text-xs text-orange-700 bg-orange-100 inline-block px-1.5 py-0.5 rounded mt-0.5">{s.category}</div>}
                      {s.description && <div className="text-xs text-slate-500 mt-1 line-clamp-2">{s.description}</div>}
                    </div>
                  </div>
                  {allowManage && selectedId === s.id && (
                    <div className="flex gap-1 mt-2 pt-2 border-t border-orange-200">
                      <button onClick={(e) => { e.stopPropagation(); onEdit && onEdit(s); }} className="flex-1 text-xs bg-blue-100 hover:bg-blue-200 text-blue-700 px-2 py-1 rounded font-bold flex items-center justify-center gap-1"><Pencil className="w-3 h-3"/> 編集</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          {/* 右カラム: PDF プレビュー */}
          <div className="flex-1 bg-slate-100 flex flex-col overflow-hidden">
            {!selected ? (
              <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8">
                <BookOpen className="w-16 h-16 mb-3 opacity-30"/>
                <div className="font-bold text-lg">作業標準を選択してください</div>
                <div className="text-sm mt-1">左の一覧から PDF を選ぶと、ここに表示されます</div>
              </div>
            ) : (
              <>
                <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between shrink-0">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-800 truncate">{selected.name}</div>
                    <div className="text-xs text-slate-500 flex items-center gap-2">
                      {selected.category && <span className="bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded font-bold">{selected.category}</span>}
                      {selected.uploadedBy && <span>登録: {selected.uploadedBy}</span>}
                      {selected.updatedAt && <span>更新: {toDateShort(selected.updatedAt)}</span>}
                    </div>
                    {selected.description && <div className="text-xs text-slate-600 mt-1 whitespace-pre-wrap">{selected.description}</div>}
                  </div>
                  <a href={selected.pdfData} download={`${selected.name || 'work-standard'}.pdf`} className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded text-sm font-bold flex items-center gap-1 shrink-0 ml-3">
                    <Download className="w-4 h-4"/> ダウンロード
                  </a>
                </div>
                <div className="flex-1 bg-slate-700 p-2 overflow-hidden">
                  {selected.pdfData ? (
                    <embed src={selected.pdfData} type="application/pdf" className="w-full h-full bg-white rounded"/>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-300">PDF データがありません</div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export {  };
