import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('builder contains required landmarks and local assets', async () => {
  const html = await read('../index.html');
  assert.match(html, /lang="zh-CN"/);
  assert.match(html, /id="stepper"/);
  assert.match(html, /id="main-panel"/);
  assert.match(html, /id="summary-panel"/);
  assert.match(html, /id="live-region"[^>]*aria-live="polite"/);
  assert.match(html, /<span>01<\/span>场景/);
  assert.match(html, /<span>02<\/span>模型/);
  assert.match(html, /<span>05<\/span>方案/);
  assert.match(html, /topstier-t-symbol\.png/);
  assert.doesNotMatch(html, /cdn\.tailwindcss|unpkg|jsdelivr/);
});

test('page declares viewport, reduced motion styles and print styles', async () => {
  const [html, css] = await Promise.all([read('../index.html'), read('../styles.css')]);
  assert.match(html, /name="viewport"/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /@media\s+print/);
  assert.match(css, /:focus-visible/);
});

test('result page templates expose reference image disclaimer and exports', async () => {
  const source = await read('../app.js');
  assert.match(source, /成品外观参考，非精确 SKU 渲染/);
  assert.match(source, /formatPriceRange/);
  assert.match(source, /loading="lazy"/);
  assert.match(source, /window\.print/);
  assert.match(source, /downloadJson/);
  assert.match(source, /hi@topstier\.com/);
  for (const name of [
    'nvidia/dgx-spark.jpg', 'nvidia/rtx-6000-ada.jpg', 'nvidia/rtx-pro-6000-blackwell-server.png',
    'lenovo/thinkstation-p8-datasheet.jpg', 'asus/pro-ws-wrx90e-sage-se.png', 'asus/pro-ws-1600w.png',
  ]) {
    const file = await stat(new URL(`../assets/products/${name}`, import.meta.url));
    assert.ok(file.size > 10000, `${name} must exceed 10KB`);
  }
});

test('page uses concise title and clickable stepper buttons', async () => {
  const html = await read('../index.html');
  assert.match(html, /<title>工作站设计台 \| 极屿星智<\/title>/);
  assert.match(html, /<h1 id="builder-title">AI 工作站设计台<\/h1>/);
  for (const step of ['scenario', 'model', 'tier', 'components', 'result']) {
    assert.match(html, new RegExp(`<button[^>]*data-action="go-step"[^>]*data-step="${step}"`));
  }
  assert.match(html, /<span>03<\/span>GPU/);
  assert.match(html, /<span>04<\/span>组件/);
  assert.doesNotMatch(html, /不只是配硬件，而是设计你的个性化 AI 工作站/);
});

test('builder defines the light product-flow visual contract', async () => {
  const [html, css] = await Promise.all([read('../index.html'), read('../styles.css')]);
  assert.match(html, /name="color-scheme" content="light"/);
  assert.match(html, /topstier-t-symbol\.png/);
  assert.match(css, /--surface:\s*#(?:f[0-9a-f]{5}|fff)/i);
  assert.match(css, /\.currency-toggle\s*\{/);
  assert.match(css, /\.currency-toggle button\.is-selected/);
  assert.match(css, /\.product-card(?:\s|,|\{)/);
  assert.match(css, /\.selection-check\s*\{/);
  assert.match(css, /\.summary-panel\s*\{[\s\S]*?position:\s*sticky/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /@media\s+print/);
});

test('builder introduces a workstation guide render and keeps the result image honest', async () => {
  const [source, css] = await Promise.all([read('../app.js'), read('../styles.css')]);
  assert.match(source, /flow-guide/);
  assert.match(source, /workstation-render-v1\.png/);
  assert.match(source, /工作站布局概念渲染/);
  assert.match(css, /\.flow-guide\s*\{/);
  assert.match(css, /\.flow-guide-image\s*\{/);
});

test('builder keeps Apple-like density and a visible logo hierarchy', async () => {
  const [html, css] = await Promise.all([read('../index.html'), read('../styles.css')]);
  assert.match(html, /class="brand-symbol"/);
  assert.match(html, /topstier-t-symbol\.png/);
  assert.match(css, /\.site-header\s*\{[\s\S]*?min-height:\s*64px/);
  assert.match(css, /\.site-header\s*\{[\s\S]*?background:\s*(?:#fff|rgb\(255\s+255\s+255)/);
  assert.match(css, /\.brand\s*\{[\s\S]*?position:\s*relative[\s\S]*?z-index:\s*\d+/);
  assert.match(html, /class="brand-symbol-wrap"/);
  assert.match(css, /\.brand-symbol-wrap\s*\{[\s\S]*?overflow:\s*hidden/);
  assert.match(css, /\.brand-symbol\s*\{[\s\S]*?position:\s*absolute/);
  assert.match(css, /button\s*\{[\s\S]*?min-height:\s*36px[\s\S]*?border-radius:\s*10px/);
  assert.match(css, /\.stepper\s*\{[\s\S]*?border-bottom:\s*1px/);
  assert.match(css, /\.stepper li\s*\{[\s\S]*?border:\s*0/);
  assert.match(css, /\.component-card button,\s*\.model-card button,\s*\.tier-card button\s*\{[\s\S]*?width:\s*auto/);
  assert.match(css, /\.component-card button,\s*\.model-card button,\s*\.tier-card button\s*\{[\s\S]*?align-self:\s*flex-start/);
});
