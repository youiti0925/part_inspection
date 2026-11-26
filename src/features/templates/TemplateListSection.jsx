// 目的: 「マスタ設定 → 検査テンプレートの一覧」 テンプレートの検索・絞り込み・並び替えと、Excel の取り込み・書き出し・バックアップの入口を置く一覧の部分
// 入力: props(templates・lots・settings・setEditingTemplate・deleteData・各取り込み/書き出し/バックアップの関数と input の ref・onOpenStrictManager)
// 出力: 画面(テンプレートのカード一覧と操作ボタン)。編集・削除・取り込みは渡された関数が行う
// 呼ぶ人: src/App.jsx の TemplatesView(マスタ設定のテンプレート管理)
// 触る外の物: 端末のファイル選択(渡された ref の input)・削除は渡された deleteData に任せる
// 確かめ方: npm test・verify-move-proof・エミュレータのマスタ設定(scripts/shot-parts-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useMemo } from 'react';
import { ClipboardList, FileSpreadsheet, FileUp, DownloadCloud, RefreshCw, Search, X, ArrowUpDown, Filter, Copy, Pencil, Trash2 } from 'lucide-react';
import { generateId } from '../../domain/generateId.js';

// テンプレート管理: 検索 / フィルタ / 並び替えサポート
// ⚠⚠ 2026-08-05 クラッシュ修正: 中で setShowStrictManager を呼んでいたが受け取っていなかった(製品検査と同じ)。
const TemplateListSection = ({ templates, lots = [], settings, setEditingTemplate, deleteData, handleExcelImport, handleExcelDownload, handleBackupExport, handleBackupImport, excelInputRef, backupInputRef, onOpenStrictManager = null, handleAllTemplatesDownload = null, handleAllTemplatesImport = null, allTplInputRef = null }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState('name_asc'); // name_asc | name_desc | steps_desc | steps_asc | recent | usage_desc
  // フィルタ (multi-select)
  const [filterFeatures, setFilterFeatures] = useState([]); // ['measurement','checklist','image','pdf']
  const [showFilters, setShowFilters] = useState(false);

  // テンプレートID別の使用ロット数を集計 (履歴含む)
  const usageMap = useMemo(() => {
    const map = {};
    (lots || []).forEach(l => { if (l.templateId) map[l.templateId] = (map[l.templateId] || 0) + 1; });
    return map;
  }, [lots]);

  // テンプレートの特徴 (どの種類の工程を持つか)
  const featureMap = useMemo(() => {
    const map = {};
    templates.forEach(t => {
      const features = new Set();
      (t.steps || []).forEach(s => {
        if (s.type === 'measurement' && s.measurementConfig) features.add('measurement');
        if (Array.isArray(s.checklistItems) && s.checklistItems.length > 0) features.add('checklist');
        if (s.images && s.images.length > 0) features.add('image');
        if (s.pdfData) features.add('pdf');
        if (s.type === 'important') features.add('important');
        if (s.type === 'danger') features.add('danger');
      });
      map[t.id] = features;
    });
    return map;
  }, [templates]);

  const toggleFilter = (key) => {
    setFilterFeatures(prev => prev.includes(key) ? prev.filter(f => f !== key) : [...prev, key]);
  };

  const filteredTemplates = useMemo(() => {
    let list = [...templates];
    // 検索 (テンプレ名 + 工程タイトルにヒット)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(t => {
        if ((t.name || '').toLowerCase().includes(q)) return true;
        return (t.steps || []).some(s => (s.title || '').toLowerCase().includes(q));
      });
    }
    // フィルタ (AND: 選択された全特徴を持つ)
    if (filterFeatures.length > 0) {
      list = list.filter(t => {
        const features = featureMap[t.id] || new Set();
        return filterFeatures.every(f => features.has(f));
      });
    }
    // 並び替え
    list.sort((a, b) => {
      const collator = new Intl.Collator('ja');
      if (sortOrder === 'name_asc') return collator.compare(a.name || '', b.name || '');
      if (sortOrder === 'name_desc') return collator.compare(b.name || '', a.name || '');
      if (sortOrder === 'steps_desc') return (b.steps?.length || 0) - (a.steps?.length || 0);
      if (sortOrder === 'steps_asc') return (a.steps?.length || 0) - (b.steps?.length || 0);
      if (sortOrder === 'recent') return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
      if (sortOrder === 'usage_desc') return (usageMap[b.id] || 0) - (usageMap[a.id] || 0);
      return 0;
    });
    return list;
  }, [templates, searchQuery, sortOrder, filterFeatures, featureMap, usageMap]);

  const FEATURE_LABELS = {
    measurement: { label: '測定あり', color: 'bg-teal-100 text-teal-700 border-teal-300', icon: '📏' },
    checklist:   { label: 'チェックあり', color: 'bg-purple-100 text-purple-700 border-purple-300', icon: '☑' },
    image:       { label: '画像あり', color: 'bg-blue-100 text-blue-700 border-blue-300', icon: '🖼' },
    pdf:         { label: 'PDFあり', color: 'bg-orange-100 text-orange-700 border-orange-300', icon: '📄' },
    important:   { label: '重要工程', color: 'bg-amber-100 text-amber-700 border-amber-300', icon: '⚠' },
    danger:      { label: '危険工程', color: 'bg-rose-100 text-rose-700 border-rose-300', icon: '🔴' },
  };

  return (
    <div className="p-3 max-w-5xl mx-auto space-y-2 h-full overflow-y-auto">
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-3">
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-bold text-base flex items-center gap-2"><ClipboardList className="w-5 h-5" /> 工程テンプレート管理</h3>
          <div className="flex gap-2">
            {handleAllTemplatesDownload && (<>
              <button onClick={handleAllTemplatesDownload} className="text-xs flex items-center gap-1 bg-indigo-600 text-white px-3 py-2 rounded border border-indigo-700 hover:bg-indigo-700 font-bold"><FileSpreadsheet className="w-4 h-4"/> 全テンプレExcel</button>
              <label className="text-xs flex items-center gap-1 cursor-pointer bg-indigo-50 text-indigo-700 px-3 py-2 rounded border border-indigo-200 hover:bg-indigo-100 font-bold"><FileUp className="w-4 h-4"/> まとめて取込<input type="file" ref={allTplInputRef} accept=".xlsx" onChange={handleAllTemplatesImport} className="hidden"/></label>
            </>)}
            <label className="text-xs flex items-center gap-1 cursor-pointer bg-green-50 text-green-700 px-3 py-2 rounded border border-green-200 hover:bg-green-100"><FileUp className="w-4 h-4"/> Excel取込<input type="file" ref={excelInputRef} accept=".xlsx" onChange={handleExcelImport} className="hidden"/></label>
            <button onClick={handleBackupExport} className="text-xs flex items-center gap-1 bg-slate-100 text-slate-600 px-3 py-2 rounded border hover:bg-slate-200"><DownloadCloud className="w-4 h-4"/> バックアップ</button>
            <label className="text-xs flex items-center gap-1 cursor-pointer bg-slate-100 text-slate-600 px-3 py-2 rounded border hover:bg-slate-200"><RefreshCw className="w-4 h-4"/> 復元<input type="file" ref={backupInputRef} accept=".json" onChange={handleBackupImport} className="hidden"/></label>
          </div>
        </div>

        {/* 検索 + 並び替え + フィルタトグル */}
        <div className="flex flex-wrap gap-2 mb-3 items-center">
          <div className="flex items-center gap-1.5 bg-white border rounded-lg px-2 py-1.5 shadow-sm flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 shrink-0"/>
            <input
              type="text"
              placeholder="テンプレ名 / 工程名で検索..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 text-sm outline-none font-medium text-slate-700"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="text-slate-400 hover:text-slate-600"><X className="w-3.5 h-3.5"/></button>
            )}
          </div>
          <div className="flex items-center gap-2 text-sm font-bold text-slate-600">
            <ArrowUpDown className="w-4 h-4"/> 並び:
            <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="border rounded px-2 py-1.5 bg-slate-50 text-slate-800 text-xs">
              <option value="name_asc">名前 (昇順 A→Z)</option>
              <option value="name_desc">名前 (降順 Z→A)</option>
              <option value="steps_desc">工程数 (多い順)</option>
              <option value="steps_asc">工程数 (少ない順)</option>
              <option value="usage_desc">使用ロット数 (多い順)</option>
              <option value="recent">最近更新順</option>
            </select>
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`relative px-3 py-1.5 text-xs font-bold rounded-lg border shadow-sm flex items-center gap-1.5 ${showFilters || filterFeatures.length > 0 ? 'border-indigo-400 text-indigo-700 bg-indigo-50' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
          >
            <Filter className="w-3.5 h-3.5"/> フィルタ
            {filterFeatures.length > 0 && (
              <span className="bg-indigo-600 text-white text-xs font-black px-1.5 py-0.5 rounded-full min-w-[18px] text-center">{filterFeatures.length}</span>
            )}
          </button>
        </div>

        {/* フィルタパネル */}
        {showFilters && (
          <div className="bg-indigo-50/50 border border-indigo-200 rounded-lg p-3 mb-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-indigo-700">含まれる要素で絞り込み (複数選択可・AND)</span>
              {filterFeatures.length > 0 && (
                <button onClick={() => setFilterFeatures([])} className="text-xs text-rose-600 hover:bg-rose-50 px-2 py-0.5 rounded font-bold border border-rose-200">✕ クリア</button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(FEATURE_LABELS).map(([key, info]) => {
                const active = filterFeatures.includes(key);
                const count = templates.filter(t => (featureMap[t.id] || new Set()).has(key)).length;
                return (
                  <button
                    key={key}
                    onClick={() => toggleFilter(key)}
                    className={`text-xs px-2.5 py-1 rounded-full border-2 font-bold transition-colors inline-flex items-center gap-1 ${active ? info.color.replace('100', '500').replace('text-', 'text-white border-').replace('700', '600') : `${info.color} hover:opacity-80`}`}
                    style={active ? { backgroundColor: '#4f46e5', color: 'white', borderColor: '#4338ca' } : {}}
                  >
                    <span>{info.icon}</span>{info.label}
                    <span className={`text-xs px-1 rounded ${active ? 'bg-white/30' : 'bg-white/60'}`}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 件数表示 */}
        <div className="text-xs text-slate-500 mb-2">
          表示: <span className="font-bold text-slate-700">{filteredTemplates.length}</span> 件
          {(searchQuery || filterFeatures.length > 0) && <span className="ml-2">/ 全 {templates.length} 件</span>}
        </div>

        <button onClick={() => setEditingTemplate({ id: '', name: '', steps: [] })} className="w-full py-3 border-2 border-dashed border-slate-300 rounded-lg text-slate-500 hover:border-blue-500 font-bold mb-4">+ 新規テンプレート作成</button>

        <div className="space-y-3">
          {filteredTemplates.length === 0 ? (
            <div className="text-center text-slate-400 py-12">
              <Search className="w-12 h-12 mx-auto mb-2 opacity-30"/>
              <p>該当するテンプレートがありません</p>
              {(searchQuery || filterFeatures.length > 0) && (
                <button onClick={() => { setSearchQuery(''); setFilterFeatures([]); }} className="mt-2 text-xs text-blue-600 hover:underline">検索・フィルタをクリア</button>
              )}
            </div>
          ) : filteredTemplates.map(t => {
            const usage = usageMap[t.id] || 0;
            const features = featureMap[t.id] || new Set();
            return (
              <div key={t.id} className="border rounded-lg p-4 flex justify-between items-center group hover:border-blue-300 transition-colors cursor-pointer" onClick={() => setEditingTemplate(t)}>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-slate-800 group-hover:text-blue-600 truncate">{t.name}</div>
                  <div className="text-xs text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
                    <span>全 {t.steps?.length || 0} 工程</span>
                    {usage > 0 && <span className="text-blue-600 font-bold">・使用ロット {usage}件</span>}
                    {Array.from(features).map(f => {
                      const info = FEATURE_LABELS[f];
                      return info ? (
                        <span key={f} className={`text-xs ${info.color} border rounded px-1.5 py-0.5 font-bold`}>{info.icon} {info.label}</span>
                      ) : null;
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-2">
                  <button onClick={(e) => { e.stopPropagation(); handleExcelDownload(t); }} className="p-2 text-slate-400 hover:text-emerald-600 bg-slate-50 rounded" title="Excel出力"><FileSpreadsheet className="w-4 h-4"/></button>
                  <button onClick={(e) => { e.stopPropagation(); setEditingTemplate({ ...t, id: '', name: t.name + ' (コピー)', steps: t.steps?.map(s => ({...s, id: generateId()})) || [] }); }} className="p-2 text-slate-400 hover:text-blue-600 bg-slate-50 rounded" title="複製"><Copy className="w-4 h-4"/></button>
                  <button onClick={(e) => { e.stopPropagation(); setEditingTemplate(t); }} className="p-2 text-slate-400 hover:text-blue-600 bg-slate-50 rounded" title="編集"><Pencil className="w-4 h-4"/></button>
                  <button onClick={(e) => { e.stopPropagation(); if (confirm(`テンプレ「${t.name}」を削除しますか？`)) deleteData('templates', t.id); }} className="p-2 text-slate-400 hover:text-rose-600 bg-slate-50 rounded" title="削除"><Trash2 className="w-4 h-4"/></button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export { TemplateListSection };
