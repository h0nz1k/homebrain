import type { GuestRef, NasRef, PrinterRef, ServerApi } from './api.js';
import type {
  CloudIssue,
  CloudItem,
  CloudSnapshot,
  Level,
  NasDrive,
  NasForecast,
  NasItem,
  NasSnapshot,
  NasVolume,
  ProxmoxGuest,
  ProxmoxSnapshot,
  PrinterItem,
  Reason,
  ServerHistory,
  ServerSnapshot,
  Vm,
} from './types.js';

/** Synthetic home server (no real hosts, addresses or VM names). */
export type ServerScenario =
  | 'ok'
  | 'warn'
  | 'crit'
  | 'down'
  | 'unconfigured'
  | 'noapi'
  | 'apidown'
  | 'proxmox-ok'
  | 'proxmox-off'
  | 'proxmox-down'
  | 'proxmox-backup-failed'
  | 'proxmox-backup-stale'
  | 'proxmox-backup-missing'
  | 'proxmox-storage-critical'
  | 'proxmox-load'
  | 'proxmox-noglances'
  | 'nas-ok'
  | 'nas-warn'
  | 'nas-crit'
  | 'nas-off'
  /** Production-like (Proxmox + Glances + NAS) full scenarios for the by-device layout. */
  | 'full-ok'
  | 'full-nas-warn'
  | 'full-guest-warn'
  | 'printer-ok'
  | 'printer-low'
  /** Cloud backup location (Google Drive) on top of the full page with NAS and printer. */
  | CloudScenario
  /** Proxmox: VM with guest-disk sensor at ≥ threshold (shows disk warning in header). */
  | 'proxmox-guest-disk-warn'
  /** Proxmox: running VM without any disk assignment (shows "neznámé"). */
  | 'proxmox-vm-no-assign';

export type CloudScenario =
  | 'cloud-ok'
  | 'cloud-stale'
  | 'cloud-missing'
  | 'cloud-storage-warn'
  | 'cloud-unencrypted'
  | 'cloud-running'
  | 'cloud-loading'
  | 'cloud-error'
  | 'cloud-nolimit'
  | 'cloud-off';

const GIB = 1024 ** 3;
const TOTAL = 31.2 * GIB;
const lvl = (v: number, w: number, c: number): Level =>
  v >= c ? 'critical' : v >= w ? 'warning' : 'ok';

const VMS: Vm[] = [
  { vmid: 101, name: 'home-assistant', cpu_percent: 6.4, mem_bytes: 8 * GIB, mem_percent: 25.6 },
  { vmid: 102, name: 'docker-host', cpu_percent: 14.2, mem_bytes: 6.2 * GIB, mem_percent: 19.9 },
  { vmid: 103, name: 'media', cpu_percent: 2.1, mem_bytes: 4.1 * GIB, mem_percent: 13.1 },
  { vmid: 104, name: 'lab', cpu_percent: 0.4, mem_bytes: 1.5 * GIB, mem_percent: 4.8 },
];

const BACKUP_DAYS = 8;
/** Host boot: shared by the Glances hero (uptime) and the Proxmox node card. */
const HOST_UPTIME_H = 9 * 24 + 6;
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

function mockBackup(scenario: ServerScenario): ProxmoxSnapshot['backup'] {
  if (scenario === 'proxmox-backup-missing') return null;
  const stale = scenario === 'proxmox-backup-stale';
  const days = stale ? 395 : 0;
  return {
    ok: scenario !== 'proxmox-backup-failed',
    last: new Date(Date.now() - (stale ? days * 24 + 3 : 12) * 3600_000).toISOString(),
    duration_s: stale ? 17 : 185,
    age_days: days,
    max_age_days: BACKUP_DAYS,
    age_level: lvlBackup(days),
  };
}

const guestRow = (g: Partial<ProxmoxGuest> & Pick<ProxmoxGuest, 'vmid' | 'name' | 'kind'>) => {
  const running = (g.status ?? 'running') === 'running';
  const mem = g.mem_percent ?? null;
  const disk = g.disk_percent ?? null;
  return {
    status: 'running',
    cpu_percent: null,
    cpus: null,
    mem_bytes: null,
    mem_max_bytes: null,
    mem_percent: null,
    up_since: null,
    disk_bytes: null,
    disk_max_bytes: null,
    disk_percent: null,
    disk_free_bytes: null,
    disk_source: null as 'pve' | 'guest' | null,
    netin_bps: null,
    netout_bps: null,
    netin_bytes: null,
    netout_bytes: null,
    ...g,
    cpu_level:
      !running || g.cpu_percent == null ? 'unknown' : g.cpu_percent >= 90 ? 'warning' : 'ok',
    mem_level: !running || mem == null ? 'unknown' : lvl(mem, 85, 95),
    disk_level: disk == null ? 'unknown' : lvl(disk, 85, 95),
  } satisfies ProxmoxGuest;
};

/**
 * Guest-sensor disk of a VM (`disk_source: 'guest'`) as the backend sends it: percent and free
 * space from inside the VM, used bytes unknown; the allocation from Proxmox stays alongside.
 */
const guestDisk = (allocatedGib: number, percent: number, freeGib: number) => ({
  disk_bytes: null,
  disk_max_bytes: allocatedGib * GIB,
  disk_percent: percent,
  disk_free_bytes: freeGib * GIB,
  disk_source: 'guest' as const,
});

/**
 * Synthetic guests: one VM at 93 % RAM, two VMs with a disk sensor from inside the VM
 * (`diskWarn` pushes `web` over the 85 % threshold), a CT still on its first network sample,
 * one stopped; `noAssignVm` adds a running VM without any disk sensor assigned.
 * Guest rates sum below the host bridge (vmbr0 ↓ 1,3 MB/s, ↑ 212 kB/s) – the bridge carries them all.
 */
function mockGuests(
  busy: boolean,
  opts: { diskWarn?: boolean; noAssignVm?: boolean } = {},
): ProxmoxGuest[] {
  const up = hoursAgo(36 * 24 + 4);
  return [
    guestRow({
      vmid: 101,
      name: 'ha-vm',
      kind: 'vm',
      cpu_percent: busy ? 92 : 14,
      cpus: 2,
      mem_bytes: 3.72 * GIB,
      mem_max_bytes: 4 * GIB,
      mem_percent: 93,
      up_since: up,
      ...guestDisk(32, 68, 10.2),
      netin_bps: 42_300,
      netout_bps: 18_100,
      netin_bytes: 118 * GIB,
      netout_bytes: 51 * GIB,
    }),
    guestRow({
      vmid: 102,
      name: 'web',
      kind: 'vm',
      cpu_percent: busy ? 97 : 31,
      cpus: 4,
      mem_bytes: 3.1 * GIB,
      mem_max_bytes: 8 * GIB,
      mem_percent: 38.8,
      up_since: up,
      ...(opts.diskWarn ? guestDisk(64, 87, 8.3) : guestDisk(64, 45, 35.2)),
      netin_bps: 640_000,
      netout_bps: 150_000,
      netin_bytes: 2.1 * 1024 * GIB,
      netout_bytes: 5.4 * 1024 * GIB,
    }),
    guestRow({
      vmid: 103,
      name: 'db',
      kind: 'ct',
      cpu_percent: 9,
      cpus: 2,
      mem_bytes: 1.4 * GIB,
      mem_max_bytes: 4 * GIB,
      mem_percent: 35,
      up_since: hoursAgo(2 * 24 + 5),
      disk_bytes: 9.3 * GIB,
      disk_max_bytes: 30 * GIB,
      disk_percent: 31,
      disk_source: 'pve',
      netin_bps: 310_000,
      netout_bps: 31_000,
      netin_bytes: 84 * GIB,
      netout_bytes: 22 * GIB,
    }),
    guestRow({
      vmid: 104,
      name: 'backup-ct',
      kind: 'ct',
      cpu_percent: 2,
      cpus: 1,
      mem_bytes: 0.31 * GIB,
      mem_max_bytes: 1 * GIB,
      mem_percent: 31,
      up_since: hoursAgo(0.4),
      disk_bytes: 92 * GIB,
      disk_max_bytes: 200 * GIB,
      disk_percent: 46,
      disk_source: 'pve',
      // Just started: the first counter sample, no rate yet.
      netin_bytes: 2.1 * 1024 ** 2,
      netout_bytes: 0.4 * 1024 ** 2,
    }),
    guestRow({
      vmid: 105,
      name: 'lab',
      kind: 'vm',
      status: 'stopped',
      cpus: 2,
      mem_max_bytes: 4 * GIB,
      disk_max_bytes: 32 * GIB,
    }),
    ...(opts.noAssignVm
      ? [
          guestRow({
            vmid: 106,
            name: 'worker',
            kind: 'vm',
            cpu_percent: 1.2,
            cpus: 2,
            mem_bytes: 1.8 * GIB,
            mem_max_bytes: 4 * GIB,
            mem_percent: 45,
            up_since: up,
            // No sensor assigned: Proxmox knows only the allocation (`disk_source: null`).
            disk_max_bytes: 20 * GIB,
            netin_bps: 12_000,
            netout_bps: 3_000,
          }),
        ]
      : []),
  ];
}

const lvlBackup = (days: number): Level =>
  days >= 2 * BACKUP_DAYS ? 'critical' : days > BACKUP_DAYS ? 'warning' : 'ok';

function mockProxmox(scenario: ServerScenario): ProxmoxSnapshot {
  const empty = { node: null, guests: [], storages: [], backup: null };
  if (scenario === 'proxmox-down') return { status: 'down', ...empty };
  if (!scenario.startsWith('proxmox-') || scenario === 'proxmox-off')
    return { status: 'off', ...empty };

  const poolPct = scenario === 'proxmox-storage-critical' ? 96 : 42;
  const busy = scenario === 'proxmox-load';
  const diskWarn = scenario === 'proxmox-guest-disk-warn';
  const noAssignVm = scenario === 'proxmox-vm-no-assign';
  return {
    status: 'ok',
    // Same synthetic host as the Glances hero (Glances runs on the hypervisor itself).
    node: {
      name: 'pve',
      status: 'online',
      up_since: hoursAgo(HOST_UPTIME_H),
      cpu_percent: busy ? 96 : 21,
      cpus: 4,
      mem_bytes: 0.648 * TOTAL,
      mem_max_bytes: TOTAL,
      mem_percent: 64.8,
      disk_bytes: 38.5 * GIB,
      disk_max_bytes: 93.9 * GIB,
      disk_percent: 41,
    },
    guests: mockGuests(busy, { diskWarn, noAssignVm }),
    storages: [
      {
        name: 'local',
        node: 'pve',
        percent: 22,
        used_bytes: 22 * GIB,
        total_bytes: 100 * GIB,
        active: true,
        level: 'ok',
      },
      {
        name: 'local-lvm',
        node: 'pve',
        percent: poolPct,
        used_bytes: poolPct * 5 * GIB,
        total_bytes: 500 * GIB,
        active: true,
        level: lvl(poolPct, 85, 95),
      },
    ],
    backup: mockBackup(scenario),
  };
}

// ---- Synthetic NAS data (Synology DSM) ----

const NAS_SERIAL = 'SYN0000TEST01';

/** Build a synthetic 2 TiB volume, deriving bytes from the same capacity percentage. */
function mockNasVolume(percent = 55, overrides: Partial<NasVolume> = {}): NasVolume {
  const total = 2 * 1024 ** 4;
  return {
    id: 'volume_1',
    label: 'Svazek\u00a01',
    status: 'normal',
    percent,
    used_bytes: Math.round((total * percent) / 100),
    total_bytes: total,
    temp_avg_c: 38,
    forecast: null,
    ...overrides,
  };
}

function mockNasDrive(overrides: Partial<NasDrive> = {}): NasDrive {
  return {
    id: 'sata1',
    label: 'Disk\u00a01',
    status: 'normal',
    temp_c: 38,
    smart: null,
    bad_sectors: false,
    life_low: false,
    ...overrides,
  };
}

function mockNasItem(scenario: 'nas-ok' | 'nas-warn' | 'nas-crit' | 'nas-off'): NasItem {
  const base: NasItem = {
    serial: NAS_SERIAL,
    name: 'NAS',
    model: 'DS-TEST',
    dsm_version: 'DSM 7.3.1-86003',
    config_url: 'https://nas.example:5001',
    status: 'ok',
    temperature_c: 48,
    uptime_s: 9 * 86400 + 6 * 3600,
    recently_restarted: false,
    cpu_percent: 12,
    memory_percent: 42,
    net_up_bps: 1_200_000,
    net_down_bps: 3_400_000,
    security: { problem: false },
    update: { available: false, installed: 'DSM 7.3.1-86003', latest: 'DSM 7.3.1-86003' },
    volumes: [mockNasVolume()],
    drives: [
      mockNasDrive({ id: 'sata1', label: 'Disk 1' }),
      mockNasDrive({ id: 'sata2', label: 'Disk 2' }),
    ],
    drive_count: 2,
    single_drive: false,
  };

  if (scenario === 'nas-warn') {
    // Volume 88 %, drive 44 °C, forecast 25 days, update available.
    const forecast: NasForecast = {
      growth_bpd: Math.round(1.5 * 1024 ** 3),
      days_to_full: 25,
      level: 'warn',
    };
    return {
      ...base,
      status: 'warn',
      dsm_version: 'DSM 7.2.2-72806',
      volumes: [
        mockNasVolume(88, {
          temp_avg_c: 41,
          forecast,
        }),
      ],
      drives: [
        mockNasDrive({ id: 'sata1', label: 'Disk 1', temp_c: 44 }),
        mockNasDrive({ id: 'sata2', label: 'Disk 2' }),
      ],
      update: {
        available: true,
        installed: 'DSM 7.2.2-72806',
        latest: 'DSM 7.3',
      },
    };
  }

  if (scenario === 'nas-crit') {
    // Volume degraded + one drive crashed; the pending DSM update waits for the repair.
    return {
      ...base,
      status: 'crit',
      update: {
        available: true,
        installed: 'DSM 7.3.1-86003',
        latest: 'DSM 7.3.2',
      },
      volumes: [
        mockNasVolume(65, {
          status: 'degraded',
        }),
      ],
      drives: [
        mockNasDrive({ id: 'sata1', label: 'Disk 1', status: 'crashed', temp_c: 38 }),
        mockNasDrive({ id: 'sata2', label: 'Disk 2' }),
      ],
    };
  }

  return base;
}

/** Czech description of a DSM volume/drive status code for hero text. */
const DSM_STATUS_CZ: Record<string, string> = {
  degraded: 'je degradovaný',
  crashed: 'selhal',
  repairing: 'se opravuje',
  initializing: 'se připravuje',
  background_initializing: 'se připravuje',
  not_initialized: 'není inicializovaný',
  warning: 'má varování',
  failing: 'selhává',
};

function dsmStatusCz(status: string): string {
  return DSM_STATUS_CZ[status] ?? `je v stavu ${status}`;
}

function mockNas(scenario: ServerScenario): NasSnapshot {
  if (scenario === 'nas-off') return { status: 'off', items: [] };
  if (!scenario.startsWith('nas-')) return { status: 'off', items: [] };
  const item = mockNasItem(scenario as 'nas-ok' | 'nas-warn' | 'nas-crit' | 'nas-off');
  return { status: item.status, items: [item] };
}

/**
 * Full production-like scenario: Proxmox + Glances + NAS composed from existing builders.
 * full-ok  → all healthy (guests adjusted to healthy RAM so verdict is V pořádku).
 * full-nas-warn  → NAS svazek 88 % + ha-vm still at 93 % RAM (both show up in hero).
 * full-guest-warn → ha-vm at 93 % RAM, NAS ok.
 */
function createFullMockSnapshot(
  variant: 'full-ok' | 'full-nas-warn' | 'full-guest-warn',
): ServerSnapshot {
  const nasVariant = variant === 'full-nas-warn' ? 'nas-warn' : 'nas-ok';
  const nas = mockNas(nasVariant);
  const proxmox = mockProxmox('proxmox-ok'); // ok node + healthy proxmox data
  // For full-ok lower ha-vm RAM to 60 % so no guest warnings exist.
  const guests =
    variant === 'full-ok'
      ? proxmox.guests.map((g) =>
          g.vmid === 101 ? { ...g, mem_percent: 60, mem_level: 'ok' as const } : g,
        )
      : proxmox.guests; // full-nas-warn / full-guest-warn keep ha-vm at 93 %
  const proxmoxWithGuests = { ...proxmox, guests };
  const memPct = 64.8;
  const used = (TOTAL * memPct) / 100;

  // Build reasons: storage + nas reasons, then guest issue (full-ok has none)
  const reasons: Reason[] = [];
  if (nas.items[0]) {
    const nasItem = nas.items[0];
    const nasId = nasItem.model ?? nasItem.name;
    for (const vol of nasItem.volumes) {
      if (vol.status && vol.status !== 'normal') {
        reasons.push({
          kind: 'nas_volume',
          label: `${vol.label} na ${nasId} ${vol.status === 'degraded' ? 'je degradovaný' : 'je v chybném stavu'}`,
          value: null,
          level: 'critical',
        });
      } else if (vol.percent != null && vol.percent >= 85) {
        reasons.push({
          kind: 'nas_volume',
          label: `${vol.label} na ${nasId}`,
          value: vol.percent,
          level: vol.percent >= 95 ? 'critical' : 'warning',
        });
      }
    }
  }
  const severity: Level = reasons.some((r) => r.level === 'critical')
    ? 'critical'
    : reasons.length
      ? 'warning'
      : 'ok';
  return {
    available: true,
    state: 'ok',
    host: { title: 'Proxmox (pve)', entry_id: 'demo' },
    updated_at: new Date().toISOString(),
    cpu: { percent: 18.6, load: 1.18, load_avg: [1.42, 1.31, 1.18], cores: 4 },
    memory: {
      percent: memPct,
      used_bytes: used,
      free_bytes: TOTAL - used,
      total_bytes: TOTAL,
      level: 'ok',
    },
    swap: { percent: 3, used_bytes: 0.24 * GIB, total_bytes: 8 * GIB },
    disks: mockHostDisks(41),
    temperatures: mockHostTemperatures(),
    network: {
      primary: 'vmbr0',
      interfaces: [
        { name: 'vmbr0', rx_bps: 1_284_000, tx_bps: 212_000 },
        { name: 'enp1s0', rx_bps: 1_280_000, tx_bps: 210_000 },
      ],
    },
    diskio: {
      primary: 'nvme0n1',
      disks: [{ name: 'nvme0n1', read_bps: 2_410_000, write_bps: 862_000 }],
    },
    processes: { running: 2, total: 312 },
    up_since: hoursAgo(HOST_UPTIME_H),
    verdict: { severity, reasons },
    proxmox: proxmoxWithGuests,
    vms: { status: 'off', items: [] },
    nas,
    thresholds: { memory: [85, 95], disk: [85, 95] },
  };
}

const CLOUD_ID = 'cloud-demo-01';
const CLOUD_ZONE = 'Europe/Prague';
/** Daily automatic backup of the synthetic household at 5:12. */
const BACKUP_MINUTE = 5 * 60 + 12;
const BACKUP_BYTES = 1.21 * GIB;
const RETENTION = 14;

/** The most recent 5:12 in the mock time zone, so „dnes“ / „včera“ follow the real clock. */
function lastDailyBackup(now: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CLOUD_ZONE,
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const sinceBackup = (part('hour') * 60 + part('minute') - BACKUP_MINUTE + 1440) % 1440;
  return Math.floor(now / 60_000) * 60_000 - sinceBackup * 60_000;
}

/** The backend rules (`rules.cloud_issues`) for the mock, with the same limits. */
function mockCloudIssues(item: Pick<CloudItem, 'storage' | 'backups'>): CloudIssue[] {
  const issues: CloudIssue[] = [];
  const { storage, backups } = item;
  if (backups.state === 'unknown') {
    if ((backups.unreadable_hours ?? 0) > 6)
      issues.push({ kind: 'cloud_unreadable', level: 'warning', value: backups.unreadable_hours });
  } else if (backups.target === false) {
    issues.push({ kind: 'cloud_not_target', level: 'info', value: null });
  } else if (backups.state === 'error') {
    issues.push({ kind: 'cloud_agent_error', level: 'warning', value: null });
  } else if (backups.state === 'ok') {
    const [warn, crit] = backups.limits_hours;
    const age = backups.last?.age_hours;
    if (age == null) issues.push({ kind: 'cloud_backup_missing', level: 'critical', value: null });
    else if (age > warn)
      issues.push({
        kind: 'cloud_backup_stale',
        level: age > crit ? 'critical' : 'warning',
        value: age,
      });
    if (backups.failed) issues.push({ kind: 'cloud_backup_failed', level: 'warning', value: null });
    if (backups.last?.encrypted === false)
      issues.push({ kind: 'cloud_backup_unencrypted', level: 'warning', value: null });
  }
  if (storage.state !== 'unavailable' && storage.percent != null && storage.percent >= 85)
    issues.push({
      kind: 'cloud_storage',
      level: storage.percent >= 95 ? 'critical' : 'warning',
      value: storage.percent,
    });
  return issues;
}

/** One synthetic Google Drive location; numbers of each scenario add up. */
function mockCloud(scenario: CloudScenario): CloudSnapshot {
  if (scenario === 'cloud-off') return { status: 'off', items: [] };
  const now = Date.now();
  const noLimit = scenario === 'cloud-nolimit';
  const total = noLimit ? null : 100 * GIB;
  const missing = scenario === 'cloud-missing';
  const copies = missing ? 0 : scenario === 'cloud-stale' ? 13 : RETENTION;
  const backupsBytes = copies * BACKUP_BYTES;
  // Other files of the account + the backups = used space.
  const otherBytes = (scenario === 'cloud-storage-warn' ? 71.46 : noLimit ? 395.06 : 25.36) * GIB;
  const used = otherBytes + backupsBytes;
  const percent = total ? Math.round((used / total) * 1000) / 10 : null;
  const daily = lastDailyBackup(now);
  // cloud-stale: the last upload is 41 h old; cloud-running: today's is on its way.
  const lastAt =
    scenario === 'cloud-stale'
      ? now - 41 * 3600_000
      : scenario === 'cloud-running'
        ? now - 24 * 3600_000
        : daily;
  const readable = scenario !== 'cloud-loading' && scenario !== 'cloud-error';
  const item: Omit<CloudItem, 'issues' | 'status'> = {
    id: CLOUD_ID,
    provider: 'google_drive',
    label: 'Google Drive',
    url: 'https://drive.google.com/drive/folders/demo-folder-0001',
    storage: {
      state: 'ok',
      used_bytes: used,
      total_bytes: total,
      free_bytes: total ? total - used : null,
      percent,
      level: percent == null ? 'unknown' : lvl(percent, 85, 95),
      backups_bytes: backupsBytes,
      drive_bytes: null,
      trash_bytes: null,
      updated_at: new Date(now - 2.4 * 3600_000).toISOString(),
    },
    backups: {
      state: scenario === 'cloud-loading' ? 'loading' : readable ? 'ok' : 'unknown',
      target: true,
      running: scenario === 'cloud-running',
      failed: false,
      read_at: readable ? new Date(now - 6 * 60_000).toISOString() : null,
      last:
        readable && !missing
          ? {
              date: new Date(lastAt).toISOString(),
              size_bytes: BACKUP_BYTES,
              encrypted: scenario !== 'cloud-unencrypted',
              age_hours: Math.round(((now - lastAt) / 3600_000) * 100) / 100,
            }
          : null,
      copies: readable ? copies : null,
      retention: RETENTION,
      next: new Date(
        scenario === 'cloud-running' ? now + 24 * 3600_000 : daily + 24 * 3600_000,
      ).toISOString(),
      limits_hours: [30, 72],
      unreadable_hours: scenario === 'cloud-error' ? 7.5 : null,
    },
  };
  const issues = mockCloudIssues(item);
  const worstLevel = issues.some((i) => i.level === 'critical')
    ? 'critical'
    : issues.some((i) => i.level === 'warning')
      ? 'warning'
      : null;
  const status: CloudItem['status'] =
    worstLevel ??
    (item.backups.state === 'loading' || item.backups.state === 'unknown'
      ? item.backups.state
      : 'ok');
  return { status, time_zone: CLOUD_ZONE, items: [{ ...item, issues, status }] };
}

/** IPP fixture with four synthetic cartridges and a masked serial. */
function mockPrinter(low: boolean): PrinterItem {
  const colors = [
    ['black', 'Černá', 60],
    ['cyan', 'Azurová', low ? 8 : 70],
    ['magenta', 'Purpurová', 70],
    ['yellow', 'Žlutá', 70],
  ] as const;
  return {
    id: 'a'.repeat(64),
    name: 'Tiskárna Pracovna',
    model: 'Color LaserJet Pro MFP 3302',
    state: low ? 'printing' : 'idle',
    message: null,
    toners: colors.map(([color, label, level], index) => ({
      id: `marker_${index}`,
      color,
      label,
      level,
      low: 10,
      high: 100,
      type: 'toner-cartridge',
      is_low: level <= 10,
    })),
    low,
    counters: { total: 1240, mono: 920, color: 320 },
    uptime: hoursAgo(76),
    info: {
      serial: 'TEST0001'.slice(-4),
      formats: ['PDF', 'PCL', 'PostScript'],
      host: 'printer.example',
      description: null,
      firmware: '1.2.3',
    },
  };
}

/** Build a fresh Server snapshot from the chosen synthetic scenario. */
export function createMockSnapshot(scenario: ServerScenario = 'ok'): ServerSnapshot {
  if (scenario.startsWith('cloud-')) {
    // The whole page: host, guests, NAS and printer, with the cloud location added.
    const snapshot = createMockSnapshot('printer-ok');
    const cloud = mockCloud(scenario as CloudScenario);
    const reasons = cloud.items.flatMap((item) =>
      item.issues
        .filter((issue): issue is CloudIssue & { kind: Reason['kind'] } => issue.level !== 'info')
        .map((issue): Reason => ({
          kind: issue.kind,
          label: item.label,
          value: issue.value,
          level: issue.level === 'critical' ? 'critical' : 'warning',
          target: `server-cloud-${item.id}`,
        })),
    );
    snapshot.cloud = cloud;
    if (reasons.length)
      snapshot.verdict = {
        severity: reasons.some((r) => r.level === 'critical') ? 'critical' : 'warning',
        reasons,
      };
    return snapshot;
  }
  if (scenario === 'printer-ok' || scenario === 'printer-low') {
    const snapshot = createFullMockSnapshot('full-ok');
    const printer = mockPrinter(scenario === 'printer-low');
    snapshot.printers = [printer];
    if (printer.low) {
      snapshot.verdict = {
        severity: 'warning',
        reasons: printer.toners
          .filter((toner) => toner.is_low)
          .map((toner) => ({
            kind: 'printer_supply',
            label: toner.label,
            value: toner.level,
            level: 'warning',
            target: `server-printer-${printer.id}`,
            supply_type: toner.type,
          })),
      };
    }
    return snapshot;
  }
  if (scenario === 'full-ok' || scenario === 'full-nas-warn' || scenario === 'full-guest-warn')
    return createFullMockSnapshot(scenario);
  if (scenario === 'unconfigured')
    return {
      available: false,
      state: 'unconfigured',
      host: null,
      verdict: { severity: 'unknown', reasons: [] },
    };
  const host = { title: 'Proxmox (pve)', entry_id: 'demo' };
  if (scenario === 'proxmox-noglances')
    return {
      available: false,
      state: 'down',
      host,
      verdict: { severity: 'ok', reasons: [] },
      vms: { status: 'off', items: [] },
      proxmox: mockProxmox(scenario),
      thresholds: { memory: [85, 95], disk: [85, 95] },
    };
  if (scenario === 'down')
    return {
      available: false,
      state: 'down',
      host,
      verdict: { severity: 'unknown', reasons: [] },
      vms: { status: 'down', items: [] },
    };

  const network = {
    primary: 'vmbr0',
    interfaces: [
      { name: 'vmbr0', rx_bps: 1_284_000, tx_bps: 212_000 },
      { name: 'enp1s0', rx_bps: 1_280_000, tx_bps: 210_000 },
    ],
  };

  // NAS-only scenarios: minimal Glances base + NAS data, no Proxmox guests.
  if (scenario.startsWith('nas-')) {
    const nas = mockNas(scenario);
    const nasItem = nas.items[0];
    const reasons: Reason[] = [];
    if (nasItem) {
      if (nasItem.status === 'unavailable') {
        reasons.push({
          kind: 'nas',
          label: `${nasItem.name} nedostupný`,
          value: null,
          level: 'warning',
        });
      } else {
        const nasId = nasItem.model ?? nasItem.name;
        for (const drv of nasItem.drives) {
          if (drv.status && !['normal', 'initialized'].includes(drv.status)) {
            reasons.push({
              kind: 'nas_drive',
              label: `${drv.label} na ${nasId} ${dsmStatusCz(drv.status)}`,
              value: null,
              level: 'critical',
            });
          }
        }
        for (const vol of nasItem.volumes) {
          if (vol.status && vol.status !== 'normal') {
            reasons.push({
              kind: 'nas_volume',
              label: `${vol.label} na ${nasId} ${dsmStatusCz(vol.status)}`,
              value: null,
              level: 'critical',
            });
          } else if (vol.percent != null && vol.percent >= 95) {
            reasons.push({
              kind: 'nas_volume',
              label: `${vol.label} na ${nasId}`,
              value: vol.percent,
              level: 'critical',
            });
          } else if (vol.percent != null && vol.percent >= 85) {
            reasons.push({
              kind: 'nas_volume',
              label: `${vol.label} na ${nasId}`,
              value: vol.percent,
              level: 'warning',
            });
          }
        }
      }
    }
    const severity: Level = reasons.some((r) => r.level === 'critical')
      ? 'critical'
      : reasons.length
        ? 'warning'
        : 'ok';
    return {
      available: true,
      state: 'ok',
      host,
      updated_at: new Date().toISOString(),
      cpu: { percent: 18, load: 0.8, cores: 4 },
      memory: {
        percent: 55,
        used_bytes: 17.2 * GIB,
        free_bytes: 14 * GIB,
        total_bytes: 31.2 * GIB,
        level: 'ok',
      },
      disks: mockHostDisks(41),
      temperatures: mockHostTemperatures(),
      network,
      up_since: hoursAgo(HOST_UPTIME_H),
      verdict: { severity, reasons },
      vms: { status: 'off', items: [] },
      nas,
      thresholds: { memory: [85, 95], disk: [85, 95] },
    };
  }

  const memPct = scenario === 'warn' ? 87.2 : scenario === 'crit' ? 88.4 : 64.8;
  const rootPct = scenario === 'crit' ? 96.1 : 41.0;
  const proxmox = mockProxmox(scenario);
  const reasons: Reason[] = [];
  for (const storage of proxmox.storages) {
    if (storage.level === 'critical')
      reasons.push({
        kind: 'storage',
        label: storage.name,
        value: storage.percent,
        level: storage.level,
      });
  }
  if (proxmox.backup?.ok === false)
    reasons.push({ kind: 'backup', label: '', value: null, level: 'warning' });
  const backupAge = proxmox.backup?.age_level;
  if (backupAge === 'warning' || backupAge === 'critical')
    reasons.push({
      kind: 'backup_age',
      label: '',
      value: proxmox.backup?.age_days ?? null,
      level: backupAge,
    });
  if (scenario === 'proxmox-load')
    reasons.push({ kind: 'load', label: 'zátěž', value: 4.7, level: 'warning' });
  if (rootPct >= 85)
    reasons.push({ kind: 'disk', label: '/', value: rootPct, level: lvl(rootPct, 85, 95) });
  if (memPct >= 85)
    reasons.push({ kind: 'memory', label: 'paměť', value: memPct, level: lvl(memPct, 85, 95) });
  const severity: Level = reasons.some((r) => r.level === 'critical')
    ? 'critical'
    : reasons.length
      ? 'warning'
      : 'ok';
  const used = (TOTAL * memPct) / 100;
  return {
    available: true,
    state: 'ok',
    host,
    updated_at: new Date().toISOString(),
    // Live CPU stays inside the 24 h mock history band (peak ≈ 31 %).
    cpu:
      scenario === 'proxmox-load'
        ? { percent: 96.2, load: 4.7, load_avg: [5.31, 4.92, 4.7], cores: 4 }
        : {
            percent: scenario === 'ok' ? 18.6 : 24.3,
            load: 1.18,
            load_avg: [1.42, 1.31, 1.18],
            cores: 4,
          },
    memory: {
      percent: memPct,
      used_bytes: used,
      free_bytes: TOTAL - used,
      total_bytes: TOTAL,
      level: lvl(memPct, 85, 95),
    },
    swap: { percent: 3, used_bytes: 0.24 * GIB, total_bytes: 8 * GIB },
    disks: mockHostDisks(rootPct),
    temperatures: mockHostTemperatures(),
    network,
    diskio: {
      primary: 'nvme0n1',
      disks: [{ name: 'nvme0n1', read_bps: 2_410_000, write_bps: 862_000 }],
    },
    processes: { running: 2, total: 312 },
    up_since: hoursAgo(HOST_UPTIME_H),
    verdict: { severity, reasons },
    proxmox,
    vms:
      proxmox.status !== 'off' || scenario === 'noapi'
        ? { status: 'off', items: [] }
        : scenario === 'apidown'
          ? { status: 'down', items: [] }
          : { status: 'ok', items: VMS },
    thresholds: { memory: [85, 95], disk: [85, 95] },
  };
}

/** Synthetic host mounts shared by Glances and NAS scenarios. */
function mockHostDisks(rootPct: number): NonNullable<ServerSnapshot['disks']> {
  const rootSize = 93.9 * GIB;
  return [
    {
      mount: '/',
      percent: rootPct,
      used_bytes: (rootSize * rootPct) / 100,
      free_bytes: rootSize * (1 - rootPct / 100),
      size_bytes: rootSize,
      level: lvl(rootPct, 85, 95),
    },
    {
      mount: '/mnt/data',
      percent: 62.5,
      used_bytes: 1164 * GIB,
      free_bytes: 698 * GIB,
      size_bytes: 1862 * GIB,
      level: 'ok',
    },
    {
      mount: '/boot/efi',
      percent: 0.4,
      used_bytes: 0.004 * GIB,
      free_bytes: 1 * GIB,
      size_bytes: 1 * GIB,
      level: 'ok',
    },
  ];
}

/** Synthetic Glances readings for the processor and host drive. */
function mockHostTemperatures(): NonNullable<ServerSnapshot['temperatures']> {
  const temp = (label: string, value: number, kind: 'cpu' | 'disk') => ({
    label,
    value,
    kind,
    warning: kind === 'cpu' ? 90 : 70,
    critical: kind === 'cpu' ? 105 : 80,
    level: 'ok' as Level,
  });
  return {
    cpu_max: 53,
    composite: 41.9,
    sensors: [
      temp('Package id 0', 53, 'cpu'),
      temp('Core 0', 48, 'cpu'),
      temp('Core 1', 51, 'cpu'),
      temp('Core 2', 49, 'cpu'),
      temp('Core 3', 53, 'cpu'),
      temp('Composite', 41.9, 'disk'),
    ],
  };
}

/** Return synthetic history at the recorder resolution of the selected device. */
export function createMockHistory(
  scenario: ServerScenario = 'ok',
  opts?: GuestRef | NasRef | PrinterRef,
): ServerHistory {
  // Cloud scenarios sit on top of the full page with the printer.
  if (scenario.startsWith('cloud-')) return createMockHistory('printer-ok', opts);
  if (opts && 'nas' in opts) return nasHistory();
  if (opts && 'printer' in opts) {
    const end = Math.floor(Date.now() / 3600_000) * 3600_000;
    const hours = 30 * 24;
    const printer = mockPrinter(scenario === 'printer-low');
    return {
      hours,
      pages: {
        days_7: { total: 29, mono: 21, color: 8 },
        days_30: { total: 142, mono: 106, color: 36 },
      },
      series: Object.fromEntries(
        printer.toners.map(({ id, level }) => [
          id,
          Array.from({ length: hours }, (_, index) => [
            end - (hours - index) * 3600_000,
            (level ?? 0) + Math.floor((hours - index) / 36),
          ]),
        ]),
      ),
    };
  }
  if (opts) return guestHistory(scenario, opts);
  if (scenario === 'unconfigured' || scenario === 'down' || scenario === 'proxmox-noglances')
    return { hours: 24, series: {} };
  const end = Math.floor(Date.now() / 300_000) * 300_000;
  const n = 288;
  const wave = (i: number, base: number, amp: number, phase = 0, noise = 0.08) =>
    base +
    amp * Math.sin((i / n) * Math.PI * 2 + phase) +
    amp * noise * Math.sin(i * 0.37) +
    amp * noise * 0.6 * Math.cos(i * 0.13);
  const series = (fn: (i: number) => number): Array<[number, number]> =>
    Array.from({ length: n }, (_, i) => [end - (n - 1 - i) * 300_000, Math.round(fn(i) * 10) / 10]);
  // Same band as the live value in createMockSnapshot (only warn/crit run hot).
  const nasScenario = scenario.startsWith('nas-');
  const memBase = nasScenario ? 55 : scenario === 'warn' || scenario === 'crit' ? 84 : 63;
  return {
    hours: 24,
    series: {
      cpu: series((i) => Math.max(2, wave(i, 18, 9, 1.2, 0.4))),
      memory: series((i) => wave(i, memBase, 2.4, 0.4, 0.35)),
      temperature: series((i) => wave(i, 50, 4, 1.2, 0.25)),
      rx: series((i) => Math.max(0, wave(i, 900_000, 600_000, 2, 0.5))),
      tx: series((i) => Math.max(0, wave(i, 180_000, 90_000, 2, 0.5))),
    },
  };
}

/** NAS history: cpu, memory, net_up, net_down for a synthetic Synology device.
 * Each series has a distinct shape so they don't look like four identical waves. */
function nasHistory(): ServerHistory {
  const end = Math.floor(Date.now() / 300_000) * 300_000;
  const n = 288;
  const wave = (i: number, base: number, amp: number, phase = 0, freq = 1, noise = 0.1) =>
    base +
    amp * Math.sin((i / n) * Math.PI * 2 * freq + phase) +
    amp * noise * Math.sin(i * 0.5 + phase);
  const series = (fn: (i: number) => number): Array<[number, number]> =>
    Array.from({ length: n }, (_, i) => [
      end - (n - 1 - i) * 300_000,
      Math.max(0, Math.round(fn(i) * 10) / 10),
    ]);
  return {
    hours: 24,
    series: {
      // CPU: daily rhythm, one broad hump during working hours
      cpu: series((i) => wave(i, 12, 7, 1.0, 1)),
      // Memory: slow creep up then gradual release (two-cycle wave, small amplitude)
      memory: series((i) => wave(i, 42, 3, 0.3, 2, 0.05)),
      // Upload: short bursts, higher freq
      net_up: series((i) => wave(i, 1_200_000, 700_000, 2.5, 3, 0.2)),
      // Download: gentler and larger, out of phase with upload
      net_down: series((i) => wave(i, 3_400_000, 1_500_000, 0.5, 1, 0.3)),
    },
  };
}

/** 24 h CPU % and RAM % of one synthetic guest around its live value (stopped = none). */
function guestHistory(scenario: ServerScenario, ref: GuestRef): ServerHistory {
  const guest = mockProxmox(scenario).guests.find(
    (g) => g.vmid === ref.vmid && g.kind === ref.kind,
  );
  if (!guest || guest.status !== 'running') return { hours: 24, series: {} };
  const end = Math.floor(Date.now() / 300_000) * 300_000;
  const n = 288;
  const series = (fn: (t: number, i: number) => number): Array<[number, number]> =>
    Array.from({ length: n }, (_, i) => {
      const v = fn((i / n) * Math.PI * 2, i);
      return [end - (n - 1 - i) * 300_000, Math.round(Math.max(0, Math.min(100, v)) * 10) / 10];
    });
  const cpu = guest.cpu_percent ?? 0;
  const mem = guest.mem_percent ?? 0;
  const amp = Math.max(1, cpu * 0.35);
  return {
    hours: 24,
    series: {
      // CPU: daily rhythm with short spikes; RAM: slow creep up to the live value.
      cpu: series(
        (t, i) =>
          cpu * 0.8 +
          amp * Math.sin(t + ref.vmid) +
          amp * 0.5 * Math.sin(3 * t) +
          (i % 37 < 3 ? amp * 1.2 : 0),
      ),
      memory: series((t, i) => mem - 6 + (6 * i) / n + 0.8 * Math.sin(t * 2 + ref.vmid)),
    },
  };
}

export function createMockServerApi(opts: { scenario?: ServerScenario } = {}): ServerApi {
  const scenario = opts.scenario ?? 'ok';
  const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 250));
  return {
    get: () => wait(createMockSnapshot(scenario)),
    history: (_hours, histOpts) => wait(createMockHistory(scenario, histOpts)),
  };
}
