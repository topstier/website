import test from 'node:test';
import assert from 'node:assert/strict';
import { stableConfigId, validateCatalog } from '../engine.mjs';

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
