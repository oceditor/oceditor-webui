import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// @oceditor/core 通过 node_modules 解析：独立仓库安装 GitHub 依赖，monorepo 内由本地 core 链接
const coreEntry = fileURLToPath(import.meta.resolve('@oceditor/core'))
const coreBrowserEntry = fileURLToPath(import.meta.resolve('@oceditor/core/browser'))

// sakura 模式：通过环境变量注入证书文件路径，启用 HTTPS
const sakuraCert = process.env.SAKURA_CERT
const sakuraKey = process.env.SAKURA_KEY
const https =
  sakuraCert !== undefined && sakuraKey !== undefined
    ? { cert: readFileSync(sakuraCert), key: readFileSync(sakuraKey) }
    : undefined

// 允许通过域名访问的站点（如 frp 隧道域名）
const allowedHosts = ['frp-gap.com']

// 客户端版本的唯一来源：本仓库 package.json 的 version
const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8')
) as { version: string }

export default defineConfig({
  // 相对 base：GitHub Pages 子路径与 Electron app:// 都可直接使用
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version)
  },
  plugins: [react()],
  server: { https, allowedHosts, fs: { allow: ['..'] } },
  preview: { https, allowedHosts },
  resolve: {
    alias: [
      { find: /^@oceditor\/core\/browser$/, replacement: coreBrowserEntry },
      { find: /^@oceditor\/core$/, replacement: coreEntry },
      { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) }
    ]
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022'
  }
})
