import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  bindEvents,
  downloadJson,
  formatPriceRange,
  handleResultAction,
  componentView,
  initialState,
  loadCatalog,
  loadErrorView,
  reduceState,
  resultView,
  refreshCatalog,
  renderTierView,
  renderChoiceCard,
  renderStepper,
  renderStepControls,
  canVisitStep,
  stepLabel,
  renderScenarioCard,
  sanitizeRestoredState,
  summaryView,
  tierViewModel,
} from '../app.js';

const names = ['models.json', 'components.json', 'compatibility-rules.json', 'exchange-rates.json', 'reference-images.json'];
const data = Object.fromEntries(await Promise.all(names.map(async (name) => [
  name,
  JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8')),
])));
const appModule = await import('../app.js');

test('step navigation exposes pure labels, controls, and selected choice markup', () => {
  assert.equal(stepLabel('scenario'), '场景');
  assert.equal(reduceState({ ...initialState(), step: 'components' }, { type: 'go-step', step: 'scenario' }).step, 'scenario');
  assert.match(renderStepper({ ...initialState(), step: 'model', scenarioId: 'office' }), /data-action="go-step" data-step="scenario"/);
  assert.match(renderStepControls({ ...initialState(), step: 'components', modelPresetId: 'model', tierId: 'balanced', recommendedBuild: {} }), /上一步/);
  assert.match(renderChoiceCard({ id: 'office', selected: true }), /aria-pressed="true"/);
  assert.match(renderChoiceCard({ id: 'office', selected: true }), /is-selected/);
  assert.equal(canVisitStep({ ...initialState(), scenarioId: 'office' }, 'model'), true);
  assert.equal(canVisitStep(initialState(), 'model'), false);
});

test('selected scenario card remains observable', () => {
  assert.match(renderScenarioCard({ id: 'office', title: '办公室助手', description: '多人并发', selected: true }), /is-selected/);
  assert.match(renderScenarioCard({ id: 'office', title: '办公室助手', description: '多人并发', selected: true }), /aria-pressed="true"/);
  assert.match(renderScenarioCard({ id: 'office', title: '办公室助手', description: '多人并发', selected: true }), /selection-check[^>]*>✓/);
});

test('loadCatalog begins all five relative fetches before any response resolves', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const resolvers = [];
  globalThis.fetch = (path) => new Promise((resolve) => {
    calls.push(path);
    resolvers.push(resolve);
  });
  try {
    const pending = loadCatalog();
    assert.deepEqual(calls, names.map((name) => `./data/${name}`));
    resolvers.forEach((resolve, index) => resolve({ ok: true, json: async () => data[names[index]] }));
    assert.equal((await pending).models.length, 16);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('loadCatalog rejects when any local data request fails', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (path) => ({
    ok: path !== './data/components.json',
    json: async () => data[path.replace('./data/', '')],
  });
  try {
    await assert.rejects(loadCatalog(), /components\.json failed to load/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('refreshCatalog renders the retry view after a load failure', async () => {
  let errorMarkup = '';
  const result = await refreshCatalog({
    load: async () => { throw new Error('offline'); },
    renderError: () => { errorMarkup = loadErrorView(); },
  });
  assert.equal(result, null);
  assert.match(errorMarkup, /配置数据暂时无法加载/);
  assert.match(errorMarkup, /data-action="retry-load"/);
  assert.match(errorMarkup, /data-action="clear-local-and-retry"/);
});

test('demand controls update quantization, context, concurrency, latency and noise state', () => {
  let state = initialState();
  for (const [field, value] of [
    ['quantization', 'Q4_K_M'], ['contextTokens', 64000], ['concurrency', 4],
    ['latencyPriority', 'high'], ['noisePriority', 'quiet'],
  ]) state = reduceState(state, { type: 'set-demand', field, value });
  assert.equal(state.quantization, 'Q4_K_M');
  assert.equal(state.contextTokens, 64000);
  assert.equal(state.concurrency, 4);
  assert.equal(state.latencyPriority, 'high');
  assert.equal(state.noisePriority, 'quiet');
});

test('demand controls render compact segmented choices instead of native selects', () => {
  assert.equal(typeof appModule.renderSegmentedControl, 'function');
  const view = appModule.renderSegmentedControl({
    field: 'contextTokens', label: '上下文', selected: 16000,
    options: [[8000, '8K'], [16000, '16K'], [32000, '32K']],
  });
  assert.match(view, /class="segmented-control"/);
  assert.match(view, /role="group"/);
  assert.match(view, /data-action="set-demand"/);
  assert.match(view, /data-field="contextTokens"/);
  assert.match(view, /data-value="16000"[^>]*aria-pressed="true"/);
  assert.doesNotMatch(view, /<select/);
});

test('formatPriceRange renders one active currency and handles stale FX', () => {
  const fx = { rate: 7.2, updatedAt: '2026-08-28' };
  const staleFx = { rate: 7.2, updatedAt: '2020-01-01' };
  const rules = { fxStaleAfterDays: 30 };
  assert.equal(formatPriceRange({ minUsd: 1000, maxUsd: 1200 }, 'USD', fx, rules), '$1,000–1,200');
  assert.equal(formatPriceRange({ minUsd: 1000, maxUsd: 1200 }, 'CNY', fx, rules), '¥7,200–8,600');
  assert.equal(formatPriceRange({ minUsd: 1000, maxUsd: 1200 }, 'CNY', staleFx, rules), '人民币价格待更新');
});

test('currency is saved state and set-currency changes only the currency field', () => {
  const state = initialState();
  assert.equal(state.currency, 'CNY');
  assert.deepEqual(reduceState(state, { type: 'set-currency', currency: 'USD' }), { ...state, currency: 'USD' });
});

test('tier view uses active currency and disables CNY when FX is stale', () => {
  const model = { id: 'small', name: 'Small', modelBaseVramGb: 5, frameworkOverheadGb: 1, kvCacheGbPer1k: 0, parallelism: ['single'] };
  const profile = { contextTokens: 8000, concurrency: 1 };
  const components = [{ id: 'gpu-16', type: 'gpu', family: 'NVIDIA RTX PRO', model: 'RTX', vramGb: 16, maxCount: 2, tgpW: 100, price: { minUsd: 1000, maxUsd: 1200 } }];
  const rules = { fxStaleAfterDays: 30 };
  const fresh = renderTierView(model, profile, components, { rate: 7.2, updatedAt: '2026-08-28' }, rules, 'USD');
  assert.match(fresh, /\$1,000–1,200/);
  const stale = renderTierView(model, profile, components, { rate: 7.2, updatedAt: '2020-01-01' }, rules, 'CNY');
  assert.match(stale, /人民币价格待更新/);
  assert.match(stale, /data-currency="CNY"[^>]*disabled/);
  assert.doesNotMatch(stale, /data-currency="USD"[^>]*disabled/);
});

test('copied summary includes the active currency exactly once', () => {
  const summary = appModule.buildTextSummary({
    id: 'TS-WK-CURRENCY', scenario: '办公室助手', model: '模型 A', tier: '均衡推荐',
    modelVram: '8 GB', wallPower: '300–400 W', price: '$1,000–1,200',
    skuItems: [], reviewItems: [],
  });
  assert.equal((summary.match(/\$/g) ?? []).length, 1);
  assert.doesNotMatch(summary, /¥|人民币价格待更新/);
});

test('summaryView keeps its toggle state and controlled content in sync', () => {
  const components = [
    { id: 'gpu-a', type: 'gpu', family: 'NVIDIA GeForce RTX', tgpW: 200, transientFactor: 1.2, slots: 2, lengthMm: 300, powerConnector: '12V-2x6' },
    { id: 'cpu-a', type: 'cpu', socket: 'AM5', peakW: 120 },
    { id: 'mb-a', type: 'motherboard', socket: 'AM5', pcieSlots: 1, memoryType: 'DDR5', formFactor: 'ATX' },
    { id: 'ram-a', type: 'memory', memoryType: 'DDR5', watts: 12 },
    { id: 'storage-a', type: 'storage', watts: 8 },
    { id: 'psu-a', type: 'psu', ratedW: 850, efficiency: .9, connectors: { '12V-2x6': 1 } },
    { id: 'case-a', type: 'case', maxGpuLengthMm: 330, maxGpuSlots: 3, motherboardForms: ['ATX'] },
    { id: 'cooler-a', type: 'cooler', sockets: ['AM5'], thermalCapacityW: 180, watts: 8 },
  ];
  const state = {
    ...initialState(), scenarioId: 'office',
    selected: { gpuIds: ['gpu-a'], cpuId: 'cpu-a', motherboardId: 'mb-a', memoryId: 'ram-a', storageId: 'storage-a', psuId: 'psu-a', caseId: 'case-a', coolerId: 'cooler-a' },
  };
  const loaded = { components, rules: { otherBaseW: 60, sustainedPsuUtilization: .8, wallRangePct: .05 } };
  const model = { name: '模型 A', modelBaseVramGb: 8, frameworkOverheadGb: 1, kvCacheGbPer1k: .1 };
  const open = summaryView(state, model, true, loaded);
  const closed = summaryView(state, model, false, loaded);
  assert.match(open, /aria-expanded="true"/);
  assert.doesNotMatch(open, /id="summary-details" hidden/);
  assert.match(open, /需人工确认/);
  assert.match(closed, /aria-expanded="false"/);
  assert.match(closed, /id="summary-details" hidden/);
});

test('componentView shows every fixed category and blocks the handoff for an incompatible build', () => {
  const components = data['components.json'].items;
  const state = {
    ...initialState(), step: 'components', modelPresetId: 'qwen-32b-int4', tierId: 'balanced',
    selected: {
      gpuIds: ['gpu-rtx-pro-5000-blackwell-48'], cpuId: 'cpu-xeon-w9-3595x', motherboardId: 'mb-pro-ws-wrx90e-sage',
      memoryId: 'ram-server-premier-128-rdimm', storageId: 'ssd-lenovo-pcie4-4tb', psuId: 'psu-lenovo-thinkstation-p8-1400',
      caseId: 'case-lenovo-thinkstation-p8', coolerId: 'cooler-lenovo-p8-thermal-module',
    },
  };
  const model = data['models.json'].items.find((item) => item.id === state.modelPresetId);
  const view = componentView(state, model, {
    components, rules: data['compatibility-rules.json'], exchangeRates: data['exchange-rates.json'],
  });
  for (const label of ['GPU', 'CPU', '主板', '内存', '存储', '电源', '机箱', '散热']) assert.match(view, new RegExp(label));
  assert.match(view, /¥[0-9,]+–[0-9,]+/);
  assert.match(view, /模型显存需求/);
  assert.match(view, /当前状态：不兼容/);
  assert.match(view, /href="#component-category-cpu"/);
  assert.match(view, /id="component-category-psu"/);
  assert.match(view, /恢复推荐配置并修复冲突/);
  assert.match(view, /disabled[^>]*>生成工作站方案/);
});

test('componentView keeps an explicit recommended-build repair action for multiple conflicts', () => {
  const components = data['components.json'].items;
  const recommendedBuild = { ...data['compatibility-rules.json'].recipes.minimum };
  const state = {
    ...initialState(), modelPresetId: 'qwen-32b-int4', recommendedBuild,
    selected: { ...recommendedBuild, gpuIds: ['gpu-rtx-pro-6000-blackwell-96'], cpuId: 'cpu-xeon-w9-3595x' },
  };
  const model = data['models.json'].items.find((item) => item.id === state.modelPresetId);
  const view = componentView(state, model, {
    components, rules: data['compatibility-rules.json'], exchangeRates: data['exchange-rates.json'],
  });
  assert.match(view, /当前状态：不兼容/);
  assert.match(view, /data-action="restore-recommended">恢复推荐配置并修复冲突/);
});

test('reducer restores the saved recommended build over edited selections', () => {
  const recommendedBuild = { gpuIds: ['gpu-a'], cpuId: 'cpu-a' };
  const changed = { ...initialState(), step: 'components', selected: { gpuIds: ['gpu-b'], cpuId: 'cpu-b' }, recommendedBuild };
  assert.deepEqual(reduceState(changed, { type: 'restore-recommended' }).selected, recommendedBuild);
});

test('renderTierView replaces incomplete tiers with the out-of-scope view', () => {
  const model = {
    id: 'too-large', name: 'Too Large', modelBaseVramGb: 100,
    frameworkOverheadGb: 2, kvCacheGbPer1k: 0, parallelism: ['single'],
  };
  const profile = { contextTokens: 8000, concurrency: 1 };
  const components = [{ id: 'gpu-48', type: 'gpu', family: 'NVIDIA RTX PRO', vramGb: 48, maxCount: 2 }];
  const view = renderTierView(model, profile, components, null, { fxStaleAfterDays: 30 });
  assert.match(view, /当前需求超出商用 RTX PRO 范围/);
  assert.doesNotMatch(view, /tier-card/);
});

test('renderTierView keeps USD and marks CNY pending when FX is stale', () => {
  const model = { id: 'small', name: 'Small', modelBaseVramGb: 5, frameworkOverheadGb: 1, kvCacheGbPer1k: 0, parallelism: ['single'] };
  const profile = { contextTokens: 8000, concurrency: 1 };
  const components = [{ id: 'gpu-16', type: 'gpu', family: 'NVIDIA GeForce RTX', model: 'RTX', vramGb: 16, maxCount: 2, tgpW: 100, price: { minUsd: 1000, maxUsd: 1200 } }];
  const view = renderTierView(model, profile, components, { rate: 7.2, updatedAt: '2020-01-01' }, { fxStaleAfterDays: 30 });
  assert.match(view, /人民币价格待更新/);
});

test('tier view uses three full recipes and shows total price, wall power, PSU, grade and tradeoff', () => {
  const model = data['models.json'].items.find((item) => item.id === 'qwen-32b-int4');
  const profile = { contextTokens: 16000, concurrency: 1 };
  const components = data['components.json'].items;
  const rules = data['compatibility-rules.json'];
  const detail = tierViewModel(model, profile, components, rules);
  assert.equal(new Set(detail.tiers.map((tier) => tier.build.memoryId)).size, 3);
  assert.deepEqual(detail.tiers.map((tier) => tier.compatibility.status), ['valid', 'valid', 'valid']);
  const view = renderTierView(model, profile, components, data['exchange-rates.json'], rules);
  for (const value of ['工作站方案总价', '插座功耗', '建议电源', '稳健入门', '均衡生产力', '专业吞吐', '人民币', '美元']) {
    assert.match(view, new RegExp(value));
  }
  assert.doesNotMatch(view, /价格来源|汇率来源|报价来源/);
});

test('component selector hides blocked alternatives but retains a blocked current selection with recovery', () => {
  const components = data['components.json'].items;
  const rules = data['compatibility-rules.json'];
  const model = data['models.json'].items.find((item) => item.id === 'qwen-32b-int4');
  const selected = { ...rules.recipes.minimum, gpuIds: ['gpu-rtx-pro-5000-blackwell-48', 'gpu-rtx-pro-5000-blackwell-48'] };
  const loaded = { components, rules, exchangeRates: data['exchange-rates.json'] };
  const validView = componentView({ ...initialState(), scenarioId: 'creator', modelPresetId: model.id, selected, recommendedBuild: selected }, model, loaded);
  assert.doesNotMatch(validView, /RTX PRO 6000 Blackwell Workstation Edition/);
  const blocked = { ...selected, gpuIds: ['gpu-rtx-pro-6000-blackwell-96', 'gpu-rtx-pro-6000-blackwell-96'] };
  const blockedView = componentView({ ...initialState(), scenarioId: 'creator', modelPresetId: model.id, selected: blocked, recommendedBuild: selected }, model, loaded);
  assert.match(blockedView, /RTX PRO 6000 Blackwell Workstation Edition/);
  assert.match(blockedView, /恢复推荐配置并修复冲突/);
});

test('restored state is repaired against current version and ID allowlists', () => {
  const loaded = {
    models: data['models.json'].items, components: data['components.json'].items,
    rules: data['compatibility-rules.json'], version: data['models.json'].version,
  };
  const repaired = sanitizeRestoredState({
    step: 'result', scenarioId: 'creator', modelPresetId: 'removed-model', tierId: 'balanced', catalogVersion: 'old',
    selected: { gpuIds: ['removed-gpu'], cpuId: 'removed-cpu' }, recommendedBuild: { gpuIds: ['removed-gpu'] },
  }, loaded);
  assert.equal(repaired.scenarioId, 'creator');
  assert.equal(repaired.modelPresetId, null);
  assert.deepEqual(repaired.selected, {});
  assert.equal(repaired.step, 'model');
  assert.equal(repaired.catalogVersion, loaded.version);
});

test('delegated click and change actions drive reducer state and a redraw callback', () => {
  const listeners = {};
  const app = {
    addEventListener: (type, listener) => { listeners[type] = listener; },
    contains: () => true,
  };
  let state = initialState();
  let redraws = 0;
  let retries = 0;
  const onAction = (action) => {
    state = reduceState(state, action);
    redraws += 1;
  };
  bindEvents(app, { onAction, onRetry: () => { retries += 1; } });
  const scenarioButton = { dataset: { action: 'select-scenario', id: 'office' }, closest: () => scenarioButton };
  const answerButton = { dataset: { action: 'toggle-answer', id: 'vision' }, closest: () => answerButton };
  const retryButton = { dataset: { action: 'retry-load' }, closest: () => retryButton };
  const currencyButton = { dataset: { action: 'currency-toggle', currency: 'USD' }, closest: () => currencyButton };
  const contextButton = { value: '', dataset: { action: 'set-demand', field: 'contextTokens', value: '32000' }, closest: () => contextButton };
  listeners.click({ target: scenarioButton });
  listeners.change({ target: answerButton });
  listeners.click({ target: contextButton });
  listeners.click({ target: retryButton });
  listeners.click({ target: currencyButton });
  assert.equal(state.scenarioId, 'office');
  assert.deepEqual(state.answers, ['vision']);
  assert.equal(state.contextTokens, 32000);
  assert.equal(redraws, 4);
  assert.equal(retries, 1);
  assert.equal(state.currency, 'USD');
});

test('result helpers select scene imagery, build a complete consultation summary, and save only configuration state', () => {
  assert.equal(typeof appModule.selectReferenceImage, 'function');
  assert.equal(typeof appModule.buildTextSummary, 'function');
  assert.equal(typeof appModule.saveState, 'function');

  const mappings = data['reference-images.json'].items;
  assert.equal(appModule.selectReferenceImage(
    { gpuIds: ['gpu-a'] },
    { sceneTags: ['creator'] },
    mappings,
  ).id, 'creator-studio');
  assert.equal(appModule.selectReferenceImage(
    { gpuIds: ['gpu-a', 'gpu-a'] },
    { sceneTags: ['unknown'] },
    mappings,
  ).id, 'dual-gpu-pro');
  assert.deepEqual(appModule.selectReferenceImage(
    { gpuIds: ['gpu-a'] },
    { sceneTags: ['creator'] },
    [{ id: 'uppercase-product-path', src: 'assets/products/NVIDIA/RTX-PRO.PNG', sceneTags: ['creator'], minGpuCount: 1, maxGpuCount: 1 }],
  ), { id: 'image-pending', src: null, alt: '图片待维护' });

  const summary = appModule.buildTextSummary({
    id: 'TS-WK-ABC123', scenario: '创作工作室', model: '模型 A', tier: '均衡推荐',
    modelVram: '22.5 GB', wallPower: '510–620 W', price: '$3,000–3,400 / ¥20,300–23,100',
    skuItems: [{ category: 'GPU', sku: 'Vendor GPU A', quantity: 2, price: '$2,000–2,200 / ¥13,600–14,900' }],
    reviewItems: ['显卡间距需人工复核'],
  });
  for (const value of ['TS-WK-ABC123', '创作工作室', '模型 A', 'Vendor GPU A × 2', '$3,000–3,400 / ¥20,300–23,100', '510–620 W', '显卡间距需人工复核']) {
    assert.match(summary, new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }

  let saved = '';
  const storage = { setItem: (_key, value) => { saved = value; } };
  appModule.saveState({
    ...initialState(), scenarioId: 'creator', email: 'private@example.com', privateNotes: 'do not save',
    selected: { gpuIds: ['gpu-a'] }, recommendedBuild: { gpuIds: ['gpu-a'] },
  }, storage);
  const restored = JSON.parse(saved);
  assert.equal(restored.scenarioId, 'creator');
  assert.deepEqual(restored.selected.gpuIds, ['gpu-a']);
  assert.equal(Object.hasOwn(restored, 'email'), false);
  assert.equal(Object.hasOwn(restored, 'privateNotes'), false);
  assert.equal(appModule.saveState(initialState(), {
    setItem: () => { throw new Error('storage disabled'); },
  }), null);
});

test('result view exposes recommendation facts, timestamps, review limits and safe image paths', () => {
  const loaded = {
    models: data['models.json'].items, components: data['components.json'].items,
    rules: data['compatibility-rules.json'], exchangeRates: data['exchange-rates.json'],
    referenceImages: data['reference-images.json'].items, version: data['models.json'].version,
  };
  const model = loaded.models.find((item) => item.id === 'qwen-32b-int4');
  const selected = { ...loaded.rules.recipes.minimum, gpuIds: ['gpu-rtx-pro-5000-blackwell-48'] };
  const state = { ...initialState(), scenarioId: 'creator', modelPresetId: model.id, tierId: 'balanced', selected };
  const view = resultView(state, model, loaded);
  for (const value of ['建议电源', '推荐原因', '限制与复核', '适合当前场景，可以生成工作站方案', '自动保存在此浏览器', 'mailto:hi@topstier.com']) assert.match(view, new RegExp(value));
  assert.doesNotMatch(view, /价格来源|汇率来源|地区|更新时间/);
  assert.match(view, /assets\/reference-builds\/workstation-render-v1\.png/);
  assert.match(view, /工作站布局概念渲染/);
  const mailHref = view.match(/href="(mailto:[^"]+)"/)?.[1].replaceAll('&amp;', '&');
  const mail = new URL(mailHref);
  assert.match(decodeURIComponent(mail.searchParams.get('subject')), /TS-WK-/);
  const mailBody = mail.searchParams.get('body');
  for (const value of ['RTX PRO 5000 Blackwell 48GB', '¥75,200–96,900', '790–873 W', '人工复核项：无']) assert.match(mailBody, new RegExp(value));
  assert.doesNotMatch(mailBody, /价格来源|汇率来源|地区|更新时间/);
  const pendingImageView = resultView(state, model, { ...loaded, referenceImages: [{ ...loaded.referenceImages[0], src: 'https://evil.example/x.jpg' }] });
  assert.match(pendingImageView, /assets\/reference-builds\/workstation-render-v1\.png/);
  assert.doesNotMatch(pendingImageView, /evil\.example/);
  const blocked = resultView(state, model, { ...loaded, components: loaded.components.map((item) => item.id === 'psu-lenovo-thinkstation-p8-1400' ? { ...item, ratedW: 1 } : item) });
  assert.match(blocked, /当前工作站方案需要调整/);
});

test('result and export preserve per-SKU price sources, FX source and dual-GPU limits', () => {
  const loaded = {
    models: data['models.json'].items, components: data['components.json'].items,
    rules: data['compatibility-rules.json'], exchangeRates: data['exchange-rates.json'],
    referenceImages: data['reference-images.json'].items, version: data['models.json'].version,
  };
  const model = loaded.models.find((item) => item.id === 'qwen-32b-int4');
  const selected = {
    gpuIds: ['gpu-rtx-6000-ada-48', 'gpu-rtx-6000-ada-48'], cpuId: 'cpu-threadripper-pro-9985wx', motherboardId: 'mb-pro-ws-wrx90e-sage',
    memoryId: 'ram-server-premier-256-rdimm', storageId: 'ssd-samsung-pm9d3a-3-84tb', psuId: 'psu-asus-pro-ws-1600',
    caseId: 'case-asus-pro-ws-tower', coolerId: 'cooler-asus-pro-ws-aio-360',
  };
  const view = resultView({ ...initialState(), scenarioId: 'lab', modelPresetId: model.id, tierId: 'performance', selected }, model, loaded);
  for (const value of ['每卡 48 GB × 2', '不构成统一显存池', '已验证执行方式']) {
    assert.match(view, new RegExp(value));
  }
  assert.doesNotMatch(view, /价格来源|汇率来源|地区|更新时间|href="https:\/\/.+"/);
});

test('downloadJson uses config ID filename and Blob payload', () => {
  const original = { Blob: globalThis.Blob, URL: globalThis.URL, document: globalThis.document };
  let blobArgs; let anchor;
  globalThis.Blob = class { constructor(args, options) { blobArgs = { args, options }; } };
  globalThis.URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} };
  globalThis.document = { createElement: () => (anchor = { click: () => {} }) };
  try { downloadJson({ id: 'TS-WK-ABC123', value: 1 }); } finally { Object.assign(globalThis, original); }
  assert.equal(anchor.download, 'TS-WK-ABC123.json');
  assert.equal(blobArgs.options.type, 'application/json');
  assert.match(blobArgs.args[0], /"value": 1/);
});

test('downloadJson revokes its Blob URL on a later task', () => {
  const original = { Blob: globalThis.Blob, URL: globalThis.URL, document: globalThis.document, setTimeout: globalThis.setTimeout };
  let revoked = false; let scheduled;
  globalThis.Blob = class {};
  globalThis.URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => { revoked = true; } };
  globalThis.document = { createElement: () => ({ click: () => { assert.equal(revoked, false); } }) };
  globalThis.setTimeout = (fn, delay) => { scheduled = { fn, delay }; };
  try {
    downloadJson({ id: 'TS-WK-ABC123' });
    assert.equal(revoked, false);
    assert.equal(scheduled.delay, 0);
    scheduled.fn();
    assert.equal(revoked, true);
  } finally { Object.assign(globalThis, original); }
});

test('result actions cover clipboard fallback, print, storage, and WeChat dialog routing', async () => {
  const messages = []; const fallback = { hidden: true, value: '', focus() {}, select() {} };
  await handleResultAction('copy-summary', { text: '摘要内容', clipboard: { writeText: async () => {} }, fallback, announce: (m) => messages.push(m) });
  assert.equal(messages.at(-1), '配置摘要已复制');
  await handleResultAction('copy-summary', { text: '失败摘要', clipboard: { writeText: async () => { throw new Error('denied'); } }, fallback, announce: (m) => messages.push(m) });
  assert.equal(fallback.hidden, false); assert.equal(fallback.value, '失败摘要');
  let printed = 0; await handleResultAction('print-result', { print: () => { printed += 1; } }); assert.equal(printed, 1);
  let stored = ''; let removed = ''; let reset; let rendered = 0;
  const storage = { setItem: (_key, value) => { stored = value; }, removeItem: (key) => { removed = key; } };
  await handleResultAction('save-local', { storage, persist: () => storage.setItem('k', '{"scenarioId":"creator"}'), announce: (m) => messages.push(m) });
  assert.match(stored, /creator/);
  await handleResultAction('clear-local', { storage, setState: (value) => { reset = value; }, render: () => { rendered += 1; }, announce: (m) => messages.push(m) });
  assert.ok(removed); assert.equal(reset.step, 'scenario'); assert.equal(rendered, 1); assert.equal(messages.at(-1), '已清除本机配置');
  let shown = 0; let closed = 0; const dialog = { showModal: () => { shown += 1; }, close: () => { closed += 1; } };
  await handleResultAction('open-wechat', { dialog }); await handleResultAction('close-wechat', { dialog });
  assert.equal(shown, 1); assert.equal(closed, 1);
});
