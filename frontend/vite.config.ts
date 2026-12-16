import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiBase = env.VITE_API_BASE_URL || '/api';
  const apiBaseUrl = new URL(apiBase, 'http://survey-app.local');
  const apiBasePath = apiBaseUrl.pathname.replace(/\/+$/, '');
  const isRelativeApiBase = apiBase.startsWith('/');

  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icons/*.svg'],
        manifest: {
          name: 'Punjab Industrial Survey',
          short_name: 'SurveyApp',
          description: 'Punjab Industries – Offline Industrial Unit Survey',
          theme_color: '#1a5276',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          icons: [
            { src: '/icons/icon-192.svg', sizes: '192x192', type: 'image/svg+xml' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
          runtimeCaching: [
            {
              urlPattern: ({ url, request }) => {
                if (request.method !== 'GET') return false;
                if (!isRelativeApiBase && url.origin !== apiBaseUrl.origin) return false;
                if (apiBasePath && !url.pathname.startsWith(`${apiBasePath}/`)) return false;
                const endpoint = apiBasePath
                  ? url.pathname.slice(apiBasePath.length)
                  : url.pathname;
                return /^\/survey-forms\/active\/?$/.test(endpoint) ||
                  /^\/references(?:\/|$)/.test(endpoint);
              },
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'api-form-reference-cache',
                cacheableResponse: { statuses: [0, 200] },
                expiration: { maxEntries: 25, maxAgeSeconds: 30 * 24 * 60 * 60 },
              },
            },
          ],
        },
      }),
    ],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:3002',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});
