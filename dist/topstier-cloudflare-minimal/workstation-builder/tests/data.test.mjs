import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateCatalog, isStaleDate } from '../engine.mjs';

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
