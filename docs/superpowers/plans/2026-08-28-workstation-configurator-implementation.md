# 极屿星智 AI 工作站配置器 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有极屿星智 Cloudflare 静态站点中增加 `/workstation-builder/`，让用户从场景选择到模型、三档配置、配件调整和双币种配置单完成一个可信的本地 AI 工作站配置流程。

**Architecture:** 新页面使用一套响应式 HTML/CSS 和原生 JavaScript。纯函数推荐引擎读取五份本地 JSON，负责显存、三档推荐、兼容性、功耗和 USD/CNY 换算；界面层只管理五步状态、渲染、导出和本地保存。首版不增加构建工具、框架、数据库或第三方运行时依赖。

**Tech Stack:** HTML5、CSS、ES Modules、Fetch API、LocalStorage、Node.js 20+ 内置 `node:test`、Cloudflare Workers Static Assets

**Spec:** `docs/superpowers/specs/2026-08-28-workstation-configurator-design.md`

## Global Constraints

- 仅覆盖本地模型推理；不配置训练或微调。
- 模型库保持 15–25 个精选预设；不接 Hugging Face 全量数据。
- GPU 仅支持 NVIDIA GeForce RTX 与 NVIDIA RTX PRO，最多双卡。
- 全球硬件库；每个价格记录包含地区、USD 区间和更新时间。
- 页面同时显示 USD 原始价格和按带来源、时间戳汇率换算的 CNY 价格；CNY 取整到百元。
- 首版不接实时价格或汇率 API，不增加爬虫、账号、后台、支付、3D 或运行时图片生成。
- 任何数据不确定的组合标记 `review`；明确冲突标记 `blocked`，不能显示为完全兼容。
- 使用现有 `assets/topstier-t-symbol.png`，不得重绘或添加 Logo 滤镜。
- 视觉采用 Soft Cosmos 的圆角与陪伴式语言，以及 Midnight Pop 的午夜、紫蓝和克制粉色配色。
- 当前目录不是 Git 仓库。执行前先由用户将工程纳入 Git；若用户明确选择无 Git 执行，保留每个任务的验证步骤但跳过提交步骤。

## File Map

**Modify**

- `dist/topstier-cloudflare-minimal/topstier-stitch-desktop.html:246-252`：增加“工作站配置”导航入口。
- `dist/topstier-cloudflare-minimal/topstier-stitch-mobile.html:242-248`：增加移动菜单入口。

**Create**

- `dist/topstier-cloudflare-minimal/workstation-builder/index.html`：响应式页面语义结构和五步容器。
- `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`：视觉令牌、布局、响应式和打印样式。
- `dist/topstier-cloudflare-minimal/workstation-builder/app.js`：数据加载、界面状态、事件、导出和本地保存。
- `dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs`：所有可测试的纯推荐逻辑。
- `dist/topstier-cloudflare-minimal/workstation-builder/data/models.json`：精选模型量化预设。
- `dist/topstier-cloudflare-minimal/workstation-builder/data/components.json`：真实硬件 SKU。
- `dist/topstier-cloudflare-minimal/workstation-builder/data/compatibility-rules.json`：功耗余量、档位和状态规则。
- `dist/topstier-cloudflare-minimal/workstation-builder/data/reference-images.json`：配置类型到参考图的映射。
- `dist/topstier-cloudflare-minimal/workstation-builder/data/exchange-rates.json`：人工维护的 USD/CNY 汇率。
- `dist/topstier-cloudflare-minimal/workstation-builder/assets/reference-builds/quiet-single-gpu.jpg`
- `dist/topstier-cloudflare-minimal/workstation-builder/assets/reference-builds/dual-gpu-pro.jpg`
- `dist/topstier-cloudflare-minimal/workstation-builder/assets/reference-builds/creator-studio.jpg`
- `dist/topstier-cloudflare-minimal/workstation-builder/assets/reference-builds/edge-compact.jpg`
- `dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs`：显存、档位、兼容性、功耗、汇率和配置编号。
- `dist/topstier-cloudflare-minimal/workstation-builder/tests/data.test.mjs`：JSON 完整性和跨文件引用。
- `dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs`：页面结构、导航、无障碍和资源引用烟雾测试。

---

### Task 1: 建立纯函数引擎与数据契约

**Files:**

- Create: `dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs`

**Interfaces:**

- Consumes: 普通 JavaScript 对象；不读取 DOM 或文件。
- Produces: `validateCatalog(catalog): string[]`、`stableConfigId(state, dataVersion): string`，供后续数据测试和配置单调用。

- [ ] **Step 1: 写失败测试，固定数据契约与配置编号格式**

```js
// tests/engine.test.mjs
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
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `cd dist/topstier-cloudflare-minimal/workstation-builder && node --test tests/engine.test.mjs`  
Expected: FAIL，提示找不到 `engine.mjs` 或导出函数。

- [ ] **Step 3: 实现最小数据验证和稳定短哈希**

```js
// engine.mjs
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
```

- [ ] **Step 4: 运行测试并确认通过**

Run: `node --test tests/engine.test.mjs`  
Expected: 2 tests PASS。

- [ ] **Step 5: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs
git commit -m "feat: add workstation data contracts"
```

### Task 2: 实现 USD/CNY 双币种换算

**Files:**

- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs`

**Interfaces:**

- Consumes: `price = { minUsd: number, maxUsd: number, region: string, updatedAt: string }`；`fx = { base: 'USD', quote: 'CNY', rate: number, sourceUrl: string, updatedAt: string }`。
- Produces: `convertUsdRangeToCny(price, fx)`、`formatDualPrice(price, fx)`、`isStaleDate(date, maxAgeDays, now)`。

- [ ] **Step 1: 写失败测试，固定百元取整、格式和过期行为**

```js
import { convertUsdRangeToCny, formatDualPrice, isStaleDate } from '../engine.mjs';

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
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `node --test tests/engine.test.mjs`  
Expected: FAIL，提示换算函数未导出。

- [ ] **Step 3: 实现换算、格式化和日期判断**

```js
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
```

- [ ] **Step 4: 运行测试并确认通过**

Run: `node --test tests/engine.test.mjs`  
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs
git commit -m "feat: add dual currency pricing"
```

### Task 3: 实现显存估算和三档 GPU 推荐

**Files:**

- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs`

**Interfaces:**

- Consumes: 模型预设、`demand = { contextTokens, concurrency }`、GPU 记录。
- Produces: `estimateRequiredVram(model, demand): number`、`recommendGpuTiers(model, demand, gpus): { minimum, balanced, performance }`。

- [ ] **Step 1: 写失败测试，覆盖单卡、双卡和禁止简单相加**

```js
import { estimateRequiredVram, recommendGpuTiers } from '../engine.mjs';

const model = {
  id: 'qwen-32b-int4', modelBaseVramGb: 20, frameworkOverheadGb: 2,
  kvCacheGbPer1k: 0.25, parallelism: ['single', 'tensor'],
};
const gpus = [
  { id: 'gpu-24', vramGb: 24, maxCount: 2 },
  { id: 'gpu-32', vramGb: 32, maxCount: 2 },
  { id: 'gpu-48', vramGb: 48, maxCount: 2 },
];

test('estimates VRAM from baseline, framework, context and concurrency', () => {
  assert.equal(estimateRequiredVram(model, { contextTokens: 8000, concurrency: 1 }), 24);
});

test('creates minimum, balanced and performance tiers with headroom', () => {
  const tiers = recommendGpuTiers(model, { contextTokens: 8000, concurrency: 1 }, gpus);
  assert.equal(tiers.minimum.gpuIds[0], 'gpu-32');
  assert.equal(tiers.balanced.gpuIds[0], 'gpu-32');
  assert.equal(tiers.performance.gpuIds[0], 'gpu-48');
});

test('does not sum dual GPU memory when model lacks verified parallelism', () => {
  const noParallel = { ...model, modelBaseVramGb: 40, parallelism: ['single'] };
  const tiers = recommendGpuTiers(noParallel, { contextTokens: 8000, concurrency: 1 }, gpus);
  assert.equal(tiers.minimum.gpuIds.length, 1);
  assert.equal(tiers.minimum.gpuIds[0], 'gpu-48');
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `node --test tests/engine.test.mjs`  
Expected: FAIL，推荐函数未实现。

- [ ] **Step 3: 实现显存公式和档位选择**

```js
export function estimateRequiredVram(model, demand) {
  return model.modelBaseVramGb
    + model.frameworkOverheadGb
    + model.kvCacheGbPer1k * (demand.contextTokens / 1000) * demand.concurrency;
}

function chooseGpu(required, headroom, gpus, allowDual) {
  const target = required * (1 + headroom);
  const single = gpus.filter((gpu) => gpu.vramGb >= target).sort((a, b) => a.vramGb - b.vramGb)[0];
  if (single) return { gpuIds: [single.id], totalVramGb: single.vramGb };
  if (!allowDual) return null;
  const dual = gpus.filter((gpu) => gpu.maxCount >= 2 && gpu.vramGb * 2 >= target).sort((a, b) => a.vramGb - b.vramGb)[0];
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
```

- [ ] **Step 4: 运行测试并确认通过**

Run: `node --test tests/engine.test.mjs`  
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs
git commit -m "feat: add model memory recommendations"
```

### Task 4: 实现功耗与硬件兼容性校验

**Files:**

- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs`

**Interfaces:**

- Consumes: `build = { gpuIds, cpuId, motherboardId, memoryId, storageId, psuId, caseId, coolerId }` 和硬件索引。
- Produces: `estimatePower(build, byId, rules)`、`evaluateCompatibility(build, byId, rules)`，状态为 `valid | review | blocked`。

- [ ] **Step 1: 写失败测试，覆盖功耗、接口、槽位和缺失尺寸**

```js
import { estimatePower, evaluateCompatibility } from '../engine.mjs';

const byId = new Map([
  ['gpu', { id: 'gpu', type: 'gpu', tgpW: 575, transientFactor: 1.25, slots: 3.5, lengthMm: 340, powerConnector: '12V-2x6' }],
  ['cpu', { id: 'cpu', type: 'cpu', socket: 'AM5', peakW: 230 }],
  ['mb', { id: 'mb', type: 'motherboard', socket: 'AM5', pcieSlots: 1, memoryType: 'DDR5' }],
  ['ram', { id: 'ram', type: 'memory', memoryType: 'DDR5', watts: 24 }],
  ['ssd', { id: 'ssd', type: 'storage', watts: 10 }],
  ['psu', { id: 'psu', type: 'psu', ratedW: 1200, efficiency: 0.92, connectors: { '12V-2x6': 1 }, atxVersion: 3.1 }],
  ['case', { id: 'case', type: 'case', maxGpuLengthMm: 360, maxGpuSlots: 4, motherboardForms: ['ATX'] }],
  ['cooler', { id: 'cooler', type: 'cooler', sockets: ['AM5'], thermalCapacityW: 280, watts: 12 }],
]);
const build = { gpuIds: ['gpu'], cpuId: 'cpu', motherboardId: 'mb', memoryId: 'ram', storageId: 'ssd', psuId: 'psu', caseId: 'case', coolerId: 'cooler' };
const rules = { otherBaseW: 60, sustainedPsuUtilization: 0.8, wallRangePct: 0.05 };

test('separates DC load, wall power and recommended PSU', () => {
  const power = estimatePower(build, byId, rules);
  assert.equal(power.sustainedDcW, 911);
  assert.equal(power.recommendedPsuW, 1200);
  assert.ok(power.wallPowerMinW < power.wallPowerMaxW);
});

test('blocks connector or slot conflicts and reviews missing dimensions', () => {
  assert.equal(evaluateCompatibility(build, byId, rules).status, 'valid');
  const dual = { ...build, gpuIds: ['gpu', 'gpu'] };
  assert.equal(evaluateCompatibility(dual, byId, rules).status, 'blocked');
  const missingLength = new Map(byId);
  missingLength.set('case', { ...byId.get('case'), maxGpuLengthMm: null });
  assert.equal(evaluateCompatibility(build, missingLength, rules).status, 'review');
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `node --test tests/engine.test.mjs`  
Expected: FAIL，功耗和兼容函数未实现。

- [ ] **Step 3: 实现功耗计算与三级状态聚合**

```js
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
  add(gpus.length <= mb.pcieSlots ? 'valid' : 'blocked', 'pcie-slots', 'PCIe 插槽数量');
  if (chassis.maxGpuLengthMm == null) add('review', 'gpu-length', '机箱显卡限长缺失');
  else add(gpus.every((gpu) => gpu.lengthMm <= chassis.maxGpuLengthMm) ? 'valid' : 'blocked', 'gpu-length', '显卡长度');
  add(gpus.every((gpu) => gpu.slots <= chassis.maxGpuSlots) ? 'valid' : 'blocked', 'gpu-slots', '显卡厚度');
  add(cooler.sockets.includes(cpu.socket) ? 'valid' : 'blocked', 'cooler-socket', '散热器插槽');
  const connectorNeed = gpus.reduce((sum, gpu) => sum + (gpu.powerConnector === '12V-2x6' ? 1 : 0), 0);
  add((psu.connectors['12V-2x6'] ?? 0) >= connectorNeed ? 'valid' : 'blocked', 'psu-connectors', '显卡供电接口');
  const power = estimatePower(build, byId, rules);
  add(psu.ratedW >= power.recommendedPsuW ? 'valid' : 'blocked', 'psu-capacity', '电源容量');
  const status = checks.some((c) => c.status === 'blocked') ? 'blocked' : checks.some((c) => c.status === 'review') ? 'review' : 'valid';
  return { status, checks, power };
}
```

- [ ] **Step 4: 运行测试并确认通过**

Run: `node --test tests/engine.test.mjs`  
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs
git commit -m "feat: add workstation power and compatibility checks"
```

### Task 5: 建立精选模型、硬件、汇率与参考图数据

**Files:**

- Create: `dist/topstier-cloudflare-minimal/workstation-builder/data/models.json`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/data/components.json`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/data/compatibility-rules.json`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/data/reference-images.json`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/data/exchange-rates.json`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/tests/data.test.mjs`

**Interfaces:**

- Consumes: Task 1 的 `validateCatalog`。
- Produces: 浏览器可 `fetch()` 的完整静态目录；`components.json` 顶层为 `{ version, items }`。

- [ ] **Step 1: 写失败的数据完整性测试**

```js
// tests/data.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateCatalog, isStaleDate } from '../engine.mjs';

const json = async (name) => JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8'));

test('catalog has approved scope and valid references', async () => {
  const [models, components, compatibilityRules, referenceImages, exchangeRates] = await Promise.all([
    json('models.json'), json('components.json'), json('compatibility-rules.json'),
    json('reference-images.json'), json('exchange-rates.json'),
  ]);
  assert.ok(models.items.length >= 15 && models.items.length <= 25);
  assert.ok(components.items.filter((item) => item.type === 'gpu').every((gpu) => gpu.vendor === 'NVIDIA'));
  assert.equal(compatibilityRules.maxGpuCount, 2);
  assert.equal(exchangeRates.base, 'USD');
  assert.equal(exchangeRates.quote, 'CNY');
  assert.ok(exchangeRates.rate > 0);
  assert.match(exchangeRates.sourceUrl, /^https:\/\//);
  assert.equal(isStaleDate(exchangeRates.updatedAt, 30, new Date()), false);
  assert.ok(models.items.every((model) => /^https:\/\//.test(model.sourceUrl)));
  assert.ok(components.items.every((item) => /^https:\/\//.test(item.sourceUrl)));
  assert.ok(components.items.every((item) => !isStaleDate(item.price.updatedAt, 90, new Date())));
  assert.ok(referenceImages.items.every((image) => /^assets\/reference-builds\/.+\.jpg$/.test(image.src)));
  assert.deepEqual(validateCatalog({
    models: models.items, components: components.items,
    referenceImages: referenceImages.items, exchangeRates,
  }), []);
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `node --test tests/data.test.mjs`  
Expected: FAIL，五个 JSON 文件不存在。

- [ ] **Step 3: 创建规则、汇率和参考图映射文件**

```json
// data/compatibility-rules.json
{
  "version": "2026.08.28",
  "maxGpuCount": 2,
  "tierHeadroom": { "minimum": 0.10, "balanced": 0.25, "performance": 0.40 },
  "otherBaseW": 60,
  "sustainedPsuUtilization": 0.80,
  "wallRangePct": 0.05,
  "priceStaleAfterDays": 90,
  "fxStaleAfterDays": 30
}
```

`exchange-rates.json` 必须使用实施当天中国外汇交易中心 / 中国人民银行公布的 USD/CNY 参考值，并写入官方 `sourceUrl` 和 ISO 日期；不得复制本计划中的示例数字。

```json
{
  "base": "USD",
  "quote": "CNY",
  "rate": 7.2,
  "sourceName": "中国外汇交易中心人民币汇率中间价",
  "sourceUrl": "https://www.chinamoney.com.cn/",
  "updatedAt": "2026-08-28"
}
```

`reference-images.json` 固定四个映射 ID：`quiet-single-gpu`、`dual-gpu-pro`、`creator-studio`、`edge-compact`，每项包含 `src`、`alt`、`sceneTags`、`minGpuCount`、`maxGpuCount` 和 `disclaimer`。

- [ ] **Step 4: 填充 15–25 个模型预设**

首批使用 16 个量化预设：Qwen 系列 7B、14B、32B、72B 与视觉 7B/32B；DeepSeek 蒸馏 7B、14B、32B、70B；Llama 8B、70B 与视觉 11B；Mistral 24B；Gemma 12B、27B。每项必须从模型官方页面填写真实来源、显存基线、上下文、引擎和并行能力。不能用参数量公式替代 `modelBaseVramGb`。

完整记录遵循：

```json
{
  "id": "qwen-32b-int4",
  "family": "Qwen",
  "name": "Qwen 32B",
  "quantization": "INT4",
  "engine": "llama.cpp",
  "tasks": ["text", "code"],
  "modelBaseVramGb": 20,
  "frameworkOverheadGb": 2,
  "kvCacheGbPer1k": 0.25,
  "maxContextTokens": 32768,
  "parallelism": ["single", "offload"],
  "sourceUrl": "https://huggingface.co/Qwen",
  "updatedAt": "2026-08-28"
}
```

实现时将示例中的聚合来源替换为具体模型官方页面，并保存验证日期。

- [ ] **Step 5: 填充现实可购硬件 SKU**

最小硬件目录包含：6 张 NVIDIA GPU、4 个 CPU、4 张主板、4 组内存、4 个 SSD、5 个电源、4 个机箱、4 个散热器。GPU 至少覆盖 16GB、24GB、32GB、48GB 和 96GB 显存档位；每个非 GPU 类别至少提供一个单卡均衡方案和一个双卡专业方案可用的 SKU。

每个 SKU 使用厂商产品页，填写厂商、完整型号、规格、尺寸、功耗、接口、USD 价格区间、地区、价格来源和时间。数据缺失的关键物理字段写 `null`，不得猜测；校验结果会转为 `review`。

- [ ] **Step 6: 运行数据测试并修复全部错误**

Run: `node --test tests/data.test.mjs`  
Expected: PASS；无重复 ID、缺字段、非法 GPU 厂商或缺汇率。

- [ ] **Step 7: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/data \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/data.test.mjs
git commit -m "feat: add curated workstation catalog"
```

### Task 6: 创建五步页面骨架与视觉系统

**Files:**

- Create: `dist/topstier-cloudflare-minimal/workstation-builder/index.html`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs`
- Modify: `dist/topstier-cloudflare-minimal/topstier-stitch-desktop.html:246-252`
- Modify: `dist/topstier-cloudflare-minimal/topstier-stitch-mobile.html:242-248`

**Interfaces:**

- Consumes: 现有 Logo `../assets/topstier-t-symbol.png`。
- Produces: `#app`、`#stepper`、`#main-panel`、`#summary-panel`、`#live-region`，供 `app.js` 渲染。

- [ ] **Step 1: 写失败的 HTML 烟雾测试**

```js
// tests/html.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('builder contains required landmarks and local assets', async () => {
  const html = await read('../index.html');
  assert.match(html, /lang="zh-CN"/);
  assert.match(html, /id="stepper"/);
  assert.match(html, /id="main-panel"/);
  assert.match(html, /id="summary-panel"/);
  assert.match(html, /id="live-region"[^>]*aria-live="polite"/);
  assert.match(html, /topstier-t-symbol\.png/);
  assert.doesNotMatch(html, /cdn\.tailwindcss|unpkg|jsdelivr/);
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `node --test tests/html.test.mjs`  
Expected: FAIL，`index.html` 不存在。

- [ ] **Step 3: 写最小语义页面**

`index.html` 必须包含：Logo 链接、五步有序列表、主面板、摘要面板、礼貌级 live region、无 JavaScript 提示、`styles.css` 和 `app.js`。不要复制现有桌面 / 移动双页面结构。

```html
<main id="app" class="builder-shell">
  <ol id="stepper" class="stepper" aria-label="配置进度"></ol>
  <div class="builder-layout">
    <section id="main-panel" tabindex="-1"></section>
    <aside id="summary-panel" aria-label="当前配置摘要"></aside>
  </div>
  <p id="live-region" class="sr-only" aria-live="polite"></p>
</main>
```

- [ ] **Step 4: 实现 Soft Cosmos × Midnight Pop 样式**

在 `:root` 定义 `--bg:#090b14`、`--panel:#121625`、`--text:#f5f4fb`、`--muted:#a3a4b5`、`--blue:#8e9fff`、`--violet:#a677ff`、`--pink:#ff9fc9`、`--mint:#71dbbf`。卡片圆角 16–22px；焦点使用 2px `--blue` 外环；正文最小 16px；移动端 768px 以下摘要改为主内容后的折叠面板。

增加 `@media (prefers-reduced-motion: reduce)` 和 `@media print`。打印时隐藏导航、按钮和步骤，只保留配置单。

- [ ] **Step 5: 在现有桌面和移动导航中增加入口**

桌面导航新增：

```html
<a class="nav-link text-on-surface-variant border-b-2 border-transparent pb-1 font-body-md text-body-md hover:text-primary transition-colors duration-200" href="workstation-builder/">工作站配置</a>
```

移动菜单新增：

```html
<a class="nav-link font-headline-lg-mobile text-headline-lg-mobile text-on-surface-variant border-l-2 border-transparent hover:text-primary transition-colors pl-4" href="workstation-builder/">工作站配置</a>
```

- [ ] **Step 6: 运行 HTML 测试并确认通过**

Run: `node --test tests/html.test.mjs`  
Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/index.html \
  dist/topstier-cloudflare-minimal/workstation-builder/styles.css \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs \
  dist/topstier-cloudflare-minimal/topstier-stitch-desktop.html \
  dist/topstier-cloudflare-minimal/topstier-stitch-mobile.html
git commit -m "feat: add workstation builder shell"
```

### Task 7: 实现五步状态与场景到模型推荐

**Files:**

- Create: `dist/topstier-cloudflare-minimal/workstation-builder/app.js`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs`

**Interfaces:**

- Consumes: 五个 JSON、`recommendGpuTiers`。
- Produces: `loadCatalog()`、`initialState()`、`reduceState(state, action)`、`rankModels(models, profile)`、浏览器五步渲染。

- [ ] **Step 1: 写失败测试，固定场景画像和 reducer 行为**

```js
import { profileFromScenario, rankModels } from '../engine.mjs';

test('home assistant profile favors local multimodal and quiet operation', () => {
  const profile = profileFromScenario('home-assistant', ['privacy', 'always-on', 'vision']);
  assert.deepEqual(profile.tasks.sort(), ['text', 'vision']);
  assert.equal(profile.localOnly, true);
  assert.equal(profile.alwaysOn, true);
  assert.equal(profile.quietPriority, true);
});

test('rankModels excludes unsupported tasks', () => {
  const models = [
    { id: 'text', tasks: ['text'] },
    { id: 'vision', tasks: ['text', 'vision'] },
  ];
  assert.equal(rankModels(models, { tasks: ['text', 'vision'] })[0].id, 'vision');
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `node --test tests/engine.test.mjs`  
Expected: FAIL，画像与排序函数未实现。

- [ ] **Step 3: 实现场景映射和可解释排序**

`profileFromScenario` 返回 `tasks`、`localOnly`、`alwaysOn`、`quietPriority`、`latencyPriority`、`concurrency` 和 `contextTokens`。`rankModels` 先排除任务不匹配，再按任务覆盖、场景标签和上下文匹配评分，返回前三名并带 `reasons` 数组。

```js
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
  return models
    .filter((model) => profile.tasks.every((task) => model.tasks.includes(task)))
    .map((model) => {
      const reasons = profile.tasks.map((task) => `支持${task}`);
      const contextFit = model.maxContextTokens >= profile.contextTokens ? 2 : -100;
      const sceneFit = (model.sceneTags ?? []).filter((tag) => tag === profile.latencyPriority).length;
      return { ...model, reasons, score: profile.tasks.length * 10 + contextFit + sceneFit };
    })
    .filter((model) => model.score >= 0)
    .sort((a, b) => b.score - a.score || a.modelBaseVramGb - b.modelBaseVramGb)
    .slice(0, 3);
}
```

- [ ] **Step 4: 实现浏览器状态与数据加载**

```js
const STORAGE_KEY = 'topstier.workstation-builder.v1';
const steps = ['scenario', 'model', 'tier', 'components', 'result'];

function initialState() {
  return { step: 'scenario', scenarioId: null, answers: [], modelPresetId: null, tierId: 'balanced', selected: {}, dirty: false };
}

function reduceState(state, action) {
  if (action.type === 'select-scenario') return { ...state, scenarioId: action.id, answers: [], step: 'scenario' };
  if (action.type === 'select-model') return { ...state, modelPresetId: action.id, step: 'tier' };
  if (action.type === 'select-tier') return { ...state, tierId: action.id, selected: action.build, step: 'components' };
  if (action.type === 'go-step' && steps.includes(action.step)) return { ...state, step: action.step };
  if (action.type === 'reset-build') return initialState();
  return state;
}
```

`loadCatalog()` 使用相对路径并行 fetch 五个 JSON，任何一个失败时在 `#main-panel` 显示“配置数据暂时无法加载”和重试按钮，不渲染空白页。

- [ ] **Step 5: 渲染场景、追问、模型和三档配置**

场景卡分“个人与家庭”和“专业与组织”。场景追问使用按钮组；每个模型卡显示适用原因、量化、上下文和显存需求；每档配置显示双币种、显存余量、功耗和取舍。事件统一通过 `#app` 的 click/change 委托进入 `dispatch(action)`。

如果 `recommendGpuTiers` 返回 `outOfScope: true`，页面不得展示不完整档位；改为显示“当前需求超出双卡工作站范围”，并提供返回修改模型和携需求咨询两个动作。

- [ ] **Step 6: 运行测试并浏览器烟雾验证**

Run: `node --test tests/*.test.mjs`  
Expected: 全部 PASS。

Run: `python3 -m http.server 4173 --directory dist/topstier-cloudflare-minimal`  
Open: `http://localhost:4173/workstation-builder/`  
Expected: 从家庭助手完成到三档配置；刷新后不会出现控制台错误。

- [ ] **Step 7: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/app.js \
  dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs
git commit -m "feat: add guided workstation recommendations"
```

### Task 8: 实现配件调整、实时校验和友好恢复

**Files:**

- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/app.js`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs`

**Interfaces:**

- Consumes: `evaluateCompatibility`、`estimatePower`、当前 `state.selected`。
- Produces: 配件选择器、`valid/review/blocked` 状态、替代建议和“恢复推荐配置”。

- [ ] **Step 1: 写失败测试，固定替代项选择**

```js
import { compatibleAlternatives } from '../engine.mjs';

test('compatibleAlternatives removes blocked choices but keeps review choices labeled', () => {
  const altById = new Map(byId);
  altById.set('psu-850', { ...byId.get('psu'), id: 'psu-850', ratedW: 850, price: { minUsd: 150, maxUsd: 190 } });
  altById.set('psu-1200', { ...byId.get('psu'), id: 'psu-1200', ratedW: 1200, price: { minUsd: 250, maxUsd: 320 } });
  const altBuild = { ...build, psuId: 'psu-850' };
  const alternatives = compatibleAlternatives('psu', ['psu-850', 'psu-1200'], altBuild, altById, rules);
  assert.deepEqual(alternatives.map((item) => item.id), ['psu-1200']);
  assert.equal(alternatives[0].status, 'valid');
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `node --test tests/engine.test.mjs`  
Expected: FAIL，替代项函数未实现。

- [ ] **Step 3: 实现替代项评估**

`compatibleAlternatives(type, ids, build, byId, rules)` 逐项替换当前类型，调用 `evaluateCompatibility`，过滤 `blocked`，保留 `review` 并附带 `checks`。排序顺序为 `valid`、`review`，再按 USD 中位价升序。

```js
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
```

- [ ] **Step 4: 渲染配件类别和固定健康摘要**

左侧类别固定为 GPU、CPU、主板、内存、存储、电源、机箱、散热。候选卡显示完整 SKU、核心规格、双币种和状态原因。摘要显示：模型显存、部件直流负载、插座功耗范围、建议电源、实际电源余量、总体兼容状态。

`blocked` 状态禁用“生成配置单”，并显示“使用推荐替代项”；`review` 允许继续，但按钮文案改为“带人工复核项生成配置单”。

- [ ] **Step 5: 实现恢复推荐配置和 live region**

进入配件调整时保存 `recommendedBuild` 快照。点击恢复时覆盖 `state.selected`，重新计算并向 `#live-region` 写入“已恢复均衡推荐配置”。每次冲突变化只播报最新状态，不连续朗读全部部件。

- [ ] **Step 6: 运行测试和手工冲突矩阵**

Run: `node --test tests/*.test.mjs`  
Expected: 全部 PASS。

手工验证：单卡正常、双卡正常、双卡插槽不足、GPU 超长、电源接口不足、功率不足、尺寸缺失。Expected: 前两项可生成，其余按 `blocked` 或 `review` 展示且原因明确。

- [ ] **Step 7: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/app.js \
  dist/topstier-cloudflare-minimal/workstation-builder/styles.css \
  dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/engine.test.mjs
git commit -m "feat: add live workstation compatibility"
```

### Task 9: 加入成品参考图、配置单、导出和咨询

**Files:**

- Create: `dist/topstier-cloudflare-minimal/workstation-builder/assets/reference-builds/quiet-single-gpu.jpg`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/assets/reference-builds/dual-gpu-pro.jpg`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/assets/reference-builds/creator-studio.jpg`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/assets/reference-builds/edge-compact.jpg`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/app.js`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs`

**Interfaces:**

- Consumes: `stableConfigId`、`formatDualPrice`、`reference-images.json`。
- Produces: `selectReferenceImage(build, profile, mappings)`、`buildTextSummary()`、`downloadJson()`、`saveState()`、邮件和微信咨询入口。

- [ ] **Step 1: 写失败测试，要求参考图、双币种和免责声明存在**

```js
// 将文件顶部导入改为：
import { readFile, stat } from 'node:fs/promises';

test('result page templates expose reference image disclaimer and exports', async () => {
  const source = await read('../app.js');
  assert.match(source, /成品外观参考，非精确 SKU 渲染/);
  assert.match(source, /formatDualPrice/);
  assert.match(source, /window\.print/);
  assert.match(source, /downloadJson/);
  assert.match(source, /hi@topstier\.com/);
  for (const name of ['quiet-single-gpu.jpg', 'dual-gpu-pro.jpg', 'creator-studio.jpg', 'edge-compact.jpg']) {
    const file = await stat(new URL(`../assets/reference-builds/${name}`, import.meta.url));
    assert.ok(file.size > 10000 && file.size <= 600000, `${name} must be 10KB–600KB`);
  }
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `node --test tests/html.test.mjs`  
Expected: FAIL，结果页功能尚不存在。

- [ ] **Step 3: 使用 ImageGen 创建四张精选参考图**

调用 `imagegen` skill 和内置 ImageGen，每张图单独生成。共同约束：写实商业产品摄影、完整机箱、真实可组装比例、无品牌 Logo、无文字、无水印、无悬浮部件、无过度 RGB、午夜紫蓝背景、横向构图。

- `quiet-single-gpu`：静音 ATX 塔式、单张大型三槽 GPU、网孔前面板、整洁风道。
- `dual-gpu-pro`：宽体专业塔式、两张双 / 三槽工作站 GPU、足够间距、专业散热和 1600W 级供电布局。
- `creator-studio`：桌面工作室环境中的单卡塔式，克制灯光和创作工具氛围，不出现人物。
- `edge-compact`：紧凑型边缘推理工作站、单张短 GPU、工业感接口和高风量网孔。

生成后用原生 `sips` 转换并缩放：

```bash
sips -s format jpeg -s formatOptions 85 -Z 1600 input.png --out assets/reference-builds/quiet-single-gpu.jpg
```

每张最终 JPG 不超过 600KB；删除元数据副本不属于产品资产。

- [ ] **Step 4: 实现结果页和参考图选择**

结果页顶部左侧显示参考图，右侧显示场景、模型、档位、模型适配、显存、插座功耗和双币种价格。图下注明“成品外观参考，非精确 SKU 渲染；最终以具体机箱与配件为准”。

`selectReferenceImage` 优先匹配 `sceneTags`，再匹配 GPU 数量；无匹配时回退到 `quiet-single-gpu`，但不改变兼容性结果。

```js
function selectReferenceImage(build, profile, mappings) {
  const gpuCount = build.gpuIds.length;
  const candidates = mappings.filter((item) => gpuCount >= item.minGpuCount && gpuCount <= item.maxGpuCount);
  const scored = candidates.map((item) => ({
    item,
    score: item.sceneTags.filter((tag) => profile.sceneTags.includes(tag)).length,
  })).sort((a, b) => b.score - a.score);
  return scored[0]?.item ?? mappings.find((item) => item.id === 'quiet-single-gpu');
}
```

- [ ] **Step 5: 实现复制、打印、本机 JSON 和本地保存**

```js
function downloadJson(config) {
  const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement('a'), { href: url, download: `${config.id}.json` });
  anchor.click();
  URL.revokeObjectURL(url);
}
```

复制摘要使用 Clipboard API；失败时显示可选择的 `<textarea>`。打印调用 `window.print()`。LocalStorage 只保存非个人配置状态，并提供“清除本机配置”。

- [ ] **Step 6: 实现咨询入口**

生成 `mailto:hi@topstier.com`，主题包含配置编号，正文包含模型、完整 SKU、双币种、功耗和复核项。页面只打开邮件草稿，不代替用户发送。微信入口复用 `../assets/topstier-wechat-qr.jpg`，二维码弹窗不上传数据。

- [ ] **Step 7: 运行测试和视觉验证**

Run: `node --test tests/*.test.mjs`  
Expected: 全部 PASS。

手工验证：参考图切换正确；USD 和 CNY 同时显示；打印预览不含导航；下载 JSON 文件名是配置编号；邮件草稿含完整摘要。

- [ ] **Step 8: 提交**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/assets \
  dist/topstier-cloudflare-minimal/workstation-builder/app.js \
  dist/topstier-cloudflare-minimal/workstation-builder/styles.css \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs
git commit -m "feat: add workstation result and exports"
```

### Task 10: 完成响应式、无障碍、性能和 Cloudflare 验证

**Files:**

- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/index.html`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/app.js`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs`
- Modify: `wrangler.jsonc` only if local testing proves the current SPA fallback cannot serve `/workstation-builder/` directly.

**Interfaces:**

- Consumes: 完成的配置器。
- Produces: 可发布的 Cloudflare 静态子页面与验证记录。

- [ ] **Step 1: 扩展 HTML 烟雾测试**

```js
test('page declares viewport, reduced motion styles and print styles', async () => {
  const [html, css] = await Promise.all([read('../index.html'), read('../styles.css')]);
  assert.match(html, /name="viewport"/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /@media\s+print/);
  assert.match(css, /:focus-visible/);
});
```

- [ ] **Step 2: 运行测试并确认任何缺口会失败**

Run: `node --test tests/*.test.mjs`  
Expected: 如果已有实现完整则 PASS；否则明确指出缺失的媒体规则或语义标记。

- [ ] **Step 3: 修复键盘、焦点和颜色状态**

所有自定义选择使用原生 `<button>` 或 `<input type="radio">`；状态文本包含“兼容”“需人工确认”“不兼容”，不只使用绿黄红。步骤切换后聚焦 `#main-panel`；错误摘要链接回对应配件类别。

- [ ] **Step 4: 验证三个响应式宽度**

使用浏览器分别设置 375×812、768×1024、1440×1000：完成五步，确认没有水平滚动；375px 下摘要位于主内容后，配置按钮至少 44px 高；1440px 下摘要固定但不覆盖页脚。

- [ ] **Step 5: 验证页面性能和资源大小**

```bash
find dist/topstier-cloudflare-minimal/workstation-builder -type f -maxdepth 4 -exec ls -lh {} \;
```

Expected: 每张参考图 ≤600KB；JS + CSS 未压缩合计 ≤150KB；首屏不加载未使用的三张参考图，使用 `loading="lazy"`。

- [ ] **Step 6: 运行完整验证**

Run: `node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/*.test.mjs`  
Expected: 全部 PASS。

Run: `python3 -m http.server 4173 --directory dist/topstier-cloudflare-minimal`  
Verify:

- `/` 仍按现有逻辑进入官网。
- `/workstation-builder/` 直接加载配置器。
- 桌面和移动导航入口正确。
- 刷新配置器不会 404。
- 浏览器控制台无 error。

- [ ] **Step 7: 在 Cloudflare 预览环境验证**

先读取 `cloudflare:wrangler` skill，再运行：

```bash
npx wrangler dev --local
```

Expected: 本地 Workers 预览中根站和 `/workstation-builder/` 都返回 200；静态 JSON 和参考图可加载。不要在此步骤部署生产。

- [ ] **Step 8: 提交最终验证修复**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder \
  dist/topstier-cloudflare-minimal/topstier-stitch-desktop.html \
  dist/topstier-cloudflare-minimal/topstier-stitch-mobile.html wrangler.jsonc
git commit -m "test: verify workstation builder release"
```

## Execution Notes

- 实施开始前先读取设计规格和本计划。
- 当前工程没有 Git 仓库；如果用户希望保留提交检查点，先在受控工程目录建立或恢复版本控制，再执行任务。
- 生产部署不属于本计划的自动授权范围。所有本地验证通过后，单独向用户确认是否发布到 Cloudflare。
