// 目的: 「メモ・お知らせの写真の表示」 札(imageRef)の先の写真を1枚だけ読んで出す。古い形(image に中身)はそのまま出す。読めるまでは「読み込み中」・読めなければ「読み込めませんでした」を出す(壊れた絵を見せない)
// 入力: doc(メモまたはお知らせ1件)・loadImage(札から写真を1枚読む関数)・className
// 出力: 描いた画像(または読み込み中/失敗の枠)。写真が無い doc は何も描かない
// 呼ぶ人: src/features/notes/NoteModal.jsx・src/features/notes/AnnouncementModal.jsx(メモとお知らせの両方)
// 触る外の物: loadImage(props)を呼んで写真を読む(自分では通信しない)
// 確かめ方: npm test(noteImages)・verify-move-proof・メモ/お知らせの前後比較(scripts/shot-settings-k9.mjs)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { useState, useEffect } from 'react';
import { isNoteImageRef, noteImageIdOf, hasNoteImage, displaySrcOf } from '../domain/noteImages.js';

// 📝🖼 メモ・お知らせの写真の表示(2026-08-31)。
//   新しい doc は札(imageRef)しか持たない → loadImage で note_images から1枚だけ読む。
//   古い doc は inline(image) をそのまま出す。読めるまでは「読み込み中」を出す
//   (壊れた絵を見せて「消えた」と思わせない)。
const NoteImageView = ({ doc, loadImage, className }) => {
  const ref = doc && isNoteImageRef(doc.imageRef) ? doc.imageRef : null;
  // どの札を読んだ結果か、を一緒に持つ(⚠effectの先頭で同期的にsetStateして白紙に戻す形は
  //   react-hooks/set-state-in-effect に落ちる。読んだ札と今の札が違えば「未読」と導出する)。
  const [loaded, setLoaded] = useState({ ref: null, src: null }); // src: ''=読めなかった 文字列=base64
  useEffect(() => {
    let alive = true;
    if (!ref || typeof loadImage !== 'function') return () => { alive = false; };
    loadImage(noteImageIdOf(ref))
      .then(d => { if (alive) setLoaded({ ref, src: (d && d.image) || '' }); })
      .catch(() => { if (alive) setLoaded({ ref, src: '' }); });
    return () => { alive = false; };
  }, [ref, loadImage]);
  const resolved = ref && loaded.ref === ref ? loaded.src : null; // null=まだ読めていない
  if (!hasNoteImage(doc)) return null;
  const src = displaySrcOf(doc, resolved);
  if (!src) {
    return (
      <div className={`${className || ''} bg-slate-100 text-slate-400 text-xs font-bold flex items-center justify-center px-3 py-2 min-h-10`}>
        {resolved === '' ? '📷 写真を読み込めませんでした' : '📷 写真を読み込み中…'}
      </div>
    );
  }
  return <img src={src} alt="" className={className} />;
};

export { NoteImageView };
