import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      // Battle messages ship with the simulator but aren't in its public exports.
      'sim-text': here('./node_modules/@pkmn/sim/build/esm/data/text'),
    },
  },
  build: {
    outDir: 'dist',
    // Lets the exporter find exactly the files a finished game needs.
    manifest: true,
    target: 'es2022',
    chunkSizeWarningLimit: 8000,
    rollupOptions: {
      input: {
        studio: here('./index.html'),
        play: here('./play.html'),
        rom: here('./rom.html'),
      },
    },
  },
})
