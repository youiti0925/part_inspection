// 目的: 「書き出し・集計・履歴 → 日付(年-月-日)と CSV 1マスの文字」 日付を YYYY-MM-DD にし、CSV に書く1マスを引用符で守る
// 入力: 日付(Date か日時)・マスの値
// 出力: YYYY-MM-DD の文字・CSV の1マスの文字
// 呼ぶ人: src/App.jsx(書き出し・履歴・集計・月報など)
// 触る外の物: なし(純粋な計算)
// 確かめ方: npm test・verify-move-proof。
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。


// 画像を Cloud Storage にアップロードして URL を返す。失敗時は base64 のまま返す (フォールバック)
// 既存データ (base64 直保存) と互換: <img src={...}> は URL/base64 両方扱える
// ローカル日付文字列 (UTC変換しない。JST で 1 日ズレるのを防ぐ)。日付の絞り込み・集計・納期計算に使う。
// ※ ダウンロードファイル名等は従来通り UTC でも実害がないため置換不要。
const localYMD = (d) => { const x = (d instanceof Date) ? d : new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };

// CSVセルのエスケープ。カンマ/引用符/改行を含む値(品名・指図名のユーザー入力や toLocaleString のカンマ)を
// 正しく引用し、列ずれ・破損を防ぐ。RFC4180準拠(" は "" にエスケープ)。
const csvCell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export { localYMD, csvCell };
