/** Live capability and start guards for the optional Philips cloud program picker. */
import type { FryerEntities, FryerStateLike } from './fryerLive.js';
import { liveBlockers } from './fryerManual.js';

type ReadState = (id: string) => FryerStateLike | undefined;

/** Verified on the device: the cloud start is accepted only from the main menu. */
const IDLE = new Set(['mainmenu', 'idle']);
/** Dark display or a finished program: the owner has to wake the panel first. */
const ASLEEP = new Set(['standby', 'finish']);

/** HA may report `unknown` before the first selection or button press. */
export function autoCookCapability(entities: FryerEntities, read: ReadState) {
  const { autoCookSelect, autoCookSend } = entities;
  if (!autoCookSelect || !autoCookSend) return null;
  const select = read(autoCookSelect);
  const send = read(autoCookSend);
  if (
    !select?.state ||
    select.state === 'unavailable' ||
    !send?.state ||
    send.state === 'unavailable'
  )
    return null;
  const options = select.attributes?.options;
  if (!Array.isArray(options)) return null;
  const programs = [
    ...new Set(
      options.filter((option): option is string => typeof option === 'string' && !!option.trim()),
    ),
  ];
  return programs.length ? { select: autoCookSelect, programs } : null;
}

/** The UI fails closed on unrecognized states. The server checks its own snapshot again. */
export function autoCookBlocker(entities: FryerEntities, read: ReadState): string | undefined {
  const status = entities.status ? read(entities.status)?.state : undefined;
  if (status && ASLEEP.has(status)) return 'AIRFRYER_WAKE_PANEL';
  const blockers = liveBlockers(entities, (id) => read(id)?.state);
  if (blockers.length) return blockers[0];
  if (!IDLE.has(status ?? '')) return 'AIRFRYER_NOT_IDLE';
}

export interface AutoCookHistory {
  favourites: string[];
  recent: string[];
}

/** Favourite programs first, then recent starts, then the select's original order. */
export function autoCookPrograms(
  programs: readonly string[],
  history: AutoCookHistory,
  search: string,
) {
  const normalize = (value: string) =>
    value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs-CZ');
  const query = normalize(search.trim());
  const available = new Set(programs);
  return [...new Set([...history.favourites, ...history.recent, ...programs])].filter(
    (program) => available.has(program) && normalize(program).includes(query),
  );
}

export interface AutoCookSection {
  id: 'favourites' | 'recent' | 'all' | 'results';
  /** Visible heading; search results are one flat list labelled only for assistive tech. */
  title: string;
  programs: string[];
}

/**
 * Shortcuts above the full list: favourites, then recent starts that are not favourites, then
 * every program in the select's order. Searching collapses everything into one ranked list.
 * Empty sections are dropped; the caller shows its own empty state.
 */
export function autoCookSections(
  programs: readonly string[],
  history: AutoCookHistory,
  search: string,
): AutoCookSection[] {
  if (search.trim()) {
    const results = autoCookPrograms(programs, history, search);
    return results.length ? [{ id: 'results', title: 'Výsledky hledání', programs: results }] : [];
  }
  const available = new Set(programs);
  const favourites = [...new Set(history.favourites)].filter((name) => available.has(name));
  const recent = [...new Set(history.recent)].filter(
    (name) => available.has(name) && !favourites.includes(name),
  );
  const sections: AutoCookSection[] = [
    { id: 'favourites', title: 'Oblíbené', programs: favourites },
    { id: 'recent', title: 'Naposledy', programs: recent },
    { id: 'all', title: 'Všechny programy', programs: [...available] },
  ];
  return sections.filter((section) => section.programs.length);
}
