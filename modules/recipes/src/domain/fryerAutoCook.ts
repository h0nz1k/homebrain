/** Live capability and start guards for the optional Philips cloud program picker. */
import type { FryerEntities, FryerStateLike } from './fryerLive.js';
import { liveBlockers } from './fryerManual.js';

type ReadState = (id: string) => FryerStateLike | undefined;

const IDLE = new Set(['standby', 'idle', 'mainmenu']);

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
  const blockers = liveBlockers(entities, (id) => read(id)?.state);
  if (blockers.length) return blockers[0];
  if (!entities.status || !IDLE.has(read(entities.status)?.state ?? '')) return 'AIRFRYER_NOT_IDLE';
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
