import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { cronMatches, parseCrontab } from './calendar';
import { noteLogs } from './cut-off';
import { allHosts, getHost } from './host';
import { Job } from './job';
import { shellState } from './state';
import { TextReader } from './streams';
import type { CronLine } from './calendar';
import type { Host } from './host';
import type { Chunk, Writer } from './streams';

const MINUTE = 60_000;

/** Keeps what a finished job printed, to tell whether there was anything to mail. */
class Capture implements Writer {
  isTty = false;
  size = 0;
  write(data: Chunk): void {
    this.size += data.length;
  }
  drain(): Promise<void> {
    return Promise.resolve();
  }
  close(): void {}
}

/** Runs a line the way cron and atd do: /bin/sh, the user's home, hardly any environment. */
async function run(
  host: Host,
  user: string,
  script: string,
  options: { env?: Record<string, string>; cwd?: string } = {}
): Promise<number> {
  const account = host.accounts.find(user);
  if (!account) return 1;
  const { Shell } = await import('../lang/shell');
  const env = {
    HOME: account.home,
    LOGNAME: user,
    USER: user,
    SHELL: '/bin/sh',
    PATH: '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    ...options.env
  };
  const shell = new Shell(host, {
    cwd: options.cwd ?? account.home,
    user,
    env,
    size: { cols: 80, rows: 24 }
  });
  const job = new Job(script);
  job.pgid = host.newPid();
  host.jobs.add(job);
  const output = new Capture();
  try {
    await shell.supervise(job, () =>
      shell.execute(
        [env.SHELL, '-c', script],
        { stdin: new TextReader(''), stdout: output, stderr: output },
        job
      )
    );
  } finally {
    host.jobs.delete(job);
  }
  return output.size;
}

async function crontabs(host: Host): Promise<CronLine[]> {
  const { fs } = host;
  const lines: CronLine[] = [];
  const read = async (path: string, user: string, system: boolean): Promise<void> => {
    const text = await fs.readText(path).catch(() => '');
    try {
      lines.push(...parseCrontab(text, user, system));
    } catch (error) {
      host.journal.add({
        unit: 'cron.service',
        who: 'cron',
        pid: 1,
        text: `(*system*${path.split('/').pop()}) ERROR (Syntax error, this crontab file will be ignored): ${(error as Error).message}`,
        level: 3
      });
    }
  };
  for (const { path, name } of await fs.list('/var/spool/cron/crontabs').catch(() => []))
    await read(path, name, false);
  await read('/etc/crontab', 'root', true);
  for (const { path, name } of await fs.list('/etc/cron.d').catch(() => []))
    if (/^[\w-]+$/.test(name)) await read(path, 'root', true);
  return lines;
}

async function cron(host: Host): Promise<void> {
  const now = Math.floor(clock.now() / MINUTE) * MINUTE;
  const last = host.record.cronAt ?? now - MINUTE;
  if (now <= last || !host.hasPackage('cron') || host.units.state('cron.service').active === 'inactive')
    return;
  const lines = await crontabs(host);
  // A machine nobody gave work to does not have to be looked at every minute after the page was opened again.
  const own = lines.some((l) => !/run-parts|e2scrub|anacron|sysstat|debian-sa1/.test(l.command));
  if (own || host.record.cronAt) host.update((r) => void (r.cronAt = own ? now : undefined));
  // Skipped time is not made up for beyond a few minutes, like cron after the clock was changed.
  for (let at = Math.max(last + MINUTE, now - 2 * MINUTE); at <= now; at += MINUTE)
    for (const line of lines) {
      if (!cronMatches(line, at)) continue;
      const pid = host.newPid();
      host.journal.add({
        unit: 'cron.service',
        who: 'CRON',
        pid,
        text: `(${line.user}) CMD (${line.command})`,
        level: 6
      });
      void run(host, line.user, line.command, { env: line.env }).then((size) => {
        if (size)
          host.journal.add({
            unit: 'cron.service',
            who: 'CRON',
            pid,
            text: '(CRON) info (No MTA installed, discarding output)',
            level: 6
          });
      });
    }
}

/** Lines that start with @reboot. */
export async function bootJobs(host: Host): Promise<void> {
  for (const line of await crontabs(host))
    if (!line.when) void run(host, line.user, line.command, { env: line.env });
}

function atJobs(host: Host): void {
  const due = (host.record.queue ?? []).filter((j) => j.at <= clock.now());
  if (!due.length) return;
  host.update((r) => void (r.queue = r.queue?.filter((j) => !due.some((d) => d.id === j.id))));
  for (const job of due) void run(host, job.user, job.script, { cwd: job.cwd });
}

/** Programs with the whole window to themselves: nothing is lost with them. */
const WINDOWS =
  /^(?:ssh|mosh|tmux|screen|vim?|nvim|nano|emacs|less|more|man|w?top|htop|nvtop|btop|watch|tail|sleep|cat|read|wait)$/;
const seen = new WeakSet<Job>();

/** Writes down what is running here, so that a login after a reload can say what the page took with it. */
export function noteRunning(host: Host): void {
  const now = [...host.jobs].filter((j) => j.typed && j.state !== 'done');
  const running = now
    .filter((j) => seen.has(j) && !host.record.daemons.some((d) => d.pid === j.pgid))
    .map((j) => j.command.split('\n')[0].trim().slice(0, 120))
    .filter((command) => {
      const [program = '', ...args] = command
        .replace(/^(?:(?:sudo|nohup|exec|time|\w+=\S*)\s+)+/, '')
        .split(/\s+/);
      // A shell without a script is a prompt.
      return program && !WINDOWS.test(program) && !(/^(?:ba|z|da)?sh$/.test(program) && !args.length);
    });
  for (const job of now) seen.add(job);
  const before = host.record.running ?? [];
  if (running.length === before.length && running.every((command, i) => command === before[i])) return;
  host.update((r) => void (r.running = running.length ? running : undefined));
}

let looking = false;
/** Timers, cron and at of every server that is up; and services come back after the page was closed. */
export async function tickServers(): Promise<void> {
  for (const host of allHosts()) {
    noteRunning(host);
    noteLogs(host);
  }
  if (looking) return;
  looking = true;
  try {
    const compute = tryService('compute');
    const open = new Set(allHosts().map((h) => h.key));
    for (const [key, record] of Object.entries(shellState.get().hosts)) {
      const busy =
        !!record.queue?.length ||
        !!record.cronAt ||
        Object.entries(record.units ?? {}).some(
          ([name, u]) =>
            /^(active|activating)$/.test(u.active) && (name.endsWith('.timer') || name.endsWith('.service'))
        );
      if (!busy && !open.has(key)) continue;
      const machine = compute?.machine(key);
      if (!machine?.volume || machine.kind === 'notebook') continue;
      const host = getHost({
        machineId: machine.id,
        volume: machine.volume,
        user: machine.ssh.user,
        host: machine.ssh.host
      });
      if (host.kind !== 'owned' || host.trouble || !record.seeded) continue;
      await host.ready();
      await host.units.tick();
      await cron(host);
      atJobs(host);
    }
  } finally {
    looking = false;
  }
}
