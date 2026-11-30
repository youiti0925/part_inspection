// 目的: 「裏方(画面なし) → 動画のコマから説明の下書きを作る」 動画から切り出した写真(最大8枚)を Gemini に渡し、作業手順・注意点の説明下書きを作る
// 入力: frames(data URL の配列)・contextLabel(工程名など)・modelName
// 出力: { description, points[] }(写真から読める事実だけの下書き)
// 呼ぶ人: src/App.jsx の VideoToPhotosModal(動画から写真を切り出す窓)
// 触る外の物: Gemini への通信(Cloudflare Worker の中継 callGeminiViaProxy 経由・鍵はブラウザに置かない)
// 確かめ方: npm test・verify-move-proof・通信は実機未確認(エミュレータの前後比較では外への通信を止める)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { callGeminiViaProxy } from './geminiProxy.js';

// 動画から切り出したコマ(複数の静止画)を Gemini に渡し、作業手順・注意点の説明下書きを作る。
// frames: ['data:image/jpeg;base64,...', ...]。contextLabel: 工程名など文脈。返り: { description, points[] }
const requestGeminiFramesDraft = async (frames, contextLabel = '', modelName = 'gemini-2.5-flash') => {
  if (!frames || frames.length === 0) throw new Error('コマ(写真)がありません');
  const prompt = `これは製造業の検査・組立の作業を撮った動画から時系列順に切り出した連続写真です${contextLabel ? `（工程: ${contextLabel}）` : ''}。
作業者がこの工程を正しく行うための「作業手順・注意点の説明文」の下書きを作ってください。
- 写真から読み取れる事実だけに基づき、推測は控えめに（不明な点は書かない）。
- 現場の作業者が読む前提で、簡潔・具体的に。手順は番号付き、注意点は箇条書き。
- 日本語。誇張しない。
JSON で次の形式で返してください:
{ "description": "<手順と注意点をまとめた説明文(プレーンテキスト, 改行可)>",
  "points": ["<重要ポイントを数個>"] }`;
  const imgParts = frames.slice(0, 8).map(f => ({ inlineData: { mimeType: 'image/jpeg', data: String(f).replace(/^data:image\/\w+;base64,/, '') } }));
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }, ...imgParts] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
  };
  const j = await callGeminiViaProxy(body, modelName);
  const text = j.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini から空のレスポンスが返りました');
  try { return JSON.parse(text); } catch { return { description: text, points: [] }; }
};

export { requestGeminiFramesDraft };
