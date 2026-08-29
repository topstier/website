import { isProductImagePath, validateCatalog } from '../engine.mjs';

const FILES = ['models.json', 'components.json', 'exchange-rates.json', 'compatibility-rules.json', 'reference-images.json'];
const componentTypes = ['gpu', 'cpu', 'motherboard', 'memory', 'storage', 'psu', 'case', 'cooler'];

export function catalogBundleFromFiles(files = {}) {
  const get = (name) => files[name] ?? files[name.replace('.json', '')] ?? {};
  const models = get('models.json');
  const components = get('components.json');
  const references = get('reference-images.json');
  return {
    models: models.items ?? (Array.isArray(models) ? models : []),
    components: components.items ?? (Array.isArray(components) ? components : []),
    platformReferences: components.platformReferences ?? [],
    referenceImages: references.items ?? (Array.isArray(references) ? references : []),
    exchangeRates: get('exchange-rates.json'),
    rules: get('compatibility-rules.json'),
    versions: Object.fromEntries(FILES.map((name) => [name, get(name).version ?? 1])),
  };
}

const rowError = (file, row, field, message) => ({ file, row, field, message });
const sourceFile = (kind) => kind === 'models' ? 'models.json' : kind === 'components' ? 'components.json' : kind;

export function validateMaintenanceBundle(bundle, options = {}) {
  const errors = [];
  const catalog = bundle ?? {};
  const rows = [
    ['models', catalog.models ?? []], ['components', catalog.components ?? []],
    ['referenceImages', catalog.referenceImages ?? []], ['platformReferences', catalog.platformReferences ?? []],
  ];
  const seen = new Map();
  for (const [kind, records] of rows) records.forEach((record, index) => {
    if (!record?.id) errors.push(rowError(sourceFile(kind), index + 1, 'id', '缺少唯一 ID'));
    else if (seen.has(record.id)) errors.push(rowError(sourceFile(kind), index + 1, 'id', `与 ${seen.get(record.id)} 重复`));
    else seen.set(record.id, `${sourceFile(kind)} 第 ${index + 1} 行`);
  });
  const assetRoot = options.assetRoot;
  const imageExists = options.imageExists ?? ((value) => assetRoot ? false : true);
  const checkImage = (record, index, field, file) => {
    if (!isProductImagePath(record?.[field])) errors.push(rowError(file, index + 1, field, '必须是 assets/products 下的安全路径'));
    else if (assetRoot && !imageExists(record[field], assetRoot)) errors.push(rowError(file, index + 1, field, '图片文件不存在'));
  };
  for (const [kind, records] of [['components', catalog.components ?? []], ['platformReferences', catalog.platformReferences ?? []], ['referenceImages', catalog.referenceImages ?? []]]) {
    records.forEach((record, index) => checkImage(record, index, kind === 'referenceImages' ? 'src' : 'image', sourceFile(kind)));
  }
  for (const message of validateCatalog(catalog)) {
    const match = message.match(/^(?:model|component) ([^ ]+)/);
    const record = match?.[1] && [...(catalog.models ?? []), ...(catalog.components ?? [])].find((item) => item.id === match[1]);
    const kind = catalog.models?.includes(record) ? 'models.json' : 'components.json';
    const row = record ? (catalog.models?.includes(record) ? catalog.models.indexOf(record) : catalog.components.indexOf(record)) + 1 : 1;
    errors.push(rowError(kind, row, 'catalog', message));
  }
  const checkRecipe = (recipe, tier, field, id) => {
    const item = [...(catalog.components ?? [])].find((candidate) => candidate.id === id);
    if (!item) errors.push(rowError('compatibility-rules.json', 1, `recipes.${tier}.${field}`, `引用不存在的组件 ${id ?? '<missing>'}`));
  };
  for (const [tier, recipe] of Object.entries(catalog.rules?.recipes ?? {})) for (const [field, id] of Object.entries(recipe ?? {})) if (field.endsWith('Id')) checkRecipe(recipe, tier, field, id);
  return errors.length ? { ok: false, errors } : { ok: true, errors: [], bundle: catalog };
}

export function serializeCatalogBundle(bundle) {
  const value = bundle ?? {};
  return {
    'models.json': { version: value.versions?.['models.json'] ?? 1, items: value.models ?? [] },
    'components.json': { version: value.versions?.['components.json'] ?? 1, platformReferences: value.platformReferences ?? [], items: value.components ?? [] },
    'exchange-rates.json': value.exchangeRates ?? {},
    'compatibility-rules.json': { version: value.versions?.['compatibility-rules.json'] ?? 1, ...(value.rules ?? {}) },
    'reference-images.json': { version: value.versions?.['reference-images.json'] ?? 1, items: value.referenceImages ?? [] },
  };
}

function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character])); }

export function renderAdminTable(bundle, category = 'gpu') {
  const rows = (bundle.components ?? []).filter((item) => item.type === category);
  return `<table><thead><tr><th>ID</th><th>厂商 / 型号</th><th>价格</th><th>图片</th><th>启用</th><th>状态</th></tr></thead><tbody>${rows.map((item) => `<tr data-id="${escapeHtml(item.id)}"><td>${escapeHtml(item.id)}</td><td><input value="${escapeHtml(item.model)}"></td><td>${escapeHtml(item.price?.minUsd)}–${escapeHtml(item.price?.maxUsd)} USD</td><td><img src="../${escapeHtml(item.image)}" alt="${escapeHtml(item.model)}"><input data-field="image" value="${escapeHtml(item.image)}"></td><td><input type="checkbox" ${item.enabled === false ? '' : 'checked'}></td><td><span class="validation-badge">待校验</span></td></tr>`).join('')}</tbody></table>`;
}

if (typeof document !== 'undefined') {
  const initial = window.__CATALOG__ ?? { components: [] };
  let current = localStorage.getItem('topstier.admin.catalog') ? JSON.parse(localStorage.getItem('topstier.admin.catalog')) : initial;
  const panel = document.querySelector('[data-admin-table]');
  const category = document.querySelector('[data-category]');
  const errors = document.querySelector('[data-admin-errors]');
  const refresh = () => { if (panel) panel.innerHTML = renderAdminTable(current, category?.value ?? 'gpu'); const result = validateMaintenanceBundle(current); if (errors) errors.textContent = result.ok ? '校验通过，可导出' : `${result.errors.length} 个问题待修复`; const button = document.querySelector('[data-export]'); if (button) button.disabled = !result.ok; };
  document.addEventListener('change', (event) => { if (event.target.matches('[data-category]')) refresh(); if (event.target.matches('[data-import]') && event.target.files[0]) event.target.files[0].text().then((text) => { try { current = catalogBundleFromFiles(JSON.parse(text)); localStorage.setItem('topstier.admin.catalog', JSON.stringify(current)); refresh(); } catch { if (errors) errors.textContent = '导入文件不是有效 JSON'; } }); });
  document.addEventListener('click', (event) => { const button = event.target.closest('[data-category-value]'); if (!button || !category) return; category.value = button.dataset.categoryValue; refresh(); });
  document.querySelector('[data-export]')?.addEventListener('click', () => { const result = validateMaintenanceBundle(current); if (!result.ok) return refresh(); const blob = new Blob([JSON.stringify(serializeCatalogBundle(current), null, 2)], { type: 'application/json' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'workstation-catalog-bundle.json'; link.click(); URL.revokeObjectURL(link.href); });
  refresh();
  if (!window.__CATALOG__ && !localStorage.getItem('topstier.admin.catalog')) Promise.all(FILES.map((name) => fetch(`../data/${name}`).then((response) => response.json()).then((data) => [name, data]))).then((entries) => { current = catalogBundleFromFiles(Object.fromEntries(entries)); refresh(); }).catch(() => { if (errors) errors.textContent = '目录加载失败，请导入 JSON'; });
}
