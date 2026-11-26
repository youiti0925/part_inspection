// 目的: 「分析 → 改善ヒント → AI 深掘り分析」 Gemini に集計を渡して深い洞察を取得し表示する欄
// 入力: payload(集計済みの分析データ)
// 出力: 描いた欄・Gemini の返事(読むだけ・保存はしない)
// 呼ぶ人: src/App.jsx(分析画面 AnalysisView の改善ヒントタブ)
// 触る外の物: Gemini への通信(プロキシ経由・platform/geminiProxy.js)。鍵はこのファイルに無い
// 確かめ方: npm test・verify-move-proof・verify-no-browser-api-key(鍵の文字が 0)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState } from 'react';
import { Bot, Loader2, Zap, AlertCircle, Target, Activity } from 'lucide-react';
import { callGeminiViaProxy } from '../../platform/geminiProxy.js';

// === AI 深掘り分析: 改善ヒントタブ用の汎用分析 ===
// データを Gemini に投げて、人間が気づきにくい洞察・優先アクションを抽出
const requestGeminiDeepAnalysis = async (payload, modelName = 'gemini-2.5-flash') => {
  const prompt = `製造現場の検査アプリの時間取りデータを分析します。
以下のデータから、現場改善に役立つ深い洞察と優先アクションを抽出してください。

【1. 不要工程候補 (該当なし率高 / 形骸化検出)】
${JSON.stringify(payload.removalCandidates || [], null, 2)}

【2. 作業者スキル差 (同工程の作業者別時間差)】
${JSON.stringify(payload.skillGaps || [], null, 2)}

【3. 並列実績 (自動工程×手動工程の実証ペア)】
${JSON.stringify(payload.parallelRanking || [], null, 2)}

【4. 全体統計】
${JSON.stringify(payload.stats || {}, null, 2)}

【5. 品目別 不具合・軽微不良】
${JSON.stringify(payload.modelIssues || {}, null, 2)}

【要件】
- 数字を表面的に見るだけでなく、相関や傾向を抽出してください
- 「データの裏に隠れた本質的な問題」を提示してください
- 「優先アクション (即実行できる)」を3つ以内で具体的に
- 過度に一般化せず、データに根拠を持って書いてください
- 日本語で。製造現場で使う言葉で

JSON で次の形式で返してください:
{
  "topInsights": [
    { "title": "<タイトル>", "evidence": "<データ根拠>", "implication": "<示唆/原因仮説>", "severity": "high|mid|low" }
  ],
  "priorityActions": [
    { "action": "<具体アクション>", "expectedImpact": "<期待効果>", "effort": "<工数感>" }
  ],
  "hiddenIssues": [
    { "issue": "<隠れた問題>", "detection": "<どう気付いたか>" }
  ],
  "summary": "<3行で全体総括>"
}`;
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
  };
  const j = await callGeminiViaProxy(body, modelName);
  const text = j.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini から空のレスポンスが返りました');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Gemini の応答を JSON として解釈できませんでした（不正な形式）');
  }
};

// Advanced Analysis View
// === AI 深掘り分析セクション ===
// 改善ヒントタブ内に表示される。Gemini を呼んで深い洞察を取得・表示
const AIDeepAnalysisSection = ({ payload }) => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const handleRun = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await requestGeminiDeepAnalysis(payload);
      setResult(r);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="bg-gradient-to-br from-purple-50 to-indigo-50 rounded-xl shadow-sm border-2 border-indigo-200 p-5">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-lg font-bold text-indigo-900 flex items-center gap-2"><Bot className="w-5 h-5 text-purple-600"/> 🤖 AI 深掘り分析 (Gemini)</h3>
          <div className="text-xs text-slate-600 mt-1">下のデータを Gemini に渡して、人間が気づきにくい相関・隠れた問題・優先アクションを抽出します</div>
        </div>
        <button
          onClick={handleRun}
          disabled={loading}
          className={`px-4 py-2 rounded-lg font-bold text-sm flex items-center gap-2 shadow ${loading ? 'bg-slate-300 text-slate-500' : 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:shadow-lg text-white'}`}
        >
          {loading ? <><Loader2 className="w-4 h-4 animate-spin"/> 解析中...</> : result ? <><Zap className="w-4 h-4"/> 再分析</> : <><Bot className="w-4 h-4"/> AI 分析を実行</>}
        </button>
      </div>
      {error && (
        <div className="bg-rose-50 border border-rose-300 rounded-lg p-3 text-sm text-rose-800">
          <div className="font-bold">❌ エラー</div>
          <div className="text-xs mt-1">{error}</div>
          {error.includes('VITE_GEMINI_PROXY_URL') && (
            <div className="text-xs mt-2 bg-white p-2 rounded border border-rose-200">
              💡 .env ファイルに <code className="bg-slate-100 px-1 rounded">VITE_GEMINI_PROXY_URL=...</code>（Worker の URL）を設定してビルドし直してください。🚨AIの鍵はブラウザに置きません。
            </div>
          )}
        </div>
      )}
      {result && (
        <div className="space-y-4 mt-2">
          {/* 総括 */}
          {result.summary && (
            <div className="bg-white border-l-4 border-indigo-500 rounded-r-lg p-3 text-sm text-indigo-900">
              <div className="font-bold text-xs text-indigo-600 mb-1">📋 AI 総括</div>
              {result.summary}
            </div>
          )}
          {/* Top Insights */}
          {(result.topInsights || []).length > 0 && (
            <div>
              <div className="font-bold text-sm text-slate-700 mb-2 flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-amber-500"/> 主要な洞察</div>
              <div className="space-y-2">
                {result.topInsights.map((ins, i) => (
                  <div key={i} className={`border rounded-lg p-3 ${ins.severity === 'high' ? 'bg-rose-50 border-rose-300' : ins.severity === 'mid' ? 'bg-amber-50 border-amber-300' : 'bg-emerald-50 border-emerald-300'}`}>
                    <div className="flex items-start gap-2">
                      <span className="text-lg">{ins.severity === 'high' ? '🔴' : ins.severity === 'mid' ? '🟡' : '🟢'}</span>
                      <div className="flex-1">
                        <div className="font-bold text-sm text-slate-800">{ins.title}</div>
                        <div className="text-xs text-slate-600 mt-1"><span className="font-bold">根拠:</span> {ins.evidence}</div>
                        <div className="text-xs text-slate-700 mt-1"><span className="font-bold">示唆:</span> {ins.implication}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Priority Actions */}
          {(result.priorityActions || []).length > 0 && (
            <div>
              <div className="font-bold text-sm text-slate-700 mb-2 flex items-center gap-1.5"><Target className="w-4 h-4 text-emerald-600"/> 優先アクション</div>
              <div className="space-y-2">
                {result.priorityActions.map((act, i) => (
                  <div key={i} className="bg-emerald-50 border border-emerald-300 rounded-lg p-3">
                    <div className="flex items-start gap-2">
                      <span className="bg-emerald-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">#{i+1}</span>
                      <div className="flex-1">
                        <div className="font-bold text-sm text-emerald-900">{act.action}</div>
                        <div className="text-xs text-slate-600 mt-1">期待効果: {act.expectedImpact} · 工数感: {act.effort}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Hidden Issues */}
          {(result.hiddenIssues || []).length > 0 && (
            <div>
              <div className="font-bold text-sm text-slate-700 mb-2 flex items-center gap-1.5"><Activity className="w-4 h-4 text-purple-600"/> 隠れた問題</div>
              <div className="space-y-2">
                {result.hiddenIssues.map((h, i) => (
                  <div key={i} className="bg-purple-50 border border-purple-300 rounded-lg p-3">
                    <div className="font-bold text-sm text-purple-900">{h.issue}</div>
                    <div className="text-xs text-slate-600 mt-1">💡 検出根拠: {h.detection}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {!result && !loading && !error && (
        <div className="text-xs text-slate-500 mt-2">
          現在 {payload?.removalCandidates?.length || 0} 件の不要工程候補・{payload?.skillGaps?.length || 0} 件のスキル差・{payload?.parallelRanking?.length || 0} 件の並列実績を分析対象としています。
        </div>
      )}
    </div>
  );
};

export { AIDeepAnalysisSection };
