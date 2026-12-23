import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { loginEnvironment } from './host/login';
import { interact, whenDown } from './interactive';
import { Job } from './host/job';
import { SIGNALS } from './host/errors';
import { allHosts, getHost } from './host/host';
import { Tty } from './tty/tty';
import { welcome } from './welcome';
import { fetchAhead } from './programs/ahead';
import { restoreMux } from './programs/mux-restore';
import type { Shell } from './lang/shell';
import type { TerminalService, TerminalSession, TerminalView } from '@/contracts/runtime';
import type { Host, HostSpec } from './host/host';

const REPLAY_LIMIT = 200_000;
const ENTER_ALT = '\x1b[?1049h';
const LEAVE_ALT = '\x1b[?1049l';

const sessions = new Map<string, Session>();
const listeners = new Set<() => void>();
const changed = (): void => {
  for (const listener of [...listeners]) listener();
};
let ptys = 0;

/** Where a session starts, from the path a caller gave: inside the volume, or anywhere on the machine. */
export async function startDirectory(host: Host, cwd: string): Promise<string> {
  if (host.personal) return cwd !== '/' && (await host.fs.isDir(cwd)) ? cwd : host.home;
  const data = host.kind === 'phone' ? '/storage/emulated/0' : '/workspace';
  if (!cwd || cwd === '/') return host.kind === 'phone' ? host.home : data;
  if (cwd === '~') return host.home;
  if (await host.fs.isDir(cwd)) return cwd;
  const inside = `${data}/${cwd.replace(/^\/+/, '')}`;
  return (await host.fs.isDir(inside)) ? inside : data;
}

/** What fits on a phone held upright, for a window nobody has measured. */
const PHONE_COLUMNS = 45;

class Session implements TerminalSession {
  readonly id = newId('tty');
  readonly machineId?: string;
  readonly volume: string;
  readonly user: string;
  readonly host: string;
  readonly createdAt = clock.now();
  status: TerminalSession['status'] = 'running';
  windowTitle = '';
  exitCode?: number;
  private readonly tty: Tty;
  private readonly machine: Host;
  private readonly views = new Set<TerminalView>();
  private sized = false;
  private seen!: () => void;
  /** Somebody looks at the window, so its size is known. */
  private readonly opened = new Promise<void>((resolve) => (this.seen = resolve));
  private replay = '';
  private alternate = false;
  private window = new Job('window');
  private shell: Shell | null = null;
  private connection?: Job;
  private killed = false;
  /** Breaks the connection, as when the network goes: what ran in this window ends, Enter connects again. */
  cut?: () => void;

  constructor(
    private readonly options: HostSpec & {
      cwd: string;
      command?: string;
      /** Phone: no greeting and none of the player's start-up files. */
      failsafe?: boolean;
    }
  ) {
    this.machine = getHost(options);
    this.machineId = options.machineId;
    this.volume = options.volume;
    this.user = this.machine.user;
    this.host = this.machine.name;
    this.tty = new Tty(`pts/${ptys++}`, 80, 24, (data) => this.show(data));
    this.tty.onForeground = changed;
    void this.life(options.command);
  }

  get cwd(): string {
    return this.shell?.cwd ?? this.machine.home;
  }
  get title(): string {
    const { home } = this.machine;
    const short =
      this.cwd === home || this.cwd.startsWith(`${home}/`) ? `~${this.cwd.slice(home.length)}` : this.cwd;
    return this.machine.kind === 'phone' ? short : `${this.user}@${this.host}: ${short}`;
  }
  get pid(): number | undefined {
    return this.shell?.pid;
  }
  get foreground(): string {
    const words =
      this.tty.foreground?.command
        .slice(0, 300)
        .trim()
        .split(/\s+/)
        .filter((w) => !/^\w+=/.test(w)) ?? [];
    return words[0]?.split('/').pop() || 'bash';
  }

  runsOn(machine: Host): boolean {
    return this.machine === machine;
  }

  private show(data: string): void {
    this.replay += data;
    const named = [...data.matchAll(/\x1b\][02];([^\x07\x1b]*)(?:\x07|\x1b\\)/g)].at(-1);
    if (named && named[1] !== this.windowTitle) {
      [, this.windowTitle] = named;
      changed();
    }
    const leave = data.lastIndexOf(LEAVE_ALT);
    const enter = data.lastIndexOf(ENTER_ALT);
    if (enter > leave) this.alternate = true;
    else if (leave >= 0) {
      this.alternate = false;
      // What a full-screen program drew is gone from the screen; no need to replay it.
      const start = this.replay.indexOf(ENTER_ALT);
      const end = this.replay.lastIndexOf(LEAVE_ALT);
      if (start >= 0) this.replay = this.replay.slice(0, start) + this.replay.slice(end + LEAVE_ALT.length);
    }
    if (this.replay.length > REPLAY_LIMIT) {
      const cut = this.replay.indexOf('\n', this.replay.length - REPLAY_LIMIT / 2);
      const kept = this.replay.slice(cut + 1);
      this.replay = this.alternate && !kept.includes(ENTER_ALT) ? ENTER_ALT + kept : kept;
    }
    for (const view of this.views) view.write(data);
  }

  /** One round per connection: connect, shell, disconnected or finished, Enter to try again. */
  private async life(command?: string): Promise<void> {
    const { tty, machine } = this;
    const { ssh } = machine.machine ?? {};
    for (;;) {
      this.status = 'running';
      this.killed = false;
      changed();
      const connection = new Job('connection', this.window);
      this.connection = connection;
      try {
        if (machine.trouble) {
          await this.window.sleep(machine.trouble === 'timeout' ? 3000 : 250);
          tty.write(
            `ssh: connect to host ${ssh?.host ?? this.options.host} port ${ssh?.port ?? 22}: ${machine.trouble === 'timeout' ? 'Connection timed out' : 'Connection refused'}\n`
          );
          this.status = 'disconnected';
        } else {
          await machine.ready();
          await restoreMux(machine);
          // The greeting is laid out for the width of the window.
          const phone = machine.kind === 'phone';
          await Promise.race([this.opened, this.window.sleep(phone ? 6000 : 1000)]);
          if (!this.options.failsafe)
            tty.write(await welcome(machine, phone && !this.sized ? PHONE_COLUMNS : tty.cols));
          const cwd = await startDirectory(machine, this.options.cwd);
          let dropped = false;
          this.cut = () => {
            dropped = true;
            connection.kill(SIGNALS.KILL);
          };
          const off = whenDown(machine, this.cut);
          try {
            this.exitCode = undefined;
            this.exitCode = await interact(machine, tty, {
              cwd,
              parent: connection,
              login: true,
              env: await loginEnvironment(machine),
              failsafe: this.options.failsafe,
              command,
              onShell: (sh) => {
                this.shell = sh;
                changed();
              }
            });
          } catch (error) {
            if (!dropped && !this.killed) throw error;
          } finally {
            off();
            this.cut = undefined;
          }
          if (dropped) {
            tty.recover();
            tty.write(`${tty.column ? '\n' : ''}client_loop: send disconnect: Broken pipe\n`);
          } else if (machine.machineId && machine.kind !== 'notebook')
            tty.write(`Connection to ${ssh?.host ?? this.options.host} closed.\n`);
          this.status = dropped ? 'disconnected' : 'exited';
        }
        command = undefined;
        this.shell = null;
        // A local shell that ended stays ended; the app closes its window.
        if (this.killed) this.exitCode = 128 + SIGNALS.KILL;
        if (machine.kind === 'phone') {
          tty.recover();
          tty.write(
            `\n[Process completed${this.killed ? ' (signal 9)' : this.exitCode ? ` (code ${this.exitCode})` : ''} - press Enter]`
          );
          return changed();
        }
        changed();
        tty.write(
          `\x1b[2m[${this.status === 'exited' ? 'Process completed - press Enter to start again' : 'Disconnected - press Enter to reconnect'}]\x1b[0m\n`
        );
        const input = tty.raw(this.window);
        try {
          for (;;) {
            const data = await input.read();
            if (data === null || /[\r\n]/.test(data)) break;
          }
        } finally {
          input.close();
        }
      } catch {
        // The window was closed.
        return;
      }
    }
  }

  attach(view: TerminalView): () => void {
    this.views.add(view);
    if (this.replay) view.write(this.replay);
    if (view.measured !== false) this.resize(view.cols, view.rows);
    return () => void this.views.delete(view);
  }
  input(data: string): void {
    this.tty.input(data);
  }
  resize(cols: number, rows: number): void {
    this.tty.resize(cols, rows);
    this.sized = true;
    this.seen();
  }
  /** SIGKILL for the shell; the window stays and says so. */
  kill(): void {
    if (this.status !== 'running') return;
    this.killed = true;
    this.connection?.kill(SIGNALS.KILL);
  }
  close(): void {
    if (!sessions.delete(this.id)) return;
    this.window.kill(SIGNALS.HUP);
    this.views.clear();
    changed();
  }
}

export const terminals: TerminalService = {
  open(options) {
    const session = new Session(options);
    sessions.set(session.id, session);
    changed();
    fetchAhead();
    return session;
  },
  list: (filter) =>
    [...sessions.values()].filter(
      (s) =>
        (filter?.machineId === undefined || s.machineId === filter.machineId) &&
        (filter?.volume === undefined || s.volume === filter.volume)
    ),
  get: (id) => sessions.get(id),
  subscribe(listener) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }
};

/** Breaks every connection to this machine; on the phone itself the shell is killed. */
export function disconnect(machine: Host): void {
  for (const session of [...sessions.values()])
    if (session.runsOn(machine))
      if (machine.kind === 'phone') session.kill();
      else session.cut?.();
}

/** A machine that went down takes its processes with it. */
export function watchMachines(): () => void {
  return bus.on('machine.status', ({ machine: { id } }) => {
    const machine = allHosts().find((h) => h.machineId === id);
    if (!machine?.trouble) return;
    machine.units.down();
    for (const job of [...machine.jobs]) job.kill(SIGNALS.KILL);
    if (machine.record.mux.length) void import('./programs/mux-server').then((m) => m.dropServers(machine));
    machine.update((r) => {
      r.daemons = [];
      r.mux = [];
    });
  });
}
