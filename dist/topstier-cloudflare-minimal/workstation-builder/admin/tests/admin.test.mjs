import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { catalogBundleFromFiles, validateMaintenanceBundle, serializeCatalogBundle, renderAdminTable, updateCatalogRow } from '../admin.js';

const root = path.resolve(new URL('../../', import.meta.url).pathname);
const dataDir = path.join(root, 'data');
const adminHtml = readFileSync(path.join(root, 'admin/index.html'), 'utf8');
const files = Object.fromEntries(['models.json', 'components.json', 'exchange-rates.json', 'compatibility-rules.json', 'reference-images.json']
  .map((name) => [name, JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'))]));

test('builds and validates the five-file catalog bundle', () => {
  const bundle = catalogBundleFromFiles(files);
  const result = validateMaintenanceBundle(bundle, { assetRoot: root, imageExists: (value, base) => fs.existsSync(path.join(base, value)) });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.errors.length, 0);
});

test('reports duplicate IDs, unsafe/missing images, and broken recipes by row', () => {
  const bundle = catalogBundleFromFiles(files);
  bundle.components = [...bundle.components, { ...bundle.components[0], id: bundle.components[1].id, image: '../secret.png' }];
  bundle.rules = { ...bundle.rules, recipes: { ...bundle.rules.recipes, minimum: { ...bundle.rules.recipes.minimum, cpuId: 'missing-cpu' } } };
  const result = validateMaintenanceBundle(bundle, { assetRoot: root, imageExists: (value, base) => fs.existsSync(path.join(base, value)) });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.file === 'components.json' && error.row > 0 && error.field === 'id'));
  assert.ok(result.errors.some((error) => error.file === 'components.json' && error.field === 'image'));
  assert.ok(result.errors.some((error) => error.file === 'compatibility-rules.json' && error.field === 'recipes.minimum.cpuId'));
});

test('preserves price and image source metadata on stable export', () => {
  const bundle = catalogBundleFromFiles(files);
  const result = validateMaintenanceBundle(bundle, { assetRoot: root, imageExists: (value, base) => fs.existsSync(path.join(base, value)) });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const output = serializeCatalogBundle(bundle);
  assert.equal(output['components.json'].items[0].price.sourceName, bundle.components[0].price.sourceName);
  assert.equal(output['components.json'].items[0].imageSourceUrl, bundle.components[0].imageSourceUrl);
  assert.match(JSON.stringify(output, null, 2), /\n  /);
});

test('admin page exposes all component tabs and import/export controls', () => {
  for (const label of ['GPU', 'CPU', '主板', '内存', '存储', '电源', '机箱', '散热']) assert.match(adminHtml, new RegExp(label));
  assert.match(adminHtml, /data-import/);
  assert.match(adminHtml, /data-export/);
  assert.match(adminHtml, /GitHub/);
  for (const label of ['模型', '规则', '参考图', '汇率']) assert.match(adminHtml, new RegExp(label));
});

test('editing a row updates the bundle and renders copy controls', () => {
  const bundle = catalogBundleFromFiles(files);
  const id = bundle.components[0].id;
  const edited = updateCatalogRow(bundle, 'components', id, 'model', 'Edited model');
  assert.equal(edited.components.find((item) => item.id === id).model, 'Edited model');
  assert.match(renderAdminTable(edited, 'gpu'), /data-copy/);
  assert.match(renderAdminTable({ ...edited, components: [{ ...edited.components[0], image: '../bad.png' }] }, 'gpu'), /field-error|invalid/);
});

test('updates rules and exchange values and locates override errors by rule row', () => {
  const bundle = catalogBundleFromFiles(files);
  const rules = updateCatalogRow(bundle, 'rules', 'minimum', 'cpuId', 'changed-cpu');
  assert.equal(rules.rules.recipes.minimum.cpuId, 'changed-cpu');
  const fx = updateCatalogRow(bundle, 'exchangeRates', 'exchange', 'rate', 8);
  assert.equal(fx.exchangeRates.rate, 8);
  const broken = structuredClone(bundle);
  broken.rules.profileRecipeOverrides = { quiet: { balanced: { cpuId: 'missing' } } };
  const result = validateMaintenanceBundle(broken);
  assert.ok(result.errors.some((error) => error.field.includes('profileRecipeOverrides.quiet.balanced.cpuId') && error.row > 0));
  assert.match(renderAdminTable(broken, 'rules'), /profileRecipeOverrides/);
  assert.match(renderAdminTable(broken, 'rules'), /field-error/);
});
