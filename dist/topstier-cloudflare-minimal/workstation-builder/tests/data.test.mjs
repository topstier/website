import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateCatalog, isStaleDate, profileFromScenario, rankModels } from '../engine.mjs';

const json = async (name) => JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8'));

test('catalog has approved scope and valid references', async () => {
  const [models, components, compatibilityRules, referenceImages, exchangeRates] = await Promise.all([
    json('models.json'), json('components.json'), json('compatibility-rules.json'),
    json('reference-images.json'), json('exchange-rates.json'),
  ]);
  assert.ok(models.items.length >= 15 && models.items.length <= 25);
  assert.ok(components.items.filter((item) => item.type === 'gpu').every((gpu) => gpu.vendor === 'NVIDIA'));
  assert.equal(compatibilityRules.maxGpuCount, 2);
  assert.equal(exchangeRates.base, 'USD');
  assert.equal(exchangeRates.quote, 'CNY');
  assert.ok(exchangeRates.rate > 0);
  assert.match(exchangeRates.sourceUrl, /^https:\/\//);
  assert.equal(isStaleDate(exchangeRates.updatedAt, 30, new Date()), false);
  assert.ok(models.items.every((model) => /^https:\/\//.test(model.sourceUrl)));
  assert.ok(models.items.every((model) => Array.isArray(model.sceneTags) && model.sceneTags.length > 0));
  assert.ok(components.items.every((item) => /^https:\/\//.test(item.sourceUrl)));
  assert.ok(components.items.every((item) => !isStaleDate(item.price.updatedAt, 90, new Date())));
  assert.ok(referenceImages.items.every((image) => /^assets\/reference-builds\/.+\.jpg$/.test(image.src)));
  assert.deepEqual(validateCatalog({
    models: models.items, components: components.items,
    referenceImages: referenceImages.items, exchangeRates,
  }), []);
});

test('catalog uses PSU-compatible GPU connector terms and the published TRX50 board form', async () => {
  const components = await json('components.json');
  const itemsById = new Map(components.items.map((item) => [item.id, item]));
  const psuConnectorTypes = new Set(components.items
    .filter((item) => item.type === 'psu')
    .flatMap((psu) => Object.keys(psu.connectors ?? {})));
  for (const gpu of components.items.filter((item) => item.type === 'gpu' && item.powerConnector != null)) {
    assert.ok(psuConnectorTypes.has(gpu.powerConnector), `${gpu.id} has no matching PSU connector type`);
  }
  assert.equal(itemsById.get('mb-pro-ws-trx50-sage').formFactor, 'CEB');
});

test('catalog scene tags make home and office recommendations distinct and explainable', async () => {
  const models = await json('models.json');
  const home = rankModels(models.items, profileFromScenario('home-assistant'));
  const office = rankModels(models.items, profileFromScenario('office'));
  assert.equal(home[0].id, 'qwen-7b-int4');
  assert.equal(office[0].id, 'deepseek-r1-distill-qwen-7b-int4');
  assert.ok(home[0].reasons.includes('匹配场景：home-assistant'));
  assert.ok(office[0].reasons.includes('匹配场景：office'));
});
