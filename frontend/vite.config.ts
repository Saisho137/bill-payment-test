import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

interface SecurityHeaders {
  readonly contentSecurityPolicy: Record<string, readonly string[]>;
  readonly permissionsPolicy: string;
}

/** Same CSP as CloudFront (security-headers.json), so `vite preview` and the E2E run under it */
function productionHeaders(gatewayUrl: string): Record<string, string> {
  const headers = JSON.parse(
    readFileSync(new URL('./security-headers.json', import.meta.url), 'utf8')
  ) as SecurityHeaders;
  const gatewayOrigin = gatewayUrl ? new URL(gatewayUrl).origin : '';
  const csp = Object.entries(headers.contentSecurityPolicy)
    .map(([directive, sources]) =>
      [
        directive,
        ...sources.map((source) => source.replace('PAYMENT_GATEWAY_ORIGIN', gatewayOrigin))
      ]
        .join(' ')
        .trim()
    )
    .join('; ');
  return {
    'Content-Security-Policy': csp,
    'Permissions-Policy': headers.permissionsPolicy,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
    },
    server: {
      // Same origin as production (CloudFront serves /api): cookies and CSP behave alike
      proxy: { '/api': 'http://localhost:3000' }
    },
    preview: {
      headers: productionHeaders(env['VITE_PAYMENT_GATEWAY_URL'] ?? '')
    },
    build: {
      // No inline polyfill script: the CSP only allows same-origin script files
      modulePreload: { polyfill: false },
      sourcemap: false
    }
  };
});
