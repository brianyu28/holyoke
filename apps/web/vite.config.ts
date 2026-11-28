import { createReadStream, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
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

/**
 * Stockfish (the `stockfish` npm package, GPL-3.0): served from node_modules in dev and copied
 * to `engine/` in the build. Only the "lite" builds: multi-threaded, and single-threaded for
 * pages that aren't cross-origin isolated.
 */
const ENGINE_FILES = [
  'stockfish-19-lite.js',
  'stockfish-19-lite.wasm',
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm',
];
const engineDir = join(
  dirname(createRequire(import.meta.url).resolve('stockfish/package.json')),
  'bin',
);

function stockfish(): Plugin {
  return {
    name: 'holyoke:stockfish',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.match(/^\/engine\/([\w.-]+)$/)?.[1];
        if (!name || !ENGINE_FILES.includes(name)) return next();
        res.setHeader(
          'Content-Type',
          name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
        );
        createReadStream(join(engineDir, name)).pipe(res);
      });
    },
    generateBundle() {
      for (const name of ENGINE_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `engine/${name}`,
          source: readFileSync(join(engineDir, name)),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    crossOriginIsolation(),
    stockfish(),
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
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The engine (~1.7MB) is cached the first time it's used, not on every install.
        globIgnores: ['engine/**'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/engine/'),
            handler: 'CacheFirst',
            options: { cacheName: 'holyoke-engine', expiration: { maxEntries: 8 } },
          },
        ],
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
