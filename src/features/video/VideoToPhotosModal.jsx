// 目的: 「作業標準・テンプレ → 動画から参考写真を作る窓」 動画を選び、好きな場面を静止画(コマ)として切り出して参考写真にする(AI で説明の下書きも作れる)
// 入力: props(contextLabel・existingDescription・onApply・onClose)
// 出力: 画面(動画の再生・コマの切り出し・説明の下書き)。切り出したコマは Cloud Storage へ上げて onApply で返す。動画本体は保存しない(オブジェクト URL だけ)
// 呼ぶ人: src/App.jsx(テンプレートの編集・工程の作業標準の編集)
// 触る外の物: Cloud Storage へコマのアップロード(platform/storageUpload.js)・AI の下書きの依頼(platform/geminiFramesDraft.js)・端末の動画ファイルの選択
// 確かめ方: npm test・verify-move-proof・エミュレータでテンプレートの編集を開く(動画の窓は端末のファイル選択が要るので実機未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect, useRef } from 'react';
import { Camera, X, Loader2, Sparkles, Check } from 'lucide-react';
import { GEMINI_PROXY_URL } from '../../platform/geminiProxy.js';
import { requestGeminiFramesDraft } from '../../platform/geminiFramesDraft.js';
import { uploadImageToStorage } from '../../platform/storageUpload.js';
import { IS_ONPREM_BUILD, aiProxyUrlOr } from '../../onprem.js';   // 🏢 社内版は onprem-config.json の aiProxyUrl が優先

// 動画から資料を作るツール: 動画を選び、好きな場面を静止画(コマ)として切り出して参考写真に。AIで説明下書きも作れる。
//   動画本体は保存しない(オブジェクトURLのみ)。切り出したコマだけ Cloud Storage にアップして onApply で返す。
const VideoToPhotosModal = ({ contextLabel = '', existingDescription = '', onApply, onClose }) => {
  const [videoUrl, setVideoUrl] = useState(null);
  const videoRef = useRef(null);
  const [frames, setFrames] = useState([]); // [{ id, dataUrl, t }]
  const [desc, setDesc] = useState(existingDescription || '');
  const [aiBusy, setAiBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [applying, setApplying] = useState(false);
  // 🚨 鍵の有無ではなく **AIサーバー(Worker)の設定の有無** で押せるか決める。
  //   鍵はブラウザに置かない(2026-07 の漏洩)。ここに VITE_GEMINI_API_KEY を戻さない事。
  const hasAiKey = !!(IS_ONPREM_BUILD ? aiProxyUrlOr(GEMINI_PROXY_URL) : GEMINI_PROXY_URL);

  const pickVideo = (e) => {
    const f = e.target.files?.[0]; if (!f) { return; }
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(URL.createObjectURL(f)); setFrames([]); setMsg('');
    e.target.value = '';
  };
  const frameFromVideo = () => {
    const v = videoRef.current; if (!v || !v.videoWidth) return null;
    const c = document.createElement('canvas'); const MAX = 1100; let w = v.videoWidth, h = v.videoHeight;
    if (w > h) { if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; } } else { if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; } }
    c.width = w; c.height = h; c.getContext('2d').drawImage(v, 0, 0, w, h);
    return { dataUrl: c.toDataURL('image/jpeg', 0.8), t: v.currentTime };
  };
  const grabFrame = () => {
    const f = frameFromVideo(); if (!f) { setMsg('先に動画を再生位置に合わせてください'); return; }
    setFrames(prev => [...prev, { id: `f-${Date.now()}-${Math.round(Math.random() * 1e6)}`, ...f }]);
  };
  const autoSample = async (n = 6) => {
    const v = videoRef.current; if (!v || !v.duration || !isFinite(v.duration)) { setMsg('動画を読み込んでから実行してください'); return; }
    setMsg('コマを自動取得中…'); const wasPaused = v.paused; v.pause();
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = (v.duration * i) / (n + 1);
      // seeked が発火しないケース(既に同位置/取りこぼし)でも前進するよう、二重解決防止フラグ+保険タイムアウト付き
      await new Promise(res => {
        let done = false;
        const finish = () => { if (done) return; done = true; v.removeEventListener('seeked', on); res(); };
        const on = () => { v.removeEventListener('seeked', on); setTimeout(finish, 60); };
        if (Math.abs(v.currentTime - t) < 0.05) { setTimeout(finish, 60); return; } // 既に同位置=seeked非発火対策
        v.addEventListener('seeked', on);
        v.currentTime = t;
        setTimeout(finish, 1500); // 保険(seeked取りこぼし時も前進)
      });
      const f = frameFromVideo(); if (f) out.push({ id: `a-${Date.now()}-${i}-${Math.round(Math.random() * 1e6)}`, ...f });
    }
    if (!wasPaused) v.play();
    setFrames(prev => [...prev, ...out]); setMsg(`${out.length}コマ取得しました`);
  };
  const removeFrame = (id) => setFrames(prev => prev.filter(f => f.id !== id));
  const runAi = async () => {
    if (frames.length === 0) { setMsg('先にコマ(写真)を拾ってください'); return; }
    setAiBusy(true); setMsg('');
    try {
      const r = await requestGeminiFramesDraft(frames.map(f => f.dataUrl), contextLabel);
      const txt = (r.description || '') + (Array.isArray(r.points) && r.points.length ? `\n\n【要点】\n- ${r.points.join('\n- ')}` : '');
      setDesc(prev => (prev && prev.trim()) ? `${prev}\n\n${txt}` : txt);
      setMsg('AI下書きを反映しました（編集して確定してください）');
    } catch (e) { setMsg('AI下書き失敗: ' + (e.message || '')); }
    setAiBusy(false);
  };
  const apply = async () => {
    if (frames.length === 0 && !(desc && desc.trim())) { setMsg('写真か説明文を用意してください'); return; }
    setApplying(true); setMsg('写真を保存中…');
    try {
      const urls = [];
      for (const f of frames) urls.push(await uploadImageToStorage(f.dataUrl, 'template-video-frames'));
      onApply({ images: urls, description: desc });
      onClose();
    } catch (e) { setMsg('保存に失敗: ' + (e.message || '')); setApplying(false); }
  };
  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  return (
    <div className="fixed inset-0 z-[330] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="bg-indigo-600 text-white p-3 flex items-center justify-between shrink-0">
          <div className="font-bold flex items-center gap-2"><Camera className="w-5 h-5" /> 動画から資料を作成{contextLabel ? `（${contextLabel}）` : ''}</div>
          <button onClick={onClose} className="text-white/80 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-auto p-4 space-y-3">
          {!videoUrl ? (
            <label className="block border-2 border-dashed border-indigo-300 rounded-xl p-8 text-center cursor-pointer hover:bg-indigo-50">
              <Camera className="w-10 h-10 mx-auto text-indigo-400 mb-2" />
              <div className="font-bold text-indigo-700">動画を撮影 / 選択</div>
              <div className="text-xs text-slate-500 mt-1">作業の動画から、必要な場面を写真として切り出します（動画自体は保存しません）</div>
              <input type="file" accept="video/*" className="hidden" onChange={pickVideo} />
            </label>
          ) : (
            <>
              <video ref={videoRef} src={videoUrl} controls playsInline className="w-full max-h-[34vh] bg-black rounded-lg" />
              <div className="flex flex-wrap gap-2">
                <button onClick={grabFrame} className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-sm flex items-center gap-1.5"><Camera className="w-4 h-4" /> この場面を写真に</button>
                <button onClick={() => autoSample(6)} className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg font-bold text-sm">⚡ 自動で6コマ取得</button>
                <label className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg font-bold text-sm cursor-pointer">別の動画<input type="file" accept="video/*" className="hidden" onChange={pickVideo} /></label>
              </div>
            </>
          )}

          {frames.length > 0 && (
            <div>
              <div className="text-xs font-bold text-slate-500 mb-1">拾った写真（{frames.length}枚）— タップで削除</div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {frames.map(f => (
                  <button key={f.id} onClick={() => removeFrame(f.id)} className="relative group rounded-lg overflow-hidden border border-slate-200" title="タップで削除">
                    <img src={f.dataUrl} className="w-full h-20 object-cover" alt="コマ" />
                    <span className="absolute top-0.5 right-0.5 bg-black/60 text-white text-xs px-1 rounded">{Math.floor(f.t)}秒</span>
                    <span className="absolute inset-0 bg-rose-600/0 group-hover:bg-rose-600/30 flex items-center justify-center"><X className="w-5 h-5 text-white opacity-0 group-hover:opacity-100" /></span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-bold text-slate-500">説明文（手順・注意点）</span>
              <button onClick={runAi} disabled={aiBusy || !hasAiKey} title={hasAiKey ? '' : 'AIサーバー未設定(管理者: .env の VITE_GEMINI_PROXY_URL)'} className="text-xs font-bold px-2 py-1 rounded bg-violet-600 hover:bg-violet-700 text-white disabled:opacity-40 flex items-center gap-1">
                {aiBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />} AIで説明文を作る
              </button>
            </div>
            <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={5} placeholder="手順や注意点。AIで下書きを作って手直しできます。" className="w-full border rounded-lg p-2 text-sm" />
          </div>
          {msg && <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-2">{msg}</div>}
        </div>
        <div className="p-3 border-t flex gap-2 shrink-0">
          <button onClick={onClose} className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl font-bold text-slate-600">やめる</button>
          <button onClick={apply} disabled={applying} className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-2">{applying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} 写真{frames.length > 0 ? `${frames.length}枚` : ''}と説明を登録</button>
        </div>
      </div>
    </div>
  );
};

export { VideoToPhotosModal };
