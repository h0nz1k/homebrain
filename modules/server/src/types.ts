export type Level = 'ok' | 'warning' | 'critical' | 'unknown';

export interface Reason {
  kind:
    | 'memory'
    | 'disk'
    | 'temperature'
    | 'storage'
    | 'backup'
    | 'backup_age'
    | 'node'
    | 'load'
    | 'nas'
    | 'nas_volume'
    | 'nas_drive'
    | 'nas_security'
    | 'nas_temp'
    | 'nas_drive_temp'
    | 'printer_supply'
    | CloudIssueKind;
  target?: string;
  supply_type?: string | null;
  label: string;
  value: number | null;
  level: Level;
}
export interface Disk {
  mount: string;
  percent: number | null;
  used_bytes: number | null;
  free_bytes: number | null;
  size_bytes: number | null;
  level: Level;
}
export interface TempSensor {
  label: string;
  value: number;
  kind: 'cpu' | 'disk' | 'other';
  warning: number | null;
  critical: number | null;
  level: Level;
}
export interface Iface {
  name: string;
  rx_bps: number | null;
  tx_bps: number | null;
}
export interface Vm {
  vmid: number;
  name: string;
  cpu_percent: number;
  mem_bytes: number;
  mem_percent: number | null;
}
export interface ProxmoxGuest {
  vmid: number;
  name: string;
  kind: 'vm' | 'ct';
  status: string | null;
  cpu_percent: number | null;
  /** vCPU count (Proxmox `max_cpu`). */
  cpus?: number | null;
  mem_bytes: number | null;
  mem_max_bytes: number | null;
  mem_percent: number | null;
  up_since: string | null;
  /** Used disk; `null` on a VM without the guest agent (PVE reports 0). */
  disk_bytes?: number | null;
  /** Allocated disk size. */
  disk_max_bytes?: number | null;
  disk_percent: number | null;
  /** Free disk bytes, populated only when disk_source='guest'. */
  disk_free_bytes?: number | null;
  /** Data origin: 'pve' | 'guest' | null (unknown). */
  disk_source?: 'pve' | 'guest' | null;
  /** Rate from the cumulative counter delta (backend); `null` on the first sample or a reset. */
  netin_bps: number | null;
  netout_bps: number | null;
  netin_bytes?: number | null;
  netout_bytes?: number | null;
  cpu_level?: Level;
  mem_level?: Level;
  disk_level?: Level;
}
export interface ProxmoxNode {
  name: string;
  status: string | null;
  up_since: string | null;
  cpu_percent?: number | null;
  cpus?: number | null;
  mem_bytes?: number | null;
  mem_max_bytes?: number | null;
  mem_percent?: number | null;
  disk_bytes?: number | null;
  disk_max_bytes?: number | null;
  disk_percent?: number | null;
}
export interface ProxmoxBackup {
  ok: boolean | null;
  last: string | null;
  duration_s: number | null;
  /** Whole days since the last backup (server clock). */
  age_days?: number | null;
  max_age_days?: number;
  age_level?: Level;
}
export interface ProxmoxSnapshot {
  status: 'ok' | 'down' | 'off';
  node: ProxmoxNode | null;
  guests: ProxmoxGuest[];
  storages: Array<{
    name: string;
    node: string;
    used_bytes: number | null;
    total_bytes: number | null;
    percent: number | null;
    active: boolean | null;
    level: Level;
  }>;
  backup: ProxmoxBackup | null;
}

/** Synology volume storage forecast (linear regression over 30 days of hourly stats). */
export interface NasForecast {
  growth_bpd: number;
  days_to_full: number | null;
  level: 'ok' | 'info' | 'warn';
}

export interface NasVolume {
  id: string;
  label: string;
  status: string | null;
  percent: number | null;
  used_bytes: number | null;
  total_bytes: number | null;
  temp_avg_c: number | null;
  forecast?: NasForecast | null;
}

export interface NasDrive {
  id: string;
  label: string;
  status: string | null;
  temp_c: number | null;
  smart: string | null;
  bad_sectors: boolean | null;
  life_low: boolean | null;
}

export interface NasItem {
  /** Synology serial – opaque identifier used for history API calls; not displayed. */
  serial: string | null;
  name: string;
  model: string | null;
  dsm_version: string | null;
  config_url: string | null;
  status: 'ok' | 'warn' | 'crit' | 'unavailable';
  temperature_c: number | null;
  uptime_s: number | null;
  recently_restarted: boolean | null;
  cpu_percent: number | null;
  memory_percent: number | null;
  net_up_bps: number | null;
  net_down_bps: number | null;
  security: { problem: boolean | null };
  update: { available: boolean | null; installed: string | null; latest: string | null };
  volumes: NasVolume[];
  drives: NasDrive[];
  drive_count: number;
  single_drive: boolean;
}

export interface NasSnapshot {
  status: 'ok' | 'warn' | 'crit' | 'unavailable' | 'off';
  items: NasItem[];
}

/** Registry-backed printer data for the admin dashboard. */
export type PrinterColor = 'black' | 'cyan' | 'magenta' | 'yellow' | 'neutral';
export type TonerSeries = `marker_${number}`;
export type PrinterCounters = Partial<Record<'total' | 'mono' | 'color', number | null>>;

export interface PrinterToner {
  id: TonerSeries;
  color: PrinterColor;
  label: string;
  level: number | null;
  low: number | null;
  high: number | null;
  type: string | null;
  is_low: boolean;
}

export interface PrinterItem {
  id: string;
  name: string;
  model: string | null;
  state: 'idle' | 'printing' | 'stopped' | null;
  message: string | null;
  toners: PrinterToner[];
  low: boolean;
  counters: PrinterCounters;
  uptime: string | null;
  info: {
    serial: string | null;
    formats: string[];
    host: string | null;
    description: string | null;
    firmware: string | null;
  };
}

/** Finding of the backend rules for one cloud location; the panel words it (`cloudIssueText`). */
export type CloudIssueKind =
  | 'cloud_backup_missing'
  | 'cloud_backup_stale'
  | 'cloud_backup_failed'
  | 'cloud_agent_error'
  | 'cloud_backup_unencrypted'
  | 'cloud_storage'
  | 'cloud_unreadable';

export interface CloudIssue {
  /** `cloud_not_target` is info only and never part of the page verdict. */
  kind: CloudIssueKind | 'cloud_not_target';
  level: 'critical' | 'warning' | 'info';
  /** Hours (age, unreadable time) or percent (storage), by kind. */
  value: number | null;
}

export interface CloudStorage {
  /** `stale` = sensors older than 13 h, `unavailable` = no usable value. */
  state: 'ok' | 'stale' | 'unavailable';
  used_bytes: number | null;
  /** `null` for an account without a storage limit. */
  total_bytes: number | null;
  free_bytes: number | null;
  percent: number | null;
  level: Level;
  /** Optional sensors, disabled by default in Home Assistant. */
  backups_bytes?: number | null;
  drive_bytes?: number | null;
  trash_bytes?: number | null;
  updated_at: string | null;
}

export interface CloudBackups {
  /** `error` = the location reported an error, `unknown` = the backup state cannot be read. */
  state: 'ok' | 'loading' | 'unknown' | 'error';
  /** Whether automatic backups are stored here; `null` while unknown. */
  target: boolean | null;
  running: boolean;
  /** The newest automatic backup did not reach this location. */
  failed: boolean;
  /** When the backup list was last read (it is cached for 15 minutes). */
  read_at: string | null;
  last: { date: string; size_bytes: number; encrypted: boolean; age_hours: number } | null;
  /** Automatic backups stored in this location. */
  copies: number | null;
  /** Configured number of kept copies; `null` = unlimited. */
  retention: number | null;
  next: string | null;
  limits_hours: [number, number];
  unreadable_hours: number | null;
}

/** One cloud backup location. Identified by an opaque id; the account is never sent. */
export interface CloudItem {
  id: string;
  provider: 'google_drive';
  label: string;
  /** Backup folder, already validated by the backend (https, drive.google.com). */
  url: string | null;
  status: 'ok' | 'info' | 'warning' | 'critical' | 'unknown' | 'loading';
  issues: CloudIssue[];
  storage: CloudStorage;
  backups: CloudBackups;
}

export interface CloudSnapshot {
  status: CloudItem['status'] | 'off';
  /** Home Assistant time zone; backup times are shown in it. */
  time_zone?: string;
  items: CloudItem[];
}

export interface ServerSnapshot {
  available: boolean;
  state: 'ok' | 'down' | 'unconfigured';
  host: { title: string; entry_id: string } | null;
  updated_at?: string;
  cpu?: {
    percent: number | null;
    /** 15-minute load average. */
    load: number | null;
    /** 1, 5 and 15-minute load averages (Glances API). */
    load_avg?: [number, number, number] | null;
    cores: number | null;
  };
  memory?: {
    percent: number | null;
    used_bytes: number | null;
    free_bytes: number | null;
    total_bytes: number | null;
    level: Level;
  };
  swap?: { percent: number | null; used_bytes: number | null; total_bytes: number | null };
  disks?: Disk[];
  temperatures?: { cpu_max: number | null; composite: number | null; sensors: TempSensor[] };
  network?: { primary: string | null; interfaces: Iface[] };
  diskio?: {
    primary: string | null;
    disks: Array<{ name: string; read_bps: number | null; write_bps: number | null }>;
  };
  processes?: { running: number | null; total: number | null };
  up_since?: string | null;
  verdict: { severity: Level; reasons: Reason[] };
  vms?: { status: 'ok' | 'down' | 'off'; items: Vm[] };
  proxmox?: ProxmoxSnapshot;
  nas?: NasSnapshot;
  printers?: PrinterItem[];
  cloud?: CloudSnapshot;
  thresholds?: { memory: [number, number]; disk: [number, number]; backup_days?: number };
}
export type SeriesKey =
  | 'cpu'
  | 'memory'
  | 'temperature'
  | 'rx'
  | 'tx'
  | 'net_up'
  | 'net_down'
  | TonerSeries
  | keyof PrinterCounters;
export interface ServerHistory {
  hours: number;
  pages?: { days_7: PrinterCounters; days_30: PrinterCounters };
  series: Partial<Record<SeriesKey, Array<[number, number]>>>;
}
