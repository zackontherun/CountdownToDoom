// Keep both the Pages build and the offline copy complete, including the embedded font licenses.
import { cpSync, copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
renameSync('dist/dev.html', 'dist/index.html');
cpSync('portraits', 'dist/portraits', { recursive: true });
const page = readFileSync('dist/index.html', 'utf8');
const dependencies = [
  'peerjs',
  'peerjs-js-binarypack',
  'eventemitter3',
  'sdp',
  '@msgpack/msgpack',
  'webrtc-adapter',
  'mqtt',
  'tweetnacl',
].map((dep) =>
  readFileSync(
    `node_modules/${dep}/LICENSE${dep === 'webrtc-adapter' || dep === 'mqtt' ? '.md' : ''}`,
    'utf8',
  ),
);
dependencies.push(
  'QR Code Generator for JavaScript, Copyright (c) 2009 Kazuhiko Arase\n' +
    dependencies[0].slice(dependencies[0].indexOf('(The MIT License)')),
);
const notices = dependencies.join('\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const licenses = ['anton', 'barlow-condensed']
  .map((font) =>
    readFileSync(`node_modules/@fontsource/${font}/LICENSE`, 'utf8')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;'),
  )
  .join('\n');
writeFileSync(
  'dist/index.html',
  page.replace(
    '</body>',
    () =>
      `<template id="font-licenses">${licenses}</template><template id="software-licenses">${notices}</template>\n  </body>`,
  ),
);
copyFileSync('dist/index.html', 'index.html');
console.log('built dist/index.html and ./index.html');
