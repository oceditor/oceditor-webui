# OCEditor WebUI

OCEditor 的浏览器端创作工作台：一个纯静态 SPA，打开网页就能写 OC、搭世界观；无需服务端即可在浏览器本地完整使用，也可以连接你自建的 OCEditor Server 进行跨设备同步。

相关仓库：[oceditor-core](https://github.com/oceditor/oceditor-core) · [oceditor-server](https://github.com/oceditor/oceditor-server) · [oceditor-client](https://github.com/oceditor/oceditor-client)

## 快速开始

### 在线使用

- 稳定版：<https://oceditor.github.io/oceditor-webui>
- Alpha 预览：<https://oceditor.github.io/oceditor-webui/alpha/>

> 兼容性提示：当前版本 `0.3.1` 需要 `0.3.1` 及以上版本的 OCEditor Server；由于[破坏性更新](https://github.com/oceditor/oceditor-server/commit/f6a4fe53fb12924288dc27de3872c15a3a8012d5)，`0.2.0` 及以下的旧服务端已无法连接。

### 离线本地运行

仓库已内置预构建的静态站点 `pages/`。在仓库根目录执行：

```bash
npx --yes serve@14 pages --listen 4173
```

然后打开 <http://localhost:4173> 即可使用（首次执行需要联网下载 `serve`）。

### 两种使用模式

- **本地模式**：数据保存在浏览器 IndexedDB 中，不需要安装或连接服务端，打开就能创作。
- **远程模式**：在欢迎页或全局设置中填写你自建的 OCEditor Server 地址，并通过账号登录，把数据保存到自己的服务器。

### 从源码开发

本仓库已内置共享工作台源码 `workspace/`（`@oceditor/workspace`），并直接从 GitHub 拉取 `@oceditor/core`，单独克隆即可开发。在仓库根目录执行：

```bash
npm install        # 首次安装依赖（会从 GitHub 获取 oceditor-core#alpha，需要本机有 Git）
npm run dev        # 启动开发服务器
npm run build:pages  # 重新生成 pages/ 静态产物
```

在 Windows 下也可以直接运行 `rebuild-pages.bat`（内部执行 `npm run build:pages`）重新生成 `pages/`。同样可以在完整的 OCEditor pnpm monorepo 中执行 `pnpm install`、`pnpm dev:webui`、`pnpm --filter @oceditor/webui run build:pages`。

## 你可能关心的问题

### 没有服务器能用吗？

能。默认的本地模式不依赖服务端，全部创作功能都可用。数据保存在当前浏览器的 IndexedDB 中；更换浏览器、清除站点数据或使用无痕窗口会看不到原有数据，请定期通过导出功能备份工程。

### 我的数据存在哪里？

- 本地模式：保存在浏览器的 IndexedDB 中，不会上传到任何地方。
- 远程模式：未推送的修改先作为本机草稿存在浏览器 IndexedDB 中，手动推送后才写入你连接的服务器；服务器上的数据位于其数据目录（`oceditor.db` 与 `assets/`）。

### 连不上自己的服务端 / 提示版本不兼容？

- 服务端版本需为 `0.3.1` 及以上，`0.2.0` 及以下不兼容。
- 本机开发地址通常为 `ws://127.0.0.1:4318/ws/v2`。
- 非本机访问请让服务端启用 TLS，或通过 HTTPS 反向代理提供 `wss://`；明文监听只适合受信内网调试。
- 登录使用账号凭据：空库首次启动时可用仅限回环地址的一次性引导码，其他情况由管理员签发邀请码。旧的共享 `--token` 已移除。

### GitHub Pages 打不开怎么办？

使用上面的离线命令在本地启动 `pages/`；也可以把 `pages/` 目录部署到任意静态托管服务（如自建 nginx、对象存储或其它 Pages 服务）。

### 如何更新 `pages/`？Alpha 通道是什么？

`pages/` 是预构建产物，需要在仓库根目录执行 `npm run build:pages`（或在完整 monorepo 中执行 `pnpm --filter @oceditor/webui run build:pages`，Windows 也可运行 `rebuild-pages.bat`）后提交。`alpha` 分支是独立预发布通道，更新会部署到稳定站点的 `/alpha/` 子路径，内容可能不稳定，尝鲜请使用预览地址。

### 可以部署到自己的服务器吗？

可以。WebUI 是纯静态站点，把 `pages/` 交给任意静态服务器托管即可；也可以让 OCEditor Server 用 `--serve-webui <pages 目录>` 一并托管网页。

### 有 AI 功能吗？

产品本身不提供、也不会加入 AI 功能；开发与贡献时可以使用 AI 工具辅助写代码。仓库的 `check:no-ai` 约束的是产品代码不得引入 AI 依赖、端点或入口。

## OCEditor 能做什么

WebUI 与 OCEditor 桌面端共用 `@oceditor/workspace`，功能一致：

- **角色**：角色卡、别名、标签、自定义字段、立绘与图集、简介和详细设定。
- **世界观**：百科条目树、分类、自定义字段、双向链接与反链。
- **关系图谱**：角色/条目之间的关系连线、关系类型与强度、多种布局。
- **时间线**：多纪元纪年、事件排序与分组、事件关联实体。
- **地图**：图片底图或程序化地形，支持标记点与说明。
- **正文写作**：章节树、富文本编辑器、字数统计与章节状态。
- **素材库**：图片等资源统一管理。
- **搜索与跳转**：全文搜索，`Ctrl/⌘ + K` 命令面板快速跳转。
- **可信保存**：自动保存、本机草稿、手动/定时推送、冲突处理、推送历史、快照与回滚、回收站。
- **导入导出**：`.oce` 工程包导入导出，以及 Markdown、HTML 等格式导出。
- **模组**：模组安装、校验与扩展页签。

本地模式无需服务器即可完成上述创作；远程模式用于跨设备保存与协作同步。

## 参与贡献

本项目是开源项目，欢迎提交 Issue 和 PR：

- 问题反馈：<https://github.com/oceditor/oceditor-webui/issues>
- 代码贡献：<https://github.com/oceditor/oceditor-webui/pulls>

提交 Issue 时请附上 WebUI 版本、浏览器与操作系统、复现步骤和必要的控制台日志；请勿贴出密码、令牌或私人设定内容。提交 PR 前请先阅读仓库内的 `AGENTS.md`，涉及页面产物时保持 `pages/` 由 `pnpm run build:pages`（或 `rebuild-pages.bat`）重新生成。

## 进阶参考

- 仓库结构：`src/`（浏览器宿主与连接适配）、`workspace/`（共享工作台 `@oceditor/workspace`：页面、组件、store、数据访问与样式）、`pages/`（GitHub Pages 预构建产物）、`public/`、`scripts/`、`.github/workflows/`。
- 上游依赖：`@oceditor/core`（模型、存储与服务，通过 GitHub 依赖 `github:oceditor/oceditor-core#alpha` 引入）；相关仓库：[oceditor-core](https://github.com/oceditor/oceditor-core)、[oceditor-server](https://github.com/oceditor/oceditor-server)、[oceditor-client](https://github.com/oceditor/oceditor-client)（Windows/Android 客户端）。
- 更新记录见 [CHANGELOG.md](./CHANGELOG.md)；稳定版与 Alpha 的发布说明由 `scripts/changelog.mjs` 读取 `CHANGELOG.md` 生成。
- Alpha 静态产物需重新执行 `npm run build:pages` 后提交，推送 `alpha` 分支会触发 `.github/workflows/deploy-alpha-pages.yml` 部署到稳定站点的 `/alpha/` 并更新滚动 tag `alpha` 对应的 prerelease。
