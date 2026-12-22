import { describe, expect, it } from 'vitest';
import { advance, gap, mult, newRun, rank, ranks, SECONDS, tap, ULTIMATE, type Run } from '../src/core/minute';

/** Wait until the hand is on the light, then tap. */
function strike(r: Run, off = 0) {
  for (let i = 0; i < 4000; i++) {
    if (gap(r.hand, r.light) * r.dir <= off && gap(r.hand, r.light) * r.dir > off - 0.03) return tap(r);
    const b = advance(r, 1 / 500);
    if (b) return b;
    if (r.state === 'last') return null;
  }
  throw Error('never reached the light');
}

describe('the one-minute fight', () => {
  it('waits for the first hit before the clock starts, and forgives practice taps', () => {
    const r = newRun(1);
    for (let i = 0; i < 300; i++) advance(r, 0.05);
    expect(r.state).toBe('ready');
    expect(r.left).toBe(SECONDS);
    r.hand = 0.5;
    expect(tap(r)!.grade).toBe('miss');
    expect(r.misses).toBe(0);
    expect(strike(r)!.grade).toBe('perfect');
    expect(r.state).toBe('run');
  });
  it('turns the hand round, raises the multiplier every four hits and fires an ultimate every ten', () => {
    const r = newRun(2);
    const seen = [];
    for (let i = 1; i <= 20; i++) {
      const dir = r.dir;
      const b = strike(r)!;
      expect(r.dir).toBe(-dir);
      seen.push(b.mult);
      expect(b.up).toBe(i === 4 || i === 8 || i === 12 || i === 16);
      expect(b.ultimate).toBe(i % ULTIMATE === 0);
    }
    expect(seen).toEqual([1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 5]);
    expect(r.combo).toBe(20);
  });
  it('ends the run on a bad tap and takes a second, or when the light goes by', () => {
    const r = newRun(3);
    for (let i = 0; i < 6; i++) strike(r);
    const left = r.left;
    r.hand = r.light + 0.5;
    const b = tap(r)!;
    expect(b).toMatchObject({ grade: 'miss', gain: 0, broke: 6 });
    expect(r.left).toBeCloseTo(left - 1);
    expect(mult(r)).toBe(1);
    strike(r);
    let passed = null;
    while (!passed) passed = advance(r, 1 / 120);
    expect(passed.grade).toBe('pass');
    expect(r.combo).toBe(0);
  });
  it('never puts the next light closer than a person can react to', () => {
    for (let seed = 1; seed < 40; seed++) {
      const r = newRun(seed);
      for (let i = 0; i < 50 && r.state !== 'last'; i++) {
        strike(r);
        const seconds = Math.abs(gap(r.hand, r.light)) / r.speed;
        // at full speed a light can sit just past the far side
        if (Math.abs(gap(r.hand, r.light)) < 0.38) expect(seconds).toBeGreaterThan(0.3);
      }
    }
  });
  it('finishes on one timed hit, scored by how close it was', () => {
    const last = (ring: number) => {
      const r = newRun(4);
      strike(r);
      while (r.state === 'run') advance(r, 0.05);
      expect(r.state).toBe('last');
      while (r.ring > ring) advance(r, 0.001);
      return tap(r)!.gain;
    };
    expect(last(1)).toBe(3000);
    expect(last(1.1)).toBeLessThan(3000);
    expect(last(1.1)).toBeGreaterThan(last(1.2));
    expect(last(1.5)).toBe(0);
    const r = newRun(5);
    strike(r);
    while (r.state !== 'done') advance(r, 0.02);
    expect(r.final).toBe(0);
    expect(tap(r)).toBeNull();
  });
  it('corrects for when the finger landed', () => {
    const r = newRun(6);
    strike(r);
    const late = 0.08; // seen a little after the thumb came down
    while (gap(r.hand, r.light) * r.dir > -r.speed * late) if (advance(r, 1 / 500)) throw Error('went by');
    const copy = structuredClone(r);
    expect(tap(copy)!.grade).toBe('hit');
    expect(tap(r, -late)!.grade).toBe('perfect');
  });
  it('gives every score a title, in order', () => {
    expect(ranks.map(([from]) => from)).toEqual([...ranks.map(([from]) => from)].sort((a, b) => a - b));
    expect(rank(0)[1]).toBe('Doom’s intern');
    expect(rank(1e6)).toBe(ranks[ranks.length - 1]);
  });
});
