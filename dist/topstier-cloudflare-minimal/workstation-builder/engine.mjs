const requiredModelFields = [
  'id', 'family', 'name', 'version', 'parameterCountB', 'releaseDate',
  'quantization', 'engine', 'tasks', 'modelBaseVramGb', 'frameworkOverheadGb',
  'kvCacheGbPer1k', 'sceneTags', 'maxContextTokens', 'maxConcurrency',
  'parallelism', 'sourceUrl', 'updatedAt', 'artifact', 'evidence',
];

const compatibilityFields = {
  gpu: ['vramGb', 'tgpW', 'transientFactor', 'maxCount', 'lengthMm', 'heightMm', 'slots', 'minPcieLanes', 'powerConnector'],
  cpu: ['socket', 'peakW', 'memoryChannels'],
  motherboard: ['socket', 'memoryType', 'memorySlots', 'memoryChannels', 'maxMemoryGb', 'supportedMemoryBuffering', 'supportedEcc', 'formFactor', 'gpuSlots', 'availableCpuPcieLanes'],
  memory: ['memoryType', 'buffering', 'ecc', 'capacityGb', 'moduleCount', 'channelCount', 'watts'],
  storage: ['capacityTb', 'interface', 'watts'],
  psu: ['ratedW', 'efficiency', 'atxVersion', 'connectors'],
  case: ['maxGpuLengthMm', 'maxGpuHeightMm', 'supportedGpuHeightClasses', 'maxGpuSlots', 'motherboardForms', 'maxCpuCoolerHeightMm', 'radiatorMounts'],
  cooler: ['sockets', 'coolerType', 'heightMm', 'radiatorSizeMm', 'allowedRadiatorPositions', 'thermalCapacityW', 'supportedCpuIds', 'watts'],
};

const recipeFields = ['cpuId', 'motherboardId', 'memoryId', 'storageId', 'psuId', 'caseId', 'coolerId'];
const buildFieldTypes = {
  cpuId: 'cpu', motherboardId: 'motherboard', memoryId: 'memory', storageId: 'storage',
  psuId: 'psu', caseId: 'case', coolerId: 'cooler',
};
const isFinitePositive = (value) => Number.isFinite(value) && value > 0;
const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
const isHttps = (value) => typeof value === 'string' && /^https:\/\//.test(value);
export const isProductImagePath = (value) => typeof value === 'string' && /^assets\/products\/[a-z0-9/_-]+\.(?:webp|jpg|png)$/.test(value);

export function validateCatalog(catalog) {
  const errors = [];
  const models = Array.isArray(catalog.models) ? catalog.models : [];
  const components = Array.isArray(catalog.components) ? catalog.components : [];
  const records = [...models, ...components];
  const seen = new Set();
  for (const record of records) {
    if (!record?.id) errors.push('record missing id');
    else if (seen.has(record.id)) errors.push(`duplicate id: ${record.id}`);
    else seen.add(record.id);
  }
  for (const model of models) {
    for (const field of requiredModelFields) {
      if (model[field] === undefined || model[field] === null) errors.push(`model ${model.id ?? '<missing>'} missing ${field}`);
    }
    for (const field of ['parameterCountB', 'modelBaseVramGb', 'frameworkOverheadGb', 'maxContextTokens', 'maxConcurrency']) {
      if (!isFinitePositive(model[field])) errors.push(`model ${model.id} invalid ${field}`);
    }
    if (!Number.isFinite(model.kvCacheGbPer1k) || model.kvCacheGbPer1k < 0) errors.push(`model ${model.id} invalid kvCacheGbPer1k`);
    if (!isHttps(model.sourceUrl)) errors.push(`model ${model.id} invalid sourceUrl`);
    if (!isIsoDate(model.releaseDate)) errors.push(`model ${model.id} invalid releaseDate`);
    if (!isIsoDate(model.updatedAt)) errors.push(`model ${model.id} invalid updatedAt`);
    if (!isHttps(model.artifact?.url) || !model.artifact?.format || !isFinitePositive(model.artifact?.bits) || !isIsoDate(model.artifact?.verifiedAt)) {
      errors.push(`model ${model.id} invalid quantized artifact evidence`);
    }
    for (const field of ['vram', 'kvCache', 'engine', 'parallelism']) {
      const evidence = model.evidence?.[field];
      if (!isHttps(evidence?.sourceUrl) || !evidence?.method || !isIsoDate(evidence?.verifiedAt)) errors.push(`model ${model.id} invalid ${field} evidence`);
    }
    if (!Array.isArray(model.evidence?.parallelism?.verifiedModes)
      || model.evidence.parallelism.verifiedModes.some((mode) => !['single', 'tensor', 'offload'].includes(mode))) {
      errors.push(`model ${model.id} invalid parallelism modes`);
    }
  }
  for (const component of components) {
    if (!component.type || !compatibilityFields[component.type]) errors.push(`component ${component.id} invalid type`);
    if (!component.vendor || !component.model || !isHttps(component.sourceUrl)) errors.push(`component ${component.id} missing identity/source`);
    if (!isProductImagePath(component.image)) errors.push(`component ${component.id} invalid local image path`);
    if (!isHttps(component.imageSourceUrl) || !component.imageNote) errors.push(`component ${component.id} missing image metadata`);
    for (const field of compatibilityFields[component.type] ?? []) {
      if (!Object.hasOwn(component, field)) errors.push(`component ${component.id} missing compatibility field ${field}`);
    }
    const price = component.price;
    if (!isFinitePositive(price?.minUsd) || !isFinitePositive(price?.maxUsd) || price.minUsd > price.maxUsd) errors.push(`component ${component.id} invalid price range`);
    if (!price?.region || !price?.sourceName) errors.push(`component ${component.id} missing price source metadata`);
    if (!isIsoDate(price?.updatedAt)) errors.push(`component ${component.id} invalid price updatedAt`);
    if (price?.sourceUrl != null && !isHttps(price.sourceUrl)) errors.push(`component ${component.id} invalid price sourceUrl`);
    if (price?.sourceUrl == null && !/snapshot|快照|no specific public official price page/i.test(price?.sourceName ?? '')) {
      errors.push(`component ${component.id} price without official URL must be marked channel snapshot`);
    }
  }
  const fx = catalog.exchangeRates;
  if (fx) {
    if (fx.base !== 'USD' || fx.quote !== 'CNY') errors.push('exchange rate must be USD/CNY');
    if (!isFinitePositive(fx.rate)) errors.push('exchange rate requires finite positive rate');
    if (!fx.sourceName || !isHttps(fx.sourceUrl) || !isIsoDate(fx.updatedAt)) errors.push('exchange rate missing source/date metadata');
  }
  const rules = catalog.rules;
  if (rules) {
    for (const [tier, value] of Object.entries(rules.tierHeadroom ?? {})) {
      if (!Number.isFinite(value) || value < 0 || value >= 1) errors.push(`invalid ${tier} tier headroom`);
    }
    const byId = new Map(components.map((item) => [item.id, item]));
    for (const [tier, recipe] of Object.entries(rules.recipes ?? {})) {
      for (const field of recipeFields) {
        const item = byId.get(recipe?.[field]);
        if (!item || item.type !== buildFieldTypes[field]) errors.push(`${tier} recipe missing component reference ${field}: ${recipe?.[field] ?? '<missing>'}`);
      }
    }
    for (const [profile, overrides] of Object.entries(rules.profileRecipeOverrides ?? {})) {
      for (const [tier, recipe] of Object.entries(overrides ?? {})) {
        for (const [field, id] of Object.entries(recipe ?? {})) {
          if (!buildFieldTypes[field]) continue;
          const item = byId.get(id);
          if (!item || item.type !== buildFieldTypes[field]) errors.push(`${profile}/${tier} override missing component reference ${field}: ${id}`);
        }
      }
    }
  }
  const imageIds = new Set();
  const platformIds = new Set();
  for (const platform of catalog.platformReferences ?? []) {
    if (!platform.id || platformIds.has(platform.id)) errors.push(`duplicate platform reference id: ${platform.id ?? '<missing>'}`);
    platformIds.add(platform.id);
    if (!isProductImagePath(platform.image)) errors.push(`platform reference ${platform.id} invalid local path`);
    if (!isHttps(platform.imageSourceUrl) || !platform.imageNote) errors.push(`platform reference ${platform.id} missing image metadata`);
  }
  for (const image of catalog.referenceImages ?? []) {
    if (!image.id || imageIds.has(image.id)) errors.push(`duplicate reference image id: ${image.id ?? '<missing>'}`);
    imageIds.add(image.id);
    if (!isProductImagePath(image.src)) errors.push(`reference image ${image.id} invalid local path`);
    if (!isHttps(image.imageSourceUrl) || !image.imageNote) errors.push(`reference image ${image.id} missing image metadata`);
  }
  return errors;
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function stableConfigId(state, dataVersion) {
  const input = `${dataVersion}:${canonicalJson(state)}`;
  let hash = 2166136261;
  for (const char of input) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return `TS-WK-${(hash >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6)}`;
}

const round100 = (value) => Math.round(value / 100) * 100;
const money = (value) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
const validPrice = (price) => isFinitePositive(price?.minUsd) && isFinitePositive(price?.maxUsd) && price.minUsd <= price.maxUsd;

export function convertUsdRangeToCny(price, fx) {
  if (!validPrice(price) || !isFinitePositive(fx?.rate)) return null;
  return { minCny: round100(price.minUsd * fx.rate), maxCny: round100(price.maxUsd * fx.rate) };
}

export function formatDualPrice(price, fx) {
  if (!validPrice(price)) return '暂无可靠价格';
  const usd = `$${money(price.minUsd)}–${money(price.maxUsd)}`;
  const cny = convertUsdRangeToCny(price, fx);
  return cny ? `${usd} / ¥${money(cny.minCny)}–${money(cny.maxCny)}` : `${usd} / 汇率待更新`;
}

export function isStaleDate(date, maxAgeDays, now = new Date()) {
  if (!isIsoDate(date) || !Number.isFinite(maxAgeDays) || maxAgeDays < 0 || !Number.isFinite(now.getTime())) return true;
  return now.getTime() - new Date(`${date}T00:00:00Z`).getTime() > maxAgeDays * 86400000;
}

export function estimateRequiredVram(model, demand) {
  const contextTokens = isFinitePositive(Number(demand?.contextTokens)) ? Number(demand.contextTokens) : 0;
  const concurrency = isFinitePositive(Number(demand?.concurrency)) ? Number(demand.concurrency) : 1;
  return model.modelBaseVramGb + model.frameworkOverheadGb + model.kvCacheGbPer1k * (contextTokens / 1000) * concurrency;
}

function chooseGpu(required, headroom, gpus, verifiedModes) {
  const target = required * (1 + headroom);
  const single = gpus.filter((gpu) => isFinitePositive(gpu.vramGb) && gpu.vramGb >= target)
    .sort((a, b) => a.vramGb - b.vramGb || (a.price?.minUsd ?? Infinity) - (b.price?.minUsd ?? Infinity))[0];
  if (single) return {
    gpuIds: [single.id], gpuCount: 1, perGpuVramGb: single.vramGb, totalVramGb: single.vramGb,
    effectiveCapacityGb: single.vramGb, executionMode: 'single', memoryLimitation: '单卡显存，无跨卡通信限制',
  };
  const executionMode = verifiedModes.includes('tensor') ? 'tensor' : verifiedModes.includes('offload') ? 'offload' : null;
  if (!executionMode) return null;
  const dual = gpus.filter((gpu) => gpu.maxCount >= 2 && isFinitePositive(gpu.vramGb) && gpu.vramGb * 2 >= target)
    .sort((a, b) => a.vramGb - b.vramGb || (a.price?.minUsd ?? Infinity) - (b.price?.minUsd ?? Infinity))[0];
  return dual ? {
    gpuIds: [dual.id, dual.id], gpuCount: 2, perGpuVramGb: dual.vramGb, totalVramGb: dual.vramGb * 2,
    effectiveCapacityGb: dual.vramGb * 2, executionMode,
    memoryLimitation: `每卡 ${dual.vramGb} GB × 2；经证据支持的${executionMode === 'tensor' ? '张量并行' : '分层卸载'}分配，不构成统一显存池`,
  } : null;
}

export function recommendGpuTiers(model, demand, gpus) {
  const required = estimateRequiredVram(model, demand);
  const verifiedModes = model.evidence?.parallelism?.verifiedModes ?? [];
  const result = {
    minimum: chooseGpu(required, 0.10, gpus, verifiedModes),
    balanced: chooseGpu(required, 0.25, gpus, verifiedModes),
    performance: chooseGpu(required, 0.40, gpus, verifiedModes),
  };
  return Object.values(result).some((tier) => tier === null) ? { ...result, outOfScope: true } : result;
}

const scenarioProfiles = {
  'home-assistant': { tasks: ['text'], localOnly: true, alwaysOn: true, noisePriority: 'quiet', latencyPriority: 'balanced', concurrency: 1, contextTokens: 16000 },
  wearable: { tasks: ['text'], localOnly: true, alwaysOn: false, noisePriority: 'balanced', latencyPriority: 'high', concurrency: 1, contextTokens: 8000 },
  creator: { tasks: ['text'], localOnly: true, alwaysOn: false, noisePriority: 'balanced', latencyPriority: 'balanced', concurrency: 1, contextTokens: 16000 },
  office: { tasks: ['text'], localOnly: true, alwaysOn: true, noisePriority: 'quiet', latencyPriority: 'balanced', concurrency: 4, contextTokens: 32000 },
  lab: { tasks: ['text', 'code'], localOnly: true, alwaysOn: false, noisePriority: 'performance', latencyPriority: 'throughput', concurrency: 2, contextTokens: 32000 },
  robotics: { tasks: ['text', 'vision'], localOnly: true, alwaysOn: true, noisePriority: 'performance', latencyPriority: 'high', concurrency: 1, contextTokens: 8000 },
  edge: { tasks: ['text', 'vision'], localOnly: true, alwaysOn: true, noisePriority: 'balanced', latencyPriority: 'high', concurrency: 2, contextTokens: 8000 },
  datacenter: { tasks: ['text'], localOnly: true, alwaysOn: true, noisePriority: 'performance', latencyPriority: 'throughput', concurrency: 8, contextTokens: 32000 },
};

export function profileFromScenario(id, input = []) {
  const base = scenarioProfiles[id];
  if (!base) throw new Error(`unknown scenario: ${id}`);
  const settings = Array.isArray(input) ? { answers: input } : (input ?? {});
  const answers = Array.isArray(settings.answers) ? settings.answers : [];
  const tasks = new Set(base.tasks);
  if (answers.includes('vision')) tasks.add('vision');
  if (answers.includes('code')) tasks.add('code');
  return {
    ...base, tasks: [...tasks], sceneTags: [id],
    alwaysOn: base.alwaysOn || answers.includes('always-on'), localOnly: base.localOnly || answers.includes('privacy'),
    quietPriority: (settings.noisePriority ?? base.noisePriority) === 'quiet', quantization: settings.quantization ?? null,
    contextTokens: isFinitePositive(Number(settings.contextTokens)) ? Number(settings.contextTokens) : base.contextTokens,
    concurrency: isFinitePositive(Number(settings.concurrency)) ? Number(settings.concurrency) : base.concurrency,
    latencyPriority: settings.latencyPriority ?? base.latencyPriority, noisePriority: settings.noisePriority ?? base.noisePriority,
  };
}

export function rankModels(models, profile) {
  const tasks = profile.tasks ?? [];
  const requestedContext = profile.contextTokens ?? 0;
  const requestedConcurrency = profile.concurrency ?? 1;
  return models.filter((model) => tasks.every((task) => model.tasks.includes(task))).map((model) => {
    const contextFit = model.maxContextTokens >= requestedContext ? 2 : -100;
    const concurrencyFit = (model.maxConcurrency ?? Infinity) >= requestedConcurrency ? 2 : -100;
    const matchedSceneTags = (model.sceneTags ?? []).filter((tag) => (profile.sceneTags ?? []).includes(tag));
    const quantizationFit = !profile.quantization || model.quantization === profile.quantization ? 2 : 0;
    const efficiencyFit = profile.noisePriority === 'quiet' ? Math.max(0, 4 - model.modelBaseVramGb / 12) : 0;
    const latencyFit = profile.latencyPriority === 'high' ? Math.max(0, 4 - model.modelBaseVramGb / 12) : 0;
    const reasons = [
      ...tasks.map((task) => `支持${task}`), ...(contextFit > 0 ? [`支持 ${requestedContext.toLocaleString()} token 上下文`] : []),
      ...(concurrencyFit > 0 ? [`支持并发 ${requestedConcurrency}`] : []), ...matchedSceneTags.map((tag) => `匹配场景：${tag}`),
      ...(quantizationFit > 0 && profile.quantization ? [`量化匹配：${profile.quantization}`] : []),
    ];
    return { ...model, reasons, score: tasks.length * 10 + contextFit + concurrencyFit + matchedSceneTags.length * 3 + quantizationFit + efficiencyFit + latencyFit };
  }).filter((model) => model.score >= 0)
    .sort((a, b) => b.score - a.score || a.modelBaseVramGb - b.modelBaseVramGb).slice(0, 3);
}

const round50 = (value) => Math.ceil(value / 50) * 50;
const finiteOrZero = (value) => Number.isFinite(value) ? value : 0;

export function estimatePower(build, byId, rules) {
  const gpus = (build?.gpuIds ?? []).map((id) => byId.get(id)).filter(Boolean);
  const cpu = byId.get(build?.cpuId);
  const psu = byId.get(build?.psuId);
  const accessoryW = [build?.memoryId, build?.storageId, build?.coolerId].map((id) => finiteOrZero(byId.get(id)?.watts)).reduce((sum, value) => sum + value, 0);
  const gpuSustained = gpus.reduce((sum, gpu) => sum + finiteOrZero(gpu.tgpW), 0);
  const gpuPeak = gpus.reduce((sum, gpu) => sum + finiteOrZero(gpu.tgpW) * (isFinitePositive(gpu.transientFactor) ? gpu.transientFactor : 1), 0);
  const sustainedDcW = gpuSustained + finiteOrZero(cpu?.peakW) + accessoryW + finiteOrZero(rules?.otherBaseW);
  const peakDcW = gpuPeak + finiteOrZero(cpu?.peakW) + accessoryW + finiteOrZero(rules?.otherBaseW);
  const utilization = rules?.sustainedPsuUtilization;
  const minimumPsuW = isFinitePositive(utilization) ? Math.max(sustainedDcW / utilization, peakDcW) : Infinity;
  const recommendedPsuW = [850, 1000, 1200, 1350, 1500, 1600, 2000, 2400].find((w) => w >= round50(minimumPsuW)) ?? null;
  const wallMidW = isFinitePositive(psu?.efficiency) ? sustainedDcW / psu.efficiency : null;
  const spread = Number.isFinite(rules?.wallRangePct) ? rules.wallRangePct : 0;
  const ratedHeadroomW = Number.isFinite(psu?.ratedW) ? Math.round(psu.ratedW - sustainedDcW) : null;
  const peakHeadroomW = Number.isFinite(psu?.ratedW) ? Math.round(psu.ratedW - peakDcW) : null;
  return {
    sustainedDcW: Math.round(sustainedDcW), peakDcW: Math.round(peakDcW), recommendedPsuW,
    wallPowerMinW: wallMidW == null ? null : Math.round(wallMidW * (1 - spread)), wallPowerMaxW: wallMidW == null ? null : Math.round(wallMidW * (1 + spread)),
    ratedHeadroomW, peakHeadroomW, ratedHeadroomPct: ratedHeadroomW == null || sustainedDcW <= 0 ? null : Math.round((ratedHeadroomW / sustainedDcW) * 1000) / 10,
    recommendedCapacityDeltaW: Number.isFinite(psu?.ratedW) && Number.isFinite(recommendedPsuW) ? psu.ratedW - recommendedPsuW : null,
  };
}

const aggregateStatus = (checks) => checks.some((check) => check.status === 'blocked') ? 'blocked' : checks.some((check) => check.status === 'review') ? 'review' : 'valid';
const versionNumber = (value) => { const parsed = Number.parseFloat(String(value)); return Number.isFinite(parsed) ? parsed : null; };

export function evaluateCompatibility(build, byId, rules) {
  const checks = [];
  const add = (status, code, message) => checks.push({ status, code, message });
  const ids = [...(build?.gpuIds ?? []), ...recipeFields.map((field) => build?.[field])];
  const missingIds = ids.filter((id) => !id || !byId.get(id));
  if (missingIds.length) {
    add('blocked', 'build-reference', `配置引用了不存在的组件：${missingIds.filter(Boolean).join('、') || '组件 ID 缺失'}`);
    return { status: 'blocked', checks, power: estimatePower(build ?? {}, byId, rules ?? {}) };
  }

  const gpus = build.gpuIds.map((id) => byId.get(id));
  const cpu = byId.get(build.cpuId);
  const mb = byId.get(build.motherboardId);
  const memory = byId.get(build.memoryId);
  const psu = byId.get(build.psuId);
  const chassis = byId.get(build.caseId);
  const cooler = byId.get(build.coolerId);

  if (cpu.socket == null || mb.socket == null) add('review', 'cpu-socket', 'CPU 或主板插槽数据缺失');
  else add(cpu.socket === mb.socket ? 'valid' : 'blocked', 'cpu-socket', 'CPU 与主板插槽');
  if (memory.memoryType == null || mb.memoryType == null) add('review', 'memory-type', '内存或主板内存类型缺失');
  else add(memory.memoryType === mb.memoryType ? 'valid' : 'blocked', 'memory-type', '内存类型');
  if (!Array.isArray(mb.supportedMemoryBuffering) || memory.buffering == null) add('review', 'memory-buffering', '内存缓冲类型或主板支持列表缺失');
  else add(mb.supportedMemoryBuffering.includes(memory.buffering) ? 'valid' : 'blocked', 'memory-buffering', `${memory.buffering} 与主板缓冲内存支持`);
  if (!Array.isArray(mb.supportedEcc) || memory.ecc == null) add('review', 'memory-ecc', 'ECC 能力数据缺失');
  else add(mb.supportedEcc.includes(memory.ecc) ? 'valid' : 'blocked', 'memory-ecc', 'ECC 支持');
  if (!isFinitePositive(mb.maxMemoryGb) || !isFinitePositive(memory.capacityGb)) add('review', 'memory-capacity', '内存容量上限数据缺失');
  else add(memory.capacityGb <= mb.maxMemoryGb ? 'valid' : 'blocked', 'memory-capacity', '内存容量上限');
  if (!isFinitePositive(mb.memoryChannels) || !isFinitePositive(memory.channelCount)) add('review', 'memory-channels', '内存通道数据缺失');
  else add(memory.channelCount <= mb.memoryChannels ? 'valid' : 'blocked', 'memory-channels', '内存通道数量');
  if (!isFinitePositive(mb.memorySlots) || !isFinitePositive(memory.moduleCount)) add('review', 'memory-modules', '内存插槽或模块数量缺失');
  else add(memory.moduleCount <= mb.memorySlots ? 'valid' : 'blocked', 'memory-modules', '内存模块数量');

  if (!mb.formFactor || !Array.isArray(chassis.motherboardForms)) add('review', 'motherboard-form', '主板尺寸或机箱支持尺寸缺失');
  else add(chassis.motherboardForms.includes(mb.formFactor) ? 'valid' : 'blocked', 'motherboard-form', '主板与机箱尺寸');
  add(gpus.length <= (rules?.maxGpuCount ?? 2) ? 'valid' : 'blocked', 'gpu-count', '显卡数量上限');
  add(gpus.every((gpu) => gpu.family === 'NVIDIA GeForce RTX' || gpu.family === 'NVIDIA RTX PRO') ? 'valid' : 'blocked', 'gpu-family', '支持的显卡系列');

  if (!Array.isArray(mb.gpuSlots) || gpus.some((gpu) => !isFinitePositive(gpu.minPcieLanes))) {
    add('review', 'pcie-slots', 'PCIe 插槽数量数据缺失');
    add('review', 'pcie-electrical-width', 'PCIe 插槽电气宽度数据缺失');
    add('review', 'pcie-slot-obstruction', 'PCIe 插槽位置或显卡厚度数据缺失');
  } else {
    add(gpus.length <= mb.gpuSlots.length ? 'valid' : 'blocked', 'pcie-slots', 'PCIe 插槽数量');
    const enoughWidth = gpus.every((gpu, index) => (mb.gpuSlots[index]?.electricalLanes ?? 0) >= gpu.minPcieLanes);
    add(enoughWidth ? 'valid' : 'blocked', 'pcie-electrical-width', 'PCIe 插槽电气宽度');
    if (gpus.length < 2) add('valid', 'pcie-slot-obstruction', '单卡无双卡遮挡');
    else if (gpus.length > mb.gpuSlots.length) add('blocked', 'pcie-slot-obstruction', '可用 GPU 插槽不足，存在遮挡');
    else if (gpus.some((gpu) => !isFinitePositive(gpu.slots)) || mb.gpuSlots.some((slot) => !isFinitePositive(slot.position))) {
      add('review', 'pcie-slot-obstruction', '双卡间距或显卡厚度数据缺失');
    } else {
      const unobstructed = gpus.slice(0, -1).every((gpu, index) => mb.gpuSlots[index + 1].position - mb.gpuSlots[index].position >= Math.ceil(gpu.slots));
      add(unobstructed ? 'valid' : 'blocked', 'pcie-slot-obstruction', '双卡间距与插槽遮挡');
    }
  }
  if (!isFinitePositive(mb.availableCpuPcieLanes) || gpus.some((gpu) => !isFinitePositive(gpu.minPcieLanes))) add('review', 'pcie-lanes', 'CPU 直连 PCIe 通道数据缺失');
  else add(gpus.reduce((sum, gpu) => sum + gpu.minPcieLanes, 0) <= mb.availableCpuPcieLanes ? 'valid' : 'blocked', 'pcie-lanes', 'GPU 所需 PCIe 通道');

  if (chassis.maxGpuLengthMm == null || gpus.some((gpu) => gpu.lengthMm == null)) add('review', 'gpu-length', '显卡长度或机箱限长缺失');
  else add(gpus.every((gpu) => gpu.lengthMm <= chassis.maxGpuLengthMm) ? 'valid' : 'blocked', 'gpu-length', '显卡长度');
  if (isFinitePositive(chassis.maxGpuHeightMm) && gpus.every((gpu) => isFinitePositive(gpu.heightMm))) {
    add(gpus.every((gpu) => gpu.heightMm <= chassis.maxGpuHeightMm) ? 'valid' : 'blocked', 'gpu-height', '显卡高度');
  } else if (Array.isArray(chassis.supportedGpuHeightClasses) && gpus.every((gpu) => gpu.heightClass)) {
    add(gpus.every((gpu) => chassis.supportedGpuHeightClasses.includes(gpu.heightClass)) ? 'valid' : 'blocked', 'gpu-height', '显卡高度等级');
  } else add('review', 'gpu-height', '显卡高度或机箱高度支持数据缺失');
  if (chassis.maxGpuSlots == null || gpus.some((gpu) => gpu.slots == null)) add('review', 'gpu-slots', '显卡厚度或机箱槽位缺失');
  else add(gpus.reduce((total, gpu) => total + gpu.slots, 0) <= chassis.maxGpuSlots ? 'valid' : 'blocked', 'gpu-slots', '显卡总厚度');

  if (!Array.isArray(cooler.sockets) || cpu.socket == null) add('review', 'cooler-socket', '散热器插槽支持数据缺失');
  else add(cooler.sockets.includes(cpu.socket) ? 'valid' : 'blocked', 'cooler-socket', '散热器插槽');
  if (isFinitePositive(cooler.thermalCapacityW) && isFinitePositive(cpu.peakW)) add(cooler.thermalCapacityW >= cpu.peakW ? 'valid' : 'blocked', 'cooler-capacity', '散热器散热能力');
  else if (Array.isArray(cooler.supportedCpuIds)) add(cooler.supportedCpuIds.includes(cpu.id) ? 'valid' : 'blocked', 'cooler-capacity', '厂商 CPU 兼容性评级');
  else add('review', 'cooler-capacity', '散热器缺少可来源的热容量或 CPU 兼容性评级');
  if (cooler.coolerType == null) {
    add('review', 'air-cooler-height', '散热器类型缺失');
    add('review', 'radiator-position', '散热器类型缺失');
  } else if (cooler.coolerType === 'air') {
    if (!isFinitePositive(cooler.heightMm) || !isFinitePositive(chassis.maxCpuCoolerHeightMm)) add('review', 'air-cooler-height', '风冷高度或机箱限高缺失');
    else add(cooler.heightMm <= chassis.maxCpuCoolerHeightMm ? 'valid' : 'blocked', 'air-cooler-height', '风冷限高');
    add('valid', 'radiator-position', '风冷无需冷排位');
  } else if (cooler.coolerType === 'aio') {
    add('valid', 'air-cooler-height', '一体水冷无需风冷限高');
    if (!isFinitePositive(cooler.radiatorSizeMm) || !Array.isArray(cooler.allowedRadiatorPositions) || !chassis.radiatorMounts) add('review', 'radiator-position', '冷排尺寸、安装位置或机箱冷排位数据缺失');
    else {
      const fits = cooler.allowedRadiatorPositions.some((position) => (chassis.radiatorMounts[position] ?? 0) >= cooler.radiatorSizeMm);
      add(fits ? 'valid' : 'blocked', 'radiator-position', '冷排安装位置与尺寸');
    }
  } else {
    add('review', 'air-cooler-height', '未知散热器类型');
    add('review', 'radiator-position', '未知散热器类型');
  }

  if (psu.connectors == null || gpus.some((gpu) => gpu.powerConnector == null)) add('review', 'psu-connectors', '显卡或电源供电接口数据缺失');
  else {
    const needs = gpus.reduce((map, gpu) => ({ ...map, [gpu.powerConnector]: (map[gpu.powerConnector] ?? 0) + 1 }), {});
    add(Object.entries(needs).every(([connector, count]) => (psu.connectors[connector] ?? 0) >= count) ? 'valid' : 'blocked', 'psu-connectors', '显卡供电接口');
  }
  if (psu.atxVersion == null || gpus.some((gpu) => gpu.powerConnector == null)) add('review', 'psu-atx-version', '电源 ATX 版本或显卡接口数据缺失');
  else {
    const requiredAtx = Math.max(...gpus.map((gpu) => gpu.powerConnector === '12V-2x6' ? 3.1 : gpu.powerConnector === '12VHPWR' ? 3.0 : 2.4));
    const actualAtx = versionNumber(psu.atxVersion);
    add(actualAtx == null ? 'review' : actualAtx >= requiredAtx ? 'valid' : 'blocked', 'psu-atx-version', `电源 ATX ${psu.atxVersion} 与显卡瞬时负载规范`);
  }
  const power = estimatePower(build, byId, rules);
  if (!isFinitePositive(psu.ratedW) || !Number.isFinite(power.recommendedPsuW)) add('review', 'psu-capacity', '电源容量或负载规则缺失');
  else add(psu.ratedW >= power.recommendedPsuW ? 'valid' : 'blocked', 'psu-capacity', '电源容量');
  return { status: aggregateStatus(checks), checks, power };
}

const buildFieldByType = {
  cpu: 'cpuId', motherboard: 'motherboardId', memory: 'memoryId', storage: 'storageId',
  psu: 'psuId', case: 'caseId', cooler: 'coolerId',
};

export function compatibleAlternatives(type, ids, build, byId, rules) {
  return ids.map((id) => {
    const candidateBuild = type === 'gpu' ? { ...build, gpuIds: Array(build.gpuIds.length).fill(id) } : { ...build, [buildFieldByType[type]]: id };
    const result = evaluateCompatibility(candidateBuild, byId, rules);
    const item = byId.get(id);
    const priceMid = validPrice(item?.price) ? (item.price.minUsd + item.price.maxUsd) / 2 : Infinity;
    return { id, status: result.status, checks: result.checks, priceMid };
  }).filter((item) => item.status !== 'blocked')
    .sort((a, b) => (a.status === b.status ? a.priceMid - b.priceMid : a.status === 'valid' ? -1 : 1));
}

function priceForBuild(build, byId) {
  const counts = (build.gpuIds ?? []).reduce((map, id) => map.set(id, (map.get(id) ?? 0) + 1), new Map());
  for (const field of recipeFields) counts.set(build[field], (counts.get(build[field]) ?? 0) + 1);
  return [...counts].reduce((total, [id, count]) => {
    const price = byId.get(id)?.price;
    if (!validPrice(price)) return total;
    return { minUsd: total.minUsd + price.minUsd * count, maxUsd: total.maxUsd + price.maxUsd * count };
  }, { minUsd: 0, maxUsd: 0 });
}

export function recommendWorkstationTiers(model, demand, components, rules) {
  const gpus = components.filter((item) => item.type === 'gpu' && ['NVIDIA GeForce RTX', 'NVIDIA RTX PRO'].includes(item.family));
  const gpuTiers = recommendGpuTiers(model, demand, gpus);
  if (gpuTiers.outOfScope) return { outOfScope: true };
  const byId = new Map(components.map((item) => [item.id, item]));
  const result = { outOfScope: false };
  for (const tier of ['minimum', 'balanced', 'performance']) {
    const baseRecipe = rules.recipes?.[tier];
    const recipe = {
      ...baseRecipe,
      ...(rules.profileRecipeOverrides?.[demand?.noisePriority]?.[tier] ?? {}),
      ...(demand?.alwaysOn ? rules.profileRecipeOverrides?.alwaysOn?.[tier] ?? {} : {}),
      ...(rules.profileRecipeOverrides?.[`latency-${demand?.latencyPriority}`]?.[tier] ?? {}),
    };
    const gpu = gpuTiers[tier];
    const build = { ...recipe, gpuIds: gpu.gpuIds };
    recipeFields.forEach((field) => { if (!recipe?.[field]) build[field] = undefined; });
    result[tier] = {
      id: tier, build, gpu, performanceGrade: recipe?.performanceGrade ?? tier,
      tradeoff: recipe?.tradeoff ?? '', compatibility: evaluateCompatibility(build, byId, rules),
      totalPrice: priceForBuild(build, byId),
    };
  }
  return result;
}
