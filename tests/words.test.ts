import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { aiChooseAction } from '../src/core/ai';
import { GAMBITS, HEROES, LOCATIONS, ORDERS } from '../src/core/data';
import { allLines } from '../src/core/doom';
import { applyAction, createGame } from '../src/core/engine';
import { events } from '../src/core/events';
import { lessons } from '../src/core/guidance';
import { engineKinds, moods, plans, questText, timelines } from '../src/core/world';

// The code still says engine, gambit and sabotage. Players never should: nobody could tell what an
// engine had to do with anything, so the story is three stolen stones.
const jargon = /\b(engines?|gambits?|sabotag\w*|thwart\w*|force field|unbound|command track)\b/i;
/** Every string a player could read, wherever it sits in a table. */
const said = (x: unknown): string[] =>
  typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => (k === 'id' || k === 'kind' ? [] : said(v))) : [];

it('tells players about stones, never about the code’s own names for things', () => {
  const quests = Object.values(questText).map((q) => q(3, 'Time Stone'));
  const words = lessons.map((l) => [l.title, l.text]);
  for (const line of said([HEROES, ORDERS, GAMBITS, LOCATIONS, allLines, events, engineKinds, moods, plans, timelines, quests, words]))
    expect(line).not.toMatch(jargon);
});
it('says the same on every screen', () => {
  for (const file of ['views', 'party', 'main', 'board', 'door', 'phones', 'room-view', 'presentation']) {
    // what's left once code inside ${…}, attributes and comments are gone is what's on screen
    let page = readFileSync(`src/ui/${file}.ts`, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    for (let old = ''; old !== page; ) (old = page), (page = page.replace(/\$\{[^{}]*\}/g, ''));
    for (const [, text] of page.matchAll(/>([^<>`{};=]{3,})</g)) expect(text, file).not.toMatch(jargon);
  }
});
it('keeps Classic’s log to the same story', () => {
  const s = createGame({
    seed: 11,
    heroes: ['cap', 'iron', 'thor', 'widow'],
    seats: { doom: 'ai', heroes: { cap: 'ai', iron: 'ai', thor: 'ai', widow: 'ai' } },
  });
  const seen = new Set<string>();
  for (let i = 0; i < 2000 && s.phase !== 'gameOver'; i++) {
    applyAction(s, aiChooseAction(s));
    s.log.forEach((l) => seen.add(l.text));
  }
  expect(s.phase).toBe('gameOver');
  for (const line of seen) expect(line).not.toMatch(jargon);
  expect([...seen].join()).toMatch(/The heroes take the (Time|Power|Reality) Stone!/);
});
