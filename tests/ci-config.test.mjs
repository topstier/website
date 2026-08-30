import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('test workflow validates pull requests and main branch changes', async () => {
  const workflow = await read('../.github/workflows/test.yml');
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /push:\s*\n\s+branches:\s*\n\s+- (?:main|master)/);
  assert.match(workflow, /actions\/checkout@v\d/);
  assert.match(workflow, /actions\/setup-node@v\d/);
  assert.match(workflow, /node-version:\s*['"]?22['"]?/);
  assert.match(workflow, /node --test dist\/topstier-cloudflare-minimal\/workstation-builder\/tests\/\*\.test\.mjs tests\/\*\.test\.mjs/);
  assert.match(workflow, /node --check src\/worker\.js/);
  assert.match(workflow, /node --check dist\/topstier-cloudflare-minimal\/workstation-builder\/app\.js/);
  assert.match(workflow, /node --check dist\/topstier-cloudflare-minimal\/workstation-builder\/engine\.mjs/);
  assert.match(workflow, /git diff --check/);
});

test('deploy workflow is restricted to protected branch pushes and uses secrets', async () => {
  const workflow = await read('../.github/workflows/deploy.yml');
  assert.doesNotMatch(workflow, /pull_request:/);
  assert.match(workflow, /push:\s*\n\s+branches:\s*\n\s+- main\s*\n\s+- master/);
  assert.match(workflow, /actions\/checkout@v\d/);
  assert.match(workflow, /actions\/setup-node@v\d/);
  assert.match(workflow, /needs:\s*test/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN:\s*\$\{\{\s*secrets\.CLOUDFLARE_API_TOKEN\s*\}\}/);
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID:\s*\$\{\{\s*secrets\.CLOUDFLARE_ACCOUNT_ID\s*\}\}/);
  assert.match(workflow, /npx --yes wrangler@latest deploy/);
  assert.doesNotMatch(workflow, /(?:api[_-]?token|CLOUDFLARE_API_TOKEN)\s*:\s*[A-Za-z0-9_-]{20,}/i);
  assert.doesNotMatch(workflow, /https?:\/\/[^\s$}]+/i);
});

test('CI documentation names the repository secrets and local remote limitation', async () => {
  const docs = await read('../.github/README.md');
  assert.match(docs, /CLOUDFLARE_API_TOKEN/);
  assert.match(docs, /CLOUDFLARE_ACCOUNT_ID/);
  assert.match(docs, /remote|远程仓库/i);
  assert.match(docs, /GitHub Actions/);
});

test('worker routes the official homepage and diy builder on separate custom domains', async () => {
  const config = await read('../wrangler.jsonc');
  assert.match(config, /"pattern":\s*"diy\.topstier\.com"[\s\S]*?"custom_domain":\s*true/);
  assert.match(config, /"pattern":\s*"www\.topstier\.com"[\s\S]*?"custom_domain":\s*true/);
});
