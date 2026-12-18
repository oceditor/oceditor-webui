import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const coreEntry = fileURLToPath(new URL('../oceditor-core/src/index.ts', import.meta.url))
const coreBrowserEntry = fileURLToPath(
  new URL('../oceditor-core/src/browser/index.ts', import.meta.url)
)

// sakura 模式：通过环境变量注入证书文件路径，启用 HTTPS
const sakuraCert = process.env.SAKURA_CERT
const sakuraKey = process.env.SAKURA_KEY
const https =
  sakuraCert !== undefined && sakuraKey !== undefined
    ? { cert: readFileSync(sakuraCert), key: readFileSync(sakuraKey) }
    : undefined

// 允许通过域名访问的站点（如 frp 隧道域名）
const allowedHosts = ['frp-gap.com']

export default defineConfig({
  // 相对 base：GitHub Pages 子路径与 Electron app:// 都可直接使用
  base: './',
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
