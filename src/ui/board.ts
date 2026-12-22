// The board: a stylised Manhattan drawn once in SVG, with a token layer that is
// re-laid-out from the (display) state. Hero and Doom tokens are persistent
// elements so their moves animate with a CSS transition.

import { GAMBITS, HEROES, LOCATIONS, LOC_IDS } from '../core/data';
import type { GameState, HeroId, LocId } from '../core/types';
import { claws, cutStone, stoneInk, stoneKinds } from './stones';

const NS = 'http://www.w3.org/2000/svg';
const R = 54; // location space radius

const ISLAND = [
  [430, 18], [522, 84], [598, 160], [640, 252], [654, 352], [646, 456], [628, 556], [616, 652], [604, 748], [576, 850],
  [512, 922], [428, 962], [338, 968], [258, 936], [204, 872], [176, 788], [126, 700], [92, 604], [80, 500], [86, 400],
  [102, 300], [140, 204], [208, 122], [296, 56],
];

function islandPath(): string {
  // smooth closed curve through the points (Catmull-Rom -> cubic Bezier)
  const p = ISLAND;
  const n = p.length;
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n];
    const p1 = p[i];
    const p2 = p[(i + 1) % n];
    const p3 = p[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return d + 'Z';
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.appendChild(e);
  return e;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export interface BoardView {
  svg: SVGSVGElement;
  update(s: GameState, hl: Highlight): void;
  floatText(loc: LocId, text: string, cls: string): void;
  pulse(loc: LocId, cls: string): void;
}

export interface Highlight {
  selectable: LocId[];
  selected: LocId[];
  tone: 'hero' | 'doom' | 'neutral';
  showEngineSites: boolean;
  revealGambits?: boolean; // only for Doom's private plotting screen
}

export function createBoard(host: HTMLElement, onTap: (loc: LocId) => void): BoardView {
  const svg = el('svg', { viewBox: '0 0 700 1000', class: 'board', role: 'img', 'aria-label': 'Map of Manhattan' });
  svg.innerHTML = `
  <defs>
    <linearGradient id="gWater" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="#0d2c40"/><stop offset="1" stop-color="#08192a"/>
    </linearGradient>
    <pattern id="pWaves" width="46" height="22" patternUnits="userSpaceOnUse">
      <path d="M0 11 Q11.5 4 23 11 T46 11" stroke="#ffffff12" stroke-width="2" fill="none"/>
    </pattern>
    <pattern id="pStreets" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(29)">
      <path d="M0 0H26M0 0V26" stroke="#ffffff10" stroke-width="2"/>
    </pattern>
    <pattern id="pDots" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.3" fill="#ffffff10"/>
    </pattern>
    <radialGradient id="gSpace" cx="0.5" cy="0.35" r="0.7">
      <stop offset="0" stop-color="#34506e"/><stop offset="1" stop-color="#1c2c40"/>
    </radialGradient>
    <radialGradient id="gTower" cx="0.5" cy="0.35" r="0.7">
      <stop offset="0" stop-color="#55607e"/><stop offset="1" stop-color="#262c46"/>
    </radialGradient>
    <radialGradient id="gEmbassy" cx="0.5" cy="0.35" r="0.7">
      <stop offset="0" stop-color="#2e5a46"/><stop offset="1" stop-color="#14281f"/>
    </radialGradient>
    ${stoneKinds.map((k, i) => `<radialGradient id="gStone${i}"><stop offset="0" stop-color="${stoneInk[k]}" stop-opacity="0.7"/><stop offset="1" stop-color="${stoneInk[k]}" stop-opacity="0"/></radialGradient>`).join('')}
    <filter id="fShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#000" flood-opacity="0.55"/>
    </filter>
    <clipPath id="cIsland"><path d="${islandPath()}"/></clipPath>
  </defs>
  <rect width="700" height="1000" fill="url(#gWater)"/>
  <rect width="700" height="1000" fill="url(#pWaves)"/>
  <path d="M0 0 H44 C30 200 40 420 26 620 C18 780 34 900 22 1000 H0Z" fill="#132233" stroke="#2a3f55" stroke-width="3"/>
  <path d="M700 600 C668 640 650 700 660 770 C668 860 650 930 664 1000 H700Z" fill="#132233" stroke="#2a3f55" stroke-width="3"/>
  <text x="14" y="520" class="water-label" transform="rotate(-90 14 520)">HUDSON RIVER</text>
  <text x="682" y="420" class="water-label" transform="rotate(90 682 420)">EAST RIVER</text>
  <g class="bridge">
    <path d="M592 812 L668 830" stroke="#8aa1b8" stroke-width="7" stroke-linecap="round"/>
    <path d="M592 812 Q630 786 668 830" stroke="#8aa1b8" stroke-width="2" fill="none"/>
    <path d="M604 814 v-18 M644 824 v-16" stroke="#8aa1b8" stroke-width="3"/>
  </g>
  <path d="${islandPath()}" fill="#1a283a" stroke="#3b5672" stroke-width="5" stroke-linejoin="round"/>
  <g clip-path="url(#cIsland)"><rect width="700" height="1000" fill="url(#pStreets)"/></g>
  <rect x="252" y="58" width="156" height="200" rx="26" fill="#1c4430" stroke="#2f6b4a" stroke-width="3"/>
  <rect x="252" y="58" width="156" height="200" rx="26" fill="url(#pDots)"/>
  <g class="roads"></g>
  <g class="sites"></g>
  <g class="spaces"></g>
  <g class="hl"></g>
  <g class="tokens"></g>
  <g class="movers"></g>
  <g class="fx"></g>
  <text x="684" y="40" class="compass" text-anchor="end">N ↑</text>
  `;
  host.appendChild(svg);
  const roads = svg.querySelector('.roads')!;
  const spaces = svg.querySelector('.spaces')!;
  const sites = svg.querySelector('.sites')!;
  const hl = svg.querySelector('.hl')!;
  const tokens = svg.querySelector('.tokens')!;
  const movers = svg.querySelector('.movers')!;
  const fx = svg.querySelector('.fx')!;

  // roads (each pair once)
  const seen = new Set<string>();
  for (const a of LOC_IDS) {
    for (const b of LOCATIONS[a].adj) {
      const key = [a, b].sort().join('-');
      if (seen.has(key)) continue;
      seen.add(key);
      const A = LOCATIONS[a];
      const B = LOCATIONS[b];
      el('line', { x1: A.x, y1: A.y, x2: B.x, y2: B.y, class: 'road' }, roads);
      el('line', { x1: A.x, y1: A.y, x2: B.x, y2: B.y, class: 'road-dash' }, roads);
    }
  }
  // spaces
  for (const id of LOC_IDS) {
    const L = LOCATIONS[id];
    const g = el('g', { class: `space ${L.base ? 'base-' + L.base : ''}`, 'data-loc': id, transform: `translate(${L.x},${L.y})`, tabindex: 0, role: 'button', 'aria-label': L.name }, spaces);
    el('circle', { r: R + 6, class: 'space-rim' }, g);
    el('circle', { r: R, class: 'space-disc', fill: L.base === 'heroes' ? 'url(#gTower)' : L.base === 'doom' ? 'url(#gEmbassy)' : 'url(#gSpace)' }, g);
    if (L.base === 'heroes') el('text', { y: -14, class: 'space-glyph', 'text-anchor': 'middle' }, g).textContent = '★';
    if (L.base === 'doom') el('text', { y: -14, class: 'space-glyph doom', 'text-anchor': 'middle' }, g).textContent = '⬢';
    const label = L.name.toUpperCase();
    const w = Math.max(70, label.length * 10.4 + 18);
    el('rect', { x: -w / 2, y: R + 4, width: w, height: 26, rx: 8, class: `label-bg ${L.base ? 'label-' + L.base : ''}` }, g);
    el('text', { y: R + 22, class: 'label', 'text-anchor': 'middle' }, g).textContent = label;
    if (L.engineSite) el('circle', { cx: L.x, cy: L.y, r: R + 16, class: 'engine-site' }, sites);
  }

  // persistent movers (heroes + Doom) for smooth movement
  const moverEls = new Map<string, SVGGElement>();
  function mover(key: string, build: (g: SVGGElement) => void): SVGGElement {
    let g = moverEls.get(key);
    if (!g) {
      g = el('g', { class: 'mover', 'data-key': key }, movers);
      build(g);
      moverEls.set(key, g);
    }
    return g;
  }

  svg.addEventListener('click', (e) => {
    const t = (e.target as Element).closest('[data-loc]');
    if (t) onTap(t.getAttribute('data-loc') as LocId);
  });
  svg.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = (e.target as Element).closest('[data-loc]');
    if (t) {
      e.preventDefault();
      onTap(t.getAttribute('data-loc') as LocId);
    }
  });

  function heroSlot(i: number, n: number): [number, number] {
    // arc over the top of the space
    const span = Math.min(130, 32 * (n - 1));
    const a = (-90 - span / 2 + (n === 1 ? span / 2 : (span * i) / (n - 1))) * (Math.PI / 180);
    const rr = R + 4;
    return [Math.cos(a) * rr, Math.sin(a) * rr];
  }

  function update(s: GameState, h: Highlight) {
    sites.classList.toggle('show', h.showEngineSites);
    // highlights
    hl.innerHTML = '';
    for (const id of LOC_IDS) {
      const L = LOCATIONS[id];
      const g = spaces.querySelector(`[data-loc="${id}"]`)!;
      const selectable = h.selectable.includes(id);
      const selected = h.selected.includes(id);
      g.classList.toggle('selectable', selectable);
      g.classList.toggle('selected', selected);
      g.classList.toggle('dim', h.selectable.length > 0 && !selectable && !selected);
      if (selectable || selected) el('circle', { cx: L.x, cy: L.y, r: R + 12, class: `ring ${h.tone} ${selected ? 'sel' : ''}` }, hl);
    }
    // static-ish tokens
    let html = '';
    for (const id of LOC_IDS) {
      const L = LOCATIONS[id];
      const doomHere = s.doom.loc === id;
      const eng = s.engines.find((e) => e.loc === id);
      const ex = doomHere && eng ? 24 : 0;
      if (eng) {
        if (!eng.destroyed) {
          const frac = eng.hp / eng.maxHp;
          const circ = 2 * Math.PI * (R - 5);
          html += `<g transform="translate(${L.x + ex},${L.y + 4})" class="engine">
            <circle r="50" fill="url(#gStone${eng.id})"/>
            <g transform="translate(0,-9) scale(.5)"><g class="gem">${cutStone(stoneKinds[eng.id])}</g>${claws}</g>
          </g>
          <circle cx="${L.x}" cy="${L.y}" r="${R - 5}" class="engine-ring" style="stroke:${stoneInk[stoneKinds[eng.id]]}" transform="rotate(-90 ${L.x} ${L.y})" stroke-dasharray="${(circ * frac).toFixed(1)} ${circ.toFixed(1)}"/>
          <g transform="translate(${L.x + ex},${L.y + 37})"><rect x="-21" y="-11" width="42" height="20" rx="6" class="engine-hp-bg" style="stroke:${stoneInk[stoneKinds[eng.id]]}"/><text class="engine-hp" text-anchor="middle" y="4">${eng.hp}/${eng.maxHp}</text></g>`;
        } else {
          html += `<g transform="translate(${L.x + ex},${L.y + 4})" class="engine dead">
            <g transform="translate(0,2) scale(.42)">${claws}</g>
          </g>`;
        }
      }
      if (s.bots[id] > 0) {
        html += `<g transform="translate(${L.x - 50},${L.y + 36})" class="bots" filter="url(#fShadow)">
          <path d="M0 -15 L13 -7.5 L13 7.5 L0 15 L-13 7.5 L-13 -7.5Z" class="bot-hex"/>
          <rect x="-7" y="-5" width="14" height="7" rx="2" class="bot-eye"/>
          <g transform="translate(14,-12)"><circle r="10" class="count-bg"/><text class="count" text-anchor="middle" y="4">${s.bots[id]}</text></g>
        </g>`;
      }
      if (s.civilians[id] > 0) {
        html += `<g transform="translate(${L.x + 50},${L.y + 36})" class="civ" filter="url(#fShadow)">
          <circle cy="-8" r="5.5" class="civ-head"/><path d="M-8 9 Q-8 -2 0 -2 Q8 -2 8 9 Z" class="civ-body"/>
          <g transform="translate(13,-12)"><circle r="10" class="count-bg civ-count"/><text class="count" text-anchor="middle" y="4">${s.civilians[id]}</text></g>
        </g>`;
      }
      const gm = s.gambits.find((g) => g.loc === id);
      if (gm) {
        const face = h.revealGambits ? `<text class="gambit-name" text-anchor="middle" y="2">${esc(GAMBITS[gm.card].name.split(' ').map((w) => w[0]).join(''))}</text>` : `<text class="gambit-q" text-anchor="middle" y="7">?</text>`;
        html += `<g transform="translate(${L.x - 66},${L.y - 6}) rotate(-10)" class="gambit" filter="url(#fShadow)">
          <rect x="-14" y="-19" width="28" height="38" rx="4" class="gambit-card"/>
          <rect x="-10" y="-15" width="20" height="30" rx="2" class="gambit-inner"/>${face}</g>`;
      }
    }
    tokens.innerHTML = html;

    // movers
    const byLoc = new Map<LocId, HeroId[]>();
    for (const hero of s.heroes) {
      const arr = byLoc.get(hero.loc) ?? [];
      arr.push(hero.id);
      byLoc.set(hero.loc, arr);
    }
    for (const hero of s.heroes) {
      const def = HEROES[hero.id];
      const g = mover('h-' + hero.id, (g) => {
        g.classList.add('hero-token');
        g.innerHTML = `<g class="bob"><circle r="25" class="lvl-ring"/><circle cy="3.5" r="20" class="token-shadow"/><circle r="19" class="hero-disc" fill="${def.color}"/><circle r="19" class="hero-rim"/>
          <text class="hero-initials" text-anchor="middle" y="5.5">${def.initials}</text>
          <g class="lvl-badge" transform="translate(15,-15)"><circle r="8.5"/><text text-anchor="middle" y="3.8">2</text></g></g>`;
      });
      const list = byLoc.get(hero.loc)!;
      const [dx, dy] = heroSlot(list.indexOf(hero.id), list.length);
      const L = LOCATIONS[hero.loc];
      g.setAttribute('transform', `translate(${(L.x + dx).toFixed(1)},${(L.y + dy).toFixed(1)})`);
      g.classList.toggle('active', !!s.turn && s.turn.hero === hero.id);
      g.classList.toggle('acted', hero.acted && s.phase !== 'gameOver');
      g.classList.toggle('lv2', hero.level === 2);
      g.classList.toggle('lv3', hero.level === 3);
      const badge = g.querySelector('.lvl-badge text');
      if (badge) badge.textContent = String(hero.level);
    }
    // remove movers for heroes no longer in game (new game)
    for (const [key, g] of moverEls) {
      if (key.startsWith('h-') && !s.heroes.some((x) => 'h-' + x.id === key)) {
        g.remove();
        moverEls.delete(key);
      }
    }
    const dm = mover('doom', (g) => {
      g.classList.add('doom-token');
      g.innerHTML = `<circle r="38" class="field"/><path transform="translate(0,4)" d="M0 -26 L22.5 -13 L22.5 13 L0 26 L-22.5 13 L-22.5 -13Z" class="token-shadow"/><path d="M0 -26 L22.5 -13 L22.5 13 L0 26 L-22.5 13 L-22.5 -13Z" class="doom-hex"/>
        <path d="M0 -19 L16.5 -9.5 L16.5 9.5 L0 19 L-16.5 9.5 L-16.5 -9.5Z" class="doom-hex-inner"/>
        <text class="doom-text" text-anchor="middle" y="5">DOOM</text>`;
    });
    const DL = LOCATIONS[s.doom.loc];
    const hasEngine = s.engines.some((e) => e.loc === s.doom.loc);
    dm.setAttribute('transform', `translate(${DL.x + (hasEngine ? -20 : 0)},${DL.y + 2})`);
    dm.classList.toggle('unbound', s.doom.unbound);
  }

  function floatText(loc: LocId, text: string, cls: string) {
    const L = LOCATIONS[loc];
    const t = el('text', { x: L.x, y: L.y - 10, class: `float ${cls}`, 'text-anchor': 'middle' }, fx);
    t.textContent = text;
    setTimeout(() => t.remove(), 1400);
  }
  function pulse(loc: LocId, cls: string) {
    const L = LOCATIONS[loc];
    const c = el('circle', { cx: L.x, cy: L.y, r: R, class: `burst ${cls}` }, fx);
    setTimeout(() => c.remove(), 900);
  }
  return { svg, update, floatText, pulse };
}
