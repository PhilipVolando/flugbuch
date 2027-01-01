import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Unter GitHub Pages liegt die App in /flugbuch/. Für Capacitor später base: './' setzen.
const base = '/flugbuch/'

const own = createRequire(import.meta.url)
const tesseract = createRequire(own.resolve('tesseract.js')) // bringt seinen Kern in passender Version mit

// Texterkennung für Fotos von Rechnungen. Sie liegt in der App und wird erst beim ersten Foto geladen, nichts kommt von fremden Servern.
const ocrFiles = {
  'worker.min.js': own.resolve('tesseract.js/dist/worker.min.js'),
  'core.wasm.js': tesseract.resolve('tesseract.js-core/tesseract-core-simd-lstm.wasm.js'),
  'deu.traineddata.gz': own.resolve('@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz'),
}
const ocr: Plugin = {
  name: 'ocr',
  generateBundle() {
    for (const [name, from] of Object.entries(ocrFiles)) this.emitFile({ type: 'asset', fileName: `ocr/${name}`, source: readFileSync(from) })
  },
  configureServer(server) {
    server.middlewares.use(`${base}ocr`, (req, res, next) => {
      const from = ocrFiles[(req.url ?? '').slice(1) as keyof typeof ocrFiles]
      if (from) res.end(readFileSync(from))
      else next()
    })
  },
}

// 'wasm-unsafe-eval' braucht die Texterkennung. Fremde Skripte und eval bleiben gesperrt.
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://api.adsbdb.com https://api.github.com; " +
  "img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'"

export default defineConfig({
  base,
  plugins: [
    react(),
    ocr,
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      ],
    },
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,png,json}'],
        globIgnores: ['ocr/**'],
        runtimeCaching: [{ urlPattern: /\/ocr\//, handler: 'CacheFirst', options: { cacheName: 'ocr-7' } }],
      },
      manifest: {
        name: 'Logbook',
        short_name: 'Logbook',
        lang: 'en-GB',
        display: 'standalone',
        start_url: base,
        background_color: '#f6f5f8',
        theme_color: '#f6f5f8',
        icons: [
          { src: 'volando-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'volando-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
})
