import {
  estimateRequiredVram,
  formatDualPrice,
  isStaleDate,
  profileFromScenario,
  rankModels,
  recommendGpuTiers,
  validateCatalog,
} from './engine.mjs';

const STORAGE_KEY = 'topstier.workstation-builder.v1';
const steps = ['scenario', 'model', 'tier', 'components', 'result'];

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

let state = initialState();
let catalog = null;
let summaryOpen = true;

export function initialState() {
  return { step: 'scenario', scenarioId: null, answers: [], modelPresetId: null, tierId: 'balanced', selected: {}, dirty: false };
}

export function reduceState(current, action) {
  if (action.type === 'select-scenario') return { ...current, scenarioId: action.id, answers: [], modelPresetId: null, selected: {}, step: 'scenario' };
  if (action.type === 'toggle-answer') {
    const answers = current.answers.includes(action.id)
      ? current.answers.filter((id) => id !== action.id)
      : [...current.answers, action.id];
    return { ...current, answers, dirty: true };
  }
  if (action.type === 'select-model') return { ...current, modelPresetId: action.id, step: 'tier' };
  if (action.type === 'select-tier') return { ...current, tierId: action.id, selected: action.build, step: 'components' };
  if (action.type === 'go-step' && steps.includes(action.step)) return { ...current, step: action.step };
  if (action.type === 'reset-build') return initialState();
  return current;
}

export function activeStepIndex(current) {
  return Math.max(0, steps.indexOf(current.step));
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

function appElements() {
  return {
    app: document.querySelector('#app'),
    main: document.querySelector('#main-panel'),
    summary: document.querySelector('#summary-panel'),
    live: document.querySelector('#live-region'),
    stepper: document.querySelector('#stepper'),
  };
}

function profileForState() {
  return profileFromScenario(state.scenarioId ?? 'creator', state.answers);
}

function currentModel() {
  return catalog?.models.find((model) => model.id === state.modelPresetId) ?? null;
}

function displayFx(exchangeRates, rules) {
  if (!exchangeRates) return null;
  return isStaleDate(exchangeRates.updatedAt, rules.fxStaleAfterDays) ? null : exchangeRates;
}

function updateProgress() {
  const { stepper } = appElements();
  if (!stepper) return;
  const active = activeStepIndex(state);
  [...stepper.children].forEach((item, index) => item.classList.toggle('is-current', index === active));
}

function renderScenarios() {
  if (!state.scenarioId) {
    return `<p class="eyebrow">第 1 步</p><h2>你想把本地 AI 用在哪里？</h2><p>所有方案仅面向本地推理；从场景开始可得到更贴近工作方式的模型建议。</p>
      ${scenarios.map(([group, items], index) => `<section aria-labelledby="scenario-group-${index}"><h3 id="scenario-group-${index}">${group}</h3><div class="choice-grid">${items.map(([id, title, description]) => `<button type="button" class="choice-card" data-action="select-scenario" data-id="${id}"><strong>${title}</strong><span>${description}</span></button>`).join('')}</div></section>`).join('')}
      <p><button type="button" data-action="go-step" data-step="model">专家模式：直接选择模型</button></p>`;
  }
  const selectedName = scenarios.flatMap(([, items]) => items).find(([id]) => id === state.scenarioId)?.[1] ?? state.scenarioId;
  return `<p class="eyebrow">第 1 步</p><h2>${html(selectedName)}：补充几个需求</h2><p>这些选择只用于推荐，不会把数据发送到服务端。</p>
    <div class="question-options" role="group" aria-label="补充需求">${questionOptions.map(([id, label]) => `<button type="button" aria-pressed="${state.answers.includes(id)}" class="${state.answers.includes(id) ? 'is-selected' : ''}" data-action="toggle-answer" data-id="${id}">${label}</button>`).join('')}</div>
    <p><button type="button" data-action="go-step" data-step="model">查看模型建议</button> <button type="button" data-action="reset-build">重新选择场景</button></p>`;
}

function renderModels() {
  const profile = profileForState();
  const models = state.scenarioId ? rankModels(catalog.models, profile) : catalog.models;
  const heading = state.scenarioId ? '最适合当前场景的模型' : '专家模式：选择模型';
  if (!models.length) return `<h2>没有匹配的模型</h2><p>请返回修改场景或追问条件。</p><button type="button" data-action="go-step" data-step="scenario">返回需求</button>`;
  return `<p class="eyebrow">第 2 步</p><h2>${heading}</h2><p>${state.scenarioId ? '已按任务覆盖、上下文与场景匹配排序，仅显示前三项。' : '可直接进入显卡推荐；未选择场景时，将按通用创作负载估算。'}</p>
    <div class="model-list">${models.map((model) => `<article class="model-card"><h3>${html(model.name)}</h3><p>${html(model.family)} · ${html(model.quantization)} · ${html(model.engine)}</p><p>任务：${model.tasks.map(html).join('、')}<br>上下文：${moneyNumber(model.maxContextTokens)} tokens<br>基础显存：${model.modelBaseVramGb} GB</p>${model.reasons ? `<ul>${model.reasons.map((reason) => `<li>${html(reason)}</li>`).join('')}</ul>` : ''}<button type="button" data-action="select-model" data-id="${html(model.id)}">选择此模型</button></article>`).join('')}</div>`;
}

export function tierViewModel(model, profile, components) {
  const gpus = components.filter((item) => item.type === 'gpu' && (item.family === 'NVIDIA GeForce RTX' || item.family === 'NVIDIA RTX PRO'));
  const tiers = recommendGpuTiers(model, profile, gpus);
  if (tiers.outOfScope) return { outOfScope: true, profile };
  const required = estimateRequiredVram(model, profile);
  return {
    profile,
    required,
    tiers: Object.entries(tiers).map(([id, build]) => {
      const parts = build.gpuIds.map((gpuId) => gpus.find((gpu) => gpu.id === gpuId));
      const price = parts.reduce((total, gpu) => ({ minUsd: total.minUsd + gpu.price.minUsd, maxUsd: total.maxUsd + gpu.price.maxUsd }), { minUsd: 0, maxUsd: 0 });
      return { id, ...build, parts, price, gpuPower: parts.reduce((total, gpu) => total + gpu.tgpW, 0) };
    }),
  };
}

export function outOfScopeView() {
  return '<p class="eyebrow">显卡范围评估</p><h2>当前需求超出双卡工作站范围</h2><p>在已验证的 NVIDIA GeForce RTX / RTX PRO 单卡或双卡组合中，无法为该模型保留所有档位所需的显存余量。</p><p><button type="button" data-action="go-step" data-step="model">返回修改模型</button> <button type="button" data-action="consult">携需求咨询</button></p>';
}

export function renderTierView(model, profile, components, exchangeRates, rules) {
  const detail = tierViewModel(model, profile, components);
  if (detail.outOfScope) return outOfScopeView();
  const fx = displayFx(exchangeRates, rules);
  return `<p class="eyebrow">第 3 步</p><h2>为 ${html(model.name)} 选择显卡档位</h2><p>按 ${moneyNumber(detail.profile.contextTokens)} token、并发 ${detail.profile.concurrency} 估算：约需 ${moneyNumber(detail.required)} GB 显存。</p><div class="tier-list">${detail.tiers.map((tier) => {
    const [name, tradeoff] = tierCopy[tier.id];
    return `<article class="tier-card"><h3>${name}</h3><p>${tier.parts.map((gpu) => `${html(gpu.model)} × ${tier.gpuIds.filter((id) => id === gpu.id).length}`).filter((value, index, array) => array.indexOf(value) === index).join(' + ')}</p><p>显存：${tier.totalVramGb} GB（余量 ${moneyNumber(tier.totalVramGb - detail.required)} GB）<br>显卡预算：${formatDualPrice(tier.price, fx)}<br>GPU 功耗：约 ${tier.gpuPower} W</p><p>${tradeoff}</p><button type="button" data-action="select-tier" data-id="${tier.id}">选择${name}</button></article>`;
  }).join('')}</div>`;
}

function renderTiers() {
  const model = currentModel();
  if (!model) return renderModels();
  return renderTierView(model, profileForState(), catalog.components, catalog.exchangeRates, catalog.rules);
}

function renderComponents() {
  const model = currentModel();
  const selectedGpus = (state.selected.gpuIds ?? []).map((id) => catalog.components.find((item) => item.id === id)).filter(Boolean);
  return `<p class="eyebrow">第 4 步</p><h2>配件预览</h2><p>已为 ${html(model?.name ?? '当前模型')} 保留 ${html(tierCopy[state.tierId]?.[0] ?? '推荐')} 显卡选择。</p><ul>${selectedGpus.map((gpu) => `<li>${html(gpu.model)} · ${gpu.vramGb} GB</li>`).join('')}</ul><p>CPU、主板、内存、存储、电源、机箱与散热器将在下一步开放编辑。当前目录包含部分缺失的物理尺寸、散热和供电数据，因此不会将整机标记为完全兼容。</p><p><strong>状态：需人工复核</strong></p><button type="button" data-action="go-step" data-step="result">查看方案预览</button> <button type="button" data-action="go-step" data-step="tier">更改显卡档位</button>`;
}

function renderResult() {
  const model = currentModel();
  return `<p class="eyebrow">第 5 步</p><h2>本地推理工作站草案</h2><p>模型：${html(model?.name ?? '未选择')}<br>场景：${html(state.scenarioId ?? '专家模式')}<br>显卡档位：${html(tierCopy[state.tierId]?.[0] ?? '未选择')}</p><p>这是可继续编辑的状态接口；导出、下单与咨询流程尚未启用。</p><p><button type="button" data-action="go-step" data-step="components">返回配件预览</button> <button type="button" data-action="reset-build">开始新的方案</button></p>`;
}

function renderMain() {
  const { main } = appElements();
  if (!main || !catalog) return;
  const views = { scenario: renderScenarios, model: renderModels, tier: renderTiers, components: renderComponents, result: renderResult };
  main.innerHTML = views[state.step]();
  updateProgress();
  main.focus({ preventScroll: true });
}

export function summaryView(current, model, open) {
  return `<button type="button" class="summary-toggle" data-action="toggle-summary" aria-expanded="${open}" aria-controls="summary-details">当前配置摘要</button><div id="summary-details" ${open ? '' : 'hidden'}><p>${current.scenarioId ? `场景：${html(current.scenarioId)}` : '场景：未选择（专家模式可直接选模型）'}</p><p>模型：${html(model?.name ?? '未选择')}</p><p>档位：${html(tierCopy[current.tierId]?.[0] ?? '均衡推荐')}</p>${current.selected.gpuIds ? `<p>显卡：${current.selected.gpuIds.length} 张</p>` : ''}<button type="button" data-action="reset-build">重置方案</button></div>`;
}

function renderSummary() {
  const { summary } = appElements();
  if (!summary) return;
  const model = currentModel();
  summary.classList.toggle('is-collapsed', !summaryOpen);
  summary.innerHTML = summaryView(state, model, summaryOpen);
}

function render() {
  renderMain();
  renderSummary();
}

function persist() {
  if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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
  state = reduceState(state, action);
  persist();
  render();
}

function actionFromElement(element) {
  const type = element.dataset.action;
  if (type === 'select-scenario') return { type, id: element.dataset.id };
  if (type === 'toggle-answer') return { type, id: element.dataset.id };
  if (type === 'select-model') return { type, id: element.dataset.id };
  if (type === 'select-tier') {
    const detail = tierViewModel(currentModel(), profileForState(), catalog.components);
    const tier = detail.tiers.find((item) => item.id === element.dataset.id);
    return { type, id: tier.id, build: { gpuIds: tier.gpuIds } };
  }
  if (type === 'go-step') return { type, step: element.dataset.step };
  return { type };
}

export function loadErrorView() {
  return '<h2>配置数据暂时无法加载</h2><p>请检查网络或稍后重试。</p><button type="button" data-action="retry-load">重试</button>';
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
  await refreshCatalog();
}

if (typeof document !== 'undefined') bootstrap();
