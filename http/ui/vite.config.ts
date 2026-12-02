import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // make dev: the Go server answers /api on API_PORT (default 8080).
  // Host stays localhost:5173 so the server's same-origin CSRF check passes.
  server: { proxy: { '/api': { target: `http://localhost:${process.env.API_PORT ?? 8080}`, changeOrigin: false } } },
  json: { stringify: true }, // big data tables (src/data) ship as one JSON.parse, not an export per key
  build: {
    outDir: 'dist',
    // Flags stay separate files: the browser fetches only the ones shown instead of all 500 inlined in the CSS.
    assetsInlineLimit: (file) => (file.includes('flag-icons') ? false : undefined),
  },
})
