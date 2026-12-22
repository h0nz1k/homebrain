import {
  createMockServerApi,
  setServerApiFactory,
  type ServerScenario,
} from '@homebrain/module-server';
import { devQuery } from './shared.js';

/** Server: synthetic Proxmox host with 4 VMs. `?server=ok|warn|crit|down|unconfigured|noapi|apidown|nas-ok|nas-warn|nas-crit|nas-off|proxmox-ok|proxmox-off|proxmox-down|proxmox-backup-failed|proxmox-backup-stale|proxmox-backup-missing|proxmox-noglances|proxmox-load|proxmox-guest-disk-warn|proxmox-vm-no-assign|full-ok|full-nas-warn|full-guest-warn`.
 *
 * Production-like full scenarios (Proxmox + Glances + NAS):
 *   full-ok         – všechna zařízení v pořádku, 3 device tiles
 *   full-nas-warn   – svazek NAS 88 %, hero ukazuje NAS jako hlavní problém
 *   full-guest-warn – ha-vm na 93 % RAM, hero ukazuje varování hosta
 *
 * IPP tiskárna vedle NAS: printer-ok a printer-low (nízká hladina azurové).
 *
 * Cloudové zálohy (Google Drive) na celé stránce s NAS a tiskárnou: cloud-ok, cloud-stale,
 * cloud-missing, cloud-storage-warn, cloud-unencrypted, cloud-running, cloud-loading,
 * cloud-error (stav záloh nelze zjistit déle než 6 h), cloud-nolimit, cloud-off.
 *
 * Disk VM ze senzoru uvnitř VM (ha-vm a web mají senzor, v `proxmox-ok` pod prahem):
 *   proxmox-guest-disk-warn – web na 87 % disku, varování i v hlavičce
 *   proxmox-vm-no-assign    – navíc běžící VM worker bez senzoru: disk „neznámé“
 */
export function registerServerMocks(): void {
  const serverApi = createMockServerApi({
    scenario: (devQuery.get('server') as ServerScenario | null) ?? 'ok',
  });
  setServerApiFactory(() => serverApi);
}
