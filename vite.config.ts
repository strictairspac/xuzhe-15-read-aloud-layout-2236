import { defineConfig } from 'vite'
import framework from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [framework()],
  server: { port: 18814, host: '127.0.0.1' },
  preview: { port: 18814, host: '127.0.0.1' },
})
