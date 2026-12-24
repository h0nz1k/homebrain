import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

/**
 * Guard for #273: ratings come only from `@homebrain/ui` (`Rating`, `RatingInput`). Fails when a
 * module source defines its own rating component or a filled rating-star SVG path again.
 * Button pictograms (a stroke `star` icon) and text glyphs in filter chips are not ratings.
 */
it('modules define no own rating component or rating star path', () => {
  const root = join(import.meta.dirname, '../../..');
  const files = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', 'modules/*/src/*'],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\n')
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  expect(files.length).toBeGreaterThan(0);
  // Components are PascalCase (`CardStars`, `RatingControl`); helpers like `evaluateRating` are not.
  const component =
    /(?:function|const)\s+((?=[A-Z])\w*?(?:Stars?|Rating)(?:Control|Input|Form|Strip|Field|Picker)?)\s*[=(<]/g;
  // A filled star outline from its top point (12, 2.x) to the right shoulder, as the wine and
  // coffee copies drew it (weather sparkles and sun rays do not match).
  const starPath = /['"`]M\s?12[ ,]2\.\d+\s?l\s?2\.\d/;
  const offenders: string[] = [];
  for (const file of files) {
    const source = readFileSync(join(root, file), 'utf8');
    for (const [, name] of source.matchAll(component)) offenders.push(`${file}: ${name}`);
    if (starPath.test(source)) offenders.push(`${file}: star path`);
  }
  expect(offenders).toEqual([]);
});
