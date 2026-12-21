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
            // Start loading the score before parsing the inlined game and artwork.
            tag: 'script',
            injectTo: 'head-prepend' as const,
            children: `(() => {
              const audio = window.ctdScore = new Audio();
              audio.id = 'score';
              audio.hidden = true;
              audio.loop = true;
              audio.preload = 'auto';
              audio.volume = 0.6;
              let muted = false;
              try { muted = localStorage.getItem('ctd-music-muted-v1') === 'yes'; } catch {}
              const src = ${JSON.stringify(bundled ? './' + song : '')};
              if (!src) return;
              audio.autoplay = !muted;
              audio.src = src;
              if (!muted) audio.play().catch(() => {});
            })();`,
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
