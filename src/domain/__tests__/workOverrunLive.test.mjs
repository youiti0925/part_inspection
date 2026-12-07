// 枠ゲージと目標超過の帯を OverrunLive へ移しても、出る物が元と同じである事の試験(vite で読み込んで静的に描く)。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const server = await createServer({ root, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
after(() => server.close());
const { default: OverrunLive } = await server.ssrLoadModule('/src/workscreen/OverrunLive.jsx');

const oaCfg = { enabled: true, warnPct: 80, overPct: 100, screenEffect: true, warnColor: '#F59E0B', overColor: '#E11D48', warnBlink: 'none', overBlink: 'slow', gaugeEnabled: true, gaugeColor: '#10B981', gaugeWidth: 24, gaugeTrack: true, gaugeRotate: 'normal', gaugeCometLen: 18 };
const formatTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const render = (list, seen = []) => renderToStaticMarkup(React.createElement(OverrunLive, {
  tick: false, runningAt: (n) => { seen.push(n); return list; }, oaCfg, execFold: false, formatTime, oaBlinkCls: () => '',
})).replace(/<!-- -->/g, '');
const row = (title, sec, tgt) => ({ sIdx: 0, u: 0, title, sec, tgt, pct: sec / tgt * 100, warn: sec / tgt * 100 >= 80, over: sec >= tgt, isLot: false });

test('作業中が無ければ何も出さない・runningAt には今の時刻が渡る', () => {
  const seen = [];
  assert.equal(render([], seen), '');
  assert.ok(Math.abs(seen[0] - Date.now()) < 1000);
});

test('超過1件+警告1件: 帯の文と枠の超過色', () => {
  const html = render([row('外観', 65, 60), row('寸法', 50, 60)]);
  assert.ok(html.includes('⏰ 目標時間オーバー！：外観 #1 — 01:05 / 目標01:00 （他1件）'), html);
  assert.ok(html.includes('<svg'));
  assert.ok(html.includes('stroke="#E11D48"'));
});

test('警告だけ: まもなく目標時間と警告色', () => {
  const html = render([row('寸法', 50, 60)]);
  assert.ok(html.includes('まもなく目標時間：寸法 #1 — 00:50 / 目標01:00'), html);
  assert.ok(html.includes('stroke="#F59E0B"'));
});
