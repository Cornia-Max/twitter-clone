import { Fatal } from '../host/proc';
import { signalName, signalNumber, SIGNALS } from '../host/errors';
import { singleQuote } from './escapes';
import { SIGNAL_TEXT } from './shell';
import type { Job } from '../host/job';
import type { Builtin } from './builtins';
import type { Shell } from './shell';

/** The job a %spec or pid refers to. */
export function findJob(sh: Shell, spec: string | undefined): Job | undefined {
  const live = sh.jobs.filter((j) => j.state !== 'done');
  if (!spec || spec === '%%' || spec === '%+' || spec === '%')
    return live.findLast((j) => j.state === 'stopped') ?? live.at(-1);
  if (spec === '%-') return live.at(-2) ?? live.at(-1);
  if (/^%\d+$/.test(spec)) return sh.jobs.find((j) => j.number === Number(spec.slice(1)));
  if (spec.startsWith('%?')) return live.find((j) => j.command.includes(spec.slice(2)));
  if (spec.startsWith('%')) return live.find((j) => j.command.startsWith(spec.slice(1)));
  return sh.jobs.find((j) => j.pgid === Number(spec));
}

export function describeJob(sh: Shell, job: Job, withPid = false): string {
  const live = sh.jobs.filter((j) => j.state !== 'done' || j === job);
  const mark = job === live.at(-1) ? '+' : job === live.at(-2) ? '-' : ' ';
  const state =
    job.state === 'running'
      ? 'Running'
      : job.state === 'stopped'
        ? 'Stopped'
        : job.killedBy
          ? (SIGNAL_TEXT[job.killedBy] ?? signalName(job.killedBy))
          : job.exitCode
            ? `Exit ${job.exitCode}`
            : 'Done';
  return `[${job.number}]${mark} ${withPid ? `${String(job.pgid).padStart(5)} ` : ' '}${state.padEnd(24)}${job.command}${job.state === 'running' ? ' &' : ''}`;
}

/** Puts a job in the foreground and waits until it ends or stops again. */
export async function foreground(sh: Shell, job: Job): Promise<number> {
  const { tty } = sh;
  if (tty) tty.foreground = job;
  let off = (): void => undefined;
  const stopped = new Promise<'stopped'>((resolve) => {
    off = job.onChange(() => job.state === 'stopped' && resolve('stopped'));
  });
  if (job.state === 'stopped') job.resume();
  const outcome = await Promise.race([job.finished, stopped]);
  off();
  if (tty) tty.foreground = null;
  if (outcome === 'stopped') {
    sh.addJob(job);
    if (tty?.column) tty.write('\n');
    tty?.write(`\n${describeJob(sh, job)}\n`);
    return 148;
  }
  sh.jobs = sh.jobs.filter((j) => j !== job);
  return outcome;
}

const trapName = (signal: string): string | null => {
  const upper = signal.toUpperCase().replace(/^SIG/, '');
  if (upper === '0' || upper === 'EXIT') return 'EXIT';
  if (/^(ERR|DEBUG|RETURN)$/.test(upper)) return upper;
  if (/^\d+$/.test(upper)) return Number(upper) <= 64 ? signalName(Number(upper)) : null;
  return upper in SIGNALS ? upper : null;
};
const trapOrder = (name: string): number =>
  name === 'EXIT'
    ? 0
    : name === 'DEBUG'
      ? 100
      : name === 'ERR'
        ? 101
        : name === 'RETURN'
          ? 102
          : SIGNALS[name];

export const JOBS: Record<string, Builtin> = {
  jobs(sh, args, io) {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const named = args.filter((a) => !a.startsWith('-'));
    let status = 0;
    const chosen = named.length
      ? named.flatMap((spec) => {
          const job = findJob(sh, spec);
          if (job) return [job];
          sh.complain(io, `jobs: ${spec}: no such job`);
          status = 1;
          return [];
        })
      : sh.jobs;
    for (const job of chosen) {
      if (
        job.disowned ||
        (flags.includes('r') && job.state !== 'running') ||
        (flags.includes('s') && job.state !== 'stopped')
      )
        continue;
      io.stdout.write(
        flags.includes('p') ? `${job.pgid}\n` : `${describeJob(sh, job, flags.includes('l'))}\n`
      );
    }
    sh.forgetEnded(chosen.filter((j) => j.state === 'done'));
    return status;
  },
  async fg(sh, args, io) {
    if (!sh.interactive && !sh.options.monitor) throw new Fatal('no job control');
    const job = findJob(sh, args[0]);
    if (!job || job.state === 'done') throw new Fatal(`${args[0] ?? 'current'}: no such job`);
    io.stdout.write(`${job.command}\n`);
    return foreground(sh, job);
  },
  bg(sh, args, io) {
    if (!sh.interactive && !sh.options.monitor) throw new Fatal('no job control');
    for (const spec of args.length ? args : [undefined]) {
      const job = findJob(sh, spec);
      if (!job) throw new Fatal(`${spec ?? 'current'}: no such job`);
      if (job.state === 'running') throw new Fatal(`job ${job.number} already in background`, 0);
      io.stdout.write(`[${job.number}]+ ${job.command} &\n`);
      job.resume();
    }
    return 0;
  },
  async wait(sh, args, io, job) {
    let any = false;
    let into: string | null = null;
    const specs: string[] = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-n') any = true;
      else if (args[i] === '-f') continue;
      else if (args[i] === '-p') {
        into = args[++i] ?? null;
        if (into) sh.unset(into);
      } else if (args[i] !== '--') specs.push(args[i]);
    }
    let status = 0;
    const found = specs.map((spec) => {
      const target = findJob(sh, spec);
      if (!target && !sh.ended.has(Number(spec))) {
        if (!/^(%.*|\d+)$/.test(spec)) sh.complain(io, `wait: \`${spec}': not a pid or valid job spec`);
        else
          sh.complain(
            io,
            spec.startsWith('%')
              ? `wait: ${spec}: no such job`
              : `wait: pid ${spec} is not a child of this shell`
          );
        status = spec.startsWith('%') || /^\d+$/.test(spec) ? 127 : 1;
      }
      return { spec, target };
    });
    const until = async <T>(promise: Promise<T>): Promise<T> => {
      const heard = await sh.listen(
        promise.then((value) => ({ value })),
        job
      );
      if ('signal' in heard) throw new Interrupted(heard.signal);
      return heard.value;
    };
    try {
      if (any) {
        const pool = specs.length ? found.flatMap((f) => f.target ?? []) : sh.jobs.filter((j) => !j.disowned);
        if (!pool.length) return 127;
        // The one that ended first and that nobody asked about yet.
        const first =
          pool.find((j) => j.state === 'done') ??
          (await until(Promise.race(pool.map((j) => j.finished.then(() => j)))));
        if (into) sh.assign(into, String(first.pgid));
        sh.forgetEnded([first]);
        sh.ended.delete(first.pgid);
        return first.exitCode;
      }
      if (!specs.length) {
        for (const other of [...sh.jobs])
          if (!other.disowned && other.state === 'running') await until(other.finished);
        sh.forgetEnded();
        return 0;
      }
      for (const { spec, target } of found) {
        if (target) {
          status = await until(target.finished);
          if (into) sh.assign(into, String(target.pgid));
          sh.forgetEnded([target]);
        } else if (sh.ended.has(Number(spec))) status = sh.ended.get(Number(spec)) as number;
        else status = 127;
      }
      return status;
    } catch (error) {
      if (error instanceof Interrupted) return 128 + error.number;
      throw error;
    }
  },
  disown(sh, args) {
    const specs = args.filter((a) => !a.startsWith('-'));
    const chosen =
      args.some((a) => /^-\w*[ar]/.test(a)) && !specs.length
        ? [...sh.jobs]
        : (specs.length ? specs : [undefined]).map((s) => findJob(sh, s));
    for (const [i, job] of chosen.entries()) {
      if (!job) throw new Fatal(`${specs[i] ?? 'current'}: no such job`);
      job.ignoresHangup = true;
      if (!args.includes('-h')) job.disowned = true;
    }
    if (!args.includes('-h')) sh.jobs = sh.jobs.filter((j) => !j.disowned);
    return 0;
  },
  async kill(sh, args, io, self) {
    let signal: number | null = SIGNALS.TERM;
    const list = [...args];
    if (/^-[lL]$/.test(list[0] ?? '')) {
      let status = 0;
      if (list.length > 1)
        for (const spec of list.slice(1)) {
          if (/^\d+$/.test(spec)) {
            const number = Number(spec) > 128 ? Number(spec) - 128 : Number(spec);
            io.stdout.write(`${number === 0 ? 'EXIT' : signalName(number)}\n`);
          } else if (signalNumber(spec) === null) {
            sh.complain(io, `kill: ${spec}: invalid signal specification`);
            status = 1;
          } else io.stdout.write(`${signalNumber(spec)}\n`);
        }
      else {
        const names = Object.entries(SIGNALS).sort((a, b) => a[1] - b[1]);
        for (let i = 0; i < names.length; i += 5)
          io.stdout.write(
            `${names
              .slice(i, i + 5)
              .map(([n, k]) => `${String(k).padStart(2)}) SIG${n}`)
              .join('\t')}\n`
          );
      }
      return status;
    }
    let shown = '';
    if (list[0] === '-s' || list[0] === '-n') {
      shown = list[1] ?? '';
      signal = signalNumber(shown);
      list.splice(0, 2);
    } else if (/^-\w+$/.test(list[0] ?? '')) {
      shown = list[0].slice(1);
      signal = signalNumber(shown);
      list.shift();
    }
    if (list[0] === '--') list.shift();
    if (shown === '0' || shown.toUpperCase() === 'EXIT') signal = 0;
    if (signal === null || signal > 64) throw new Fatal(`${shown}: invalid signal specification`);
    if (!list.length)
      throw new Fatal(
        'kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]',
        2,
        false
      );
    let status = 0;
    for (const target of list) {
      if (target.startsWith('%')) {
        const job = findJob(sh, target);
        if (job) job.kill(signal);
        else {
          sh.complain(io, `kill: ${target}: no such job`);
          status = 1;
        }
        continue;
      }
      if (!/^-?\d+$/.test(target)) {
        sh.complain(io, `kill: ${target}: arguments must be process or job IDs`);
        status = 1;
        continue;
      }
      const pid = Number(target);
      if (pid === sh.pid || pid === 0 || (pid === Number(sh.param('BASHPID')) && pid)) {
        // An interactive shell shrugs off TERM and the like.
        if (signal && (!sh.interactive || signal === SIGNALS.KILL || signal === SIGNALS.HUP)) {
          if (pid === sh.pid && sh.home && sh.home !== self) sh.home.kill(signal);
          else self.kill(signal);
          self.check();
        }
        continue;
      }
      const own = sh.jobs.find((j) => j.pgid === Math.abs(pid));
      if (own?.state === 'done') {
        sh.complain(io, `kill: (${target}) - No such process`);
        status = 1;
        continue;
      }
      const problem = sh.host.signal(Math.abs(pid), signal);
      if (problem) {
        sh.complain(io, `kill: (${target}) - ${problem}`);
        status = 1;
      }
    }
    return status;
  },

  trap(sh, args, io, job) {
    if (args[0] === '-l') return JOBS.kill(sh, ['-l'], io, job);
    if (args[0] === '--') args = args.slice(1);
    const print = args[0] === '-p';
    if (!args.length || print) {
      const from = sh.inheritedTraps ?? sh.traps;
      const names =
        args.length > 1
          ? args.slice(1).map((a) => trapName(a) ?? a)
          : [...from.keys()].sort((a, b) => trapOrder(a) - trapOrder(b));
      for (const name of names) {
        const action = from.get(name);
        if (action !== undefined)
          io.stdout.write(
            `trap -- ${singleQuote(action)} ${name === 'EXIT' || trapOrder(name) >= 100 ? name : `SIG${name}`}\n`
          );
      }
      return 0;
    }
    let [action, ...signals] = args as [string | undefined, ...string[]];
    if (!signals.length || /^\d+$/.test(action as string)) {
      // `trap INT` puts it back.
      signals = args;
      action = undefined;
      if (args.length === 1 && trapName(args[0]) === null)
        throw new Fatal('trap: usage: trap [-lp] [[arg] signal_spec ...]', 2, false);
    } else if (action === '-') action = undefined;
    let status = 0;
    for (const signal of signals) {
      const name = trapName(signal);
      if (name === null) {
        sh.complain(io, `trap: ${signal}: invalid signal specification`);
        status = 1;
      } else sh.setTrap(name, action, sh.home ?? job);
    }
    return status;
  },
  suspend(sh, _, __, job) {
    if (!sh.interactive && !sh.options.monitor) throw new Fatal('cannot suspend: no job control');
    if (sh.login) throw new Fatal('cannot suspend a login shell');
    job.stop();
    return 0;
  }
};

class Interrupted extends Error {
  constructor(readonly number: number) {
    super('interrupted');
  }
}
