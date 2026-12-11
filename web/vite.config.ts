/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'who/*.csv'],
      manifest: {
        name: 'Lausemaus',
        short_name: 'Lausemaus',
        description: 'Sleep, feeds and diapers for both parents.',
        theme_color: '#5b5bd6',
        background_color: '#f4f4f7',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,csv}'],
        // jsPDF's optional HTML/SVG renderers; the report only draws text and shapes.
        globIgnores: ['**/html2canvas*.js', '**/purify*.js', '**/index.es-*.js'],
        navigateFallback: '/index.html',
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
