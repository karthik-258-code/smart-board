import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative paths, so the build works from any folder, such as GitHub Pages.
  base: './',
  plugins: [react()],
  server: { proxy: { '/live': { target: 'http://127.0.0.1:8787', ws: true } } },
  test: { environment: 'node', include: ['tests/**/*.test.{ts,tsx}'] },
})
