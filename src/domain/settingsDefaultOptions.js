// 目的: 「テンプレ → 設定の既定値」 マスタ設定が空の時に使う既定の選択肢(不良の工程・不満・間接作業の種類・工場の区画・ロットカードの表示項目)
// 入力: なし(定数)
// 出力: DEFAULT_DEFECT_PROCESS_OPTIONS・DEFAULT_COMPLAINT_OPTIONS・DEFAULT_INDIRECT_CATEGORIES・INITIAL_MAP_ZONES・DEFAULT_LOT_CARD_DISPLAY
// 呼ぶ人: src/App.jsx(作業画面・マスタ設定 TemplatesView・検査リストの地図・日報・分析・ロットカード)
// 触る外の物: なし(純粋な定数)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


const INITIAL_MAP_ZONES = [
  // 上段
  { id: 'zone_inter_1', name: '中間分割1', x: 2, y: 5, w: 22, h: 40, color: 'bg-blue-50/80 border-blue-300' },
  { id: 'zone_inter_2', name: '中間分割2', x: 26, y: 5, w: 22, h: 40, color: 'bg-blue-50/80 border-blue-300' },
  { id: 'zone_inter_v', name: '中間分割縦', x: 50, y: 5, w: 22, h: 40, color: 'bg-indigo-50/80 border-indigo-300' },
  { id: 'zone_comp_v1', name: '完品分割縦1', x: 74, y: 5, w: 22, h: 40, color: 'bg-emerald-50/80 border-emerald-300' },
  // 下段
  { id: 'zone_assembly_1', name: '第一組立エリア', x: 2, y: 50, w: 22, h: 40, color: 'bg-amber-50/80 border-amber-300' },
  { id: 'zone_assembly_3', name: '第三組立エリア', x: 26, y: 50, w: 22, h: 40, color: 'bg-orange-50/80 border-orange-300' },
  { id: 'zone_comp_v2', name: '完品分割縦2', x: 50, y: 50, w: 22, h: 40, color: 'bg-emerald-50/80 border-emerald-300' },
  { id: 'zone_comp_h', name: '完品分割横', x: 74, y: 50, w: 22, h: 40, color: 'bg-emerald-50/80 border-emerald-300' },
  // 未該当エリア (不良品・残ロット待ちなどの一時置き場)
  { id: 'zone_unassigned', name: '未該当エリア', x: 2, y: 92, w: 96, h: 7, color: 'bg-slate-100/80 border-slate-400', isUnassigned: true },
];

const DEFAULT_DEFECT_PROCESS_OPTIONS = ['前班', '設計', '調達', '機械'];

const DEFAULT_COMPLAINT_OPTIONS = ['作業しづらい', '工具が不足', '手順が不明確', '品質に不安', 'その他'];

const DEFAULT_INDIRECT_CATEGORIES = ['改善', '準備', '会議', '教育', '片付け', '5S', 'その他'];

// ロットカード表示項目のデフォルト (全てON)
// settings.lotCardDisplay にユーザ設定を保存し、必要なら個別にOFFできる
const DEFAULT_LOT_CARD_DISPLAY = {
  orderNo: true,       // 指図番号
  model: true,         // 品目コード
  quantity: true,      // 台数
  templateName: true,  // テンプレ名
  entryTime: true,     // 入荷時刻
  workerBadge: true,   // 担当者バッジ
  elapsedTime: true,   // 経過/合計時間
  progressPct: true,   // 進捗 %
  nextStep: true,      // 次工程名
  timeRange: true,     // 予測時間範囲 (開始〜ETA)
  delayStatus: true,   // 遅延ラベル
  progressBar: true,   // 下部の進捗バー
  modelText: true,     // 品名(品目テキスト)。部品だけ。既定ON(清水さんの判断待ち Q6)
};

export { INITIAL_MAP_ZONES, DEFAULT_DEFECT_PROCESS_OPTIONS, DEFAULT_COMPLAINT_OPTIONS, DEFAULT_INDIRECT_CATEGORIES, DEFAULT_LOT_CARD_DISPLAY };
