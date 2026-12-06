import {
  fmtBytes,
  fmtPct,
  hostConsumers,
  hostCores,
  levelTone,
  coresLabel,
  SERVER_ANCHORS,
  type HostConsumer,
} from '../format.js';
import type { ProxmoxSnapshot } from '../types.js';
import { Bar, worst } from './parts.js';

export type { HostConsumer };

/**
 * Proxmox host-consumer block: "Kdo vytěžuje hostitele" — now rendered at the top of the
 * Virtuální stroje card (item 5d in Refs #208 by-device polish).
 */
export function HostConsumersBlock({
  consumers,
  cores,
}: {
  consumers: HostConsumer[];
  cores: number | null;
}) {
  if (!consumers.length) return null;
  return (
    <p
      className="srv-consumers"
      id={SERVER_ANCHORS.consumers}
      tabIndex={-1}
      data-testid="server-host-consumers"
    >
      <span className="srv-micro">Kdo vytěžuje hostitele</span>
      <small className="srv-consumers-hint" data-testid="server-host-consumers-hint">
        {cores ? `podíl na CPU hostitele (${coresLabel(cores)})` : 'podíl na CPU hostitele'}
      </small>
      {consumers.map((c) => (
        <span key={c.vmid} className="srv-consumer">
          <b>{c.name}</b> {fmtPct(c.share)}
        </span>
      ))}
    </p>
  );
}

/**
 * Proxmox storage list: local/local-lvm rows — now rendered inside the Disky a úložiště card
 * (item 5c in Refs #208). Keeps SERVER_ANCHORS.storage id.
 */
export function ProxmoxStorages({ proxmox }: { proxmox: ProxmoxSnapshot }) {
  const storages = proxmox.storages;
  if (!storages.length) return null;
  const manyNodes = new Set(storages.map((s) => s.node)).size > 1;
  const storageLevel = worst(storages.map((s) => s.level));
  const storageTone =
    storageLevel === 'critical' || storageLevel === 'warning' ? levelTone(storageLevel) : undefined;
  return (
    <ul
      className="srv-host-storages"
      id={SERVER_ANCHORS.storage}
      tabIndex={-1}
      aria-label="Úložiště Proxmoxu"
      data-testid="server-proxmox-storages"
      data-tone={storageTone}
    >
      {storages.map((storage) => (
        <li
          key={JSON.stringify([storage.node, storage.name])}
          data-testid="server-proxmox-storage"
          data-tone={levelTone(storage.level)}
        >
          <div className="srv-row-head">
            <b>{storage.name}</b>
            {manyNodes && <small>{storage.node}</small>}
            {storage.active === false && <small>Neaktivní</small>}
            <span className="srv-row-val">{fmtPct(storage.percent)}</span>
          </div>
          {storage.percent != null && (
            <Bar value={storage.percent} tone={levelTone(storage.level)} label={storage.name} />
          )}
          <small>
            {storage.used_bytes != null && storage.total_bytes != null
              ? `${fmtBytes(storage.used_bytes)} z ${fmtBytes(storage.total_bytes)}`
              : storage.total_bytes != null
                ? `${fmtBytes(storage.total_bytes)} celkem`
                : ''}
          </small>
        </li>
      ))}
    </ul>
  );
}

export { hostConsumers, hostCores };
