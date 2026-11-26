// 目的: 「ロット → 検査リスト」 検査リストの画面(グリッド・リスト・指図ごとのまとめ・絞り込み・並び替え・ロットを選んで作業を始める)。883行・1宣言のため割れない丸ごと移動の例外
// 入力: lots・workers・templates・settings・onEditLot・onDeleteLot・setExecutionLotId・currentUserName・saveData・cdByOrder・arrivalByLot・parentTabs(props)
// 出力: 描いた画面。ロットを選ぶと LotAssignmentModal(担当・エリアを決めて作業開始)を開く。保存は saveData
// 呼ぶ人: src/App.jsx(画面切り替えの「検査リスト」)
// 触る外の物: saveData 経由でロットを書く(画面自体は直接触らない)。端末の記憶域・通信は直接触らない
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useMemo } from 'react';
import { Search, ChevronDown, MapPin, ArrowUpDown, X, Filter, LayoutGrid, List, Layers, ClipboardList, Clock, AlertTriangle, Package, Pencil, Trash2, User, Truck as TruckIcon } from 'lucide-react';
import { isTemplateSkippedLot } from '../../domain/templateSkip.js';
import { resolveItemName } from '../../domain/itemMaster.js';
import { dueMsOfLot } from '../../domain/dueDefense.js';
import { LOT_PRIORITY_CHOICES, normalizeLotPriority, priorityLabelOf, priorityFilterStyleOf } from '../../domain/lotPriority.js';
import { Dots as VizDots, Bar as VizBar } from '../../opsim/vizKit.jsx';
import { ArrivalTag } from '../../contact/ContactKit.jsx';
import { arrivalFilterMatches } from '../../domain/contactBoard.js';
import { arrivalForWhen } from '../../domain/arrivalSplits.js';
import { dueMsOf } from '../../domain/dueParts.js';
import { todayStartMsNow, dueVizOf } from '../../domain/dueViz.js';
import { computeLotProgress, checkLotProcessing } from '../../domain/lotProgress.js';
import { toMsAny } from '../../domain/measureWindow.js';
import { getPauseReasonColor } from '../../domain/pauseReasonColor.js';
import { toDateShort } from '../../domain/reportText.js';
import { INITIAL_MAP_ZONES } from '../../domain/settingsDefaultOptions.js';
import { fmtDue } from '../../domain/dueFormat.js';
import { formatWorkElapsed } from '../../domain/workElapsed.js';
import { useLayout } from '../../platform/layoutShared.js';
import { NarrowFold, ArrivalCell } from './listParts.jsx';
import { LotAssignmentModal } from './LotAssignmentModal.jsx';
import { WorkerBadge } from './lotBadges.jsx';
import { OrderGroupCard } from './OrderGroupCard.jsx';

const InspectionListView = ({ lots, workers, templates, settings, onEditLot, onDeleteLot, setExecutionLotId, currentUserName = '', saveData, parentTabs = null, arrivalByLot = {}, arrivalEnabled = false }) => {
  // 🚚 P164 到着予定の絞り込み(製品 38513)。arrivalByLot は工程連絡が ON の時だけ中身が入る(既定 OFF=空)。
  const [arrivalFilter, setArrivalFilter] = useState([]);
  const arrivalOn = Object.keys(arrivalByLot || {}).length > 0;
  const [assignmentLot, setAssignmentLot] = useState(null);
  const [viewMode, setViewMode] = useState('grid');
  // 📦 指図ごとにまとめる(2026-09-06)。押した時だけ。グリッド／リストはそのまま残る。
  const [groupByOrder, setGroupByOrder] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  // 指図 / 品目コード / テンプレ をそれぞれ個別に絞り込む
  const [searchOrderNo, setSearchOrderNo] = useState('');
  const [searchModel, setSearchModel] = useState('');
  const [searchTemplate, setSearchTemplate] = useState('');
  // 司令塔(工場統合管理アプリ)からの深掘りリンク ?q=指図番号 で来たら、指図検索に反映してその指図に絞り込む。
  useEffect(() => { try { const q = new URLSearchParams(window.location.search).get('q'); if (q) setSearchOrderNo(q); } catch (e) { /* noop */ } }, []);
  const [selectedZoneFilter, setSelectedZoneFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('entry_asc');
  const [onlyMine, setOnlyMine] = useState(false);
  // 担当者絞り込み (管理者/代理作業者向け): '' = 全員, 'me' = 自分のみ, workerId = 指定作業者
  const [workerFilter, setWorkerFilter] = useState('');
  // 🖥 狭い画面(1024px以下)かどうか。狭い時だけ絞り込み帯を畳む(NarrowFold)。広い画面は今まで通り。
  // 📱 P108 自分で幅を測るのをやめ、切替1本(useLayout)に揃える。狭い = PC 以外(スマホ・スマホ横)
  const LY = useLayout();
  const narrow = !LY.wide;

  // 詳細フィルタ (multi-select)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [templateFilter, setTemplateFilter] = useState([]);    // テンプレートID配列 (空=全て)
  const [statusFilter, setStatusFilter] = useState([]);        // ['waiting','processing','paused'] etc (空=全て)
  const [priorityFilter, setPriorityFilter] = useState([]);    // 3択 'urgent'/'special'/'normal'(空=全て・旧 'high' は緊急として絞る)
  const [delayFilter, setDelayFilter] = useState([]);          // ['ontime','warning','critical','ahead'] (空=全て)

  const mapZones = settings?.mapZones || INITIAL_MAP_ZONES;
  const myWorkerId = useMemo(() => workers?.find(w => w.name === currentUserName)?.id || null, [workers, currentUserName]);

  const activeLots = useMemo(() => {
    return lots.filter(l => l.status !== 'completed' && l.location !== 'completed');
  }, [lots]);

  // toggle 関数: 配列内の値を追加 / 削除
  const toggleInArray = (arr, val) => arr.includes(val) ? arr.filter(x => x !== val) : [...arr, val];

  const filteredLots = useMemo(() => {
    let result = activeLots;
    if (workerFilter === 'me' && myWorkerId) {
      result = result.filter(l => l.workerId === myWorkerId);
    } else if (workerFilter && workerFilter !== '' && workerFilter !== 'me') {
      result = result.filter(l => l.workerId === workerFilter);
    } else if (onlyMine && myWorkerId) {
      // 旧 onlyMine 互換
      result = result.filter(l => l.workerId === myWorkerId);
    }
    if (selectedZoneFilter !== 'all') {
      result = result.filter(l => l.mapZoneId === selectedZoneFilter);
    }
    // 3つの個別検索 (AND結合): 指図 / 品目コード / テンプレ
    if (searchOrderNo) {
      const q = searchOrderNo.toLowerCase();
      result = result.filter(l => l.orderNo && l.orderNo.toLowerCase().includes(q));
    }
    if (searchModel) {
      const q = searchModel.toLowerCase();
      // 品目コード(model) と 品目テキスト(modelText=品名) の両方にマッチ (番号だけでは分からないため名称でも探せる)
      result = result.filter(l => (l.model && l.model.toLowerCase().includes(q)) || (l.modelText && l.modelText.toLowerCase().includes(q)));
    }
    if (searchTemplate) {
      const q = searchTemplate.toLowerCase();
      result = result.filter(l => {
        const tplName = (templates?.find(t => t.id === l.templateId)?.name || '').toLowerCase();
        const tplLabel = l.templateId === 'demo' ? '詳細デモ手順' : tplName;
        return tplLabel && tplLabel.includes(q);
      });
    }
    // 旧 searchQuery (互換): 残っていれば 3カラム OR で動く
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(l => {
        const tplName = (templates?.find(t => t.id === l.templateId)?.name || '').toLowerCase();
        const tplLabel = l.templateId === 'demo' ? '詳細デモ手順' : tplName;
        return (
          (l.orderNo && l.orderNo.toLowerCase().includes(q)) ||
          (l.model && l.model.toLowerCase().includes(q)) ||
          (l.modelText && l.modelText.toLowerCase().includes(q)) ||
          (tplLabel && tplLabel.toLowerCase().includes(q))
        );
      });
    }
    // テンプレートフィルタ (1つ以上選択時のみ適用)
    if (templateFilter.length > 0) {
      result = result.filter(l => templateFilter.includes(l.templateId || ''));
    }
    // 状態フィルタ
    if (statusFilter.length > 0) {
      result = result.filter(l => {
        const hasPaused = Object.values(l.tasks || {}).some(t => t.status === 'paused');
        const hasProcessing = checkLotProcessing(l);
        const hasProgress = Object.values(l.tasks || {}).some(t => t.status === 'completed');
        if (statusFilter.includes('paused') && hasPaused) return true;
        if (statusFilter.includes('processing') && hasProcessing && !hasPaused) return true;
        if (statusFilter.includes('progress') && hasProgress && !hasProcessing && !hasPaused) return true;
        if (statusFilter.includes('waiting') && !hasProcessing && !hasPaused && !hasProgress) return true;
        return false;
      });
    }
    // 優先度フィルタ
    if (priorityFilter.length > 0) {
      result = result.filter(l => priorityFilter.includes(normalizeLotPriority(l.priority)));
    }
    // 遅延状況フィルタ
    if (delayFilter.length > 0) {
      result = result.filter(l => {
        const p = computeLotProgress(l);
        const level = p?.delayLevel || 'ontime';
        return delayFilter.includes(level);
      });
    }
    // 🚚 P164 到着予定フィルタ(分納は次に来る便で見る・製品と同じ)
    if (arrivalFilter.length > 0) {
      result = result.filter(l => arrivalFilterMatches(arrivalForWhen((arrivalByLot || {})[l.id]), arrivalFilter));
    }
    return result;
  }, [activeLots, selectedZoneFilter, searchQuery, searchOrderNo, searchModel, searchTemplate, onlyMine, myWorkerId, workerFilter, templateFilter, statusFilter, priorityFilter, delayFilter, arrivalFilter, arrivalByLot, templates]);

  // アクティブな詳細フィルタ数 (バッジ表示用)
  const activeAdvancedCount = templateFilter.length + statusFilter.length + priorityFilter.length + delayFilter.length + arrivalFilter.length;

  const clearAllAdvancedFilters = () => {
    setArrivalFilter([]);
    setTemplateFilter([]);
    setStatusFilter([]);
    setPriorityFilter([]);
    setDelayFilter([]);
  };

  const sortedLots = useMemo(() => {
    return [...filteredLots].sort((a, b) => {
      if (sortOrder === 'entry_asc') return (a.entryAt || 0) - (b.entryAt || 0);
      if (sortOrder === 'entry_desc') return (b.entryAt || 0) - (a.entryAt || 0);
      if (sortOrder === 'due_asc') {
        const aDue = dueMsOf(a.dueDate) ?? Infinity;
        const bDue = dueMsOf(b.dueDate) ?? Infinity;
        return aDue - bDue;
      }
      return 0;
    });
  }, [filteredLots, sortOrder]);

  // 📦 指図ごとのまとまり。並びは sortedLots(絞り込み・並び替え済み)の順。同じ指図の完了ロットも足す。
  const orderGroups = useMemo(() => {
    if (!groupByOrder) return [];
    const keyOf = (l) => String(l.orderNo || '').trim() || `（指図なし）${l.id}`;
    const byNo = new Map();
    sortedLots.forEach((l) => {
      const k = keyOf(l);
      // 🏷 品名(品目テキスト)も持たせる。ロットに入っていなければ品目名簿で補う(2026-09-21)。
      if (!byNo.has(k)) byNo.set(k, { orderNo: k, model: l.model || '', modelText: resolveItemName(l.model, l.modelText, settings?.itemMaster), active: [], done: [] });
      byNo.get(k).active.push(l);
    });
    (lots || []).forEach((l) => {
      if (!l || !(l.status === 'completed' || l.location === 'completed')) return;
      const g = byNo.get(keyOf(l));
      if (g) g.done.push(l);
    });
    byNo.forEach((g) => g.done.sort((a, b) => (toMsAny(b.completedAt) || 0) - (toMsAny(a.completedAt) || 0)));
    return [...byNo.values()];
  }, [groupByOrder, sortedLots, lots, settings?.itemMaster]);

  // 🚨 2026-09-08: 親タブ「検査リスト / 完了履歴」を、この画面の絞り込みの行の **左端** へ合流させて
  //   横帯を1本減らした(本番実測 中身15%・高さ39px の帯)。札の名前・順番・押した時の行き先(setActiveTab)は
  //   1つも変えていない — 並べ方だけ。作り方は App の renderTabGroupButtons 1か所のまま。
  // ⚠ data-fs-reset: この画面は data-fs="tables"(テーブル・リストの文字サイズ 70〜160%)の中。
  //   打ち消さないと 70% で 14px → 9.8px になり 決まり7(文字 12px 以上)を割る。分析画面の合流と同じ扱い。
  // ⚠ 見張り: src/domain/__tests__/ui-density-parts-q1.test.mjs Q1/Q3/Q5
  const parentTabsEl = parentTabs ? <div data-fs-reset="1" className="flex items-center gap-1 shrink-0">{parentTabs}</div> : null;
  return (
    <div data-fs="tables" className="flex flex-col h-full gap-4">
      {/* 🚨 狭い画面(1024px以下)では、下の絞り込みの行は <details> に畳まれる。
          畳んだ中に入れると「完了履歴へ行く道」が閉じている間 押せなくなるので、その時だけ今までどおり行の上に出す。
          広い画面(現場の 1366px)では下の行の左端に入り、帯は1本減る。 */}
      {narrow && parentTabsEl && <div data-band="inspection-tabs-narrow" className="shrink-0 flex items-center gap-1">{parentTabsEl}</div>}
      {/* 📱 P108 見せ方の切替1本(自動→PC→スマホ→自動)。端末ごとに覚える */}
      <div className="shrink-0 flex justify-end"><button type="button" onClick={LY.cycle} data-layout-toggle className={`text-xs font-bold text-slate-600 bg-white border rounded px-2 ${narrow ? 'min-h-[44px]' : 'py-1'}`} title="画面の見せ方を切り替えます（自動 → PC → スマホ → 自動）">🖥/📱 表示: {LY.label}</button></div>
      <NarrowFold
        fold={narrow}
        summary={<>
          <Search className="w-4 h-4 text-slate-400 shrink-0"/>
          <span>絞り込み・並び替え</span>
          {activeAdvancedCount > 0 && (
            <span className="bg-indigo-600 text-white text-xs font-black px-1.5 py-0.5 rounded-full">詳細 {activeAdvancedCount}</span>
          )}
          {(searchOrderNo || searchModel || searchTemplate || selectedZoneFilter !== 'all' || workerFilter) && (
            <span className="bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold px-1.5 py-0.5 rounded-full">絞り込み中</span>
          )}
          <span className="ml-auto text-xs font-normal text-slate-500 shrink-0">該当 {filteredLots.length} / 全 {activeLots.length} 件</span>
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0"/>
        </>}
      >
      <div data-band="inspection-filter" className="flex flex-wrap justify-between items-center bg-white p-2 rounded-lg shadow-sm border border-slate-200 shrink-0 gap-2">
        <div className="flex flex-wrap items-center gap-4">
          {!narrow && parentTabsEl && (<>{parentTabsEl}<div className="h-7 w-px bg-slate-300 shrink-0" /></>)}
          <div className="flex items-center gap-2 text-sm font-bold text-slate-600">
            <MapPin className="w-4 h-4" /> エリア:
            <select value={selectedZoneFilter} onChange={(e) => setSelectedZoneFilter(e.target.value)} className={`border rounded px-2 py-1 bg-slate-50 text-slate-800 max-w-[10rem] md:max-w-[12rem] truncate ${narrow ? 'min-h-[44px]' : ''}`}>
              <option value="all">すべて</option>
              {mapZones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-2 text-sm font-bold text-slate-600">
            <ArrowUpDown className="w-4 h-4" /> 並び替え:
            <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className={`border rounded px-2 py-1 bg-slate-50 text-slate-800 ${narrow ? 'min-h-[44px]' : ''}`}>
              <option value="entry_asc">入荷日時 (早い順)</option>
              <option value="entry_desc">入荷日時 (遅い順)</option>
              <option value="due_asc">納期 (近い順)</option>
            </select>
          </div>
          {/* 検索: 指図 / 品目コード / テンプレ をそれぞれ個別に絞り込む (AND結合) */}
          <div className="flex items-center gap-1.5 ml-2">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            {/* 指図 */}
            <div className={`flex items-center gap-1 bg-white px-2 py-1 rounded-lg border shadow-sm ${searchOrderNo ? 'border-blue-400 ring-1 ring-blue-100' : ''}`}>
              <span className="text-xs font-bold text-slate-400 shrink-0">指図</span>
              <input
                type="text"
                placeholder="番号..."
                value={searchOrderNo}
                onChange={(e) => setSearchOrderNo(e.target.value)}
                className="text-sm outline-none w-20 md:w-28 font-bold text-slate-700"
                list="search-orderno-list"
              />
              {searchOrderNo && (
                <button onClick={() => setSearchOrderNo('')} className="text-slate-400 hover:text-slate-600" title="クリア">
                  <X className="w-3 h-3"/>
                </button>
              )}
            </div>
            {/* 品目コード */}
            <div className={`flex items-center gap-1 bg-white px-2 py-1 rounded-lg border shadow-sm ${searchModel ? 'border-blue-400 ring-1 ring-blue-100' : ''}`}>
              <span className="text-xs font-bold text-slate-400 shrink-0">品目</span>
              <input
                type="text"
                placeholder="コード/品名..."
                value={searchModel}
                onChange={(e) => setSearchModel(e.target.value)}
                className="text-sm outline-none w-20 md:w-28 font-bold text-slate-700"
                list="search-model-list"
              />
              {searchModel && (
                <button onClick={() => setSearchModel('')} className="text-slate-400 hover:text-slate-600" title="クリア">
                  <X className="w-3 h-3"/>
                </button>
              )}
            </div>
            {/* テンプレ */}
            <div className={`flex items-center gap-1 bg-white px-2 py-1 rounded-lg border shadow-sm ${searchTemplate ? 'border-blue-400 ring-1 ring-blue-100' : ''}`}>
              <span className="text-xs font-bold text-slate-400 shrink-0">テンプレ</span>
              <input
                type="text"
                placeholder="名前..."
                value={searchTemplate}
                onChange={(e) => setSearchTemplate(e.target.value)}
                className="text-sm outline-none w-20 md:w-28 font-bold text-slate-700"
                list="search-template-list"
              />
              {searchTemplate && (
                <button onClick={() => setSearchTemplate('')} className="text-slate-400 hover:text-slate-600" title="クリア">
                  <X className="w-3 h-3"/>
                </button>
              )}
            </div>
            {/* 候補 datalist (各入力に対応) */}
            <datalist id="search-orderno-list">
              {Array.from(new Set(activeLots.map(l => l.orderNo).filter(Boolean))).sort().map(v => <option key={v} value={v}/>)}
            </datalist>
            <datalist id="search-model-list">
              {Array.from(new Set(activeLots.map(l => l.model).filter(Boolean))).sort().map(v => <option key={v} value={v}/>)}
            </datalist>
            <datalist id="search-template-list">
              {Array.from(new Set([{id:'demo',name:'詳細デモ手順 (4工程)'}, ...(templates || [])].map(t => t.name).filter(Boolean))).sort().map(v => <option key={v} value={v}/>)}
            </datalist>
          </div>
          {/* 担当者絞り込み: 自分のみ / 全員 / 指定作業者 を選択可能 (管理者・代理作業向け) */}
          <select value={workerFilter || (onlyMine ? 'me' : '')} onChange={(e) => { setWorkerFilter(e.target.value); setOnlyMine(e.target.value === 'me'); }} className={`bg-white border rounded-lg px-2 py-1.5 text-sm font-bold text-slate-700 shadow-sm ${narrow ? 'min-h-[44px]' : ''}`}>
            <option value="">担当: 全員</option>
            {myWorkerId && <option value="me">自分のみ ({currentUserName})</option>}
            <optgroup label="作業者で絞り込み">
              {workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </optgroup>
          </select>
          {/* 詳細フィルタ toggle */}
          <button
            onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
            className={`relative bg-white border rounded-lg px-3 py-1.5 text-sm font-bold shadow-sm flex items-center gap-1.5 ${showAdvancedFilters || activeAdvancedCount > 0 ? 'border-indigo-400 text-indigo-700 bg-indigo-50' : 'text-slate-700 hover:bg-slate-50'}`}
            title="テンプレート・状態・優先度・遅延状況などの詳細フィルタ"
          >
            <Filter className="w-4 h-4"/> 詳細フィルタ
            {activeAdvancedCount > 0 && (
              <span className="bg-indigo-600 text-white text-xs font-black px-1.5 py-0.5 rounded-full min-w-[18px] text-center">{activeAdvancedCount}</span>
            )}
          </button>
        </div>
        <div className="flex bg-slate-100 rounded p-1">
          <button onClick={() => setViewMode('grid')} className={`p-1.5 rounded ${viewMode === 'grid' ? 'bg-white shadow text-blue-600' : 'text-slate-400 hover:text-slate-600'}`} title="グリッド表示"><LayoutGrid className="w-5 h-5" /></button>
          <button onClick={() => setViewMode('list')} className={`p-1.5 rounded ${viewMode === 'list' ? 'bg-white shadow text-blue-600' : 'text-slate-400 hover:text-slate-600'}`} title="リスト表示"><List className="w-5 h-5" /></button>
          {/* 📦 指図ごとにまとめる(2026-09-06)。同じ指図のテンプレ違いを1枚に。 */}
          <button onClick={() => setGroupByOrder((v) => !v)} data-list-group-toggle={groupByOrder ? '1' : '0'} aria-pressed={groupByOrder} className={`rounded px-2 py-1.5 text-xs font-bold inline-flex items-center gap-1 ${groupByOrder ? 'bg-indigo-600 shadow text-white' : 'text-slate-400 hover:text-slate-600'}`} title="同じ指図のロット（テンプレ違い）を1枚にまとめて、どのテンプレが在って・入荷と納期・終わったか・誰が今やっているかを見ます"><Layers className="w-5 h-5" /><span>指図ごと</span></button>
        </div>
      </div>
      </NarrowFold>

      {/* 詳細フィルタパネル */}
      {showAdvancedFilters && (
        <div className="bg-white border border-indigo-200 rounded-lg shadow-sm p-3 shrink-0 space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <div className="text-sm font-black text-indigo-700 flex items-center gap-1"><Filter className="w-4 h-4"/> 詳細フィルタ</div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">該当 {filteredLots.length} 件 / 全 {activeLots.length} 件</span>
              {activeAdvancedCount > 0 && (
                <button onClick={clearAllAdvancedFilters} className="text-xs text-rose-600 hover:bg-rose-50 px-2 py-1 rounded font-bold border border-rose-200 flex items-center gap-1">
                  <X className="w-3 h-3"/> 全クリア
                </button>
              )}
            </div>
          </div>

          {/* テンプレート */}
          <div>
            <div className="text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
              <ClipboardList className="w-3 h-3"/> テンプレート (複数選択可)
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setTemplateFilter([])}
                className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${templateFilter.length === 0 ? 'bg-slate-700 text-white border-slate-700' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
              >すべて</button>
              {[{id:'demo',name:'詳細デモ手順 (4工程)'}, ...([...(templates || [])].sort((a, b) => new Intl.Collator('ja').compare(a.name || '', b.name || '')))].map(t => {
                const active = templateFilter.includes(t.id);
                const count = activeLots.filter(l => (l.templateId || '') === t.id).length;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTemplateFilter(toggleInArray(templateFilter, t.id))}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors inline-flex items-center gap-1 ${active ? 'bg-indigo-600 text-white border-indigo-700' : 'bg-white text-slate-600 border-slate-200 hover:bg-indigo-50 hover:border-indigo-300'}`}
                  >
                    {t.name}
                    <span className={`text-xs px-1 rounded ${active ? 'bg-white/20' : 'bg-slate-100 text-slate-500'}`}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 状態 */}
          <div>
            <div className="text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
              <Clock className="w-3 h-3"/> 状態 (複数選択可)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                {key:'waiting', label:'未着手', color:'slate'},
                {key:'progress', label:'進捗あり (待機)', color:'amber'},
                {key:'processing', label:'作業中', color:'blue'},
                {key:'paused', label:'一時停止', color:'orange'},
              ].map(s => {
                const active = statusFilter.includes(s.key);
                return (
                  <button
                    key={s.key}
                    onClick={() => setStatusFilter(toggleInArray(statusFilter, s.key))}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${active ? `bg-${s.color}-600 text-white border-${s.color}-700` : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                    style={active ? { backgroundColor: s.color === 'slate' ? '#475569' : s.color === 'amber' ? '#d97706' : s.color === 'blue' ? '#2563eb' : s.color === 'orange' ? '#ea580c' : '#475569', color: 'white', borderColor: 'transparent' } : {}}
                  >{s.label}</button>
                );
              })}
            </div>
          </div>

          {/* 優先度 */}
          <div>
            <div className="text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3"/> 優先度 (複数選択可)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {/* 🚩 3択(緊急 / 特注 / 通常)。🚨 字と言葉は lotPriority.js から(ここで書き直さない)。旧 'high' は緊急として絞る。 */}
              {[...LOT_PRIORITY_CHOICES].reverse().map((c) => {
                const st = priorityFilterStyleOf(c.key);
                return (
                  <button
                    key={c.key}
                    type="button"
                    data-priority-filter={c.key}
                    onClick={() => setPriorityFilter(toggleInArray(priorityFilter, c.key))}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${priorityFilter.includes(c.key) ? st.on : st.off}`}
                  >{c.label}</button>
                );
              })}
            </div>
          </div>

          {/* 🚚 P164 到着予定 (工程連絡が ON で、相手が「いつ来るか」を教えてくれた分) */}
          {arrivalOn && (
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-500 bg-slate-100 rounded px-2 py-1 shrink-0 flex items-center gap-1"><TruckIcon className="w-3 h-3"/> 到着予定</span>
              {[
                { key: 'has', label: '🚚 到着時間あり', bg: 'bg-teal-600', border: 'border-teal-700' },
                { key: 'today', label: '本日 到着', bg: 'bg-teal-600', border: 'border-teal-700' },
                { key: 'tomorrow', label: '明日 到着', bg: 'bg-sky-600', border: 'border-sky-700' },
                { key: 'later', label: 'あさって以降', bg: 'bg-slate-500', border: 'border-slate-600' },
                { key: 'past', label: '⚠ 予定を過ぎた', bg: 'bg-amber-500', border: 'border-amber-600' },
                { key: 'none', label: '未登録', bg: 'bg-slate-700', border: 'border-slate-700' },
              ].map(a => {
                const active = arrivalFilter.includes(a.key);
                return (
                  <button key={a.key}
                    onClick={() => setArrivalFilter(toggleInArray(arrivalFilter, a.key))}
                    className={`min-h-10 px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${active ? `${a.bg} text-white ${a.border}` : 'bg-white text-slate-600 border-slate-200 hover:bg-teal-50 hover:border-teal-300'}`}
                  >{a.label}</button>
                );
              })}
            </div>
          </div>
          )}

          {/* 遅延状況 */}
          <div>
            <div className="text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">
              <Clock className="w-3 h-3"/> 遅延状況 (複数選択可)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                {key:'critical', label:'⚠ 大幅遅延', bg:'bg-rose-600', border:'border-rose-700'},
                {key:'warning', label:'遅れ気味', bg:'bg-amber-500', border:'border-amber-600'},
                {key:'ontime', label:'予定通り', bg:'bg-blue-600', border:'border-blue-700'},
                {key:'ahead', label:'前倒し', bg:'bg-emerald-600', border:'border-emerald-700'},
              ].map(d => {
                const active = delayFilter.includes(d.key);
                return (
                  <button
                    key={d.key}
                    onClick={() => setDelayFilter(toggleInArray(delayFilter, d.key))}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${active ? `${d.bg} text-white ${d.border}` : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                  >{d.label}</button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* アクティブなフィルタチップ (パネル閉じた時に何が掛かっているかを一目で見えるように) */}
      {!showAdvancedFilters && activeAdvancedCount > 0 && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2 shrink-0 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-indigo-700">適用中:</span>
          {templateFilter.map(tid => {
            const t = tid === 'demo' ? {id:'demo',name:'詳細デモ手順 (4工程)'} : templates.find(x => x.id === tid);
            return (
              <span key={`tpl-${tid}`} className="bg-white border border-indigo-300 text-indigo-700 text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                {t?.name || tid}
                <button onClick={() => setTemplateFilter(templateFilter.filter(x => x !== tid))} className="hover:bg-indigo-100 rounded-full"><X className="w-3 h-3"/></button>
              </span>
            );
          })}
          {statusFilter.map(s => {
            const label = s === 'waiting' ? '未着手' : s === 'progress' ? '進捗あり' : s === 'processing' ? '作業中' : '一時停止';
            return (
              <span key={`st-${s}`} className="bg-white border border-indigo-300 text-indigo-700 text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                {label}
                <button onClick={() => setStatusFilter(statusFilter.filter(x => x !== s))} className="hover:bg-indigo-100 rounded-full"><X className="w-3 h-3"/></button>
              </span>
            );
          })}
          {priorityFilter.map(p => (
            <span key={`pr-${p}`} className="bg-white border border-indigo-300 text-indigo-700 text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
              {priorityLabelOf(p)}
              <button onClick={() => setPriorityFilter(priorityFilter.filter(x => x !== p))} className="hover:bg-indigo-100 rounded-full"><X className="w-3 h-3"/></button>
            </span>
          ))}
          {arrivalFilter.map(a => (
            <span key={`ar-${a}`} className="bg-white border border-indigo-300 text-indigo-700 text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
              {({ has: '🚚 到着時間あり', today: '本日 到着', tomorrow: '明日 到着', later: 'あさって以降', past: '⚠ 予定を過ぎた', none: '到着 未登録' })[a] || a}
              <button onClick={() => setArrivalFilter(arrivalFilter.filter(x => x !== a))} className="hover:bg-indigo-100 rounded-full"><X className="w-3 h-3"/></button>
            </span>
          ))}
          {delayFilter.map(d => {
            const label = d === 'critical' ? '大幅遅延' : d === 'warning' ? '遅れ気味' : d === 'ontime' ? '予定通り' : '前倒し';
            return (
              <span key={`dl-${d}`} className="bg-white border border-indigo-300 text-indigo-700 text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                {label}
                <button onClick={() => setDelayFilter(delayFilter.filter(x => x !== d))} className="hover:bg-indigo-100 rounded-full"><X className="w-3 h-3"/></button>
              </span>
            );
          })}
          <button onClick={clearAllAdvancedFilters} className="ml-auto text-xs text-rose-600 hover:bg-rose-50 px-2 py-0.5 rounded font-bold border border-rose-200 flex items-center gap-1">
            <X className="w-3 h-3"/> 全クリア
          </button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto min-h-0">
        {sortedLots.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400">
            <Package className="w-16 h-16 mb-4 opacity-20" />
            <p>検査待ちの製品はありません</p>
          </div>
        ) : (
          groupByOrder ? (
            <div data-order-group-grid="1" className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start pb-10">
              {orderGroups.map((g) => (
                <OrderGroupCard key={g.orderNo} group={g} workers={workers} templates={templates} arrivalByLot={arrivalByLot} onOpen={(lot) => setAssignmentLot(lot)} onEdit={onEditLot} onDelete={onDeleteLot} />
              ))}
            </div>
          ) : viewMode === 'grid' ? (
            <div className={`grid ${LY.wide ? 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4' : LY.short ? 'grid-cols-2 gap-2' : 'grid-cols-1 sm:grid-cols-2 gap-3'} items-start pb-10`}>
              {sortedLots.map(lot => {
                const isPaused = Object.values(lot.tasks || {}).some(t => t.status === 'paused');
                const zoneName = mapZones.find(z => z.id === lot.mapZoneId)?.name || '';
                const workerName = workers.find(w => w.id === lot.workerId)?.name || '';
                const templateName = templates?.find(t => t.id === lot.templateId)?.name || '';
                // 🏷 品名(品目テキスト)。ロットに無ければ品目名簿で補う(2026-09-21)
                const itemName = resolveItemName(lot.model, lot.modelText, settings?.itemMaster);
                // 進捗計算 (computeLotProgress を活用)
                const prog = computeLotProgress(lot);
                const progressPct = prog?.progressPct ?? 0;
                const completedCount = prog?.completedCount ?? 0;
                const totalTasks = prog?.totalTasks ?? 0;
                const delayLevel = prog?.delayLevel || 'ontime';
                return (
                  <div key={lot.id} onClick={() => setAssignmentLot(lot)} className={`bg-white border-2 rounded-xl p-4 shadow-sm flex flex-col gap-2 hover:shadow-md transition-shadow cursor-pointer group relative ${lot.status === 'processing' && !isPaused ? 'border-blue-500 ring-4 ring-blue-200 animate-pulse' : isPaused ? 'border-amber-500 ring-2 ring-amber-100' : 'border-slate-200'}`}>
                    {/* タッチデバイス (iPad/タブレット) では :hover が発火しないため常時表示。マウス搭載端末では sm: ブレークポイントで hover 動作 */}
                    <div className="absolute top-1 right-1 flex gap-1 z-20 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <button onClick={(e) => { e.stopPropagation(); onEditLot(lot); }} className="p-1 bg-white rounded border hover:bg-blue-50 text-slate-500"><Pencil className="w-3 h-3" /></button>
                      <button onClick={(e) => { e.stopPropagation(); onDeleteLot(lot.id); }} className="p-1 bg-white rounded border hover:bg-red-50 text-red-400"><Trash2 className="w-3 h-3" /></button>
                    </div>
                    {/* 🚩 納期の帯(製品と同じ)。カードの左端に縦1本だけ。位置と色で「もう納期を過ぎている」が分かる。
                        ⚠ 文字は消していない(下の「納期: 2026/8/20（木）」の行はそのまま)。数は作らず bucketOfDue の札を色へ写すだけ。 */}
                    {(() => { const dv = dueVizOf(lot); return (
                      <span data-lot-due-rail={lot.id} aria-hidden="true" title={dv.label}
                            className={`absolute left-0 top-0 bottom-0 w-1.5 rounded-l-xl ${dv.rail}`} />
                    ); })()}
                    <div className="flex justify-between items-start">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-slate-500 font-bold truncate">指図: {lot.orderNo}</div>
                        <div className="text-lg font-black text-slate-800 truncate" title={lot.model}>{lot.model}</div>
                        {/* 🏷 品名(品目テキスト)。品目コードだけでは何の部品か分からない(2026-09-21 清水さん) */}
                        {itemName ? (
                          <div className="text-xs text-slate-600 leading-tight truncate" data-list-grid-model-text title={itemName}>{itemName}</div>
                        ) : null}
                      </div>
                      {/* 🔢 P107 台数は「札」＋「点の並び」(製品と同じ)。数字の札は消さない */}
                      <span className="shrink-0 inline-flex flex-col items-end gap-0.5" title={`${lot.quantity}台`}>
                        <span className="text-xs font-bold bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">{lot.quantity}台</span>
                        <VizDots count={lot.quantity} cap={10} tone="quiet" size="w-1.5 h-1.5" title={`${lot.quantity}台`} />
                      </span>
                    </div>
                    {/* テンプレート名 */}
                    {templateName && (
                      <div className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5 inline-flex items-center gap-1 truncate w-fit max-w-full" title={templateName}>
                        <ClipboardList className="w-3 h-3 shrink-0"/> <span className="truncate">{templateName}</span>
                      </div>
                    )}
                    {/* 🧾 抜取判定でスキップと決めたロット(2026-09-06)。消さずに札で残す。押して完了にするだけ。 */}
                    {isTemplateSkippedLot(lot) && (
                      <div data-lot-template-skip="1" className="text-xs font-black text-emerald-800 bg-emerald-100 border border-emerald-300 rounded px-2 py-0.5 inline-flex items-center gap-1 w-fit" title={`品目×テンプレの実績(連続無欠点 ${lot.templateSkip?.streak ?? '?'}ロット)で検査せず流す判定。全工程はシステムがスキップ済み。押して完了にするだけ`}>
                        ⏭ スキップ（流すだけ）
                      </div>
                    )}
                    {/* 🚚 P164 到着予定の札(製品 39085・分納は回数も出る ArrivalTag)。工程連絡が OFF なら出ない */}
                    {settings?.lotCardDisplay?.arrivalBadge !== false && (arrivalByLot || {})[lot.id]?.time && (
                      <ArrivalTag arrival={arrivalByLot[lot.id]} compact />
                    )}                    {/* 停止理由バッジ */}
                    {lot.pauseReason && lot.pauseReason.category && (() => {
                      const cm = getPauseReasonColor(lot.pauseReason.category);
                      const startTime = lot.pauseReason.startTime;
                      const elapsedDisplay = startTime ? formatWorkElapsed(startTime, settings?.workSchedule) : '';
                      return (
                        <div className={`text-xs ${cm.bg} ${cm.border} ${cm.text} border rounded px-1.5 py-0.5 inline-flex items-center gap-1 w-fit max-w-full font-bold`} title={lot.pauseReason.note || lot.pauseReason.label}>
                          <span>{cm.emoji}</span>
                          <span>{lot.pauseReason.label}</span>
                          {startTime && <span className="font-mono opacity-70">{elapsedDisplay}</span>}
                          {lot.pauseReason.note && <span className="opacity-70 truncate">— {lot.pauseReason.note}</span>}
                        </div>
                      );
                    })()}
                    <div className="text-xs text-slate-500">
                      {lot.entryAt && <span>入庫: {toDateShort(lot.entryAt)}</span>}
                      {lot.dueDate && (() => { const dv = dueVizOf(lot); return (
                        <span className={`ml-2 font-bold inline-flex items-center gap-1 ${dv.text}`} title={dv.label}>
                          納期: {fmtDue(lot.dueDate)}
                          {/* 過ぎた納期は「何日過ぎたか」を札で(製品と同じ)。数は納期と今日の日付の差だけ */}
                          {(() => { const dm = dueMsOfLot(lot); const d = Number.isFinite(dm) ? Math.floor((todayStartMsNow() - dm) / 86400000) : 0; return d >= 1 ? <span className="ml-1 rounded bg-rose-600 px-1.5 py-0.5 text-white font-black whitespace-nowrap" data-due-overdue-days={d}>{d}日過ぎ</span> : null; })()}
                        </span>
                      ); })()}
                    </div>
                    {(zoneName || workerName) && (
                      <div className="flex gap-2 text-xs items-center">
                        {zoneName && <span className="bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded font-bold flex items-center gap-1"><MapPin className="w-3 h-3" />{zoneName}</span>}
                        {workerName && <WorkerBadge id={lot.workerId} workers={workers} />}
                      </div>
                    )}
                    {/* 📊 P107 進捗の棒は必ず出す(工程が読めない時は点線の枠=0 と別の絵)・h-3・遅れ気味は amber でなく lateSoon(製品と同じ) */}
                    <div>
                      <div className="flex items-center justify-between text-xs mb-0.5">
                        <span className="text-slate-500">進捗</span>
                        <span className="font-mono font-bold text-slate-700">{totalTasks > 0 ? `${completedCount}/${totalTasks} (${progressPct}%)` : '工程が読めていません'}</span>
                      </div>
                      <VizBar
                        value={totalTasks > 0 ? completedCount : null}
                        max={totalTasks > 0 ? totalTasks : null}
                        height="h-3"
                        tone={progressPct >= 100 ? 'ahead' : delayLevel === 'critical' ? 'late' : delayLevel === 'warning' ? 'lateSoon' : lot.status === 'processing' ? 'plain' : 'quiet'}
                        title={totalTasks > 0 ? `${completedCount}/${totalTasks}（${progressPct}%）` : '工程が読めていません'} />
                    </div>
                    <div className="mt-1 flex items-center justify-between">
                      <span className={`px-2 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1 ${lot.status === 'processing' ? (isPaused ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700 ring-2 ring-blue-300 animate-pulse') : 'bg-slate-100 text-slate-500'}`}>
                        {lot.status === 'processing' && !isPaused && <span className="w-2 h-2 bg-blue-500 rounded-full animate-ping"/>}
                        {lot.status === 'processing' ? (isPaused ? '⏸ 一時停止' : '▶ 作業中') : '待機'}
                      </span>
                      {/* 遅延ステータス */}
                      {prog?.isProcessing && delayLevel && delayLevel !== 'ontime' && delayLevel !== 'completed' && (
                        <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                          delayLevel === 'critical' ? 'bg-rose-100 text-rose-700' :
                          delayLevel === 'warning' ? 'bg-amber-100 text-amber-700' :
                          delayLevel === 'ahead' ? 'bg-emerald-100 text-emerald-700' : ''
                        }`}>
                          {delayLevel === 'critical' ? '⚠遅延' : delayLevel === 'warning' ? '遅れ' : delayLevel === 'ahead' ? '前倒し' : ''}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white rounded-lg shadow border overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 sticky top-0 z-10 shadow-sm text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="p-3 font-bold border-b">指図番号</th>
                    <th className="p-3 font-bold border-b">品目コード</th>
                    <th className="p-3 font-bold border-b">テンプレート</th>
                    <th className="p-3 font-bold border-b text-center">台数</th>
                    <th className="p-3 font-bold border-b">入荷日時</th>
                    {(arrivalOn || arrivalEnabled) && <th className="p-3 font-bold border-b whitespace-nowrap">🚚 到着予定</th>}
                    <th className="p-3 font-bold border-b">納期</th>
                    <th className="p-3 font-bold border-b">場所</th>
                    <th className="p-3 font-bold border-b">担当</th>
                    <th className="p-3 font-bold border-b w-44">進捗</th>
                    <th className="p-3 font-bold border-b text-center">状態</th>
                    <th className="p-3 font-bold border-b text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {sortedLots.map(lot => {
                    const isPaused = Object.values(lot.tasks || {}).some(t => t.status === 'paused');
                    const templateName = templates?.find(t => t.id === lot.templateId)?.name || '-';
                    // 🏷 品名(品目テキスト)。ロットに無ければ品目名簿で補う。1回だけ出す(2026-09-21)
                    const itemName = resolveItemName(lot.model, lot.modelText, settings?.itemMaster);
                    const prog = computeLotProgress(lot);
                    const progressPct = prog?.progressPct ?? 0;
                    const completedCount = prog?.completedCount ?? 0;
                    const totalTasks = prog?.totalTasks ?? 0;
                    const delayLevel = prog?.delayLevel || 'ontime';
                    return (
                      <tr key={lot.id} onClick={() => setAssignmentLot(lot)} className={`hover:bg-blue-50 cursor-pointer transition-colors ${lot.status === 'processing' && !isPaused ? 'bg-blue-50/40' : ''}`}>
                        <td className="p-3 font-bold text-slate-800">
                          <span className="inline-flex items-center gap-1.5">
                            {lot.status === 'processing' && !isPaused && (
                              <span className="relative inline-flex items-center justify-center shrink-0" title="作業中">
                                <span className="absolute inline-flex h-3 w-3 rounded-full bg-blue-400 opacity-75 animate-ping"/>
                                <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-500"/>
                              </span>
                            )}
                            {lot.orderNo}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-700">{lot.model}</div>
                          {/* 🏷 品名(品目テキスト)。品目コードだけでは何の部品か分からない(2026-09-21 清水さん) */}
                          {itemName ? (
                            <div className="text-xs text-slate-500 truncate max-w-[14rem]" data-list-table-model-text title={itemName}>{itemName}</div>
                          ) : null}
                        </td>
                        <td className="p-3">
                          {templateName !== '-' ? (
                            <span className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5 inline-flex items-center gap-1 max-w-[160px]" title={templateName}>
                              <ClipboardList className="w-3 h-3 shrink-0"/>
                              <span className="truncate">{templateName}</span>
                            </span>
                          ) : <span className="text-slate-300">-</span>}
                        </td>
                        <td className="p-3 text-center">{lot.quantity}</td>
                        <td className="p-3 text-slate-500 text-xs">{lot.entryAt ? `${toDateShort(lot.entryAt)} ${new Date(lot.entryAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}` : '-'}</td>
                        {(arrivalOn || arrivalEnabled) && <td className="p-3"><ArrivalCell lot={lot} arrival={arrivalByLot[lot.id]} saveData={saveData} currentUserName={currentUserName} /></td>}
                        {/* 🚩 表の納期もカードと同じ色(片方だけ赤くしない) */}
                        <td className={`p-3 text-xs font-bold whitespace-nowrap ${dueVizOf(lot).text}`} title={dueVizOf(lot).label}>{fmtDue(lot.dueDate) || '-'}</td>
                        {/* 場所 (エリア) */}
                        <td className="p-3 text-xs">
                          {(() => {
                            const zone = mapZones.find(z => z.id === lot.mapZoneId);
                            if (!zone) return <span className="text-slate-300">-</span>;
                            return (
                              <span className="bg-blue-50 text-blue-700 border border-blue-200 rounded px-1.5 py-0.5 inline-flex items-center gap-1 font-bold whitespace-nowrap" title={zone.name}>
                                <MapPin className="w-3 h-3 shrink-0"/>{zone.name}
                              </span>
                            );
                          })()}
                        </td>
                        {/* 担当 (作業者 or 個人エリア由来) */}
                        <td className="p-3 text-xs">
                          {(() => {
                            const zone = mapZones.find(z => z.id === lot.mapZoneId);
                            // 個人エリアならエリア名が担当者名 (zone.isPersonal の時)
                            const fromPersonalZone = zone?.isPersonal ? zone.name : null;
                            const worker = workers.find(w => w.id === lot.workerId);
                            const workerName = worker?.name || null;
                            const finalName = workerName || fromPersonalZone;
                            if (!finalName) return <span className="text-slate-300">未割当</span>;
                            return (
                              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 rounded px-1.5 py-0.5 inline-flex items-center gap-1 font-bold whitespace-nowrap" title={fromPersonalZone && !workerName ? `${finalName} (個人エリア由来)` : finalName}>
                                <User className="w-3 h-3 shrink-0"/>{finalName}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="p-3">
                          {totalTasks > 0 ? (
                            <div className="min-w-[150px]">
                              <div className="flex items-center justify-between text-xs mb-0.5">
                                <span className="font-mono font-bold text-slate-700">{completedCount}/{totalTasks}</span>
                                <span className="font-mono font-bold text-slate-700">{progressPct}%</span>
                              </div>
                              <VizBar value={completedCount} max={totalTasks} height="h-3"
                                tone={progressPct >= 100 ? 'ahead' : delayLevel === 'critical' ? 'late' : delayLevel === 'warning' ? 'lateSoon' : lot.status === 'processing' ? 'plain' : 'quiet'}
                                title={`${completedCount}/${totalTasks}（${progressPct}%）`} />
                              {prog?.isProcessing && delayLevel && delayLevel !== 'ontime' && delayLevel !== 'completed' && (
                                <div className={`text-xs font-bold mt-0.5 ${
                                  delayLevel === 'critical' ? 'text-rose-700' :
                                  delayLevel === 'warning' ? 'text-amber-700' :
                                  delayLevel === 'ahead' ? 'text-emerald-700' : 'text-slate-600'
                                }`}>
                                  {delayLevel === 'critical' ? '⚠ 大幅遅延' : delayLevel === 'warning' ? '遅れ気味' : delayLevel === 'ahead' ? '前倒し' : '予定通り'}
                                </div>
                              )}
                            </div>
                          ) : <span className="text-slate-300 text-xs">-</span>}
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <span className={`px-2 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1 ${lot.status === 'processing' ? (isPaused ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700 ring-2 ring-blue-300 animate-pulse') : 'bg-slate-100 text-slate-500'}`}>
                              {lot.status === 'processing' && !isPaused && <span className="w-2 h-2 bg-blue-500 rounded-full animate-ping"/>}
                              {lot.status === 'processing' ? (isPaused ? '⏸ 一時停止' : '▶ 作業中') : '待機'}
                            </span>
                            {/* 停止理由バッジ */}
                            {lot.pauseReason && lot.pauseReason.category && (() => {
                              const cm = getPauseReasonColor(lot.pauseReason.category);
                              const startTime = lot.pauseReason.startTime;
                              const elapsedDisplay = startTime ? formatWorkElapsed(startTime, settings?.workSchedule) : '';
                              return (
                                <span className={`text-xs ${cm.bg} ${cm.border} ${cm.text} border rounded px-1.5 py-0.5 inline-flex items-center gap-1 font-bold whitespace-nowrap`} title={lot.pauseReason.note || lot.pauseReason.label}>
                                  <span>{cm.emoji}</span>
                                  <span>{lot.pauseReason.label}</span>
                                  {startTime && <span className="font-mono opacity-70">{elapsedDisplay}</span>}
                                </span>
                              );
                            })()}
                          </div>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex justify-end gap-2" onClick={e => e.stopPropagation()}>
                            <button onClick={() => onEditLot(lot)} className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded"><Pencil className="w-4 h-4" /></button>
                            <button onClick={() => onDeleteLot(lot.id)} className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded"><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>
      {/* ロット割当・作業開始モーダル */}
      {assignmentLot && (
        <LotAssignmentModal
          lot={assignmentLot}
          workers={workers}
          mapZones={mapZones}
          currentUserName={currentUserName}
          saveData={saveData}
          setExecutionLotId={setExecutionLotId}
          onClose={() => setAssignmentLot(null)}
        />
      )}
    </div>
  );
};

export { InspectionListView };
