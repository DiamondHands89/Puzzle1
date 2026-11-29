import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative asset paths, required inside the native WebView
  server: { host: true, port: 5173 },
  build: {
    outDir: 'dist',
    target: ['es2020', 'safari15', 'chrome90'],
    assetsInlineLimit: 0,
  },
});
