import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Classic, Party and the front door share one page, so a careless class name in one restyles another.
const rules = (file: string) =>
  [
    ...readFileSync(`src/ui/${file}.css`, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
      .matchAll(/([^{}]+)\{/g),
  ]
    .map((m) => m[1].trim())
    .filter((s) => !s.startsWith('@'))
    .flatMap((s) => s.split(/,(?![^(]*\))/).map((one) => one.trim()));
/** Every class name written in a screen's templates. */
const written = (...files: string[]) =>
  new Set(
    files.flatMap((f) =>
      [...readFileSync(`src/ui/${f}.ts`, 'utf8').matchAll(/class="([^"]*)"|className = [`']([^`']*)[`']/g)].flatMap(
        (m) => (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, ' ').match(/[A-Za-z][\w-]*/g) ?? [],
      ),
    ),
  );
/** The rules in a stylesheet that would reach a screen using these classes. */
function reach(file: string, used: Set<string>, shared: string[]) {
  return rules(file).filter((s) => {
    const names = s.split(/[\s>+~]+/)[0].match(/\.[\w-]+/g)?.map((x) => x.slice(1));
    return names && !shared.includes(names[0]) && names.every((x) => used.has(x));
  });
}

it('keeps the front door’s styles to itself', () => {
  const all = rules('door');
  expect(all.length).toBeGreaterThan(80);
  expect(all.filter((s) => !/^(\.door[\s.:[-]|\.door$|#hello|\.at-door)/.test(s))).toEqual([]);
});
it('keeps Party’s styles out of Classic', () => {
  expect(rules('battle').length).toBeGreaterThan(400);
  expect(reach('battle', written('main', 'board'), ['modal'])).toEqual([]);
});
it('keeps Classic’s styles out of Party', () => {
  // These are shared on purpose: the pop-up menu looks the same everywhere.
  const shared = ['btn', 'menu-list', 'rules', 'modal'];
  const party = written('views', 'party', 'room-view', 'arena');
  for (const file of ['styles', 'cinema']) expect(reach(file, party, shared)).toEqual([]);
});
