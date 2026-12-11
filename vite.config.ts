import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

// /api is served by Cloudflare Pages Functions. In dev, run `npm run dev:api`
// (wrangler pages dev) and Vite proxies to it. API_PROXY / PORT let several
// people run their own pair side by side.
const apiTarget = process.env.API_PROXY || 'http://127.0.0.1:8788'

// The operator dashboard is a second page (admin.html, src/admin/) in the same Pages
// project; public/_redirects serves it at /admin. This does the same in dev.
function adminPage(): Plugin {
  return {
    name: 'starbox-admin-page',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/admin(\/[^.]*)?(\?.*)?$/.test(req.url)) req.url = '/admin.html'
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), adminPage()],
  server: {
    port: Number(process.env.PORT) || 5173,
    strictPort: true,
    proxy: { '/api': { target: apiTarget } },
  },
  preview: { port: Number(process.env.PORT) || 4173 },
  // Hashed build output lives under /_app/ so it can be cached forever (see public/_headers);
  // /assets/ holds the unhashed images from public/.
  // The operator dashboard (admin.html) is built on its own by vite.admin.config.ts, so the
  // game's bundle never shares a chunk (or a stylesheet) with it.
  build: { assetsDir: '_app' },
})
