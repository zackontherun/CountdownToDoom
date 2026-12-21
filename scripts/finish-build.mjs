// After `vite build`: dist/dev.html -> dist/index.html, and a copy at the repo root for GitHub Pages.
import { copyFileSync, renameSync } from 'node:fs';
renameSync('dist/dev.html', 'dist/index.html');
copyFileSync('dist/index.html', 'index.html');
console.log('built dist/index.html and ./index.html');
