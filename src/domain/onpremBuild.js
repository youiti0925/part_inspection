// 目的: 「裏方(画面なし) → 社内版のビルドかどうか」 platform の層(src/platform/)からも読める置き場に、社内版のビルドの印を1つ置く。
// 入力: vite.config.js の define が入れるビルドの時の定数 __ONPREM__(社内版のビルドだけ true)。
// 出力: IS_ONPREM_BUILD(いつものビルドと node の試験では false)。
// 呼ぶ人: src/platform/dataWindow.js・storageUpload.js・geminiProxy.js(層の決まりで src 直下の onprem.js を読めない為)。
// 触る外の物: 何も触らない。
// 確かめ方: node --test src/domain/__tests__/onpremSplitWiring.test.mjs(src/onprem.js の IS_ONPREM_BUILD と同じ式である事)。
// ⚠ src/onprem.js の IS_ONPREM_BUILD と **同じ式** にする(片方だけ直さない)。

// eslint-disable-next-line no-undef -- __ONPREM__ は vite.config.js の define がビルドの時に置き換える
export const IS_ONPREM_BUILD = typeof __ONPREM__ !== 'undefined' && __ONPREM__ === true;
