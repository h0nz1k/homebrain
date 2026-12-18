/** Data shipped alongside the panel and the filters applied to that data. */
export const publicTypes = ['new', 'improved', 'fixed'] as const;
export type PublicType = (typeof publicTypes)[number];
export type ChangeType = PublicType | 'internal';

export interface Change {
  type: ChangeType;
  module: string;
  text: string;
  pr: number;
  issues: number[];
}

export interface Release {
  version: string;
  date: string;
  summary?: string;
  entries: Change[];
}

export interface ChangelogData {
  releases: Release[];
  unreleased: { entries: Change[] };
  moduleLabels: Record<string, string>;
  typeLabels: Record<ChangeType, string>;
}

export interface Filters {
  q: string;
  types: PublicType[];
  module: string;
  period: string;
  internal: boolean;
}

export const emptyFilters: Filters = { q: '', types: [], module: '', period: '', internal: false };

/** Decode only this page's parameters, leaving unrelated host parameters alone. */
export function readFilters(search: string): Filters {
  const params = new URLSearchParams(search);
  return {
    q: params.get('q') ?? '',
    types: publicTypes.filter((type) => params.getAll('type').includes(type)),
    module: params.get('module') ?? '',
    period: params.get('period') ?? '',
    internal: params.get('internal') === '1',
  };
}

/** Encode stable, shareable URLs while keeping HA's query and fragment. */
export function filterUrl(url: URL, filters: Filters): string {
  const params = url.searchParams;
  for (const key of ['q', 'type', 'module', 'period', 'internal']) params.delete(key);
  if (filters.q) params.set('q', filters.q);
  for (const type of publicTypes) {
    if (filters.types.includes(type)) params.append('type', type);
  }
  if (filters.module) params.set('module', filters.module);
  if (filters.period) params.set('period', filters.period);
  if (filters.internal) params.set('internal', '1');
  return `${url.pathname}${url.search}${url.hash}`;
}

function fold(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Compile literal search terms, allowing a different final vowel in Czech inflections. */
export function searchTerms(query: string): RegExp[] {
  return fold(query.trim())
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => {
      const literal = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const vowelEnding = /^[a-z]{5,}[aeiouy]$/.test(term);
      return new RegExp(
        vowelEnding ? `${literal}|${literal.slice(0, -1)}[aeiouy](?![a-z])` : literal,
        'u',
      );
    });
}

/** Map accent-insensitive matches back to boundaries in the original Czech text. */
export function searchRanges(text: string, terms: RegExp[]): Array<[number, number]> {
  if (!terms.length) return [];
  let normalized = '';
  const offsets: Array<[number, number]> = [];
  for (const match of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const folded = fold(match[0]);
    normalized += folded;
    for (let i = 0; i < folded.length; i++)
      offsets.push([match.index, match.index + match[0].length]);
  }
  const ranges = terms
    .flatMap((term) =>
      [...normalized.matchAll(new RegExp(term.source, 'gu'))].map((match): [number, number] => [
        offsets[match.index]![0],
        offsets[match.index + match[0].length - 1]![1],
      ]),
    )
    .sort(([left], [right]) => left - right);
  const merged: typeof ranges = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range[0] <= previous[1]) previous[1] = Math.max(previous[1], range[1]);
    else merged.push(range);
  }
  return merged;
}

export type HistoryGroup = { release: Release | null; entries: Change[] };

/** Apply inclusive type selection and intersect it with the module, month and search terms. */
export function filterHistory(data: ChangelogData, filters: Filters, terms: RegExp[]) {
  const active = Boolean(
    filters.types.length || filters.module || filters.period || filters.internal || terms.length,
  );
  const source: HistoryGroup[] = [
    { release: null, entries: data.unreleased.entries },
    ...[...data.releases].reverse().map((release) => ({ release, entries: release.entries })),
  ];
  const moduleCounts = new Map<string, number>();
  const groups = source.flatMap(({ release, entries }): HistoryGroup[] => {
    if (filters.period && release?.date.slice(0, 7) !== filters.period) return [];
    const matching = entries.filter((entry) => {
      if (
        entry.type === 'internal'
          ? !filters.internal
          : filters.types.length && !filters.types.includes(entry.type)
      ) {
        return false;
      }
      const searchable = fold(
        [
          entry.text,
          data.moduleLabels[entry.module],
          release?.summary,
          `#${entry.pr}`,
          ...entry.issues.map((issue) => `#${issue}`),
        ].join('\n'),
      );
      return terms.every((term) => term.test(searchable));
    });
    for (const entry of matching) {
      moduleCounts.set(entry.module, (moduleCounts.get(entry.module) ?? 0) + 1);
    }
    const visible = filters.module
      ? matching.filter((entry) => filters.module === entry.module)
      : matching;
    const summaryMatches =
      !filters.module &&
      !filters.types.length &&
      terms.length > 0 &&
      release?.summary &&
      terms.every((term) => term.test(fold(release.summary!)));
    const dateOnly = filters.period && !filters.module && !filters.types.length && !terms.length;
    return visible.length || (release && (!active || summaryMatches || dateOnly))
      ? [{ release, entries: visible }]
      : [];
  });
  return { active, groups, moduleCounts };
}
