import { clock, HOUR } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { containerVolume, PERSONAL } from '@/contracts/runtime';
import { getPlayer } from '@/world/player';
import { SIGNALS } from './errors';
import { Fs } from './fs';
import { Accounts } from './accounts';
import { Journal } from './journal';
import { Kernel } from './kernel';
import { SEED_MODES } from './server-files';
import { attrsOf, dropAttrs, setAttr, shellState } from './state';
import { Storage } from './storage';
import { Units } from './units';
import { isBase, loadCommands, packagesWith } from './commands';
import { debianPython, UBUNTU_SERVER } from './debian-python';
import { APT, COMMAND_PACKAGE, PIP_COMMANDS, PREINSTALLED, TOOL_COMMANDS } from './packages';
import { loadSettings } from './settings';
import { seedFiles, systemFiles } from './system-files';
import { BOOTSTRAP, commandNotFound, packageOf, pythonPackages } from '../programs/termux/repo';
import type { GpuSku, Machine } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';
import type { Daemon, HostRecord } from './state';
import type { Job } from './job';
import type { Proc } from './proc';

/** 'workspace' is a plain container for editing something that has no machine (a site's source). */
export type HostKind = 'pod' | 'owned' | 'notebook' | 'phone' | 'workspace';

export interface HostSpec {
  machineId?: Id;
  volume: string;
  user: string;
  host: string;
}

export interface DiskUse {
  device: string;
  type: string;
  at: string;
  size: number;
  used: number;
  /** Kept back for root by ext4. */
  reserved?: number;
}

export interface ProcessEntry {
  pid: number;
  /** The process that started it. */
  ppid?: number;
  user: string;
  command: string;
  tty: string;
  startedAt: Ms;
  /** Percent of one core. */
  cpu: number;
  memoryMb: number;
  state: string;
  job?: Job;
  /** Compute work or daemon behind the entry. */
  workId?: Id;
  daemon?: Daemon;
  system?: boolean;
}

const CPUS = [
  { model: 'AMD EPYC 7763 64-Core Processor', mhz: 2450, vendor: 'AuthenticAMD', cache: 512 },
  { model: 'AMD EPYC 9554 64-Core Processor', mhz: 3100, vendor: 'AuthenticAMD', cache: 1024 },
  { model: 'Intel(R) Xeon(R) Platinum 8480+', mhz: 2000, vendor: 'GenuineIntel', cache: 2048 },
  { model: 'AMD EPYC 7443 24-Core Processor', mhz: 2850, vendor: 'AuthenticAMD', cache: 512 }
];

const LAPTOPS = [
  { model: 'AMD Ryzen 7 7840U w/ Radeon 780M Graphics', mhz: 3300, vendor: 'AuthenticAMD', cache: 1024 },
  { model: '12th Gen Intel(R) Core(TM) i7-1260P', mhz: 2100, vendor: 'GenuineIntel', cache: 1280 },
  { model: '13th Gen Intel(R) Core(TM) i5-1340P', mhz: 1900, vendor: 'GenuineIntel', cache: 1280 },
  { model: 'AMD Ryzen 5 5600X 6-Core Processor', mhz: 3700, vendor: 'AuthenticAMD', cache: 512 }
];

const hosts = new Map<Id, Host>();
export const allHosts = (): Host[] => [...hosts.values()];

export function hostKey({ machineId, volume }: Pick<HostSpec, 'machineId' | 'volume'>): Id {
  return machineId ?? (volume === 'phone' ? 'phone' : `ws_${volume}`);
}

export function getHost(spec: HostSpec): Host {
  const key = hostKey(spec);
  let host = hosts.get(key);
  if (!host) {
    host = new Host(key, spec);
    hosts.set(key, host);
  }
  return host;
}

/** Tests. */
export const forgetHosts = (): void => hosts.clear();

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);

/** One Linux machine: identity, files, processes, installed software. Outlives every terminal opened on it. */
export class Host {
  readonly kind: HostKind;
  readonly machineId?: Id;
  readonly volume: string;
  readonly user: string;
  private readonly given: string;
  /** The reboot or power-off that is waiting for its time. */
  shutdown?: ReturnType<typeof setTimeout>;
  readonly home: string;
  readonly fs: Fs;
  readonly accounts = new Accounts(this);
  readonly storage = new Storage(this);
  readonly tuning = new Kernel(this);
  readonly journal = new Journal(this);
  readonly units = new Units(this);
  readonly jobs = new Set<Job>();
  /** What was still running when the page was closed or reloaded, until a login has told it. */
  cutOff: string[];
  private measuring?: ReturnType<typeof setTimeout>;
  private readonly processes = new Map<number, ProcessEntry>();
  private pids: number;
  private booting?: Promise<void>;

  constructor(
    readonly key: Id,
    spec: HostSpec
  ) {
    this.machineId = spec.machineId;
    this.volume = spec.volume;
    const { machine } = this;
    // A rented virtual machine is a whole server, not a container. So is somebody's own computer.
    this.kind =
      machine?.vm || this.personal
        ? 'owned'
        : (machine?.kind ?? (spec.volume === 'phone' ? 'phone' : spec.machineId ? 'pod' : 'workspace'));
    this.user = this.kind === 'phone' ? 'u0_a287' : spec.user || 'root';
    // Containers are named after their id and servers after what the player called them, whatever address was used.
    const named = machine ? (this.kind === 'owned' ? machine.name : '') : spec.host;
    this.given = this.kind === 'phone' ? 'localhost' : slug(named) || containerId(key);
    this.home =
      this.kind === 'phone'
        ? '/data/data/com.termux/files/home'
        : this.user === 'root'
          ? '/root'
          : `/home/${this.user}`;
    this.pids = 300 + (hash(key) % 900);
    this.cutOff = this.record.running ?? [];
    const data = spec.volume;
    this.fs = new Fs(
      [
        { at: '/', volume: this.containerVolume },
        ...(this.kind === 'phone'
          ? [{ at: '/storage/emulated/0', volume: data }]
          : this.personal
            ? []
            : [
                { at: '/workspace', volume: data },
                ...(this.kind === 'notebook' ? [{ at: '/content', volume: data }] : [])
              ])
      ],
      systemFiles(this),
      {
        owner: (path) => this.ownerOf(path),
        bootedAt: () => this.bootedAt,
        free: (path) => this.free(path)
      }
    );
  }

  /** Somebody else's own computer, see `src/world/hands/desk.ts`: one disk, and everything that is usually installed. */
  get personal(): boolean {
    return this.volume.startsWith(PERSONAL);
  }
  get containerVolume(): string {
    return this.personal ? this.volume : containerVolume(this.key);
  }
  get machine(): Machine | undefined {
    return this.machineId ? tryService('compute')?.machine(this.machineId) : undefined;
  }
  get sku(): GpuSku | undefined {
    const { machine } = this;
    return machine && machine.gpuCount > 0 ? tryService('compute')?.sku(machine.skuId) : undefined;
  }
  /** What the driver calls the card: 'NVIDIA H100 80GB HBM3'. */
  get gpuName(): string {
    const { sku, machineId } = this;
    if (!sku || !machineId) return '';
    const named = /^\|\s+\d+ {2}(\S.*?)\s+(?:On|Off)\s/m.exec(
      tryService('compute')?.nvidiaSmi(machineId) ?? ''
    )?.[1];
    return named && !named.endsWith('...')
      ? named
      : /^(NVIDIA|AMD|Tesla)/.test(sku.name)
        ? sku.name
        : `NVIDIA ${sku.name}`;
  }
  get uid(): number {
    return this.kind === 'phone' ? 10287 : this.user === 'root' ? 0 : 1000;
  }

  /** null when the machine answers, otherwise why it does not. */
  get trouble(): 'refused' | 'timeout' | 'gone' | null {
    if (!this.machineId || !tryService('compute')) return null;
    const { machine } = this;
    if (!machine || machine.status === 'terminated') return 'gone';
    if (machine.status === 'running' || machine.status === 'degraded') return null;
    return machine.status === 'offline' || machine.status === 'maintenance' ? 'timeout' : 'refused';
  }

  get record(): HostRecord {
    return shellState.get().hosts[this.key] ?? emptyRecord();
  }
  update(change: (record: HostRecord) => void): void {
    shellState.set((s) => change((s.hosts[this.key] ??= emptyRecord())));
  }

  get bootedAt(): Ms {
    const { machine } = this;
    return machine?.startedAt ?? machine?.createdAt ?? (this.record.bootedAt || clock.now());
  }
  get vcpus(): number {
    return this.machine?.vcpus ?? (this.kind === 'phone' || this.personal ? 8 : 4);
  }
  get ramGb(): number {
    return this.machine?.ramGb ?? (this.kind === 'phone' ? 12 : 16);
  }
  get cpu(): (typeof CPUS)[number] {
    const own = this.machine?.host;
    // The marketplace lists what the host has: 'AMD EPYC 9355 32-Core Processor', 'Xeon® Gold 6330'.
    if (own?.cpu) {
      const intel = /xeon|intel|core/i.test(own.cpu) && !/amd|epyc|ryzen/i.test(own.cpu);
      return {
        model: intel && !/intel/i.test(own.cpu) ? `Intel(R) ${own.cpu.replace('®', '(R)')}` : own.cpu,
        mhz: Math.round((own.cpuGhz || 2.4) * 1000),
        vendor: intel ? 'GenuineIntel' : 'AuthenticAMD',
        cache: intel ? 2048 : 1024
      };
    }
    const list = this.personal ? LAPTOPS : CPUS;
    return list[hash(this.machine?.datacenterId ?? this.key) % list.length];
  }
  get kernel(): string {
    if (this.kind === 'phone') return '6.6.77-android15-8-g3f1c5ab2d9e4-ab13396122-4k';
    return this.kind === 'owned' ? '6.8.0-90-generic' : '6.8.0-79-generic';
  }
  /** '24.04' etc., read from the container image. */
  get ubuntu(): string {
    const match = /ubuntu[- ]?(?:server )?(\d\d)\.?(\d\d)/i.exec(
      this.machine?.vm?.os ?? this.machine?.image ?? ''
    );
    return match ? `${match[1]}.${match[2]}` : this.kind === 'notebook' ? '22.04' : '24.04';
  }

  /** Brings the container disk in line with reality: fresh after creation, stop or restart. */
  ready(): Promise<void> {
    return (this.booting ??= this.boot().finally(() => (this.booting = undefined)));
  }
  private async boot(): Promise<void> {
    const { record, machine } = this;
    if (this.kind === 'owned' && !this.personal) await loadCommands();
    const restarted = !!machine?.startedAt && machine.startedAt > record.bootedAt + 1000;
    if (record.seeded && !restarted) return this.settle();
    // Runpod makes a new container at every start; a server and an instance of Vast.ai only boot again.
    const kept =
      record.seeded &&
      (this.kind === 'owned' || machine?.provider === 'vast') &&
      (await vfs.tree(this.containerVolume)).length > 0;
    if (record.seeded && !kept) {
      await vfs.removeVolume(this.containerVolume);
      dropAttrs(this.containerVolume, '/');
    }
    shellState.set((s) => {
      const before = s.hosts[this.key];
      s.hosts[this.key] = {
        ...(kept
          ? { ...before, kernel: keptSettings(before.kernel), modules: undefined, gpuSettings: undefined }
          : emptyRecord()),
        ...(this.kind === 'owned' && !kept ? { server: true } : {}),
        seeded: true,
        bootedAt: this.machine?.startedAt ?? clock.now()
      };
    });
    await this.seed();
    await this.settle();
    if (this.kind !== 'owned') return;
    if (kept) await this.storage.reboot();
    await loadSettings(this);
    await this.units.boot();
    void import('./schedule').then((m) => m.bootJobs(this));
  }
  private async seed(): Promise<void> {
    for (const [path, content] of Object.entries(seedFiles(this))) {
      if (await vfs.exists(this.containerVolume, path)) continue;
      if (content === null) await vfs.mkdir(this.containerVolume, path);
      else await vfs.write(this.containerVolume, path, content);
      if (this.kind === 'owned' && SEED_MODES[path])
        setAttr(this.containerVolume, path, { mode: SEED_MODES[path] });
    }
  }

  private settled = false;
  /** What this page has to know about a machine that is up. */
  private async settle(): Promise<void> {
    if (this.settled) return;
    this.settled = true;
    this.storage.show();
    // Disks from before servers had accounts, units and an fstab.
    if (this.kind === 'owned' && this.record.seeded && !(await this.fs.exists('/etc/sudoers')))
      await this.seed();
    await this.accounts.load();
    if (this.record.logs?.length) await import('./cut-off').then((m) => m.endLogs(this));
    if (this.kind === 'owned') await this.units.resume();
  }

  /** Whom a file belongs to when nobody changed it. */
  private ownerOf(path: string): string {
    if (this.kind === 'phone' || this.personal) return this.user;
    const home = /^\/home\/([^/]+)/.exec(path)?.[1];
    if (home) return this.accounts.users.some((u) => u.name === home) ? home : 'root';
    return /^\/(tmp|workspace)\/./.test(path) || path === '/workspace' ? this.user : 'root';
  }

  environment(): Record<string, string> {
    const { machine } = this;
    if (this.kind === 'phone')
      return {
        HOME: this.home,
        USER: this.user,
        LOGNAME: this.user,
        PREFIX: '/data/data/com.termux/files/usr',
        PATH: '/data/data/com.termux/files/usr/bin',
        SHELL: '/data/data/com.termux/files/usr/bin/bash',
        TMPDIR: '/data/data/com.termux/files/usr/tmp',
        TERMUX_VERSION: '0.118.3',
        ANDROID_ROOT: '/system',
        ANDROID_DATA: '/data',
        EXTERNAL_STORAGE: '/sdcard',
        LANG: 'en_US.UTF-8',
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor'
      };
    const env: Record<string, string> = {
      HOME: this.home,
      USER: this.user,
      LOGNAME: this.user,
      SHELL: '/bin/bash',
      PATH: `${this.uid ? `${this.home}/.local/bin:` : ''}/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`,
      LANG: this.kind === 'owned' ? 'en_US.UTF-8' : 'C.UTF-8',
      TERM: 'xterm-256color'
    };
    if (machine?.gpuCount) {
      env.CUDA_VERSION = this.cudaVersion;
      env.NVIDIA_VISIBLE_DEVICES = this.kind === 'pod' ? 'void' : 'all';
      env.LD_LIBRARY_PATH = '/usr/local/cuda/lib64';
      env.PATH = `/usr/local/cuda/bin:${env.PATH}`;
    }
    if (machine && this.kind === 'pod' && machine.provider === 'runpod')
      Object.assign(env, {
        RUNPOD_POD_ID: machine.id,
        RUNPOD_POD_HOSTNAME: `${machine.id}-${containerId(machine.id).slice(0, 8)}`,
        RUNPOD_DC_ID: machine.regionId.toUpperCase(),
        RUNPOD_GPU_COUNT: String(machine.gpuCount),
        RUNPOD_GPU_NAME: this.sku?.name.replace(/\s+/g, '+') ?? '',
        RUNPOD_CPU_COUNT: String(machine.vcpus),
        RUNPOD_MEM_GB: String(machine.ramGb),
        RUNPOD_PUBLIC_IP: machine.ssh.host,
        RUNPOD_TCP_PORT_22: String(machine.ssh.port)
      });
    if (this.kind === 'notebook') Object.assign(env, { COLAB_GPU: '1', PYTHONPATH: '/env/python' });
    return { ...env, ...machine?.env };
  }

  get cudaVersion(): string {
    const match = /cu(?:da)?(\d\d)\.?(\d)/.exec(this.machine?.image ?? '');
    return match ? `${match[1]}.${match[2]}` : '12.8';
  }

  get name(): string {
    return this.record.kernel?.['unit:hostname'] ?? this.given;
  }

  /** The player's own time zone on the phone; servers run on UTC until somebody sets another one. */
  get zone(): { offsetMinutes: number; name: string } {
    const timeZone =
      this.kind === 'phone' ? getPlayer()?.home.timezone : this.record.kernel?.['unit:timezone'];
    if (!timeZone) return { offsetMinutes: 0, name: 'UTC' };
    const now = clock.date();
    const local = new Date(now.toLocaleString('en-US', { timeZone }));
    const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }));
    const offsetMinutes = Math.round((local.getTime() - utc.getTime()) / 60_000);
    // Every English knows the short names of its own part of the world only: EST, CET, AEDT, IST.
    const name =
      ['en-US', 'en-GB', 'en-AU', 'en-IN']
        .map(
          (locale) =>
            new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' })
              .formatToParts(now)
              .find((p) => p.type === 'timeZoneName')?.value
        )
        .find((n) => n && /^[A-Z]{2,5}$/.test(n)) ??
      EAST[timeZone] ??
      `${offsetMinutes < 0 ? '-' : '+'}${String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, '0')}`;
    return { offsetMinutes, name };
  }

  /* ----------------------------------------------------- software ------------------------------------------------- */

  aptName(command: string): string | undefined {
    if (this.kind === 'phone') return packageOf(command);
    const known = COMMAND_PACKAGE[command];
    if (known || this.kind !== 'owned' || this.personal) return known;
    const holders = packagesWith(command);
    return holders.some(({ base }) => base) ? undefined : holders[0]?.name;
  }
  hasPackage(name: string): boolean {
    return (
      (this.kind === 'phone'
        ? name in BOOTSTRAP
        : PREINSTALLED[this.personal ? 'workspace' : this.kind].has(name)) ||
      // People who work with containers all day have it on their own machine.
      (this.personal && name === 'docker.io') ||
      (this.kind === 'owned' && !this.personal && isBase(name)) ||
      name in this.record.packages
    );
  }
  hasPip(name: string): boolean {
    return normalizeDist(name) in this.pipPackages();
  }
  /** The environment behind a directory that keeps its packages to itself. */
  venv(root: string | null | undefined): string | null {
    return root && this.record.venvs?.[root] ? root : null;
  }
  /** A command that pip has put into the bin/ of an environment. */
  isVenvCommand(path: string): boolean {
    const [, root, name] = /^(.*)\/bin\/([^/]+)$/.exec(path) ?? [];
    return !!this.venv(root) && !!PIP_COMMANDS[name];
  }
  /** Versions by distribution; an empty one takes it away. */
  setPip(versions: Record<string, string>, root?: string | null): void {
    const at = this.venv(root);
    this.update((r) => {
      const list = at ? r.venvs?.[at] : r.pip;
      if (!list) return;
      for (const [name, version] of Object.entries(versions))
        if (at && !version) delete list[normalizeDist(name)];
        else list[normalizeDist(name)] = version;
    });
  }
  /** What packages of the system bring into Python: "pkg install python-numpy", "apt install python3-numpy". */
  private bring(packages: Record<string, string>): Record<string, string> {
    return (this.kind === 'phone' ? pythonPackages : debianPython)(packages);
  }
  /** apt has set these up. What "pip uninstall" had taken away of them is back. */
  addPackages(versions: Record<string, string>): void {
    this.update((r) => {
      Object.assign(r.packages, versions);
      for (const name of Object.keys(this.bring(versions))) if (r.pip[name] === '') delete r.pip[name];
    });
  }
  /** Installed by the player, oldest first; the rest came with the image. */
  addedPip(root?: string | null): string[] {
    const at = this.venv(root);
    if (at) return Object.keys(this.record.venvs![at]);
    return [...new Set([...Object.keys(this.bring(this.record.packages)), ...Object.keys(this.record.pip)])];
  }
  pipPackages(root?: string | null): Record<string, string> {
    const at = this.venv(root);
    if (at) return { ...this.record.venvs?.[at] };
    const base =
      this.kind === 'phone'
        ? BASE_PIP.phone
        : this.kind === 'owned' && !this.personal && (!this.machine?.vm || this.record.server)
          ? BASE_PIP.minimal
          : this.kind === 'notebook' || this.personal
            ? { ...BASE_PIP.image, ...BASE_PIP.notebook }
            : BASE_PIP.image;
    const out: Record<string, string> = {};
    const torch = /torch-?v?(\d)\.?(\d+)\.?(\d)/.exec(this.machine?.image ?? '');
    const brought = this.bring(this.record.packages);
    for (const [name, version] of Object.entries({ ...brought, ...base, ...this.record.pip }))
      if (version) out[name] = version;
    if (torch && !this.record.pip.torch && out.torch)
      out.torch = `${torch[1]}.${torch[2]}.${torch[3]}+cu${this.cudaVersion.replace('.', '')}`;
    return out;
  }
  /** Can this command be run here? */
  provides(command: string): boolean {
    if (this.kind === 'phone') {
      const own = packageOf(command);
      if (own && this.hasPackage(own)) return true;
      if (own === '') return false;
    } else if (/^(pkg|termux-)/.test(command)) return false;
    if (PIP_COMMANDS[command]) return this.hasPip(PIP_COMMANDS[command]) || command in this.record.packages;
    if (TOOL_COMMANDS[command]) return TOOL_COMMANDS[command] in this.record.packages;
    if (/^(nvidia-|nvcc$)/.test(command)) return !!this.machine?.gpuCount;
    if (/^(systemctl|journalctl|loginctl)$/.test(command)) return this.kind !== 'phone';
    const apt = this.aptName(command);
    // Docker's own packages have other names than those of Ubuntu.
    return !apt || this.hasPackage(apt) || (apt === 'docker.io' && 'docker-ce-cli' in this.record.packages);
  }

  /** What bash prints for an unknown command; null for the plain message. */
  async notFound(command: string): Promise<string | null> {
    if (this.kind === 'phone') return commandNotFound(this, command);
    const apt = this.aptName(command);
    if (this.kind !== 'owned' || !apt) return this.kind === 'owned' ? `${command}: command not found` : null;
    const holders = COMMAND_PACKAGE[command] ? [] : packagesWith(command);
    if (holders.length > 1)
      return `Command '${command}' not found, but can be installed with:\n${holders.map(({ name }) => `${this.uid ? 'sudo ' : ''}apt install ${name}`).join('\n')}`;
    const version = APT[apt]?.version;
    return `Command '${command}' not found, but can be installed with:\n${this.uid ? 'sudo ' : ''}apt install ${apt}${version ? `  # version ${version}` : ''}`;
  }

  isBinary(path: string): boolean {
    return (
      /^(\/data\/data\/com\.termux\/files)?(\/usr(\/local(\/cuda[^/]*)?)?)?\/s?bin\/[^/]+$/.test(path) &&
      !!systemBinary(this, path)
    );
  }

  /* ---------------------------------------------------- processes ------------------------------------------------- */

  newPid(): number {
    this.pids += 1 + Math.floor(Math.random() * 3);
    return this.pids;
  }
  hasProcess(pid: number): boolean {
    return this.processes.has(pid);
  }
  register(proc: Proc): ProcessEntry {
    const entry: ProcessEntry = {
      pid: proc.pid,
      ppid: proc.shell.parentOf(proc.pid),
      user: proc.user,
      command: proc.argv.join(' '),
      tty: proc.tty?.name ?? '?',
      startedAt: clock.now(),
      cpu: 0,
      memoryMb: 4,
      state: 'S+',
      job: proc.job
    };
    this.processes.set(entry.pid, entry);
    return entry;
  }
  unregister(entry: ProcessEntry): void {
    this.processes.delete(entry.pid);
  }
  /** The first process of a job. */
  processOf(job: Job): ProcessEntry | undefined {
    return [...this.processes.values()].find((p) => p.job === job);
  }
  /** A process that is not a running program object: login shells, tmux server. */
  addProcess(entry: Partial<ProcessEntry> & { command: string }): ProcessEntry {
    const full: ProcessEntry = {
      pid: this.newPid(),
      user: this.user,
      tty: '?',
      startedAt: clock.now(),
      cpu: 0,
      memoryMb: 5,
      state: 'Ss',
      ...entry
    };
    this.processes.set(full.pid, full);
    return full;
  }

  /** Everything `ps aux` shows. */
  processList(): ProcessEntry[] {
    const boot = this.bootedAt;
    const system = SYSTEM_PROCESSES[this.kind].map(([pid, command, memoryMb, user]) => ({
      pid,
      command,
      memoryMb,
      user: user ?? (this.kind === 'phone' ? this.user : 'root'),
      tty: '?',
      startedAt: boot,
      cpu: 0,
      state: pid === 1 ? 'Ss' : 'S',
      system: true
    }));
    const work = (this.machine?.load ?? []).map((load) => ({
      pid: workPid(load.workId),
      user: this.user,
      command: load.label.includes(' ') ? load.label : `python3 ${load.label}`,
      tty: '?',
      startedAt: boot,
      cpu: 60 + load.gpuUtil * 220,
      memoryMb: Math.min(this.ramGb * 300, 3000 + load.vramGb * 220),
      state: 'Rl',
      workId: load.workId
    }));
    const daemons = this.record.daemons
      .filter((d) => !work.some((w) => w.workId === d.data.workId))
      .map((daemon) => ({
        pid: daemon.pid,
        user: daemon.user,
        command: daemon.command,
        tty: '?',
        startedAt: daemon.startedAt,
        cpu: 0.4,
        memoryMb: 900,
        state: 'Sl',
        daemon
      }));
    const known = new Set([...system, ...work, ...daemons].map((p) => p.pid));
    return [
      ...system,
      ...work,
      ...daemons,
      ...[...this.processes.values()].filter((p) => !known.has(p.pid))
    ].sort((a, b) => a.pid - b.pid);
  }

  /** kill(2). Returns the error text, or null. */
  signal(pid: number, signal: number): string | null {
    const entry = this.processList().find((p) => p.pid === pid);
    const group = [...this.jobs].find((j) => j.pgid === pid);
    if (!entry && !group) return 'No such process';
    if (signal === 0) return null;
    if (entry?.system) return this.uid === 0 ? null : 'Operation not permitted';
    if (entry?.workId) tryService('compute')?.detach(this.machineId as Id, entry.workId);
    if (entry?.daemon) this.stopDaemon(entry.daemon.pid);
    const own = entry?.job ?? group;
    let whole = own;
    while (whole?.parent && !this.jobs.has(whole)) whole = whole.parent;
    // What was typed stops, goes on and ends as one.
    const together = whole?.state === 'stopped' || signal === SIGNALS.STOP || signal === SIGNALS.TSTP;
    (together ? whole : own)?.kill(signal, true);
    return null;
  }

  addDaemon(daemon: Omit<Daemon, 'pid' | 'user' | 'startedAt'> & { pid?: number }): Daemon {
    const full: Daemon = { user: this.user, startedAt: clock.now(), pid: this.newPid(), ...daemon };
    this.update((r) => void (r.daemons = [...r.daemons, full]));
    return full;
  }
  stopDaemon(pid: number): void {
    this.update((r) => void (r.daemons = r.daemons.filter((d) => d.pid !== pid)));
  }

  /* ----------------------------------------------------- resources ------------------------------------------------ */

  /** 1, 5 and 15 minute averages, from what is running. */
  loadAverage(at = clock.now()): [number, number, number] {
    const at1 = (minutes: number): number => {
      const slot = Math.floor(at / (minutes * 20_000));
      const noise = rng(`${this.key}:load:${minutes}:${slot}`).float(0.6, 1.4);
      const busy = (this.machine?.load ?? []).reduce((sum, l) => sum + 0.6 + l.gpuUtil * 3.2, 0);
      return (busy + 0.012 * this.vcpus + [...this.jobs].length * 0.04) * noise;
    };
    return [at1(1), at1(5), at1(15)];
  }
  /** Mebibytes. */
  /** Swap space in MiB: what swapon was given. Phones come with some. */
  get swap(): number {
    if (this.kind === 'phone') return 6144;
    return Math.round(this.storage.record.swaps.reduce((sum, s) => sum + s.size, 0) / 1048576);
  }
  memory(): { total: number; used: number; cache: number; shared: number } {
    const total = Math.round(this.ramGb * 1024 * (this.kind === 'phone' ? 0.95 : 0.98));
    const telemetry = this.machineId ? tryService('compute')?.telemetry?.(this.machineId) : undefined;
    const processes = this.processList().reduce((sum, p) => sum + p.memoryMb, 0);
    const used = Math.min(total * 0.97, telemetry ? telemetry.ramUsedGb * 1024 : 600 + processes);
    return { total, used: Math.round(used), cache: Math.round((total - used) * 0.21), shared: 24 };
  }
  /** Every mounted disk with how full it is, the way df counts. */
  async disks(): Promise<DiskUse[]> {
    const own = await this.ownDisks();
    if (this.kind !== 'owned') return own;
    const boot = this.storage
      .mounts()
      .filter((m) => /^\/boot/.test(m.at) && !own.some((d) => d.at === m.at))
      .map((m): DiskUse => {
        const size = this.storage.find(m.device)?.size ?? 0;
        return { device: m.device, type: m.type, at: m.at, size, used: m.type === 'vfat' ? 6.3e6 : 1.2e8 };
      });
    const added: DiskUse[] = [];
    for (const m of this.storage.record.mounts) {
      if (m.root || !this.fs.mounts.some((x) => x.at === m.at)) continue;
      const { size, own: overhead, reserved } = this.storage.capacity(m);
      added.push({
        device: m.device,
        type: m.type,
        at: m.at,
        size,
        used: Math.min(size, overhead + (await this.fs.usage(m.at))),
        reserved
      });
    }
    // The last one mounted on a directory is the one that shows.
    return [...own, ...boot, ...added].filter((d, i, all) => !all.slice(i + 1).some((o) => o.at === d.at));
  }
  /** The disks the machine came with. */
  private async ownDisks(): Promise<DiskUse[]> {
    const { machine } = this;
    const gib = 1024 ** 3;
    const image = (machine ? (tryService('compute')?.imageGb?.(machine.id) ?? 0) : 0.11) * gib;
    const [container, data] = await Promise.all(
      [
        this.containerVolume,
        this.fs.locate(this.kind === 'phone' ? '/storage/emulated/0' : '/workspace').volume
      ].map((volume) => this.stored(volume))
    );
    const packages =
      (Object.keys(this.record.packages).length * 9 +
        [this.record.pip, ...Object.values(this.record.venvs ?? {})].reduce(
          (sum, list) => sum + Object.keys(list).length,
          0
        ) *
          60) *
      1024 *
      1024;
    if (this.kind === 'phone')
      return [
        {
          device: '/dev/block/dm-52',
          type: 'f2fs',
          at: '/data',
          size: 228 * gib,
          used: 61 * gib + data + container
        }
      ];
    if (machine?.networkVolumeId && this.kind === 'owned')
      return [
        {
          device: '/dev/vda1',
          type: 'ext4',
          at: '/',
          size: machine.diskGb * gib,
          used: image + container + packages
        },
        { device: '/dev/vdb', type: 'ext4', at: '/workspace', size: volumeGb(machine) * gib, used: data }
      ];
    if (this.kind === 'owned')
      return [
        {
          device: machine?.vm ? '/dev/vda1' : '/dev/nvme0n1p2',
          type: 'ext4',
          at: '/',
          size: (machine?.diskGb ?? 960) * gib,
          used: image + data + container + packages
        }
      ];
    const split = !machine || machine.diskGb > 0;
    return [
      {
        device: 'overlay',
        type: 'overlay',
        at: '/',
        size: (machine?.containerDiskGb ?? (this.kind === 'notebook' ? (machine?.diskGb ?? 108) : 20)) * gib,
        used: image + container + packages + (split ? 0 : data)
      },
      ...(split
        ? [
            {
              device: '/dev/md0',
              type: 'xfs',
              at: '/workspace',
              size: (machine?.diskGb ?? 20) * gib,
              used: data
            }
          ]
        : [])
    ];
  }

  private async stored(volume: string): Promise<number> {
    const attrs = attrsOf(volume);
    return (await vfs.tree(volume)).reduce(
      (sum, { type, path, size }) => (type === 'dir' ? sum : sum + (attrs[path]?.size ?? size)),
      0
    );
  }

  /** Tells the provider's console how full the disks are, once after a series of commands. */
  measure(): void {
    if (!this.machineId) return;
    clearTimeout(this.measuring);
    this.measuring = setTimeout(async () => {
      const { machineId } = this;
      if (!machineId || !this.machine) return;
      const [container, volume] = (await this.disks()).map(({ used, size }) => (size ? used / size : 0));
      tryService('compute')?.reportDisks?.(machineId, { container, volume: volume ?? 0 });
    }, 1000);
  }

  /** Bytes left on the disk that holds a path. */
  async free(path: string): Promise<number> {
    const disks = (await this.disks()).sort((a, b) => b.at.length - a.at.length);
    const disk = disks.find(({ at }) => at === '/' || path === at || path.startsWith(`${at}/`)) ?? disks[0];
    return Math.max(0, disk.size - disk.used);
  }

  uptimeMs(): Ms {
    return Math.max(0, clock.now() - this.bootedAt) || HOUR;
  }
}

const volumeGb = (machine: Machine): number =>
  tryService('cloud')
    ?.vmVolumes()
    .find(({ id }) => id === machine.networkVolumeId)?.sizeGb ?? machine.diskGb;

/** Short names no English locale has. */
const EAST: Record<string, string> = {
  'Asia/Tokyo': 'JST',
  'Asia/Seoul': 'KST',
  'Asia/Shanghai': 'CST',
  'Asia/Hong_Kong': 'HKT',
  'Asia/Taipei': 'CST'
};

/** What was enabled stays enabled; values under /proc and /sys start anew. */
const keptSettings = (kernel: HostRecord['kernel']): HostRecord['kernel'] =>
  Object.fromEntries(Object.entries(kernel ?? {}).filter(([key]) => /^(unit|apt|dpkg):/.test(key)));

function systemBinary(host: Host, path: string): boolean {
  return !!systemFiles(host).get(path)?.binary;
}

const emptyRecord = (): HostRecord => ({
  bootedAt: 0,
  seeded: false,
  packages: {},
  pip: {},
  daemons: [],
  mux: [],
  services: {}
});

export const containerId = (seed: string): string => {
  const r = rng(`container:${seed}`);
  return Array.from({ length: 12 }, () => '0123456789abcdef'[r.int(0, 15)]).join('');
};
/** Stable process id for a piece of compute work, the same in ps, top and nvidia-smi. */
export const workPid = (workId: Id): number => 1200 + (hash(workId) % 28_000);
export const normalizeDist = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

const SYSTEM_PROCESSES: Record<HostKind, [number, string, number, string?][]> = {
  pod: [
    [1, '/bin/bash /start.sh', 3],
    [26, 'nginx: master process /usr/sbin/nginx', 6],
    [27, 'nginx: worker process', 4, 'www-data'],
    [58, 'sshd: /usr/sbin/sshd [listener] 0 of 10-100 startups', 5],
    [
      63,
      '/usr/bin/python3 /usr/local/bin/jupyter-lab --allow-root --no-browser --port=8888 --ip=* --FileContentsManager.delete_to_trash=False',
      118
    ],
    [64, 'sleep infinity', 1]
  ],
  notebook: [
    [1, '/sbin/docker-init -- /datalab/run.sh', 1],
    [7, 'node /datalab/web/app.js', 92],
    [
      18,
      '/usr/bin/python3 /usr/local/bin/jupyter-notebook -y --no-window-size --port=9000 --FileContentsManager.root_dir=/',
      121
    ],
    [42, '/usr/bin/python3 -m colab_tuninglauncher -f /root/.local/share/jupyter/runtime/kernel.json', 410]
  ],
  owned: [
    [1, '/sbin/init', 13],
    [412, '/lib/systemd/systemd-journald', 38],
    [468, '/lib/systemd/systemd-udevd', 8],
    [702, '/lib/systemd/systemd-resolved', 14, 'systemd-resolve'],
    [811, '/usr/sbin/cron -f -P', 3],
    [824, '/usr/lib/polkit-1/polkitd --no-debug', 8],
    [
      838,
      '/usr/bin/nvidia-persistenced --user nvidia-persistenced --no-persistence-mode --verbose',
      3,
      'nvidia-persistenced'
    ],
    [901, 'sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups', 9]
  ],
  phone: [],
  workspace: [[1, '/sbin/docker-init -- sleep infinity', 1]]
};

/** Python packages that come with the image. Names normalised like PyPI does. */
const BASE_PIP: Record<'phone' | 'minimal' | 'image' | 'notebook', Record<string, string>> = {
  phone: { pip: '26.3.1' },
  minimal: { ...debianPython(UBUNTU_SERVER), pip: '24.0' },
  image: {
    pip: '25.2',
    setuptools: '80.9.0',
    wheel: '0.45.1',
    torch: '2.8.0+cu128',
    torchvision: '0.23.0+cu128',
    torchaudio: '2.8.0+cu128',
    numpy: '2.1.2',
    pillow: '11.0.0',
    sympy: '1.13.3',
    networkx: '3.3',
    jinja2: '3.1.4',
    'typing-extensions': '4.12.2',
    filelock: '3.13.1',
    fsspec: '2024.6.1',
    jupyterlab: '4.4.7',
    ipython: '9.5.0',
    ipykernel: '6.30.1',
    ipywidgets: '8.1.7',
    requests: '2.32.5',
    pyyaml: '6.0.2',
    tqdm: '4.67.1'
  },
  notebook: {
    transformers: '4.57.3',
    datasets: '4.0.0',
    accelerate: '1.12.0',
    peft: '0.18.0',
    tokenizers: '0.22.1',
    safetensors: '0.7.0',
    'huggingface-hub': '0.36.0',
    sentencepiece: '0.2.1',
    pandas: '2.2.2',
    matplotlib: '3.10.0',
    'scikit-learn': '1.6.1',
    scipy: '1.16.3',
    seaborn: '0.13.2',
    wandb: '0.23.1',
    tensorboard: '2.19.0',
    openai: '2.9.0',
    'typing-extensions': '4.15.0',
    fastapi: '0.168.1',
    starlette: '1.10.0',
    uvicorn: '0.58.0',
    pydantic: '2.14.4',
    'pydantic-core': '2.50.5',
    'annotated-types': '0.8.0',
    'annotated-doc': '0.0.7',
    'typing-inspection': '0.4.5',
    anyio: '4.16.0',
    sniffio: '1.3.1',
    h11: '0.16.0',
    httpx: '0.29.0',
    httpcore: '1.0.9',
    'python-multipart': '0.0.34',
    flask: '3.1.3',
    werkzeug: '3.1.9',
    itsdangerous: '2.2.0',
    blinker: '1.9.0',
    click: '8.5.1',
    beautifulsoup4: '4.13.5',
    soupsieve: '4.1.5',
    lxml: '6.2.1',
    statsmodels: '0.15.0',
    plotly: '5.24.1',
    nltk: '3.10.4'
  }
};
