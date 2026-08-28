import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('builder contains required landmarks and local assets', async () => {
  const html = await read('../index.html');
  assert.match(html, /lang="zh-CN"/);
  assert.match(html, /id="stepper"/);
  assert.match(html, /id="main-panel"/);
  assert.match(html, /id="summary-panel"/);
  assert.match(html, /id="live-region"[^>]*aria-live="polite"/);
  assert.match(html, /<span>01<\/span>选择场景/);
  assert.match(html, /<span>02<\/span>选择模型/);
  assert.match(html, /<span>05<\/span>方案预览/);
  assert.match(html, /topstier-t-symbol\.png/);
  assert.doesNotMatch(html, /cdn\.tailwindcss|unpkg|jsdelivr/);
});
