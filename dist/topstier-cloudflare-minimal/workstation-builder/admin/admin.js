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
const sourceFile = (kind) => kind === 'models' ? 'models.json' : kind === 'components' || kind === 'platformReferences' || componentTypes.includes(kind) ? 'components.json' : kind === 'referenceImages' || kind === 'references' ? 'reference-images.json' : kind;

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
  const checkRecipe = (recipe, tier, field, id, row = 1) => {
    const item = [...(catalog.components ?? [])].find((candidate) => candidate.id === id);
    if (!item) errors.push(rowError('compatibility-rules.json', row, `recipes.${tier}.${field}`, `引用不存在的组件 ${id ?? '<missing>'}`));
  };
  for (const [row, [tier, recipe]] of Object.entries(Object.entries(catalog.rules?.recipes ?? {}))) for (const [field, id] of Object.entries(recipe ?? {})) if (field.endsWith('Id')) checkRecipe(recipe, tier, field, id, Number(row) + 1);
  for (const [profile, tiers] of Object.entries(catalog.rules?.profileRecipeOverrides ?? {})) for (const [row, [tier, recipe]] of Object.entries(Object.entries(tiers ?? {}))) for (const [field, id] of Object.entries(recipe ?? {})) if (field.endsWith('Id') && ![...(catalog.components ?? [])].some((item) => item.id === id)) errors.push(rowError('compatibility-rules.json', Number(row) + 1, `profileRecipeOverrides.${profile}.${tier}.${field}`, `引用不存在的组件 ${id ?? '<missing>'}`));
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

export function updateCatalogRow(bundle, collection, id, field, value) {
  const next = structuredClone(bundle ?? {});
  if (collection === 'exchangeRates') { next.exchangeRates = { ...(next.exchangeRates ?? {}), [field]: value }; return next; }
  if (collection === 'rules') { const [kind, ...parts] = String(id).split(':'); if (kind === 'override') { const [profile, tier] = parts; next.rules.profileRecipeOverrides ??= {}; next.rules.profileRecipeOverrides[profile] ??= {}; next.rules.profileRecipeOverrides[profile][tier] ??= {}; next.rules.profileRecipeOverrides[profile][tier][field] = value; } else { next.rules.recipes ??= {}; next.rules.recipes[id] ??= {}; next.rules.recipes[id][field] = value; } return next; }
  const rows = next[collection] ?? [];
  const row = rows.find((item) => item.id === id);
  if (row) row[field] = value;
  return next;
}

function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character])); }

export function renderAdminTable(bundle, category = 'gpu') {
  const rows = category === 'models' ? bundle.models ?? [] : category === 'rules' ? [...Object.entries(bundle.rules?.recipes ?? {}).map(([id, recipe]) => ({ id, ...recipe })), ...Object.entries(bundle.rules?.profileRecipeOverrides ?? {}).flatMap(([profile, tiers]) => Object.entries(tiers ?? {}).map(([tier, recipe]) => ({ id: `override:${profile}:${tier}`, label: `profileRecipeOverrides / ${profile} / ${tier}`, ...recipe })))] : category === 'references' ? bundle.referenceImages ?? [] : category === 'exchange' ? [{ id: 'exchange', ...(bundle.exchangeRates ?? {}) }] : (bundle.components ?? []).filter((item) => item.type === category);
  const imageField = category === 'references' ? 'src' : 'image';
  const headings = category === 'models' ? '<th>ID</th><th>模型</th><th>任务</th><th>启用</th>' : category === 'rules' ? '<th>方案</th><th>CPU</th><th>主板</th><th>GPU</th>' : category === 'exchange' ? '<th>基准</th><th>报价</th><th>汇率</th><th>更新时间</th>' : '<th>ID</th><th>厂商 / 型号</th><th>价格</th><th>图片</th><th>启用</th><th>状态</th><th>操作</th>';
  const body = rows.map((item) => {
    const rowNumber = category === 'rules' ? (item.id.startsWith('override:') ? Object.keys(bundle.rules?.profileRecipeOverrides ?? {}).indexOf(item.id.split(':')[1]) + 1 : Object.keys(bundle.rules?.recipes ?? {}).indexOf(item.id) + 1) : (category === 'exchange' ? 1 : category === 'references' ? (bundle.referenceImages ?? []).indexOf(item) + 1 : (bundle.components ?? []).indexOf(item) + 1);
    const validation = validateMaintenanceBundle(bundle).errors?.filter((error) => error.row === rowNumber && error.file === sourceFile(category === 'references' ? 'referenceImages' : category));
    const bad = validation?.length ? ' field-error' : '';
    const fieldError = (field) => validation?.some((error) => error.field.endsWith(field)) ? ' field-error' : '';
    if (category === 'models') return `<tr data-id="${escapeHtml(item.id)}" class="${bad}"><td>${escapeHtml(item.id)}</td><td><input data-field="name" value="${escapeHtml(item.name)}"></td><td>${escapeHtml((item.tasks ?? []).join('、'))}</td><td><input data-field="enabled" type="checkbox" ${item.enabled === false ? '' : 'checked'}></td></tr>`;
    if (category === 'rules') return `<tr data-id="${escapeHtml(item.id)}" class="${bad}"><td>${escapeHtml(item.label ?? item.id)}</td><td><input data-field="cpuId" class="${fieldError('cpuId')}" value="${escapeHtml(item.cpuId)}"></td><td><input data-field="motherboardId" class="${fieldError('motherboardId')}" value="${escapeHtml(item.motherboardId)}"></td><td><input data-field="memoryId" class="${fieldError('memoryId')}" value="${escapeHtml(item.memoryId)}"></td></tr>`;
    if (category === 'exchange') return `<tr data-id="exchange"><td>${escapeHtml(item.base)}</td><td>${escapeHtml(item.quote)}</td><td><input data-field="rate" value="${escapeHtml(item.rate)}"></td><td>${escapeHtml(item.updatedAt)}</td></tr>`;
    return `<tr data-id="${escapeHtml(item.id)}" class="${bad}"><td>${escapeHtml(item.id)}</td><td><input data-field="model" value="${escapeHtml(item.model ?? item.title)}"></td><td>${escapeHtml(item.price?.minUsd)}–${escapeHtml(item.price?.maxUsd)} USD</td><td><img src="../${escapeHtml(item[imageField])}" alt="${escapeHtml(item.model ?? item.title)}"><input data-field="${imageField}" class="${fieldError(imageField)}" aria-describedby="${bad ? `error-${escapeHtml(item.id)}` : ''}" value="${escapeHtml(item[imageField])}"></td><td><input data-field="enabled" type="checkbox" ${item.enabled === false ? '' : 'checked'}></td><td><span id="error-${escapeHtml(item.id)}" class="validation-badge">${bad ? '需修复' : '待校验'}</span></td><td><button type="button" data-copy>复制</button></td></tr>`;
  }).join('');
  return `<table><thead><tr>${headings}</tr></thead><tbody>${body}</tbody></table>`;
}

if (typeof document !== 'undefined') {
  const initial = window.__CATALOG__ ?? { components: [] };
  let current = initial;
  try { const saved = localStorage.getItem('topstier.admin.catalog'); if (saved) current = JSON.parse(saved); } catch { localStorage.removeItem('topstier.admin.catalog'); }
  const panel = document.querySelector('[data-admin-table]');
  let activeCategory = 'gpu';
  const errors = document.querySelector('[data-admin-errors]');
  const persist = () => localStorage.setItem('topstier.admin.catalog', JSON.stringify(current));
  const refresh = () => { if (panel) panel.innerHTML = renderAdminTable(current, activeCategory); const result = validateMaintenanceBundle(current); if (errors) errors.textContent = result.ok ? '校验通过，可导出' : `${result.errors.length} 个问题待修复`; const button = document.querySelector('[data-export]'); if (button) button.disabled = !result.ok; };
  document.addEventListener('input', (event) => { const field = event.target.closest('[data-field]'); const row = field?.closest('[data-id]'); if (!field || !row) return; const collection = activeCategory === 'models' ? 'models' : activeCategory === 'references' ? 'referenceImages' : activeCategory === 'rules' ? 'rules' : activeCategory === 'exchange' ? 'exchangeRates' : 'components'; const selection = typeof field.selectionStart === 'number' ? [field.selectionStart, field.selectionEnd] : null; current = updateCatalogRow(current, collection, row.dataset.id, field.dataset.field, field.type === 'checkbox' ? field.checked : field.value); persist(); refresh(); const restored = panel?.querySelector(`[data-id="${CSS.escape(row.dataset.id)}"] [data-field="${CSS.escape(field.dataset.field)}"]`); if (restored) { restored.focus(); if (selection) restored.setSelectionRange(...selection); } });
  document.addEventListener('change', (event) => { if (event.target.matches('[data-import]') && event.target.files[0]) event.target.files[0].text().then((text) => { try { current = catalogBundleFromFiles(JSON.parse(text)); persist(); refresh(); } catch { if (errors) errors.textContent = '导入文件不是有效 JSON'; } }); });
  document.addEventListener('click', (event) => { const button = event.target.closest('[data-category-value]'); if (button) { activeCategory = button.dataset.categoryValue; document.querySelectorAll('[data-category-value]').forEach((item) => item.classList.toggle('active', item === button)); refresh(); return; } const copy = event.target.closest('[data-copy]'); const row = copy?.closest('[data-id]'); if (row) { const source = current.components.find((item) => item.id === row.dataset.id); if (source) { const clone = structuredClone(source); let suffix = 1; do { clone.id = `${source.id}-copy${suffix++}`; } while (current.components.some((item) => item.id === clone.id)); current = { ...current, components: [...current.components, clone] }; persist(); refresh(); } } });
  document.querySelector('[data-export]')?.addEventListener('click', () => { const result = validateMaintenanceBundle(current); if (!result.ok) return refresh(); const blob = new Blob([JSON.stringify(serializeCatalogBundle(current), null, 2)], { type: 'application/json' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'workstation-catalog-bundle.json'; link.click(); URL.revokeObjectURL(link.href); });
  refresh();
  if (!window.__CATALOG__ && !localStorage.getItem('topstier.admin.catalog')) Promise.all(FILES.map((name) => fetch(`../data/${name}`).then((response) => response.json()).then((data) => [name, data]))).then((entries) => { current = catalogBundleFromFiles(Object.fromEntries(entries)); refresh(); }).catch(() => { if (errors) errors.textContent = '目录加载失败，请导入 JSON'; });
}
