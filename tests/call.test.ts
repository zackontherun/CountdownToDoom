import { describe, expect, it } from 'vitest';
import { board, MAX_MARKS, readCall, sign, tidy, writeCall, type Call } from '../src/core/call';
import { message, opening } from '../src/core/words';

const parse = (link: string) => {
  const [folder, hash] = link.split('/#');
  return readCall('#' + hash, folder);
};
const zach = { name: 'Zach', score: 9120, hero: 'iron' as const };

describe('call-up links', () => {
  it('carry the names, the score, the hero and the plan', () => {
    const call: Call = { to: 'Marcus', marks: [zach], when: 'Christmas night, 8 pm', hero: 'thor' };
    const link = writeCall(call);
    expect(link).toBe('thor/#Marcus/Zach.9120.iron/@Christmas%20night%2C%208%20pm');
    expect(parse(link)).toEqual(call);
    expect(parse(writeCall({ ...call, hero: undefined, to: '' }))).toEqual({ to: '', marks: [zach], when: call.when });
  });
  it('survive awkward names', () => {
    for (const name of ['Mr. T', 'O’Neil/2', '小明', 'Zoë #1', '100%', '👨‍👩‍👧 Tan', "it's (me)!", 'a.b.c']) {
      const link = writeCall({ to: name, marks: [{ ...zach, name }], when: '', hero: 'cap' });
      expect(link).not.toMatch(/[\s<>'"()!*]/);
      const back = parse(link)!;
      expect(back.to).toBe(tidy(name));
      expect(back.marks).toEqual([{ ...zach, name: tidy(name) }]);
    }
  });
  it('ignore room links, junk and anything tampered with', () => {
    for (const hash of ['', '#', '#join=ABC234', '#Marcus', '#Marcus/Zach.9120', '#a/Zach.99999999.iron', '#a/Zach.12.loki', '#%E0%A4%A/Zach.1.cap', '#' + 'x'.repeat(2000)])
      expect(readCall(hash)).toBeNull();
    expect(readCall('#a/Zach.12.iron', 'loki')!.hero).toBeUndefined();
    expect(readCall('#%3Cb%3EBob/Zach.12.iron')!.to).toBe('b Bob');
  });
  it('keep a running board: newest sender first, everyone’s best score, six names at most', () => {
    const marcus = { name: 'Marcus', score: 12000, hero: 'thor' as const };
    let marks = sign([zach], marcus);
    expect(marks).toEqual([marcus, zach]);
    marks = sign(marks, { ...zach, score: 8000 });
    expect(marks).toEqual([zach, marcus]);
    marks = sign(marks, { name: 'zach', score: 15000, hero: 'hulk' });
    expect(marks[0]).toEqual({ name: 'zach', score: 15000, hero: 'hulk' });
    expect(marks).toHaveLength(2);
    for (let i = 0; i < 9; i++) marks = sign(marks, { name: `P${i}`, score: i * 100, hero: 'cap' });
    expect(marks).toHaveLength(MAX_MARKS);
    expect(board(marks).map((m) => m.score)).toEqual([800, 700, 600, 500, 400, 300]);
    expect(writeCall({ to: '', marks, when: 'x'.repeat(80) }).length).toBeLessThan(400);
  });
  it('keep names short without cutting an emoji in half', () => {
    expect(tidy('  a \n b  ')).toBe('a b');
    expect(tidy('😀'.repeat(20))).toBe('😀'.repeat(16));
    expect(() => writeCall({ to: '😀'.repeat(20), marks: [zach], when: '' })).not.toThrow();
  });
});

describe('what lands in the chat', () => {
  const base = { me: 'Marcus', hero: 'thor' as const, score: 12340, to: 'Zach', when: '', coming: '' as const };
  it('answers the score it was sent', () => {
    expect(message({ ...base, rival: zach })).toBe('12,340 as Thor. That beats your 9,120, Zach. Your move.');
    expect(message({ ...base, score: 8050, rival: zach })).toBe('8,050 as Thor. You win this one, Zach. I want a rematch.');
    expect(message({ ...base, score: 9120, rival: zach })).toContain('Exactly the same as you, Zach');
    expect(message({ ...base, rival: { ...zach, score: 0 } })).toBe('12,340 as Thor. Your turn, Zach.');
  });
  it('answers the invitation only when they chose to', () => {
    const when = 'Friday, 8 pm';
    expect(message({ ...base, rival: zach, when })).not.toContain('Friday');
    expect(message({ ...base, rival: zach, when, coming: 'in' })).toMatch(/And I’m in for Friday, 8 pm\.$/);
    expect(message({ ...base, rival: zach, when, coming: 'out' })).toMatch(/I can’t make Friday, 8 pm though, sorry\.$/);
  });
  it('reads like a text, with or without a name, a hero or a score', () => {
    const mine = { ...base, me: 'Zach', hero: 'iron' as const, score: 9120, to: 'Marcus' };
    expect(message({ ...mine, asHero: 'thor' })).toBe('Marcus, you’re Thor. 60 seconds against Doom. I got 9,120. Bet you can’t.');
    expect(message({ ...mine, score: 0 })).toBe('Marcus. Doom’s here and I need you for 60 seconds. Go.');
    expect(message({ ...mine, to: '', when: 'Friday' })).toBe('60 seconds against Doom. I got 9,120. Who can beat it? Team fight: Friday. You in?');
  });
  it('gives Doom something to say in every case', () => {
    const call: Call = { to: 'Marcus', marks: [zach], when: '' };
    for (let seed = 0; seed < 12; seed++) {
      const cases: [Call | null, string, number][] = [
        [null, '', 0],
        [call, '', 0],
        [call, 'Marcus', 500],
        [call, 'Marcus', 50000],
        [{ ...call, to: '' }, '', 0],
        [{ ...call, to: '', marks: [{ ...zach, score: 0 }] }, '', 0],
      ];
      for (const [c, me, best] of cases) {
        const [a, b] = opening(c, me, best, seed);
        expect(a.length).toBeGreaterThan(5);
        expect(b.length).toBeLessThan(60);
        expect(a + b).not.toMatch(/undefined|NaN/);
      }
    }
    expect(opening(call, 'Marcus', 500, 0).join(' ')).toContain('9,120');
  });
});
