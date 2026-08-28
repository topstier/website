const requiredModelFields = [
  'id', 'family', 'name', 'quantization', 'engine', 'tasks',
  'modelBaseVramGb', 'frameworkOverheadGb', 'kvCacheGbPer1k', 'sceneTags',
  'maxContextTokens', 'parallelism', 'sourceUrl', 'updatedAt',
];

export function validateCatalog(catalog) {
  const errors = [];
  const records = [...(catalog.models ?? []), ...(catalog.components ?? [])];
  const seen = new Set();
  for (const record of records) {
    if (!record.id) errors.push('record missing id');
    else if (seen.has(record.id)) errors.push(`duplicate id: ${record.id}`);
    else seen.add(record.id);
  }
  for (const model of catalog.models ?? []) {
    for (const field of requiredModelFields) {
      if (model[field] === undefined || model[field] === null) {
        errors.push(`model ${model.id ?? '<missing>'} missing ${field}`);
      }
    }
  }
  return errors;
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function stableConfigId(state, dataVersion) {
  const input = `${dataVersion}:${canonicalJson(state)}`;
  let hash = 2166136261;
  for (const char of input) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `TS-WK-${(hash >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6)}`;
}

const round100 = (value) => Math.round(value / 100) * 100;
const money = (value) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);

export function convertUsdRangeToCny(price, fx) {
  if (!fx?.rate) return null;
  return {
    minCny: round100(price.minUsd * fx.rate),
    maxCny: round100(price.maxUsd * fx.rate),
  };
}

export function formatDualPrice(price, fx) {
  const usd = `$${money(price.minUsd)}–${money(price.maxUsd)}`;
  const cny = convertUsdRangeToCny(price, fx);
  return cny ? `${usd} / ¥${money(cny.minCny)}–${money(cny.maxCny)}` : `${usd} / 汇率待更新`;
}

export function isStaleDate(date, maxAgeDays, now = new Date()) {
  return now.getTime() - new Date(`${date}T00:00:00Z`).getTime() > maxAgeDays * 86400000;
}

export function estimateRequiredVram(model, demand) {
  return model.modelBaseVramGb
    + model.frameworkOverheadGb
    + model.kvCacheGbPer1k * (demand.contextTokens / 1000) * demand.concurrency;
}

function chooseGpu(required, headroom, gpus, allowDual) {
  const target = required * (1 + headroom);
  const single = gpus
    .filter((gpu) => gpu.vramGb >= target)
    .sort((a, b) => a.vramGb - b.vramGb)[0];
  if (single) return { gpuIds: [single.id], totalVramGb: single.vramGb };
  if (!allowDual) return null;
  const dual = gpus
    .filter((gpu) => gpu.maxCount >= 2 && gpu.vramGb * 2 >= target)
    .sort((a, b) => a.vramGb - b.vramGb)[0];
  return dual ? { gpuIds: [dual.id, dual.id], totalVramGb: dual.vramGb * 2 } : null;
}

export function recommendGpuTiers(model, demand, gpus) {
  const required = estimateRequiredVram(model, demand);
  const allowDual = model.parallelism.includes('tensor') || model.parallelism.includes('offload');
  const result = {
    minimum: chooseGpu(required, 0.10, gpus, allowDual),
    balanced: chooseGpu(required, 0.25, gpus, allowDual),
    performance: chooseGpu(required, 0.40, gpus, allowDual),
  };
  if (Object.values(result).some((tier) => tier === null)) {
    return { ...result, outOfScope: true };
  }
  return result;
}

const scenarioProfiles = {
  'home-assistant': { tasks: ['text'], localOnly: true, alwaysOn: false, quietPriority: true, latencyPriority: 'balanced', concurrency: 1, contextTokens: 16000 },
  wearable: { tasks: ['text'], localOnly: true, alwaysOn: false, quietPriority: false, latencyPriority: 'high', concurrency: 1, contextTokens: 8000 },
  creator: { tasks: ['text'], localOnly: true, alwaysOn: false, quietPriority: false, latencyPriority: 'balanced', concurrency: 1, contextTokens: 16000 },
  office: { tasks: ['text'], localOnly: true, alwaysOn: true, quietPriority: true, latencyPriority: 'balanced', concurrency: 4, contextTokens: 32000 },
  lab: { tasks: ['text', 'code'], localOnly: true, alwaysOn: false, quietPriority: false, latencyPriority: 'throughput', concurrency: 2, contextTokens: 32000 },
  robotics: { tasks: ['text', 'vision'], localOnly: true, alwaysOn: true, quietPriority: false, latencyPriority: 'high', concurrency: 1, contextTokens: 8000 },
  edge: { tasks: ['text', 'vision'], localOnly: true, alwaysOn: true, quietPriority: false, latencyPriority: 'high', concurrency: 2, contextTokens: 8000 },
  datacenter: { tasks: ['text'], localOnly: true, alwaysOn: true, quietPriority: false, latencyPriority: 'throughput', concurrency: 8, contextTokens: 32000 },
};

export function profileFromScenario(id, answers = []) {
  const base = scenarioProfiles[id];
  if (!base) throw new Error(`unknown scenario: ${id}`);
  const tasks = new Set(base.tasks);
  if (answers.includes('vision')) tasks.add('vision');
  if (answers.includes('code')) tasks.add('code');
  return {
    ...base,
    tasks: [...tasks],
    sceneTags: [id],
    alwaysOn: base.alwaysOn || answers.includes('always-on'),
    localOnly: base.localOnly || answers.includes('privacy'),
  };
}

export function rankModels(models, profile) {
  const tasks = profile.tasks ?? [];
  const requestedContext = profile.contextTokens ?? 0;
  return models
    .filter((model) => tasks.every((task) => model.tasks.includes(task)))
    .map((model) => {
      const contextFit = model.maxContextTokens >= requestedContext ? 2 : -100;
      const matchedSceneTags = (model.sceneTags ?? [])
        .filter((tag) => (profile.sceneTags ?? []).includes(tag));
      const sceneFit = matchedSceneTags.length * 3;
      const reasons = [
        ...tasks.map((task) => `支持${task}`),
        ...(contextFit > 0 ? [`支持 ${requestedContext.toLocaleString()} token 上下文`] : []),
        ...matchedSceneTags.map((tag) => `匹配场景：${tag}`),
      ];
      return {
        ...model,
        reasons,
        score: tasks.length * 10 + contextFit + sceneFit,
      };
    })
    .filter((model) => model.score >= 0)
    .sort((a, b) => b.score - a.score || a.modelBaseVramGb - b.modelBaseVramGb)
    .slice(0, 3);
}

const round50 = (value) => Math.ceil(value / 50) * 50;

export function estimatePower(build, byId, rules) {
  const gpus = build.gpuIds.map((id) => byId.get(id));
  const cpu = byId.get(build.cpuId);
  const psu = byId.get(build.psuId);
  const accessoryW = [build.memoryId, build.storageId, build.coolerId]
    .map((id) => byId.get(id)?.watts ?? 0).reduce((sum, value) => sum + value, 0);
  const sustainedDcW = gpus.reduce((sum, gpu) => sum + gpu.tgpW, 0) + cpu.peakW + accessoryW + rules.otherBaseW;
  const peakDcW = gpus.reduce((sum, gpu) => sum + gpu.tgpW * gpu.transientFactor, 0) + cpu.peakW + accessoryW + rules.otherBaseW;
  const minimumPsuW = Math.max(sustainedDcW / rules.sustainedPsuUtilization, peakDcW);
  const recommendedPsuW = [850, 1000, 1200, 1350, 1500, 1600, 2000].find((w) => w >= round50(minimumPsuW)) ?? 2000;
  const wallMidW = sustainedDcW / psu.efficiency;
  return {
    sustainedDcW,
    peakDcW: Math.round(peakDcW),
    recommendedPsuW,
    wallPowerMinW: Math.round(wallMidW * (1 - rules.wallRangePct)),
    wallPowerMaxW: Math.round(wallMidW * (1 + rules.wallRangePct)),
  };
}

export function evaluateCompatibility(build, byId, rules) {
  const checks = [];
  const gpus = build.gpuIds.map((id) => byId.get(id));
  const cpu = byId.get(build.cpuId);
  const mb = byId.get(build.motherboardId);
  const memory = byId.get(build.memoryId);
  const psu = byId.get(build.psuId);
  const chassis = byId.get(build.caseId);
  const cooler = byId.get(build.coolerId);
  const add = (status, code, message) => checks.push({ status, code, message });
  add(cpu.socket === mb.socket ? 'valid' : 'blocked', 'cpu-socket', 'CPU 与主板插槽');
  add(memory.memoryType === mb.memoryType ? 'valid' : 'blocked', 'memory-type', '内存类型');
  if (!mb.formFactor || !Array.isArray(chassis.motherboardForms)) {
    add('review', 'motherboard-form', '主板尺寸或机箱支持尺寸缺失');
  } else {
    add(chassis.motherboardForms.includes(mb.formFactor) ? 'valid' : 'blocked', 'motherboard-form', '主板与机箱尺寸');
  }
  add(gpus.length <= 2 ? 'valid' : 'blocked', 'gpu-count', '显卡数量上限');
  add(gpus.every((gpu) => gpu.family === 'NVIDIA GeForce RTX' || gpu.family === 'NVIDIA RTX PRO') ? 'valid' : 'blocked', 'gpu-family', '支持的显卡系列');
  add(gpus.length <= mb.pcieSlots ? 'valid' : 'blocked', 'pcie-slots', 'PCIe 插槽数量');
  if (chassis.maxGpuLengthMm == null || gpus.some((gpu) => gpu.lengthMm == null)) add('review', 'gpu-length', '显卡长度或机箱限长缺失');
  else add(gpus.every((gpu) => gpu.lengthMm <= chassis.maxGpuLengthMm) ? 'valid' : 'blocked', 'gpu-length', '显卡长度');
  if (chassis.maxGpuSlots == null || gpus.some((gpu) => gpu.slots == null)) add('review', 'gpu-slots', '显卡厚度或机箱槽位缺失');
  else add(gpus.reduce((total, gpu) => total + gpu.slots, 0) <= chassis.maxGpuSlots ? 'valid' : 'blocked', 'gpu-slots', '显卡总厚度');
  add(cooler.sockets.includes(cpu.socket) ? 'valid' : 'blocked', 'cooler-socket', '散热器插槽');
  if (cooler.thermalCapacityW == null || cpu.peakW == null) add('review', 'cooler-capacity', '散热器或 CPU 功耗数据缺失');
  else add(cooler.thermalCapacityW >= cpu.peakW ? 'valid' : 'blocked', 'cooler-capacity', '散热器散热能力');
  if (psu.connectors == null || gpus.some((gpu) => gpu.powerConnector == null)) {
    add('review', 'psu-connectors', '显卡或电源供电接口数据缺失');
  } else {
    const connectorNeed = gpus.reduce((needs, gpu) => ({
      ...needs,
      [gpu.powerConnector]: (needs[gpu.powerConnector] ?? 0) + 1,
    }), {});
    const hasConnectors = Object.entries(connectorNeed)
      .every(([connector, count]) => (psu.connectors[connector] ?? 0) >= count);
    add(hasConnectors ? 'valid' : 'blocked', 'psu-connectors', '显卡供电接口');
  }
  const power = estimatePower(build, byId, rules);
  add(psu.ratedW >= power.recommendedPsuW ? 'valid' : 'blocked', 'psu-capacity', '电源容量');
  const status = checks.some((check) => check.status === 'blocked') ? 'blocked' : checks.some((check) => check.status === 'review') ? 'review' : 'valid';
  return { status, checks, power };
}

const buildFieldByType = {
  cpu: 'cpuId', motherboard: 'motherboardId', memory: 'memoryId',
  storage: 'storageId', psu: 'psuId', case: 'caseId', cooler: 'coolerId',
};

export function compatibleAlternatives(type, ids, build, byId, rules) {
  return ids.map((id) => {
    const candidateBuild = type === 'gpu'
      ? { ...build, gpuIds: Array(build.gpuIds.length).fill(id) }
      : { ...build, [buildFieldByType[type]]: id };
    const result = evaluateCompatibility(candidateBuild, byId, rules);
    const item = byId.get(id);
    const priceMid = ((item.price?.minUsd ?? 0) + (item.price?.maxUsd ?? 0)) / 2;
    return { id, status: result.status, checks: result.checks, priceMid };
  }).filter((item) => item.status !== 'blocked')
    .sort((a, b) => (a.status === b.status ? a.priceMid - b.priceMid : a.status === 'valid' ? -1 : 1));
}
