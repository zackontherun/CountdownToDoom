import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The front door shares a page with Party and Classic. Its styles must never reach them.
it('keeps the front door’s styles to itself', () => {
  const css = readFileSync('src/ui/door.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const selectors = [...css.matchAll(/([^{}]+)\{/g)]
    .map((m) => m[1].trim())
    .filter((s) => !s.startsWith('@'))
    .flatMap((s) => s.split(/,(?![^(]*\))/).map((one) => one.trim()));
  expect(selectors.length).toBeGreaterThan(80);
  expect(selectors.filter((s) => !/^(\.door[\s.:[-]|\.door$|#hello|\.at-door)/.test(s))).toEqual([]);
});
