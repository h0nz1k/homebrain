import { parseArgs } from 'node:util';
import { buildChangelog, dataPath, manifestPath, readJson, writeData } from './files.mjs';
import { githubApi, rangePullRequests } from './history.mjs';
import { compareVersions, isCalver, validate } from './model.mjs';
import { issueNumbers, parseChangelog } from './pr.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string' },
    to: { type: 'string', default: 'HEAD' },
    offline: { type: 'boolean' },
    entries: { type: 'string' },
    summary: { type: 'string' },
  },
});
const [version] = positionals;
if (positionals.length !== 1 || !isCalver(version) || (values.entries && !values.offline)) {
  throw new Error(
    'Použití: pnpm changelog:release <YYYY.M.N[-rc.N]> [--from <tag>] [--to <ref>] [--summary <text>] [--offline [--entries <soubor.json>]]',
  );
}
const data = readJson(dataPath);
const manifest = readJson(manifestPath);
validate(data, manifest.version ?? null);
const latest = data.releases.at(-1);
if (compareVersions(version, latest.version) <= 0) {
  throw new Error(`Nová verze musí následovat po ${latest.version}.`);
}
const pulled = rangePullRequests(values.from ?? latest.tag, values.to);
const previouslyReleased = new Set(
  data.releases.flatMap((release) => release.entries.map((entry) => entry.pr)),
);
const manual = values.entries ? readJson(values.entries) : [];
const selected = new Set(pulled.map(({ pr }) => pr));
if (
  !Array.isArray(manual) ||
  manual.some((entry) => !entry || !selected.has(entry.pr) || previouslyReleased.has(entry.pr))
) {
  throw new Error('Ruční položky musí být pole záznamů pro dosud nevydaná PR ve zvoleném rozsahu.');
}

const entries = [];
for (const { pr, messages } of pulled) {
  if (previouslyReleased.has(pr)) continue;
  const details = values.offline ? null : githubApi(`pulls/${pr}`);
  const issues = issueNumbers(details?.body, ...messages);
  const local = manual.filter((entry) => entry.pr === pr);
  const unreleased = data.unreleased.entries.filter((entry) => entry.pr === pr);
  if (local.length || unreleased.length) {
    entries.push(
      ...(local.length ? local : unreleased).map((entry) => ({
        ...entry,
        issues: [...new Set([...(entry.issues ?? []), ...issues])].sort((a, b) => a - b),
      })),
    );
  } else if (details?.user?.login === 'dependabot[bot]') {
    entries.push({
      type: 'internal',
      module: 'general',
      text: 'Aktualizace závislosti.',
      pr,
      issues,
    });
  } else if (!details?.labels.some((label) => label.name === 'bez-changelogu')) {
    const rows = parseChangelog(details?.body ?? '');
    if (!rows.length) {
      throw new Error(
        `PR #${pr} nemá záznam v changelogu. Doplňte ho do Nevydáno nebo použijte --offline --entries.`,
      );
    }
    entries.push(...rows.map((entry) => ({ ...entry, pr, issues })));
  }
}

data.unreleased.entries = data.unreleased.entries.filter((entry) => !selected.has(entry.pr));
data.releases.push({
  version,
  tag: `v${version}`,
  date: new Date().toISOString().slice(0, 10),
  prerelease: version.includes('-'),
  ...(values.summary ? { summary: values.summary } : {}),
  entries,
});
manifest.version = version;
validate(data, manifest.version);
await writeData(dataPath, data);
await writeData(manifestPath, manifest);
buildChangelog(data);
console.log(`Připraveno ${version}: ${entries.length} změn.`);
