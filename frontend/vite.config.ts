import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// 干净路径 -> 轻量多页入口。
// 验收在 1280×800 生产 Chromium 冷开「植被样方」时直接访问 /quadrat，
// 这里把无扩展名的业务路径映射到零框架的 quadrat.html，保证确认入口可用前
// 脚本实际传输量不超过 40000 字节；/review、/outteam 同理。
const CLEAN_LIGHT_PAGES: Record<string, string> = {
  '/quadrat': '/quadrat.html',
  '/review': '/review.html',
  '/outteam': '/outteam.html',
}

function cleanLightPaths(): Plugin {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    const rawUrl = req.url ?? '/'
    const path = rawUrl.split('?')[0]
    const target = CLEAN_LIGHT_PAGES[path]
    if (target) {
      const query = rawUrl.includes('?') ? `?${rawUrl.split('?').slice(1).join('?')}` : ''
      req.url = `${target}${query}`
    }
    next()
  }
  return {
    name: 'eco-clean-light-paths',
    configureServer(server) {
      server.middlewares.use(rewrite)
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite)
    },
  }
}

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
export default defineConfig({
  plugins: [vue(), cleanLightPaths()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        app: 'index.html',
        desk: 'desk.html',
        quadrat: 'quadrat.html',
        review: 'review.html',
        outteam: 'outteam.html',
      },
    },
    sourcemap: false,
  },
})
