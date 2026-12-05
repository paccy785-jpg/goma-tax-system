import path from 'path';
import { defineConfig } from 'vite';

/**
 * The public receipt page — a small static site of its own, deployed to
 * Vercel (https://goma-recus.vercel.app). It shows the one receipt whose QR
 * code was scanned, read from Firestore with the public, get-only rule on
 * `publicReceipts`. Build: `npx vite build -c receipt-page/vite.config.ts`.
 */
export default defineConfig({
  root: __dirname,
  base: '/',
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
});
