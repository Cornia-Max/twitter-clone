import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

export interface FileAttr {
  mode?: number;
  /** Target of a symbolic link; the file itself holds the same text. */
  link?: string;
  /** Explicit modification time (touch -d, cp -p, tar), valid while the content written at `base` is current. */
  time?: { at: Ms; base: Ms };
  /** Nominal size of something whose bytes are not kept (model weights). */
  size?: number;
  /** Set by chown, install and useradd; everything else belongs to whoever its place belongs to. */
  owner?: string;
  group?: string;
  /** Access control list entries beyond the mode: 'user:ubuntu:rwx'. */
  acl?: string[];
  /** Made by mkfifo or mknod. */
  node?: 'fifo' | 'char' | 'block';
  /** 'major, minor' of a node. */
  device?: string;
  /** chattr letters. */
  flags?: string;
}

/** What is written on a disk, partition, array or loop device. */
export interface DiskContent {
  /** 'ext4', 'xfs', 'swap', 'linux_raid_member', 'LVM2_member', 'vfat' */
  type: string;
  uuid: string;
  label?: string;
  /** vfs volume with the files of a file system. */
  volume?: string;
}
export interface Partition {
  disk: string;
  number: number;
  start: number;
  size: number;
  name?: string;
  flags?: string[];
}
export interface RaidArray {
  name: string;
  level: string;
  members: string[];
  chunkKb: number;
  uuid: string;
  createdAt: Ms;
}
export interface MountEntry {
  device: string;
  at: string;
  type: string;
  options: string[];
  volume: string;
  /** Directory of the volume that shows, for bind mounts. */
  root?: string;
  /** tmpfs: bytes. */
  size?: number;
}
/** Disks as mdadm, parted, mkfs and mount left them. */
export interface StorageRecord {
  content: Record<string, DiskContent>;
  partitions: Partition[];
  /** Disks with a partition table: 'gpt' or 'dos'. */
  tables: Record<string, string>;
  arrays: RaidArray[];
  loops: { number: number; file: string; size: number }[];
  groups: { name: string; devices: string[]; uuid: string }[];
  logical: { group: string; name: string; size: number }[];
  mounts: MountEntry[];
  swaps: { device: string; size: number; priority: number }[];
}

/** A unit systemd was asked to run. */
export interface UnitRecord {
  active: 'active' | 'inactive' | 'failed' | 'activating' | 'deactivating';
  since: Ms;
  pid?: number;
  /** 'exited 1', 'signal TERM' */
  result?: string;
  startedAt?: Ms;
  restarts?: number;
  /** Timers: when they fired last. */
  firedAt?: Ms;
}

/** A server that keeps going without a terminal and comes back after the browser was closed. */
export interface Daemon {
  pid: number;
  user: string;
  /** Command line as shown by ps. */
  command: string;
  startedAt: Ms;
  /** Which program resumes it. */
  kind: string;
  data: Record<string, string>;
  /** Where nohup or a redirect sent its output. */
  logPath?: string;
}

export interface SavedPane {
  cwd: string;
  /** Last lines on the screen, with colours. */
  screen: string;
  /** What ran in it. It ended with the page. */
  running?: string;
}
export interface SavedMux {
  name: string;
  kind: 'tmux' | 'screen';
  /** Whose it is, when not the login user's. */
  user?: string;
  createdAt: Ms;
  windows: { name: string; panes: SavedPane[] }[];
  active: number;
  /** Missing in sessions from before these were kept. */
  cols?: number;
  rows?: number;
  env?: Record<string, string>;
}

export interface HostRecord {
  bootedAt: Ms;
  seeded: boolean;
  /** Packages added with apt/pkg, and tools that arrive through npm, pip or an installer script. */
  packages: Record<string, string>;
  pip: Record<string, string>;
  /** What is installed in each virtual environment, by its directory. Those made before this was kept share `pip`. */
  venvs?: Record<string, Record<string, string>>;
  daemons: Daemon[];
  mux: SavedMux[];
  /** Commands that have been running for a while. They end with the page, and the next login says so. */
  running?: string[];
  /** Files that such commands were writing to. They get a last line that says so. */
  logs?: string[];
  services: Record<string, 'active' | 'inactive'>;
  lastLogin?: Ms;
  aptUpdated?: boolean;
  /** Packages the player asked for by name; the rest came along as dependencies. */
  manual?: string[];
  /** Set up as the Ubuntu server it is. Disks from before that keep the Python packages their image had. */
  server?: boolean;
  storage?: StorageRecord;
  units?: Record<string, UnitRecord>;
  /** Values written to /proc/sys and /sys, by path. Gone after a restart. */
  kernel?: Record<string, string>;
  modules?: string[];
  /** File capabilities (setcap), by path: 'cap_net_bind_service=ep' */
  caps?: Record<string, string>;
  /** Jobs of at(1). */
  queue?: { id: number; at: Ms; user: string; cwd: string; script: string }[];
  /** The minute cron looked at last. */
  cronAt?: Ms;
  /** nvidia-smi settings that stay until the driver is loaded again: '0.power.limit'. */
  gpuSettings?: Record<string, string>;
}

export const shellState = createSlice('shell', () => ({
  hosts: {} as Record<Id, HostRecord>
}));

export const shellAttrs = createSlice('shellAttrs', () => ({
  volumes: {} as Record<string, Record<string, FileAttr>>
}));

export function attrsOf(volume: string): Record<string, FileAttr> {
  return shellAttrs.get().volumes[volume] ?? {};
}

export function setAttr(volume: string, path: string, patch: FileAttr | null): void {
  if (!patch && !shellAttrs.get().volumes[volume]?.[path]) return;
  shellAttrs.set((s) => {
    const attrs = (s.volumes[volume] ??= {});
    if (patch) attrs[path] = { ...attrs[path], ...patch };
    else delete attrs[path];
  });
}

/** Everything known about files at or below a path that is going away. */
export function dropAttrs(volume: string, path: string): void {
  const attrs = attrsOf(volume);
  const doomed = Object.keys(attrs).filter(
    (p) => p === path || p.startsWith(path === '/' ? '/' : `${path}/`)
  );
  if (!doomed.length) return;
  shellAttrs.set((s) => {
    for (const p of doomed) delete s.volumes[volume][p];
  });
}
