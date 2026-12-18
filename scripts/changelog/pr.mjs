import { normalize, resolveModule, typeLabels } from './model.mjs';

const types = new Map(Object.entries(typeLabels).map(([id, label]) => [normalize(label), id]));

/** Find linked GitHub issues in descriptions and commit messages. */
export function issueNumbers(...messages) {
  return [
    ...new Set(
      messages.flatMap((message) =>
        [
          ...(message ?? '').matchAll(
            /\b(?:refs?|closes?|fix(?:e[sd])?|resolves?)\s+((?:#\d+(?:(?:\s*[,;]\s*|\s+a\s+|\s+and\s+|\s+(?=#)))?)+)/gi,
          ),
        ].flatMap((match) => [...match[1].matchAll(/#(\d+)/g)].map((issue) => Number(issue[1]))),
      ),
    ),
  ].sort((a, b) => a - b);
}

/** Parse the PR's top-level changelog section and report malformed rows to its author. */
export function parseChangelog(body = '') {
  const lines = body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const start = lines.findIndex((line) => /^ {0,3}##\s+changelog\s*$/i.test(line));
  if (start === -1) return [];
  const entries = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {0,3}#{1,2}\s/.test(line)) break;
    if (!line.trim()) continue;
    const match = /^\s*-\s*([^|]+)\|([^|]+)\|([^|]+)$/.exec(line);
    if (!match) throw new Error('Zápis musí mít tvar „- typ | modul | text.“');
    const type = types.get(normalize(match[1]));
    const module = resolveModule(match[2]);
    const text = match[3].trim();
    if (!type || !module || !/^\p{Lu}[^\r\n]*[.!?]$/u.test(text)) {
      throw new Error(
        'Použijte známý typ a modul a českou větu s velkým písmenem a koncovým znaménkem.',
      );
    }
    entries.push({ type, module, text });
  }
  return entries;
}
