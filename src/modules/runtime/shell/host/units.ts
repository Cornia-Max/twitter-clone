import { clock, SECOND } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { nextElapse, parseCalendar } from './calendar';
import { Killed, signalNumber, SIGNALS } from './errors';
import { Job } from './job';
import { devNull, TextReader } from './streams';
import type { Ms } from '@/contracts/common';
import type { Host, ProcessEntry } from './host';
import type { UnitRecord } from './state';
import type { Writer } from './streams';

export interface UnitFile {
  /** 'helix-train.service' */
  name: string;
  path: string;
  dropIns: string[];
  text: string;
  sections: Record<string, Record<string, string[]>>;
}

interface Running {
  job: Job;
  entry?: ProcessEntry;
  stopping: boolean;
  done: Promise<void>;
  children: Set<Job>;
}

/** Services Ubuntu and the packages bring: description, command, when it is there. */
interface OwnService {
  about: string;
  exec: string;
  /** Name of the process, when it is not the last part of the command. */
  who?: string;
  packages?: string[];
  gpu?: boolean;
  type?: 'service' | 'timer' | 'target' | 'socket' | 'mount';
  after?: string;
  /** Timers: OnCalendar. */
  calendar?: string;
  disabled?: boolean;
  docs?: string;
  static?: boolean;
  /** Ran once at the start and is done. */
  once?: boolean;
}
export const OWN: Record<string, OwnService> = {
  'ssh.service': {
    about: 'OpenBSD Secure Shell server',
    exec: '/usr/sbin/sshd -D $SSHD_OPTS',
    who: 'sshd',
    docs: 'man:sshd(8)'
  },
  'cron.service': {
    about: 'Regular background program processing daemon',
    exec: '/usr/sbin/cron -f -P $EXTRA_OPTS',
    docs: 'man:cron(8)'
  },
  'rsyslog.service': {
    about: 'System Logging Service',
    exec: '/usr/sbin/rsyslogd -n -iNONE',
    who: 'rsyslogd'
  },
  'dbus.service': {
    about: 'D-Bus System Message Bus',
    exec: '@dbus-daemon @dbus-daemon --system --address=systemd: --nofork --nopidfile --systemd-activation --syslog-only',
    who: 'dbus-daemon',
    static: true
  },
  'systemd-resolved.service': {
    about: 'Network Name Resolution',
    exec: '/usr/lib/systemd/systemd-resolved',
    docs: 'man:systemd-resolved.service(8)'
  },
  'systemd-networkd.service': { about: 'Network Configuration', exec: '/usr/lib/systemd/systemd-networkd' },
  'systemd-networkd-wait-online.service': {
    about: 'Wait for Network to be Configured',
    exec: '/usr/lib/systemd/systemd-networkd-wait-online',
    once: true
  },
  'systemd-timesyncd.service': {
    about: 'Network Time Synchronization',
    exec: '/usr/lib/systemd/systemd-timesyncd'
  },
  'systemd-journald.service': {
    about: 'Journal Service',
    exec: '/usr/lib/systemd/systemd-journald',
    static: true
  },
  'systemd-logind.service': {
    about: 'User Login Management',
    exec: '/usr/lib/systemd/systemd-logind',
    static: true
  },
  'systemd-udevd.service': {
    about: 'Rule-based Manager for Device Events and Files',
    exec: '/usr/lib/systemd/systemd-udevd',
    static: true
  },
  'systemd-sysctl.service': {
    about: 'Apply Kernel Variables',
    exec: '/usr/lib/systemd/systemd-sysctl',
    static: true,
    once: true
  },
  'polkit.service': {
    about: 'Authorization Manager',
    exec: '/usr/lib/polkit-1/polkitd --no-debug',
    who: 'polkitd',
    static: true
  },
  'unattended-upgrades.service': {
    about: 'Unattended Upgrades Shutdown',
    exec: '/usr/bin/python3 /usr/share/unattended-upgrades/unattended-upgrade-shutdown --wait-for-signal',
    who: 'unattended-upgr'
  },
  'multipathd.service': {
    about: 'Device-Mapper Multipath Device Controller',
    exec: '/sbin/multipathd -d -s'
  },
  'snapd.service': { about: 'Snap Daemon', exec: '/usr/lib/snapd/snapd', packages: ['snapd'] },
  'ufw.service': { about: 'Uncomplicated firewall', exec: '/usr/lib/ufw/ufw-init start quiet', once: true },
  'apparmor.service': {
    about: 'Load AppArmor profiles',
    exec: '/lib/apparmor/apparmor.systemd reload',
    once: true
  },
  'cloud-init-local.service': {
    about: 'Cloud-init: Local Stage (pre-network)',
    exec: '/usr/bin/cloud-init init --local',
    once: true
  },
  'cloud-init.service': { about: 'Cloud-init: Network Stage', exec: '/usr/bin/cloud-init init', once: true },
  'cloud-config.service': {
    about: 'Cloud-init: Config Stage',
    exec: '/usr/bin/cloud-init modules --mode=config',
    once: true
  },
  'cloud-final.service': {
    about: 'Cloud-init: Final Stage',
    exec: '/usr/bin/cloud-init modules --mode=final',
    once: true
  },
  'nvidia-persistenced.service': {
    about: 'NVIDIA Persistence Daemon',
    exec: '/usr/bin/nvidia-persistenced --user nvidia-persistenced --no-persistence-mode --verbose',
    gpu: true,
    static: true
  },
  'nvidia-fabricmanager.service': {
    about: 'NVIDIA fabric manager service',
    exec: '/usr/bin/nv-fabricmanager -c /usr/share/nvidia/nvswitch/fabricmanager.cfg',
    who: 'nv-fabricmanager',
    packages: ['nvidia-fabricmanager-580', 'nvidia-fabricmanager']
  },
  'nvidia-dcgm.service': {
    about: 'NVIDIA DCGM service',
    exec: '/usr/bin/nv-hostengine -n --service-account nvidia-dcgm',
    who: 'nv-hostengine',
    packages: ['datacenter-gpu-manager', 'datacenter-gpu-manager-4-cuda13'],
    disabled: true
  },
  'docker.service': {
    about: 'Docker Application Container Engine',
    exec: '/usr/bin/dockerd -H fd:// --containerd=/run/containerd/containerd.sock',
    who: 'dockerd',
    packages: ['docker.io', 'docker-ce'],
    docs: 'https://docs.docker.com'
  },
  'docker.socket': {
    about: 'Docker Socket for the API',
    exec: '',
    type: 'socket',
    packages: ['docker.io', 'docker-ce']
  },
  'containerd.service': {
    about: 'containerd container runtime',
    exec: '/usr/bin/containerd',
    packages: ['docker.io', 'docker-ce', 'containerd', 'containerd.io']
  },
  'nginx.service': {
    about: 'A high performance web server and a reverse proxy server',
    exec: '/usr/sbin/nginx -g "daemon on; master_process on;"',
    packages: ['nginx'],
    docs: 'man:nginx(8)'
  },
  'apache2.service': {
    about: 'The Apache HTTP Server',
    exec: '/usr/sbin/apachectl start',
    packages: ['apache2']
  },
  'redis-server.service': {
    about: 'Advanced key-value store',
    exec: '/usr/bin/redis-server 127.0.0.1:6379',
    packages: ['redis-server']
  },
  'fail2ban.service': {
    about: 'Fail2Ban Service',
    exec: '/usr/bin/python3 /usr/bin/fail2ban-server -xf start',
    packages: ['fail2ban']
  },
  'atd.service': { about: 'Deferred execution scheduler', exec: '/usr/sbin/atd -f', packages: ['at'] },
  'sysstat.service': {
    about: 'Resets System Activity Logs',
    exec: '/usr/lib/sysstat/debian-sa1 --boot',
    packages: ['sysstat'],
    once: true
  },
  'mdmonitor.service': {
    about: 'MD array monitor',
    exec: '/sbin/mdadm --monitor --scan',
    packages: ['mdadm'],
    static: true
  },
  'irqbalance.service': {
    about: 'irqbalance daemon',
    exec: '/usr/sbin/irqbalance',
    packages: ['irqbalance']
  },
  'rpcbind.service': {
    about: 'RPC bind portmap service',
    exec: '/sbin/rpcbind -f -w',
    packages: ['rpcbind']
  },
  'ollama.service': { about: 'Ollama Service', exec: '/usr/local/bin/ollama serve', packages: ['ollama'] },
  'apt-daily.service': {
    about: 'Daily apt download activities',
    exec: '/usr/lib/apt/apt.systemd.daily update',
    static: true,
    disabled: true
  },
  'apt-daily-upgrade.service': {
    about: 'Daily apt upgrade and clean activities',
    exec: '/usr/lib/apt/apt.systemd.daily install',
    static: true,
    disabled: true
  },
  'fstrim.service': {
    about: 'Discard unused blocks on filesystems from /etc/fstab',
    exec: '/sbin/fstrim --listed-in /etc/fstab:/proc/self/mountinfo --verbose --quiet-unsupported',
    static: true,
    disabled: true
  },
  'logrotate.service': {
    about: 'Rotate log files',
    exec: '/usr/sbin/logrotate /etc/logrotate.conf',
    static: true,
    disabled: true
  },
  'apt-daily.timer': {
    about: 'Daily apt download activities',
    exec: '',
    type: 'timer',
    calendar: '*-*-* 6,18:00'
  },
  'apt-daily-upgrade.timer': {
    about: 'Daily apt upgrade and clean activities',
    exec: '',
    type: 'timer',
    calendar: '*-*-* 6:00'
  },
  'fstrim.timer': {
    about: 'Discard unused filesystem blocks once a week',
    exec: '',
    type: 'timer',
    calendar: 'weekly'
  },
  'logrotate.timer': { about: 'Daily rotation of log files', exec: '', type: 'timer', calendar: 'daily' },
  'motd-news.timer': { about: 'Message of the Day', exec: '', type: 'timer', calendar: '*-*-* 00,12:00:00' },
  'systemd-tmpfiles-clean.timer': {
    about: 'Daily Cleanup of Temporary Directories',
    exec: '',
    type: 'timer',
    calendar: '*-*-* 03:12:00',
    static: true
  },
  'multi-user.target': { about: 'Multi-User System', exec: '', type: 'target', static: true },
  'graphical.target': { about: 'Graphical Interface', exec: '', type: 'target', static: true },
  'network.target': { about: 'Network', exec: '', type: 'target', static: true },
  'network-online.target': { about: 'Network is Online', exec: '', type: 'target', static: true },
  'timers.target': { about: 'Timer Units', exec: '', type: 'target', static: true },
  'basic.target': { about: 'Basic System', exec: '', type: 'target', static: true },
  'default.target': { about: 'Graphical Interface', exec: '', type: 'target', static: true },
  'local-fs.target': { about: 'Local File Systems', exec: '', type: 'target', static: true },
  'sysinit.target': { about: 'System Initialization', exec: '', type: 'target', static: true }
};
const ALIAS: Record<string, string> = {
  'sshd.service': 'ssh.service',
  'dcgm.service': 'nvidia-dcgm.service',
  'syslog.service': 'rsyslog.service',
  'redis.service': 'redis-server.service'
};

export const unitName = (name: string): string => {
  const full = /\.(service|timer|target|socket|mount|path|slice|scope|swap)$/.test(name)
    ? name
    : `${name}.service`;
  return ALIAS[full] ?? full;
};

export function parseUnit(text: string, into: UnitFile['sections'] = {}): UnitFile['sections'] {
  let section = '';
  for (const raw of text.replace(/\\\n[ \t]*/g, ' ').split('\n')) {
    const line = raw.trim();
    if (!line || /^[#;]/.test(line)) continue;
    const head = /^\[(.+)\]$/.exec(line);
    if (head) {
      section = head[1];
      into[section] ??= {};
      continue;
    }
    const equals = line.indexOf('=');
    if (equals < 1 || !section) continue;
    const key = line.slice(0, equals).trim();
    const value = line.slice(equals + 1).trim();
    // An empty value throws away what came before.
    if (!value) into[section][key] = [];
    else (into[section][key] ??= []).push(value);
  }
  return into;
}

/** '5min', '1h 30s', '90', 'infinity' in milliseconds. */
export function span(text: string | undefined, fallback: number): number {
  if (!text) return fallback;
  if (text === 'infinity') return Infinity;
  const unit: Record<string, number> = {
    ms: 1,
    msec: 1,
    us: 0.001,
    s: 1000,
    sec: 1000,
    second: 1000,
    seconds: 1000,
    m: 60_000,
    min: 60_000,
    minute: 60_000,
    minutes: 60_000,
    h: 3_600_000,
    hr: 3_600_000,
    hour: 3_600_000,
    hours: 3_600_000,
    d: 86_400_000,
    day: 86_400_000,
    days: 86_400_000,
    w: 604_800_000,
    week: 604_800_000,
    weeks: 604_800_000
  };
  let total = 0;
  for (const [, n, u] of text.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]*)/gi))
    total += Number(n) * (unit[u.toLowerCase()] ?? 1000);
  return total;
}

/** Splits a command line of a unit: quotes and backslashes, but no shell. */
export function words(text: string): { word: string; quoted: boolean }[] {
  const out: { word: string; quoted: boolean }[] = [];
  let word = '';
  let open = '';
  let any = false;
  let quoted = false;
  const escapes: Record<string, string> = { n: '\n', t: '\t', s: ' ', r: '\r' };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length) {
      word += escapes[text[++i]] ?? text[i];
      any = true;
    } else if (open) {
      if (c === open) open = '';
      else word += c;
    } else if ((c === '"' || c === "'") && !word) {
      open = c;
      any = quoted = true;
    } else if (/\s/.test(c)) {
      if (any) out.push({ word, quoted });
      word = '';
      any = quoted = false;
    } else {
      word += c;
      any = true;
    }
  }
  if (any) out.push({ word, quoted });
  return out;
}

export const EXIT_NAMES: Record<number, string> = {
  0: 'SUCCESS',
  1: 'FAILURE',
  2: 'INVALIDARGUMENT',
  3: 'NOTIMPLEMENTED',
  4: 'NOPERMISSION',
  5: 'NOTINSTALLED',
  200: 'CHDIR',
  203: 'EXEC',
  209: 'STDOUT',
  216: 'GROUP',
  217: 'USER'
};
const signalName = (n: number): string => Object.entries(SIGNALS).find(([, v]) => v === n)?.[0] ?? String(n);

/** systemd of one machine. */
export class Units {
  private readonly cache = new Map<string, { file: UnitFile | null; stamp: string }>();
  private readonly running = new Map<string, Running>();
  private readonly waiting = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly starts = new Map<string, Ms[]>();
  /** Units made on the spot by systemd-run. */
  private readonly transient = new Map<string, UnitFile>();
  /** systemctl set-environment */
  readonly environment: Record<string, string> = {};

  constructor(private readonly host: Host) {}

  /* ------------------------------------------------------ unit files ---------------------------------------------- */

  private readonly dirs = [
    '/etc/systemd/system',
    '/run/systemd/system',
    '/usr/local/lib/systemd/system',
    '/usr/lib/systemd/system'
  ];

  private async read(name: string): Promise<{ file: UnitFile; stamp: string } | null> {
    const { fs } = this.host;
    const template = name.replace(/@[^.]+(\.\w+)$/, '@$1');
    for (const candidate of [...new Set([name, template])])
      for (const dir of this.dirs) {
        const path = `${dir}/${candidate}`;
        const stat = await fs.stat(path).catch(() => null);
        if (!stat || stat.type === 'dir') continue;
        const text = await fs.readText(path);
        const sections = parseUnit(text);
        let stamp = `${path}:${stat.mtime}:${stat.size}`;
        const dropIns: string[] = [];
        for (const place of this.dirs) {
          if (!(await fs.isDir(`${place}/${name}.d`))) continue;
          for (const entry of await fs.list(`${place}/${name}.d`)) {
            if (!entry.name.endsWith('.conf')) continue;
            parseUnit(await fs.readText(entry.path), sections);
            dropIns.push(entry.path);
            stamp += `:${entry.path}:${entry.mtime}:${entry.size}`;
          }
        }
        return {
          file: { name, path: stat.path === '/dev/null' ? '/dev/null' : path, dropIns, text, sections },
          stamp
        };
      }
    return null;
  }

  /** The unit as systemd knows it: read when first used and again with daemon-reload. */
  async file(name: string): Promise<UnitFile | null> {
    const made = this.transient.get(name);
    if (made) return made;
    const known = this.cache.get(name);
    if (known?.file) return known.file;
    const found = await this.read(name);
    if (found) this.cache.set(name, found);
    return found?.file ?? null;
  }
  /** The file is not what systemd read any more. */
  async stale(name: string): Promise<boolean> {
    const known = this.cache.get(name);
    if (!known) return false;
    return (await this.read(name))?.stamp !== known.stamp;
  }
  reload(): void {
    this.cache.clear();
  }
  own(name: string): OwnService | undefined {
    const unit = OWN[name];
    if (!unit) return undefined;
    if (unit.gpu && !this.host.machine?.gpuCount) return undefined;
    return !unit.packages || unit.packages.some((p) => this.host.hasPackage(p)) ? unit : undefined;
  }
  async exists(name: string): Promise<boolean> {
    return !!this.own(name) || !!(await this.file(name));
  }
  /** Names of every unit file there is. */
  async names(): Promise<string[]> {
    const names = new Set(Object.keys(OWN).filter((n) => this.own(n)));
    for (const dir of this.dirs)
      if (await this.host.fs.isDir(dir))
        for (const { name } of await this.host.fs.list(dir))
          if (/\.(service|timer|target|socket|mount|path)$/.test(name)) names.add(name);
    for (const name of this.transient.keys()) names.add(name);
    for (const name of Object.keys(this.host.record.units ?? {}))
      if (await this.exists(name)) names.add(name);
    return [...names].sort();
  }

  async masked(name: string): Promise<boolean> {
    const stat = await this.host.fs.stat(`/etc/systemd/system/${name}`, { follow: false }).catch(() => null);
    return stat?.link === '/dev/null';
  }
  /** Links in /etc/systemd/system/*.wants decide. */
  async enabled(name: string): Promise<'enabled' | 'disabled' | 'static' | 'masked' | 'transient'> {
    if (this.transient.has(name)) return 'transient';
    if (await this.masked(name)) return 'masked';
    const own = this.own(name);
    const file = await this.file(name);
    if (own && !file) {
      if (own.static) return 'static';
      return (this.host.record.kernel?.[`unit:${name}`] ??
        (own.disabled ? 'disabled' : 'enabled')) as 'enabled';
    }
    if (!file) return 'disabled';
    const install = file.sections.Install;
    if (!install) return 'static';
    for (const target of this.wantedBy(file))
      if (await this.host.fs.stat(`${target}/${name}`, { follow: false })) return 'enabled';
    return 'disabled';
  }
  private wantedBy(file: UnitFile): string[] {
    const install = file.sections.Install ?? {};
    return [
      ...(install.WantedBy ?? []).flatMap((w) => w.split(/\s+/)).map((t) => `/etc/systemd/system/${t}.wants`),
      ...(install.RequiredBy ?? [])
        .flatMap((w) => w.split(/\s+/))
        .map((t) => `/etc/systemd/system/${t}.requires`)
    ];
  }
  /** Returns the lines systemctl prints. */
  async setEnabled(name: string, on: boolean): Promise<string[]> {
    const { fs } = this.host;
    const file = await this.file(name);
    if (!file) {
      const own = this.own(name);
      if (!own || own.static) return [];
      const before = await this.enabled(name);
      this.host.update(
        (r) => void (r.kernel = { ...r.kernel, [`unit:${name}`]: on ? 'enabled' : 'disabled' })
      );
      if (before === (on ? 'enabled' : 'disabled')) return [];
      const link = `/etc/systemd/system/${own.type === 'timer' ? 'timers' : 'multi-user'}.target.wants/${name}`;
      return [on ? `Created symlink ${link} → /usr/lib/systemd/system/${name}.` : `Removed "${link}".`];
    }
    const lines: string[] = [];
    for (const dir of this.wantedBy(file)) {
      const link = `${dir}/${name}`;
      const there = await fs.stat(link, { follow: false });
      if (on && !there) {
        await fs.mkdir(dir, { parents: true });
        await fs.symlink(file.path, link);
        lines.push(`Created symlink ${link} → ${file.path}.`);
      } else if (!on && there) {
        await fs.rm(link);
        lines.push(`Removed "${link}".`);
      }
    }
    for (const alias of file.sections.Install?.Alias?.flatMap((a) => a.split(/\s+/)) ?? []) {
      const link = `/etc/systemd/system/${alias}`;
      const there = await fs.stat(link, { follow: false });
      if (on && !there) {
        await fs.symlink(file.path, link);
        lines.push(`Created symlink ${link} → ${file.path}.`);
      } else if (!on && there?.link) await fs.rm(link);
    }
    return lines;
  }

  /* -------------------------------------------------------- state ------------------------------------------------- */

  state(name: string): UnitRecord {
    const own = this.own(name);
    const known = this.host.record.units?.[name];
    if (known) return known;
    if (own) {
      const off =
        this.host.record.services[name.replace(/\.service$/, '')] === 'inactive' || (own.disabled ?? false);
      return { active: off ? 'inactive' : 'active', since: this.host.bootedAt + 4000 + (hash(name) % 3000) };
    }
    return { active: 'inactive', since: 0 };
  }
  private set(name: string, patch: Partial<UnitRecord>): void {
    this.host.update((r) => {
      const units = (r.units ??= {});
      units[name] = { ...(units[name] ?? { active: 'inactive', since: 0 }), ...patch };
    });
  }
  sub(name: string): string {
    const { active, result } = this.state(name);
    const own = this.own(name);
    if (active === 'active') {
      if (name.endsWith('.timer')) return 'waiting';
      if (name.endsWith('.target')) return 'active';
      if (name.endsWith('.socket')) return 'running';
      if (own?.once || (!own && !this.running.has(name))) return 'exited';
      return 'running';
    }
    if (active === 'activating') return this.waiting.has(name) ? 'auto-restart' : 'start';
    if (active === 'deactivating') return 'stop-sigterm';
    return active === 'failed' ? 'failed' : result ? 'dead' : 'dead';
  }
  pid(name: string): number | undefined {
    const running = this.running.get(name);
    if (running) return running.entry?.pid;
    const own = this.own(name);
    return own && !own.once && own.exec && this.state(name).active === 'active'
      ? 700 + (hash(name) % 400)
      : undefined;
  }
  jobOf(name: string): Job | undefined {
    return this.running.get(name)?.job;
  }

  /* ------------------------------------------------------- running ------------------------------------------------ */

  private one(file: UnitFile, section: string, key: string): string | undefined {
    return file.sections[section]?.[key]?.at(-1);
  }
  private specifiers(
    text: string,
    file: UnitFile,
    user: { name: string; home: string; uid: number }
  ): string {
    const instance = /@([^.]*)\./.exec(file.name)?.[1] ?? '';
    const values: Record<string, string> = {
      n: file.name,
      N: file.name.replace(/\.\w+$/, ''),
      p: file.name.replace(/@.*|\.\w+$/, ''),
      i: instance.replace(/-/g, '/').replace(/\\x2d/g, '-'),
      I: instance,
      u: user.name,
      U: String(user.uid),
      h: user.home,
      H: this.host.name,
      t: '/run',
      S: '/var/lib',
      L: '/var/log',
      C: '/var/cache',
      m: this.host.journal.machineId,
      '%': '%'
    };
    return text.replace(/%([a-zA-Z%])/g, (all, c: string) => values[c] ?? all);
  }

  /** Why a start is refused, as systemctl prints it; null when it is under way or done. */
  async start(name: string, options: { from?: string; again?: boolean } = {}): Promise<string | null> {
    const { host } = this;
    if (await this.masked(name)) return `Failed to start ${name}: Unit ${name} is masked.`;
    const file = await this.file(name);
    const own = this.own(name);
    if (!file) {
      if (!own) return `Failed to start ${name}: Unit ${name} not found.`;
      if (this.state(name).active !== 'active') {
        host.update((r) => void (r.services[name.replace(/\.service$/, '')] = 'active'));
        this.set(name, { active: 'active', since: clock.now(), result: undefined });
        host.journal.systemd(name, `Started ${name} - ${own.about}.`);
      }
      return null;
    }
    const about = this.about(name, file);
    if (this.running.has(name) || (this.state(name).active === 'active' && !name.endsWith('.service')))
      return null;
    for (const [key, values] of Object.entries(file.sections.Unit ?? {}))
      if (key === 'ConditionPathExists' || key === 'AssertPathExists')
        for (const raw of values) {
          const wanted = raw.replace(/^\|?!?/, '');
          if ((await host.fs.exists(wanted)) === /^\|?!/.test(raw)) {
            host.journal.systemd(
              name,
              `${name} - ${about} was skipped because of an unmet condition check (${key}=${raw}).`
            );
            return null;
          }
        }
    for (const key of ['Requires', 'Wants', 'BindsTo'])
      for (const other of (file.sections.Unit?.[key] ?? []).flatMap((v) => v.split(/\s+/))) {
        if (this.state(other).active === 'active') continue;
        if (!(await this.exists(other))) {
          if (key === 'Wants') continue;
          return `Failed to start ${name}: Unit ${other} not found.`;
        }
        const problem = await this.start(other);
        if (problem && key !== 'Wants')
          return `A dependency job for ${name} failed. See 'journalctl -xe' for details.`;
      }
    if (name.endsWith('.timer')) {
      this.set(name, { active: 'active', since: clock.now(), startedAt: clock.now(), firedAt: undefined });
      host.journal.systemd(name, `Started ${name} - ${about}.`);
      return null;
    }
    if (!name.endsWith('.service')) {
      this.set(name, { active: 'active', since: clock.now() });
      host.journal.systemd(name, `Reached target ${name} - ${about}.`);
      return null;
    }
    const type = this.one(file, 'Service', 'Type') ?? 'simple';
    if (!file.sections.Service?.ExecStart?.length && type !== 'oneshot') {
      host.journal.systemd(
        name,
        `${name}: Service has no ExecStart=, ExecStop=, or SuccessAction=. Refusing.`,
        3
      );
      return `Failed to start ${name}: Unit ${name} has a bad unit file setting.\nSee system logs and 'systemctl status ${name}' for details.`;
    }
    const timer = this.waiting.get(name);
    clearTimeout(timer);
    this.waiting.delete(name);
    if (!options.again) this.starts.delete(name);
    // Too many starts in a short time are given up on.
    const window = span(
      this.one(file, 'Unit', 'StartLimitIntervalSec') ??
        this.one(file, 'Unit', 'StartLimitInterval') ??
        this.one(file, 'Service', 'StartLimitInterval'),
      10 * SECOND
    );
    const burst = Number(
      this.one(file, 'Unit', 'StartLimitBurst') ?? this.one(file, 'Service', 'StartLimitBurst') ?? 5
    );
    const recent = (this.starts.get(name) ?? []).filter((t) => t > performance.now() - window);
    if (window > 0 && recent.length >= burst) {
      host.journal.systemd(name, `${name}: Start request repeated too quickly.`, 4);
      host.journal.systemd(name, `${name}: Failed with result 'start-limit-hit'.`, 4);
      host.journal.systemd(name, `Failed to start ${name} - ${about}.`, 3);
      this.set(name, { active: 'failed', since: clock.now(), result: 'start-limit-hit' });
      return failed(name);
    }
    this.starts.set(name, [...recent, performance.now()]);

    if (!options.again) this.set(name, { restarts: 0 });
    return this.launch(file, about, type);
  }

  about(name: string, file?: UnitFile | null): string {
    const text = file ? this.one(file, 'Unit', 'Description') : undefined;
    return text ?? this.own(name)?.about ?? name;
  }

  private async launch(file: UnitFile, about: string, type: string): Promise<string | null> {
    const { host } = this;
    const { name } = file;
    const service = file.sections.Service ?? {};
    const job = new Job(name);
    job.pgid = host.newPid();
    host.jobs.add(job);
    let over!: () => void;
    const running: Running = {
      job,
      stopping: false,
      done: new Promise((resolve) => (over = resolve)),
      children: new Set()
    };
    this.running.set(name, running);
    const oneshot = type === 'oneshot';
    this.set(name, { active: 'activating', since: clock.now(), startedAt: clock.now(), result: undefined });
    if (oneshot) host.journal.systemd(name, `Starting ${name} - ${about}...`);

    const end = (code: number, killed: number | null, why?: string): Promise<void> =>
      this.ended(file, about, running, code, killed, why).finally(over);

    const login = this.one(file, 'Service', 'User');
    const account = host.accounts.find(login ?? 'root');
    if (!account) {
      host.journal.add({
        unit: name,
        who: `(${execName(service.ExecStart?.[0])})`,
        pid: job.pgid,
        text: `${name}: Failed to determine user credentials: No such process`,
        level: 3
      });
      void end(217, null);
      return failed(name);
    }
    const env = await this.environmentOf(file, account).catch((error: unknown) =>
      String((error as Error).message)
    );
    if (typeof env === 'string') {
      host.journal.systemd(name, `${name}: Failed to load environment files: ${env}`, 4);
      host.journal.systemd(name, `${name}: Failed to run 'start' task: ${env}`, 4);
      void end(1, null, 'resources');
      return failed(name);
    }
    const directory = this.one(file, 'Service', 'WorkingDirectory');
    const optional = directory?.startsWith('-');
    let cwd = this.specifiers(directory?.replace(/^-/, '') ?? '/', file, account);
    if (cwd === '~') cwd = account.home;
    if (!(await host.fs.isDir(cwd))) {
      if (optional) cwd = '/';
      else {
        host.journal.add({
          unit: name,
          who: `(${execName(service.ExecStart?.[0])})`,
          pid: job.pgid,
          text: `${name}: Changing to the requested working directory failed: No such file or directory`,
          level: 3
        });
        void end(200, null);
        return failed(name);
      }
    }
    for (const [key, base] of [
      ['RuntimeDirectory', '/run'],
      ['StateDirectory', '/var/lib'],
      ['CacheDirectory', '/var/cache'],
      ['LogsDirectory', '/var/log']
    ])
      for (const dir of (service[key] ?? []).flatMap((v) => v.split(/\s+/))) {
        const path = `${base}/${this.specifiers(dir, file, account)}`;
        await host.fs.mkdir(path, { parents: true });
        await host.fs.note(path, { owner: account.name });
      }

    const { Shell } = await import('../lang/shell');
    const shell = new Shell(host, { cwd, env, user: account.name, size: { cols: 80, rows: 24 } });
    const outputs: Writer[] = [];
    const output = async (
      key: 'StandardOutput' | 'StandardError',
      fallback: Writer | null
    ): Promise<Writer> => {
      const spec =
        this.one(file, 'Service', key) ?? (key === 'StandardError' && fallback ? 'inherit' : 'journal');
      if (spec === 'null') return devNull;
      if (spec === 'inherit' && fallback) return fallback;
      const target = /^(append|file|truncate):(.*)$/.exec(spec);
      const who = this.one(file, 'Service', 'SyslogIdentifier') ?? execName(service.ExecStart?.[0]);
      const writer = target
        ? await shell.openFile(this.specifiers(target[2], file, account), target[1] !== 'truncate')
        : host.journal.writer(name, who, () => running.entry?.pid ?? job.pgid);
      outputs.push(writer);
      return writer;
    };
    let stdout: Writer;
    let stderr: Writer;
    try {
      stdout = await output('StandardOutput', null);
      const same = this.one(file, 'Service', 'StandardError') === this.one(file, 'Service', 'StandardOutput');
      stderr = same ? stdout : await output('StandardError', stdout);
    } catch (error) {
      host.journal.add({
        unit: name,
        who: `(${execName(service.ExecStart?.[0])})`,
        pid: job.pgid,
        text: `${name}: Failed to set up standard output: ${(error as Error).message}`,
        level: 3
      });
      void end(209, null);
      return failed(name);
    }
    const run = async (line: string): Promise<{ code: number; killed: number | null; forgiven: boolean }> => {
      const prefix = /^[-@:+!|]*/.exec(line)?.[0] ?? '';
      const argv: string[] = [];
      for (const { word, quoted } of words(line.slice(prefix.length))) {
        const text = this.specifiers(word, file, account);
        const whole = /^\$([A-Za-z_]\w*)$/.exec(text);
        if (whole && !quoted) {
          argv.push(...(env[whole[1]] ?? '').split(/\s+/).filter(Boolean));
          continue;
        }
        argv.push(
          text.replace(/\$\$|\$\{([A-Za-z_]\w*)\}/g, (all, v: string) =>
            all === '$$' ? '$' : (env[v] ?? '')
          )
        );
      }
      if (prefix.includes('@')) argv.splice(1, 1);
      const forgiven = prefix.includes('-');
      const found = await shell.which(argv[0], env.PATH);
      const stat = found ? await host.fs.stat(found) : null;
      if (!found || !stat || !(stat.mode & 0o111)) {
        host.journal.add({
          unit: name,
          who: `(${execName(argv[0])})`,
          pid: job.pgid,
          text: `${name}: Unable to locate executable '${argv[0]}': ${stat ? 'Permission denied' : 'No such file or directory'}`,
          level: 3
        });
        host.journal.add({
          unit: name,
          who: `(${execName(argv[0])})`,
          pid: job.pgid,
          text: `${name}: Failed at step EXEC spawning ${argv[0]}: ${stat ? 'Permission denied' : 'No such file or directory'}`,
          level: 3
        });
        return { code: 203, killed: null, forgiven };
      }
      const work = shell.execute(argv, { stdin: new TextReader(''), stdout, stderr }, job, { env, cwd });
      // Scripts are read by the shell itself and have no process of their own yet.
      const entry =
        (await Promise.race([
          work.then(
            () => undefined,
            () => undefined
          ),
          new Promise<void>((resolve) => setTimeout(resolve, 30))
        ]).then(() => host.processOf(job))) ??
        host.addProcess({ command: argv.join(' '), user: account.name, job, state: 'Ss' });
      running.entry = entry;
      try {
        return { code: await job.race(work), killed: null, forgiven };
      } catch (error) {
        if (error instanceof Killed) return { code: 128 + error.signal, killed: error.signal, forgiven };
        // `exit` in a script.
        const { status } = error as { status?: unknown };
        return { code: typeof status === 'number' ? status : 1, killed: null, forgiven };
      } finally {
        host.unregister(entry);
      }
    };

    const before = async (): Promise<boolean> => {
      for (const key of ['ExecStartPre', 'ExecStart'] as const) {
        if (key === 'ExecStart' && !oneshot) return true;
        for (const line of service[key] ?? []) {
          const { code, killed, forgiven } = await run(line);
          if (code && !forgiven) {
            if (key === 'ExecStartPre')
              host.journal.systemd(
                name,
                `${name}: Control process exited, code=exited, status=${code}/${EXIT_NAMES[code] ?? 'n/a'}`,
                5
              );
            await end(code, killed, key === 'ExecStartPre' && !killed ? 'exit-code' : undefined);
            return false;
          }
        }
      }
      return true;
    };
    const close = async (): Promise<void> => {
      for (const writer of outputs) await writer.close();
    };
    const post = async (): Promise<void> => {
      for (const line of service.ExecStartPost ?? []) await run(line).catch(() => undefined);
    };

    if (oneshot) {
      const good = await before();
      if (good) await post();
      await close();
      if (!good) return failed(name);
      const stays = /^(yes|true|1|on)$/i.test(this.one(file, 'Service', 'RemainAfterExit') ?? '');
      await end(0, null, stays ? 'remains' : undefined);
      return null;
    }
    if (!(await before())) {
      await close();
      return failed(name);
    }
    const main = run(service.ExecStart?.[0] ?? '');
    this.set(name, { active: 'active', since: clock.now(), startedAt: clock.now() });
    host.journal.systemd(name, `Started ${name} - ${about}.`);
    void main.then(async ({ code, killed, forgiven }) => {
      await close();
      await end(forgiven ? 0 : code, killed);
    });
    if (service.ExecStartPost?.length) void post();
    // What cannot even be found fails before systemctl returns to somebody who asks right after.
    await new Promise((resolve) => setTimeout(resolve, 40));
    return type === 'simple' ? null : this.state(name).active === 'failed' ? failed(name) : null;
  }

  private async environmentOf(
    file: UnitFile,
    account: { name: string; home: string; shell: string; uid: number }
  ): Promise<Record<string, string>> {
    const service = file.sections.Service ?? {};
    const env: Record<string, string> = {
      LANG: 'C.UTF-8',
      PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin',
      ...(service.User
        ? { HOME: account.home, LOGNAME: account.name, USER: account.name, SHELL: account.shell }
        : { HOME: '/root' }),
      INVOCATION_ID: this.host.journal.machineId,
      SYSTEMD_EXEC_PID: '1',
      ...this.environment
    };
    for (const line of service.Environment ?? [])
      for (const { word } of splitAssignments(this.specifiers(line, file, account))) {
        const equals = word.indexOf('=');
        if (equals > 0) env[word.slice(0, equals)] = word.slice(equals + 1);
      }
    for (const raw of service.EnvironmentFile ?? []) {
      const path = this.specifiers(raw.replace(/^-/, ''), file, account);
      const text = await this.host.fs.readText(path).catch(() => null);
      if (text === null) {
        if (raw.startsWith('-')) continue;
        throw new Error('No such file or directory');
      }
      for (const line of text.split('\n')) {
        const found = /^\s*(?:export\s+)?([A-Za-z_]\w*)=(.*?)\s*$/.exec(line);
        if (found && !/^\s*[#;]/.test(line)) env[found[1]] = found[2].replace(/^(["'])([\s\S]*)\1$/, '$2');
      }
    }
    return env;
  }

  /** The main process is gone: note how, and start it again when the unit wants that. */
  private async ended(
    file: UnitFile,
    about: string,
    running: Running,
    code: number,
    killed: number | null,
    why?: string
  ): Promise<void> {
    const { host } = this;
    const { name } = file;
    if (this.running.get(name) !== running) return;
    this.running.delete(name);
    host.jobs.delete(running.job);
    running.job.done(code);
    if (why === 'remains') {
      this.set(name, { active: 'active', since: clock.now(), result: 'exited 0' });
      host.journal.systemd(name, `Finished ${name} - ${about}.`);
      return;
    }
    const oneshot = this.one(file, 'Service', 'Type') === 'oneshot';
    const extra = (file.sections.Service?.SuccessExitStatus ?? []).flatMap((v) => v.split(/\s+/));
    const clean = killed
      ? [SIGNALS.HUP, SIGNALS.INT, SIGNALS.TERM, SIGNALS.PIPE].includes(killed)
      : code === 0 || extra.includes(String(code)) || (running.stopping && code === 143);
    if (killed && !(running.stopping && clean))
      host.journal.systemd(
        name,
        `${name}: Main process exited, code=killed, status=${killed}/${signalName(killed)}`,
        clean ? 5 : 4
      );
    else if (!killed && code && why !== 'resources')
      host.journal.systemd(
        name,
        `${name}: Main process exited, code=exited, status=${code}/${EXIT_NAMES[code] ?? 'n/a'}`,
        5
      );
    const result = why ?? (clean ? undefined : killed ? 'signal' : 'exit-code');
    if (result) host.journal.systemd(name, `${name}: Failed with result '${result}'.`, 4);
    else if (!oneshot || running.stopping) host.journal.systemd(name, `${name}: Deactivated successfully.`);
    if (running.stopping) host.journal.systemd(name, `Stopped ${name} - ${about}.`);
    else if (oneshot)
      host.journal.systemd(
        name,
        result ? `Failed to start ${name} - ${about}.` : `Finished ${name} - ${about}.`,
        result ? 3 : 6
      );
    const note = killed ? `killed ${killed}` : `exited ${code}`;
    const policy = this.one(file, 'Service', 'Restart') ?? 'no';
    const again =
      !running.stopping &&
      host.trouble === null &&
      (policy === 'always' ||
        (policy === 'on-success' && clean) ||
        (policy === 'on-failure' && !clean) ||
        (policy === 'on-abnormal' && !!killed && !clean));
    this.set(name, {
      active: again ? 'activating' : result ? 'failed' : 'inactive',
      since: clock.now(),
      result: note
    });
    if (!again) return;
    const wait = Math.max(100, span(this.one(file, 'Service', 'RestartSec'), 100));
    const restarts = (this.state(name).restarts ?? 0) + 1;
    this.waiting.set(
      name,
      setTimeout(
        () => {
          this.waiting.delete(name);
          if (host.trouble !== null) return;
          this.set(name, { restarts });
          host.journal.systemd(name, `${name}: Scheduled restart job, restart counter is at ${restarts}.`);
          void this.start(name, { again: true });
        },
        Math.min(wait, 2 ** 31 - 1)
      )
    );
  }

  /** Stops a unit and waits until it is gone. */
  async stop(name: string): Promise<string | null> {
    const { host } = this;
    if (!(await this.exists(name))) return `Failed to stop ${name}: Unit ${name} not loaded.`;
    const file = await this.file(name);
    const about = this.about(name, file);
    clearTimeout(this.waiting.get(name));
    const waited = this.waiting.delete(name);
    const running = this.running.get(name);
    if (!running) {
      if (this.state(name).active === 'active' || waited) {
        if (!file) host.update((r) => void (r.services[name.replace(/\.service$/, '')] = 'inactive'));
        this.set(name, { active: 'inactive', since: clock.now() });
        host.journal.systemd(
          name,
          `${name.endsWith('.target') ? 'Stopped target' : 'Stopped'} ${name} - ${about}.`
        );
      }
      return null;
    }
    running.stopping = true;
    this.set(name, { active: 'deactivating' });
    host.journal.systemd(name, `Stopping ${name} - ${about}...`);
    const service = file?.sections.Service ?? {};
    if (service.ExecStop?.length) {
      const { Shell } = await import('../lang/shell');
      const shell = new Shell(host, {
        cwd: '/',
        env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', MAINPID: String(running.entry?.pid ?? '') }
      });
      for (const line of service.ExecStop) {
        const job = new Job(line);
        const argv = words(line.replace(/^[-@:+!]*/, '')).map((w) =>
          w.word.replace(/\$\{?MAINPID\}?/g, String(running.entry?.pid ?? ''))
        );
        const log = host.journal.writer(name, execName(argv[0]), () => job.pgid);
        await shell.supervise(job, () =>
          shell.execute(argv, { stdin: new TextReader(''), stdout: log, stderr: log }, job)
        );
      }
    }
    const signal = signalNumber(service.KillSignal?.at(-1) ?? 'TERM') ?? SIGNALS.TERM;
    const limit = span(service.TimeoutStopSec?.at(-1) ?? service.TimeoutSec?.at(-1), 90 * SECOND);
    running.job.kill(signal);
    const late = setTimeout(
      () => {
        host.journal.systemd(name, `${name}: State 'stop-sigterm' timed out. Killing.`, 4);
        running.job.kill(SIGNALS.KILL);
      },
      Math.min(limit, 2 ** 31 - 1)
    );
    await running.done;
    clearTimeout(late);
    return null;
  }

  kill(name: string, signal: number): void {
    this.running.get(name)?.job.kill(signal);
  }
  resetFailed(name?: string): void {
    this.host.update((r) => {
      for (const [unit, state] of Object.entries(r.units ?? {}))
        if ((!name || unit === name) && state.active === 'failed')
          Object.assign(state, { active: 'inactive', result: undefined });
    });
    if (name) this.starts.delete(name);
    else this.starts.clear();
  }

  /** systemd-run: a unit that exists as long as it runs. */
  async run(name: string, sections: UnitFile['sections']): Promise<string | null> {
    this.transient.set(name, {
      name,
      path: `/run/systemd/transient/${name}`,
      dropIns: [],
      text: '',
      sections
    });
    return this.start(name);
  }
  forget(name: string): void {
    this.transient.delete(name);
  }

  /* -------------------------------------------------------- timers ------------------------------------------------ */

  /** When a timer fires next. */
  async next(name: string): Promise<Ms | null> {
    const own = this.own(name);
    const state = this.state(name);
    if (state.active !== 'active') return null;
    const file = await this.file(name);
    const now = clock.now();
    const section = file?.sections.Timer ?? { OnCalendar: [own?.calendar ?? 'daily'] };
    const unit = section.Unit?.at(-1) ?? name.replace(/\.timer$/, '.service');
    const target = this.state(unit);
    const times: Ms[] = [];
    const add = (base: Ms | undefined, key: string): void => {
      for (const text of section[key] ?? []) {
        const at = (base ?? 0) + span(text, 0);
        // A moment that has passed counts once, unless it was used already.
        if (base && (at > now || !state.firedAt || state.firedAt < at)) times.push(at);
      }
    };
    add(this.host.bootedAt, 'OnBootSec');
    add(this.host.bootedAt, 'OnStartupSec');
    add(state.startedAt, 'OnActiveSec');
    add(target.startedAt, 'OnUnitActiveSec');
    add(target.active === 'active' ? undefined : target.since, 'OnUnitInactiveSec');
    for (const text of section.OnCalendar ?? []) {
      const spec = parseCalendar(text);
      const at = spec && nextElapse(spec, Math.max(state.firedAt ?? 0, state.startedAt ?? state.since));
      if (at) times.push(at);
    }
    return times.length ? Math.min(...times) : null;
  }

  /** Every few seconds while the world runs. */
  async tick(): Promise<void> {
    const now = clock.now();
    for (const [name, state] of Object.entries(this.host.record.units ?? {})) {
      if (!name.endsWith('.timer') || state.active !== 'active') continue;
      const file = await this.file(name);
      if (!file) continue;
      const at = await this.next(name);
      if (at === null || at > now) continue;
      this.set(name, { firedAt: now });
      void this.start(file.sections.Timer?.Unit?.at(-1) ?? name.replace(/\.timer$/, '.service'));
    }
  }

  /** The page was opened again: what ran when it was closed was cut off, and systemd brings it back. */
  async resume(): Promise<void> {
    for (const [name, state] of Object.entries(this.host.record.units ?? {})) {
      if (this.running.has(name) || !name.endsWith('.service')) continue;
      const file = await this.file(name);
      if (!file || !/^(active|activating|deactivating)$/.test(state.active) || state.result === 'exited 0')
        continue;
      const restarts = (state.restarts ?? 0) + 1;
      this.host.journal.systemd(name, `${name}: Main process exited, code=killed, status=9/KILL`, 4);
      this.host.journal.systemd(name, `${name}: Scheduled restart job, restart counter is at ${restarts}.`);
      this.set(name, { active: 'inactive', restarts });
      void this.start(name, { again: true });
    }
  }

  /** Start of the machine: nothing runs yet, and enabled units come up by themselves. */
  async boot(): Promise<void> {
    this.host.update((r) => {
      for (const unit of Object.values(r.units ?? {}))
        Object.assign(unit, { active: 'inactive', result: undefined, restarts: 0, firedAt: undefined });
    });
    for (const name of await this.names()) {
      if (!(await this.file(name)) || (await this.enabled(name)) !== 'enabled') continue;
      void this.start(name);
    }
  }

  /** The machine is off. */
  down(): void {
    for (const timer of this.waiting.values()) clearTimeout(timer);
    this.waiting.clear();
    this.running.clear();
  }
}

const execName = (line: string | undefined): string =>
  (words((line ?? '').replace(/^[-@:+!|]*/, ''))[0]?.word ?? 'exec').split('/').pop()?.slice(0, 15) ?? 'exec';

/** Environment="A=b c" D=e: quotes may start in the middle of a word. */
function splitAssignments(text: string): { word: string }[] {
  const out: { word: string }[] = [];
  let word = '';
  let open = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length) word += text[++i];
    else if (open) {
      if (c === open) open = '';
      else word += c;
    } else if (c === '"' || c === "'") open = c;
    else if (/\s/.test(c)) {
      if (word) out.push({ word });
      word = '';
    } else word += c;
  }
  if (word) out.push({ word });
  return out;
}

const failed = (name: string): string =>
  `Job for ${name} failed because the control process exited with error code.\nSee "systemctl status ${name}" and "journalctl -xeu ${name}" for details.`;
