import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertUsdRangeToCny,
  formatDualPrice,
  isStaleDate,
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
