import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertUsdRangeToCny,
  formatDualPrice,
  isStaleDate,
  estimateRequiredVram,
  recommendGpuTiers,
  stableConfigId,
  validateCatalog,
} from '../engine.mjs';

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
  const tensorParallel = { ...qwen32bInt4, modelBaseVramGb: 60 };
  const tiers = recommendGpuTiers(tensorParallel, { contextTokens: 8000, concurrency: 1 }, testGpus);
  assert.deepEqual(tiers.minimum, { gpuIds: ['gpu-48', 'gpu-48'], totalVramGb: 96 });
});

test('does not sum dual GPU memory when model lacks verified parallelism', () => {
  const noParallel = { ...qwen32bInt4, modelBaseVramGb: 40, parallelism: ['single'] };
  const tiers = recommendGpuTiers(noParallel, { contextTokens: 8000, concurrency: 1 }, testGpus);
  assert.equal(tiers.minimum.gpuIds.length, 1);
  assert.equal(tiers.minimum.gpuIds[0], 'gpu-48');
});
