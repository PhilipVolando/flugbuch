import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Unter GitHub Pages liegt die App in /flugbuch/. Für Capacitor später base: './' setzen.
const base = '/flugbuch/'

const csp = "default-src 'self'; connect-src 'self' https://api.adsbdb.com https://api.github.com; " +
  "img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'"

export default defineConfig({
  base,
  plugins: [
    react(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      ],
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png'],
      workbox: { globPatterns: ['**/*.{js,css,html,png,json}'] },
      manifest: {
        name: 'Flugbuch',
        short_name: 'Flugbuch',
        lang: 'de',
        display: 'standalone',
        start_url: base,
        background_color: '#f4f6f9',
        theme_color: '#12304f',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
})
