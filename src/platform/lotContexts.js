// 目的: 「ロット・作業画面 → ロットカードの見せ方と勤務表の受け渡し口」 ロットカードの見せ方と勤務表(休憩・定時)を画面の深い所へ渡す React の入れ物(空で作るだけ)
// 入力: なし
// 出力: 入れ物(Context)
// 呼ぶ人: src/App.jsx(本体が Provider で包む)・src/features/lots/LotCard
// 触る外の物: なし(React.createContext で空の入れ物を作るだけ・置き場の決まり(イ))
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs・実機の操作は未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import React from 'react';
import { DEFAULT_LOT_CARD_DISPLAY } from '../domain/settingsDefaultOptions.js';
import { DEFAULT_WORK_SCHEDULE } from '../domain/workHours.js';

// アプリ全体で共有: 各 LotCard が個別に display を渡さなくても済む
const LotCardDisplayContext = React.createContext(DEFAULT_LOT_CARD_DISPLAY);

// 勤務スケジュール (停止理由などの経過時間を勤務時間内だけでカウントするため)
const WorkScheduleContext = React.createContext(DEFAULT_WORK_SCHEDULE);

export { LotCardDisplayContext, WorkScheduleContext };
