import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { git, rangePullRequests } from './history.mjs';
import {
  compareVersions,
  isCalver,
  moduleLabels,
  nextCalver,
  resolveModule,
  validate,
} from './model.mjs';
import { issueNumbers, parseChangelog } from './pr.mjs';
import { renderChangelog } from './render.mjs';

const entry = {
  type: 'fixed',
  module: 'weather',
  text: 'Oprava předpovědi.',
  pr: 235,
  issues: [234],
};
const data = {
  releases: [
    {
      version: '0.1.0-rc.96',
      tag: 'v0.1.0-rc.96',
      date: '2026-12-17',
      prerelease: true,
      entries: [],
    },
    {
      version: '2026.12.0',
      tag: 'v2026.12.0',
      date: '2026-12-18',
      prerelease: false,
      summary: 'Nová předpověď.',
      entries: [entry, { ...entry, pr: 236, type: 'internal' }],
    },
  ],
  unreleased: { entries: [{ ...entry, pr: 237, type: 'new' }] },
};

test('parses Czech rows, comments and issue references', () => {
  const body = [
    'Closes #234, #228 a #225',
    '## Changelog',
    '<!-- Pokyny -->',
    '- nové | víno | Nové ovládání chladničky.',
    '- interní | general | Úprava sestavení.',
    '### Poznámky',
    '## Kontrola',
    '- [x] Hotovo',
  ];
  assert.throws(() => parseChangelog(body.join('\n')), /Zápis/);
  body.splice(5, 1);
  assert.deepEqual(parseChangelog(body.join('\r\n')), [
    { type: 'new', module: 'wine', text: 'Nové ovládání chladničky.' },
    { type: 'internal', module: 'general', text: 'Úprava sestavení.' },
  ]);
  assert.deepEqual(issueNumbers(body[0], 'Refs #234\nFixes #2 a #9'), [2, 9, 225, 228, 234]);
  assert.deepEqual(parseChangelog('## Other\n- něco'), []);
  assert.throws(() => parseChangelog('## Changelog\n- špatně | víno | Text.'), /známý typ/);
});

test('reads release ancestry and recognizes squash subjects on cherry-picks', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'homebrain-git-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  git(['init', '-q', '-b', 'main'], cwd);
  git(['config', 'user.name', 'Synthetic author'], cwd);
  git(['config', 'user.email', 'synthetic@example.org'], cwd);
  git(['config', 'core.hooksPath', '/dev/null'], cwd);
  const commit = (file, title, body) => {
    writeFileSync(join(cwd, file), 'synthetic\n');
    git(['add', file], cwd);
    git(['commit', '-qm', title, '-m', body], cwd);
    return git(['rev-parse', 'HEAD'], cwd);
  };
  commit('base', 'Initial feature (#1)', 'Refs #10');
  git(['tag', 'v0.1.0-rc.1'], cwd);
  commit('unreleased', 'Still on main (#2)', 'Refs #20');
  const released = commit('picked', 'Selected for release (#3)', 'Closes #30');
  git(['switch', '-qc', 'release', 'v0.1.0-rc.1'], cwd);
  git(['cherry-pick', released], cwd);
  commit('manifest', 'Version bump', 'Metadata');
  git(['tag', 'v0.1.0-rc.2'], cwd);
  assert.deepEqual(
    rangePullRequests(null, 'v0.1.0-rc.1', cwd).map(({ pr }) => pr),
    [1],
  );
  const additions = rangePullRequests('v0.1.0-rc.1', 'v0.1.0-rc.2', cwd);
  assert.deepEqual(
    additions.map(({ pr }) => pr),
    [3],
  );
  assert.deepEqual(issueNumbers(...additions[0].messages), [30]);
  assert.deepEqual(
    rangePullRequests('v0.1.0-rc.1', 'main', cwd).map(({ pr }) => pr),
    [2, 3],
  );
});

test('matches the generated Markdown snapshot', (t) => {
  t.assert.snapshot(renderChangelog(data));
});

test('validates version, dates, modules, links and manifest alignment', () => {
  assert.doesNotThrow(() => validate(data, '2026.12.0'));
  assert.throws(() => validate(data, '2026.11.0'), /manifest/);
  assert.throws(() => validate({ ...data, releases: data.releases.toReversed() }), /vzestupně/);
  const invalid = structuredClone(data);
  invalid.releases[1].date = '2026-02-31';
  assert.throws(() => validate(invalid), /date/);
  invalid.releases[1].date = '2026-02-28';
  invalid.releases[1].entries[0].module = 'unknown';
  assert.throws(() => validate(invalid), /module/);
  invalid.releases[1].entries[0].module = 'general';
  invalid.releases[1].entries[0].pr = 0;
  assert.throws(() => validate(invalid), /\.pr/);
});

test('increments calendar versions and resets the patch on month rollover', () => {
  assert.equal(nextCalver('2026.12.1', new Date('2027-01-01')), '2027.1.0');
  assert.equal(nextCalver('2026.12.1', new Date('2026-12-18')), '2026.12.2');
  assert.equal(nextCalver('2026.12.1-rc.2', new Date('2026-12-18')), '2026.12.1');
  assert.equal(nextCalver('0.1.0-rc.96', new Date('2026-12-18')), '2026.12.0');
  assert.ok(compareVersions('2026.12.0', '2026.12.0-rc.9') > 0);
  assert.ok(compareVersions('2027.1.0', '2026.12.32') > 0);
  assert.ok(!isCalver('2026.01.0') && !isCalver('2026.13.0') && !isCalver('2026.12.0-rc.0'));
});

test('labels the server module Infrastruktura and still resolves its former name', () => {
  assert.equal(moduleLabels.server, 'Infrastruktura');
  assert.equal(resolveModule('Infrastruktura'), 'server');
  assert.equal(resolveModule('Server'), 'server');
  assert.equal(resolveModule('server'), 'server');
});
