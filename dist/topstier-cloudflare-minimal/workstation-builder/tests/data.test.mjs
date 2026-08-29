import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import {
  evaluateCompatibility, isStaleDate, profileFromScenario, rankModels,
  recommendWorkstationTiers, validateCatalog,
} from '../engine.mjs';

const json = async (name) => JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8'));
const productImagePath = /^assets\/products\/[a-z0-9/_-]+\.(?:webp|jpg|png)$/;

async function assertOfficialProductImage(item, label) {
  assert.match(item.image ?? item.src ?? '', productImagePath, `${label} local product image`);
  assert.match(item.imageSourceUrl ?? '', /^https:\/\//, `${label} image source URL`);
  assert.ok(typeof item.imageNote === 'string' && item.imageNote.length > 0, `${label} image maintenance note`);
  const file = await stat(new URL(`../${item.image ?? item.src}`, import.meta.url));
  assert.ok(file.size > 10_000, `${label} image must exceed 10 KB`);
}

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
  await Promise.all([
    ...components.items.map((item) => assertOfficialProductImage(item, item.id)),
    ...components.platformReferences.map((item) => assertOfficialProductImage(item, item.id)),
    ...referenceImages.items.map((item) => assertOfficialProductImage(item, item.id)),
  ]);
  assert.deepEqual(validateCatalog({
    models: models.items, components: components.items,
    platformReferences: components.platformReferences, referenceImages: referenceImages.items, exchangeRates, rules: compatibilityRules,
  }), []);
  const unsafeComponent = { ...components.items[0], image: 'assets/reference-builds/legacy.jpg' };
  assert.ok(validateCatalog({ models: [], components: [unsafeComponent] })
    .includes(`component ${unsafeComponent.id} invalid local image path`));
  const uppercaseProductPath = { ...components.items[0], image: 'assets/products/NVIDIA/RTX-PRO.PNG' };
  assert.ok(validateCatalog({ models: [], components: [uppercaseProductPath] })
    .includes(`component ${uppercaseProductPath.id} invalid local image path`));
  assert.ok(validateCatalog({ models: [], components: components.items, referenceImages: [{
    ...referenceImages.items[0], src: 'assets/component-thumbs/legacy.svg',
  }] }).includes(`reference image ${referenceImages.items[0].id} invalid local path`));
  assert.ok(validateCatalog({ models: [], components: [], platformReferences: [{
    ...components.platformReferences[0], image: 'assets/reference-builds/legacy.jpg',
  }] }).includes(`platform reference ${components.platformReferences[0].id} invalid local path`));
});

test('every model has exact artifact and field-level deployment evidence', async () => {
  const models = await json('models.json');
  for (const model of models.items) {
    assert.match(model.artifact.url, /^https:\/\/.+(Q4|Q5|INT4|4bit)/i, `${model.id} artifact`);
    assert.ok(model.version && model.parameterCountB > 0 && /^\d{4}-\d{2}-\d{2}$/.test(model.releaseDate));
    for (const field of ['vram', 'kvCache', 'engine', 'parallelism']) {
      assert.match(model.evidence[field].sourceUrl, /^https:\/\//, `${model.id} ${field} source`);
      assert.ok(model.evidence[field].method && model.evidence[field].verifiedAt === '2026-08-28');
    }
  }
});

test('component catalog carries compatibility and traceable price metadata', async () => {
  const components = await json('components.json');
  const required = {
    gpu: ['heightMm', 'minPcieLanes'],
    motherboard: ['gpuSlots', 'availableCpuPcieLanes', 'supportedMemoryBuffering', 'supportedEcc', 'maxMemoryGb', 'memoryChannels', 'memorySlots'],
    memory: ['buffering', 'ecc', 'capacityGb', 'moduleCount', 'channelCount'],
    case: ['maxGpuSlots', 'supportedGpuHeightClasses', 'maxCpuCoolerHeightMm', 'radiatorMounts'],
    cooler: ['coolerType', 'thermalCapacityW', 'supportedCpuIds'],
  };
  for (const item of components.items) {
    for (const field of required[item.type] ?? []) assert.ok(Object.hasOwn(item, field), `${item.id}.${field}`);
    assert.ok(item.price.region && item.price.sourceName && item.price.updatedAt);
    if (item.price.sourceUrl == null) assert.match(item.price.sourceName, /snapshot|快照|no specific public official price page/i);
  }
  assert.ok(components.items.filter((item) => item.type === 'case').some((item) => Number.isFinite(item.maxGpuSlots)));
  assert.ok(components.items.filter((item) => item.type === 'cooler').some((item) => Number.isFinite(item.thermalCapacityW) || item.supportedCpuIds?.length));
});

test('real catalog blocks a cross-socket build and has valid single and dual builds', async () => {
  const [models, components, rules] = await Promise.all([json('models.json'), json('components.json'), json('compatibility-rules.json')]);
  const byId = new Map(components.items.map((item) => [item.id, item]));
  const crossSocket = {
    gpuIds: ['gpu-rtx-pro-5000-blackwell-48'], cpuId: 'cpu-xeon-w9-3595x', motherboardId: 'mb-pro-ws-wrx90e-sage',
    memoryId: 'ram-server-premier-128-rdimm', storageId: 'ssd-lenovo-pcie4-4tb', psuId: 'psu-lenovo-thinkstation-p8-1400',
    caseId: 'case-lenovo-thinkstation-p8', coolerId: 'cooler-lenovo-p8-thermal-module',
  };
  const mismatch = evaluateCompatibility(crossSocket, byId, rules);
  assert.equal(mismatch.checks.find((check) => check.code === 'cpu-socket').status, 'blocked');

  const tiers = recommendWorkstationTiers(
    models.items.find((item) => item.id === 'qwen-32b-int4'),
    profileFromScenario('creator'), components.items, rules,
  );
  assert.deepEqual(['minimum', 'balanced', 'performance'].map((tier) => tiers[tier].compatibility.status), ['valid', 'valid', 'valid']);
  assert.equal(new Set(['minimum', 'balanced', 'performance'].map((tier) => tiers[tier].build.memoryId)).size, 3);

  const dual = {
    gpuIds: ['gpu-rtx-6000-ada-48', 'gpu-rtx-6000-ada-48'], cpuId: 'cpu-threadripper-pro-9985wx', motherboardId: 'mb-pro-ws-wrx90e-sage',
    memoryId: 'ram-server-premier-256-rdimm', storageId: 'ssd-samsung-pm9d3a-3-84tb', psuId: 'psu-asus-pro-ws-1600',
    caseId: 'case-asus-pro-ws-tower', coolerId: 'cooler-asus-pro-ws-aio-360',
  };
  assert.equal(evaluateCompatibility(dual, byId, rules).status, 'valid');
});

test('context, concurrency, latency and noise signals change model or hardware recommendations', async () => {
  const [models, components, rules] = await Promise.all([json('models.json'), json('components.json'), json('compatibility-rules.json')]);
  const model = models.items.find((item) => item.id === 'qwen-32b-int4');
  const quiet = recommendWorkstationTiers(model, profileFromScenario('creator', { contextTokens: 8000, concurrency: 1, noisePriority: 'quiet' }), components.items, rules);
  const performance = recommendWorkstationTiers(model, profileFromScenario('creator', { contextTokens: 128000, concurrency: 4, noisePriority: 'performance' }), components.items, rules);
  assert.notEqual(quiet.minimum.build.coolerId, performance.minimum.build.coolerId);
  assert.notDeepEqual(quiet.performance.build.gpuIds, performance.performance.build.gpuIds);
  const wearable = rankModels(models.items, profileFromScenario('wearable', { latencyPriority: 'high' }));
  const datacenter = rankModels(models.items, profileFromScenario('datacenter', { concurrency: 8, latencyPriority: 'throughput' }));
  assert.notEqual(wearable[0].id, datacenter[0].id);
});

test('catalog uses PSU-compatible GPU connector terms and the published W790 board form', async () => {
  const components = await json('components.json');
  const itemsById = new Map(components.items.map((item) => [item.id, item]));
  const psuConnectorTypes = new Set(components.items
    .filter((item) => item.type === 'psu')
    .flatMap((psu) => Object.keys(psu.connectors ?? {})));
  for (const gpu of components.items.filter((item) => item.type === 'gpu' && item.powerConnector != null)) {
    assert.ok(psuConnectorTypes.has(gpu.powerConnector), `${gpu.id} has no matching PSU connector type`);
  }
  assert.equal(itemsById.get('mb-pro-ws-w790e-sage').formFactor, 'EEB');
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
