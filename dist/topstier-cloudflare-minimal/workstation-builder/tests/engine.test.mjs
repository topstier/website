import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertUsdRangeToCny,
  compatibleAlternatives,
  formatDualPrice,
  isStaleDate,
  estimateRequiredVram,
  estimatePower,
  evaluateCompatibility,
  recommendGpuTiers,
  recommendWorkstationTiers,
  profileFromScenario,
  rankModels,
  stableConfigId,
  validateCatalog,
} from '../engine.mjs';
import { activeStepIndex, initialState, reduceState } from '../app.js';

test('home assistant profile favors local multimodal and quiet operation', () => {
  const profile = profileFromScenario('home-assistant', ['privacy', 'always-on', 'vision']);
  assert.deepEqual(profile.tasks.sort(), ['text', 'vision']);
  assert.equal(profile.localOnly, true);
  assert.equal(profile.alwaysOn, true);
  assert.equal(profile.quietPriority, true);
});

test('rankModels excludes unsupported tasks', () => {
  const models = [
    { id: 'text', tasks: ['text'], maxContextTokens: 32768, modelBaseVramGb: 8 },
    { id: 'vision', tasks: ['text', 'vision'], maxContextTokens: 32768, modelBaseVramGb: 12 },
  ];
  assert.equal(rankModels(models, { tasks: ['text', 'vision'], contextTokens: 16000 })[0].id, 'vision');
});

test('rankModels changes order and reasons for matching scenario tags', () => {
  const models = [
    { id: 'home-fit', tasks: ['text'], maxContextTokens: 32768, modelBaseVramGb: 12, sceneTags: ['home-assistant'] },
    { id: 'office-fit', tasks: ['text'], maxContextTokens: 32768, modelBaseVramGb: 8, sceneTags: ['office'] },
  ];
  const home = rankModels(models, profileFromScenario('home-assistant'));
  const office = rankModels(models, profileFromScenario('office'));
  assert.deepEqual(home.map((model) => model.id), ['home-fit', 'office-fit']);
  assert.deepEqual(office.map((model) => model.id), ['office-fit', 'home-fit']);
  assert.ok(home[0].reasons.includes('匹配场景：home-assistant'));
  assert.ok(office[0].reasons.includes('匹配场景：office'));
});

test('reducer advances a selected scenario through model and tier choices', () => {
  const scenario = reduceState(initialState(), { type: 'select-scenario', id: 'office' });
  assert.deepEqual(scenario, { ...initialState(), scenarioId: 'office' });
  const model = reduceState(scenario, { type: 'select-model', id: 'qwen-32b-int4' });
  assert.equal(model.step, 'tier');
  const build = { gpuIds: ['gpu-rtx-5090-32'] };
  const tier = reduceState(model, { type: 'select-tier', id: 'performance', build });
  assert.deepEqual(tier.selected, build);
  assert.equal(tier.step, 'components');
});

test('reducer preserves state for an unavailable step and resets a build', () => {
  const state = { ...initialState(), scenarioId: 'creator', modelPresetId: 'qwen-14b-int4', dirty: true };
  assert.deepEqual(reduceState(state, { type: 'go-step', step: 'nope' }), state);
  assert.deepEqual(reduceState(state, { type: 'reset-build' }), initialState());
});

test('five-step progress keeps scenario questions at the first step', () => {
  assert.equal(activeStepIndex(initialState()), 0);
  const scenario = reduceState(initialState(), { type: 'select-scenario', id: 'office' });
  assert.equal(activeStepIndex(scenario), 0);
  assert.equal(activeStepIndex({ ...scenario, step: 'model' }), 1);
  assert.equal(activeStepIndex({ ...scenario, step: 'tier' }), 2);
  assert.equal(activeStepIndex({ ...scenario, step: 'components' }), 3);
  assert.equal(activeStepIndex({ ...scenario, step: 'result' }), 4);
});

test('validateCatalog reports duplicate ids and missing required fields', () => {
  const errors = validateCatalog({
    models: [{ id: 'm1', family: 'Qwen' }, { id: 'm1', family: 'Qwen' }],
    components: [{ id: 'gpu-1', type: 'gpu' }],
    referenceImages: [],
    exchangeRates: { base: 'USD', quote: 'CNY', rate: 7.2, updatedAt: '2026-08-28' },
  });
  assert.ok(errors.some((error) => error.includes('duplicate id: m1')));
  assert.ok(errors.some((error) => error.includes('modelBaseVramGb')));
});

test('validateCatalog rejects unsafe runtime data and broken recipe references', () => {
  const model = {
    id: 'm1', family: 'Qwen', name: 'Model', version: '1.0', parameterCountB: 7,
    releaseDate: '2025-01-01', quantization: 'Q4_K_M', engine: 'llama.cpp', tasks: ['text'],
    modelBaseVramGb: 5, frameworkOverheadGb: 1, kvCacheGbPer1k: .01, sceneTags: ['office'],
    maxContextTokens: 8192, maxConcurrency: 4, parallelism: ['single'], sourceUrl: 'https://example.com/model',
    updatedAt: '2026-08-28', artifact: { url: 'https://example.com/model-q4.gguf', format: 'GGUF', bits: 4, verifiedAt: '2026-08-28' },
    evidence: {
      vram: { sourceUrl: 'https://example.com/vram', method: 'measured', verifiedAt: '2026-08-28' },
      kvCache: { sourceUrl: 'https://example.com/kv', method: 'derived from architecture', verifiedAt: '2026-08-28' },
      engine: { sourceUrl: 'https://example.com/engine', method: 'compatibility matrix', verifiedAt: '2026-08-28' },
      parallelism: { sourceUrl: 'https://example.com/parallel', method: 'single GPU only', verifiedAt: '2026-08-28', verifiedModes: ['single'] },
    },
  };
  const component = {
    id: 'gpu-a', type: 'gpu', vendor: 'NVIDIA', model: 'GPU', sourceUrl: 'https://example.com/gpu',
    vramGb: 16, tgpW: 100, transientFactor: 1.2, maxCount: 2, lengthMm: 200, heightMm: 100,
    heightClass: 'full-height', slots: 2, minPcieLanes: 8, powerConnector: '12V-2x6',
    price: { minUsd: 200, maxUsd: 100, region: 'US', sourceName: 'snapshot', sourceUrl: null, updatedAt: 'not-a-date' },
  };
  const errors = validateCatalog({
    models: [model], components: [component], referenceImages: [],
    exchangeRates: { base: 'USD', quote: 'CNY', rate: Infinity, sourceName: 'FX', sourceUrl: 'bad', updatedAt: '2026-08-28' },
    rules: { tierHeadroom: { minimum: .1, balanced: .25, performance: .4 }, recipes: { minimum: { cpuId: 'missing' } } },
  });
  for (const fragment of ['finite positive rate', 'invalid price range', 'invalid price updatedAt', 'missing component reference']) {
    assert.ok(errors.some((error) => error.includes(fragment)), fragment);
  }
});

test('stableConfigId is deterministic and user-facing', () => {
  const state = { modelPresetId: 'qwen-32b-int4', selected: { gpu: ['gpu-5090'] } };
  assert.equal(stableConfigId(state, '2026.08.28'), stableConfigId(state, '2026.08.28'));
  assert.match(stableConfigId(state, '2026.08.28'), /^TS-WK-[A-Z0-9]{6}$/);
});

test('converts USD range to CNY and rounds to nearest hundred', () => {
  const price = { minUsd: 4800, maxUsd: 5600 };
  const fx = { base: 'USD', quote: 'CNY', rate: 7.2, updatedAt: '2026-08-28' };
  assert.deepEqual(convertUsdRangeToCny(price, fx), { minCny: 34600, maxCny: 40300 });
  assert.equal(formatDualPrice(price, fx), '$4,800–5,600 / ¥34,600–40,300');
});

test('detects stale FX data without hiding USD', () => {
  assert.equal(isStaleDate('2026-06-01', 30, new Date('2026-08-28T00:00:00Z')), true);
  assert.equal(formatDualPrice({ minUsd: 1000, maxUsd: 1200 }, null), '$1,000–1,200 / 汇率待更新');
});

const qwen32bInt4 = {
  id: 'qwen-32b-int4',
  modelBaseVramGb: 20,
  frameworkOverheadGb: 2,
  kvCacheGbPer1k: 0.25,
  parallelism: ['single', 'tensor'],
};

const testGpus = [
  { id: 'gpu-24', vramGb: 24, maxCount: 2 },
  { id: 'gpu-32', vramGb: 32, maxCount: 2 },
  { id: 'gpu-48', vramGb: 48, maxCount: 2 },
];

test('estimates VRAM from baseline, framework, context and concurrency', () => {
  assert.equal(estimateRequiredVram(qwen32bInt4, { contextTokens: 8000, concurrency: 1 }), 24);
});

test('creates minimum, balanced and performance tiers with headroom', () => {
  const tiers = recommendGpuTiers(qwen32bInt4, { contextTokens: 8000, concurrency: 1 }, testGpus);
  assert.equal(tiers.minimum.gpuIds[0], 'gpu-32');
  assert.equal(tiers.balanced.gpuIds[0], 'gpu-32');
  assert.equal(tiers.performance.gpuIds[0], 'gpu-48');
});

test('uses two GPUs only when the model declares verified parallelism', () => {
  const tensorParallel = {
    ...qwen32bInt4, modelBaseVramGb: 60,
    evidence: { parallelism: { verifiedModes: ['tensor'], sourceUrl: 'https://example.com/tensor', method: 'two GPU test', verifiedAt: '2026-08-28' } },
  };
  const tiers = recommendGpuTiers(tensorParallel, { contextTokens: 8000, concurrency: 1 }, testGpus);
  assert.equal(tiers.minimum.gpuCount, 2);
  assert.equal(tiers.minimum.perGpuVramGb, 48);
  assert.equal(tiers.minimum.executionMode, 'tensor');
  assert.match(tiers.minimum.memoryLimitation, /不构成统一显存池/);
});

test('does not recommend two GPUs without field-level parallel execution evidence', () => {
  const unverified = { ...qwen32bInt4, modelBaseVramGb: 60, parallelism: ['single', 'tensor'] };
  const tiers = recommendGpuTiers(unverified, { contextTokens: 8000, concurrency: 1 }, testGpus);
  assert.equal(tiers.minimum, null);
  assert.equal(tiers.outOfScope, true);
});

test('marks a no-parallelism model out of scope when 48 GB misses 10% headroom', () => {
  const noParallel = { ...qwen32bInt4, modelBaseVramGb: 40, parallelism: ['single'] };
  const tiers = recommendGpuTiers(noParallel, { contextTokens: 8000, concurrency: 1 }, testGpus);
  assert.equal(tiers.minimum, null);
  assert.equal(tiers.outOfScope, true);
});

const compatibilityById = new Map([
  ['gpu', { id: 'gpu', type: 'gpu', family: 'NVIDIA GeForce RTX', vramGb: 48, maxCount: 2, tgpW: 575, transientFactor: 1.25, slots: 2, lengthMm: 304, heightMm: 137, heightClass: 'full-height', minPcieLanes: 8, powerConnector: '12V-2x6' }],
  ['cpu', { id: 'cpu', type: 'cpu', socket: 'AM5', peakW: 230, memoryChannels: 2 }],
  ['mb', { id: 'mb', type: 'motherboard', socket: 'AM5', pcieSlots: 1, gpuSlots: [{ position: 1, electricalLanes: 16 }], availableCpuPcieLanes: 16, memoryType: 'DDR5', memorySlots: 4, memoryChannels: 2, maxMemoryGb: 192, supportedMemoryBuffering: ['UDIMM'], supportedEcc: [false, true], formFactor: 'ATX' }],
  ['ram', { id: 'ram', type: 'memory', memoryType: 'DDR5', buffering: 'UDIMM', ecc: false, capacityGb: 64, moduleCount: 2, channelCount: 2, watts: 24 }],
  ['ssd', { id: 'ssd', type: 'storage', watts: 10 }],
  ['psu', { id: 'psu', type: 'psu', ratedW: 1200, efficiency: 0.92, connectors: { '12V-2x6': 1 }, atxVersion: 3.1 }],
  ['case', { id: 'case', type: 'case', maxGpuLengthMm: 360, maxGpuHeightMm: null, supportedGpuHeightClasses: ['full-height'], maxGpuSlots: 4, motherboardForms: ['ATX'], maxCpuCoolerHeightMm: 180, radiatorMounts: { front: 420, top: 360 } }],
  ['cooler', { id: 'cooler', type: 'cooler', sockets: ['AM5'], coolerType: 'air', heightMm: 168, thermalCapacityW: 280, watts: 12 }],
]);
const compatibilityBuild = { gpuIds: ['gpu'], cpuId: 'cpu', motherboardId: 'mb', memoryId: 'ram', storageId: 'ssd', psuId: 'psu', caseId: 'case', coolerId: 'cooler' };
const compatibilityRules = { otherBaseW: 60, sustainedPsuUtilization: 0.8, wallRangePct: 0.05 };
const compatibilityCheck = (result, code) => result.checks.find((check) => check.code === code);

test('separates DC load, wall power and recommended PSU', () => {
  const power = estimatePower(compatibilityBuild, compatibilityById, compatibilityRules);
  assert.equal(power.sustainedDcW, 911);
  assert.equal(power.recommendedPsuW, 1200);
  assert.ok(power.wallPowerMinW < power.wallPowerMaxW);
  assert.equal(power.ratedHeadroomW, 289);
  assert.equal(power.peakHeadroomW, 145);
  assert.equal(power.ratedHeadroomPct, 31.7);
});

test('blocks RDIMM, ECC, capacity, channel and module conflicts independently', () => {
  const cases = [
    ['memory-buffering', { buffering: 'RDIMM' }],
    ['memory-ecc', { ecc: 'unsupported' }],
    ['memory-capacity', { capacityGb: 256 }],
    ['memory-channels', { channelCount: 4 }],
    ['memory-modules', { moduleCount: 8 }],
  ];
  for (const [code, change] of cases) {
    const byId = new Map(compatibilityById);
    byId.set('ram', { ...byId.get('ram'), ...change });
    assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, byId, compatibilityRules), code).status, 'blocked', code);
  }
});

test('checks GPU height, PCIe lanes and obstruction as separate physical constraints', () => {
  const cases = [
    ['gpu-height', 'case', { maxGpuHeightMm: 120 }],
    ['pcie-electrical-width', 'mb', { gpuSlots: [{ position: 1, electricalLanes: 4 }] }],
    ['pcie-lanes', 'mb', { availableCpuPcieLanes: 4 }],
  ];
  for (const [code, id, change] of cases) {
    const byId = new Map(compatibilityById);
    byId.set(id, { ...byId.get(id), ...change });
    assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, byId, compatibilityRules), code).status, 'blocked', code);
  }
  const dual = new Map(compatibilityById);
  dual.set('mb', { ...dual.get('mb'), pcieSlots: 2, gpuSlots: [{ position: 1, electricalLanes: 8 }, { position: 2, electricalLanes: 8 }], availableCpuPcieLanes: 16 });
  dual.set('psu', { ...dual.get('psu'), ratedW: 2000, connectors: { '12V-2x6': 2 } });
  dual.set('case', { ...dual.get('case'), maxGpuSlots: 8 });
  const obstruction = evaluateCompatibility({ ...compatibilityBuild, gpuIds: ['gpu', 'gpu'] }, dual, compatibilityRules);
  assert.equal(compatibilityCheck(obstruction, 'pcie-slot-obstruction').status, 'blocked');
});

test('checks PSU ATX generation, radiator placement and air-cooler height independently', () => {
  const oldPsu = new Map(compatibilityById);
  oldPsu.set('psu', { ...oldPsu.get('psu'), atxVersion: '2.4' });
  assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, oldPsu, compatibilityRules), 'psu-atx-version').status, 'blocked');
  const tallAir = new Map(compatibilityById);
  tallAir.set('cooler', { ...tallAir.get('cooler'), heightMm: 190 });
  assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, tallAir, compatibilityRules), 'air-cooler-height').status, 'blocked');
  const aio = new Map(compatibilityById);
  aio.set('cooler', { ...aio.get('cooler'), coolerType: 'aio', radiatorSizeMm: 480, allowedRadiatorPositions: ['top'], heightMm: null });
  assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, aio, compatibilityRules), 'radiator-position').status, 'blocked');
});

test('missing compatibility metadata consistently downgrades the corresponding check to review', () => {
  for (const [code, id, field] of [
    ['memory-buffering', 'mb', 'supportedMemoryBuffering'], ['gpu-height', 'case', 'supportedGpuHeightClasses'],
    ['pcie-electrical-width', 'mb', 'gpuSlots'], ['psu-atx-version', 'psu', 'atxVersion'],
    ['air-cooler-height', 'case', 'maxCpuCoolerHeightMm'],
  ]) {
    const byId = new Map(compatibilityById);
    byId.set(id, { ...byId.get(id), [field]: null });
    assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, byId, compatibilityRules), code).status, 'review', code);
  }
});

test('full workstation tiers use distinct recipes and evaluate price, power and compatibility', () => {
  const components = [...compatibilityById.values(),
    { ...compatibilityById.get('cpu'), id: 'cpu-pro', socket: 'sTR5', peakW: 350 },
    { ...compatibilityById.get('mb'), id: 'mb-pro', socket: 'sTR5', formFactor: 'CEB' },
    { ...compatibilityById.get('ram'), id: 'ram-pro', buffering: 'RDIMM', ecc: true },
  ].map((item) => ({ ...item, vendor: item.vendor ?? 'Vendor', model: item.model ?? item.id, sourceUrl: 'https://example.com/item', price: item.price ?? { minUsd: 100, maxUsd: 120, region: 'US', sourceName: 'price', sourceUrl: 'https://example.com/price', updatedAt: '2026-08-28' } }));
  const rules = {
    ...compatibilityRules,
    recipes: {
      minimum: { cpuId: 'cpu', motherboardId: 'mb', memoryId: 'ram', storageId: 'ssd', psuId: 'psu', caseId: 'case', coolerId: 'cooler', performanceGrade: '入门', tradeoff: '预算优先' },
      balanced: { cpuId: 'cpu', motherboardId: 'mb', memoryId: 'ram', storageId: 'ssd', psuId: 'psu', caseId: 'case', coolerId: 'cooler', performanceGrade: '均衡', tradeoff: '静音与扩展平衡' },
      performance: { cpuId: 'cpu-pro', motherboardId: 'mb-pro', memoryId: 'ram-pro', storageId: 'ssd', psuId: 'psu', caseId: 'case', coolerId: 'cooler', performanceGrade: '专业', tradeoff: '吞吐优先' },
    },
  };
  const tiers = recommendWorkstationTiers(qwen32bInt4, { contextTokens: 8000, concurrency: 1 }, components, rules);
  assert.equal(tiers.outOfScope, false);
  assert.equal(tiers.performance.build.cpuId, 'cpu-pro');
  assert.equal(tiers.minimum.performanceGrade, '入门');
  assert.ok(tiers.minimum.totalPrice.minUsd > 0);
  assert.ok(Number.isFinite(tiers.minimum.compatibility.power.wallPowerMaxW));
});

test('blocks connector or slot conflicts and reviews missing dimensions', () => {
  assert.equal(evaluateCompatibility(compatibilityBuild, compatibilityById, compatibilityRules).status, 'valid');
  const dual = { ...compatibilityBuild, gpuIds: ['gpu', 'gpu'] };
  assert.equal(evaluateCompatibility(dual, compatibilityById, compatibilityRules).status, 'blocked');
  const missingLength = new Map(compatibilityById);
  missingLength.set('case', { ...compatibilityById.get('case'), maxGpuLengthMm: null });
  assert.equal(evaluateCompatibility(compatibilityBuild, missingLength, compatibilityRules).status, 'review');
});

test('blocks GPUs outside NVIDIA GeForce RTX or RTX PRO and builds over two cards', () => {
  const permissive = new Map(compatibilityById);
  permissive.set('mb', { ...compatibilityById.get('mb'), pcieSlots: 3 });
  permissive.set('psu', { ...compatibilityById.get('psu'), ratedW: 3000, connectors: { '12V-2x6': 3 } });
  permissive.set('amd', { ...compatibilityById.get('gpu'), id: 'amd', family: 'AMD Radeon RX' });
  const unsupported = evaluateCompatibility({ ...compatibilityBuild, gpuIds: ['amd'] }, permissive, compatibilityRules);
  assert.equal(compatibilityCheck(unsupported, 'gpu-family').status, 'blocked');
  const tooMany = evaluateCompatibility({ ...compatibilityBuild, gpuIds: ['gpu', 'gpu', 'gpu'] }, permissive, compatibilityRules);
  assert.equal(compatibilityCheck(tooMany, 'gpu-count').status, 'blocked');
});

test('blocks undersized cooler capacity and reviews missing capacity', () => {
  const undersized = new Map(compatibilityById);
  undersized.set('cooler', { ...compatibilityById.get('cooler'), thermalCapacityW: 100 });
  const undersizedResult = evaluateCompatibility(compatibilityBuild, undersized, compatibilityRules);
  assert.equal(compatibilityCheck(undersizedResult, 'cooler-capacity').status, 'blocked');
  const missingCapacity = new Map(compatibilityById);
  missingCapacity.set('cooler', { ...compatibilityById.get('cooler'), thermalCapacityW: null });
  const missingCapacityResult = evaluateCompatibility(compatibilityBuild, missingCapacity, compatibilityRules);
  assert.equal(compatibilityCheck(missingCapacityResult, 'cooler-capacity').status, 'review');
});

test('reviews missing GPU and case dimensions instead of coercing them', () => {
  const missingGpuLength = new Map(compatibilityById);
  missingGpuLength.set('gpu', { ...compatibilityById.get('gpu'), lengthMm: null });
  assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, missingGpuLength, compatibilityRules), 'gpu-length').status, 'review');
  const missingGpuSlots = new Map(compatibilityById);
  missingGpuSlots.set('gpu', { ...compatibilityById.get('gpu'), slots: null });
  assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, missingGpuSlots, compatibilityRules), 'gpu-slots').status, 'review');
  const missingCaseSlots = new Map(compatibilityById);
  missingCaseSlots.set('case', { ...compatibilityById.get('case'), maxGpuSlots: null });
  assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, missingCaseSlots, compatibilityRules), 'gpu-slots').status, 'review');
});

test('blocks two GPUs whose combined slot width exceeds the case capacity', () => {
  const constrained = new Map(compatibilityById);
  constrained.set('gpu', { ...compatibilityById.get('gpu'), slots: 2 });
  constrained.set('mb', { ...compatibilityById.get('mb'), pcieSlots: 2 });
  constrained.set('psu', { ...compatibilityById.get('psu'), ratedW: 2000, connectors: { '12V-2x6': 2 } });
  constrained.set('case', { ...compatibilityById.get('case'), maxGpuSlots: 3 });
  const dual = evaluateCompatibility({ ...compatibilityBuild, gpuIds: ['gpu', 'gpu'] }, constrained, compatibilityRules);
  assert.equal(compatibilityCheck(dual, 'gpu-slots').status, 'blocked');
});

test('validates each GPU connector type and reviews missing connector data', () => {
  const missingEightPin = new Map(compatibilityById);
  missingEightPin.set('gpu', { ...compatibilityById.get('gpu'), powerConnector: '8-pin' });
  const missingEightPinResult = evaluateCompatibility(compatibilityBuild, missingEightPin, compatibilityRules);
  assert.equal(compatibilityCheck(missingEightPinResult, 'psu-connectors').status, 'blocked');
  const missingConnector = new Map(compatibilityById);
  missingConnector.set('gpu', { ...compatibilityById.get('gpu'), powerConnector: null });
  const missingConnectorResult = evaluateCompatibility(compatibilityBuild, missingConnector, compatibilityRules);
  assert.equal(compatibilityCheck(missingConnectorResult, 'psu-connectors').status, 'review');
  const missingPsuConnectors = new Map(compatibilityById);
  missingPsuConnectors.set('psu', { ...compatibilityById.get('psu'), connectors: null });
  const missingPsuConnectorsResult = evaluateCompatibility(compatibilityBuild, missingPsuConnectors, compatibilityRules);
  assert.equal(compatibilityCheck(missingPsuConnectorsResult, 'psu-connectors').status, 'review');
});

test('compatibleAlternatives removes blocked choices and retains valid choices by price', () => {
  const alternativesById = new Map(compatibilityById);
  alternativesById.set('psu-850', {
    ...compatibilityById.get('psu'), id: 'psu-850', ratedW: 850, price: { minUsd: 150, maxUsd: 190 },
  });
  alternativesById.set('psu-1200', {
    ...compatibilityById.get('psu'), id: 'psu-1200', ratedW: 1200, price: { minUsd: 250, maxUsd: 320 },
  });
  const alternatives = compatibleAlternatives(
    'psu', ['psu-850', 'psu-1200'], { ...compatibilityBuild, psuId: 'psu-850' }, alternativesById, compatibilityRules,
  );
  assert.deepEqual(alternatives.map((item) => item.id), ['psu-1200']);
  assert.equal(alternatives[0].status, 'valid');
});

test('checks motherboard form factor against case support without assuming missing data', () => {
  const mismatch = new Map(compatibilityById);
  mismatch.set('mb', { ...compatibilityById.get('mb'), formFactor: 'CEB' });
  assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, mismatch, compatibilityRules), 'motherboard-form').status, 'blocked');
  const missing = new Map(compatibilityById);
  missing.set('case', { ...compatibilityById.get('case'), motherboardForms: null });
  assert.equal(compatibilityCheck(evaluateCompatibility(compatibilityBuild, missing, compatibilityRules), 'motherboard-form').status, 'review');
});
