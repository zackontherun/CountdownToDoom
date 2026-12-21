// Keep both the Pages build and the offline copy complete, including the embedded font licenses.
import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
renameSync('dist/dev.html', 'dist/index.html');
const page = readFileSync('dist/index.html', 'utf8');
const licenses = ['anton', 'barlow-condensed']
  .map(font => readFileSync(`node_modules/@fontsource/${font}/LICENSE`, 'utf8').replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
  .join('\n');
writeFileSync('dist/index.html', page.replace('</body>', () => `<template id="font-licenses">${licenses}</template>\n  </body>`));
copyFileSync('dist/index.html', 'index.html');
console.log('built dist/index.html and ./index.html');
