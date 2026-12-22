import { bus } from '@/kernel/bus';
import { ExitShell, Shell } from './lang/shell';
import { SyntaxProblem, parse } from './lang/parser';
import { describeJob, foreground } from './lang/builtins';
import { Job } from './host/job';
import { SIGNALS } from './host/errors';
import { complete } from './complete';
import { readline } from './tty/readline';
import { TtyReader } from './tty/tty';
import type { Host } from './host/host';
import type { Io } from './lang/shell';
import type { Script } from './lang/ast';
import type { Tty } from './tty/tty';

export interface InteractOptions {
  cwd?: string;
  env?: Record<string, string>;
  /** Who it runs as, when not the one that logged in. */
  user?: string;
  /** Job this shell lives in: the window, ssh, or the shell it was started from. When it dies, the shell does. */
  parent: Job;
  /** Reads .profile instead of only .bashrc. */
  login?: boolean;
  /** Android's sh: none of the start-up files, and its plain prompt. */
  failsafe?: boolean;
  onShell?: (shell: Shell) => void;
  /** Typed for the player at the first prompt. */
  command?: string;
}

/** !!, !$, !n, !-n, !text, ^a^b. null when nothing changed; throws when the event does not exist. */
export function expandHistory(line: string, history: string[]): string | null {
  const swap = /^\^([^^]+)\^([^^]*)\^?$/.exec(line);
  if (swap) {
    const last = history.at(-1) ?? '';
    if (!last.includes(swap[1])) throw new Error(`:s${line}: substitution failed`);
    return last.replace(swap[1], swap[2]);
  }
  if (!line.includes('!')) return null;
  let out = '';
  let single = false;
  let changed = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'") single = !single;
    if (c === '\\') {
      out += c + (line[++i] ?? '');
      continue;
    }
    const event =
      c === '!' && !single
        ? /^!(!|\$|\^|\*|-?\d+|\?[^?\s]+\??|[A-Za-z./_][^\s;|&'":]*)/.exec(line.slice(i))
        : null;
    if (!event) {
      out += c;
      continue;
    }
    const spec = event[1].replace(/(?!^):.*/, '');
    let found: string | undefined;
    if (spec === '!') found = history.at(-1);
    else if (spec === '$') found = history.at(-1)?.trim().split(/\s+/).at(-1);
    else if (spec === '^') found = history.at(-1)?.trim().split(/\s+/)[1];
    else if (spec === '*') found = history.at(-1)?.trim().split(/\s+/).slice(1).join(' ');
    else if (/^-?\d+$/.test(spec))
      found = Number(spec) < 0 ? history.at(Number(spec)) : history[Number(spec) - 1];
    else if (spec.startsWith('?')) found = history.findLast((h) => h.includes(spec.replace(/\?/g, '')));
    else found = history.findLast((h) => h.startsWith(spec));
    if (found === undefined) throw new Error(`${event[0]}: event not found`);
    let used = 1 + spec.length;
    const pick = /^:(?:(\d+)(-(\d+|\$)?)?|([$^*]))/.exec(line.slice(i + used));
    if (pick) {
      const words =
        found.trim().match(/(?:\$\(\(.*?\)\)|\$\(.*?\)|"(?:\\.|[^"])*"|'[^']*'|\\.|[^\s"'\\])+/g) ?? [];
      const from = pick[1] ? Number(pick[1]) : pick[4] === '$' ? words.length - 1 : 1;
      const to =
        pick[4] === '*' || pick[3] === '$'
          ? words.length
          : pick[3]
            ? Number(pick[3]) + 1
            : pick[2]
              ? words.length - 1
              : from + 1;
      if (from >= words.length && pick[4] !== '*') throw new Error(`${pick[0]}: bad word specifier`);
      found = words.slice(from, to).join(' ');
      used += pick[0].length;
    }
    out += found;
    i += used - 1;
    changed = true;
  }
  return changed ? out : null;
}

/** Interactive bash on a terminal, until `exit`, Ctrl-D or the death of `parent`. Resolves with its exit status. */
export async function interact(host: Host, tty: Tty, options: InteractOptions): Promise<number> {
  const { parent } = options;
  const sh = new Shell(host, { cwd: options.cwd ?? host.home, tty, interactive: true, env: options.env, user: options.user });
  sh.login = Boolean(options.login);
  options.onShell?.(sh);
  const entry = host.addProcess({
    command: options.login ? '-bash' : 'bash',
    tty: tty.name,
    pid: sh.pid,
    state: 'Ss'
  });
  const historyFile = `${host.home}/.bash_history`;
  sh.history = (await host.fs.readText(historyFile).catch(() => '')).split('\n').filter(Boolean).slice(-1000);
  sh.assign('HISTFILE', historyFile);

  const ioFor = (job: Job): Io => ({ stdin: new TtyReader(tty, job), stdout: tty, stderr: tty });
  let exit: number | null = null;

  /** Runs a parsed line; each statement is a job of its own, so Ctrl-C and Ctrl-Z act on it alone. */
  const run = async (script: Script): Promise<void> => {
    for (const statement of script.statements) {
      const job = new Job(statement.source, parent);
      job.pgid = host.newPid();
      if (statement.background) {
        sh.background(statement, ioFor(job), job);
        sh.status = 0;
        continue;
      }
      void sh.supervise(job, async () => {
        try {
          return await sh.statement(statement, ioFor(job), job);
        } catch (error) {
          if (!(error instanceof ExitShell)) throw error;
          exit = error.status;
          return error.status;
        }
      });
      sh.status = await foreground(sh, job);
      if (exit !== null) return;
      if (job.killedBy === SIGNALS.INT) return;
      // When the connection is gone nobody reads why the program ended.
      if (parent?.signal.aborted) return;
      if (job.killedBy && job.killedBy !== SIGNALS.PIPE)
        tty.write(
          `${{ [SIGNALS.KILL]: 'Killed', [SIGNALS.TERM]: 'Terminated', [SIGNALS.QUIT]: 'Quit (core dumped)', [SIGNALS.HUP]: 'Hangup' }[job.killedBy] ?? ''}\n`
        );
    }
  };
  const source = async (path: string): Promise<void> => {
    const text = await host.fs.readText(path).catch(() => null);
    if (text === null) return;
    const job = new Job(path, parent);
    await sh.supervise(job, async () => {
      sh.source = path;
      try {
        return await sh.runText(text, ioFor(job), job);
      } finally {
        sh.source = null;
      }
    });
  };

  try {
    sh.assign('PS1', '\\s-\\v\\$ ');
    sh.assign('BASH', '/bin/bash');
    if (options.failsafe) sh.assign('PS1', ':$PWD $ ');
    else if (host.kind === 'phone') await source('/data/data/com.termux/files/usr/etc/bash.bashrc');
    if (options.login && host.kind !== 'phone') {
      if (await host.fs.exists(`${host.home}/.bash_profile`)) await source(`${host.home}/.bash_profile`);
      else await source(`${host.home}/.profile`);
    } else if (!options.failsafe) await source(`${host.home}/.bashrc`);

    let typed = options.command;
    let edit = '';
    let endings = 0;
    while (exit === null) {
      parent.check();
      for (const job of sh.jobs.filter((j) => j.state === 'done')) tty.write(`${describeJob(sh, job)}\n`);
      sh.jobs = sh.jobs.filter((j) => j.state !== 'done');

      const promptJob = new Job('prompt', parent);
      const hook = sh.get('PROMPT_COMMAND');
      if (hook) {
        const { status } = sh;
        await sh.supervise(promptJob, () => sh.runText(hook, ioFor(promptJob), promptJob));
        sh.status = status;
      }
      const prompt = await sh.promptText('PS1', promptJob, ioFor(promptJob));
      if (typed !== undefined) {
        const text = typed;
        typed = undefined;
        queueMicrotask(() => tty.input(`${text}\r`));
      }
      let line = await readline(tty, prompt, {
        history: sh.history,
        complete: (text) => complete(sh, text),
        initial: edit,
        job: parent
      });
      edit = '';
      if (line === null) {
        if (sh.jobs.some((j) => j.state === 'stopped') && !endings++) {
          tty.write('There are stopped jobs.\n');
          continue;
        }
        tty.write(options.login ? 'logout\n' : 'exit\n');
        break;
      }
      if (typeof line !== 'string') {
        sh.status = 130;
        continue;
      }
      if (!line.trim()) continue;
      try {
        const expanded = expandHistory(line, sh.history);
        if (expanded !== null) {
          if (sh.shopt.histverify) {
            edit = expanded;
            continue;
          }
          line = expanded;
          tty.write(`${line}\n`);
        }
      } catch (error) {
        tty.write(`bash: ${(error as Error).message}\n`);
        continue;
      }

      let text: string = line;
      let script: Script | null = null;
      while (!script) {
        try {
          script = parse(text);
        } catch (error) {
          if (!(error instanceof SyntaxProblem)) throw error;
          if (error.incomplete) {
            const more = await readline(tty, await sh.promptText('PS2', promptJob, ioFor(promptJob)), {
              history: sh.history,
              complete: (part) => complete(sh, part),
              job: parent
            });
            if (typeof more === 'string') {
              text += `\n${more}`;
              continue;
            }
            if (more === null) tty.write('bash: syntax error: unexpected end of file\n');
            sh.status = more === null ? 2 : 130;
          } else {
            tty.write(`bash: ${error.message}\n`);
            sh.status = 2;
          }
          break;
        }
      }
      const control = sh.get('HISTCONTROL') ?? '';
      if (
        !(/ignore(space|both)/.test(control) && text.startsWith(' ')) &&
        !(/ignore(dups|both)/.test(control) && sh.history.at(-1) === text)
      ) {
        sh.history.push(text);
        void host.fs.append(historyFile, `${text}\n`).catch(() => undefined);
      }
      if (!script) continue;
      endings = 0;
      await run(script);
      sh.announce(text, sh.status);
    }
    const last = new Job('exit', parent);
    await sh.supervise(last, () => sh.finishWithTrap(ioFor(last), last));
    return exit ?? sh.status;
  } finally {
    sh.hangUp();
    host.unregister(entry);
  }
}

/** Calls back once when the machine stops answering. */
export function whenDown(host: Host, callback: () => void): () => void {
  if (!host.machineId) return () => undefined;
  const off = bus.on('machine.status', () => {
    if (!host.trouble) return;
    off();
    callback();
  });
  return off;
}
