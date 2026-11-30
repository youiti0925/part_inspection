// 目的: 「設定 → 勤務時間」 定時・休憩・残業の入力と、そこから出る1日の稼働時間(定時分・合計)を表示する設定パネル(負荷計算の元の設定)
// 入力: workSchedule・saveSettings・workloadEffectiveWorkers・registeredWorkerCount(props)
// 出力: 描いたパネル。変更は saveSettings({ workSchedule }) で保存。formatHoursMinutes は「分」を「X時間Y分」の文字にする(このパネルだけが使う)
// 呼ぶ人: src/App.jsx(設定画面の勤務時間の欄)
// 触る外の物: saveSettings 経由で設定を書く(パネル自体は直接触らない)
// 確かめ方: npm test・verify-move-proof・設定の前後比較(scripts/shot-settings-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { Clock, RotateCcw, Plus, X, Undo2 } from 'lucide-react';
import { DEFAULT_WORK_SCHEDULE, timeStrToMinutes, computeWorkHours } from '../../domain/workHours.js';

// 「分」を "Xh Ymin" 形式に整形
const formatHoursMinutes = (totalMin) => {
  const h = Math.floor(totalMin / 60);
  const m = Math.round(totalMin % 60);
  if (h === 0) return `${m}分`;
  if (m === 0) return `${h}時間`;
  return `${h}時間${m}分`;
};

// ===========================
// 品質規格マスタ + 品目コードマッピングパネル
// ===========================
// 「品目コード → 品質規格 → 公差/測定条件」の 2 段構造を実装。
// データ構造:
//   settings.qualityStandards: { [qsId]: { id, standardNo, name, revision, note, templateId,
//                                          measurementOverrides: {[stepId]: {[calcId]: {nominal, toleranceUpper, ...}}},
//                                          measurementConditions: {[stepId]: {params: [{key, value}], note}} } }
//   settings.modelStandardMap: { [model]: qsId }
//
// ロット作成時の優先順位:
//   1) modelStandardMap に品目コードがマッピングされていれば、その規格を適用
//   2) なければ既存の measurementOverrides[model] (レガシー) を適用
//   3) どちらもなければテンプレートのデフォルト値
// ロットには appliedStandard スナップショットを焼き付けてトレーサビリティを確保。
// ===========================
// 勤務時間マスタ設定パネル
// ===========================
// 始業/定時/残業/休憩時間を会社の実態に合わせて設定。
// 週次/月次の負荷計算 (ProgressOverviewView) で使用される。
const WorkScheduleSettingsPanel = ({ workSchedule, saveSettings, workloadEffectiveWorkers, registeredWorkerCount = 0 }) => {
    const sch = { ...DEFAULT_WORK_SCHEDULE, ...(workSchedule || {}) };
    const computed = computeWorkHours(sch);

    const updateSchedule = (patch) => {
        saveSettings({ workSchedule: { ...sch, ...patch } });
    };

    const updateBreak = (idx, patch) => {
        const next = (sch.breaks || []).map((b, i) => i === idx ? { ...b, ...patch } : b);
        updateSchedule({ breaks: next });
    };
    const addBreak = () => updateSchedule({ breaks: [...(sch.breaks || []), { start: '12:00', end: '12:30', name: '休憩' }] });
    const removeBreak = (idx) => updateSchedule({ breaks: (sch.breaks || []).filter((_, i) => i !== idx) });
    const resetToDefault = () => {
        if (!confirm('勤務時間設定をデフォルトに戻しますか？')) return;
        saveSettings({ workSchedule: { ...DEFAULT_WORK_SCHEDULE } });
    };

    return (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mt-6">
            <div className="flex items-center justify-between mb-2">
                <h3 className="text-lg font-bold flex items-center gap-2 text-slate-800">
                    <Clock className="w-5 h-5 text-blue-600" /> 勤務時間マスタ
                </h3>
                <button type="button" onClick={resetToDefault} className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-600 px-2 py-1 rounded font-bold flex items-center gap-1">
                    <RotateCcw className="w-3 h-3" /> デフォルトに戻す
                </button>
            </div>
            <p className="text-xs text-slate-500 mb-4">
                会社の勤務時間 (始業・定時・残業・休憩) を設定します。週次/月次の負荷計算で使われ、休憩を除いた**実働時間**で人員上限を算出します。
            </p>

            {/* 始業 / 定時 / 残業 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">始業</label>
                    <input type="time" value={sch.dayStart} onChange={e => updateSchedule({ dayStart: e.target.value })} className="w-full border rounded p-2 text-sm font-mono" />
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">定時 (終わり)</label>
                    <input type="time" value={sch.dayEnd} onChange={e => updateSchedule({ dayEnd: e.target.value })} className="w-full border rounded p-2 text-sm font-mono" />
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">残業 開始</label>
                    <input type="time" value={sch.overtimeStart} onChange={e => updateSchedule({ overtimeStart: e.target.value })} className="w-full border rounded p-2 text-sm font-mono" />
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">残業 終わり</label>
                    <input type="time" value={sch.overtimeEnd} onChange={e => updateSchedule({ overtimeEnd: e.target.value })} className="w-full border rounded p-2 text-sm font-mono" />
                </div>
            </div>

            {/* 休憩時間 */}
            <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-600">休憩時間</label>
                    <button type="button" onClick={addBreak} className="text-xs bg-blue-50 hover:bg-blue-100 text-blue-700 px-2 py-1 rounded font-bold flex items-center gap-1"><Plus className="w-3 h-3" /> 休憩追加</button>
                </div>
                <div className="space-y-1.5">
                    {(sch.breaks || []).map((b, i) => (
                        <div key={i} className="flex items-center gap-2 bg-slate-50 p-2 rounded">
                            <input type="time" value={b.start} onChange={e => updateBreak(i, { start: e.target.value })} className="border rounded p-1 text-sm font-mono w-28" />
                            <span className="text-slate-400">〜</span>
                            <input type="time" value={b.end} onChange={e => updateBreak(i, { end: e.target.value })} className="border rounded p-1 text-sm font-mono w-28" />
                            <input value={b.name || ''} onChange={e => updateBreak(i, { name: e.target.value })} placeholder="名称 (例: 昼休憩)" className="flex-1 border rounded p-1 text-sm" />
                            <span className="text-xs text-slate-500 w-16 text-right font-mono">{Math.max(0, timeStrToMinutes(b.end) - timeStrToMinutes(b.start))}分</span>
                            <button type="button" onClick={() => removeBreak(i)} className="text-rose-400 hover:text-rose-600 p-1"><X className="w-4 h-4" /></button>
                        </div>
                    ))}
                    {(sch.breaks || []).length === 0 && <div className="text-xs text-slate-400 text-center py-2">休憩時間が設定されていません</div>}
                </div>
            </div>

            {/* 稼働日 / 想定作業者数 / 残業含めるか */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-4">
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">稼働日 / 週</label>
                    <input type="number" min="1" max="7" value={sch.daysPerWeek} onChange={e => updateSchedule({ daysPerWeek: Number(e.target.value) })} className="w-full border rounded p-2 text-sm font-mono" />
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">稼働日 / 月</label>
                    <input type="number" min="1" max="31" value={sch.daysPerMonth} onChange={e => updateSchedule({ daysPerMonth: Number(e.target.value) })} className="w-full border rounded p-2 text-sm font-mono" />
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1" title="負荷計算で使う実働人数。登録作業者数と異なる場合に上書き">
                        想定作業者数
                        <span className="text-xs font-normal text-slate-400 ml-1">(登録 {registeredWorkerCount}人)</span>
                    </label>
                    <div className="flex items-center gap-1">
                        <input
                            type="number" min="0" max="99" step="1"
                            value={workloadEffectiveWorkers ?? ''}
                            placeholder={`登録 ${registeredWorkerCount} 人を使用`}
                            onChange={e => {
                                const v = e.target.value === '' ? null : Math.max(0, parseInt(e.target.value) || 0);
                                saveSettings({ workloadEffectiveWorkers: v });
                            }}
                            className="flex-1 border rounded p-2 text-sm font-mono"
                        />
                        {workloadEffectiveWorkers != null && workloadEffectiveWorkers !== '' && (
                            <button type="button" onClick={() => saveSettings({ workloadEffectiveWorkers: null })} className="text-xs text-slate-400 hover:text-rose-600 px-1" title="リセット (登録人数を使用)">
                                <Undo2 className="w-3.5 h-3.5"/>
                            </button>
                        )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">負荷バー/必要人数の計算に使用</p>
                </div>
                <div className="flex items-end">
                    <label className="flex items-center gap-2 cursor-pointer p-2 border rounded bg-slate-50 w-full">
                        <input type="checkbox" checked={!!sch.includeOvertimeInCapacity} onChange={e => updateSchedule({ includeOvertimeInCapacity: e.target.checked })} className="w-4 h-4 accent-blue-600" />
                        <span className="text-xs font-bold text-slate-700">負荷計算に残業時間も含める</span>
                    </label>
                </div>
            </div>

            {/* 計算結果サマリー */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                <div className="text-xs font-bold text-blue-800 mb-2">📊 実働時間 (計算結果)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                    <div>
                        <div className="text-xs text-blue-600 font-bold">1日 (定時内)</div>
                        <div className="text-lg font-mono font-black text-blue-800">{formatHoursMinutes(computed.regularMinutes)}</div>
                        <div className="text-xs text-slate-500">{computed.regularHours.toFixed(2)}h</div>
                    </div>
                    <div>
                        <div className="text-xs text-blue-600 font-bold">1日 (残業含む)</div>
                        <div className="text-lg font-mono font-black text-blue-800">{formatHoursMinutes(computed.totalMinutes)}</div>
                        <div className="text-xs text-slate-500">{computed.totalHours.toFixed(2)}h</div>
                    </div>
                    <div>
                        <div className="text-xs text-blue-600 font-bold">週 ({sch.daysPerWeek}日)</div>
                        <div className="text-lg font-mono font-black text-blue-800">{(computed.regularHours * sch.daysPerWeek).toFixed(1)}h</div>
                        <div className="text-xs text-slate-500">残業込 {(computed.totalHours * sch.daysPerWeek).toFixed(1)}h</div>
                    </div>
                    <div>
                        <div className="text-xs text-blue-600 font-bold">月 ({sch.daysPerMonth}日)</div>
                        <div className="text-lg font-mono font-black text-blue-800">{(computed.regularHours * sch.daysPerMonth).toFixed(1)}h</div>
                        <div className="text-xs text-slate-500">残業込 {(computed.totalHours * sch.daysPerMonth).toFixed(1)}h</div>
                    </div>
                </div>
                <div className="text-xs text-blue-700 mt-2">
                    {sch.includeOvertimeInCapacity ? '✓ 全体進捗の負荷計算は「残業込み」で計算されます' : '✓ 全体進捗の負荷計算は「定時内のみ」で計算されます'}
                </div>
            </div>
        </div>
    );
};

export { WorkScheduleSettingsPanel };
