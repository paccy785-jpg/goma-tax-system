import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

/**
 * Builds the DPRNK Taxpayer Lookup screens (src/fieldApp) into the Android
 * app's assets: field-lookup-app/app/src/main/assets/www. The app serves them
 * from there, so it opens even without internet; the data comes live from the
 * DPRNK database.
 *
 *   npx vite build -c field-lookup-app/web/vite.config.ts
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

export default defineConfig({
  root: here,
  // Relative links: the app serves the files from its own folder.
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': repoRoot },
  },
  build: {
    outDir: path.resolve(here, '../app/src/main/assets/www'),
    emptyOutDir: true,
  },
  server: {
    fs: { allow: [repoRoot] },
  },
});
