import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// /api is served by Cloudflare Pages Functions. In dev, run `npm run dev:api`
// (wrangler pages dev) and Vite proxies to it. API_PROXY / PORT let several
// people run their own pair side by side.
const apiTarget = process.env.API_PROXY || 'http://127.0.0.1:8788'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.PORT) || 5173,
    strictPort: true,
    proxy: { '/api': { target: apiTarget } },
  },
  preview: { port: Number(process.env.PORT) || 4173 },
})
