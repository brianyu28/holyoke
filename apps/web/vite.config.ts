import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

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
  plugins: [
    react(),
    crossOriginIsolation(),
    // Installable, offline app: a service worker precaches everything the app needs, and asks
    // before switching to a new version (see UpdatePrompt).
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Holyoke',
        short_name: 'Holyoke',
        description: 'Read, annotate and edit chess games and PGN files.',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
        // "Open with Holyoke" for .pgn files once installed (Chromium); see files/launch.ts
        file_handlers: [{ action: '/', accept: { 'application/x-chess-pgn': ['.pgn'] } }],
        launch_handler: { client_mode: 'focus-existing' },
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  css: { modules: { localsConvention: 'camelCaseOnly' } },
  server: { port: 5173 },
  // ~190KB gzipped, mostly React DOM and Mantine. Revisit code-splitting with the PWA work.
  build: { chunkSizeWarningLimit: 800 },
});
