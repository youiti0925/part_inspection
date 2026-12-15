// ============================================================================
// ↩ 抜取スキップを「全数に戻す」時に、何を消してよいかを決める純関数(2026-12-15・H3/H5)
// ----------------------------------------------------------------------------
//  🚨 消してよいタスクは次の全部を満たす物 **だけ**:
//      templateSkipped===true ／ workerName==='システム(抜取判定)' ／ status==='skipped' ／ duration 0 ／ 該当なし(profileSkipped)でない
//     人が押した記録(完了・時間・写真・作業者名の在る物)・該当なしのタスクは絶対に触らない。
//  🚨 ロットの templateSkip(根拠)は消さない。{ ...前, skip:false, revertedAt, revertReason, revertBy:'system' } と残す(記録は消さない)。
//  ⚠ React も firebase も import しない・時計は at で受け取る。
// ============================================================================
import { TEMPLATE_SKIP_WORKER, isTemplateSkippedLot, resolveSkipRule, itemCodeOf } from './templateSkip.js';

const isObj = (v) => !!v && typeof v === 'object';
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** システムが作ったスキップのタスクか(消してよい物)。 */
export const isRevertableTask = (t) => isObj(t)
  && t.templateSkipped === true
  && t.workerName === TEMPLATE_SKIP_WORKER
  && t.status === 'skipped'
  && num(t.duration, 0) === 0
  && !t.profileSkipped;

/** ロットの中の「消してよいタスクの鍵」。 */
export const revertableTaskKeys = (lot) => Object.entries(isObj(lot) && isObj(lot.tasks) ? lot.tasks : {})
  .filter(([, t]) => isRevertableTask(t)).map(([k]) => k);

/**
 * 全数に戻す時の書き込みの中身。
 * @param {object} lot 今あるロット
 * @param {{ at, reason, keepKeys?: Iterable<string> }} o  keepKeys … 消さずに残す鍵(新しく作り直すスキップの鍵)
 * @returns {{ templateSkip: object|null, removeTaskKeys: string[] }}  templateSkip が null = 戻す物が無い
 */
export const revertPlanFor = (lot, { at = null, reason = 'ng', keepKeys = [] } = {}) => {
  const keep = new Set(keepKeys);
  const removeTaskKeys = revertableTaskKeys(lot).filter((k) => !keep.has(k));
  const prev = isObj(lot) && isObj(lot.templateSkip) ? lot.templateSkip : null;
  const templateSkip = isTemplateSkippedLot(lot) ? { ...prev, skip: false, revertedAt: at, revertReason: reason, revertBy: 'system' } : null;
  return { templateSkip, removeTaskKeys };
};

/** 未着手か。スキップ判定のロットは「流れて来た・まだ誰も押していない」物だけ戻す(人の記録が1つでも在れば触らない)。 */
const isUntouchedSkipLot = (lot) => {
  if (!isObj(lot) || lot.status !== 'waiting') return false;
  const tasks = Object.values(isObj(lot.tasks) ? lot.tasks : {});
  return tasks.every((t) => isRevertableTask(t) || (isObj(t) && t.profileSkipped === true));
};

/**
 * 欠点が記録された時に、全数へ戻すロットの一覧(H5・2026-12-15)。
 *   欠点が出た(item, templateId)と同じ品目の、スキップ判定で流した **未着手** ロットを戻す。
 *   各ロットの単位(resolveSkipRule): テンプレ単位 → 同じテンプレのロットだけ / 品目単位・判定なし → 同じ品目の全テンプレ(欠点を多めに見る側)。
 * @returns {Array<{ lotId, removeTaskKeys: string[], templateSkip: object }>}
 */
export const lotsToRevertOnNg = ({ lots = [], cfg = null, item = '', templateId = '', excludeLotId = null, at = null, reason = 'ng' } = {}) => {
  const code = itemCodeOf(item);
  if (code === '') return [];
  const out = [];
  for (const l of (Array.isArray(lots) ? lots : [])) {
    if (!isObj(l) || l.id === excludeLotId || itemCodeOf(l.model) !== code) continue;
    if (!isTemplateSkippedLot(l) || !isUntouchedSkipLot(l)) continue;
    const rule = resolveSkipRule(cfg, l.model, l.templateId);
    if (rule.unit === 'template' && String(l.templateId == null ? '' : l.templateId).trim() !== String(templateId == null ? '' : templateId).trim()) continue;
    const plan = revertPlanFor(l, { at, reason });
    if (plan.templateSkip) out.push({ lotId: l.id, removeTaskKeys: plan.removeTaskKeys, templateSkip: plan.templateSkip });
  }
  return out;
};
