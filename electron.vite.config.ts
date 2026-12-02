import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const shared = resolve(__dirname, 'src/shared')

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } },
    // music-metadata is ESM-only; bundle it into the CJS main build instead of require()-ing it.
    build: { externalizeDeps: { exclude: ['music-metadata'] } }
  },
  preload: {
    resolve: { alias: { '@shared': shared } }
  },
  renderer: {
    plugins: [react()],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src/renderer/src'),
        '@shared': shared
      }
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          overlay: resolve(__dirname, 'src/renderer/overlay.html'),
          recorder: resolve(__dirname, 'src/renderer/recorder.html'),
          pin: resolve(__dirname, 'src/renderer/pin.html'),
          wallpaper: resolve(__dirname, 'src/renderer/wallpaper.html')
        }
      }
    }
  }
})
