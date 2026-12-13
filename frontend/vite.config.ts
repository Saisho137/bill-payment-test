import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
  },
  server: {
    // Same origin as production (CloudFront serves /api): cookies and CSP behave alike
    proxy: { '/api': 'http://localhost:3000' }
  },
  build: {
    // No inline polyfill script: the CSP only allows same-origin script files
    modulePreload: { polyfill: false },
    sourcemap: false
  }
});
