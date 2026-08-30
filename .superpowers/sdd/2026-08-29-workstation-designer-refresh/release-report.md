# 工作站设计台发布验证记录

发布日期：2026-08-29
发布分支：`feature/workstation-builder`
发布前提交：`b67e2fa`

## 自动化验证

执行：

```text
node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/*.test.mjs tests/*.test.mjs
```

结果：76 tests、76 passed、0 failed。另已执行并通过：

```text
node --check src/worker.js
node --check dist/topstier-cloudflare-minimal/workstation-builder/app.js
node --check dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs
git diff --check
```

Node 输出了既有的 `MODULE_TYPELESS_PACKAGE_JSON` 警告；没有测试或语法失败。

## Cloudflare 发布

执行：

```text
npm_config_cache=/private/tmp/topstier-npm-cache npx --yes wrangler@latest deploy
```

结果：上传 20 个新增或修改静态资源，Worker `topstier` 发布成功。

- Worker version ID：`1f0db1a5-38e4-4a79-8d95-f3b4ca326401`
- 发布触发地址：`https://topstier.erik-qian.workers.dev`、`diy.topstier.com`（custom domain）
- 资源绑定：`ASSETS`

Wrangler 的 OAuth 预检提示缺少部分非本次发布所需的预期 scope；现有 `workers` / `workers_scripts` 写权限已完成本次部署。

## 生产 HTTP 验证

以下地址均返回 HTTP 200：

- `https://diy.topstier.com/`
- `https://diy.topstier.com/workstation-builder/`
- `https://diy.topstier.com/workstation-builder/app.js`
- `https://diy.topstier.com/workstation-builder/data/components.json`
- `https://diy.topstier.com/workstation-builder/data/models.json`
- `https://diy.topstier.com/workstation-builder/data/compatibility-rules.json`
- `https://diy.topstier.com/workstation-builder/data/exchange-rates.json`
- `https://diy.topstier.com/workstation-builder/data/reference-images.json`
- `https://diy.topstier.com/workstation-builder/assets/products/nvidia/dgx-spark.jpg`
- `https://diy.topstier.com/workstation-builder/admin/`

根页面与配置器入口 HTML 均含“工作站设计台”，且两份客户入口 HTML 均未含“价格来源”“汇率来源”或“报价来源”。

`https://topstier.erik-qian.workers.dev/workstation-builder/` 及 workers.dev 根路径在此发布环境中连续两次 HTTP 连接超时（HTTP 000；第二次强制 IPv4/HTTP/1.1）。由于 Wrangler 已确认该触发器部署，且 `diy.topstier.com` 的正式入口与资源已完整验证为 200，此项记录为 workers.dev 公网端点未能从当前网络复核，而非未经确认的代码修复。

## 清理与仓库状态

- 已只移除部署生成的 `.wrangler/cache/wrangler-account.json`。
- 追踪文件中未发现明文 Cloudflare 令牌；工作流仅引用 GitHub Secrets 名称。
- 当前本地仓库无 Git remote；未创建 GitHub 仓库、未推送任何提交。

## 视觉层增量发布

已在提交 `db84a1f` 上完成 Apple Shop 风格的密度与层级重排：保留极屿星智 Logo，导航与 stepper 收紧，按钮统一为紧凑尺寸，选中态与币种控件保持不变。

- Worker version ID：`81bc444b-9691-42bf-a0ce-4f7b7a5d627c`
- `diy.topstier.com/`、`/workstation-builder/`、`styles.css`、维护台和关键数据/图片资源均已重新核验为 HTTP 200。
- 线上 CSS 已核验包含 64px header、Logo 层级、36px 控件、细线 stepper 和紧凑卡片操作。
- 本次未创建或推送 GitHub remote；workers.dev 直连仍受当前网络超时影响。

## 分段控件与 Logo 可见性增量发布

本次仅调整工作站设计台 presentation layer：将需求追问与专家调节的原生下拉替换为可键盘/读屏操作的紧凑分段按钮，统一任务选项胶囊尺寸，并使用官网完整 Logo 标记作为优先源、原 symbol 作为 fallback。推荐引擎、商用硬件目录、后台维护台和保存逻辑未改。

- Worker version ID：`7f92cec0-87c6-47d7-aa6c-f33655e4c24a`
- 上传 3 个新增或修改资源：`index.html`、`styles.css`、`app.js`（测试文件随静态目录同步）
- `diy.topstier.com/`、`/workstation-builder/`、`app.js`、`styles.css`、官网 Logo 图片和 `/workstation-builder/admin/` 均重新核验为 HTTP 200。
- 线上 HTML/CSS/JS 已核验包含 `picture.brand-mark`、`topstier-logo-symbol.png`、`.segmented-control` 与 `renderSegmentedControl`，且配置器逻辑源码不再输出 `<select>`。

## 首页隔离与工作站视觉重设

本次发布提交：`c488a52`。首页根路径恢复为官网入口，设计台只在 `/workstation-builder/` 子路径提供；新增 Worker 路由回归测试，确认两条路径互不改写。

- Worker version ID：`1d7b0ab2-6efe-48ad-a595-8036f951bb58`（包含随后提交的 Logo 可见性修正 `13fa873`）
- 自动化验证：79 tests、79 passed、0 failed；`node --check`（Worker、app、engine）与 `git diff --check` 通过。
- 设计台使用官网同一 `topstier-t-symbol.png` 标志，统一白色/浅灰表面与单一蓝色交互层级；分段按钮点击取值回归已修复。
- 首屏加入三步流程引导，方案页固定展示 `assets/reference-builds/workstation-render-v1.png` 工作站概念渲染，并明确标注“非精确 SKU，不替代官方产品图”；组件与平台卡片仍使用目录中的官方产品图及来源链接。
- 以下线上资源均返回 HTTP 200：`/`、`/workstation-builder/`、`/workstation-builder/app.js`、`/workstation-builder/styles.css`、`/workstation-builder/assets/reference-builds/workstation-render-v1.png`、`/workstation-builder/admin/`。
- 根页面响应包含 `Topstier Stitch` 与桌面/移动官网入口，不含“工作站设计台”；子页面包含 `AI 工作站设计台`，确认首页未被子页面接管。
- `workers.dev` 直连仍可能受当前网络 DNS/连接限制；正式 custom domain `diy.topstier.com` 已完成上述核验。未创建或推送 GitHub remote。

## 正式官网与 DIY 工作台域名分流（2026-08-30）

本次提交：`0432821`。Worker 现在按 hostname 分流：`www.topstier.com` 保持官网根入口，`diy.topstier.com` 根路径改写到 `/workstation-builder/`；官网 HTML、静态资源和原有 `/workstation-builder/` 子路径均未改动。

- Worker version ID：`78f2330f-cc21-4255-9afd-56a81ceb0d38`
- Cloudflare custom domains：`www.topstier.com`、`diy.topstier.com`
- 全量自动化验证：81 tests、81 passed、0 failed；Worker `node --check` 与 `git diff --check` 通过。
- 通过 Cloudflare edge（`172.67.198.15`）验证 HTTP 200：`www.topstier.com/`、`www.topstier.com/workstation-builder/`、`diy.topstier.com/`、`diy.topstier.com/workstation-builder/`、`diy.topstier.com/workstation-builder/app.js`。
- `www.topstier.com/` 响应包含官网标记 `极屿星智 Topstier | Stitch Generated`、`Topstier Stitch` 与桌面/移动入口；`diy.topstier.com/` 响应包含 `工作站设计台 | 极屿星智`、`AI 工作站设计台`；远程 `app.js` 包含工作站渲染图资源。
- 当前网络默认 DNS 对 `www` 仍有缓存差异，因此线上请求验证使用 Cloudflare 官方解析到的 edge 地址并保留 Host/SNI；Cloudflare DNS API 已显示 `www.topstier.com` 的 proxied 记录。
