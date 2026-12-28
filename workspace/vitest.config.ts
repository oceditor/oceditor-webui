import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

// 单测里同样注入客户端版本，保持与 vite 构建一致
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version)
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}']
  }
})
