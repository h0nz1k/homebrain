import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { hostWindow, navigatePanel } from '@homebrain/ha-client';
import {
  Button,
  Card,
  Chip,
  czCount,
  EmptyState,
  ErrorState,
  Pill,
  type Tone,
} from '@homebrain/ui';
import {
  type Change,
  type ChangelogData,
  type ChangeType,
  type Filters,
  type HistoryGroup,
  emptyFilters,
  filterHistory,
  filterUrl,
  publicTypes,
  readFilters,
  searchRanges,
  searchTerms,
} from './filters';
import styles from './changelog.css?inline';

const repo = 'https://github.com/h0nz1k/homebrain';
const recentLimit = 10;
const monthLabel = new Intl.DateTimeFormat('cs-CZ', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const dateLabel = new Intl.DateTimeFormat('cs-CZ', {
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
const collation = new Intl.Collator('cs-CZ');
const tones: Record<ChangeType, Tone> = {
  new: 'ok',
  improved: 'accent',
  fixed: 'warn',
  internal: 'neutral',
};

function getSearch() {
  return hostWindow().location.search;
}

function subscribeSearch(notify: () => void) {
  const host = hostWindow();
  host.addEventListener('popstate', notify);
  host.addEventListener('location-changed', notify);
  return () => {
    host.removeEventListener('popstate', notify);
    host.removeEventListener('location-changed', notify);
  };
}

function Highlight({ text, terms }: { text: string; terms: RegExp[] }) {
  const ranges = searchRanges(text, terms);
  return (
    <>
      {ranges.map(([start, end], index) => (
        <Fragment key={start}>
          {text.slice(ranges[index - 1]?.[1] ?? 0, start)}
          <mark>{text.slice(start, end)}</mark>
        </Fragment>
      ))}
      {text.slice(ranges.at(-1)?.[1] ?? 0)}
    </>
  );
}

function ChangeRow({
  change,
  data,
  terms,
}: {
  change: Change;
  data: ChangelogData;
  terms: RegExp[];
}) {
  const links = [
    { number: change.pr, path: 'pull', label: 'Pull request' },
    ...change.issues.map((number) => ({ number, path: 'issues', label: 'Issue' })),
  ];

  return (
    <li className="hb-changelog-entry">
      <div className="hb-changelog-tags">
        <Pill tone={tones[change.type]}>{data.typeLabels[change.type]}</Pill>
        <Chip>
          <Highlight text={data.moduleLabels[change.module] ?? change.module} terms={terms} />
        </Chip>
      </div>
      <p>
        <Highlight text={change.text} terms={terms} />
      </p>
      <div className="hb-changelog-links">
        {links.map(({ number, path, label }) => (
          <a
            key={`${path}/${number}`}
            href={`${repo}/${path}/${number}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${label} #${number} (GitHub, nové okno)`}
          >
            <Highlight text={`#${number}`} terms={terms} />
          </a>
        ))}
      </div>
    </li>
  );
}

function ReleaseCard({
  group,
  data,
  installedVersion,
  terms,
}: {
  group: HistoryGroup;
  data: ChangelogData;
  installedVersion?: string;
  terms: RegExp[];
}) {
  const { release, entries } = group;
  const title = release?.version ?? 'Nevydáno';
  return (
    <Card as="article" className="hb-changelog-release">
      <header>
        <div className="hb-changelog-release-title">
          <h2>{title}</h2>
          {release && release.version === installedVersion && (
            <Pill className="hb-changelog-installed">Nainstalováno</Pill>
          )}
        </div>
        {release && <time dateTime={release.date}>{dateLabel.format(new Date(release.date))}</time>}
      </header>
      {release?.summary && (
        <p className="hb-changelog-summary">
          <Highlight text={release.summary} terms={terms} />
        </p>
      )}
      {entries.length ? (
        <ul>
          {entries.map((change) => (
            <ChangeRow
              key={`${change.pr}:${change.type}:${change.module}:${change.text}`}
              change={change}
              data={data}
              terms={terms}
            />
          ))}
        </ul>
      ) : (
        !terms.length && (
          <p className="hb-changelog-no-entries">
            {release?.entries.length
              ? 'Tato verze obsahuje interní změny.'
              : 'Pro tuto verzi nejsou k dispozici položky changelogu.'}
          </p>
        )
      )}
    </Card>
  );
}

/** Render filterable release history and keep the active view restorable from the host URL. */
export function ChangelogPage({
  data,
  installedVersion,
}: {
  data: ChangelogData;
  installedVersion?: string;
}) {
  const search = useSyncExternalStore(subscribeSearch, getSearch);
  const filters = useMemo(() => readFilters(search), [search]);
  const terms = useMemo(() => searchTerms(filters.q), [filters.q]);
  const { active, groups, moduleCounts } = useMemo(
    () => filterHistory(data, filters, terms),
    [data, filters, terms],
  );
  const months = useMemo(
    () => [...new Set(data.releases.map((release) => release.date.slice(0, 7)))].sort().reverse(),
    [data.releases],
  );
  const moduleOptions = useMemo(
    () => Object.entries(data.moduleLabels).sort(([, a], [, b]) => collation.compare(a, b)),
    [data.moduleLabels],
  );
  const [showOlder, setShowOlder] = useState(false);
  const lastSearchUrl = useRef<string | null>(null);
  const matchingVersions = groups.filter(
    (group) => group.release && (active || group.entries.length),
  );
  const resultCount = groups.reduce((count, group) => count + group.entries.length, 0);
  const recent = active ? groups : groups.slice(0, recentLimit);
  const older = active ? [] : groups.slice(recentLimit);

  function update(next: Filters, typing = false) {
    const current = new URL(hostWindow().location.href);
    const previousUrl = `${current.pathname}${current.search}${current.hash}`;
    const url = filterUrl(current, next);
    const coalesce = typing && lastSearchUrl.current === previousUrl;
    lastSearchUrl.current = typing ? url : null;
    if (url !== previousUrl) navigatePanel(url, coalesce);
  }

  return (
    <div className="hb-changelog">
      <h1>Co je nového</h1>
      <Card className="hb-changelog-controls" as="section" aria-label="Filtry změn">
        <div className="hb-changelog-fields">
          <label>
            Hledat změny
            <input
              type="search"
              placeholder="Text změny nebo číslo #PR"
              value={filters.q}
              onBlur={() => {
                lastSearchUrl.current = null;
              }}
              onChange={(event) => update({ ...filters, q: event.target.value }, true)}
            />
          </label>
          <label>
            Modul
            <select
              value={filters.module}
              onChange={(event) => update({ ...filters, module: event.target.value })}
            >
              <option value="">Všechny moduly</option>
              {moduleOptions.map(([id, label]) => (
                <option key={id} value={id}>
                  {label} ({moduleCounts.get(id) ?? 0})
                </option>
              ))}
            </select>
          </label>
          <label>
            Období
            <select
              value={filters.period}
              onChange={(event) => update({ ...filters, period: event.target.value })}
            >
              <option value="">Všechna období</option>
              {months.map((month) => (
                <option key={month} value={month}>
                  {monthLabel.format(new Date(`${month}-01`))}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="hb-changelog-filters" role="group" aria-label="Typ změny">
          {publicTypes.map((type) => (
            <Chip
              key={type}
              look="soft"
              pressed={filters.types.includes(type)}
              onPressedChange={(pressed) =>
                update({
                  ...filters,
                  types: pressed
                    ? [...filters.types, type]
                    : filters.types.filter((value) => value !== type),
                })
              }
            >
              {data.typeLabels[type]}
            </Chip>
          ))}
          {/* A setting, not a type filter: a switch, which Chip (always aria-pressed) cannot be. */}
          <button
            type="button"
            role="switch"
            aria-checked={filters.internal}
            className="hb-chip hb-changelog-internal"
            data-toggle=""
            onClick={() => update({ ...filters, internal: !filters.internal })}
          >
            Zobrazit interní
          </button>
        </div>
      </Card>
      <p className="hb-changelog-results" role="status">
        {czCount(resultCount, 'změna', 'změny', 'změn')} v{' '}
        {czCount(matchingVersions.length, 'verzi', 'verzích', 'verzích')}
        {groups.some((group) => !group.release) && ' včetně nevydaných změn'}
      </p>
      {!groups.length && (
        <Card className="hb-changelog-empty">
          <EmptyState title="Žádné změny neodpovídají výběru" />
          <Button onClick={() => update(emptyFilters)}>Zrušit filtry</Button>
        </Card>
      )}
      <div className="hb-changelog-history">
        {recent.map((group) => (
          <ReleaseCard
            key={group.release?.version ?? 'unreleased'}
            {...{ group, data, installedVersion, terms }}
          />
        ))}
        {older.length > 0 && (
          <>
            <Button
              className="hb-changelog-older"
              aria-expanded={showOlder}
              onClick={() => setShowOlder(!showOlder)}
            >
              {showOlder ? 'Skrýt starší verze' : 'Zobrazit starší verze'}
            </Button>
            {showOlder &&
              older.map((group) => (
                <ReleaseCard
                  key={group.release?.version}
                  {...{ group, data, installedVersion, terms }}
                />
              ))}
          </>
        )}
      </div>
      <style>{styles}</style>
    </div>
  );
}

/** Load the static history only when its route is open, from the panel's own build directory. */
export default function Changelog({ installedVersion }: { installedVersion?: string }) {
  const [data, setData] = useState<ChangelogData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const asset = 'changelog.json';
    const url = import.meta.env.DEV ? `/${asset}` : new URL(asset, import.meta.url).href;
    void fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Changelog unavailable');
        const history = (await response.json()) as ChangelogData;
        if (!controller.signal.aborted) setData(history);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  if (data) return <ChangelogPage data={data} installedVersion={installedVersion} />;
  return failed ? (
    <ErrorState
      title="Přehled změn se nepodařilo načíst"
      onRetry={() => {
        setFailed(false);
        setAttempt((value) => value + 1);
      }}
    />
  ) : (
    <p role="status">Načítám přehled změn…</p>
  );
}
