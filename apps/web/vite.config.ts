import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Cross-origin isolation (needed for multi-threaded Stockfish via SharedArrayBuffer).
 * Production hosts send these via `public/_headers` (Cloudflare). In dev we set them in a
 * middleware rather than `server.headers`, because Vite doesn't apply `server.headers` to 304
 * responses and WebKit re-checks COEP on 304s (repeat worker loads then fail).
 */
const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function setHeaders(
  _req: unknown,
  res: { setHeader(k: string, v: string): void },
  next: () => void,
) {
  for (const [k, v] of Object.entries(ISOLATION_HEADERS)) res.setHeader(k, v);
  next();
}

function crossOriginIsolation(): Plugin {
  return {
    name: 'holyoke:cross-origin-isolation',
    configureServer: (server) => void server.middlewares.use(setHeaders),
    configurePreviewServer: (server) => void server.middlewares.use(setHeaders),
  };
}

export default defineConfig({
  plugins: [react(), crossOriginIsolation()],
  css: { modules: { localsConvention: 'camelCaseOnly' } },
  server: { port: 5173 },
  // ~190KB gzipped, mostly React DOM and Mantine. Revisit code-splitting with the PWA work.
  build: { chunkSizeWarningLimit: 800 },
});
