import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { componentView, initialState, renderTierView } from '../app.js';

const json = async (name) => JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8'));
const productImagePath = /^assets\/products\/[a-z0-9/_-]+\.(?:webp|jpg|png)$/;

test('commercial catalog uses professional hardware and local item thumbnails', async () => {
  const components = await json('components.json');
  assert.ok(components.platformReferences.some((item) => /DGX Spark/i.test(item.name)));
  assert.ok(components.platformReferences.some((item) => /ThinkStation P8/i.test(item.name)));
  assert.ok(components.items.every((item) => item.commercialClass === 'workstation' || item.commercialClass === 'server'));
  assert.ok(components.items.every((item) => productImagePath.test(item.image)));
  assert.ok(components.platformReferences.every((item) => productImagePath.test(item.image)));
  assert.ok(components.items.every((item) => /^https:\/\//.test(item.imageSourceUrl) && item.imageNote));
  assert.ok(components.items.filter((item) => item.type === 'gpu').every((item) => item.family === 'NVIDIA RTX PRO'));
  assert.ok(!components.items.some((item) => /GeForce|Ryzen 9|Core Ultra|FURY|VENGEANCE|RM850x|7000D|Define 7/i.test(`${item.vendor} ${item.model}`)));
});

test('component choices promote price, show a visual reference and collapse long details', async () => {
  const [components, rules, exchangeRates] = await Promise.all([
    json('components.json'), json('compatibility-rules.json'), json('exchange-rates.json'),
  ]);
  const model = { name: '商用模型', modelBaseVramGb: 8, frameworkOverheadGb: 1, kvCacheGbPer1k: 0, evidence: { parallelism: { verifiedModes: ['single'] } } };
  const selected = { ...rules.recipes.minimum, gpuIds: ['gpu-rtx-pro-4000-blackwell-24'] };
  const view = componentView({ ...initialState(), scenarioId: 'office', modelPresetId: 'qwen-7b-int4', selected }, model, { components: components.items, platformReferences: components.platformReferences, rules, exchangeRates });
  assert.match(view, /class="commercial-baseline"/);
  assert.match(view, /DGX Spark/);
  assert.match(view, /class="component-thumb"/);
  assert.match(view, /class="price-emphasis"/);
  assert.match(view, /class="option-details"/);
  assert.match(view, /查看详细规格/);
  assert.doesNotMatch(view, /imageSourceUrl|imageNote/);
  assert.doesNotMatch(view, /component-thumbs|reference-builds/);
});

test('tier choices make the active-currency total price the primary action signal', async () => {
  const [components, rules, exchangeRates] = await Promise.all([
    json('components.json'), json('compatibility-rules.json'), json('exchange-rates.json'),
  ]);
  const model = { name: '商用模型', modelBaseVramGb: 8, frameworkOverheadGb: 1, kvCacheGbPer1k: 0, parallelism: ['single'], evidence: { parallelism: { verifiedModes: ['single'] } } };
  const view = renderTierView(model, { contextTokens: 8000, concurrency: 1 }, components.items, exchangeRates, rules);
  assert.match(view, /class="tier-price"/);
  assert.match(view, /¥[0-9,]+–[0-9,]+/);
  assert.doesNotMatch(view, /价格来源|汇率来源|报价来源/);
});
