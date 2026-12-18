/** Reconstruct the legacy release history from local tags and verifiable public PR metadata. */
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { buildChangelog, dataPath, manifestPath, readJson, writeData } from './files.mjs';
import { git, githubApi, rangePullRequests } from './history.mjs';
import { normalize, resolveModule, validate } from './model.mjs';
import { issueNumbers } from './pr.mjs';

const { values } = parseArgs({
  options: { cache: { type: 'string' }, ref: { type: 'string', default: 'origin/main' } },
});

function pages(endpoint, file) {
  return values.cache ? readJson(join(values.cache, file)).flat() : githubApi(endpoint, true);
}

const remoteTags = new Map(
  pages('git/matching-refs/tags/v0.1.0-rc.', 'tags.json').map(({ ref, object }) => [
    ref.replace('refs/tags/', ''),
    object.sha,
  ]),
);
const published = new Map(
  pages('releases?per_page=100', 'releases.json').map((release) => [release.tag_name, release]),
);
const publicPRs = new Map(
  pages('pulls?state=closed&per_page=100', 'pulls.json').map((pr) => [pr.number, pr]),
);
const filesByPR = new Map();

function pullFiles(pr) {
  if (!filesByPR.has(pr)) {
    filesByPR.set(pr, pages(`pulls/${pr}/files?per_page=100`, `pr-${pr}.json`));
  }
  return filesByPR.get(pr);
}

const aliases = new Map(
  Object.entries({
    cooking: 'recipes',
    friteza: 'recipes',
    'komunikacni centrum': 'communication',
    'hlidani anomalii': 'anomaly',
    skola: 'family',
    roles: 'general',
    ui: 'general',
    ha: 'general',
    deps: 'general',
    'deps-dev': 'general',
    shell: 'general',
  }),
);

function typeFor(details, title, files) {
  const name = normalize(title);
  if (
    details.user?.login === 'dependabot[bot]' ||
    /^(?:build\(deps|chore\b|ci\b|refaktor\b|refactor\b|verze\b|testovaci data\b)/.test(name) ||
    details.labels.some(({ name }) => ['dependencies', 'bez-changelogu'].includes(name)) ||
    name.startsWith('fix(deps') ||
    (files.length && files.every(({ filename }) => /^(?:\.github|scripts)\//.test(filename)))
  )
    return 'internal';
  if (/^fix(?:\(|:)|\b(?:oprava|opravit|opravuje)\b/.test(name)) return 'fixed';
  if (/^feat(?:\(|:)|\b(?:novy|nova|nove|pridat)\b/.test(name)) return 'new';
  return 'improved';
}

const modulePrefix =
  /^(?:(?:feat|fix|refactor|chore|build)\(([^)]+)\)|([^:(–—]+?)(?:\s*\([^)]+\))?)\s*(?::|[–—])/iu;

function moduleFor(title, files) {
  const prefix = modulePrefix.exec(title);
  const scope = (prefix?.[1] ?? prefix?.[2])?.trim();
  if (scope) {
    const module = resolveModule(scope) ?? aliases.get(normalize(scope));
    if (module) return module;
  }
  const modules = new Set(
    files.flatMap(({ filename }) => {
      const match =
        /^(?:modules\/|custom_components\/homebrain\/|apps\/panel\/src\/)([a-z]+)(?:\/|\.py$)/.exec(
          filename,
        );
      const module = match && (resolveModule(match[1]) ?? aliases.get(match[1]));
      return module && module !== 'general' ? [module] : [];
    }),
  );
  return modules.size === 1 ? [...modules][0] : 'general';
}

function sentence(text) {
  const clean = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '');
  return clean ? `${clean[0].toLocaleUpperCase('cs-CZ')}${clean.slice(1)}.` : '';
}

function textFor(title, type, details) {
  if (type === 'internal' && details.user?.login === 'dependabot[bot]') {
    return 'Aktualizace závislosti.';
  }
  if (type === 'internal' && /^(?:chore\(release\)|verze\b)/i.test(title)) {
    return 'Příprava distribučního balíčku.';
  }
  return sentence(
    title
      .replace(/\([^()]*(?:refs?|closes?|fixes?)\s+#\d+[^()]*\)/gi, '')
      .replace(/\s*\(#[^()]*\)/g, '')
      .replace(modulePrefix, ''),
  );
}

function summaryFor(body = '') {
  return body
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter((part) => /[áčďéěíňóřšťúůýž]/iu.test(part))
    .filter(
      (part) =>
        !/(^\s*(?:[#*>-]|\d+\.)|^obsahuje|https?:|@|\b(?:testy|skóre|review|refs|PR\s+#|CI)\b|[\w]+\.[\w]+_[\w]+|\b\d+\.\d+\.\d+\.\d+\b)/imu.test(
          part,
        ),
    )
    .map((part) => part.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`_]/g, ''))
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .find((part) => part.length <= 640);
}

const old = readJson(dataPath);
const oldByVersion = new Map(old.releases.map((release) => [release.version, release]));

function entriesFor(pulls, previousEntries) {
  const curated = new Map();
  for (const entry of previousEntries ?? []) {
    const existing = curated.get(entry.pr) ?? [];
    existing.push(entry);
    curated.set(entry.pr, existing);
  }
  return pulls.flatMap(({ pr, messages }) => {
    const details = publicPRs.get(pr);
    if (!details?.merged_at) {
      throw new Error(
        `Pro PR #${pr} chybí veřejná metadata. Ověřte původ commitu nebo zdrojový ref.`,
      );
    }
    const files = pullFiles(pr);
    if (curated.has(pr)) return curated.get(pr);
    const title = details.title;
    const type = typeFor(details, title, files);
    return [
      {
        type,
        module: moduleFor(title, files),
        text: textFor(title, type, details),
        pr,
        issues: issueNumbers(details.body, ...messages),
      },
    ];
  });
}

const tags = git(['tag', '--list', '--sort=version:refname', 'v0.1.0-rc.*'])
  .split('\n')
  .filter(Boolean);
const released = new Set();
const releases = tags.map((tag, index) => {
  const version = tag.slice(1);
  const previous = oldByVersion.get(version);
  const date = git(['for-each-ref', '--format=%(creatordate:iso-strict)', `refs/tags/${tag}`]);
  const pulls = rangePullRequests(tags[index - 1], tag);
  const remoteSha = remoteTags.get(tag);
  if (remoteSha && git(['rev-parse', `refs/tags/${tag}`]) !== remoteSha) {
    throw new Error(`Místní tag ${tag} se liší od veřejného tagu.`);
  }
  // Old local tags predate the public repository. Their PR numbers collide with public PRs.
  const entries = remoteSha ? entriesFor(pulls, previous?.entries) : [];
  for (const { pr } of entries) released.add(pr);
  const summary = previous ? previous.summary : summaryFor(published.get(tag)?.body);
  return {
    version,
    tag,
    date: new Date(date).toISOString().slice(0, 10),
    prerelease: true,
    ...(summary ? { summary } : {}),
    entries,
  };
});

const unreleased = rangePullRequests(null, values.ref).filter(({ pr }) => !released.has(pr));
const data = { releases, unreleased: { entries: entriesFor(unreleased, old.unreleased.entries) } };
const manifest = { ...readJson(manifestPath), version: releases.at(-1)?.version };
validate(data, manifest.version);
await writeData(dataPath, data);
await writeData(manifestPath, manifest);
buildChangelog(data);
console.log(
  `${releases.length} tagů, ${remoteTags.size} veřejných, ${unreleased.length} nevydaných PR.`,
);
