import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [],
      manifest: false,
      minify: false,
      workbox: {
        navigateFallback: 'index.html',
        globPatterns: [
          '**/*.{js,css,html,svg,png,ico,webmanifest}'
        ],
        sourcemap: false,
        mode: 'production',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    sourcemap: false,
  },
});
