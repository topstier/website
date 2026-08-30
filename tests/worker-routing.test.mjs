import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

async function forwardedPath(url) {
  let request;
  await worker.fetch(new Request(url), { ASSETS: { fetch: (next) => { request = next; return new Response('ok'); } } });
  return new URL(request.url).pathname;
}

test('diy root opens the workstation builder', async () => {
	assert.equal(await forwardedPath('https://diy.topstier.com/'), '/workstation-builder/');
});

test('www root keeps the official homepage route', async () => {
	assert.equal(await forwardedPath('https://www.topstier.com/'), '/');
});

test('workstation builder remains isolated on its subpath', async () => {
  assert.equal(await forwardedPath('https://diy.topstier.com/workstation-builder/'), '/workstation-builder/');
});
