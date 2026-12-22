# OCEditor WebUI

OCEditor WebUI 是 OCEditor 的浏览器端工作台，用于原创角色（OC）与世界观创作。

它基于共享包 `@oceditor/workspace` 构建，并与该 workspace 配套使用：角色、世界观、关系图谱、时间线、地图、正文写作、素材库和版本历史等核心页面、组件、状态管理、数据访问与样式均由 `@oceditor/workspace` 提供，领域模型与数据能力来自 `@oceditor/core`；本包只负责浏览器宿主装配与连接模式适配。

WebUI 是一个纯静态 SPA，支持两种使用方式：

- **本地模式**：数据保存在浏览器 IndexedDB 中，无需服务端。
- **远程模式**：连接用户自行部署的 OCEditor Server，进行跨设备保存与同步。

`@oceditor/workspace` 同时也被 OCEditor 桌面端复用，因此 WebUI 与桌面端共享同一套工作台功能。

## 外部访问

> 提示：本部署版本为OCEditor WebUI 0.3.0。由于[毁灭性更新](https://github.com/oceditor/oceditor-server/commit/f6a4fe53fb12924288dc27de3872c15a3a8012d5)的因素，已不再支持0.2.0及以下的OCEditor Server

稳定版：[https://oceditor.github.io/oceditor-webui](https://oceditor.github.io/oceditor-webui)

Alpha 预览：[https://oceditor.github.io/oceditor-webui/alpha/](https://oceditor.github.io/oceditor-webui/alpha/)

`alpha` 分支是独立预发布通道，推送后由 `.github/workflows/deploy-alpha-pages.yml` 将 `alpha` 分支的 `pages/` 部署到稳定站点的 `/alpha/` 子路径，并更新滚动 tag `alpha` 对应的 prerelease；稳定版与 Alpha 的更新说明由 `scripts/changelog.mjs` 和 `CHANGELOG.md` 维护。Alpha 静态产物需在包含 `oceditor-core` / `oceditor-workspace` 的完整工作区中重新执行 `pnpm run build:pages` 后提交。

## 无法访问站点时的替代方案

在仓库根目录执行以下一行命令，启动仓库内预构建的静态站点，然后访问 `http://localhost:4173`：

```bash
npx --yes serve@14 pages --listen 4173
```

> 本仓库是独立的静态发布仓库，`pages/` 为预构建产物；完整源码的开发与构建需在包含 `oceditor-workspace` 和 `oceditor-core` 的 OCEditor pnpm monorepo 中进行。
