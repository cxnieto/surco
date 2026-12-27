import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Surco', short_name: 'Surco', description: 'Music without ads, sorted by how it sounds', theme_color: '#241426', background_color: '#241426', display: 'standalone', start_url: '.',
        icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }]
      },
      workbox: { globPatterns: ['**/*.{js,css,html,woff2,svg,png}'] }
    })
  ],
  worker: { format: 'es' }
})
