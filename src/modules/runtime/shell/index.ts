import { newId } from '@/kernel/ids';
import { provide } from '@/kernel/services';
import { SIGNALS } from './host/errors';
import { getHost } from './host/host';
import { Job } from './host/job';
import { CallbackWriter, TextReader } from './host/streams';
import { parse, SyntaxProblem } from './lang/parser';
import { Shell } from './lang/shell';
import { startDirectory, terminals, watchMachines } from './session';
import type { RuntimeService, ShellIo, ShellSession } from '@/contracts/runtime';
import type { Unsubscribe } from '@/contracts/common';

/** Runs command lines without a terminal window: "!cmd" in notebooks, build steps, buttons that run something. */
class LineShell implements ShellSession {
  readonly id = newId('sh');
  private readonly machine;
  private readonly shell: Shell;
  private running: Job | null = null;
  private placed: Promise<void> | null = null;

  constructor(private readonly options: Parameters<RuntimeService['openShell']>[0]) {
    this.machine = getHost(options);
    const { user } = options;
    const other = user !== this.machine.user && this.machine.accounts.user(user);
    this.shell = new Shell(this.machine, { cwd: this.machine.home, ...(other ? { user } : {}) });
    if (options.parent) this.shell.parentPid = options.parent;
  }
  get user(): string {
    return this.machine.user;
  }
  get host(): string {
    return this.machine.name;
  }
  get cwd(): string {
    return this.shell.cwd;
  }
  get env(): Record<string, string> {
    return this.shell.exported();
  }
  get history(): string[] {
    return this.shell.history;
  }
  prompt(): string {
    const { home, uid } = this.machine;
    const short =
      this.cwd === home || this.cwd.startsWith(`${home}/`) ? `~${this.cwd.slice(home.length)}` : this.cwd;
    return this.machine.kind === 'phone'
      ? `${short} $ `
      : `${this.user}@${this.host}:${short}${uid ? '$' : '#'} `;
  }

  /** The start directory can only be checked once the disk is there. */
  private async settle(): Promise<void> {
    await this.machine.ready();
    this.placed ??= startDirectory(this.machine, this.options.cwd).then((cwd) => {
      this.shell.cwd = cwd;
      this.shell.assign('PWD', cwd);
    });
    await this.placed;
  }

  async run(line: string, io: ShellIo): Promise<number> {
    if (this.machine.trouble) {
      const { ssh } = this.machine.machine ?? {};
      io.err(
        `ssh: connect to host ${ssh?.host ?? this.options.host} port ${ssh?.port ?? 22}: ${this.machine.trouble === 'timeout' ? 'Connection timed out' : 'Connection refused'}\n`
      );
      return 255;
    }
    await this.settle();
    const { shell } = this;
    shell.size = { cols: io.cols, rows: io.rows };
    shell.askWithoutTty = (prompt, options) => io.readLine(prompt, options);
    if (line.trim()) shell.history.push(line);
    const stdin = new TextReader('');
    stdin.isTty = true;
    const streams = {
      stdin,
      stdout: new CallbackWriter(io.out, true),
      stderr: new CallbackWriter(io.err, true)
    };
    const job = new Job(line);
    job.pgid = this.machine.newPid();
    this.running = job;
    try {
      const status = await shell.supervise(job, async () => {
        try {
          return await shell.isolated(parse(line), streams, job);
        } catch (error) {
          if (!(error instanceof SyntaxProblem)) throw error;
          shell.complain(streams, error.message);
          return 2;
        }
      });
      if (job.killedBy === SIGNALS.INT) io.err('^C');
      shell.status = status;
      shell.announce(line, status);
      return status;
    } finally {
      this.running = null;
    }
  }
  interrupt(): void {
    this.running?.kill(SIGNALS.INT);
  }
  /** Whole lines the input could be completed to. */
  async complete(line: string): Promise<string[]> {
    await this.settle();
    const { complete } = await import('./complete');
    const found = await complete(this.shell, line);
    return found ? found.options.map((o) => line.slice(0, found.start) + o) : [];
  }
  dispose(): void {
    this.running?.kill(SIGNALS.HUP);
    this.shell.hangUp();
  }
}

export const openShell: RuntimeService['openShell'] = (options) => new LineShell(options);

/** Listeners. Called once at boot. */
export function startShell(): Unsubscribe[] {
  provide('terminals', terminals);
  // Servers left running in tmux or with nohup outlive the page they were started from.
  const timer = setInterval(() => void import('./programs/serve').then((m) => m.tendDaemons()), 15_000);
  // Timers, cron and services of the servers that are up.
  const ticker = setInterval(() => void import('./host/schedule').then((m) => m.tickServers()), 5000);
  return [watchMachines(), () => clearInterval(timer), () => clearInterval(ticker)];
}
