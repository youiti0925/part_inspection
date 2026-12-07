// 作業画面(時間取り)が本体を毎秒描き直さない形になっている事を字で見る試験(秒の表示は LiveNow / OverrunLive / 表の useNow が持つ)。
// 保存の式は触らない約束の印も見る。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const APP = read('../../App.jsx');
const count = (src, s) => src.split(s).length - 1;
// 一覧(コンパクト表)の本文: 別ファイルがあればそれ・無ければ App.jsx の中の部品を切り出す
const gridSrc = () => {
  const src = fs.existsSync(new URL('../../ui/CustomCompactGrid.jsx', import.meta.url)) ? read('../../ui/CustomCompactGrid.jsx') : APP;
  const a = src.indexOf('const CustomCompactGrid = (');
  assert.ok(a >= 0, 'CustomCompactGrid が無い');
  return src.slice(a, src.indexOf('\n};\n', a));
};

test('旗は開いた時に1回読み、旗ONの時間取りは本体を毎秒描き直さない', () => {
  assert.equal(count(APP, 'const [clockOn] = useState(clockSplitFlag);'), 1);
  assert.equal(count(APP, "if (executionType === 'custom' && !clockOn) {"), 1);
  assert.equal(count(APP, "if (hasActiveNonBreakInterruption && !(clockOn && executionType === 'custom')) {"), 1);
});

test('警告音は旗OFFが timerTick・旗ONが共有の1秒', () => {
  assert.equal(count(APP, 'useEffect(() => { overrunCheck(); }, [timerTick]);'), 1);
  assert.equal(count(APP, 'subscribeTick(overrunCheck)'), 1);
});

test('秒で変わる表示は自分で今を取る', () => {
  assert.equal(count(APP, 'const myRunning = (() =>'), 0);
  assert.equal(count(APP, '<OverrunLive '), 1);
  assert.equal(count(APP, 'liveSecOf(task)'), 0);
  assert.equal(count(APP, 'Math.floor((Date.now() - task.reworkStartTime) / 1000)'), 0);
  assert.equal(count(APP, '(t.duration || 0) + Math.floor((Date.now() - t.startTime) / 1000)'), 0);
  assert.equal(count(APP, '{formatTime(i.duration)}'), 1, '残るのは順番実行の帯だけ');
});

test('一覧の表は作業画面から liveTick を渡した時だけ自分で毎秒描き直す', () => {
  const g = gridSrc();
  assert.equal(count(g, 'useNow(liveTick'), 1);
  assert.equal(count(g, 'Date.now()'), 0);
  assert.equal(count(g, 'liveTick = false'), 1);
  assert.equal(count(APP, 'liveTick={clockOn}'), 1);
});

test('割り込みを止める時の保存の式はそのまま', () => {
  assert.ok(APP.includes('writeInterruption(stopIntEntry(cur), cur);'));
});
