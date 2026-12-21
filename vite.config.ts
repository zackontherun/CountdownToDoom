import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [viteSingleFile()],
  build: { target: 'es2020', minify: false, assetsInlineLimit: 100000000, cssCodeSplit: false, modulePreload: { polyfill: false } },
  test: { include: ['tests/**/*.test.ts'] },
});
