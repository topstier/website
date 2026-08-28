import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadCatalog } from '../app.js';

const names = ['models.json', 'components.json', 'compatibility-rules.json', 'exchange-rates.json', 'reference-images.json'];
const data = Object.fromEntries(await Promise.all(names.map(async (name) => [
  name,
  JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8')),
])));

test('loadCatalog begins all five relative fetches before any response resolves', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const resolvers = [];
  globalThis.fetch = (path) => new Promise((resolve) => {
    calls.push(path);
    resolvers.push(resolve);
  });
  try {
    const pending = loadCatalog();
    assert.deepEqual(calls, names.map((name) => `./data/${name}`));
    resolvers.forEach((resolve, index) => resolve({ ok: true, json: async () => data[names[index]] }));
    assert.equal((await pending).models.length, 16);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('loadCatalog rejects when any local data request fails', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (path) => ({
    ok: path !== './data/components.json',
    json: async () => data[path.replace('./data/', '')],
  });
  try {
    await assert.rejects(loadCatalog(), /components\.json failed to load/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
