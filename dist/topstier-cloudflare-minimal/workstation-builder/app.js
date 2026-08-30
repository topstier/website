import {
  compatibleAlternatives,
  convertUsdRangeToCny,
  estimateRequiredVram,
  evaluateCompatibility,
  isStaleDate,
  profileFromScenario,
  rankModels,
  recommendGpuTiers,
  recommendWorkstationTiers,
  stableConfigId,
  validateCatalog,
} from './engine.mjs';

const STORAGE_KEY = 'topstier.workstation-builder.v1';
const steps = ['scenario', 'model', 'tier', 'components', 'result'];
const stepLabels = { scenario: '场景', model: '模型', tier: 'GPU', components: '组件', result: '方案' };

export function stepLabel(step) { return stepLabels[step] ?? '步骤'; }

function furthestStepIndex(current) {
  if (current?.selected?.gpuIds?.length && Object.values(buildFieldByType).every((field) => current.selected[field])) return 4;
  if (current?.recommendedBuild || current?.selected?.gpuIds?.length) return 3;
  if (current?.modelPresetId) return 2;
  if (current?.scenarioId) return 1;
  return 0;
}

export function canVisitStep(current, step) {
  const index = steps.indexOf(step);
  return index >= 0 && index <= furthestStepIndex(current);
}

const scenarios = [
  ['个人与家庭', [
    ['home-assistant', '家庭助手', '私有知识库、日常问答与视觉输入'],
    ['wearable', '随身智能', '低延迟文本交互与轻量本地推理'],
    ['creator', '创作工作室', '脚本、文案与多媒体创作辅助'],
  ]],
  ['专业与组织', [
    ['office', '办公室助手', '多人并发、长上下文与安静常开'],
    ['lab', '研发实验室', '代码、实验任务与多轮协作'],
    ['robotics', '机器人系统', '视觉理解与低延迟控制辅助'],
    ['edge', '边缘部署', '视觉工作负载与持续在线服务'],
    ['datacenter', '团队推理节点', '高并发、吞吐优先的本地服务'],
  ]],
];

const questionOptions = [
  ['privacy', '必须离线与隐私优先'],
  ['always-on', '需要长期常开'],
  ['vision', '需要理解图像或视频画面'],
  ['code', '需要代码生成与分析'],
];

const tierCopy = {
  minimum: ['最低可用', '优先控制预算；显存缓冲最小。'],
  balanced: ['均衡推荐', '为上下文和波动留出稳妥余量。'],
  performance: ['性能优先', '更大的显存余量，适合更高负载。'],
};

const componentCategories = [
  ['gpu', 'GPU'], ['cpu', 'CPU'], ['motherboard', '主板'], ['memory', '内存'],
  ['storage', '存储'], ['psu', '电源'], ['case', '机箱'], ['cooler', '散热'],
];
const buildFieldByType = {
  cpu: 'cpuId', motherboard: 'motherboardId', memory: 'memoryId', storage: 'storageId',
  psu: 'psuId', case: 'caseId', cooler: 'coolerId',
};
const statusName = { valid: '兼容', review: '需人工确认', blocked: '不兼容' };
const checkCategory = {
  'cpu-socket': 'cpu', 'memory-type': 'memory', 'motherboard-form': 'motherboard',
  'memory-buffering': 'memory', 'memory-ecc': 'memory', 'memory-capacity': 'memory', 'memory-channels': 'memory', 'memory-modules': 'memory',
  'gpu-count': 'gpu', 'gpu-family': 'gpu', 'pcie-slots': 'motherboard', 'pcie-electrical-width': 'motherboard', 'pcie-lanes': 'motherboard',
  'pcie-slot-obstruction': 'motherboard', 'gpu-length': 'gpu', 'gpu-height': 'gpu', 'gpu-slots': 'gpu',
  'cooler-socket': 'cooler', 'cooler-capacity': 'cooler', 'air-cooler-height': 'cooler', 'radiator-position': 'cooler',
  'psu-connectors': 'psu', 'psu-atx-version': 'psu', 'psu-capacity': 'psu',
};
const resultDisclaimer = '成品外观参考，非精确 SKU 渲染；最终以选定的工作站组件为准';
const productImagePath = /^assets\/products\/[a-z0-9/_-]+\.(?:webp|jpg|png)$/;
const localProductFallback = 'assets/products/nvidia/rtx-pro-6000-blackwell-server.png';
const workstationRender = {
  id: 'workstation-render-v1',
  src: 'assets/reference-builds/workstation-render-v1.png',
  alt: 'AI 工作站概念渲染图',
  imageNote: '工作站布局概念渲染，非精确 SKU，不替代官方产品图。',
};

let state = initialState();
let catalog = null;
let summaryOpen = true;

export function initialState() {
  return {
    step: 'scenario', scenarioId: null, answers: [], modelPresetId: null, tierId: 'balanced',
    currency: 'CNY',
    quantization: 'Q4_K_M', contextTokens: null, concurrency: null, latencyPriority: null, noisePriority: null,
    selected: {}, dirty: false, catalogVersion: null,
  };
}

export function reduceState(current, action) {
  if (action.type === 'set-currency' && ['USD', 'CNY'].includes(action.currency)) return { ...current, currency: action.currency };
  if (action.type === 'select-scenario') return { ...current, scenarioId: action.id, answers: [], modelPresetId: null, selected: {}, step: 'scenario' };
  if (action.type === 'toggle-answer') {
    const answers = current.answers.includes(action.id)
      ? current.answers.filter((id) => id !== action.id)
      : [...current.answers, action.id];
    return { ...current, answers, dirty: true };
  }
  if (action.type === 'set-demand' && ['quantization', 'contextTokens', 'concurrency', 'latencyPriority', 'noisePriority'].includes(action.field)) {
    const value = ['contextTokens', 'concurrency'].includes(action.field) ? Number(action.value) : action.value;
    if (['contextTokens', 'concurrency'].includes(action.field) && (!Number.isFinite(value) || value <= 0)) return current;
    return { ...current, [action.field]: value, dirty: true };
  }
  if (action.type === 'select-model') return { ...current, modelPresetId: action.id, step: 'tier' };
  if (action.type === 'select-tier') return {
    ...current, tierId: action.id, selected: action.build, recommendedBuild: action.recommendedBuild ?? action.build, step: 'components',
  };
  if (action.type === 'choose-component') {
    const selected = action.category === 'gpu'
      ? { ...current.selected, gpuIds: Array((current.selected.gpuIds ?? []).length || 1).fill(action.id) }
      : { ...current.selected, [buildFieldByType[action.category]]: action.id };
    return { ...current, selected, dirty: true };
  }
  if (action.type === 'restore-recommended' && current.recommendedBuild) {
    return { ...current, selected: { ...current.recommendedBuild }, dirty: false, step: 'components' };
  }
  if (action.type === 'go-step' && steps.includes(action.step)) return { ...current, step: action.step };
  if (action.type === 'reset-build') return initialState();
  return current;
}

export function activeStepIndex(current) {
  return Math.max(0, steps.indexOf(current.step));
}

export function renderStepper(current) {
  const active = activeStepIndex(current);
  return steps.map((step, index) => `<li class="${index === active ? 'is-current' : ''}"><button type="button" data-action="go-step" data-step="${step}" ${canVisitStep(current, step) ? '' : 'disabled'}><span>${String(index + 1).padStart(2, '0')}</span>${stepLabel(step)}</button></li>`).join('');
}

export function renderStepControls(current) {
  const index = activeStepIndex(current);
  const previous = steps[index - 1];
  const next = steps[index + 1];
  return `<nav class="step-controls" aria-label="步骤导航">${previous ? `<button type="button" data-action="go-step" data-step="${previous}">上一步</button>` : '<span></span>'}${next ? `<button type="button" data-action="go-step" data-step="${next}" ${canVisitStep(current, next) ? '' : 'disabled'}>继续</button>` : ''}</nav>`;
}

export function renderChoiceCard({ id, selected = false }) {
  return `<button type="button" class="choice-card${selected ? ' is-selected' : ''}" data-action="select-scenario" data-id="${html(id)}" aria-pressed="${selected}"><span class="selection-check" aria-hidden="true">${selected ? '✓' : ''}</span><span class="selection-label">${html(id)}</span></button>`;
}

export async function loadCatalog() {
  const files = ['models.json', 'components.json', 'compatibility-rules.json', 'exchange-rates.json', 'reference-images.json'];
  const responses = await Promise.all(files.map(async (file) => {
    const response = await fetch(`./data/${file}`);
    if (!response.ok) throw new Error(`${file} failed to load`);
    return response.json();
  }));
  const [models, components, compatibilityRules, exchangeRates, referenceImages] = responses;
  const data = {
    models: models.items,
    components: components.items,
    platformReferences: components.platformReferences ?? [],
    rules: compatibilityRules,
    exchangeRates,
    referenceImages: referenceImages.items,
    version: models.version,
  };
  const errors = validateCatalog(data);
  if (errors.length) throw new Error(errors.join('; '));
  return data;
}

const html = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const moneyNumber = (value) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);

export function renderSegmentedControl({ field, label, selected, options = [] }) {
  const labelId = `control-${field}`;
  return `<div class="segmented-field"><span class="segmented-label" id="${html(labelId)}">${html(label)}</span><div class="segmented-control" role="group" aria-labelledby="${html(labelId)}">${options.map(([value, text]) => { const active = String(value) === String(selected); return `<button type="button" class="${active ? 'is-selected' : ''}" data-action="set-demand" data-field="${html(field)}" data-value="${html(value)}" aria-pressed="${active}">${html(text)}</button>`; }).join('')}</div></div>`;
}

function appElements() {
  return {
    app: document.querySelector('#app'),
    main: document.querySelector('#main-panel'),
    summary: document.querySelector('#summary-panel'),
    live: document.querySelector('#live-region'),
    stepper: document.querySelector('#stepper'),
  };
}

function profileFromCurrent(current) {
  return profileFromScenario(current.scenarioId ?? 'creator', {
    answers: current.answers, quantization: current.quantization, contextTokens: current.contextTokens,
    concurrency: current.concurrency, latencyPriority: current.latencyPriority, noisePriority: current.noisePriority,
  });
}

function profileForState() { return profileFromCurrent(state); }

function currentModel() {
  return catalog?.models.find((model) => model.id === state.modelPresetId) ?? null;
}

function displayFx(exchangeRates, rules) {
  if (!exchangeRates) return null;
  return isStaleDate(exchangeRates.updatedAt, rules.fxStaleAfterDays) ? null : exchangeRates;
}

export function formatPriceRange(range, currency = 'CNY', exchangeRates, rules = {}) {
  if (!range || !Number.isFinite(range.minUsd) || !Number.isFinite(range.maxUsd) || range.minUsd <= 0 || range.minUsd > range.maxUsd) return '暂无可靠价格';
  const money = (value) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
  if (currency === 'USD') return `$${money(range.minUsd)}–${money(range.maxUsd)}`;
  const fx = displayFx(exchangeRates, rules);
  const cny = convertUsdRangeToCny(range, fx);
  return cny ? `¥${money(cny.minCny)}–${money(cny.maxCny)}` : '人民币价格待更新';
}

function currencyToggle(currency = 'CNY', cnyAvailable = true) {
  return `<fieldset class="currency-toggle"><legend>价格币种</legend><button type="button" data-action="currency-toggle" data-currency="CNY" aria-pressed="${currency === 'CNY'}" class="${currency === 'CNY' ? 'is-selected' : ''}" ${cnyAvailable ? '' : 'disabled'}>人民币</button><button type="button" data-action="currency-toggle" data-currency="USD" aria-pressed="${currency === 'USD'}" class="${currency === 'USD' ? 'is-selected' : ''}">美元</button></fieldset>`;
}

function scenarioName(id) {
  return scenarios.flatMap(([, items]) => items).find(([scenarioId]) => scenarioId === id)?.[1] ?? '专家模式';
}

export function renderScenarioCard({ id, title, description, selected = false }) {
  return `<button type="button" class="choice-card${selected ? ' is-selected' : ''}" data-action="select-scenario" data-id="${html(id)}" aria-pressed="${selected}"><span class="selection-check" aria-hidden="true">${selected ? '✓' : ''}</span><span class="selection-label"><strong>${html(title)}</strong><span>${html(description)}</span></span></button>`;
}

export function selectReferenceImage(build, profile, mappings) {
  const gpuCount = build?.gpuIds?.length ?? 0;
  const safeMappings = (Array.isArray(mappings) ? mappings : []).filter((item) => productImagePath.test(item?.src ?? ''));
  const candidates = safeMappings.filter((item) => gpuCount >= item.minGpuCount && gpuCount <= item.maxGpuCount);
  const scored = candidates.map((item) => ({
    item,
    score: (item.sceneTags ?? []).filter((tag) => (profile?.sceneTags ?? []).includes(tag)).length,
  })).sort((a, b) => b.score - a.score);
  return scored[0]?.item ?? safeMappings.find((item) => item.id === 'quiet-single-gpu') ?? {
    id: 'image-pending', src: null, alt: '图片待维护',
  };
}

function safeState(current) {
  return {
    step: steps.includes(current.step) ? current.step : 'scenario',
    scenarioId: current.scenarioId ?? null,
    answers: Array.isArray(current.answers) ? [...current.answers] : [],
    modelPresetId: current.modelPresetId ?? null,
    tierId: current.tierId ?? 'balanced',
    quantization: current.quantization ?? 'Q4_K_M',
    currency: ['USD', 'CNY'].includes(current.currency) ? current.currency : 'CNY',
    contextTokens: Number.isFinite(Number(current.contextTokens)) && Number(current.contextTokens) > 0 ? Number(current.contextTokens) : null,
    concurrency: Number.isFinite(Number(current.concurrency)) && Number(current.concurrency) > 0 ? Number(current.concurrency) : null,
    latencyPriority: ['high', 'balanced', 'throughput'].includes(current.latencyPriority) ? current.latencyPriority : null,
    noisePriority: ['quiet', 'balanced', 'performance'].includes(current.noisePriority) ? current.noisePriority : null,
    selected: { ...(current.selected ?? {}), gpuIds: [...(current.selected?.gpuIds ?? [])] },
    recommendedBuild: current.recommendedBuild
      ? { ...current.recommendedBuild, gpuIds: [...(current.recommendedBuild.gpuIds ?? [])] }
      : undefined,
    dirty: Boolean(current.dirty),
    catalogVersion: current.catalogVersion ?? null,
  };
}

export function sanitizeRestoredState(saved, loaded) {
  if (!saved || typeof saved !== 'object' || !loaded) return { ...initialState(), catalogVersion: loaded?.version ?? null };
  const clean = { ...initialState(), ...safeState(saved), catalogVersion: loaded.version };
  const scenarioIds = new Set(scenarios.flatMap(([, items]) => items.map(([id]) => id)));
  if (clean.scenarioId != null && !scenarioIds.has(clean.scenarioId)) clean.scenarioId = null;
  const modelIds = new Set(loaded.models.map((item) => item.id));
  if (!modelIds.has(clean.modelPresetId)) clean.modelPresetId = null;
  const componentTypes = new Map(loaded.components.map((item) => [item.id, item.type]));
  const sanitizeBuild = (build) => {
    if (!build || typeof build !== 'object') return {};
    const next = {};
    const gpuIds = Array.isArray(build.gpuIds) ? build.gpuIds.filter((id) => componentTypes.get(id) === 'gpu').slice(0, 2) : [];
    if (gpuIds.length) next.gpuIds = gpuIds;
    for (const [type, field] of Object.entries(buildFieldByType)) {
      if (componentTypes.get(build[field]) === type) next[field] = build[field];
    }
    return next;
  };
  clean.selected = sanitizeBuild(clean.selected);
  clean.recommendedBuild = Object.keys(sanitizeBuild(clean.recommendedBuild)).length ? sanitizeBuild(clean.recommendedBuild) : undefined;
  const complete = clean.selected.gpuIds?.length && Object.values(buildFieldByType).every((field) => clean.selected[field]);
  if (!clean.modelPresetId) clean.step = clean.scenarioId ? 'model' : 'scenario';
  else if (['components', 'result'].includes(clean.step) && !complete) clean.step = 'tier';
  return clean;
}

export function saveState(current = state, storage = globalThis.localStorage) {
  if (!storage) return null;
  const value = safeState({ ...current, catalogVersion: current.catalogVersion ?? catalog?.version ?? null });
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(value));
    return value;
  } catch {
    return null;
  }
}

function restoreState(storage = globalThis.localStorage, loaded = catalog) {
  if (!storage) return initialState();
  try {
    const saved = JSON.parse(storage.getItem(STORAGE_KEY));
    return saved ? sanitizeRestoredState(saved, loaded) : { ...initialState(), catalogVersion: loaded?.version ?? null };
  } catch {
    try { storage.removeItem(STORAGE_KEY); } catch { /* storage disabled */ }
    return { ...initialState(), catalogVersion: loaded?.version ?? null };
  }
}

export function downloadJson(config) {
  const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement('a'), { href: url, download: `${config.id}.json` });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function buildTextSummary(config = resultConfig(state, currentModel(), catalog)) {
  if (!config) return '配置尚未完成。';
  const lines = [
    `配置编号：${config.id}`,
    `场景：${config.scenario}`,
    `模型：${config.model}`,
    `档位：${config.tier}`,
    `模型显存：${config.modelVram}`,
    `已验证执行方式：${config.executionMode ?? '待确认'}${config.gpuMemory?.count === 2 ? '；每卡独立显存，不构成统一显存池' : ''}`,
    `插座功耗：${config.wallPower}`,
    `建议电源：${config.recommendedPsuW} W`,
    `工作站方案价格：${config.price}`,
    '',
    '推荐原因：',
    ...(config.recommendationReasons ?? []).map((reason) => `- ${reason}`),
    '',
    '限制与复核：',
    ...(config.limitations ?? []).map((item) => `- ${item}`),
    '',
    '工作站组件明细：',
    ...config.skuItems.map((item) => `- ${item.category}：${item.sku} × ${item.quantity} | ${item.price ?? formatPriceRange(item.priceRange, config.currency, config.exchangeRates, config.rules)}`),
    '',
    `人工复核项：${config.reviewItems.length ? config.reviewItems.join('；') : '无'}`,
  ];
  return lines.join('\n');
}

function updateProgress() {
  const { stepper } = appElements();
  if (!stepper) return;
  const active = activeStepIndex(state);
  [...stepper.children].forEach((item, index) => item.classList.toggle('is-current', index === active));
}

function renderScenarios() {
  if (!state.scenarioId) {
    return `<p class="eyebrow">第 1 步</p><h2>先说说你要怎么用</h2><p>选择最接近的场景，设计台会按真实工作方式给出商用 AI 工作站建议。</p>
      <section class="flow-guide" aria-label="工作站流程引导"><div class="flow-guide-copy"><p class="eyebrow">三步得到一套方案</p><ol class="flow-guide-steps"><li><span>01</span><div><strong>选使用场景</strong><small>家用、办公、实验室或边缘部署</small></div></li><li><span>02</span><div><strong>挑本地模型</strong><small>看显存、上下文与并发需求</small></div></li><li><span>03</span><div><strong>生成工作站</strong><small>核对组件、功耗与外观参考</small></div></li></ol></div><figure class="flow-guide-visual"><img class="flow-guide-image" src="${workstationRender.src}" alt="${workstationRender.alt}" loading="lazy"><figcaption>${workstationRender.imageNote}</figcaption></figure></section>
      ${scenarios.map(([group, items], index) => `<section aria-labelledby="scenario-group-${index}"><h3 id="scenario-group-${index}">${group}</h3><div class="choice-grid">${items.map(([id, title, description]) => `<button type="button" class="choice-card${state.scenarioId === id ? ' is-selected' : ''}" data-action="select-scenario" data-id="${id}" aria-pressed="${state.scenarioId === id}"><span class="selection-check" aria-hidden="true">${state.scenarioId === id ? '✓' : ''}</span><span class="selection-label"><strong>${title}</strong><span>${description}</span></span></button>`).join('')}</div></section>`).join('')}
      <p><button type="button" data-action="go-step" data-step="model">专家模式：直接选择模型</button></p><p class="privacy-note">配置进度会自动保存在此浏览器，不会上传到服务端。</p>`;
  }
  const selectedName = scenarios.flatMap(([, items]) => items).find(([id]) => id === state.scenarioId)?.[1] ?? state.scenarioId;
  const selectedScenario = scenarios.flatMap(([, items]) => items).find(([id]) => id === state.scenarioId);
  const profile = profileForState();
  return `<p class="eyebrow">第 1 步</p><h2>${html(selectedName)}：补充 4 组需求</h2><p>这些选择会直接改变模型排序、显存估算和工作站方案；配置进度自动保存在此浏览器，不会上传。</p><div class="selected-scenario">${renderScenarioCard({ id: selectedScenario?.[0] ?? state.scenarioId, title: selectedScenario?.[1] ?? selectedName, description: selectedScenario?.[2] ?? '', selected: true })}</div>
    <fieldset class="demand-question"><legend>1. 任务与运行方式</legend><div class="question-options">${questionOptions.map(([id, label]) => `<button type="button" aria-pressed="${state.answers.includes(id)}" class="${state.answers.includes(id) ? 'is-selected' : ''}" data-action="toggle-answer" data-id="${id}">${label}</button>`).join('')}</div></fieldset>
    <fieldset class="demand-question"><legend>2. 单次上下文长度</legend>${renderSegmentedControl({ field: 'contextTokens', label: '上下文长度', selected: profile.contextTokens, options: [[8000, '8K'], [16000, '16K'], [32000, '32K'], [64000, '64K']] })}</fieldset>
    <fieldset class="demand-question"><legend>3. 同时会话数</legend>${renderSegmentedControl({ field: 'concurrency', label: '并发会话', selected: profile.concurrency, options: [[1, '1 路'], [2, '2 路'], [4, '4 路'], [8, '8 路']] })}</fieldset>
    <fieldset class="demand-question"><legend>4. 响应与环境偏好</legend>${renderSegmentedControl({ field: 'latencyPriority', label: '响应策略', selected: profile.latencyPriority, options: [['high', '即时响应'], ['balanced', '平衡'], ['throughput', '吞吐优先']] })}${renderSegmentedControl({ field: 'noisePriority', label: '噪声偏好', selected: profile.noisePriority, options: [['quiet', '低噪声'], ['balanced', '平衡'], ['performance', '性能优先']] })}</fieldset>
    <p><button type="button" data-action="go-step" data-step="model">查看模型建议</button> <button type="button" data-action="reset-build">重新选择场景</button></p>`;
}

function renderModels() {
  const profile = profileForState();
  const models = state.scenarioId ? rankModels(catalog.models, profile) : catalog.models;
  const heading = state.scenarioId ? '最适合当前场景的模型' : '专家模式：选择模型';
  if (!models.length) return `<h2>没有匹配的模型</h2><p>请返回修改场景或追问条件。</p><button type="button" data-action="go-step" data-step="scenario">返回需求</button>`;
  return `<p class="eyebrow">第 2 步</p><h2>${heading}</h2><p>${state.scenarioId ? '已按任务、量化、上下文、并发、延迟与场景匹配排序，仅显示前三项。' : '专家模式可调量化、上下文与并发，再选择模型。'}</p>
    <fieldset class="expert-controls"><legend>专家调节</legend>${renderSegmentedControl({ field: 'quantization', label: '量化', selected: profile.quantization, options: [['Q4_K_M', 'Q4_K_M']] })}${renderSegmentedControl({ field: 'contextTokens', label: '上下文', selected: profile.contextTokens, options: [[8000, '8K'], [16000, '16K'], [32000, '32K'], [64000, '64K']] })}${renderSegmentedControl({ field: 'concurrency', label: '并发', selected: profile.concurrency, options: [[1, '1 路'], [2, '2 路'], [4, '4 路'], [8, '8 路']] })}</fieldset>
    <div class="model-list">${models.map((model) => { const selected = state.modelPresetId === model.id; return `<article class="model-card${selected ? ' is-selected' : ''}" aria-pressed="${selected}"><div class="model-card-head"><span class="model-mark" aria-hidden="true">AI</span><div><h3>${html(model.name)}</h3><p class="model-meta">${html(model.family)} · ${html(model.quantization)}</p></div></div><p class="model-summary">${moneyNumber(model.modelBaseVramGb)} GB 基础显存 · ${moneyNumber(model.maxContextTokens)} token 上下文</p><details class="option-details"><summary>查看模型详情</summary><p>任务：${model.tasks.map(html).join('、')}<br>推理引擎：${html(model.engine)}<br>最大并发：${moneyNumber(model.maxConcurrency)}</p>${model.reasons ? `<ul>${model.reasons.map((reason) => `<li>${html(reason)}</li>`).join('')}</ul>` : ''}</details><button type="button" data-action="select-model" data-id="${html(model.id)}" aria-pressed="${selected}"><span class="selection-check" aria-hidden="true">${selected ? '✓' : ''}</span><span class="selection-label">${selected ? '当前选择' : '选择此模型'}</span></button></article>`; }).join('')}</div>`;
}

export function tierViewModel(model, profile, components, rules = {}) {
  const recommendations = recommendWorkstationTiers(model, profile, components, rules);
  if (recommendations.outOfScope) return { outOfScope: true, profile };
  const required = estimateRequiredVram(model, profile);
  const byId = new Map(components.map((item) => [item.id, item]));
  return {
    profile,
    required,
    tiers: ['minimum', 'balanced', 'performance'].map((id) => {
      const tier = recommendations[id];
      const gpuParts = tier.build.gpuIds.map((gpuId) => byId.get(gpuId)).filter(Boolean);
      const partIds = [...new Set([...tier.build.gpuIds, ...Object.values(buildFieldByType).map((field) => tier.build[field]).filter(Boolean)])];
      const parts = partIds.map((idValue) => byId.get(idValue)).filter(Boolean);
      return { ...tier, id, gpuParts, parts };
    }),
  };
}

export function outOfScopeView() {
  return '<p class="eyebrow">显卡范围评估</p><h2>当前需求超出商用 RTX PRO 范围</h2><p>在已验证的 NVIDIA RTX PRO 单卡或双卡组合中，无法为该模型保留所有档位所需的显存余量。</p><p><button type="button" data-action="go-step" data-step="model">返回修改模型</button> <button type="button" data-action="consult">携需求咨询</button></p>';
}

export function renderTierView(model, profile, components, exchangeRates, rules, currency = 'CNY') {
  const detail = tierViewModel(model, profile, components, rules);
  if (detail.outOfScope) return outOfScopeView();
  const fx = displayFx(exchangeRates, rules);
  return `<p class="eyebrow">第 3 步</p><h2>为 ${html(model.name)} 选择 AI 工作站方案</h2><p>按 ${moneyNumber(detail.profile.contextTokens)} token、并发 ${detail.profile.concurrency}、${html(detail.profile.latencyPriority ?? 'balanced')} 延迟策略估算：约需 ${moneyNumber(detail.required)} GB 显存。</p>${currencyToggle(currency, Boolean(fx))}<div class="tier-list">${detail.tiers.map((tier) => {
    const [name, tradeoff] = tierCopy[tier.id];
    const psu = tier.parts.find((item) => item.type === 'psu');
    const gpuLabel = tier.gpu.gpuCount === 2 ? `${html(tier.gpuParts[0]?.model)}：每卡 ${tier.gpu.perGpuVramGb} GB × 2` : `${html(tier.gpuParts[0]?.model)}：${tier.gpu.perGpuVramGb} GB`;
    const gpuImage = componentImagePath(tier.gpuParts[0]);
    const selected = state.tierId === tier.id;
    return `<article class="tier-card${selected ? ' is-selected' : ''} status-${tier.compatibility.status}" aria-pressed="${selected}"><div class="tier-card-top"><img class="tier-thumb" src="${html(gpuImage)}" alt="${html(tier.gpuParts[0]?.model ?? '商用 GPU')}参考图" loading="lazy"><div><span class="tier-kicker">${html(tier.performanceGrade)}</span><h3>${name}</h3></div></div><p class="tier-gpu-label">${gpuLabel}</p><p class="tier-meta">显存余量 ${moneyNumber(tier.gpu.effectiveCapacityGb - detail.required)} GB · ${html(tier.gpu.executionMode)}${tier.gpu.gpuCount === 2 ? ` · ${html(tier.gpu.memoryLimitation)}` : ''}</p><div class="tier-price-block"><span class="tier-price-label">工作站方案总价</span><strong class="tier-price">${formatPriceRange(tier.totalPrice, currency, exchangeRates, rules)}</strong></div><p class="tier-meta">插座功耗 ${tier.compatibility.power.wallPowerMinW ?? '待核对'}–${tier.compatibility.power.wallPowerMaxW ?? '待核对'} W · 建议电源 ${tier.compatibility.power.recommendedPsuW ?? '待核对'} W<br>所选 PSU：${html(psu?.model ?? '待选择')} · ${statusName[tier.compatibility.status]}</p><details class="option-details"><summary>查看工作站组成</summary><ul>${tier.parts.map((item) => `<li>${html(item.shortLabel || fullSku(item))}</li>`).join('')}</ul></details><p class="tier-tradeoff">${html(tier.tradeoff || tradeoff)}</p><button type="button" data-action="select-tier" data-id="${tier.id}" aria-pressed="${selected}" ${tier.compatibility.status === 'blocked' ? 'disabled' : ''}><span class="selection-check" aria-hidden="true">${selected ? '✓' : ''}</span><span class="selection-label">${selected ? '当前选择' : `选择${name}`}</span></button></article>`;
  }).join('')}</div>`;
}

function renderTiers() {
  const model = currentModel();
  if (!model) return renderModels();
  return renderTierView(model, profileForState(), catalog.components, catalog.exchangeRates, catalog.rules, state.currency);
}

function fullSku(item) {
  return [item.vendor, item.model].filter(Boolean).join(' ') || item.id;
}

function coreSpec(item) {
  if (item.type === 'gpu') return `${item.vramGb ?? '显存待标注'} GB 显存 · ${item.tgpW ?? '功耗待标注'} W`;
  if (item.type === 'cpu') return `${item.socket ?? '插槽待标注'} · 峰值 ${item.peakW ?? '待标注'} W`;
  if (item.type === 'motherboard') return `${item.socket ?? '插槽待标注'} · ${item.formFactor ?? '尺寸待标注'} · ${item.memoryChannels ?? '?'} 通道 · ${item.supportedMemoryBuffering?.join('/') ?? '缓冲类型待核对'}`;
  if (item.type === 'memory') return `${item.memoryType ?? '类型待标注'} ${item.buffering ?? '缓冲类型待核对'} · ${item.capacityGb ?? item.specs?.capacityGb ?? '容量待标注'} GB · ${item.moduleCount ?? '?'} 模块 · ${item.ecc ? 'ECC' : 'Non-ECC'}`;
  if (item.type === 'storage') return `${item.capacityTb ?? '容量待标注'} TB · ${item.interface ?? '接口待标注'}`;
  if (item.type === 'psu') return `${item.ratedW ?? '容量待标注'} W · ATX ${item.atxVersion ?? '待标注'}`;
  if (item.type === 'case') return `最长显卡 ${item.maxGpuLengthMm ?? '待核对'} mm · ${item.motherboardForms?.join(' / ') ?? '主板尺寸待核对'}`;
  return `支持 ${item.sockets?.join(' / ') ?? '插槽待核对'} · ${item.thermalCapacityW ?? '散热能力待核对'} W`;
}

function componentImagePath(item) {
  const source = item?.image;
  return productImagePath.test(source ?? '') ? source : localProductFallback;
}

function platformImagePath(item) {
  return productImagePath.test(item?.image ?? '') ? item.image : localProductFallback;
}

function commercialClassLabel(item) {
  return item?.commercialClass === 'server' ? '服务器级' : '工作站级';
}

function renderPlatformReferences(loaded) {
  const references = (loaded?.platformReferences ?? []).filter((item) => item?.name && item?.sourceUrl);
  if (!references.length) return '';
  return `<section class="commercial-baseline" aria-labelledby="commercial-baseline-title"><div class="commercial-baseline-heading"><div><p class="eyebrow">商用工作站基线</p><h3 id="commercial-baseline-title">不是个人 PC 装机，而是可落地的 AI 工作站</h3></div><span class="commercial-badge">ECC · 可维护 · 功耗可核对</span></div><div class="platform-reference-grid">${references.map((item) => `<article class="platform-reference"><img src="${html(platformImagePath(item))}" alt="${html(item.name)}参考图" loading="lazy"><div><span class="platform-kind">${html(item.kind)}</span><h4>${html(item.name)}</h4><p class="platform-summary">${html(item.summary)}</p><p>${html(item.note)}</p><a href="${html(item.sourceUrl)}" target="_blank" rel="noreferrer">查看官方规格</a></div></article>`).join('')}</div></section>`;
}

function candidateBuild(type, id, build) {
  return type === 'gpu'
    ? { ...build, gpuIds: Array((build.gpuIds ?? []).length || 1).fill(id) }
    : { ...build, [buildFieldByType[type]]: id };
}

function recommendationFor(gpuIds, components, rules) {
  const byType = (type) => components.filter((item) => item.type === type);
  const cpu = byType('cpu')[0];
  const motherboard = byType('motherboard').find((item) => item.socket === cpu?.socket) ?? byType('motherboard')[0];
  const memory = byType('memory').find((item) => item.memoryType === motherboard?.memoryType) ?? byType('memory')[0];
  const storage = byType('storage')[0];
  const chassis = byType('case').find((item) => item.motherboardForms?.includes(motherboard?.formFactor)) ?? byType('case')[0];
  const cooler = byType('cooler').find((item) => item.sockets?.includes(cpu?.socket)) ?? byType('cooler')[0];
  const baseline = {
    gpuIds: gpuIds ?? [], cpuId: cpu?.id, motherboardId: motherboard?.id, memoryId: memory?.id,
    storageId: storage?.id, psuId: byType('psu')[0]?.id, caseId: chassis?.id, coolerId: cooler?.id,
  };
  const byId = new Map(components.map((item) => [item.id, item]));
  const psu = compatibleAlternatives('psu', byType('psu').map((item) => item.id), baseline, byId, rules)[0];
  return { ...baseline, psuId: psu?.id ?? baseline.psuId };
}

function completeBuild(current, loaded) {
  const recommended = current.recommendedBuild ?? recommendationFor(current.selected.gpuIds, loaded.components, loaded.rules);
  return { ...recommended, ...current.selected, gpuIds: current.selected.gpuIds ?? recommended.gpuIds };
}

function checkReasons(checks) {
  const concerns = checks.filter((check) => check.status !== 'valid');
  return concerns.length ? concerns.map((check) => html(check.message)).join('；') : '未发现已知冲突';
}

function compatibilityErrorSummary(checks) {
  const concerns = checks.filter((check) => check.status !== 'valid');
  if (!concerns.length) return '<p>已通过已知兼容性检查。</p>';
  return `<ul class="compatibility-errors">${concerns.map((check) => {
    const category = checkCategory[check.code] ?? 'gpu';
    const label = componentCategories.find(([type]) => type === category)?.[1] ?? '组件';
    return `<li><a href="#component-category-${category}">${html(check.message)}：查看${html(label)}</a></li>`;
  }).join('')}</ul>`;
}

export function componentView(current, model, loaded) {
  const build = completeBuild(current, loaded);
  const byId = new Map(loaded.components.map((item) => [item.id, item]));
  const compatibility = evaluateCompatibility(build, byId, loaded.rules);
  const currency = current.currency ?? 'CNY';
  const fx = displayFx(loaded.exchangeRates, loaded.rules);
  const vramNeed = model ? estimateRequiredVram(model, profileFromCurrent(current)) : null;
  const configuredVram = build.gpuIds.reduce((total, id) => total + (byId.get(id)?.vramGb ?? 0), 0);
  const verifiedModes = model?.evidence?.parallelism?.verifiedModes ?? [];
  const modelChecks = [];
  if (vramNeed != null && configuredVram < vramNeed) modelChecks.push({ status: 'blocked', code: 'model-vram', message: `GPU 显存 ${moneyNumber(configuredVram)} GB 低于模型需求 ${moneyNumber(vramNeed)} GB` });
  if (build.gpuIds.length === 2 && !verifiedModes.some((mode) => mode === 'tensor' || mode === 'offload')) modelChecks.push({ status: 'blocked', code: 'model-parallelism', message: '当前模型没有可追溯的双卡执行证据' });
  const effectiveChecks = [...compatibility.checks, ...modelChecks];
  const effectiveStatus = effectiveChecks.some((check) => check.status === 'blocked') ? 'blocked' : effectiveChecks.some((check) => check.status === 'review') ? 'review' : 'valid';
  const alternative = effectiveStatus === 'blocked' && componentCategories
    .map(([type]) => {
      const selectedId = type === 'gpu' ? build.gpuIds[0] : build[buildFieldByType[type]];
      return compatibleAlternatives(type, loaded.components.filter((item) => item.type === type).map((item) => item.id), build, byId, loaded.rules)
        .find((item) => item.id !== selectedId);
    }).find(Boolean);
  const alternativeType = alternative && componentCategories.find(([type]) => loaded.components.find((item) => item.id === alternative.id)?.type === type)?.[0];
  const action = effectiveStatus === 'blocked'
    ? '<button type="button" disabled>生成工作站方案</button>'
    : `<button type="button" data-action="generate-config">${effectiveStatus === 'review' ? '带人工复核项生成工作站方案' : '生成工作站方案'}</button>`;
  const restoreLabel = effectiveStatus === 'blocked' ? '恢复推荐配置并修复冲突' : '恢复推荐配置';
  return `<p class="eyebrow">第 4 步</p><h2>精调你的个性化 AI 工作站</h2><p>按工作方式选择组件，系统会即时核对显存、功耗、扩展和物理兼容。</p>${currencyToggle(currency, Boolean(fx))}
    <section class="compatibility-summary" aria-label="工作站健康状态"><h3>当前状态：${statusName[effectiveStatus]}</h3>${compatibilityErrorSummary(effectiveChecks)}
    <dl><div><dt>模型显存需求</dt><dd>${vramNeed == null ? '待选择模型' : `${moneyNumber(vramNeed)} GB`}</dd></div><div><dt>部件 DC 负载</dt><dd>${compatibility.power.sustainedDcW} W</dd></div><div><dt>插座功耗范围</dt><dd>${compatibility.power.wallPowerMinW ?? '待核对'}–${compatibility.power.wallPowerMaxW ?? '待核对'} W</dd></div><div><dt>建议电源</dt><dd>${compatibility.power.recommendedPsuW ?? '待核对'} W</dd></div><div><dt>持续负载余量</dt><dd>${compatibility.power.ratedHeadroomW ?? '待核对'} W（${compatibility.power.ratedHeadroomPct ?? '待核对'}%）</dd></div><div><dt>峰值余量</dt><dd>${compatibility.power.peakHeadroomW ?? '待核对'} W</dd></div><div><dt>相对建议容量差</dt><dd>${compatibility.power.recommendedCapacityDeltaW ?? '待核对'} W</dd></div></dl></section>
    ${renderPlatformReferences(loaded)}
    <div class="component-groups">${componentCategories.map(([type, label]) => {
      const selectedId = type === 'gpu' ? build.gpuIds[0] : build[buildFieldByType[type]];
      const ids = loaded.components.filter((item) => item.type === type).map((item) => item.id);
      const allowed = new Map(compatibleAlternatives(type, ids, build, byId, loaded.rules).map((item) => [item.id, item]));
      return `<section id="component-category-${type}" class="component-category" tabindex="-1"><h3>${label}</h3><p>显示与当前模型和工作站方案相匹配的组件；若发生冲突，会保留当前项以便恢复。</p><div class="component-options">${loaded.components.filter((item) => {
        if (item.type !== type || (!allowed.has(item.id) && item.id !== selectedId)) return false;
        if (type !== 'gpu' || item.id === selectedId || vramNeed == null) return true;
        return item.vramGb * build.gpuIds.length >= vramNeed && (build.gpuIds.length === 1 || verifiedModes.some((mode) => mode === 'tensor' || mode === 'offload'));
      }).map((item) => {
        let result = allowed.get(item.id) ?? { ...evaluateCompatibility(candidateBuild(type, item.id, build), byId, loaded.rules), status: 'blocked' };
        if (type === 'gpu' && vramNeed != null && item.vramGb * build.gpuIds.length < vramNeed) result = { ...result, status: 'blocked', checks: [...result.checks, { status: 'blocked', message: '模型显存不足' }] };
        const reason = result.status === 'valid' ? '' : `<p class="status-reason">${checkReasons(result.checks)}</p>`;
        const selected = item.id === selectedId;
        return `<article class="component-card ${selected ? 'is-selected' : ''} status-${result.status}" aria-pressed="${selected}"><img class="component-thumb" src="${html(componentImagePath(item))}" alt="${html(fullSku(item))}参考图" loading="lazy"><div class="component-card-head"><div><span class="component-class">${commercialClassLabel(item)}</span><p class="status-label">${statusName[result.status]}</p><h4>${html(item.shortLabel || fullSku(item))}</h4></div></div><p class="component-summary">${html(item.shortSpec || coreSpec(item))}</p><p class="price-emphasis">${formatPriceRange(item.price, currency, loaded.exchangeRates, loaded.rules)}</p>${reason}<details class="option-details"><summary>查看详细规格</summary><p>${html(fullSku(item))}</p><p>${html(coreSpec(item))}</p></details><button type="button" data-action="choose-component" data-category="${type}" data-id="${html(item.id)}" aria-pressed="${selected}" ${result.status === 'blocked' ? 'disabled' : ''}><span class="selection-check" aria-hidden="true">${selected ? '✓' : ''}</span><span class="selection-label">${selected ? '当前选择' : '选择'}</span></button></article>`;
      }).join('')}</div></section>`;
    }).join('')}</div>
    <p class="component-actions">${action} <button type="button" data-action="restore-recommended">${restoreLabel}</button>${alternative ? ` <button type="button" data-action="use-alternative" data-category="${alternativeType}" data-id="${html(alternative.id)}">使用推荐替代项</button>` : ''} <button type="button" data-action="go-step" data-step="tier">返回工作站方案</button></p>`;
}

function renderComponents() {
  return componentView(state, currentModel(), catalog);
}

function selectedSkuItems(build, components, currency, exchangeRates, rules) {
  const byId = new Map(components.map((item) => [item.id, item]));
  const gpuCounts = build.gpuIds.reduce((counts, id) => counts.set(id, (counts.get(id) ?? 0) + 1), new Map());
  const rows = [...gpuCounts].map(([id, quantity]) => ({ category: 'GPU', item: byId.get(id), quantity }));
  for (const [type, category] of componentCategories.slice(1)) {
    rows.push({ category, item: byId.get(build[buildFieldByType[type]]), quantity: 1 });
  }
  return rows.filter(({ item }) => item).map(({ category, item, quantity }) => ({
    category,
    id: item.id,
    sku: fullSku(item),
    specification: coreSpec(item),
    quantity,
    priceRange: {
      minUsd: (item.price?.minUsd ?? 0) * quantity,
      maxUsd: (item.price?.maxUsd ?? 0) * quantity,
    },
    price: formatPriceRange({
      minUsd: (item.price?.minUsd ?? 0) * quantity,
      maxUsd: (item.price?.maxUsd ?? 0) * quantity,
    }, currency, exchangeRates, rules),
  }));
}

function resultConfig(current, model, loaded) {
  if (!loaded || !model || !current.selected.gpuIds?.length) return null;
  const build = completeBuild(current, loaded);
  const byId = new Map(loaded.components.map((item) => [item.id, item]));
  const compatibility = evaluateCompatibility(build, byId, loaded.rules);
  const profile = profileFromCurrent(current);
  const currency = current.currency ?? 'CNY';
  const skuItems = selectedSkuItems(build, loaded.components, currency, loaded.exchangeRates, loaded.rules);
  const totalPriceRange = skuItems.reduce((total, item) => ({
    minUsd: total.minUsd + item.priceRange.minUsd,
    maxUsd: total.maxUsd + item.priceRange.maxUsd,
  }), { minUsd: 0, maxUsd: 0 });
  const configuredVram = build.gpuIds.reduce((total, id) => total + (byId.get(id)?.vramGb ?? 0), 0);
  const firstGpu = byId.get(build.gpuIds[0]);
  const verifiedModes = model.evidence?.parallelism?.verifiedModes ?? [];
  const executionMode = build.gpuIds.length === 1 ? 'single' : verifiedModes.includes('tensor') ? 'tensor' : verifiedModes.includes('offload') ? 'offload' : 'unverified';
  const requiredVram = estimateRequiredVram(model, profile);
  const deploymentConflicts = [
    ...(configuredVram < requiredVram ? [`GPU 显存 ${moneyNumber(configuredVram)} GB 低于模型需求 ${moneyNumber(requiredVram)} GB`] : []),
    ...(build.gpuIds.length === 2 && executionMode === 'unverified' ? ['当前模型没有可追溯的双卡执行证据'] : []),
  ];
  const effectiveCompatibilityStatus = deploymentConflicts.length ? 'blocked' : compatibility.status;
  const mappedReference = selectReferenceImage(build, profile, loaded.referenceImages);
  const referenceImage = { ...workstationRender, mappedReferenceId: mappedReference.id };
  const idState = {
    scenarioId: current.scenarioId,
    answers: current.answers,
    modelPresetId: current.modelPresetId,
    tierId: current.tierId,
    selected: build,
  };
  return {
    id: stableConfigId(idState, loaded.version),
    scenario: scenarioName(current.scenarioId),
    scenarioId: current.scenarioId,
    model: model.name,
    modelPresetId: model.id,
    tier: tierCopy[current.tierId]?.[0] ?? '未选择',
    tierId: current.tierId,
    modelVram: build.gpuIds.length === 2
      ? `${moneyNumber(requiredVram)} GB 需求 / 每卡 ${moneyNumber(firstGpu?.vramGb)} GB × 2（不构成统一显存池）`
      : `${moneyNumber(requiredVram)} GB 需求 / ${moneyNumber(configuredVram)} GB 单卡`,
    gpuMemory: { perCardGb: firstGpu?.vramGb, count: build.gpuIds.length, aggregatePlanningGb: configuredVram },
    executionMode,
    executionEvidence: model.evidence?.parallelism,
    wallPower: `${compatibility.power.wallPowerMinW}–${compatibility.power.wallPowerMaxW} W`,
    currency,
    price: formatPriceRange(totalPriceRange, currency, loaded.exchangeRates, loaded.rules),
    recommendedPsuW: compatibility.power.recommendedPsuW,
    recommendationReasons: [
      `场景匹配：${scenarioName(current.scenarioId)}`,
      `档位策略：${tierCopy[current.tierId]?.[1] ?? '按显存余量进行配置'}`,
      `显存容量：${moneyNumber(configuredVram)} GB，满足约 ${moneyNumber(requiredVram)} GB 需求`,
      effectiveCompatibilityStatus === 'review' ? '兼容性检查通过，但仍有项目需要人工确认' : effectiveCompatibilityStatus === 'valid' ? '已通过已知兼容性检查' : '当前模型部署条件未满足',
    ],
    limitations: [
      '价格为区间估算，最终以购买时的具体 SKU 与渠道报价为准',
      '参考图仅表达工作站布局，不代表精确 SKU 渲染',
      ...(build.gpuIds.length === 2 ? [`双卡按每卡 ${moneyNumber(firstGpu?.vramGb)} GB × 2 展示；${executionMode === 'unverified' ? '没有可信并行证据，不能作为推荐执行方式' : `已验证执行方式为 ${executionMode}`}，不构成统一显存池`] : []),
      ...compatibility.checks.filter((check) => check.status === 'review').map((check) => `人工复核：${check.message}`),
    ],
    totalPriceRange,
    build,
    skuItems,
    compatibilityStatus: effectiveCompatibilityStatus,
    reviewItems: compatibility.checks.filter((check) => check.status === 'review').map((check) => check.message),
    conflictItems: [...compatibility.checks.filter((check) => check.status === 'blocked').map((check) => check.message), ...deploymentConflicts],
    referenceImage,
    disclaimer: resultDisclaimer,
  };
}

export function resultView(current, model, loaded) {
  const config = resultConfig(current, model, loaded);
  if (!config) return '<p class="eyebrow">第 5 步</p><h2>工作站方案尚未完成</h2><p>请先选择模型、工作站方案与完整组件。</p><button type="button" data-action="go-step" data-step="components">返回工作站组成</button>';
  if (config.compatibilityStatus === 'blocked') {
    return `<p class="eyebrow">第 5 步</p><h2>当前工作站方案需要调整</h2><p>仍有兼容性问题：${config.conflictItems.map(html).join('；')}。请返回调整组件后再生成方案。</p><button type="button" data-action="go-step" data-step="components">返回调整组件</button>`;
  }
  const summary = buildTextSummary(config);
  const mailto = `mailto:hi@topstier.com?subject=${encodeURIComponent(`AI 工作站方案咨询 ${config.id}`)}&body=${encodeURIComponent(summary)}`;
  const suitableHeading = config.compatibilityStatus === 'review' ? '适合当前场景，但需人工复核' : '适合当前场景，可以生成工作站方案';
  const reviewNotice = config.reviewItems.length
    ? `<section class="result-review" aria-label="人工复核项"><h3>生成前请人工复核</h3><ul>${config.reviewItems.map((item) => `<li>${html(item)}</li>`).join('')}</ul></section>`
    : '';
  const referenceVisual = config.referenceImage.src
    ? `<img src="${html(config.referenceImage.src)}" alt="${html(config.referenceImage.alt)}" loading="lazy">`
    : '<span class="reference-image-pending">图片待维护</span>';
  return `<p class="eyebrow">第 5 步 · ${html(config.id)}</p><h2>${suitableHeading}</h2><p>这套工作站方案与“${html(config.scenario)}”的模型容量和负载相匹配。</p>${currencyToggle(config.currency, Boolean(displayFx(loaded.exchangeRates, loaded.rules)))}
    <div class="result-hero"><figure class="reference-build">${referenceVisual}<figcaption>${html(config.referenceImage.imageNote ?? '')} ${resultDisclaimer}</figcaption></figure>
    <section class="result-facts" aria-label="工作站方案结论"><dl><div><dt>场景</dt><dd>${html(config.scenario)}</dd></div><div><dt>模型</dt><dd>${html(config.model)}</dd></div><div><dt>档位</dt><dd>${html(config.tier)}</dd></div><div><dt>模型适配</dt><dd>${statusName[config.compatibilityStatus]}</dd></div><div><dt>模型显存</dt><dd>${html(config.modelVram)}</dd></div><div><dt>已验证执行方式</dt><dd>${html(config.executionMode)}${config.gpuMemory.count === 2 ? '；两卡不会组成统一显存池' : ''}</dd></div><div><dt>插座功耗范围</dt><dd>${html(config.wallPower)}</dd></div><div><dt>建议电源</dt><dd>${config.recommendedPsuW} W</dd></div><div class="result-price-row"><dt>工作站方案价格</dt><dd><strong class="result-price">${html(config.price)}</strong></dd></div></dl></section></div>
    <section class="result-recommendation" aria-label="推荐原因与限制"><h3>推荐原因</h3><ul>${config.recommendationReasons.map((reason) => `<li>${html(reason)}</li>`).join('')}</ul><h3>限制与复核</h3><ul>${config.limitations.map((item) => `<li>${html(item)}</li>`).join('')}</ul></section>
    ${reviewNotice}<section class="result-skus" aria-labelledby="sku-title"><h3 id="sku-title">工作站方案明细</h3><div class="sku-table" role="table" aria-label="工作站组件与价格">${config.skuItems.map((item) => `<div class="sku-row" role="row"><span role="cell">${html(item.category)}</span><strong role="cell">${html(item.sku)} × ${item.quantity}</strong><span role="cell">${html(item.specification)}</span><span role="cell"><strong class="sku-price">${html(formatPriceRange(item.priceRange, config.currency, loaded.exchangeRates, loaded.rules))}</strong></span></div>`).join('')}</div></section>
    <section class="result-actions" aria-label="导出和咨询"><h3>导出与咨询</h3><div><button type="button" data-action="copy-summary">复制摘要</button><button type="button" data-action="print-result">打印工作站方案</button><button type="button" data-action="download-json">下载 JSON</button><button type="button" data-action="save-local">再次保存到此浏览器</button><button type="button" data-action="clear-local">清除本机方案</button><a class="button-link" href="${html(mailto)}">邮件咨询</a><button type="button" data-action="open-wechat">微信咨询</button></div><textarea id="copy-fallback" class="copy-fallback" hidden readonly aria-label="可手动复制的方案摘要">${html(summary)}</textarea><p class="privacy-note">方案进度已自动保存在此浏览器；邮件仅打开草稿，微信二维码不会上传方案数据。</p></section>
    <dialog id="wechat-dialog" class="wechat-dialog"><button type="button" class="dialog-close" data-action="close-wechat" aria-label="关闭">×</button><h3>微信咨询</h3><img src="../assets/topstier-wechat-qr.jpg" alt="极屿星智微信咨询二维码"><p>请使用微信扫码。此页面不会上传你的配置数据。</p></dialog>
    <p><button type="button" data-action="go-step" data-step="components">返回工作站组成</button> <button type="button" data-action="reset-build">开始新的工作站方案</button></p>`;
}

function renderResult() {
  return resultView(state, currentModel(), catalog);
}

function renderMain() {
  const { main, stepper } = appElements();
  if (!main || !catalog) return;
  const views = { scenario: renderScenarios, model: renderModels, tier: renderTiers, components: renderComponents, result: renderResult };
  if (stepper) stepper.innerHTML = renderStepper(state);
  const view = canVisitStep(state, state.step)
    ? views[state.step]()
    : `<p class="eyebrow">第 ${activeStepIndex(state) + 1} 步</p><h2>还不能查看${stepLabel(state.step)}</h2><p>请先完成前面的步骤；你的选择会在完成前置条件后保留。</p>`;
  main.innerHTML = `${view}${renderStepControls(state)}`;
  main.focus({ preventScroll: true });
}

export function summaryView(current, model, open, loaded = null) {
  let health = '';
  if (loaded && current.selected.gpuIds?.length) {
    const build = completeBuild(current, loaded);
    const result = evaluateCompatibility(build, new Map(loaded.components.map((item) => [item.id, item])), loaded.rules);
    const psu = loaded.components.find((item) => item.id === build.psuId);
    const vramNeed = model ? estimateRequiredVram(model, profileFromCurrent(current)) : null;
    health = `<section class="summary-health"><h3>工作站健康</h3><p><strong>${statusName[result.status]}</strong></p><dl><div><dt>模型显存需求</dt><dd>${vramNeed == null ? '待选择模型' : `${moneyNumber(vramNeed)} GB`}</dd></div><div><dt>组件 DC 负载</dt><dd>${result.power.sustainedDcW} W</dd></div><div><dt>插座功耗范围</dt><dd>${result.power.wallPowerMinW ?? '待核对'}–${result.power.wallPowerMaxW ?? '待核对'} W</dd></div><div><dt>建议电源</dt><dd>${result.power.recommendedPsuW ?? '待核对'} W</dd></div><div><dt>持续负载余量</dt><dd>${result.power.ratedHeadroomW ?? '待核对'} W（${result.power.ratedHeadroomPct ?? '待核对'}%）</dd></div><div><dt>峰值余量</dt><dd>${result.power.peakHeadroomW ?? '待核对'} W</dd></div><div><dt>相对建议容量差</dt><dd>${result.power.recommendedCapacityDeltaW ?? '待核对'} W</dd></div></dl></section>`;
  }
  return `<button type="button" class="summary-toggle" data-action="toggle-summary" aria-expanded="${open}" aria-controls="summary-details">当前工作站摘要</button><div id="summary-details" ${open ? '' : 'hidden'}><p>${current.scenarioId ? `场景：${html(current.scenarioId)}` : '场景：未选择（专家模式可直接选模型）'}</p><p>模型：${html(model?.name ?? '未选择')}</p><p>档位：${html(tierCopy[current.tierId]?.[0] ?? '均衡推荐')}</p>${current.selected.gpuIds ? `<p>GPU：${current.selected.gpuIds.length} 张</p>` : ''}${health}<button type="button" data-action="reset-build">重置工作站方案</button></div>`;
}

function renderSummary() {
  const { summary } = appElements();
  if (!summary) return;
  const model = currentModel();
  summary.classList.toggle('is-collapsed', !summaryOpen);
  summary.innerHTML = summaryView(state, model, summaryOpen, catalog);
}

function render() {
  renderMain();
  renderSummary();
}

function persist() {
  const saved = saveState(state);
  if (!saved) announce('浏览器未允许保存本机配置');
  return Boolean(saved);
}

function compatibilityForState(current = state) {
  if (!catalog || !current.selected.gpuIds?.length) return null;
  const build = completeBuild(current, catalog);
  const byId = new Map(catalog.components.map((item) => [item.id, item]));
  const result = evaluateCompatibility(build, byId, catalog.rules);
  const model = catalog.models.find((item) => item.id === current.modelPresetId);
  if (!model) return result;
  const needed = estimateRequiredVram(model, profileFromCurrent(current));
  const capacity = build.gpuIds.reduce((total, id) => total + (byId.get(id)?.vramGb ?? 0), 0);
  const verifiedModes = model.evidence?.parallelism?.verifiedModes ?? [];
  const deploymentChecks = [
    ...(capacity < needed ? [{ status: 'blocked', code: 'model-vram', message: '模型显存不足' }] : []),
    ...(build.gpuIds.length === 2 && !verifiedModes.some((mode) => mode === 'tensor' || mode === 'offload') ? [{ status: 'blocked', code: 'model-parallelism', message: '双卡执行方式未验证' }] : []),
  ];
  return deploymentChecks.length ? { ...result, status: 'blocked', checks: [...result.checks, ...deploymentChecks] } : result;
}

function announce(message) {
  const { live } = appElements();
  if (live) live.textContent = message;
}

function currentResultConfig() {
  return resultConfig(state, currentModel(), catalog);
}

async function copyCurrentSummary() {
  const text = buildTextSummary();
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(text);
    announce('配置摘要已复制');
  } catch {
    const fallback = document.querySelector('#copy-fallback');
    if (fallback) {
      fallback.hidden = false;
      fallback.value = text;
      fallback.focus();
      fallback.select();
    }
    announce('自动复制不可用，已显示可选择的摘要文本');
  }
}

function openWechatDialog() {
  const dialog = document.querySelector('#wechat-dialog');
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

export async function handleResultAction(type, deps = {}) {
  const announce = deps.announce ?? (() => {});
  if (type === 'copy-summary') {
    const text = deps.text ?? buildTextSummary();
    try {
      const clipboard = deps.clipboard ?? globalThis.navigator?.clipboard;
      if (!clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await clipboard.writeText(text);
      announce('配置摘要已复制');
    } catch {
      const fallback = deps.fallback;
      if (fallback) { fallback.hidden = false; fallback.value = text; fallback.focus?.(); fallback.select?.(); }
      announce('自动复制不可用，已显示可选择的摘要文本');
    }
    return;
  }
  if (type === 'print-result') { (deps.print ?? globalThis.window?.print)?.(); return; }
  if (type === 'save-local') {
    const saved = deps.persist ? deps.persist() : saveState(undefined, deps.storage);
    if (saved) announce('配置已保存到这台设备');
    return;
  }
  if (type === 'clear-local') {
    try { (deps.storage ?? globalThis.localStorage)?.removeItem(STORAGE_KEY); } catch { /* storage disabled */ }
    deps.setState?.(initialState());
    deps.render?.();
    announce('已清除本机配置');
    return;
  }
  if (type === 'open-wechat') { deps.dialog?.showModal?.(); deps.dialog?.setAttribute?.('open', ''); return; }
  if (type === 'close-wechat') { deps.dialog?.close?.(); deps.dialog?.removeAttribute?.('open'); }
}

function dispatch(action) {
  if (action.type === 'toggle-summary') {
    summaryOpen = !summaryOpen;
    renderSummary();
    return;
  }
  if (action.type === 'consult') {
    const { app, live } = appElements();
    app?.dispatchEvent(new CustomEvent('workstation:consult', { detail: state }));
    if (live) live.textContent = '当前需求已准备好，咨询入口将在后续步骤接入。';
    return;
  }
  if (action.type === 'generate-config') {
    const { app } = appElements();
    const compatibility = compatibilityForState();
    if (!compatibility || compatibility.status === 'blocked') {
      announce('当前工作站方案仍有冲突，不能生成方案');
      return;
    }
    app?.dispatchEvent(new CustomEvent('workstation:generate-config', { detail: state }));
    state = reduceState(state, { type: 'go-step', step: 'result' });
    persist();
    render();
    announce(compatibility.status === 'review' ? '工作站方案已生成，请留意人工复核项' : '工作站方案已生成');
    return;
  }
  if (action.type === 'copy-summary') {
    handleResultAction(action.type, { fallback: document.querySelector('#copy-fallback'), announce: (message) => announce(message) });
    return;
  }
  if (action.type === 'print-result') {
    handleResultAction(action.type, { print: () => window.print() });
    return;
  }
  if (action.type === 'download-json') {
    const config = currentResultConfig();
    if (config?.compatibilityStatus !== 'blocked') downloadJson(config);
    return;
  }
  if (action.type === 'save-local') {
    handleResultAction(action.type, { persist, announce: (message) => announce(message) });
    return;
  }
  if (action.type === 'clear-local') {
    handleResultAction(action.type, { setState: (next) => { state = next; }, render, announce: (message) => announce(message) });
    return;
  }
  if (action.type === 'clear-local-and-retry') {
    try { globalThis.localStorage?.removeItem(STORAGE_KEY); } catch { /* storage disabled */ }
    state = initialState();
    refreshCatalog();
    return;
  }
  if (action.type === 'open-wechat') {
    handleResultAction(action.type, { dialog: document.querySelector('#wechat-dialog') });
    return;
  }
  if (action.type === 'close-wechat') {
    handleResultAction(action.type, { dialog: document.querySelector('#wechat-dialog') });
    return;
  }
  const previousStatus = compatibilityForState()?.status;
  state = reduceState(state, action);
  persist();
  render();
  if (action.type === 'restore-recommended') announce('已恢复均衡推荐配置');
  else if (action.type === 'choose-component' || action.type === 'use-alternative') {
    const nextStatus = compatibilityForState()?.status;
    if (nextStatus && nextStatus !== previousStatus) announce(`兼容状态已更新：${statusName[nextStatus]}`);
  }
}

function actionFromElement(element) {
  const type = element.dataset.action;
  if (type === 'select-scenario') return { type, id: element.dataset.id };
  if (type === 'toggle-answer') return { type, id: element.dataset.id };
  if (type === 'select-model') return { type, id: element.dataset.id };
  if (type === 'select-tier') {
    const detail = tierViewModel(currentModel(), profileForState(), catalog.components, catalog.rules);
    const tier = detail.tiers.find((item) => item.id === element.dataset.id);
    const recommendedBuild = tier.build;
    return { type, id: tier.id, build: recommendedBuild, recommendedBuild };
  }
  if (type === 'set-demand') return { type, field: element.dataset.field, value: element.value || element.dataset.value };
  if (type === 'currency-toggle') return { type: 'set-currency', currency: element.dataset.currency };
  if (type === 'choose-component' || type === 'use-alternative') return { type: 'choose-component', category: element.dataset.category, id: element.dataset.id };
  if (type === 'restore-recommended' || type === 'generate-config') return { type };
  if (type === 'go-step') return { type, step: element.dataset.step };
  return { type };
}

export function loadErrorView() {
  return '<h2>配置数据暂时无法加载</h2><p>请检查网络或稍后重试。如果旧配置引用了已移除的数据，可只清除配置状态后重试；目录文件不会被删除。</p><button type="button" data-action="retry-load">重试</button> <button type="button" data-action="clear-local-and-retry">清除本机配置状态并重试</button>';
}

function renderLoadError() {
  const { main, summary } = appElements();
  if (main) main.innerHTML = loadErrorView();
  if (summary) summary.innerHTML = '<p>摘要将在配置数据加载后显示。</p>';
}

export async function refreshCatalog({ load = loadCatalog, renderError = renderLoadError, onLoaded } = {}) {
  try {
    const nextCatalog = await load();
    if (onLoaded) onLoaded(nextCatalog);
    else {
      catalog = nextCatalog;
      if (typeof matchMedia === 'function') summaryOpen = !matchMedia('(max-width: 768px)').matches;
      render();
    }
    return nextCatalog;
  } catch {
    renderError();
    return null;
  }
}

export function bindEvents(app, { onAction = dispatch, onRetry = refreshCatalog } = {}) {
  const delegate = (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || !app.contains(target)) return;
    if (target.dataset.action === 'retry-load') {
      onRetry();
      return;
    }
    onAction(actionFromElement(target));
  };
  app.addEventListener('click', delegate);
  app.addEventListener('change', delegate);
}

async function bootstrap() {
  const { app } = appElements();
  if (!app) return;
  bindEvents(app);
  await refreshCatalog({ onLoaded: (nextCatalog) => {
    catalog = nextCatalog;
    state = restoreState(globalThis.localStorage, catalog);
    if (typeof matchMedia === 'function') summaryOpen = !matchMedia('(max-width: 768px)').matches;
    render();
  } });
}

if (typeof document !== 'undefined') bootstrap();
