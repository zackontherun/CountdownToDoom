import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Keep music separate so audio can start loading without waiting for every byte of the MP3.
const song = 'theme.mp3';
const bundled = existsSync(song);
export default defineConfig({
  plugins: [
    viteSingleFile(),
    {
      name: 'package-soundtrack',
      apply: 'build',
      buildStart() {
        if (bundled) {
          this.emitFile({ type: 'asset', fileName: song, source: readFileSync(song) });
        }
      },
    },
    {
      name: 'game-soundtrack',
      transformIndexHtml() {
        return [
          {
            tag: 'audio',
            injectTo: 'body-prepend' as const,
            attrs: {
              id: 'score',
              preload: 'auto',
              loop: true,
              hidden: true,
              ...(bundled ? { src: './' + song } : {}),
            },
          },
        ];
      },
    },
  ],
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
