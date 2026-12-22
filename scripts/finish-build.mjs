// Turn the Vite output into the published site: a small page that paints straight away, a preview
// card for every kind of link, and the licences for the fonts and libraries inside.
import { cpSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const SITE = process.env.SITE_URL || 'https://zackontherun.github.io/CountdownToDoom/';
const HOME = {
  title: 'Doom’s here. You’ve got 60 seconds.',
  text: 'One thumb, one minute, one score to beat. Then bring 2–6 friends and finish him. A fan-made party game.',
  card: 'home',
};
// Each link people can send has its own folder, so chat apps can show the right picture.
const links = {
  fight: { title: '60 seconds to midnight', text: 'Your friend has set a score. Tap to beat it.' },
  cap: { title: 'Captain America, we need you' },
  iron: { title: 'Iron Man, we need you' },
  thor: { title: 'Thor, we need you' },
  hulk: { title: 'Hulk, we need you' },
  widow: { title: 'Black Widow, we need you' },
  witch: { title: 'Scarlet Witch, we need you' },
};
const LEAD = '60 seconds. One thumb. Doom’s waiting. A fan-made game.';
const html = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const meta = ({ title, text, card, path = '' }) => `<meta name="description" content="${html(text)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Countdown to Doom" />
    <meta property="og:title" content="${html(title)}" />
    <meta property="og:description" content="${html(text)}" />
    <meta property="og:url" content="${SITE}${path}" />
    <meta property="og:image" content="${SITE}cards/${card}.jpg?v=1" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />`;

renameSync('dist/dev.html', 'dist/index.html');
for (const folder of ['portraits', 'art', 'cards'])
  if (existsSync(folder)) cpSync(folder, `dist/${folder}`, { recursive: true });

let page = readFileSync('dist/index.html', 'utf8').replace('<!-- cards -->', () => meta(HOME));

// The game code and most of its styles go after the first screen. Fonts stay in front of it.
const lift = (pattern) => {
  const found = page.match(pattern);
  if (!found) throw Error(`Build layout changed: ${pattern}`);
  page = page.replace(found[0], () => '');
  return found[0];
};
const code = lift(/<script type="module"[^>]*>[\s\S]*?<\/script>/);
let style = lift(/<style rel="stylesheet"[^>]*>[\s\S]*?<\/style>/);
const fonts = style.match(/@font-face\s*\{[^}]*\}/g) || [];
if (fonts.length !== 2) throw Error('Expected two bundled fonts');
for (const font of fonts) style = style.replace(font, () => '');
const first = `<style>${fonts.join('')}
#hello small{display:block;min-height:1.3em;font:700 19px/1.3 Barlow,"Arial Narrow",sans-serif;letter-spacing:.05em;color:#a9c0c8}
#hello b{display:block;font:400 88px/1.08 Anton,Impact,sans-serif;font-variant-numeric:tabular-nums}</style>`;
page = page.replace('</head>', () => `${first}\n  </head>`);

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
const plain = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const licenses = ['anton', 'barlow-condensed']
  .map((font) => plain(readFileSync(`node_modules/@fontsource/${font}/LICENSE`, 'utf8')))
  .join('\n');
page = page.replace(
  '</body>',
  () =>
    `${style}\n${code}\n<template id="font-licenses">${licenses}</template><template id="software-licenses">${plain(dependencies.join('\n'))}</template>\n  </body>`,
);
writeFileSync('dist/index.html', page);
copyFileSync('dist/index.html', 'index.html');

for (const [name, link] of Object.entries(links)) {
  const as = name === 'fight' ? '' : name;
  const door = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#02060a" />
    <title>${html(link.title)}</title>
    ${meta({ text: LEAD, ...link, card: name, path: `${name}/` })}
    <style>
      html {
        background: #02060a;
        color: #ecf7fa;
        font: 18px/1.5 system-ui, sans-serif;
      }
      a {
        color: #ffd47c;
      }
    </style>
    <script>
      location.replace('../${as ? `?as=${as}` : ''}' + location.hash);
    </script>
  </head>
  <body>
    <noscript><p><a href="../">Open Countdown to Doom</a></p></noscript>
  </body>
</html>
`;
  for (const base of ['dist', '.']) {
    mkdirSync(`${base}/${name}`, { recursive: true });
    writeFileSync(`${base}/${name}/index.html`, door);
  }
}
console.log(
  `built ./index.html (${Math.round(Buffer.byteLength(page) / 1024)} KB) and ${Object.keys(links).length} link pages`,
);
