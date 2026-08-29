import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

async function forwardedPath(url) {
  let request;
  await worker.fetch(new Request(url), { ASSETS: { fetch: (next) => { request = next; return new Response('ok'); } } });
  return new URL(request.url).pathname;
}

test('diy root keeps the Topstier homepage route', async () => {
  assert.equal(await forwardedPath('https://diy.topstier.com/'), '/');
});

test('workstation builder remains isolated on its subpath', async () => {
  assert.equal(await forwardedPath('https://diy.topstier.com/workstation-builder/'), '/workstation-builder/');
});
