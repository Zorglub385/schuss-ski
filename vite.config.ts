import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// adresse publique, nécessaire aux aperçus de liens (WhatsApp, etc.)
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
const SITE_URL = process.env.SITE_URL ?? (host ? `https://${host}` : '')

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  plugins: [
    { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL) },
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Slope UI — domaines skiables',
        short_name: 'Slope UI',
        description: 'Cartographie, informations en direct et audit des domaines skiables',
        lang: 'fr',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0F172A',
        theme_color: '#0F172A',
        start_url: './',
        scope: './',
        icons: [
          { src: 'slope-ui.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,woff2}'],
        globIgnores: ['og.png'],
        maximumFileSizeToCacheInBytes: 4_000_000,
        clientsClaim: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\//,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'vectoriel',
              expiration: { maxEntries: 1500, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/(s3\.amazonaws\.com\/elevation-tiles-prod|data\.geopf\.fr\/wmts)/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tuiles',
              expiration: { maxEntries: 2500, maxAgeSeconds: 60 * 60 * 24 * 120, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
})
