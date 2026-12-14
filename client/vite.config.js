import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4179' } },
  build: { outDir: process.env.DOMOGUESS_VERCEL_WEB === '1' ? fileURLToPath(new URL('../public/', import.meta.url)) : 'dist', emptyOutDir: true }
});
