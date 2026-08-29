# GitHub Actions 发布

工作流会在 Pull Request 和 `main` / `master` 推送上运行无需安装依赖的 Node.js 全量测试、语法检查和 `git diff --check`。只有 `main` / `master` 推送在测试通过后才会发布到 Cloudflare Workers。

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中新增以下仓库 Secrets：

- `CLOUDFLARE_API_TOKEN`：具备目标 Workers 发布权限的 Cloudflare API Token。
- `CLOUDFLARE_ACCOUNT_ID`：Cloudflare 账户 ID。

本地 checkout 当前没有配置 Git remote；连接 GitHub 仓库并推送后，Actions 才会开始运行。不要把 Token、账户凭据或远程地址写入工作流文件。
