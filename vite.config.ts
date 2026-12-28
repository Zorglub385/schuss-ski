import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// adresse publique, nécessaire aux aperçus de liens (WhatsApp, etc.)
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
const SITE_URL = process.env.SITE_URL ?? (host ? `https://${host}` : 'https://schuss-ski.vercel.app')

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  // la carte et la géométrie changent rarement : à part, elles restent en cache d'une mise à jour à l'autre
  build: { rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'carte', test: /node_modules[\\/]maplibre-gl/ }, { name: 'geo', test: /node_modules[\\/]@turf/ }] } } } },
  plugins: [
    { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL) },
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: './',
        name: 'Schuss — le GPS des pistes',
        short_name: 'Schuss',
        description: 'Itinéraires à ski, pistes et remontées des stations des Pyrénées, même sans réseau.',
        categories: ['navigation', 'sports', 'travel'],
        shortcuts: [
          { name: 'Itinéraire', url: './?v=route' },
          { name: 'Urgence (SOS)', url: './?v=sos' },
        ],
        screenshots: [
          { src: 'captures/carte.png', sizes: '1170x2532', type: 'image/png', form_factor: 'narrow', label: 'La carte du domaine' },
          { src: 'captures/itineraire.png', sizes: '1170x2532', type: 'image/png', form_factor: 'narrow', label: 'Itinéraire à ski' },
        ],
        lang: 'fr',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0F172A',
        theme_color: '#0F172A',
        start_url: './',
        scope: './',
        icons: [
          { src: 'schuss.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,woff2}'],
        globIgnores: ['og.png', 'captures/**', 'data/**'],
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
