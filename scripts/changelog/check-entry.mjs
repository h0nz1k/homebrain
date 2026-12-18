import { parseChangelog } from './pr.mjs';

try {
  const entries = parseChangelog(process.env.PR_BODY ?? '');
  if (!entries.length) {
    throw new Error('Doplňte sekci „## Changelog“ a alespoň jeden řádek „- typ | modul | text.“');
  }
  console.log(`Changelog obsahuje ${entries.length} platných položek.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
