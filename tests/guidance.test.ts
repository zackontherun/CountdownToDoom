import { describe, expect, it } from 'vitest';
import { focus, hint, lessons } from '../src/core/guidance';
import { HERO_IDS } from '../src/core/data';
import { allLines, greetings, speak, type Cue } from '../src/core/doom';
import { allowed, createParty, play, totalOf, type Beat } from '../src/core/party';
import { pilot, skills } from '../src/core/pilot';
import { randInt, seedRng } from '../src/core/rng';
import { afterCredits, allTales, awards, earned, ending, feats } from '../src/core/story';
import { moods, timelineIds } from '../src/core/world';

describe('the five-tap practice', () => {
  it('shows what it says it will, with real rules', () => {
    expect(lessons).toHaveLength(5);
    const run = lessons.map((l) => {
      const s = l.make();
      expect(allowed(s, l.step), l.title).toBe(true);
      expect(l.text.length, l.title).toBeLessThan(150);
      return { before: JSON.stringify(s), beats: play(s, l.step), s };
    });
    const kinds = run.map((r) => r.beats.map((b: Beat) => b.kind));
    expect(kinds[0]).toEqual(['roll']);
    expect(totalOf(run[0].s.roll!)).toBe(3); // "Three hits won't break it"
    expect(run[1].before).toBe(JSON.stringify(run[0].s)); // the second tap follows on from the first
    expect(kinds[1]).toContain('engine');
    expect(kinds[2].slice(0, 2)).toEqual(['block', 'doom']);
    expect(kinds[3]).toEqual(['chosen']);
    expect(run[4].s.winner).toBe('heroes');
    // it ends well however badly they time it
    for (const grade of [0, 1, 2]) {
      const s = lessons[4].make();
      play(s, { do: 'join', by: 0, grade });
      expect(s.winner).toBe('heroes');
    }
    // and it's the same for everyone
    expect(JSON.stringify(lessons[0].make())).toBe(run[0].before);
  });
});

describe('hints', () => {
  it('are always legal and always come with a reason', () => {
    for (let g = 0; g < 60; g++) {
      const n = 2 + (g % 5);
      const s = createParty(HERO_IDS.slice(6 - n).map((id) => ({ id, name: '' })), g, { level: 'casual' });
      const dice = seedRng(g);
      while (s.phase !== 'end') {
        if (!s.roll && !s.event && !s.together) {
          const h = hint(s);
          expect(allowed(s, h.step), JSON.stringify(h)).toBe(true);
          expect(h.why).toMatch(/^[A-Z].{8,90}\.$/);
        }
        play(s, pilot(s, skills.fresh, dice));
      }
    }
  });
  it('stick with the engine you picked while it’s standing', () => {
    const s = createParty([{ id: 'cap', name: '' }, { id: 'iron', name: '' }], 3);
    s.engines[1].hp = 2;
    expect(focus(s)).toBe(1);
    expect(focus(s, 2)).toBe(2);
    s.engines[2].hp = 0;
    expect(focus(s, 2)).toBe(1);
  });
});

describe('the story', () => {
  const finished = Array.from({ length: 260 }, (_, g) => {
    const dice = seedRng(g + 5);
    const n = 2 + (g % 5);
    const s = createParty(
      HERO_IDS.slice(g % (7 - n), (g % (7 - n)) + n).map((id, i) => ({ id, name: `N${i}` })),
      g * 3 + 1,
      { level: (['casual', 'standard', 'legendary'] as const)[g % 3], timeline: timelineIds[randInt(dice, 8)], festive: g % 3 > 0 },
    );
    while (s.phase !== 'end') play(s, pilot(s, g % 4 ? skills.friends : skills.fresh, dice));
    return s;
  });
  it('gives every player one award with their own numbers, and never the same one twice', () => {
    const seen = new Set<string>();
    for (const s of finished) {
      const list = awards(s);
      expect(list.map((a) => a.who).sort()).toEqual(s.players.map((_, i) => i));
      expect(new Set(list.map((a) => a.title)).size).toBe(list.length);
      expect(list[0].title).toBe('Team MVP');
      list.forEach((a) => {
        seen.add(a.title);
        expect(a.text).not.toMatch(/undefined|NaN|\b1 times/);
      });
    }
    for (const title of ['Doom’s intern', 'Saved Christmas', 'Main character syndrome', 'All that for one damage', 'The real Avenger'])
      expect(seen, title).toContain(title);
  });
  it('ends in many different ways', () => {
    expect(new Set(finished.map((s) => ending(s).id)).size).toBeGreaterThan(8);
    expect(new Set(finished.map((s) => afterCredits(s).title)).size).toBeGreaterThan(12);
    finished.forEach((s) => {
      expect(ending(s).text).not.toMatch(/undefined|NaN/);
      expect(afterCredits(s)).toEqual(afterCredits(structuredClone(s))); // the same on every phone
      expect(earned(s).every((id) => feats.some((f) => f.id === id))).toBe(true);
    });
    expect(allTales.length).toBeGreaterThan(15);
  });
  it('gives Doom something to say without repeating himself straight away', () => {
    for (const cue of Object.keys(allLines) as Cue[])
      for (const seed of [1, 99, 123456789]) {
        const first = speak(cue, seed, 0);
        expect(first.length).toBeLessThan(80);
        if (allLines[cue].length > 1) expect(speak(cue, seed, 1)).not.toBe(first);
      }
    expect(Object.keys(greetings).sort()).toEqual(Object.keys(moods).sort());
  });
});
