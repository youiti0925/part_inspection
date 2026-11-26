// 目的: 「分析 → 生産達成率の行を作る係」 型式×工程ごとの実績秒・標準秒・達成率の行を作る。画面と ③ へ渡す集計で同じ1つを使う
// 入力: lots・customTargetTimes・settings・templates(達成率の標準は settings.achieveStdTimes)
// 出力: 行の配列(読むだけ・ロットは書き換えない)
// 呼ぶ人: src/App.jsx(達成率の画面 AchievementRateView・③ へ渡す集計)
// 触る外の物: なし(純関数)
// 確かめ方: npm test(achieveStd・achieve-wired)・verify-move-proof
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { lotOnceKeysOf } from './lotOnce.js';
import { getEffectiveTargetTime, isStatTask, getCalibratedTargetTime } from './measureWindow.js';
import { modelGroupsOf } from './modelGroups.js';

// 📊 2026-10-04 達成率の行を作る係(画面と ③ へ渡す集計で **同じ1つ** を使う。数える作業の決まりを2か所に書かない)。
//   行に足した物: worker(担当)・cal(較正済みの標準秒。customTargetTimes(+型式グループ)に無ければ 0 = 標準時間が未設定)。
//   ⚠ tgt(画面の達成率の目標)は今までどおり getEffectiveTargetTime(較正値 → 無ければテンプレ既定)。ここは1文字も変えていない。
// 全完了タスクを {完了時刻, 品目コード, テンプレ, 工程名, 目標秒, 実績秒} に展開 (抜取スキップ/目標未設定/0秒は除外)
const achieveRowsOf = (lots, customTargetTimes, settings, templates) => {
  const toMs = (raw) => { if (raw == null) return null; if (typeof raw === 'number') return raw; if (raw.seconds) return raw.seconds * 1000; const t = new Date(raw).getTime(); return isNaN(t) ? null : t; };
  const groups = modelGroupsOf(settings);
  const out = [];
  (lots || []).forEach(l => {
    const steps = l.steps || []; const qty = l.quantity || 1; const tasks = l.tasks || {};
    const lotMs = toMs(l.completedAt) || toMs(l.updatedAt);
    const tpl = (templates || []).find(tp => tp.id === l.templateId)?.name || '(テンプレなし)';
    steps.forEach((st, si) => {
      const tgt = getEffectiveTargetTime(st, l.model, customTargetTimes, groups);
      if (!(tgt > 0)) return;
      const cal = getCalibratedTargetTime(st, l.model, customTargetTimes, groups); // 📊 較正済みだけ(無ければ 0 = 標準時間が未設定)
      // ロット1回工程: 回数キー(lot-k)の実績を1回=1行で収集 (目標は1回あたり)
      if (st.lotOnce) {
        lotOnceKeysOf(tasks, st).forEach(k => {
          const t = tasks[k];
          if (!t || (t.status !== 'completed' && t.status !== 'ng')) return;
          if (!isStatTask(t)) return; // 抜取スキップ(0秒扱い)・教育中はロット1回工程でも入れない(製品と同じ)
          const d = t.duration || 0; if (d <= 0) return;
          const ms = toMs(t.endTime) || lotMs; if (!ms) return;
          out.push({ ms, model: l.model || '不明', tpl, step: st.title || '(工程名なし)', tgt, act: d, within: d <= tgt, worker: t.workerName || '', cal });
        });
        return;
      }
      for (let u = 0; u < qty; u++) {
        const t = tasks[st.id ? `${st.id}-${u}` : `${si}-${u}`] || tasks[`${si}-${u}`];
        if (!t || (t.status !== 'completed' && t.status !== 'ng')) continue;
        if (!isStatTask(t)) continue; // 抜取スキップ/教育中は除外
        const d = t.duration || 0; if (d <= 0) continue;
        const ms = toMs(t.endTime) || lotMs; if (!ms) continue;
        out.push({ ms, model: l.model || '不明', tpl, step: st.title || '(工程名なし)', tgt, act: d, within: d <= tgt, worker: t.workerName || '', cal });
      }
    });
  });
  return out;
};

export { achieveRowsOf };
