/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react()],
  // GitHub Pages sirve el juego desde https://<usuario>.github.io/auge-y-ceniza/
  base: command === 'build' || isPreview ? '/auge-y-ceniza/' : '/',
  build: {
    target: 'es2023',
    // Three.js pesa por sí solo más que el aviso por defecto.
    chunkSizeWarningLimit: 1700,
  },
  worker: { format: 'es' },
  // Con el equipo cargado, una prueba larga puede tardar diez veces más sin que nada vaya mal.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
}))
