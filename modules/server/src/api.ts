import type { ConnectionLike } from '@homebrain/ha-client';
import type { ServerHistory, ServerSnapshot } from './types.js';

/** One Proxmox guest (history of its own CPU % and RAM %). */
export interface GuestRef {
  vmid: number;
  kind: 'vm' | 'ct';
}

/** NAS box identified by its Synology serial (history: cpu, memory, net_up, net_down). */
export interface NasRef {
  nas: string;
}

/** Select a printer by its opaque device ID for 30-day recorder history. */
export interface PrinterRef {
  printer: string;
}

export interface ServerApi {
  get(): Promise<ServerSnapshot>;
  history(hours?: number, opts?: GuestRef | NasRef | PrinterRef): Promise<ServerHistory>;
}

export function createWsServerApi(connection: ConnectionLike): ServerApi {
  const call = <T>(type: string, extra: Record<string, unknown> = {}) =>
    connection.sendMessagePromise<T>({ type, ...extra } as { type: string });
  return {
    get: () => call<ServerSnapshot>('homebrain/server/get'),
    history: (hours = 24, opts?: GuestRef | NasRef | PrinterRef) => {
      const extra: Record<string, unknown> = { hours };
      if (opts && 'nas' in opts) extra['nas'] = opts.nas;
      else if (opts && 'printer' in opts) extra['printer'] = opts.printer;
      else if (opts) extra['guest'] = opts;
      return call<ServerHistory>('homebrain/server/history', extra);
    },
  };
}

export type ServerApiFactory = (connection: ConnectionLike | undefined) => ServerApi | null;
let factory: ServerApiFactory = (connection) => (connection ? createWsServerApi(connection) : null);

/** Dev/tests replace the WS client with the synthetic server (`createMockServerApi`). */
export function setServerApiFactory(next: ServerApiFactory): void {
  factory = next;
}

export function getServerApi(connection: ConnectionLike | undefined): ServerApi | null {
  return factory(connection);
}
