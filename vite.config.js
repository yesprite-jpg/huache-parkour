import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  // 仅保留这个，确保 Vite 能正确发布 .atlas
  assetsInclude: ['**/*.atlas'] 
})