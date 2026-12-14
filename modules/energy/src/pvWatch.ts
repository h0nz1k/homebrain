import type { ConnectionLike } from '@homebrain/ha-client';
import type { Signal } from '@homebrain/signals';

/**
 * Read-only PV watch panel (`homebrain/energy/pv_watch`).
 * The backend owns the rules. This module only types the payload, turns active
 * rules into Dnes signals, and supplies synthetic dev rows whose texts match
 * the backend sentences. It does not call an inverter service.
 */

export type PvWatchState = 'ok' | 'pending' | 'active' | 'off' | 'night';
export type PvWatchSeverity = 'info' | 'notice' | 'warning' | 'critical';

export interface PvWatchRule {
  id: string;
  state: PvWatchState;
  severity: PvWatchSeverity | null;
  since: string | null;
  title: string;
  context: string;
}

export interface PvWatch {
  enabled: boolean;
  rules: PvWatchRule[];
  updated_at: string | null;
}

const NBSP = '\u00a0';
/** Ignore a payload the poller has not refreshed. Two missed minutes plus margin. */
const STALE_MS = 10 * 60_000;

export const PV_WATCH_COPY = {
  produces: '✓ vyrábí',
  data: '✓ data chodí',
  night: '— v noci se nehlídá',
  unset: 'nenastaveno',
  strings: '✓ oba řetězce vyrábí',
  inverter: '✓ normální provoz',
  snow: 'Příčinou může být sníh na panelech nebo závada.',
  offgrid: 'Střídač běží v ostrovním režimu, nejspíš vypadla síť',
  fault: 'Střídač hlásí poruchu (Fault Mode)',
  noProduction: `FVE nevyrábí od 9:40 (1${NBSP}h${NBSP}20${NBSP}min)`,
  noData: `Ze střídače nepřišla data od 10:05 (35${NBSP}min)`,
  stringDead: `Řetězec 2 nevyrábí, řetězec 1 dává 850${NBSP}W`,
} as const;

const rule = (
  id: string,
  state: PvWatchState,
  title: string,
  extra: Partial<PvWatchRule> = {},
): PvWatchRule => ({
  id,
  state,
  severity: null,
  since: null,
  title,
  context: '',
  ...extra,
});

/** Synthetic panel payloads. Texts are the sentences the backend emits. */
export function pvWatchDemo(kind: string, now = Date.now()): PvWatch {
  const at = new Date(now).toISOString();
  const since = new Date(now - 80 * 60_000).toISOString();
  const ok: PvWatchRule[] = [
    rule('no_data', 'ok', PV_WATCH_COPY.data),
    rule('no_production', 'ok', PV_WATCH_COPY.produces),
    rule('string_dead', 'ok', PV_WATCH_COPY.strings),
    rule('inverter_state', 'ok', PV_WATCH_COPY.inverter),
  ];
  if (kind === 'night') {
    return {
      enabled: true,
      updated_at: at,
      rules: [
        rule('no_data', 'night', PV_WATCH_COPY.night),
        rule('no_production', 'night', PV_WATCH_COPY.night),
        rule('string_dead', 'night', PV_WATCH_COPY.night),
        rule('inverter_state', 'ok', PV_WATCH_COPY.inverter),
      ],
    };
  }
  if (kind === 'no_production' || kind === 'noproduction') {
    return {
      enabled: true,
      updated_at: at,
      rules: [
        rule('no_data', 'ok', PV_WATCH_COPY.data),
        rule('no_production', 'active', PV_WATCH_COPY.noProduction, {
          severity: 'warning',
          since,
          context: PV_WATCH_COPY.snow,
        }),
        rule('string_dead', 'ok', PV_WATCH_COPY.strings),
        rule('inverter_state', 'ok', PV_WATCH_COPY.inverter),
      ],
    };
  }
  if (kind === 'string_dead' || kind === 'string') {
    return {
      enabled: true,
      updated_at: at,
      rules: [
        rule('no_data', 'ok', PV_WATCH_COPY.data),
        rule('no_production', 'ok', PV_WATCH_COPY.produces),
        rule('string_dead', 'active', PV_WATCH_COPY.stringDead, {
          severity: 'warning',
          since,
        }),
        rule('inverter_state', 'ok', PV_WATCH_COPY.inverter),
      ],
    };
  }
  if (kind === 'no_data' || kind === 'nodata') {
    return {
      enabled: true,
      updated_at: at,
      rules: [
        rule('no_data', 'active', PV_WATCH_COPY.noData, { severity: 'warning', since }),
        rule('no_production', 'ok', '— bez aktuálních dat'),
        rule('string_dead', 'ok', '— bez aktuálních dat'),
        rule('inverter_state', 'ok', '— bez aktuálních dat'),
      ],
    };
  }
  if (kind === 'fault') {
    return {
      enabled: true,
      updated_at: at,
      rules: [
        rule('no_data', 'ok', PV_WATCH_COPY.data),
        rule('no_production', 'ok', PV_WATCH_COPY.produces),
        rule('string_dead', 'ok', PV_WATCH_COPY.strings),
        rule('inverter_state', 'active', PV_WATCH_COPY.fault, {
          severity: 'critical',
          since,
        }),
      ],
    };
  }
  if (kind === 'off') {
    return {
      enabled: false,
      updated_at: at,
      rules: [
        rule('no_data', 'off', PV_WATCH_COPY.unset),
        rule('no_production', 'off', PV_WATCH_COPY.unset),
        rule('string_dead', 'off', PV_WATCH_COPY.unset),
        rule('inverter_state', 'off', PV_WATCH_COPY.unset),
      ],
    };
  }
  return { enabled: true, updated_at: at, rules: ok };
}

export function parsePvWatch(value: unknown): PvWatch | null {
  if (!value || typeof value !== 'object') return null;
  const rules = (value as { rules?: unknown }).rules;
  if (!Array.isArray(rules)) return null;
  return value as PvWatch;
}

/**
 * Dnes signals from active PV-watch rules. A missing or stale payload stays silent.
 * Signal id is `energy.pv.<rule>`. Navigation only, never a service call.
 */
export function pvWatchSignals(watch: PvWatch | null | undefined, now: number): Signal[] {
  if (!watch?.updated_at) return [];
  const updated = Date.parse(watch.updated_at);
  if (!Number.isFinite(updated) || now - updated > STALE_MS || updated - now > 60_000) return [];
  return watch.rules
    .filter((item) => item.state === 'active' && item.severity && item.severity !== 'info')
    .map((item) => ({
      id: `energy.pv.${item.id}`,
      module: 'energy' as const,
      kind: 'state' as const,
      severity:
        item.severity === 'critical'
          ? 'critical'
          : item.severity === 'warning'
            ? 'warning'
            : 'notice',
      tone: 'risk' as const,
      relevance: item.severity === 'critical' ? 0.9 : 0.6,
      valid_from: item.since ?? watch.updated_at ?? new Date(now).toISOString(),
      valid_to: new Date(now + 30 * 60_000).toISOString(),
      title: item.title,
      context: item.context || item.title,
      action: { type: 'navigate' as const, label: 'Energie', href: '/energy' },
      source: {
        name: 'FVE',
        updated_at: watch.updated_at ?? new Date(now).toISOString(),
        stale_after_s: 600,
      },
    }));
}

export interface PvWatchFeed {
  subscribe: (cb: (signals: Signal[]) => void) => () => void;
}

/** Dnes feed. Own key so other energy signals stay in place. Errors emit nothing. */
export function pvWatchTodaySignalSource(
  context?: { connection?: ConnectionLike },
  options: { pollMs?: number; clock?: () => number } = {},
): PvWatchFeed | null {
  const connection = context?.connection;
  if (!connection) return null;
  const { pollMs = 60_000, clock = Date.now } = options;
  return {
    subscribe(cb) {
      let alive = true;
      const tick = () => {
        connection.sendMessagePromise<unknown>({ type: 'homebrain/energy/pv_watch' }).then(
          (payload) => alive && cb(pvWatchSignals(parsePvWatch(payload), clock())),
          () => alive && cb([]),
        );
      };
      tick();
      const timer = setInterval(tick, pollMs);
      return () => {
        alive = false;
        clearInterval(timer);
      };
    },
  };
}
