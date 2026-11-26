// 目的: 「裏方(画面なし) → 写真・ファイルを Cloud Storage へ上げる」 data URL の写真・PDF などを Firebase の Cloud Storage へ上げて URL にする
// 入力: base64DataUrl・pathHint(PDF などは ext)
// 出力: ダウンロード URL(失敗時の返し方は本文のまま)
// 呼ぶ人: src/App.jsx(写真の登録・テンプレの画像/PDF)・動画から写真を切り出す窓
// 触る外の物: Cloud Storage へのアップロード(artifacts/<アプリ名 APP_DATA_ID>/<pathHint>/ 配下だけに書く)・Storage の口は最初の1回だけ作って覚える
// 確かめ方: npm test・verify-move-proof・アップロードの実通信はエミュレータの前後比較では外への通信を止める(実機未確認)
// 🚚 2026-11-27 部品検査の App.jsx から移動だけ(本文は1文字も変えていない)。直す時は別のコミット。

import { getStorage, ref as storageRef, uploadString, getDownloadURL } from 'firebase/storage';
import { APP_DATA_ID } from './dataWindow.js';

let _storageInstance = null;

const getStorageInstance = () => {
  if (_storageInstance) return _storageInstance;
  try {
    _storageInstance = getStorage();
  } catch (e) {
    console.warn('Storage init failed', e);
  }
  return _storageInstance;
};

const uploadImageToStorage = async (base64DataUrl, pathHint = 'images') => {
  // 100KB 未満なら base64 維持（小さい画像は Storage より直保存の方が早い）
  if (!base64DataUrl || typeof base64DataUrl !== 'string') return base64DataUrl;
  if (!base64DataUrl.startsWith('data:')) return base64DataUrl; // 既に URL
  const sizeKB = base64DataUrl.length / 1024;
  if (sizeKB < 100) return base64DataUrl;
  try {
    const storage = getStorageInstance();
    if (!storage) return base64DataUrl;
    const fileId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}.jpg`;
    const ref = storageRef(storage, `artifacts/${APP_DATA_ID}/${pathHint}/${fileId}`);
    await uploadString(ref, base64DataUrl, 'data_url');
    const url = await getDownloadURL(ref);
    return url;
  } catch (e) {
    console.warn('Image upload failed, falling back to base64', e);
    return base64DataUrl;
  }
};

// PDF など画像以外のファイルを Cloud Storage へ。data URL から contentType を保持してアップロード。
// 失敗時は null を返す (PDF を base64 のまま Firestore に入れると 1MB 上限を超えるため、base64 へはフォールバックしない)。
const uploadFileToStorage = async (base64DataUrl, pathHint = 'files', ext = 'bin') => {
  if (!base64DataUrl || typeof base64DataUrl !== 'string') return base64DataUrl;
  if (!base64DataUrl.startsWith('data:')) return base64DataUrl; // 既に URL
  try {
    const storage = getStorageInstance();
    if (!storage) return null;
    const fileId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}.${ext}`;
    const ref = storageRef(storage, `artifacts/${APP_DATA_ID}/${pathHint}/${fileId}`);
    await uploadString(ref, base64DataUrl, 'data_url');
    return await getDownloadURL(ref);
  } catch (e) {
    console.warn('File upload failed', e);
    return null;
  }
};

export { uploadImageToStorage, uploadFileToStorage };
