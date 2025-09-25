import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../static',
    emptyOutDir: true,
    sourcemap: true
  },
   server: {
    proxy: {
      '/conversation': 'http://127.0.0.1:8000',
      '/frontend_settings': 'http://127.0.0.1:8000'
    }
  }
})
