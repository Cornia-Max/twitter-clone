import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { openPython } from '../../python';
import { SIGNALS } from '../host/errors';
import { listen } from '../host/network';
import { Fatal, options } from '../host/proc';
import { readline } from '../tty/readline';
import { createVenv, venvOf } from './packages';
import { serveDirectory } from './deploy';
import { stamp } from './util';
import type { Proc, Program } from '../host/proc';
import type { PythonExecOptions, PythonOutput, PythonSession } from '@/contracts/runtime';

const VERSION = '3.14.2';
/** What a session says while its interpreter comes up. */
const STARTING = 'Starting Python';

/**
 * Real Python says nothing while it imports, for a second or two. On a phone the same libraries take much longer, and a
 * dark screen looks like a program that hangs: one line tells what is being waited for, until the program prints.
 */
class Waiting {
  private loading = '';
  private drawn = false;
  private readonly timer?: ReturnType<typeof setInterval>;
  private readonly off?: () => void;
  constructor(
    private readonly p: Proc,
    session: PythonSession
  ) {
    if (!p.stdout.isTty || !p.stderr.isTty) return;
    const started = performance.now();
    this.loading = session.progress;
    this.off = session.subscribe(() => {
      if (session.progress || this.loading === STARTING) this.loading = session.progress;
    });
    this.timer = setInterval(() => {
      const seconds = Math.round((performance.now() - started) / 1000);
      if (seconds < 4 || !this.loading) return;
      const line = `[mirrorworld] ${this.loading}, ${seconds} s`;
      this.drawn = true;
      p.stderr.write(`\r\x1b[K\x1b[2m${line.slice(0, p.cols - 1)}\x1b[0m`);
    }, 1000);
  }
  over(): void {
    clearInterval(this.timer);
    this.off?.();
    if (this.drawn) this.p.stderr.write('\r\x1b[K');
    this.drawn = false;
  }
}

/** One interpreter process: a session of the Python runtime wired to this program's streams. */
class Interpreter {
  readonly session: PythonSession;
  private unlisten: (() => void)[] = [];
  private failure = '';
  private waiting?: Waiting;
  /** Signals the program takes itself: not every one ends it. */
  private caught = new Map<number, () => void>();
  /** IPython labels what a statement returns. */
  label = '';
  constructor(
    private readonly p: Proc,
    venv?: string
  ) {
    const { host } = p;
    try {
      this.session = openPython({
        machineId: host.machineId,
        volume: host.volume,
        cwd: p.cwd,
        venv,
        terminal: true
      });
    } catch (error) {
      throw new Fatal(`Python cannot start here: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.unlisten.push(p.job.trap(SIGNALS.INT, () => this.session.interrupt()));
  }
  private output = (o: PythonOutput): void => {
    const { p } = this;
    const text = o.text ?? '';
    if (o.kind === 'error') this.failure = text;
    p.job.whenRunning(() => {
      this.waiting?.over();
      if (o.kind === 'stdout') p.stdout.write(text);
      else if (o.kind === 'stderr') p.stderr.write(text);
      else if (o.kind === 'error') p.stderr.write(text.endsWith('\n') ? text : `${text}\n`);
      else if (o.kind === 'clear') p.stdout.write('\r\x1b[K');
      else if (text) p.stdout.write(`${o.kind === 'result' ? this.label : ''}${text}\n`);
    });
  };
  async run(code: string, extra: Partial<PythonExecOptions> = {}): Promise<number> {
    const { p } = this;
    this.failure = '';
    const input = new InputQueue(p);
    const opts: PythonExecOptions = {
      filename: '<stdin>',
      cwd: p.cwd,
      env: p.env,
      tty: p.stdout.isTty ? { cols: p.cols, rows: p.rows } : undefined,
      onOutput: this.output,
      pid: p.pid,
      ppid: p.shell.parentOf(p.pid),
      readLine: (prompt, o) => {
        this.waiting?.over();
        return input.line(prompt, o);
      },
      onCatch: (signal, on) => {
        this.caught.get(signal)?.();
        this.caught.delete(signal);
        if (on)
          this.caught.set(
            signal,
            p.job.trap(signal, () => this.session.interrupt(signal))
          );
      },
      ...extra
    };
    this.waiting = new Waiting(p, this.session);
    // What Python does is computed on this machine, so it does not count as waiting.
    const { ok, error = '' } = await p.job
      .race(this.session.exec(code, opts))
      .finally(() => this.waiting?.over());
    if (ok) return 0;
    const exit = /^SystemExit(?::\s*(.*))?$/m.exec(error);
    if (exit) {
      const [, value = '0'] = exit;
      if (/^(None|)$/.test(value)) return 0;
      if (/^-?\d+$/.test(value)) return Number(value) & 255;
      p.stderr.write(`${value}\n`);
      return 1;
    }
    if (/^KeyboardInterrupt/m.test(error)) {
      if (!this.failure) p.stderr.write('KeyboardInterrupt\n');
      // It ends itself with the signal, so the shell drops the rest of the line.
      p.job.killedBy = 2;
      return 130;
    }
    if (!this.failure && error) p.stderr.write(`${error}\n`);
    return 1;
  }
  /** Runs quietly and hands back what it printed. */
  async ask(code: string): Promise<string> {
    let text = '';
    const opts: PythonExecOptions = {
      filename: '<codeop>',
      onOutput: (o) => void (o.kind === 'stdout' && (text += o.text ?? ''))
    };
    await this.p.race(this.session.exec(code, opts));
    return text.trim();
  }
  close(): void {
    this.unlisten.forEach((off) => off());
    this.caught.forEach((off) => off());
    this.session.dispose();
  }
}

class InputQueue {
  constructor(private readonly p: Proc) {}
  async line(prompt: string, options?: { secret?: boolean }): Promise<string> {
    const { p } = this;
    const answer = p.stdin.isTty
      ? await p.ask(prompt, options)
      : (p.stdout.write(prompt), await p.stdin.readLine());
    if (answer === null) throw new Error('EOFError: EOF when reading a line');
    return answer.replace(/\n$/, '');
  }
}

/** The dotted module behind a path or name, when it is a file of the player's. */
async function moduleFile(p: Proc, name: string): Promise<string | null> {
  const base = p.path(name.replace(/\./g, '/'));
  for (const file of [`${base}/__main__.py`, `${base}.py`]) if (await p.fs.exists(file)) return file;
  return null;
}

/** Modules that are command-line programs of their own here. */
const MODULES: Record<string, (args: string[]) => string[]> = {
  pip: (a) => ['pip', ...a],
  uv: (a) => ['uv', ...a],
  IPython: (a) => ['ipython', ...a],
  jupyter: (a) => ['jupyter', ...a],
  jupyterlab: (a) => ['jupyter', 'lab', ...a],
  notebook: (a) => ['jupyter', 'notebook', ...a],
  'torch.distributed.run': (a) => ['torchrun', ...a],
  'torch.distributed.launch': (a) => ['torchrun', ...a],
  'accelerate.commands.launch': (a) => ['accelerate', 'launch', ...a],
  'vllm.entrypoints.openai.api_server': (a) => ['vllm', 'serve', ...a],
  'vllm.entrypoints.cli.main': (a) => ['vllm', ...a],
  tensorboard: (a) => ['tensorboard', ...a],
  'tensorboard.main': (a) => ['tensorboard', ...a],
  huggingface_hub: (a) => ['hf', ...a],
  wandb: (a) => ['wandb', ...a],
  nvitop: (a) => ['nvitop', ...a],
  gpustat: (a) => ['gpustat', ...a]
};

export const python: Program = async (p) => {
  let i = 0;
  let interactive = false;
  for (; i < p.args.length; i++) {
    const arg = p.args[i];
    if (arg === '-V' || arg === '--version') return p.line(`Python ${VERSION}`);
    if (arg === '-VV') return p.line(`Python ${VERSION} (main, Nov  6 2025, 13:44:16) [GCC 13.3.0]`);
    if (arg === '-h' || arg === '--help')
      return p.line(
        'usage: python3 [option] ... [-c cmd | -m mod | file | -] [arg] ...\nOptions (and corresponding environment variables):\n-c cmd : program passed in as string (terminates option list)\n-i     : inspect interactively after running script; forces a prompt even\n         if stdin does not appear to be a terminal\n-m mod : run library module as a script (terminates option list)\n-u     : force the stdout and stderr streams to be unbuffered\n-V     : print the Python version number and exit\nfile   : program read from script file\n-      : program read from stdin (default; interactive mode if a tty)\narg ...: arguments passed to program in sys.argv[1:]'
      );
    if (arg === '-W' || arg === '-X') i++;
    else if (arg === '-i') interactive = true;
    else if (!/^-[bBdEhIOqsSuvx]+$/.test(arg)) break;
  }
  const [first, ...rest] = p.args.slice(i);
  if (first === '-m') {
    const [name, ...args] = rest;
    if (!name)
      throw new Fatal(
        "Argument expected for the -m option\nusage: python3 [option] ... [-c cmd | -m mod | file | -] [arg] ...\nTry `python -h' for more information.",
        2,
        false
      );
    if (name === 'venv' || name === 'virtualenv') {
      const dir = args.find((a) => !a.startsWith('-'));
      if (!dir)
        throw new Fatal(
          'usage: venv [-h] [--system-site-packages] [--symlinks | --copies] [--clear] [--upgrade] [--without-pip] [--prompt PROMPT] ENV_DIR [ENV_DIR ...]\nvenv: error: the following arguments are required: ENV_DIR',
          2,
          false
        );
      if (
        p.host.kind === 'owned' &&
        !Object.keys(p.host.record.packages).some((n) => /^python3(\.\d+)?-(venv|full)$/.test(n)) &&
        !p.host.hasPackage('python3-venv')
      )
        throw new Fatal(
          `The virtual environment was not created successfully because ensurepip is not\navailable.  On Debian/Ubuntu systems, you need to install the python3-venv\npackage using the following command.\n\n    apt install python3.14-venv\n\nYou may need to use sudo with that command.  After installing the python3-venv\npackage, recreate your virtual environment.\n\nFailing command: ${p.path(dir)}/bin/python3`,
          1,
          false
        );
      await p.sleep(1200);
      return createVenv(p, dir, {
        pip: !args.includes('--without-pip'),
        clear: args.includes('--clear'),
        system: args.includes('--system-site-packages')
      });
    }
    if (name === 'http.server') return httpServer(p, args);
    const command = MODULES[name]?.(args);
    if (command) {
      if (await p.shell.which(command[0], p.env.PATH)) {
        const venv = await venvOf(p);
        return p.exec(command, venv ? { env: { ...p.env, VIRTUAL_ENV: venv } } : {});
      }
      throw new Fatal(`/usr/bin/python3: No module named ${name.split('.')[0]}`, 1, false);
    }
  }

  const repl = !first && p.stdin.isTty && !!p.tty;
  if (first && first !== '-' && first !== '-c' && first !== '-m' && first.startsWith('-'))
    throw new Fatal(
      `unknown option ${first}\nusage: python3 [option] ... [-c cmd | -m mod | file | -] [arg] ...\nTry \`python -h' for more information.`,
      2
    );
  let code = '';
  let extra: Partial<PythonExecOptions> = {};
  if (first === '-c') {
    if (!rest.length) throw new Fatal('Argument expected for the -c option', 2, false);
    code = rest[0];
    extra = { filename: '<string>', fresh: true, argv: ['-c', ...rest.slice(1)] };
  } else if (first === '-m') {
    const file = await moduleFile(p, rest[0]);
    code = file
      ? await p.fs.readText(file)
      : `import runpy as _r\n_r.run_module(${JSON.stringify(rest[0])}, run_name='__main__', alter_sys=True)\n`;
    extra = { filename: file ?? '<frozen runpy>', fresh: true, argv: [file ?? rest[0], ...rest.slice(1)] };
  } else if (first && first !== '-') {
    const path = p.path(first);
    const stat = await p.fs.stat(path);
    if (!stat)
      throw new Fatal(
        `/usr/bin/python3: can't open file '${path}': [Errno 2] No such file or directory`,
        2,
        false
      );
    const script = stat.type === 'dir' ? `${path}/__main__.py` : path;
    if (stat.type === 'dir' && !(await p.fs.exists(script)))
      throw new Fatal(`/usr/bin/python3: can't find '__main__' module in '${path}'`, 1, false);
    code = await p.fs.readText(script);
    extra = { filename: script, fresh: true, argv: [first, ...rest] };
  } else if (!repl) {
    code = await p.race(p.stdin.text());
    extra = { filename: '<stdin>', fresh: true, argv: ['-', ...rest] };
  }

  // Called by its full path, the machine's own python stays that, whatever is active.
  const own =
    p.argv[0].includes('/') && !(await p.fs.exists(p.path(p.argv[0]).replace(/[^/]+$/, '../pyvenv.cfg')));
  const venv = own ? null : p.host.venv(await venvOf(p));
  const interpreter = new Interpreter(p, venv ?? undefined);
  try {
    if (!repl) {
      const status = await interpreter.run(code, interactive ? { ...extra, fresh: false } : extra);
      return interactive && p.tty ? await prompt(p, interpreter, '>>> ', '... ') : status;
    }
    p.line(
      `Python ${VERSION} (main, Nov  6 2025, 13:44:16) [GCC 13.3.0] on linux\nType "help", "copyright", "credits" or "license" for more information.`
    );
    return await prompt(p, interpreter, '>>> ', '... ');
  } finally {
    interpreter.close();
  }
};

/** A pasted block of several statements is no single one, but complete all the same. */
const COMPLETE = `def _complete(source):
    import codeop
    for how in ('single', 'exec') if '\\n' in source.strip() else ('single',):
        try:
            return 'more' if codeop.compile_command(source, '<stdin>', how) is None else 'done'
        except (SyntaxError, OverflowError, ValueError):
            pass
    return 'done'
`;

/** Read, evaluate, print. Whether a statement is finished is CPython's own decision (codeop). */
async function prompt(
  p: Proc,
  interpreter: Interpreter,
  first: string | ((n: number) => string),
  next: string
): Promise<number> {
  const { tty } = p;
  if (!tty) return 0;
  const file = `${p.host.home}/.python_history`;
  const history = (await p.fs.readText(file).catch(() => '')).split('\n').filter(Boolean);
  const words = new Set(
    'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield print len range open list dict set tuple str int float bool enumerate zip map filter sorted sum min max abs type isinstance torch numpy transformers datasets'.split(
      ' '
    )
  );
  let n = 1;
  let lines: string[] = [];
  for (;;) {
    const label = lines.length ? next : typeof first === 'string' ? first : first(n);
    const line = await readline(tty, label, {
      history,
      job: p.job,
      initial:
        lines.length && typeof first !== 'string'
          ? (/^\s*/.exec(lines.at(-1) ?? '') ?? [''])[0] +
            (/:\s*(#.*)?$/.test(lines.at(-1) ?? '') ? '    ' : '')
          : '',
      complete: (part) => {
        const word = /[A-Za-z_]\w*$/.exec(part)?.[0] ?? '';
        const start = part.length - word.length;
        if (!word)
          return Promise.resolve(
            part.trim() ? null : { start: part.length, options: ['    '], labels: ['    '], suffix: () => '' }
          );
        const found = [...words].filter((w) => w.startsWith(word)).sort();
        return Promise.resolve(
          found.length ? { start, options: found, labels: found, suffix: () => '' } : null
        );
      }
    });
    if (line === null) {
      if (lines.length) {
        lines = [];
        p.line();
        continue;
      }
      p.line();
      return 0;
    }
    if (typeof line !== 'string') {
      lines = [];
      p.line('KeyboardInterrupt');
      continue;
    }
    if (line.trim()) {
      history.push(line);
      void p.fs.append(file, `${line}\n`).catch(() => undefined);
      for (const w of line.match(/[A-Za-z_]\w{3,}/g) ?? []) words.add(w);
    }
    if (!lines.length && /^\s*(exit|quit)(\(\s*\))?\s*$/.test(line)) return 0;
    if (!lines.length && !line.trim()) continue;
    lines.push(line);
    const source = lines.join('\n');
    if (source.includes('\n') || /[:\\([{]\s*(#.*)?$|"""|'''|^\s*@/.test(line)) {
      const state = await interpreter.ask(
        `${COMPLETE}\nprint(_complete(${JSON.stringify(source)}))\ndel _complete\n`
      );
      if (state === 'more') continue;
    }
    lines = [];
    if (typeof first !== 'string') interpreter.label = `\x1b[31mOut[\x1b[1m${n}\x1b[0;31m]: \x1b[0m`;
    const status = await interpreter.run(`${source}\n`, {
      filename: typeof first === 'string' ? '<stdin>' : undefined
    });
    if (typeof first !== 'string') p.line();
    n++;
    if (interpreter.session.status === 'dead') return status || 1;
  }
}

export const ipython: Program = async (p) => {
  if (p.args[0] === '--version') return p.line(p.host.pipPackages(p.env.VIRTUAL_ENV).ipython ?? '9.5.0');
  if (p.args[0] === '-c' || (p.args[0] && !p.args[0].startsWith('-'))) return p.exec(['python3', ...p.args]);
  const interpreter = new Interpreter(p);
  try {
    p.line(
      `Python ${VERSION} (main, Nov  6 2025, 13:44:16) [GCC 13.3.0]\nType 'copyright', 'credits' or 'license' for more information\nIPython ${p.host.pipPackages(p.env.VIRTUAL_ENV).ipython ?? '9.5.0'} -- An enhanced Interactive Python. Type '?' for help.\n`
    );
    return await prompt(
      p,
      interpreter,
      (n) => `\x01\x1b[32m\x02In [\x01\x1b[1m\x02${n}\x01\x1b[0;32m\x02]: \x01\x1b[0m\x02`,
      '\x01\x1b[32m\x02   ...: \x01\x1b[0m\x02'
    );
  } finally {
    interpreter.close();
  }
};

/** Listens on a port until Ctrl-C. */
export async function untilStopped(
  p: Proc,
  close: () => void,
  signals: number[] = [SIGNALS.INT, SIGNALS.TERM]
): Promise<void> {
  let stop!: () => void;
  const stopped = new Promise<void>((resolve) => (stop = resolve));
  const off = signals.map((signal) => p.job.trap(signal, stop));
  try {
    await p.race(stopped);
  } finally {
    off.forEach((f) => f());
    close();
  }
}

async function httpServer(p: Proc, args: string[]): Promise<number> {
  const { opts, rest } = options(p, 'd:b:p:', { 'directory:': 'd', 'bind:': 'b' }, { args, status: 2 });
  const port = Number(rest[0] ?? 8000);
  const root = p.path(typeof opts.d === 'string' ? opts.d : '.');
  const close = listen(p.host, port, async (request) => {
    const answer = await serveDirectory(p.fs, root, request, 'SimpleHTTP/0.6 Python/3.14.2');
    const url = new URL(request.url);
    p.stderr.write(
      `127.0.0.1 - - [${stamp(p.host, '%d/%b/%Y %H:%M:%S', clock.now())}] "${request.method} ${url.pathname}${url.search} HTTP/1.1" ${answer.status} -\n`
    );
    return answer;
  });
  if (!close) throw new Fatal('OSError: [Errno 98] Address already in use', 1, false);
  p.line(`Serving HTTP on ${opts.b ?? '0.0.0.0'} port ${port} (http://${opts.b ?? '0.0.0.0'}:${port}/) ...`);
  await untilStopped(p, close, [SIGNALS.INT]);
  p.err('\nKeyboard interrupt received, exiting.\n');
  return 0;
}

export const jupyter: Program = async (p) => {
  const direct = p.name === 'jupyter-lab';
  const [verb, ...args] = direct ? ['lab', ...p.args] : p.args;
  if (verb === '--version')
    return p.line(
      `Selected Jupyter core packages...\nIPython          : ${p.host.pipPackages(p.env.VIRTUAL_ENV).ipython}\nipykernel        : ${p.host.pipPackages(p.env.VIRTUAL_ENV).ipykernel}\njupyterlab       : ${p.host.pipPackages(p.env.VIRTUAL_ENV).jupyterlab}`
    );
  if (verb === 'kernelspec')
    return p.line('Available kernels:\n  python3    /usr/local/share/jupyter/kernels/python3');
  if (verb !== 'lab' && verb !== 'notebook')
    throw new Fatal(
      `usage: jupyter [-h] [--version] [subcommand]\n\nJupyter: Interactive Computing\n\nAvailable subcommands: kernelspec lab notebook${verb ? `\n\njupyter: error: Jupyter command \`jupyter-${verb}\` not found.` : ''}`,
      verb ? 1 : 0,
      false
    );
  if (args.includes('list')) return p.line('Currently running servers:');
  if (p.uid === 0 && !args.includes('--allow-root')) {
    p.err(
      `[C ${stamp(p.host, '%Y-%m-%d %H:%M:%S', clock.now())}.${String(clock.now() % 1000).padStart(3, '0')} ServerApp] Running as root is not recommended. Use --allow-root to bypass.\n`
    );
    return 1;
  }
  const log = (level: string, app: string, text: string): void =>
    p.err(
      `${p.stderr.isTty ? `\x1b[${level === 'I' ? 32 : 35}m` : ''}[${level} ${stamp(p.host, '%Y-%m-%d %H:%M:%S', clock.now())}.${String(clock.now() % 1000).padStart(3, '0')} ${app}]${p.stderr.isTty ? '\x1b[m' : ''} ${text}\n`
    );
  let port = Number(/--port[= ](\d+)/.exec(args.join(' '))?.[1] ?? 8888);
  const token = Array.from({ length: 6 }, (_, i) =>
    hash(`${p.host.key}:${p.pid}:${i}`).toString(16).padStart(8, '0')
  ).join('');
  log('I', 'ServerApp', `jupyterlab | extension was successfully linked.`);
  log('I', 'LabApp', 'JupyterLab extension loaded from /usr/local/lib/python3.14/dist-packages/jupyterlab');
  await p.sleep(500);
  const page = async (): Promise<{ status: number; headers: Record<string, string>; body: string }> => ({
    status: 302,
    headers: { server: 'TornadoServer/6.5.2', location: '/login?next=%2Flab%3F' },
    body: ''
  });
  let close = p.host.kind === 'pod' && port === 8888 ? null : listen(p.host, port, page);
  while (!close) {
    log('I', 'ServerApp', `The port ${port} is already in use, trying another port.`);
    close = listen(p.host, ++port, page);
  }
  log('I', 'ServerApp', `Serving notebooks from local directory: ${p.cwd}`);
  log('I', 'ServerApp', `Jupyter Server 2.17.0 is running at:`);
  log('I', 'ServerApp', `http://${p.host.name}:${port}/lab?token=${token}`);
  log('I', 'ServerApp', `    http://127.0.0.1:${port}/lab?token=${token}`);
  log(
    'I',
    'ServerApp',
    'Use Control-C to stop this server and shut down all kernels (twice to skip confirmation).'
  );
  await untilStopped(p, close);
  log('C', 'ServerApp', 'Shutdown confirmed');
  log('I', 'ServerApp', 'Shutting down 1 extension');
  return 0;
};

/** What pip puts into bin/ for a package with commands: which function of which module they call. */
const CONSOLE_SCRIPTS: Record<string, [module: string, main: string]> = {
  trl: ['trl.cli', 'main'],
  transformers: ['transformers.cli.transformers', 'main'],
  lm_eval: ['lm_eval.__main__', 'cli_evaluate'],
  'lm-eval': ['lm_eval.__main__', 'cli_evaluate'],
  'datasets-cli': ['datasets.commands.datasets_cli', 'main']
};
export const consoleScript: Program = async (p) => {
  const [module, main] = CONSOLE_SCRIPTS[p.name];
  const path = (await p.shell.which(p.name, p.env.PATH)) ?? `/usr/local/bin/${p.name}`;
  const interpreter = new Interpreter(p);
  try {
    return await interpreter.run(
      `import sys\nfrom ${module} import ${main}\nif __name__ == '__main__':\n    sys.exit(${main}())\n`,
      { filename: path, fresh: true, argv: [path, ...p.args] }
    );
  } finally {
    interpreter.close();
  }
};

/** trl's own command starts a second Python for the training script. Here that would mean loading everything twice. */
export const trl: Program = async (p) => {
  const [verb, ...args] = p.args;
  if (!/^(sft|dpo|grpo|kto|reward|rloo)$/.test(verb ?? '')) return consoleScript(p);
  const gpus = p.host.machine?.gpuCount ?? 0;
  const script = ['-m', `trl.scripts.${verb}`];
  const at = args.findIndex((a) => /^--(nproc[_-]per[_-]node|num_processes)(=|$)/.test(a));
  const asked = at < 0 ? '' : args[at].includes('=') ? args[at].split('=')[1] : args[at + 1];
  if (at >= 0) args.splice(at, args[at].includes('=') ? 1 : 2);
  const processes = asked || String(Math.max(1, gpus));
  return processes === '1'
    ? p.exec(['python3', ...script, ...args])
    : p.exec(['torchrun', '--nproc_per_node', processes, ...script, ...args]);
};

/* ------------------------------------------------------ launchers ------------------------------------------------- */

interface Launch {
  processes: number;
  nodes: number;
  port: number;
  env?: Record<string, string>;
}
/** Runs a script the way a launcher does. Rank 0 is the process that runs; the others only show in WORLD_SIZE. */
async function launchScript(p: Proc, script: string[], launch: Launch): Promise<number> {
  if (!script.length)
    throw new Fatal(
      `usage: ${p.name} [options] training_script ...\n${p.name}: error: the following arguments are required: training_script`,
      2,
      false
    );
  const gpus = p.host.machine?.gpuCount ?? 0;
  const path = p.path(script[0]);
  if (script[0] !== '-m' && !(await p.fs.exists(path))) {
    p.err(`/usr/bin/python3: can't open file '${path}': [Errno 2] No such file or directory\n`);
    p.err(failureReport(p, script[0], 2));
    return 1;
  }
  if (gpus && launch.processes > gpus) {
    p.err(
      `[rank${gpus}]: RuntimeError: CUDA error: invalid device ordinal\n[rank${gpus}]: CUDA kernel errors might be asynchronously reported at some other API call, so the stacktrace below might be incorrect.\n`
    );
    p.err(failureReport(p, script[0], 1, gpus));
    return 1;
  }
  const status = await p.exec(['python3', ...script], {
    env: {
      ...p.env,
      RANK: '0',
      LOCAL_RANK: '0',
      GROUP_RANK: '0',
      WORLD_SIZE: String(launch.processes * launch.nodes),
      LOCAL_WORLD_SIZE: String(launch.processes),
      MASTER_ADDR: p.env.MASTER_ADDR ?? '127.0.0.1',
      MASTER_PORT: String(launch.port),
      OMP_NUM_THREADS: p.env.OMP_NUM_THREADS ?? '1',
      TORCHELASTIC_RUN_ID: 'none',
      ...launch.env
    }
  });
  if (status && status !== 130) p.err(failureReport(p, script[0], status));
  return status ? (status === 130 ? 130 : 1) : 0;
}
const glog = (p: Proc): string => stamp(p.host, '%m%d %H:%M:%S', clock.now());
function failureReport(p: Proc, script: string, code: number, rank = 0): string {
  const pid = p.pid + 1;
  return `E${glog(p)}.${String(clock.now() % 1000).padStart(3, '0')}000 ${p.pid} torch/distributed/elastic/multiprocessing/api.py:874] failed (exitcode: ${code}) local_rank: ${rank} (pid: ${pid}) of binary: /usr/bin/python3\ntorch.distributed.elastic.multiprocessing.errors.ChildFailedError: \n============================================================\n${script} FAILED\n------------------------------------------------------------\nFailures:\n  <NO_OTHER_FAILURES>\n------------------------------------------------------------\nRoot Cause (first observed failure):\n[0]:\n  time      : ${stamp(p.host, '%Y-%m-%d_%H:%M:%S', clock.now())}\n  host      : ${p.host.name}\n  rank      : ${rank} (local_rank: ${rank})\n  exitcode  : ${code} (pid: ${pid})\n  error_file: <N/A>\n  traceback : To enable traceback see: https://pytorch.org/docs/stable/elastic/errors.html\n============================================================\n`;
}

/** torchrun takes its own options with hyphens or underscores; those of the script are none of its business. */
const TORCHRUN = Object.fromEntries(
  Object.entries({
    'nproc-per-node:': 'n',
    'nnodes:': 'nodes',
    'node-rank:': 'rank',
    'master-addr:': 'addr',
    'master-port:': 'port',
    standalone: 'standalone',
    'rdzv-backend:': 'rb',
    'rdzv-endpoint:': 're',
    'rdzv-id:': 'ri',
    'rdzv-conf:': 'rc',
    'max-restarts:': 'restarts',
    'log-dir:': 'logs',
    'tee:': 'tee',
    'redirects:': 'redirects',
    module: 'm'
  }).flatMap(([name, key]) => [
    [name, key],
    [name.replaceAll('-', '_'), key]
  ])
);

export const torchrun: Program = async (p) => {
  const { opts, rest } = options(p, 'm', TORCHRUN, { stopAtFirst: true, status: 2 });
  const gpus = p.host.machine?.gpuCount ?? 0;
  const asked = typeof opts.n === 'string' ? opts.n : '1';
  const processes = asked === 'gpu' || asked === 'auto' ? Math.max(1, gpus) : Number(asked);
  if (!Number.isInteger(processes) || processes < 1)
    throw new Fatal(`ValueError: Unsupported nproc_per_node value: ${asked}`, 1, false);
  const nodes = Number(String(opts.nodes ?? '1').split(':')[0]);
  if (nodes > 1 && !opts.re && !opts.addr)
    throw new Fatal(
      'ValueError: MASTER_ADDR or --rdzv-endpoint is needed when --nnodes is greater than 1',
      1,
      false
    );
  if (nodes > 1) {
    await p.sleep(60_000);
    throw new Fatal(
      `torch.distributed.DistNetworkError: The client socket has timed out after 60000ms while trying to connect to (${opts.re ?? opts.addr}).`,
      1,
      false
    );
  }
  if (processes > 1 && !p.env.OMP_NUM_THREADS)
    p.err(
      `W${glog(p)}.${String(clock.now() % 1000).padStart(3, '0')}000 ${p.pid} torch/distributed/run.py:774] \nW${glog(p)}.${String(clock.now() % 1000).padStart(3, '0')}000 ${p.pid} torch/distributed/run.py:774] *****************************************\nW${glog(p)}.${String(clock.now() % 1000).padStart(3, '0')}000 ${p.pid} torch/distributed/run.py:774] Setting OMP_NUM_THREADS environment variable for each process to be 1 in default, to avoid your system being overloaded, please further tune the variable for optimal performance in your application as needed. \nW${glog(p)}.${String(clock.now() % 1000).padStart(3, '0')}000 ${p.pid} torch/distributed/run.py:774] *****************************************\n`
    );
  return launchScript(p, opts.m ? ['-m', ...rest] : rest, {
    processes,
    nodes,
    port: Number(opts.port ?? 29500)
  });
};

export const deepspeed: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'H:',
    {
      'num_gpus:': 'n',
      'num_nodes:': 'nodes',
      'master_port:': 'port',
      'master_addr:': 'addr',
      'include:': 'include',
      'exclude:': 'exclude',
      'hostfile:': 'H'
    },
    { stopAtFirst: true, status: 2 }
  );
  return launchScript(p, rest, {
    processes: Number(opts.n ?? p.host.machine?.gpuCount ?? 1) || 1,
    nodes: 1,
    port: Number(opts.port ?? 29500)
  });
};

const configFile = (p: Proc): string =>
  `${p.env.HF_HOME ?? `${p.host.home}/.cache/huggingface`}/accelerate/default_config.yaml`;
const yaml = (values: { type: string; precision: string; processes: number; ids: string }): string =>
  `compute_environment: LOCAL_MACHINE\ndebug: false\ndistributed_type: '${values.type}'\ndowncast_bf16: 'no'\nenable_cpu_affinity: false\ngpu_ids: ${values.ids}\nmachine_rank: 0\nmain_training_function: main\nmixed_precision: '${values.precision}'\nnum_machines: 1\nnum_processes: ${values.processes}\nrdzv_backend: static\nsame_network: true\ntpu_env: []\ntpu_use_cluster: false\ntpu_use_sudo: false\nuse_cpu: ${values.type === 'NO' && values.ids === '' ? 'true' : 'false'}\n`;

export const accelerate: Program = async (p) => {
  const [verb, ...args] = p.args;
  const gpus = p.host.machine?.gpuCount ?? 0;
  const versions = p.host.pipPackages(p.env.VIRTUAL_ENV);
  switch (verb) {
    case 'config': {
      const file = configFile(p);
      if (args[0] === 'default') {
        const precision = /--mixed_precision[= ](\S+)/.exec(args.join(' '))?.[1] ?? 'no';
        await p.fs.save(
          file,
          yaml({
            type: gpus > 1 ? 'MULTI_GPU' : 'NO',
            precision,
            processes: Math.max(1, gpus),
            ids: gpus ? 'all' : ''
          })
        );
        return p.line(`accelerate configuration saved at ${file}`);
      }
      const rule = '-'.repeat(Math.min(150, p.cols));
      const pick = async (question: string, choices: string[]): Promise<string> => {
        const value = await menu(p, question, choices);
        p.line(value);
        return value;
      };
      p.line(rule);
      await pick('In which compute environment are you running?', ['This machine', 'AWS (Amazon SageMaker)']);
      p.line(rule);
      const type = await pick('Which type of machine are you using?', [
        'No distributed training',
        'multi-CPU',
        'multi-GPU',
        'TPU'
      ]);
      const ask = async (question: string, fallback: string): Promise<string> =>
        ((await p.ask(question)) ?? '').trim() || fallback;
      let processes = 1;
      if (type === 'multi-GPU') {
        await ask(
          'How many different machines will you use (use more than 1 for multi-node training)? [1]: ',
          '1'
        );
        await ask(
          'Should distributed operations be checked while running for errors? This can avoid timeout issues but will be slower. [yes/NO]: ',
          'NO'
        );
        await ask('Do you wish to optimize your script with torch dynamo?[yes/NO]:', 'NO');
        await ask('Do you want to use DeepSpeed? [yes/NO]: ', 'NO');
        await ask('Do you want to use FullyShardedDataParallel? [yes/NO]: ', 'NO');
        processes =
          Number(await ask('How many GPU(s) should be used for distributed training? [1]:', '1')) || 1;
      } else {
        await ask(
          'Do you want to run your training on CPU only (even if a GPU / Apple Silicon / Ascend NPU device is available)? [yes/NO]:',
          'NO'
        );
        await ask('Do you wish to optimize your script with torch dynamo?[yes/NO]:', 'NO');
        await ask('Do you want to use DeepSpeed? [yes/NO]: ', 'NO');
      }
      const ids = await ask(
        'What GPU(s) (by id) should be used for training on this machine as a comma-separated list? [all]:',
        'all'
      );
      p.line(rule);
      const precision = await pick('Do you wish to use mixed precision?', ['no', 'fp16', 'bf16', 'fp8']);
      await p.fs.save(
        file,
        yaml({ type: type === 'multi-GPU' ? 'MULTI_GPU' : 'NO', precision, processes, ids })
      );
      return p.line(`accelerate configuration saved at ${file}`);
    }
    case 'env': {
      const config = await p.fs.readText(configFile(p)).catch(() => null);
      return p.line(
        `\nCopy-and-paste the text below in your GitHub issue\n\n- \`Accelerate\` version: ${versions.accelerate}\n- Platform: Linux-${p.host.kernel}-x86_64-with-glibc2.39\n- \`accelerate\` bash location: /usr/local/bin/accelerate\n- Python version: ${VERSION}\n- Numpy version: ${versions.numpy ?? 'N/A'}\n- PyTorch version: ${versions.torch ?? 'N/A'}\n- PyTorch accelerator: ${gpus ? 'CUDA' : 'N/A'}\n- System RAM: ${(p.host.ramGb * 0.98).toFixed(2)} GB\n${gpus ? `- GPU type: ${p.host.gpuName}\n` : ''}- \`Accelerate\` default config:\n${
          config
            ? config
                .trim()
                .split('\n')
                .map((l) => `\t- ${l}`)
                .join('\n')
            : '\tNot found'
        }`
      );
    }
    case 'test': {
      p.line(
        '\nRunning:  accelerate-launch /usr/local/lib/python3.14/dist-packages/accelerate/test_utils/scripts/test_script.py'
      );
      if (!versions.torch) throw new Fatal("ModuleNotFoundError: No module named 'torch'", 1, false);
      const status = await p.exec([
        'python3',
        '-c',
        "from accelerate import Accelerator\na = Accelerator()\nprint('stdout: **Initialization**')\nprint('stdout: ' + str(a.state).replace('\\n', '\\nstdout: '))"
      ]);
      return status || p.line('Test is a success! You are ready for your distributed training!');
    }
    case 'estimate-memory': {
      const name = args.find((a) => !a.startsWith('-'));
      if (!name)
        throw new Fatal(
          'usage: accelerate <command> [<args>] estimate-memory [-h] [--library_name {timm,transformers}] [--dtypes {float32,float16,int8,int4}] [--trust_remote_code] model_name\naccelerate <command> [<args>] estimate-memory: error: the following arguments are required: model_name',
          2,
          false
        );
      const repo = await p.race(
        tryService('hub')
          ?.repo(name, 'model')
          .catch(() => null) ?? Promise.resolve(null)
      );
      if (!repo?.params)
        throw new Fatal(
          `ValueError: Repo for model \`${name}\` could not be found on the Hub or has no safetensors metadata.`,
          1,
          false
        );
      p.line(
        `Loading pretrained config for \`${name}\` from \`transformers\`...\n┌────────────────────────────────────────────────────┐\n│${`Memory Usage for loading \`${name}\``
          .slice(0, 52)
          .padStart(26 + Math.min(52, name.length + 27) / 2)
          .padEnd(
            52
          )}│\n├───────┬─────────────┬──────────┬───────────────────┤\n│ dtype │Largest Layer│Total Size│Training using Adam│\n├───────┼─────────────┼──────────┼───────────────────┤`
      );
      const size = (n: number): string =>
        n > 2 ** 30 ? `${(n / 2 ** 30).toFixed(2)} GB` : `${(n / 2 ** 20).toFixed(2)} MB`;
      for (const [dtype, bytes] of [
        ['float32', 4],
        ['float16', 2],
        ['int8', 1],
        ['int4', 0.5]
      ] as const)
        p.line(
          `│${dtype.padStart(7)}│${size((repo.params * bytes) / 28).padStart(12)} │${size(repo.params * bytes).padStart(9)} │${(bytes < 2 ? 'N/A' : size(repo.params * bytes * 4)).padStart(18)} │`
        );
      return p.line('└───────┴─────────────┴──────────┴───────────────────┘');
    }
    case 'launch': {
      const config = await p.fs.readText(configFile(p)).catch(() => null);
      const { opts, rest } = options(
        p,
        'm',
        {
          'num_processes:': 'n',
          'num-processes:': 'n',
          multi_gpu: 'multi',
          'multi-gpu': 'multi',
          'mixed_precision:': 'precision',
          'mixed-precision:': 'precision',
          cpu: 'cpu',
          'gpu_ids:': 'ids',
          'gpu-ids:': 'ids',
          'main_process_port:': 'port',
          'main-process-port:': 'port',
          'num_machines:': 'machines',
          'machine_rank:': 'rank',
          'config_file:': 'config',
          use_deepspeed: 'ds',
          use_fsdp: 'fsdp',
          'dynamo_backend:': 'dynamo',
          'deepspeed_config_file:': 'dsc',
          module: 'm',
          'gradient_accumulation_steps:': 'gas',
          'fsdp_sharding_strategy:': 'fss'
        },
        { args, stopAtFirst: true, status: 2 }
      );
      const saved = (key: string): string | undefined =>
        new RegExp(`^${key}: '?([^'\n]*)`, 'm').exec(config ?? '')?.[1];
      const processes = opts.cpu ? 1 : Number(opts.n ?? saved('num_processes') ?? Math.max(1, gpus));
      const precision = String(opts.precision ?? saved('mixed_precision') ?? 'no');
      if (!config && (!opts.n || !opts.precision))
        p.err(
          `The following values were not passed to \`accelerate launch\` and had defaults used instead:\n${opts.n ? '' : `\t\`--num_processes\` was set to a value of \`${processes}\`\n${gpus > 1 ? '\t\tMore than one GPU was found, enabling multi-GPU training.\n\t\tIf this was unintended please pass in `--num_processes=1`.\n' : ''}`}\t\`--num_machines\` was set to a value of \`1\`\n${opts.precision ? '' : "\t`--mixed_precision` was set to a value of `'no'`\n"}\t\`--dynamo_backend\` was set to a value of \`'no'\`\nTo avoid this warning pass in values for each of the problematic parameters or run \`accelerate config\`.\n`
        );
      return launchScript(p, opts.m ? ['-m', ...rest] : rest, {
        processes,
        nodes: 1,
        port: Number(opts.port ?? 29500),
        env: {
          ACCELERATE_MIXED_PRECISION: precision,
          ACCELERATE_USE_CPU: opts.cpu ? 'true' : 'false',
          ACCELERATE_DYNAMO_BACKEND: 'no',
          ...(opts.gas && { ACCELERATE_GRADIENT_ACCUMULATION_STEPS: String(opts.gas) })
        }
      });
    }
    case undefined:
    case '-h':
      return p.line(
        'usage: accelerate <command> [<args>]\n\npositional arguments:\n  {config,estimate-memory,env,launch,test}\n                        accelerate command helpers'
      );
    default:
      throw new Fatal(
        `usage: accelerate <command> [<args>]\nAccelerate CLI tool: error: argument {config,estimate-memory,env,launch,test}: invalid choice: '${verb}'`,
        2,
        false
      );
  }
};

/** Arrow-key selection like the one accelerate and inquirer draw. */
export async function menu(p: Proc, question: string, choices: string[], marker = '➔ '): Promise<string> {
  const { tty } = p;
  p.line(question);
  if (!tty || !p.stdin.isTty) return choices[0];
  if (marker === '➔ ')
    p.line('Please select a choice using the arrow or number keys, and selecting with enter');
  const { decodeKeys, press } = await import('../tty/keys');
  const input = tty.raw(p.job);
  let at = 0;
  const draw = (again: boolean): void =>
    p.out(
      `${again ? `\x1b[${choices.length}A` : ''}${choices.map((c, i) => `\r\x1b[K${i === at ? `\x1b[32m${marker}\x1b[36m${c}\x1b[0m` : `${' '.repeat(marker.length)}${c}`}\n`).join('')}`
    );
  p.out('\x1b[?25l');
  draw(false);
  try {
    for (;;) {
      const data = await input.read();
      if (data === null) return choices[at];
      for (const key of decodeKeys(data)) {
        const name = press(key);
        if (name === 'up' || name === 'k' || name === '^p') at = (at + choices.length - 1) % choices.length;
        else if (name === 'down' || name === 'j' || name === '^n') at = (at + 1) % choices.length;
        else if (/^[0-9]$/.test(name) && Number(name) < choices.length) at = Number(name);
        else if (name === '^c') throw new Fatal('', 130, false);
        else if (name === 'enter') return choices[at];
      }
      draw(true);
    }
  } finally {
    input.close();
    p.out(`\x1b[${choices.length}A\x1b[J\x1b[?25h`);
  }
}

export const tensorboard: Program = async (p) => {
  const { opts } = options(
    p,
    '',
    {
      'logdir:': 'logdir',
      'port:': 'port',
      'host:': 'host',
      bind_all: 'all',
      version: 'version',
      'logdir_spec:': 'spec'
    },
    { status: 2 }
  );
  if (opts.version) return p.line(p.host.pipPackages(p.env.VIRTUAL_ENV).tensorboard);
  if (!opts.logdir && !opts.spec)
    throw new Fatal(
      'Error: A logdir or db must be specified. For example `tensorboard --logdir mylogdir`\nor `tensorboard --db sqlite:~/.tensorboard.db`. Run `tensorboard --helpfull` for details and examples.',
      1,
      false
    );
  const port = Number(opts.port ?? 6006);
  const root = p.path(String(opts.logdir ?? '.'));
  const runs = async (): Promise<string[]> => {
    const found = new Set<string>();
    if (await p.fs.isDir(root))
      for await (const { stat } of p.fs.walk(root))
        if (stat.name.includes('tfevents'))
          found.add(
            stat.path
              .slice(root.length + 1)
              .split('/')
              .slice(0, -1)
              .join('/') || '.'
          );
    return [...found];
  };
  const close = listen(p.host, port, async (request) =>
    new URL(request.url).pathname.endsWith('/data/runs')
      ? { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(await runs()) }
      : {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<!doctype html><title>TensorBoard</title><tf-tensorboard></tf-tensorboard>'
        }
  );
  if (!close)
    throw new Fatal(
      `ERROR: TensorBoard could not bind to port ${port}, it was already in use\nERROR: TensorBoard could not bind to port ${port}, it was already in use`,
      1,
      false
    );
  p.err(
    `\nNOTE: Using experimental fast data loading logic. To disable, pass\n    "--load_fast=false" and report issues on GitHub. More details:\n    https://github.com/tensorflow/tensorboard/issues/4784\n\n${opts.all || opts.host ? '' : 'Serving TensorBoard on localhost; to expose to the network, use a proxy or pass --bind_all\n'}TensorBoard ${p.host.pipPackages(p.env.VIRTUAL_ENV).tensorboard} at http://${opts.host ?? (opts.all ? p.host.name : 'localhost')}:${port}/ (Press CTRL+C to quit)\n`
  );
  await untilStopped(p, close);
  return 0;
};
