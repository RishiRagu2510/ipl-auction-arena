// The web app's build (README "Build": Vite; "Phone install": vite-plugin-pwa). In development and
// preview, /api and /ws go to the server on port 3000, so the browser sees one origin.
/// <reference types="vitest/config" />
import babel from '@rolldown/plugin-babel';
import tailwind from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const server = 'http://localhost:3000';
const proxy = {
  '/api': { target: server, changeOrigin: false },
  '/ws': { target: server.replace('http', 'ws'), ws: true },
  '/docs': { target: server },
  '/openapi.json': { target: server },
};

export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwind(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Auction Arena',
        short_name: 'Arena',
        description:
          'An unofficial fan game: a live auction and season with your friends. Virtual money only.',
        theme_color: '#0a1126',
        background_color: '#060a18',
        display: 'standalone',
        start_url: '/home',
        scope: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // The app shell works offline; live rooms and the API always need the network.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/docs/, /^\/openapi\.json/],
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        // The 3D test's chunks (three.js) and models load only on its page, never precached.
        globIgnores: ['**/game-3d-*.js', '**/3d/**'],
        // Push reminders (P3-03): the notification handlers live in public/push-sw.js.
        importScripts: ['/push-sw.js'],
      },
    }),
  ],
  server: { port: 5173, strictPort: true, proxy },
  preview: {
    port: 5173,
    strictPort: true,
    proxy,
    // pnpm share (docs/share.md): the one Cloudflare link's host, and no other, may reach the preview.
    ...(process.env.ARENA_SHARE_HOST ? { allowedHosts: [process.env.ARENA_SHARE_HOST] } : {}),
  },
  build: {
    sourcemap: true,
    // The first-load budget check (P6-01) reads which files a page needs.
    manifest: true,
    rollupOptions: {
      output: {
        // The 3D page's chunk (three.js) is named game-3d-*, so the app shell never precaches it.
        chunkFileNames: (c) =>
          /game-3d[\\/]src[\\/]/.test(c.facadeModuleId ?? '') ||
          c.moduleIds.some((m) => /node_modules[\\/]three[\\/]/.test(m))
            ? 'assets/game-3d-[hash].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  // Unit tests only; the browser tests in e2e/ run under Playwright.
  test: { include: ['test/**/*.test.{ts,tsx}'] },
});
