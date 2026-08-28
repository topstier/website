import {
  compatibleAlternatives,
  estimateRequiredVram,
  evaluateCompatibility,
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

const componentCategories = [
  ['gpu', 'GPU'], ['cpu', 'CPU'], ['motherboard', '主板'], ['memory', '内存'],
  ['storage', '存储'], ['psu', '电源'], ['case', '机箱'], ['cooler', '散热'],
];
const buildFieldByType = {
  cpu: 'cpuId', motherboard: 'motherboardId', memory: 'memoryId', storage: 'storageId',
  psu: 'psuId', case: 'caseId', cooler: 'coolerId',
};
const statusName = { valid: '可生成', review: '需人工复核', blocked: '存在冲突' };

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

function fullSku(item) {
  return [item.vendor, item.model].filter(Boolean).join(' ') || item.id;
}

function coreSpec(item) {
  if (item.type === 'gpu') return `${item.vramGb ?? '显存待标注'} GB 显存 · ${item.tgpW ?? '功耗待标注'} W`;
  if (item.type === 'cpu') return `${item.socket ?? '插槽待标注'} · 峰值 ${item.peakW ?? '待标注'} W`;
  if (item.type === 'motherboard') return `${item.socket ?? '插槽待标注'} · ${item.formFactor ?? '尺寸待标注'} · ${item.pcieSlots ?? '?'} 条 PCIe`;
  if (item.type === 'memory') return `${item.memoryType ?? '类型待标注'} · ${item.capacityGb ?? item.specs?.capacityGb ?? '容量待标注'} GB`;
  if (item.type === 'storage') return `${item.capacityTb ?? '容量待标注'} TB · ${item.interface ?? '接口待标注'}`;
  if (item.type === 'psu') return `${item.ratedW ?? '容量待标注'} W · ATX ${item.atxVersion ?? '待标注'}`;
  if (item.type === 'case') return `最长显卡 ${item.maxGpuLengthMm ?? '待核对'} mm · ${item.motherboardForms?.join(' / ') ?? '主板尺寸待核对'}`;
  return `支持 ${item.sockets?.join(' / ') ?? '插槽待核对'} · ${item.thermalCapacityW ?? '散热能力待核对'} W`;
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

export function componentView(current, model, loaded) {
  const build = completeBuild(current, loaded);
  const byId = new Map(loaded.components.map((item) => [item.id, item]));
  const compatibility = evaluateCompatibility(build, byId, loaded.rules);
  const fx = displayFx(loaded.exchangeRates, loaded.rules);
  const vramNeed = model ? estimateRequiredVram(model, profileFromScenario(current.scenarioId ?? 'creator', current.answers)) : null;
  const alternative = compatibility.status === 'blocked' && componentCategories
    .map(([type]) => {
      const selectedId = type === 'gpu' ? build.gpuIds[0] : build[buildFieldByType[type]];
      return compatibleAlternatives(type, loaded.components.filter((item) => item.type === type).map((item) => item.id), build, byId, loaded.rules)
        .find((item) => item.id !== selectedId);
    }).find(Boolean);
  const alternativeType = alternative && componentCategories.find(([type]) => loaded.components.find((item) => item.id === alternative.id)?.type === type)?.[0];
  const action = compatibility.status === 'blocked'
    ? '<button type="button" disabled>生成配置单</button>'
    : `<button type="button" data-action="generate-config">${compatibility.status === 'review' ? '带人工复核项生成配置单' : '生成配置单'}</button>`;
  const restoreLabel = compatibility.status === 'blocked' ? '恢复推荐配置并修复冲突' : '恢复推荐配置';
  return `<p class="eyebrow">第 4 步</p><h2>调整配件，实时查看整机健康状态</h2><p>已为 ${html(model?.name ?? '当前模型')} 保留 ${html(tierCopy[current.tierId]?.[0] ?? '推荐')} 显卡档位。选择任一候选后会立即重新检查冲突。</p>
    <section class="compatibility-summary" aria-label="整机健康状态"><h3>当前状态：${statusName[compatibility.status]}</h3><p>${checkReasons(compatibility.checks)}</p>
    <dl><div><dt>模型显存需求</dt><dd>${vramNeed == null ? '待选择模型' : `${moneyNumber(vramNeed)} GB`}</dd></div><div><dt>部件 DC 负载</dt><dd>${compatibility.power.sustainedDcW} W</dd></div><div><dt>插座功耗范围</dt><dd>${compatibility.power.wallPowerMinW}–${compatibility.power.wallPowerMaxW} W</dd></div><div><dt>建议电源</dt><dd>${compatibility.power.recommendedPsuW} W</dd></div><div><dt>实际电源余量</dt><dd>${(byId.get(build.psuId)?.ratedW ?? 0) - compatibility.power.recommendedPsuW} W</dd></div></dl></section>
    <div class="component-groups">${componentCategories.map(([type, label]) => {
      const selectedId = type === 'gpu' ? build.gpuIds[0] : build[buildFieldByType[type]];
      return `<section class="component-category"><h3>${label}</h3><div class="component-options">${loaded.components.filter((item) => item.type === type).map((item) => {
        const result = evaluateCompatibility(candidateBuild(type, item.id, build), byId, loaded.rules);
        return `<article class="component-card ${item.id === selectedId ? 'is-selected' : ''} status-${result.status}"><p class="status-label">${statusName[result.status]}</p><h4>${html(fullSku(item))}</h4><p>${html(coreSpec(item))}</p><p>${formatDualPrice(item.price, fx)}</p><p class="status-reason">${checkReasons(result.checks)}</p><button type="button" data-action="choose-component" data-category="${type}" data-id="${html(item.id)}">${item.id === selectedId ? '当前选择' : '选择此配件'}</button></article>`;
      }).join('')}</div></section>`;
    }).join('')}</div>
    <p class="component-actions">${action} <button type="button" data-action="restore-recommended">${restoreLabel}</button>${alternative ? ` <button type="button" data-action="use-alternative" data-category="${alternativeType}" data-id="${html(alternative.id)}">使用推荐替代项</button>` : ''} <button type="button" data-action="go-step" data-step="tier">更改显卡档位</button></p>`;
}

function renderComponents() {
  return componentView(state, currentModel(), catalog);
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

export function summaryView(current, model, open, loaded = null) {
  let health = '';
  if (loaded && current.selected.gpuIds?.length) {
    const build = completeBuild(current, loaded);
    const result = evaluateCompatibility(build, new Map(loaded.components.map((item) => [item.id, item])), loaded.rules);
    const psu = loaded.components.find((item) => item.id === build.psuId);
    const vramNeed = model ? estimateRequiredVram(model, profileFromScenario(current.scenarioId ?? 'creator', current.answers)) : null;
    health = `<section class="summary-health"><h3>整机健康</h3><p><strong>${statusName[result.status]}</strong></p><dl><div><dt>模型显存需求</dt><dd>${vramNeed == null ? '待选择模型' : `${moneyNumber(vramNeed)} GB`}</dd></div><div><dt>部件 DC 负载</dt><dd>${result.power.sustainedDcW} W</dd></div><div><dt>插座功耗范围</dt><dd>${result.power.wallPowerMinW}–${result.power.wallPowerMaxW} W</dd></div><div><dt>建议电源</dt><dd>${result.power.recommendedPsuW} W</dd></div><div><dt>实际电源余量</dt><dd>${(psu?.ratedW ?? 0) - result.power.recommendedPsuW} W</dd></div></dl></section>`;
  }
  return `<button type="button" class="summary-toggle" data-action="toggle-summary" aria-expanded="${open}" aria-controls="summary-details">当前配置摘要</button><div id="summary-details" ${open ? '' : 'hidden'}><p>${current.scenarioId ? `场景：${html(current.scenarioId)}` : '场景：未选择（专家模式可直接选模型）'}</p><p>模型：${html(model?.name ?? '未选择')}</p><p>档位：${html(tierCopy[current.tierId]?.[0] ?? '均衡推荐')}</p>${current.selected.gpuIds ? `<p>显卡：${current.selected.gpuIds.length} 张</p>` : ''}${health}<button type="button" data-action="reset-build">重置方案</button></div>`;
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
  if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function compatibilityForState(current = state) {
  if (!catalog || !current.selected.gpuIds?.length) return null;
  const build = completeBuild(current, catalog);
  return evaluateCompatibility(build, new Map(catalog.components.map((item) => [item.id, item])), catalog.rules);
}

function announce(message) {
  const { live } = appElements();
  if (live) live.textContent = message;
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
    app?.dispatchEvent(new CustomEvent('workstation:generate-config', { detail: state }));
    announce('配置单生成接口将在后续步骤接入。');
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
    const detail = tierViewModel(currentModel(), profileForState(), catalog.components);
    const tier = detail.tiers.find((item) => item.id === element.dataset.id);
    const recommendedBuild = recommendationFor(tier.gpuIds, catalog.components, catalog.rules);
    return { type, id: tier.id, build: recommendedBuild, recommendedBuild };
  }
  if (type === 'choose-component' || type === 'use-alternative') return { type: 'choose-component', category: element.dataset.category, id: element.dataset.id };
  if (type === 'restore-recommended' || type === 'generate-config') return { type };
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
