/** Shared changelog vocabulary, version ordering and validation for the release tools. */
export const repository = 'h0nz1k/homebrain';
export const github = `https://github.com/${repository}`;

export const moduleLabels = Object.freeze({
  general: 'Obecné',
  today: 'Dnes',
  weather: 'Počasí',
  energy: 'Energie',
  heating: 'Topení',
  waste: 'Odpady',
  robots: 'Roboti',
  health: 'Zdraví',
  wine: 'Víno',
  coffee: 'Káva',
  recipes: 'Recepty',
  family: 'Rodina',
  shopping: 'Nákupy',
  receipts: 'Účtenky',
  access: 'Přístup',
  network: 'Síť',
  server: 'Infrastruktura',
  agents: 'Agenti',
  anomaly: 'Hlídání domu',
  communication: 'Zprávy',
  kitchen: 'Kuchyň',
});

export const typeLabels = Object.freeze({
  new: 'Nové',
  improved: 'Vylepšení',
  fixed: 'Oprava',
  internal: 'Interní',
});

const calverPattern = /^([1-9]\d{3})\.([1-9]|1[0-2])\.(0|[1-9]\d*)(?:-rc\.([1-9]\d*))?$/;
const legacyPattern = /^0\.1\.0-rc\.[1-9]\d*$/;

/** Recognize HomeBrain calendar versions, including optional release candidates. */
export function isCalver(version) {
  return typeof version === 'string' && calverPattern.test(version);
}

/** Order supported integration versions with final releases after their candidates. */
export function compareVersions(left, right) {
  const parts = (version) => {
    const [base, candidate] = version.split('-rc.');
    return [...base.split('.').map(Number), candidate === undefined ? Infinity : Number(candidate)];
  };
  const b = parts(right);
  return parts(left).reduce((order, value, index) => order || Math.sign(value - b[index]) || 0, 0);
}

/** Suggest the next calendar release for the UTC month of the given date. */
export function nextCalver(prev, today) {
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth() + 1;
  const previous = calverPattern.exec(prev ?? '');
  const patch =
    previous && Number(previous[1]) === year && Number(previous[2]) === month
      ? Number(previous[3]) + (previous[4] ? 0 : 1)
      : 0;
  return `${year}.${month}.${patch}`;
}

/** Normalize Czech text for matching changelog vocabulary and historical labels. */
export function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
}

const modulesByName = new Map(
  Object.entries(moduleLabels).flatMap(([id, label]) => [
    [id, id],
    [normalize(label), id],
  ]),
);
modulesByName.set(normalize('Vinotéka'), 'wine');
// The module was called Server until #265; older PR entries keep resolving.
modulesByName.set(normalize('Server'), 'server');

/** Resolve a module ID or its Czech name from a PR entry. */
export function resolveModule(name) {
  return modulesByName.get(normalize(name));
}

function requireValid(condition, at) {
  if (!condition) throw new Error(`Neplatný changelog: ${at}`);
}

function validateEntries(entries, at) {
  requireValid(Array.isArray(entries), `${at}.entries`);
  const seen = new Set();
  for (const [index, entry] of entries.entries()) {
    const path = `${at}.entries[${index}]`;
    requireValid(entry && typeof entry === 'object', path);
    requireValid(Object.hasOwn(typeLabels, entry.type), `${path}.type`);
    requireValid(Object.hasOwn(moduleLabels, entry.module), `${path}.module`);
    requireValid(
      typeof entry.text === 'string' &&
        entry.text === entry.text.trim() &&
        /^[^\n\r]+[.!?]$/u.test(entry.text),
      `${path}.text`,
    );
    requireValid(Number.isSafeInteger(entry.pr) && entry.pr > 0, `${path}.pr`);
    requireValid(
      Array.isArray(entry.issues) &&
        entry.issues.every((issue) => Number.isSafeInteger(issue) && issue > 0) &&
        new Set(entry.issues).size === entry.issues.length,
      `${path}.issues`,
    );
    const key = JSON.stringify([entry.pr, entry.type, entry.module, entry.text]);
    requireValid(!seen.has(key), `${path} je duplicitní`);
    seen.add(key);
  }
}

/** Validate the committed release history and, when supplied, the integration version. */
export function validate(data, manifestVersion) {
  requireValid(data && Array.isArray(data.releases) && data.releases.length > 0, 'releases');
  let previous;
  const released = new Set();
  for (const [index, release] of data.releases.entries()) {
    const at = `releases[${index}]`;
    requireValid(release && typeof release === 'object', at);
    const { version, tag, date, prerelease, summary, entries } = release;
    requireValid(
      typeof version === 'string' && (isCalver(version) || legacyPattern.test(version)),
      `${at}.version`,
    );
    requireValid(tag === `v${version}`, `${at}.tag`);
    requireValid(
      typeof date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date,
      `${at}.date`,
    );
    requireValid(prerelease === version.includes('-'), `${at}.prerelease`);
    requireValid(
      summary === undefined ||
        (typeof summary === 'string' && summary === summary.trim() && /^[^\n\r]+$/u.test(summary)),
      `${at}.summary`,
    );
    requireValid(
      previous === undefined || compareVersions(previous, version) < 0,
      `${at}.version není vzestupně`,
    );
    previous = version;
    validateEntries(entries, at);
    for (const entry of entries) released.add(entry.pr);
  }
  requireValid(data.unreleased && typeof data.unreleased === 'object', 'unreleased');
  validateEntries(data.unreleased.entries, 'unreleased');
  requireValid(
    data.unreleased.entries.every((entry) => !released.has(entry.pr)),
    'unreleased obsahuje už vydané PR',
  );
  if (manifestVersion !== undefined) {
    requireValid(
      manifestVersion === previous,
      `manifest.json (${manifestVersion}) musí odpovídat verzi ${previous}`,
    );
  }
}
