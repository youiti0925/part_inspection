// 目的: 「裏方(画面なし) → 納期の表示」 納期など日付の値を 2026/8/15（金）の形の文字にする(読めない値は元の文字のまま返す)・曜日の文字 DOW_JP
// 入力: raw(納期の値・どんな形式でも)・withDow(曜日を付けるか)
// 出力: 表示用の文字
// 呼ぶ人: src/App.jsx・src/features/lots/ のロットの窓
// 触る外の物: 何も触らない(純関数。パースは domain/dueParts.js)
// 確かめ方: npm test・verify-move-proof・ロット画面の前後比較(scripts/shot-lots-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { parseDueParts } from './dueParts.js';

// ── 納期など「日付だけ」の値を、あらゆる入力形式から1つの正規表現に統一する(最終検査 golden と同一) ──
//  受理: YYYY-MM-DD / YYYY-M-D / YYYY/M/D / YY/M/D / M/D/YYYY / M/D(年なし) / YYYY年M月D日 / 全角数字 /
//        括弧の曜日 "7/14 (火)" / Excelシリアル値(数値・5桁文字列) / ミリ秒タイムスタンプ / Date。返り {y,m,d} or null。
//  ⚠表示(fmtDue)・比較(dueMs)・並び替えの唯一の入口。new Date(lot.dueDate) 直呼び/文字列比較は別形式で化けるので廃止。
const DOW_JP = ['日', '月', '火', '水', '木', '金', '土'];

// 表示: 2026/8/15（金）。パース不能値は元文字列をそのまま返す(データを隠さない)。
const fmtDue = (raw, withDow = true) => {
  const p = parseDueParts(raw);
  if (!p) return raw == null ? '' : String(raw);
  const dt = new Date(p.y, p.m - 1, p.d);
  return `${p.y}/${p.m}/${p.d}${withDow ? `（${DOW_JP[dt.getDay()]}）` : ''}`;
};

export { fmtDue };
