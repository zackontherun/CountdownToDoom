import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// dev.html is the development entry. `npm run build` makes dist/index.html (one self-contained file)
// and copies it to ./index.html, so the repo root itself is the playable game for GitHub Pages.
export default defineConfig({
  plugins: [viteSingleFile()],
  server: { open: '/dev.html' },
  build: {
    target: 'es2020',
    minify: false,
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
    rollupOptions: { input: 'dev.html' },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
