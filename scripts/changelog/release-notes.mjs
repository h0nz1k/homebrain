import { dataPath, readJson } from './files.mjs';
import { validate } from './model.mjs';
import { renderNotes } from './render.mjs';

const tag = process.argv[2];
if (!tag) throw new Error('Použití: node scripts/changelog/release-notes.mjs <tag>');
const data = readJson(dataPath);
validate(data);
const release = data.releases.find((item) => item.tag === tag);
if (!release) process.exitCode = 3;
else process.stdout.write(`${renderNotes(release, 2)}\n`);
