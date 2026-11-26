// 目的: 裏方(画面なし) → 部品検査の画面比べ(K9)用の土台。エミュレータに作り物の部品ロット・作業者・テンプレを入れる。
// 入力: FIRESTORE_EMULATOR_HOST(必須・未設定なら止まる)。名前空間は parts-inspection-v1 だけ(製品・最終には書かない)
// 出力: エミュレータの artifacts/parts-inspection-v1/public/data/{workers,templates,lots,settings} に作り物。標準出力に件数
// 呼ぶ人: 人(部品の分割 段4 以降で App.jsx の宣言を移す前後に、scripts/shot-parts-k9.mjs の前に1回流す)
// 触る外の物: エミュレータの Firestore だけ。本番へは繋がらない(FIRESTORE_EMULATOR_HOST が無ければ止まり、127.0.0.1 以外でも止まる)
// 確かめ方: node scripts/shot-parts-k9.mjs を同じ版で2回撮って差 0(段3 の合格条件)
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, setDoc, connectFirestoreEmulator } from 'firebase/firestore';
import { getAuth, signInAnonymously, connectAuthEmulator } from 'firebase/auth';

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) { console.error('❌ FIRESTORE_EMULATOR_HOST が未設定です。本番へ書き込む事故を防ぐため中止します。'); process.exit(1); }
const [h, p] = HOST.split(':');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(h)) { console.error('❌ エミュレータが 127.0.0.1 ではありません。中止します。'); process.exit(1); }
const AUTH_PORT = Number(process.env.AUTH_EMULATOR_PORT || 9499);
const app = initializeApp({ projectId: 'inspection-time-c4fd3', apiKey: 'emulator-fake-key' });
const db = getFirestore(app);
connectFirestoreEmulator(db, h, Number(p));
const auth = getAuth(app);
connectAuthEmulator(auth, `http://${h}:${AUTH_PORT}`, { disableWarnings: true });
await signInAnonymously(auth);

const base = (col, id) => doc(db, 'artifacts', 'parts-inspection-v1', 'public', 'data', col, id);
const T = new Date('2026-11-14T09:00:00+09:00').getTime(); // 固定(Date.now は使わない)
const STEPS = [
  { id: 'st-prep', title: '準備', type: 'normal', targetTime: 120, executionMode: 'manual' },
  { id: 'st-auto', title: '回転自動測定開始', type: 'normal', targetTime: 600, executionMode: 'batch', workResource: 'measurement-machine' },
  { id: 'st-visual', title: '外観検査', type: 'normal', targetTime: 180, executionMode: 'manual' },
];
const lot = (id, orderNo, extra) => ({ id, orderNo, model: '🧪K9部品型式', quantity: 2, templateId: 'tpl-k9', steps: STEPS, tasks: {}, status: 'pending', location: 'inspection', executionType: 'custom', entryAt: T, createdAt: T, ...extra });
const done = (n) => ({ status: 'completed', duration: 100, startTime: null, firstStartTime: T, endTime: T + 100000, workerName: '尾田(テスト)', ...n });

await setDoc(base('workers', 'wA'), { id: 'wA', name: '尾田(テスト)', active: true });
await setDoc(base('workers', 'wB'), { id: 'wB', name: '片山(テスト)', active: true });
await setDoc(base('templates', 'tpl-k9'), { id: 'tpl-k9', name: '🧪K9部品テンプレ', steps: STEPS, updatedAt: T });
await setDoc(base('settings', 'config'), { workers: [], customTargetTimes: {}, modelGroups: [] });
await setDoc(base('lots', 'lot-k9-1'), lot('lot-k9-1', 'P9-0101', { mapZoneId: 'zone_inter_1', priority: 'urgent', dueDate: '2026-11-16' }));
await setDoc(base('lots', 'lot-k9-2'), lot('lot-k9-2', 'P9-0102', { mapZoneId: 'zone_inter_2', workerId: 'wA', status: 'processing', tasks: { 'st-prep-0': done(), 'st-prep-1': done() } }));
await setDoc(base('lots', 'lot-k9-3'), lot('lot-k9-3', 'P9-0103', { dueDate: '2026-11-25', quantity: 3 }));
await setDoc(base('lots', 'lot-k9-4'), lot('lot-k9-4', 'P9-0104', { status: 'completed', location: 'completed', completedAt: T + 3600000, tasks: { 'st-prep-0': done(), 'st-prep-1': done() } }));
console.log('✅ 部品 K9 用: workers 2 / templates 1 / lots 4(P9-0101〜P9-0104)を投入しました');
process.exit(0);
