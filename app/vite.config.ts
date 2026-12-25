import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const BUILD_SHA = process.env.BUILD_SHA || `desktop-${Date.now().toString(36)}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  define: {
    __BUILD_SHA__: JSON.stringify(BUILD_SHA),
  },
  esbuild: {
    drop: ['console', 'debugger'],
    legalComments: 'none',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    minify: 'esbuild',
  },
});
