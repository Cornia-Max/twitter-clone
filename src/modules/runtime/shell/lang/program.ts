import { Fatal } from '../host/proc';
import { FsError } from '../host/errors';
import { ExitShell } from './control';
import { OPTIONS, ScriptInput } from './shell';
import type { Program } from '../host/proc';
import type { OptionName, Shell } from './shell';

const VERSION =
  'GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)\nCopyright (C) 2022 Free Software Foundation, Inc.\nLicense GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>\n\nThis is free software; you are free to change and redistribute it.\nThere is NO WARRANTY, to the extent permitted by law.';

/** bash [options] [file | -c command] [arguments], and sh. */
export const bash: Program = async (p) => {
  const args = [...p.args];
  const io = { stdin: p.stdin, stdout: p.stdout, stderr: p.stderr };
  const set: ((shell: Shell) => void)[] = [];
  let wantsCommand = false;
  let fromInput = false;
  let interactive = false;
  let login = false;
  let startup = true;
  let profile = true;
  let rcfile: string | null = null;
  const change = (name: string, on: boolean): void => {
    if (!(name in OPTIONS)) throw new Fatal(`${name}: invalid option name`, 2);
    set.push((shell) => void (shell.options[name as OptionName] = on));
  };
  while (args.length && /^[-+]./.test(args[0])) {
    const flag = args.shift() as string;
    if (flag === '--') break;
    if (flag.startsWith('--')) {
      if (flag === '--version') return p.line(VERSION);
      if (flag === '--norc') startup = false;
      else if (flag === '--noprofile') profile = false;
      else if (flag === '--login') login = true;
      else if (flag === '--posix') change('posix', true);
      else if (flag === '--verbose') change('verbose', true);
      else if (flag === '--rcfile' || flag === '--init-file') rcfile = args.shift() ?? null;
      else if (flag !== '--noediting' && flag !== '--restricted' && flag !== '--debugger')
        throw new Fatal(`${flag}: invalid option`, 2);
      continue;
    }
    const on = flag[0] === '-';
    for (const letter of flag.slice(1)) {
      if (letter === 'c') wantsCommand = true;
      else if (letter === 's') fromInput = true;
      else if (letter === 'i') interactive = true;
      else if (letter === 'l') login = true;
      else if (letter === 'D' || letter === 'r') continue;
      else if (letter === 'o') {
        const name = args.shift();
        if (name !== undefined) change(name, on);
      } else if (letter === 'O') {
        const name = args.shift() ?? '';
        set.push((shell) => {
          if (!(name in shell.shopt)) throw new Fatal(`${name}: invalid shell option name`, 1);
          shell.shopt[name] = on;
        });
      } else {
        const name = Object.entries(OPTIONS).find(([, l]) => l === letter)?.[0];
        if (!name)
          throw new Fatal(
            `${flag}: invalid option\nUsage:\t${p.name} [GNU long option] [option] ...\n\t${p.name} [GNU long option] [option] script-file ...`,
            2
          );
        change(name, on);
      }
    }
  }
  if (args[0] === '-' && !wantsCommand) args.shift();

  const start = async (shell: Shell): Promise<void> => {
    shell.cwd = p.cwd;
    shell.pid = p.pid;
    shell.login = login;
    if (interactive) shell.interactive = shell.shopt.expand_aliases = true;
    if (p.name === 'sh') shell.options.posix = true;
    for (const apply of set) apply(shell);
    const read = async (file: string | undefined): Promise<boolean> => {
      if (!file) return false;
      const text = await p.fs.readText(p.path(file)).catch((error: unknown) => {
        if (error instanceof FsError) return null;
        throw error;
      });
      if (text !== null) await shell.sourceFile(text, file, null, io, p.job);
      return text !== null;
    };
    const home = p.env.HOME ?? p.host.home;
    if (login && profile) {
      await read('/etc/profile');
      for (const name of ['.bash_profile', '.bash_login', '.profile'])
        if (await read(`${home}/${name}`)) break;
    } else if (interactive && startup) await read(rcfile ?? `${home}/.bashrc`);
    else if (!interactive && p.name !== 'sh') await read(p.env.BASH_ENV);
  };
  const run = async (
    text: string,
    name: string,
    rest: string[],
    how: { command?: boolean; input?: ScriptInput } = {}
  ): Promise<number> => {
    const shell = p.shell.child(p.env);
    shell.scriptName = shell.source = name;
    shell.positional = rest;
    if (how.command) shell.commandString = text;
    else shell.frames = [{ name: 'main', source: name, line: 0, bottom: true }];
    try {
      const { frames } = shell;
      shell.frames = [];
      await start(shell);
      shell.frames = frames;
    } catch (error) {
      if (error instanceof ExitShell) return error.status;
      throw error;
    }
    if (how.input) shell.input = how.input;
    return shell.isolated(text, how.input ? { ...io, stdin: how.input } : { ...io }, p.job);
  };

  if (wantsCommand) {
    if (!args.length) throw new Fatal('-c: option requires an argument', 2);
    const [command, name = p.name, ...rest] = args;
    return run(command, name, rest, { command: true });
  }
  if (args.length && !fromInput) {
    const [name, ...rest] = args;
    let path = p.path(name);
    if (!name.includes('/') && !(await p.fs.exists(path)))
      path = p.path((await p.shell.which(name, p.env.PATH)) ?? name);
    const pipe = p.fs.streams.has(path) || /^\/dev\/(stdin|fd\/0)$/.test(path);
    const stat = pipe ? null : await p.fs.stat(path);
    if (!pipe && !stat) throw new Fatal(`${name}: No such file or directory`, 127);
    if (stat?.type === 'dir')
      throw new Fatal(`${name}: ${name}: Is a directory`.replace(`${name}: `, ''), 126);
    const text = await p.textOf(path);
    const first = text.slice(0, 80);
    if (
      /^\x7fELF/.test(first) ||
      (first.includes('\0') && first.indexOf('\0') < (first.indexOf('\n') + 1 || 81))
    )
      throw new Fatal(`${name}: cannot execute binary file`, 126);
    const installer = await import('../programs/installers').then((m) => m.recognise(text));
    return installer ? installer(p) : run(text, name, rest);
  }
  if (p.stdin.isTty && p.tty) {
    const { interact } = await import('../interactive');
    return interact(p.host, p.tty, {
      cwd: p.cwd,
      env: p.env,
      parent: p.job,
      login,
      user: p.user,
      pid: p.pid
    });
  }
  // `curl ... | bash`: the commands in the script read from the same input as the shell itself.
  const text = await p.race(p.stdin.text());
  const installer = await import('../programs/installers').then((m) => m.recognise(text));
  if (installer) return installer(p);
  return run(text, p.name, fromInput ? args : [], { input: new ScriptInput() });
};
