import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Operator dashboard (/admin): admin.html + src/admin/, built after the game into the same
// dist/ (npm run build). A separate build keeps it out of the game's chunks and styles.
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  build: {
    assetsDir: '_app',
    emptyOutDir: false,
    rolldownOptions: {
      input: { admin: fileURLToPath(new URL('./admin.html', import.meta.url)) },
    },
  },
})
