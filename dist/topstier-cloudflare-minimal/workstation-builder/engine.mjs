const requiredModelFields = [
  'id', 'family', 'name', 'quantization', 'engine', 'tasks',
  'modelBaseVramGb', 'frameworkOverheadGb', 'kvCacheGbPer1k',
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
  const target = Math.floor(required * (1 + headroom));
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
