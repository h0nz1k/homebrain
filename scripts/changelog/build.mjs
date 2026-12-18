import { readFileSync } from 'node:fs';
import { buildChangelog, dataPath, manifestPath, markdownPath, readJson } from './files.mjs';
import { validate } from './model.mjs';
import { renderChangelog } from './render.mjs';

const [mode] = process.argv.slice(2);
const data = readJson(dataPath);
if (mode === '--check') {
  validate(data, readJson(manifestPath).version ?? null);
  if (readFileSync(markdownPath, 'utf8') !== renderChangelog(data)) {
    throw new Error('CHANGELOG.md není aktuální. Spusťte pnpm changelog:build.');
  }
} else {
  validate(data);
  buildChangelog(data, { panelOnly: mode === '--panel' });
}
