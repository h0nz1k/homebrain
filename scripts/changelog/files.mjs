import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { moduleLabels, typeLabels } from './model.mjs';
import { renderChangelog } from './render.mjs';

const root = new URL('../../', import.meta.url);
export const dataPath = new URL('changelog/releases.json', root);
export const manifestPath = new URL('custom_components/homebrain/manifest.json', root);
export const markdownPath = new URL('CHANGELOG.md', root);
const publicDir = new URL('apps/panel/public/', root);

/** Read JSON from the repository or a caller-provided fixture. */
export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Write editable source JSON with the repository's standard JSON formatting. */
export async function writeData(path, data) {
  const { format } = await import('prettier');
  writeFileSync(
    path,
    await format(JSON.stringify(data), { parser: 'json', printWidth: 100, singleQuote: true }),
  );
}

/** Materialize the committed Markdown and the static, separately loaded panel asset. */
export function buildChangelog(data, { panelOnly = false } = {}) {
  if (!panelOnly) writeFileSync(markdownPath, renderChangelog(data));
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(
    new URL('changelog.json', publicDir),
    JSON.stringify({ ...data, moduleLabels, typeLabels }),
  );
}
