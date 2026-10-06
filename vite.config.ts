import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the built site works from any folder.
  base: './',
  // three.js alone is ~550 kB minified; a single chunk is fine for this app.
  build: { chunkSizeWarningLimit: 800 },
});
