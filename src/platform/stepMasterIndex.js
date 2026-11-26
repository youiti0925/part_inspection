// 目的: 「工程マスタの索引(同名工程の明示設定)と、それを使う自動/手動の判定」 現行テンプレートから作った索引を持ち、isAutoStep・isManualStep・canStartTask が索引つきで domain の純関数を呼ぶ
// 入力: refreshStepMasterIndex(templates)=本体がテンプレートを購読するたびに呼ぶ(書き手はこの1本だけ)
// 出力: isAutoStep(step)・isManualStep(step)・canStartTask(args)・getStepMasterIndex()(今の索引を返す=let は export しない)
// 呼ぶ人: src/App.jsx と、履歴・進捗・型式マスタ・作業順の画面(自動工程の判定が要る所)
// 触る外の物: なし(モジュール内の変数1つだけ)
// 確かめ方: npm test(stepMasterIndex-app.test.mjs・lotStartGuard-app.test.mjs)・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { buildStepMasterIndex, isAutoStep as isAutoStepShared } from '../domain/workExecution.js';

// 現行マスタ索引(案②): templates購読で更新する。module-levelの純関数からも参照できるようにするため
//   Reactのstateではなくモジュール変数に置く(読み取り専用・判定のためだけに使う)。
let STEP_MASTER_INDEX = null;

const refreshStepMasterIndex = (templates) => { try { STEP_MASTER_INDEX = buildStepMasterIndex(templates); } catch { STEP_MASTER_INDEX = null; } };

// アプリ全体はこの1関数だけを使う (索引は自動で効く)
const isAutoStep = (step) => isAutoStepShared(step, STEP_MASTER_INDEX);

export { STEP_MASTER_INDEX, refreshStepMasterIndex, isAutoStep };
