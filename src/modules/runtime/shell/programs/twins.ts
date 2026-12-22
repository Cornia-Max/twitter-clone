import { BUILTINS } from '../lang/builtins';
import type { Program } from '../host/proc';

/** /usr/bin/true, /usr/bin/echo and the like: the programs with a builtin's name that sudo, env, timeout and find -exec run. */
const twin =
  (name: string): Program =>
  (p) => {
    const shell = p.shell.child(p.env);
    shell.cwd = p.cwd;
    return BUILTINS[name](shell, p.args, { stdin: p.stdin, stdout: p.stdout, stderr: p.stderr }, p.job);
  };

export const yes = twin('true');
export const no = twin('false');
export const echo = twin('echo');
export const printf = twin('printf');
export const pwd = twin('pwd');
export const kill = twin('kill');
export const test = twin('test');
export const bracket = twin('[');
