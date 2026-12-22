import { bus } from '@/kernel/bus';
import { Discard, ExitShell, LoopControl, ReturnFrom } from './lang/control';
import { Shell } from './lang/shell';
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
  /** Process it runs in, when a program started it. */
  pid?: number;
}

/** !!, !$, !n, !-n, !text, ^a^b. null when nothing changed; throws when the event does not exist. */
export function expandHistory(line: string, history: string[]): string | null {
  const swap = /^\^([^^]+)\^([^^]*)\^?$/.exec(line);
  if (swap) {
    const last = history.at(-1) ?? '';
    if (!last.includes(swap[1])) throw new Error(`:s${line}: substitution failed`);
    return last.replace(swap[1], swap[2]);
  }
  // The text of a here-document stays as it is.
  const here = /<<-?\s*['"\\]?\w/.test(line) ? line.indexOf('\n') : -1;
  if (here >= 0) {
    const head = expandHistory(line.slice(0, here), history);
    return head === null ? null : head + line.slice(here);
  }
  if (!line.includes('!')) return null;
  let out = '';
  let single = false;
  let double = false;
  let changed = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" && !double) single = !single;
    if (c === '"' && !single) double = !double;
    if (c === '#' && !single && !double && (!i || /[\s;&()|<>]/.test(line[i - 1])))
      return changed ? out + line.slice(i) : null;
    if (c === '\\') {
      out += c + (line[++i] ?? '');
      continue;
    }
    const event =
      c === '!' && !single
        ? /^!(?!\()(!|\$|\^|\*|-?\d+|\?[^?\s]+\??|[A-Za-z./_][^\s;|&'":]*)/.exec(line.slice(i))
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
  const sh = new Shell(host, {
    cwd: options.cwd ?? host.home,
    tty,
    interactive: true,
    env: options.env,
    user: options.user
  });
  if (options.pid) sh.pid = options.pid;
  sh.login = Boolean(options.login);
  options.onShell?.(sh);
  // A program that is already in the list is this very shell.
  const entry = options.pid
    ? null
    : host.addProcess({
        command: options.login ? '-bash' : 'bash',
        tty: tty.name,
        pid: sh.pid,
        state: 'Ss',
        user: sh.user
      });
  const home = host.accounts.user(sh.user)?.home ?? host.home;
  const historyFile = `${home}/.bash_history`;
  sh.history = (await host.fs.readText(historyFile).catch(() => '')).split('\n').filter(Boolean).slice(-1000);
  sh.assign('HISTFILE', historyFile);

  const ioFor = (job: Job): Io => {
    const { extra, ...streams } = sh.redirected;
    return { stdin: new TtyReader(tty, job), stdout: tty, stderr: tty, ...streams, extra: new Map(extra) };
  };
  let exit: number | null = null;
  /** The rest of the line is not run after an error in it. */
  let abandoned = false;

  /** Runs a parsed line; each statement is a job of its own, so Ctrl-C and Ctrl-Z act on it alone. */
  const run = async (script: Script): Promise<void> => {
    abandoned = false;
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
          if (error instanceof Discard || error instanceof ReturnFrom) {
            abandoned = true;
            return error.status;
          }
          if (error instanceof LoopControl) return 0;
          if (!(error instanceof ExitShell)) throw error;
          exit = error.status;
          return error.status;
        }
      });
      sh.status = await foreground(sh, job);
      if (exit !== null || abandoned) return;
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
        return await sh.sourceFile(text, path, null, ioFor(job), job);
      } catch (error) {
        if (error instanceof ExitShell) exit = error.status;
        else if (!(error instanceof Discard)) throw error;
        return error.status;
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
      if (await host.fs.exists(`${home}/.bash_profile`)) await source(`${home}/.bash_profile`);
      else await source(`${home}/.profile`);
    } else if (!options.failsafe) await source(`${home}/.bashrc`);

    let typed = options.command;
    let edit = '';
    let endings = 0;
    while (exit === null) {
      parent.check();
      for (const job of sh.jobs.filter((j) => j.state === 'done')) tty.write(`${describeJob(sh, job)}\n`);
      sh.jobs = sh.jobs.filter((j) => j.state !== 'done');

      const promptJob = new Job('prompt', parent);
      for (const hook of sh.array('PROMPT_COMMAND') ?? [sh.get('PROMPT_COMMAND')]) {
        if (!hook) continue;
        const { status } = sh;
        const job = new Job(hook, parent);
        await sh.supervise(job, () => sh.runText(hook, ioFor(job), job));
        sh.status = status;
      }
      const prompt = await sh.promptText('PS1', promptJob, ioFor(promptJob));
      if (typed !== undefined) {
        const text = typed;
        typed = undefined;
        queueMicrotask(() => tty.input(`${text}\r`));
      }
      // Output without a line break at its end stays readable: the prompt would be drawn over it.
      if (tty.column) tty.write('\n');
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
      const aliases = sh.shopt.expand_aliases ? sh.aliases : undefined;
      while (!script) {
        try {
          script = parse(text, { open: true, aliases });
        } catch (error) {
          if (!(error instanceof SyntaxProblem)) throw error;
          if (error.incomplete) {
            const prompt2 = await sh.promptText('PS2', promptJob, ioFor(promptJob));
            const added: string[] = [];
            let more: Awaited<ReturnType<typeof readline>>;
            // Inside a here-document nothing changes until its end is typed, so there is nothing to read again.
            do {
              more = await readline(tty, prompt2, {
                history: sh.history,
                complete: (part) => complete(sh, part),
                job: parent
              });
              if (typeof more === 'string') added.push(more);
            } while (
              typeof more === 'string' &&
              error.waitsFor !== undefined &&
              !more.split('\n').some((l) => l.replace(/^\t+/, '') === error.waitsFor)
            );
            if (typeof more === 'string') {
              text += `\n${added.join('\n')}`;
              continue;
            }
            if (more === null) {
              if (error.waitsFor !== undefined) {
                // Ctrl-D ends the document, with a warning.
                text += `\n${added.join('\n')}\n`;
                script = parse(text, { aliases, warn: (message) => tty.write(`bash: ${message}\n`) });
                break;
              }
              tty.write('bash: syntax error: unexpected end of file\n');
            }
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
    await sh.supervise(last, async () => {
      const status = await sh.finishWithTrap(ioFor(last), last);
      await sh.release(ioFor(last));
      return status;
    });
    return exit ?? sh.status;
  } finally {
    sh.hangUp();
    if (entry) host.unregister(entry);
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
