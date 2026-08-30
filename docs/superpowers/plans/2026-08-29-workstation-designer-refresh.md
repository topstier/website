# 工作站设计台改版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将现有个性化 AI 工作站配置器改成 Apple-inspired 的“工作站设计台”，提供单币种切换、正式厂商产品图、可任意返回的流程、选中态强化、网页维护台和 GitHub Actions 持续集成。

**Architecture:** 客户端继续使用原生 HTML、CSS、ES Modules 和静态 JSON，推荐引擎保持纯函数。新增一个独立的静态维护台负责编辑/校验/导出同一套目录，不开放匿名写入；GitHub Actions 负责测试和在主分支发布到当前 Cloudflare Worker。客户子域 `diy.topstier.com/` 与 `/workstation-builder/` 仍指向同一份构建产物。

**Tech Stack:** HTML5、CSS、原生 JavaScript ES Modules、Node.js 内置 `node:test`、Cloudflare Workers Static Assets、GitHub Actions、官方厂商本地产品图（WebP/JPG/PNG）。

**Spec:** `docs/superpowers/specs/2026-08-29-workstation-designer-refresh-design.md`

## Global Constraints

- 客户界面不显示报价来源、汇率来源、价格来源、地区或更新时间；来源元数据仅在维护数据和维护台中显示。
- 页面任何时刻只显示一种货币；提供紧凑的“人民币 / 美元”分段按钮，默认人民币；汇率过期时人民币按钮不可用而美元仍可用。
- 客户图片必须来自 `assets/products/` 内的正式厂商产品图；不再引用旧的合成参考图或类别通用 SVG。
- 页面标题使用“工作站设计台”，主标题使用“为你的 AI 场景，设计一台工作站”，步骤名为“场景 / 模型 / GPU / 组件 / 方案”。
- 顶部步骤条可点击任意已到达步骤，每个步骤提供“上一步 / 继续”；允许返回不能放宽兼容性判断。
- 选中卡片必须同时有高对比边框、强调底色、勾选图标、“已选”文本和 `aria-pressed` 或等价状态。
- 视觉使用浅色画布、黑色主文字、产品卡片、大留白、分段控制和粘性摘要；保留极屿星智现有 Logo 与蓝紫强调色，不复制 Apple Logo 或文案。
- 维护台位于 `/workstation-builder/admin/`，支持八类组件、模型、规则、参考图映射和汇率的编辑、复制、启停、导入、校验和导出；导出前零错误。
- 维护台不开放匿名写接口；导出 JSON 由管理员提交 GitHub，CI 通过后部署。
- `.github/workflows/test.yml` 在 PR 和主分支推送运行测试、语法检查和 `git diff --check`；`.github/workflows/deploy.yml` 仅在测试成功的主分支推送上使用 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 发布。
- 原生 HTML/JS/CSS、现有推荐引擎和双卡/功耗/兼容性安全规则继续有效，不引入前端框架、数据库或匿名后端写入。

---

### Task 1: 单币种价格状态与简洁价格视图

**Files:**
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/app.js`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/app.test.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/commercial-ui.test.mjs`

**Interfaces:**
- Consumes: existing `formatDualPrice`, `displayFx`, `resultConfig`, `renderTierView`, `componentView`, `resultView`, `saveState` and `loadCatalog` APIs.
- Produces: `formatPriceRange(range, currency, exchangeRates, rules) -> string`, `currency` in `initialState()`, and `currency-toggle` delegated action. All customer price templates call `formatPriceRange`; no customer template calls source metadata helpers.

- [ ] **Step 1: Write the failing tests**

Add tests that assert:

```js
assert.equal(formatPriceRange({ minUsd: 1000, maxUsd: 1200 }, 'USD', fx, rules), '$1,000–1,200');
assert.equal(formatPriceRange({ minUsd: 1000, maxUsd: 1200 }, 'CNY', fx, rules), '¥7,200–8,700');
assert.equal(formatPriceRange({ minUsd: 1000, maxUsd: 1200 }, 'CNY', staleFx, rules), '人民币价格待更新');
assert.equal(initialState().currency, 'CNY');
assert.match(renderTierView(model, profile, components, fx, rules), /人民币|美元/);
assert.doesNotMatch(renderTierView(model, profile, components, fx, rules), /价格来源|汇率来源|报价来源/);
assert.doesNotMatch(resultView(state, model, loaded), /价格来源|汇率来源|地区|更新时间/);
```

The tests must also verify that `reduceState(state, { type: 'set-currency', currency: 'USD' })` changes only the currency field and that copied text uses the active currency once. Export `formatPriceRange` for this pure test; do not make tests depend on DOM globals.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/app.test.mjs dist/topstier-cloudflare-minimal/workstation-builder/tests/commercial-ui.test.mjs`

Expected: FAIL because the formatter and currency action do not exist and current templates expose source text/dual currency.

- [ ] **Step 3: Implement the minimal currency API and templates**

Implement one formatter that returns USD directly, converts to CNY with the existing rounding rule, and returns `人民币价格待更新` only for stale/missing FX. Add `currency` to saved state, render one compact segmented control in the tier/component/result surfaces, and route its event through `reduceState`. Remove source/date/region markup from customer cards, summaries, result facts, SKU rows, mail body, and copy text; retain metadata in the loaded objects for the maintenance task.

- [ ] **Step 4: Run tests to verify they pass**

Run the same targeted command; expected: PASS. Then run `node --check dist/topstier-cloudflare-minimal/workstation-builder/app.js`.

- [ ] **Step 5: Commit**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/app.js \
  dist/topstier-cloudflare-minimal/workstation-builder/styles.css \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/app.test.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/commercial-ui.test.mjs
git commit -m "feat: simplify workstation currency display"
```

### Task 2: 可点击返回、简洁文案与选中态

**Files:**
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/index.html`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/app.js`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/app.test.mjs`

**Interfaces:**
- Consumes: `steps`, `activeStepIndex`, `reduceState`, `renderMain`, `summaryView`, and existing delegated `go-step` actions.
- Produces: `stepLabel(step)`, `canVisitStep(current, step)`, `renderStepper(current) -> string`, `renderStepControls(current) -> string`, and `renderChoiceCard({ id, selected }) -> string`; stepper buttons emit `{ type: 'go-step', step }`, and choice cards expose `aria-pressed` and a stable selected class.

- [ ] **Step 1: Write the failing tests**

Add HTML assertions for the exact short title/heading/step labels and no long legacy title. Export the pure `renderStepper(current) -> string` and `renderStepControls(current) -> string` helpers for app assertions:

```js
assert.equal(reduceState({ ...initialState(), step: 'components' }, { type: 'go-step', step: 'scenario' }).step, 'scenario');
assert.match(renderStepper({ ...initialState(), step: 'model' }), /data-action="go-step" data-step="scenario"/);
assert.match(renderStepControls({ ...initialState(), step: 'components' }), /上一步/);
assert.match(renderChoiceCard({ id: 'office', selected: true }), /aria-pressed="true"/);
```

The test must also assert each stepper item is a `<button data-action="go-step" data-step="...">`, not a passive `<li>`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs dist/topstier-cloudflare-minimal/workstation-builder/tests/app.test.mjs`

Expected: FAIL because the stepper is passive and current copy/choice templates do not expose all selected states.

- [ ] **Step 3: Implement direct navigation and visual state**

Render short labels in `index.html` and `app.js`. Convert the stepper to buttons; allow a jump to any step at or before the furthest reached step, and render an explanatory empty state for a missing prerequisite instead of silently forcing a redirect. Add “上一步” and “继续” controls to every step. Add `aria-pressed` to scenario/model/tier/component cards and use `.is-selected`, `.selection-check`, and `.selection-label` markup for every selected card. Keep blocked alternatives disabled and preserve existing compatibility checks.

- [ ] **Step 4: Run tests to verify they pass**

Run the targeted command, then `node --check dist/topstier-cloudflare-minimal/workstation-builder/app.js`; expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/index.html \
  dist/topstier-cloudflare-minimal/workstation-builder/app.js \
  dist/topstier-cloudflare-minimal/workstation-builder/styles.css \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/app.test.mjs
git commit -m "feat: add direct step navigation and selected states"
```

### Task 3: 正式厂商产品图与目录迁移

**Files:**
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/assets/products/` official local image files grouped by vendor/model.
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/data/components.json`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/data/reference-images.json`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/app.js`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/data.test.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/commercial-ui.test.mjs`

**Interfaces:**
- Consumes: existing `componentImagePath`, `platformImagePath`, `selectReferenceImage`, `validateCatalog`, and `referenceImages` data shape.
- Produces: local image allowlist `^assets/products/[a-z0-9/_-]+\\.(?:webp|jpg|png)$`, component `imageSourceUrl`/`imageNote` metadata, and result references that resolve to an actual local file.

- [ ] **Step 1: Write the failing tests**

Change data tests to reject `assets/component-thumbs/` and `assets/reference-builds/` in customer-facing fields and require every component/platform/reference image to use `assets/products/`. Add filesystem checks that every referenced image exists and is larger than 10 KB. Assert `validateCatalog` rejects an image path outside the allowlist.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/data.test.mjs dist/topstier-cloudflare-minimal/workstation-builder/tests/commercial-ui.test.mjs`

Expected: FAIL because the current catalog points to generic SVGs and synthetic reference JPGs.

- [ ] **Step 3: Collect and add official product images**

Download or export only official manufacturer gallery/product images for NVIDIA RTX PRO cards, Lenovo ThinkStation P8, ASUS Pro WS platforms, and the listed commercial components. Store copies locally under `assets/products/<vendor>/`. Keep the manufacturer page in `imageSourceUrl`, add a concise `imageNote`, use descriptive alt text, and remove all old customer template references. If an exact SKU has no public image, use the official family image and record that fact in `imageNote`; do not create or retouch a fake render.

- [ ] **Step 4: Implement safe image selection and update tests**

Make `componentImagePath` and `selectReferenceImage` accept only local `assets/products/` paths, fall back to another local official product image (never a synthetic image), and expose a “图片待维护” state if none exists. Update result and platform templates to use the new paths and keep image metadata out of customer copy.

- [ ] **Step 5: Run tests to verify they pass**

Run the targeted data/UI tests, then the complete suite. Expected: all pass and no old image path appears in `rg -n "component-thumbs|reference-builds" dist/topstier-cloudflare-minimal/workstation-builder/{app.js,data,tests}` except migration notes in tests.

- [ ] **Step 6: Commit**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/assets/products \
  dist/topstier-cloudflare-minimal/workstation-builder/data \
  dist/topstier-cloudflare-minimal/workstation-builder/app.js \
  dist/topstier-cloudflare-minimal/workstation-builder/tests
git commit -m "feat: use official workstation product imagery"
```

### Task 4: Apple-inspired 客户页面视觉重排

**Files:**
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/index.html`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs`

**Interfaces:**
- Consumes: IDs `app`, `stepper`, `main-panel`, `summary-panel`, `live-region`, existing logo path and all action/data attributes from Tasks 1–3.
- Produces: light Apple-inspired tokens, product-card grid, segmented currency control, sticky summary, mobile collapse, print-safe result, and no horizontal overflow at 375px.

- [ ] **Step 1: Write the failing tests**

Add static checks for light surface tokens, currency segmented control classes, `.product-card`, `.selection-check`, sticky summary, `prefers-reduced-motion`, and print rules. Assert the existing logo path remains unchanged.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs`

Expected: FAIL because the current page still uses the Midnight Pop dark background and lacks the new product-card/currency-control visual tokens.

- [ ] **Step 3: Implement the visual system**

Replace the dark canvas with a warm light neutral, black/graphite text, soft gray borders and shadows, and one blue-violet accent. Use 18–24px card radii, generous spacing, product images with `object-fit: contain`, compact segmented controls, clear primary/secondary buttons, a sticky summary on desktop, and a horizontally scrollable stepper on mobile. Keep 2px visible focus outlines, reduced-motion and print rules. Preserve all existing action attributes and the site logo.

- [ ] **Step 4: Run tests and a responsive smoke check**

Run the HTML test and serve the directory with a local static server. Use a headless/browser check at 1440px and 375px to verify no horizontal overflow, visible selected state, and working currency control. Record any visual correction in the task report.

- [ ] **Step 5: Commit**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/index.html \
  dist/topstier-cloudflare-minimal/workstation-builder/styles.css \
  dist/topstier-cloudflare-minimal/workstation-builder/tests/html.test.mjs
git commit -m "feat: refresh workstation designer visual flow"
```

### Task 5: 网页维护台与目录导入/导出

**Files:**
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/admin/index.html`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/admin/admin.js`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/admin/admin.css`
- Create: `dist/topstier-cloudflare-minimal/workstation-builder/admin/tests/admin.test.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs`
- Modify: `dist/topstier-cloudflare-minimal/workstation-builder/data/*.json` only for schema/version fields required by the maintenance table

**Interfaces:**
- Consumes: `loadCatalog`, `validateCatalog`, local static JSON files, and image path allowlist from Task 3.
- Produces: `catalogBundleFromFiles(files)`, `validateMaintenanceBundle(bundle)`, `serializeCatalogBundle(bundle)`, and an admin UI with eight component tabs plus model/rules/reference/FX tabs.

- [ ] **Step 1: Write the failing tests**

Create admin tests that parse the five local JSON files into one bundle, reject duplicate IDs, reject missing image files/unsafe paths, reject broken recipe references, preserve hidden price/source fields on export, and return a row-specific error list. Assert the admin HTML contains table headings for all eight component types and import/export controls.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test dist/topstier-cloudflare-minimal/workstation-builder/admin/tests/admin.test.mjs`

Expected: FAIL because no admin module or page exists.

- [ ] **Step 3: Implement pure bundle import/export helpers**

Implement `admin.js` helpers that accept parsed JSON objects, validate using `validateCatalog` plus image/path/reference checks, and return `{ ok: true, bundle }` or `{ ok: false, errors: [{ file, row, field, message }] }`. Serialize only valid bundles with stable two-space JSON. Keep source metadata in the exported files but never import admin values into customer copy without explicit customer-safe fields.

- [ ] **Step 4: Implement the table UI**

Render category tabs, editable rows, copy, enable/disable, image preview, validation badges, an import file input, and an export button disabled while errors exist. Store unsaved edits only in page memory/localStorage; make the page label explicit that exporting and committing to GitHub is the publish action. Do not add a network write endpoint or credentials.

- [ ] **Step 5: Run tests and browser smoke check**

Run admin tests plus the complete workstation suite. Open `/workstation-builder/admin/` locally and verify each tab renders, an invalid path is highlighted, and a valid bundle downloads as JSON.

- [ ] **Step 6: Commit**

```bash
git add dist/topstier-cloudflare-minimal/workstation-builder/admin \
  dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs \
  dist/topstier-cloudflare-minimal/workstation-builder/data
git commit -m "feat: add workstation catalog maintenance table"
```

### Task 6: GitHub Actions 测试与 Cloudflare 发布配置

**Files:**
- Create: `.github/workflows/test.yml`
- Create: `.github/workflows/deploy.yml`
- Create: `.github/README.md`
- Modify: `wrangler.jsonc` only if the existing `diy.topstier.com` custom-domain configuration needs an explicit CI-safe setting
- Create: `tests/ci-config.test.mjs`

**Interfaces:**
- Consumes: existing Node test glob, `wrangler.jsonc`, Worker name `topstier`, and secrets `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`.
- Produces: reproducible PR validation and main-branch deployment without a remote URL or plaintext secret.

- [ ] **Step 1: Write the failing tests**

Add a config test that reads both workflow files and asserts `pull_request`/push triggers, Node setup, the exact full test command, `git diff --check`, `wrangler deploy`, and secret references. Assert no token-looking literal appears.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/ci-config.test.mjs`

Expected: FAIL because the workflows do not exist.

- [ ] **Step 3: Implement workflows and documentation**

Use `actions/checkout` and `actions/setup-node` with the current LTS line. In `test.yml`, run install-free Node tests, syntax checks and diff check. In `deploy.yml`, depend on the same test commands, run only for pushes to `main` or `master`, set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from GitHub Secrets, and execute `npx --yes wrangler@latest deploy`. Document required repository secrets and the fact that the current local checkout has no remote configured.

- [ ] **Step 4: Run tests and dry-run**

Run CI config tests, the complete local Node suite, `node --check src/worker.js`, and `npx --yes wrangler@latest deploy --dry-run` from the repository root. Expected: all pass; dry-run must list the assets binding and no missing configuration error.

- [ ] **Step 5: Commit**

```bash
git add .github tests/ci-config.test.mjs wrangler.jsonc
git commit -m "ci: add workstation builder checks and deploy workflow"
```

### Task 7: 全量回归、发布到 diy 子域并验证

**Files:**
- Modify: only files needed to resolve verified integration failures; no new feature scope.
- Create: `.superpowers/sdd/2026-08-29-workstation-designer-refresh/release-report.md`

**Interfaces:**
- Consumes: all outputs from Tasks 1–6, Cloudflare Worker `topstier`, custom domain `diy.topstier.com`, and existing `/workstation-builder/` path.
- Produces: verified production release report with test counts, HTTP checks, image checks, and git status.

- [ ] **Step 1: Run all automated verification**

Run:

```bash
node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/*.test.mjs tests/*.test.mjs
node --check src/worker.js
node --check dist/topstier-cloudflare-minimal/workstation-builder/app.js
node --check dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs
git diff --check
```

Expected: zero failures and zero diff-check output.

- [ ] **Step 2: Publish once from the clean branch**

Run `npm_config_cache=/private/tmp/topstier-npm-cache npx --yes wrangler@latest deploy` with the existing Cloudflare authorization. Record the Worker version ID and both triggers. Do not push or create a GitHub repository.

- [ ] **Step 3: Verify production routes and assets**

Request `https://diy.topstier.com/`, `https://diy.topstier.com/workstation-builder/`, the customer `app.js`, all five JSON files, one image from `assets/products/`, and the original workers.dev builder URL. Assert HTTP 200, the root body contains “工作站设计台”, and no customer body contains “价格来源/汇率来源/报价来源”.

- [ ] **Step 4: Write the release report and clean generated credentials**

Record test count, deployment version, URLs, and any Cloudflare warnings in `release-report.md`. Remove only the exact generated `.wrangler/cache/wrangler-account.json`, verify `git status --short` is clean except committed files, and ensure no secrets appear in tracked files.

- [ ] **Step 5: Commit the release report**

```bash
git add .superpowers/sdd/2026-08-29-workstation-designer-refresh/release-report.md
git commit -m "chore: record workstation designer release verification"
```
