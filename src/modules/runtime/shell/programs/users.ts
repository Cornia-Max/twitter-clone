import { clock } from '@/kernel/clock';
import { basename } from '../host/fs';
import { Fatal, options } from '../host/proc';
import { parseEnvironment } from '../host/login';
import { stamp } from './util';
import type { Group, User } from '../host/accounts';
import type { Host } from '../host/host';
import type { Proc, Program } from '../host/proc';

const PASSWD = '/etc/passwd';
const GROUP = '/etc/group';
const SHADOW = '/etc/shadow';

/* ----------------------------------------------------- who am I ---------------------------------------------------- */

const pick = (p: Proc, name: string | undefined): User => {
  const found = name === undefined ? p.host.accounts.user(p.user) : p.host.accounts.find(name);
  if (!found)
    throw new Fatal(name === undefined ? `cannot find name for user ID ${p.uid}` : `‘${name}’: no such user`);
  return found;
};

export const id: Program = (p) => {
  const { opts, rest } = options(p, 'ugnGrzaZ', {
    user: 'u',
    group: 'g',
    name: 'n',
    groups: 'G',
    real: 'r',
    zero: 'z'
  });
  const { host } = p;
  const user = pick(p, rest[0]);
  const list = host.accounts.groupsOf(user.name);
  if (opts.u) return p.line(opts.n ? user.name : String(user.uid));
  if (opts.g) return p.line(opts.n ? list[0].name : String(list[0].gid));
  if (opts.G) return p.line(list.map((g) => (opts.n ? g.name : g.gid)).join(' '));
  if (opts.n) throw new Fatal('cannot print only names or real IDs in default format');
  const extra =
    host.kind === 'phone' ? ',3003(inet),9997(everybody),20287(u0_a287_cache),50287(all_a287)' : '';
  p.line(
    `uid=${user.uid}(${user.name}) gid=${list[0].gid}(${list[0].name}) groups=${list.map((g) => `${g.gid}(${g.name})`).join(',')}${extra}`
  );
};
export const groups: Program = (p) => {
  for (const name of p.args.length ? p.args : [undefined])
    p.line(
      `${name ? `${name} : ` : ''}${p.host.accounts
        .groupsOf(pick(p, name).name)
        .map((g) => g.name)
        .join(' ')}`
    );
};

export const getent: Program = async (p) => {
  const [base, ...keys] = p.args.filter((a) => !a.startsWith('-'));
  const { accounts, fs } = p.host;
  if (!base)
    throw new Fatal(
      "wrong number of arguments\nTry `getent --help' or `getent --usage' for more information.",
      1
    );
  const file = (path: string): Promise<string> => fs.readText(path).catch(() => '');
  if (base === 'hosts' || /^ahosts/.test(base)) {
    const { lookupDns } = await import('../host/network');
    const text = await file('/etc/hosts');
    if (!keys.length) {
      for (const line of text.split('\n'))
        if (/^\d/.test(line)) p.line(line.replace(/^(\S+)\s+/, (_, ip: string) => ip.padEnd(16)));
      return 0;
    }
    let status = 0;
    for (const key of keys) {
      const own = text.split('\n').find((l) => !l.startsWith('#') && l.split(/\s+/).includes(key));
      if (own) {
        const [ip, ...names] = own.trim().split(/\s+/);
        p.line(`${ip.padEnd(16)}${names.join(' ')}`);
        continue;
      }
      const found = await p.race(lookupDns(key, 'A')).catch(() => null);
      const ips = (found?.answers ?? []).filter((a) => a.type === 'A').map((a) => a.data);
      if (!ips.length) status = 2;
      else if (base === 'hosts') p.line(`${ips[0].padEnd(16)}${key}`);
      else
        for (const ip of ips)
          p.line(`${ip.padEnd(16)}STREAM ${key}\n${ip.padEnd(16)}DGRAM  \n${ip.padEnd(16)}RAW    `);
    }
    return status;
  }
  const paths: Record<string, string> = {
    passwd: PASSWD,
    group: GROUP,
    shadow: SHADOW,
    gshadow: '/etc/gshadow',
    services: '/etc/services',
    protocols: '/etc/protocols',
    networks: '/etc/networks'
  };
  if (!paths[base]) {
    p.err(`Unknown database: ${base}\nTry \`getent --help' or \`getent --usage' for more information.\n`);
    return 1;
  }
  const text = await file(paths[base]);
  if (!keys.length) {
    p.out(text);
    return 0;
  }
  if ((base === 'shadow' || base === 'gshadow') && p.uid) return 2;
  let status = 0;
  for (const key of keys) {
    const line =
      base === 'passwd' && !/^\d+$/.test(key) && !accounts.users.some((u) => u.name === key)
        ? undefined
        : text.split('\n').find((l) => {
            const f = l.split(/:|\s+/);
            return f[0] === key || (/^(passwd|group)$/.test(base) && f[2] === key);
          });
    if (line) p.line(line);
    else status = 2;
  }
  return status;
};

export const loginctl: Program = async (p) => {
  const [verb = 'list-sessions', name = p.user] = p.args.filter((a) => !a.startsWith('-'));
  const user = p.host.accounts.user(name);
  if (/linger$/.test(verb)) {
    if (!user) throw new Fatal(`Failed to look up user ${name}: No such process`, 1, false);
    if (p.uid && name !== p.user)
      throw new Fatal('Could not enable linger: Interactive authentication required.', 1, false);
    const path = `/var/lib/systemd/linger/${user.name}`;
    if (verb === 'enable-linger') await p.host.fs.save(path, '');
    else if (verb === 'disable-linger') await p.host.fs.rm(path).catch(() => undefined);
    return;
  }
  const linger = !!user && (await p.fs.exists(`/var/lib/systemd/linger/${user.name}`));
  if (verb === 'show-user')
    return p.line(
      `UID=${user?.uid}\nGID=${user?.gid}\nName=${name}\nState=active\nLinger=${linger ? 'yes' : 'no'}`
    );
  if (verb === 'list-users')
    return p.line(
      ` UID USER       LINGER STATE\n${String(p.host.uid).padStart(4)} ${p.host.user.padEnd(10)} ${linger ? 'yes   ' : 'no    '} active\n\n1 users listed.`
    );
  if (verb === 'list-sessions')
    return p.line(
      `SESSION  UID USER       SEAT TTY   STATE  IDLE SINCE\n      1 ${String(p.host.uid).padStart(4)} ${p.host.user.padEnd(10)} -    pts/0 active no   -\n\n1 sessions listed.`
    );
  throw new Fatal(`Unknown command verb '${verb}', did you mean 'list-sessions'?`, 1, false);
};

/* ----------------------------------------------------- becoming others -------------------------------------------- */

const SECURE_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin';
const SUDO_USAGE =
  'usage: sudo -h | -K | -k | -V\nusage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]\nusage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user]\n            [-u user] [command [arg ...]]\nusage: sudo [-ABbEHkNnPS] [-r role] [-t type] [-C num] [-D directory]\n            [-g group] [-h host] [-p prompt] [-R directory] [-T timeout]\n            [-u user] [VAR=value] [-i | -s] [command [arg ...]]\nusage: sudo -e [-ABkNnS] [-r role] [-t type] [-C num] [-D directory]\n            [-g group] [-h host] [-p prompt] [-R directory] [-T timeout]\n            [-u user] file ...';
/** What sudo keeps of the environment unless it is told otherwise. */
const KEPT =
  /^(TERM|COLORTERM|DISPLAY|XAUTHORITY|COLORS|LS_COLORS|LANG|LANGUAGE|LINGUAS|LC_\w+|TZ|PS1|PS2|KRB5CCNAME|XAUTHORIZATION|MAIL|CHARSET|HOSTNAME)$/;

/** Checks the password of an account. Only passwords set on this machine with passwd exist. */
export async function passwordFits(host: Host, name: string, given: string | null): Promise<boolean> {
  const line = (await host.fs.readText(SHADOW).catch(() => ''))
    .split('\n')
    .find((l) => l.startsWith(`${name}:`));
  const stored = line?.split(':')[1] ?? '!';
  if (given === null || !stored.startsWith('$')) return false;
  const [, , salt] = stored.split('$');
  return (await crypted(given, salt)) === stored;
}
async function crypted(password: string, salt: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(`${salt}$${password}`));
  let text = '';
  const letters = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  for (const b of new Uint8Array(bytes)) text += letters[b & 63];
  return `$6$${salt}$${text}`;
}
const newSalt = (): string => crypto.randomUUID().replace(/-/g, '').slice(0, 16);

export const sudo: Program = async (p) => {
  if (!p.args.length) throw new Fatal(SUDO_USAGE, 1, false);
  const { opts, all, rest } = options(
    p,
    'u:g:p:U:C:D:T:h:EHiskSnbvlKVPABN',
    {
      'user:': 'u',
      'group:': 'g',
      'prompt:': 'p',
      'other-user:': 'U',
      'chdir:': 'D',
      'preserve-env?': 'E',
      login: 'i',
      shell: 's',
      stdin: 'S',
      'non-interactive': 'n',
      background: 'b',
      validate: 'v',
      list: 'l',
      'set-home': 'H',
      'reset-timestamp': 'k',
      'remove-timestamp': 'K',
      version: 'V'
    },
    { stopAtFirst: true }
  );
  const { host } = p;
  const { accounts } = host;
  if (opts.V)
    return p.line(
      'Sudo version 1.9.15p5\nSudoers policy plugin version 1.9.15p5\nSudoers file grammar version 50\nSudoers I/O plugin version 1.9.15p5\nSudoers audit plugin version 1.9.15p5'
    );
  if (opts.K) return 0;
  if (opts.k && !rest.length && !opts.v && !opts.l) return 0;
  const target = accounts.find(typeof opts.u === 'string' ? opts.u : 'root');
  if (!target) {
    p.err(`sudo: unknown user ${String(opts.u)}\nsudo: error initializing audit plugin sudoers_audit\n`);
    return 1;
  }
  const group = typeof opts.g === 'string' ? accounts.group(opts.g) : undefined;
  if (typeof opts.g === 'string' && !group) {
    p.err(`sudo: unknown group ${opts.g}\nsudo: error initializing audit plugin sudoers_audit\n`);
    return 1;
  }
  // Containers and pods have no sudoers of their own; whoever logged in there may do everything.
  const allowed = host.kind === 'owned' ? accounts.mayBecomeRoot(p.user) : 'free';
  if (opts.l) {
    const who = typeof opts.U === 'string' ? opts.U : p.user;
    const free = host.kind === 'owned' ? accounts.mayBecomeRoot(who) : 'free';
    if (!free) {
      p.line(`User ${who} is not allowed to run sudo on ${host.name}.`);
      return typeof opts.U === 'string' ? 0 : 1;
    }
    if (rest.length) {
      const found = await p.shell.which(rest[0], SECURE_PATH);
      if (!found) return 1;
      return p.line([found, ...rest.slice(1)].join(' '));
    }
    p.line(
      `Matching Defaults entries for ${who} on ${host.name}:\n    env_reset, mail_badpass,\n    secure_path=${SECURE_PATH.replace(/:/g, '\\:')},\n    use_pty\n\nUser ${who} may run the following commands on ${host.name}:\n    (ALL : ALL) ALL${free === 'free' && who !== 'root' ? '\n    (ALL) NOPASSWD: ALL' : ''}`
    );
    return 0;
  }
  if (allowed !== 'free') {
    if (opts.n) {
      p.err('sudo: a password is required\n');
      return 1;
    }
    const prompt = typeof opts.p === 'string' ? opts.p : `[sudo] password for ${p.user}: `;
    let good = false;
    for (let tries = 0; tries < 3 && !good; tries++) {
      const given = opts.S ? await p.stdin.readLine() : await p.ask(prompt, { secret: true });
      if (given === null) {
        p.err('sudo: no password was provided\nsudo: a password is required\n');
        return 1;
      }
      good = await passwordFits(p.host, p.user, given);
      if (!good) {
        await p.sleep(1800);
        p.err(tries < 2 ? 'Sorry, try again.\n' : 'sudo: 3 incorrect password attempts\n');
      }
    }
    if (!good) return 1;
    if (!allowed) {
      p.err(`${p.user} is not in the sudoers file.\n`);
      return 1;
    }
  }
  if (opts.v) return 0;

  const keep = all.E?.filter(Boolean).flatMap((names) => names.split(','));
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(p.env))
    if ((opts.E && !keep?.length) || KEPT.test(name) || keep?.includes(name)) env[name] = value;
  // PAM reads /etc/environment for sudo as well; PATH then comes from secure_path.
  if (host.kind === 'owned')
    Object.assign(env, parseEnvironment(await p.fs.readText('/etc/environment').catch(() => '')));
  const path = host.kind === 'owned' ? SECURE_PATH : (p.env.PATH ?? SECURE_PATH);
  Object.assign(env, {
    PATH: path,
    HOME: opts.E && !opts.H && !keep?.length ? (p.env.HOME ?? target.home) : target.home,
    MAIL: `/var/mail/${target.name}`,
    LOGNAME: target.name,
    USER: target.name,
    SHELL: target.shell.replace(/^\/usr\/sbin\/nologin$/, '/bin/sh') || '/bin/sh',
    SUDO_USER: p.user,
    SUDO_UID: String(p.uid),
    SUDO_GID: String(accounts.user(p.user)?.gid ?? p.uid)
  });
  while (/^[A-Za-z_]\w*=/.test(rest[0] ?? '')) {
    const [, name, value] = /^(\w+)=([\s\S]*)$/.exec(rest.shift() as string) as RegExpExecArray;
    env[name] = value;
  }
  let argv = rest;
  if (opts.i || opts.s) {
    const shell = opts.i ? env.SHELL : (p.env.SHELL ?? '/bin/bash');
    const quoted = rest.map((a) => a.replace(/[^\w@%+=:,./$-]/g, '\\$&')).join(' ');
    argv = rest.length
      ? [shell, ...(opts.i ? ['-l'] : []), '-c', quoted]
      : [shell, ...(opts.i ? ['-l'] : [])];
  }
  if (!argv.length) throw new Fatal(SUDO_USAGE, 1, false);
  const found = await p.shell.which(argv[0], path);
  if (!found) {
    p.err(`sudo: ${argv[0]}: command not found\n`);
    return 1;
  }
  env.SUDO_COMMAND = [found, ...argv.slice(1)].join(' ');
  const cwd = typeof opts.D === 'string' ? p.path(opts.D) : opts.i ? target.home : undefined;
  if (host.kind === 'owned') {
    const now = clock.now();
    host.journal.add({
      unit: '',
      who: 'sudo',
      pid: p.pid,
      at: now,
      level: 5,
      text: `${p.user.padStart(8)} : ${p.shell.tty ? 'TTY=pts/0 ; ' : ''}PWD=${p.cwd} ; USER=${target.name} ; COMMAND=${env.SUDO_COMMAND}`
    });
  }
  const run = p.exec(argv, { env, user: target.name, ...(cwd ? { cwd } : {}) });
  if (opts.b) {
    void run.catch(() => undefined);
    return 0;
  }
  return run;
};

async function become(
  p: Proc,
  name: string,
  login: boolean,
  command: string | null,
  shell?: string
): Promise<number> {
  const target = p.host.accounts.user(name);
  if (!target)
    throw new Fatal(`user ${name} does not exist or the user entry does not contain all the required fields`);
  const program = shell ?? (target.shell || '/bin/sh');
  if (/nologin$|false$/.test(program)) {
    p.line('This account is currently not available.');
    return 1;
  }
  const env: Record<string, string> = login
    ? {
        TERM: p.env.TERM ?? 'xterm',
        PATH: target.uid
          ? '/usr/local/bin:/usr/bin:/bin:/usr/local/games:/usr/games'
          : '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        LANG: 'en_US.UTF-8'
      }
    : { ...p.env };
  Object.assign(
    env,
    { HOME: target.home, SHELL: program },
    target.uid || login ? { USER: name, LOGNAME: name } : {}
  );
  delete env.SUDO_COMMAND;
  let cwd = p.cwd;
  if (login) {
    if (await p.fs.isDir(target.home)) cwd = target.home;
    else p.err(`${p.name}: warning: cannot change directory to ${target.home}: No such file or directory\n`);
  }
  return p.exec([program, ...(login ? ['-l'] : []), ...(command === null ? [] : ['-c', command])], {
    env,
    user: name,
    cwd
  });
}

export const su: Program = async (p) => {
  const args = p.args.map((a) => (a === '-' ? '-l' : a));
  const { opts, rest } = options(
    p,
    'lc:s:mpPg:G:f',
    { login: 'l', 'command:': 'c', 'shell:': 's', 'preserve-environment': 'm', pty: 'P' },
    { args }
  );
  const name = rest[0] ?? 'root';
  const target = p.host.accounts.user(name);
  if (!target)
    throw new Fatal(`user ${name} does not exist or the user entry does not contain all the required fields`);
  if (p.uid !== 0) {
    const given = await p.ask('Password: ', { secret: true });
    if (!(await passwordFits(p.host, name, given))) {
      await p.sleep(1500);
      throw new Fatal('Authentication failure');
    }
  }
  return become(
    p,
    name,
    !!opts.l,
    typeof opts.c === 'string' ? opts.c : null,
    typeof opts.s === 'string' ? opts.s : undefined
  );
};

export const runuser: Program = async (p) => {
  if (p.uid) throw new Fatal('may not be used by non-root users');
  const args = p.args.map((a) => (a === '-' ? '-l' : a));
  const { opts, rest } = options(
    p,
    'u:lc:s:mpPg:G:f',
    { 'user:': 'u', login: 'l', 'command:': 'c', 'shell:': 's' },
    { args, stopAtFirst: args.some((a) => /^(-u|--user)/.test(a)) }
  );
  if (typeof opts.u === 'string') {
    if (!p.host.accounts.user(opts.u))
      throw new Fatal(
        `user ${opts.u} does not exist or the user entry does not contain all the required fields`
      );
    if (!rest.length) throw new Fatal('no command was specified');
    return p.exec(rest, { user: opts.u });
  }
  return become(
    p,
    rest[0] ?? 'root',
    !!opts.l,
    typeof opts.c === 'string' ? opts.c : null,
    typeof opts.s === 'string' ? opts.s : undefined
  );
};

/* ------------------------------------------------------- accounts -------------------------------------------------- */

const needRoot = (p: Proc, file = PASSWD): void => {
  if (p.uid)
    throw new Fatal(
      `Permission denied.\n${p.name}: cannot lock ${file}; try again later.`,
      file === GROUP ? 10 : 1
    );
};
/** passwd is setuid root: whoever may run it has been checked before this. */
async function edit(p: Proc, file: string, change: (lines: string[]) => string[]): Promise<void> {
  const text = await p.host.fs.readText(file).catch(() => '');
  await p.host.fs.write(file, `${change(text.split('\n').filter(Boolean)).join('\n')}\n`);
  await p.host.accounts.load();
}
const freeId = (used: number[], system: boolean): number => {
  const taken = new Set(used);
  if (system) {
    for (let n = 999; n > 100; n--) if (!taken.has(n)) return n;
    return 100;
  }
  return Math.max(999, ...used.filter((n) => n >= 1000 && n < 60_000)) + 1;
};
const validName = (name: string): boolean => /^[a-z_][a-z0-9_-]*\$?$/.test(name) && name.length <= 32;

async function addGroup(p: Proc, name: string, gid: number): Promise<void> {
  await edit(p, GROUP, (lines) => [...lines, `${name}:x:${gid}:`]);
}
async function addMember(p: Proc, user: string, groupNames: string[]): Promise<void> {
  await edit(p, GROUP, (lines) =>
    lines.map((line) => {
      const f = line.split(':');
      const members = (f[3] ?? '').split(',').filter(Boolean);
      return groupNames.includes(f[0]) && !members.includes(user)
        ? [...f.slice(0, 3), [...members, user].join(',')].join(':')
        : line;
    })
  );
}
async function addUser(p: Proc, user: User, password: string): Promise<void> {
  await edit(p, PASSWD, (lines) => [
    ...lines,
    [user.name, 'x', user.uid, user.gid, user.gecos, user.home, user.shell].join(':')
  ]);
  await edit(p, SHADOW, (lines) => [
    ...lines,
    `${user.name}:${password}:${Math.floor(clock.now() / 86_400_000)}:0:99999:7:::`
  ]);
}
async function makeHome(p: Proc, user: User, skeleton = '/etc/skel'): Promise<void> {
  await p.fs.mkdir(user.home, { parents: true });
  const group = p.host.accounts.groups.find((g) => g.gid === user.gid)?.name ?? user.name;
  if (await p.fs.isDir(skeleton))
    for (const { path, name, type } of await p.fs.list(skeleton))
      if (type === 'file') await p.fs.copyFile(path, `${user.home}/${name}`);
  await p.fs.chmod(user.home, 0o750);
  await giveTo(p, user.home, user.name, group);
}
/** chown -R */
async function giveTo(p: Proc, path: string, owner: string, group: string): Promise<void> {
  await p.fs.note(path, { owner, group }, false);
  if (await p.fs.isDir(path))
    for await (const { stat } of p.fs.walk(path)) await p.fs.note(stat.path, { owner, group }, false);
}
const groupsNamed = (p: Proc, text: string, status = 6): Group[] =>
  text
    .split(',')
    .filter(Boolean)
    .map((name) => {
      const found = p.host.accounts.group(name);
      if (!found) throw new Fatal(`group '${name}' does not exist`, status);
      return found;
    });

export const useradd: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'b:c:d:De:f:g:G:hk:K:lmMNop:rR:s:u:U',
    {
      'base-dir:': 'b',
      'comment:': 'c',
      'home-dir:': 'd',
      'home:': 'd',
      defaults: 'D',
      'expiredate:': 'e',
      'inactive:': 'f',
      'gid:': 'g',
      'groups:': 'G',
      'skel:': 'k',
      'key:': 'K',
      'no-log-init': 'l',
      'create-home': 'm',
      'no-create-home': 'M',
      'no-user-group': 'N',
      'non-unique': 'o',
      'password:': 'p',
      system: 'r',
      'shell:': 's',
      'uid:': 'u',
      'user-group': 'U',
      badname: 'badname'
    },
    { status: 2 }
  );
  const { accounts } = p.host;
  if (opts.D)
    return p.line(
      'GROUP=100\nHOME=/home\nINACTIVE=-1\nEXPIRE=\nSHELL=/bin/sh\nSKEL=/etc/skel\nCREATE_MAIL_SPOOL=no\nLOG_INIT=yes'
    );
  const [name] = rest;
  if (!name)
    throw new Fatal(
      "Usage: useradd [options] LOGIN\n       useradd -D\n       useradd -D [options]\n\nTry 'useradd --help' for the options.",
      2,
      false
    );
  if (!validName(name) && !opts.badname)
    throw new Fatal(`invalid user name '${name}': use --badname to ignore`, 3);
  if (accounts.users.some((u) => u.name === name)) throw new Fatal(`user '${name}' already exists`, 9);
  const extra = typeof opts.G === 'string' ? groupsNamed(p, opts.G) : [];
  const main = typeof opts.g === 'string' ? groupsNamed(p, opts.g)[0] : undefined;
  const own = !main && !opts.N;
  if (own && accounts.groups.some((g) => g.name === name))
    throw new Fatal(`group ${name} exists - if you want to add this user to that group, use -g.`, 9);
  const uid = opts.u
    ? Number(opts.u)
    : freeId(
        accounts.users.map((u) => u.uid),
        !!opts.r
      );
  if (Number.isNaN(uid)) throw new Fatal(`invalid user ID '${String(opts.u)}'`, 3);
  if (opts.u && !opts.o && accounts.users.some((u) => u.uid === uid))
    throw new Fatal(`UID ${uid} is not unique`, 4);
  needRoot(p);
  const gid =
    main?.gid ??
    (own
      ? accounts.groups.some((g) => g.gid === uid)
        ? freeId(
            accounts.groups.map((g) => g.gid),
            !!opts.r
          )
        : uid
      : 100);
  const user: User = {
    name,
    uid,
    gid,
    gecos: typeof opts.c === 'string' ? opts.c : '',
    home: typeof opts.d === 'string' ? opts.d : `${typeof opts.b === 'string' ? opts.b : '/home'}/${name}`,
    shell: typeof opts.s === 'string' ? opts.s : '/bin/sh'
  };
  if (own) await addGroup(p, name, gid);
  await addUser(p, user, typeof opts.p === 'string' ? opts.p : '!');
  if (extra.length)
    await addMember(
      p,
      name,
      extra.map((g) => g.name)
    );
  if (!opts.r)
    for (const file of ['/etc/subuid', '/etc/subgid']) {
      const text = await p.fs.readText(file).catch(() => '');
      const last = Math.max(34_464, ...text.split('\n').map((l) => Number(l.split(':')[1]) || 0));
      await p.fs.append(file, `${name}:${last + 65_536}:65536\n`);
    }
  if (opts.m && !opts.M) {
    if (await p.fs.exists(user.home))
      p.err(
        `useradd: warning: the home directory ${user.home} already exists.\nuseradd: Not copying any file from skel directory into it.\n`
      );
    else await makeHome(p, user, typeof opts.k === 'string' ? opts.k : undefined);
  }
  return 0;
};

export const adduser: Program = async (p) => {
  const group = p.name === 'addgroup' || p.args.includes('--group');
  const { opts, rest } = options(p, 'qG:', {
    'uid:': 'uid',
    'gid:': 'gid',
    'firstuid:': 'x',
    'lastuid:': 'x',
    'firstgid:': 'x',
    'lastgid:': 'x',
    'ingroup:': 'ingroup',
    'shell:': 'shell',
    'gecos:': 'comment',
    'comment:': 'comment',
    'home:': 'home',
    'conf:': 'x',
    'no-create-home': 'nohome',
    'disabled-password': 'nopass',
    'disabled-login': 'nologin',
    'allow-bad-names': 'bad',
    'allow-all-names': 'bad',
    'force-badname': 'bad',
    'add-extra-groups': 'extra',
    system: 'system',
    group: 'group',
    quiet: 'q',
    verbose: 'v',
    debug: 'v'
  });
  const { accounts } = p.host;
  if (p.uid) throw new Fatal(`fatal: Only root may add a user or group to the system.`, 1, false);
  const [name, target] = rest;
  if (!name) throw new Fatal('fatal: Only one or two names allowed.', 1, false);
  const say = (text: string): void => void (opts.q || p.line(`info: ${text}`));
  if (target) {
    if (!accounts.users.some((u) => u.name === name))
      throw new Fatal(`fatal: The user \`${name}' does not exist.`, 1, false);
    const wanted = accounts.group(target);
    if (!wanted) throw new Fatal(`fatal: The group \`${target}' does not exist.`, 1, false);
    if (wanted.members.includes(name))
      return p.line(`info: The user \`${name}' is already a member of \`${target}'.`);
    say(`Adding user \`${name}' to group \`${target}' ...`);
    return addMember(p, name, [wanted.name]);
  }
  if (!validName(name) && !opts.bad)
    throw new Fatal(
      `fatal: To avoid problems, the username should consist only of letters, digits, underscores, periods, at signs and dashes, and not start with a dash (as defined by IEEE Std 1003.1-2001). For compatibility with Samba machine accounts, $ is also supported at the end of the username. (Use the \`--allow-all-names' option to bypass this restriction.)`,
      1,
      false
    );
  const system = !!opts.system;
  const gidWanted = opts.gid
    ? Number(opts.gid)
    : freeId([...accounts.groups.map((g) => g.gid), ...accounts.users.map((u) => u.uid)], system);
  if (group && (p.name === 'addgroup' || !system)) {
    if (accounts.groups.some((g) => g.name === name)) {
      if (system) return say(`The group \`${name}' already exists as a system group. Exiting.`);
      throw new Fatal(`fatal: The group \`${name}' already exists.`, 1, false);
    }
    say(`Adding group \`${name}' (GID ${gidWanted}) ...`);
    return addGroup(p, name, gidWanted);
  }
  if (accounts.users.some((u) => u.name === name)) {
    if (system) {
      say(`The system user \`${name}' already exists. Exiting.\n`);
      return 0;
    }
    throw new Fatal(`fatal: The user \`${name}' already exists.`, 1, false);
  }
  const uid = opts.uid
    ? Number(opts.uid)
    : freeId(
        [...accounts.users.map((u) => u.uid), ...(system ? accounts.groups.map((g) => g.gid) : [])],
        system
      );
  const inside = typeof opts.ingroup === 'string' ? accounts.group(opts.ingroup) : undefined;
  if (opts.ingroup && !inside)
    throw new Fatal(`fatal: The group \`${String(opts.ingroup)}' does not exist.`, 1, false);
  const user: User = {
    name,
    uid,
    gid: inside?.gid ?? (system && !opts.group ? 65_534 : uid),
    gecos: typeof opts.comment === 'string' ? opts.comment : '',
    home: typeof opts.home === 'string' ? opts.home : system ? '/nonexistent' : `/home/${name}`,
    shell: typeof opts.shell === 'string' ? opts.shell : system ? '/usr/sbin/nologin' : '/bin/bash'
  };
  say(`${system ? 'Adding system user' : 'Adding user'} \`${name}'${system ? ` (UID ${uid})` : ''} ...`);
  if (!inside && (!system || opts.group)) {
    say(`Adding new group \`${name}' (GID ${user.gid}) ...`);
    await addGroup(p, name, user.gid);
  }
  say(
    `Adding new user \`${name}' (UID ${uid}) with group \`${inside?.name ?? (system && !opts.group ? 'nogroup' : name)}${system ? "'" : ` (${user.gid})'`} ...`
  );
  let password = system ? '!' : '*';
  await addUser(p, user, password);
  if (!opts.nohome && user.home !== '/nonexistent') {
    say(`Creating home directory \`${user.home}' ...`);
    if (await p.fs.exists(user.home))
      p.line(`warn: The home directory \`${user.home}' already exists.  Not touching this directory.`);
    else {
      if (!system) say(`Copying files from \`/etc/skel' ...`);
      await makeHome(p, user, system ? '/nonexistent' : undefined);
    }
  }
  if (!system && !opts.nopass && !opts.nologin) {
    const set = await newPassword(p, name);
    if (!set) return 1;
    password = set;
  }
  if (!system && opts.comment === undefined) {
    p.line(`Changing the user information for ${name}\nEnter the new value, or press ENTER for the default`);
    const values: string[] = [];
    for (const field of ['Full Name', 'Room Number', 'Work Phone', 'Home Phone', 'Other'])
      values.push((await p.ask(`\t${field} []: `)) ?? '');
    const sure = await p.ask('Is the information correct? [Y/n] ');
    if (sure !== null && !/^n/i.test(sure))
      await edit(p, PASSWD, (lines) =>
        lines.map((l) =>
          l.startsWith(`${name}:`)
            ? l
                .split(':')
                .map((f, i) => (i === 4 ? values.join(',') : f))
                .join(':')
            : l
        )
      );
  }
  if (!system) {
    say(`Adding new user \`${name}' to supplemental / extra groups \`users' ...`);
    say(`Adding user \`${name}' to group \`users' ...`);
    await addMember(p, name, ['users']);
  }
  return 0;
};

async function setPassword(p: Proc, name: string, stored: (before: string) => string): Promise<void> {
  await edit(p, SHADOW, (lines) =>
    lines.map((l) => {
      const f = l.split(':');
      return f[0] === name
        ? [f[0], stored(f[1]), Math.floor(clock.now() / 86_400_000), ...f.slice(3)].join(':')
        : l;
    })
  );
}
async function newPassword(p: Proc, name: string): Promise<string | null> {
  const first = await p.ask('New password: ', { secret: true });
  const second = await p.ask('Retype new password: ', { secret: true });
  if (!first) {
    p.err(
      `No password has been supplied.\n${p.name}: Authentication token manipulation error\n${p.name}: password unchanged\n`
    );
    return null;
  }
  if (first !== second) {
    p.err(
      `Sorry, passwords do not match.\n${p.name}: Authentication token manipulation error\n${p.name}: password unchanged\n`
    );
    return null;
  }
  const hash = await crypted(first, newSalt());
  await setPassword(p, name, () => hash);
  p.line('passwd: password updated successfully');
  return hash;
}

export const passwd: Program = async (p) => {
  const { opts, rest } = options(p, 'dluSaeqi:n:x:w:', {
    delete: 'd',
    lock: 'l',
    unlock: 'u',
    status: 'S',
    expire: 'e',
    stdin: 'stdin'
  });
  const name = rest[0] ?? p.user;
  if (!p.host.accounts.users.some((u) => u.name === name))
    throw new Fatal(`user '${name}' does not exist`, 1);
  if (p.uid && name !== p.user)
    throw new Fatal(`You may not view or modify password information for ${name}.`, 1);
  if (opts.S) {
    const line =
      (await p.host.fs.readText(SHADOW))
        .split('\n')
        .find((l) => l.startsWith(`${name}:`))
        ?.split(':') ?? [];
    const kind = line[1]?.startsWith('$') ? 'P' : line[1] ? 'L' : 'NP';
    const day = new Date(Number(line[2] ?? 0) * 86_400_000).toISOString().slice(0, 10);
    return p.line(`${name} ${kind} ${day} 0 99999 7 -1`);
  }
  if (p.uid && (opts.l || opts.u || opts.d || opts.e)) throw new Fatal('Permission denied.', 1);
  if (opts.d || opts.l || opts.u || opts.e) {
    await setPassword(p, name, (before) =>
      opts.d ? '' : opts.l ? `!${before.replace(/^!/, '')}` : opts.u ? before.replace(/^!/, '') : before
    );
    return p.line('passwd: password changed.');
  }
  if (p.uid) {
    p.line(`Changing password for ${name}.`);
    if (!(await passwordFits(p.host, name, await p.ask('Current password: ', { secret: true })))) {
      p.err('passwd: Authentication token manipulation error\npasswd: password unchanged\n');
      return 10;
    }
  }
  return (await newPassword(p, name)) ? 0 : 10;
};
/** How long passwords last. Kept in /etc/shadow, as everything about them. */
export const chage: Program = async (p) => {
  const { opts, rest } = options(p, 'd:E:I:lm:M:W:', {
    'lastday:': 'd',
    'expiredate:': 'E',
    'inactive:': 'I',
    list: 'l',
    'mindays:': 'm',
    'maxdays:': 'M',
    'warndays:': 'W'
  });
  const [name] = rest;
  if (!name) throw new Fatal('Usage: chage [options] LOGIN', 2, false);
  if (!p.host.accounts.user(name)) throw new Fatal(`user '${name}' does not exist in /etc/passwd`);
  if (p.uid && (!opts.l || name !== p.user)) throw new Fatal('Permission denied.');
  const line = (await p.host.fs.readText(SHADOW).catch(() => ''))
    .split('\n')
    .find((l) => l.startsWith(`${name}:`));
  const f = line?.split(':') ?? [name, '!', '', '0', '99999', '7', '', '', ''];
  if (opts.l) {
    const day = (text: string): string =>
      text ? stamp(p.host, '%b %d, %Y', Number(text) * 86_400_000) : 'never';
    const ends = Number(f[4] || 99999) >= 99999 ? 'never' : day(String(Number(f[2]) + Number(f[4])));
    return p.line(
      `Last password change\t\t\t\t\t: ${f[2] === '0' ? 'password must be changed' : day(f[2])}\nPassword expires\t\t\t\t\t: ${ends}\nPassword inactive\t\t\t\t\t: ${f[6] || 'never'}\nAccount expires\t\t\t\t\t\t: ${day(f[7])}\nMinimum number of days between password change\t\t: ${f[3]}\nMaximum number of days between password change\t\t: ${f[4]}\nNumber of days of warning before password expires\t: ${f[5]}`
    );
  }
  const days = (given: string): string => {
    if (/^-?\d+$/.test(given)) return given === '-1' ? '' : given;
    const at = Date.parse(`${given}T00:00:00Z`);
    if (Number.isNaN(at)) throw new Fatal(`invalid date '${given}'`);
    return String(at / 86_400_000);
  };
  for (const [flag, index] of [
    ['d', 2],
    ['m', 3],
    ['M', 4],
    ['W', 5],
    ['I', 6],
    ['E', 7]
  ] as const)
    if (typeof opts[flag] === 'string') f[index] = days(opts[flag]);
  await edit(p, SHADOW, (lines) => [...lines.filter((l) => !l.startsWith(`${name}:`)), f.join(':')]);
};
export const chsh: Program = async (p) => {
  const { opts, rest } = options(p, 's:R:', { 'shell:': 's' });
  const name = rest[0] ?? p.user;
  const user = p.host.accounts.user(name);
  if (!user) throw new Fatal(`user '${name}' does not exist`);
  if (p.uid && name !== p.user) throw new Fatal(`You may not change the shell for '${name}'.`);
  const shell =
    typeof opts.s === 'string'
      ? opts.s
      : (await p.ask(
          `Changing the login shell for ${name}\nEnter the new value, or press ENTER for the default\n\tLogin Shell [${user.shell}]: `
        )) || user.shell;
  const known = (await p.host.fs.readText('/etc/shells').catch(() => '/bin/sh\n/bin/bash')).split('\n');
  if (p.uid && !known.includes(shell)) throw new Fatal(`${shell} is an invalid shell`);
  if (!(await p.fs.exists(shell))) p.err(`chsh: Warning: ${shell} does not exist\n`);
  await edit(p, PASSWD, (lines) =>
    lines.map((l) => (l.startsWith(`${name}:`) ? [...l.split(':').slice(0, 6), shell].join(':') : l))
  );
};

export const chpasswd: Program = async (p) => {
  const { opts } = options(p, 'ec:mR:', { encrypted: 'e', 'crypt-method:': 'c' });
  if (p.uid) throw new Fatal('Permission denied.\nchpasswd: cannot lock /etc/passwd; try again later.');
  let status = 0;
  let n = 0;
  for await (const line of p.stdin.lines()) {
    n++;
    const at = line.indexOf(':');
    if (at < 0) {
      p.warn(`line ${n}: missing new password`);
      status = 1;
      continue;
    }
    const name = line.slice(0, at);
    if (!p.host.accounts.users.some((u) => u.name === name)) {
      p.err(`chpasswd: (line ${n}, user ${name}) password not changed\n`);
      status = 1;
      continue;
    }
    const hash = opts.e ? line.slice(at + 1) : await crypted(line.slice(at + 1), newSalt());
    await setPassword(p, name, () => hash);
  }
  return status;
};

export const usermod: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'abc:d:e:f:g:G:l:LmoP:p:rR:s:u:Uv:w:',
    {
      append: 'a',
      'comment:': 'c',
      'home:': 'd',
      'expiredate:': 'e',
      'inactive:': 'f',
      'gid:': 'g',
      'groups:': 'G',
      'login:': 'l',
      lock: 'L',
      'move-home': 'm',
      'non-unique': 'o',
      'password:': 'p',
      remove: 'r',
      'shell:': 's',
      'uid:': 'u',
      unlock: 'U',
      'add-subuids:': 'v',
      'add-subgids:': 'w'
    },
    { status: 2 }
  );
  const { accounts } = p.host;
  const [name] = rest;
  if (!name || !Object.keys(opts).length)
    throw new Fatal("Usage: usermod [options] LOGIN\n\nTry 'usermod --help' for the options.", 2, false);
  const user = accounts.users.find((u) => u.name === name);
  if (!user) throw new Fatal(`user '${name}' does not exist`, 6);
  needRoot(p);
  if (opts.a && !opts.G)
    throw new Fatal(
      "-a flag is only allowed with the -G flag\nTry 'usermod --help' for more information.",
      2
    );
  if (typeof opts.G === 'string') {
    const wanted = groupsNamed(p, opts.G).map((g) => g.name);
    if (opts.a) await addMember(p, name, wanted);
    else
      await edit(p, GROUP, (lines) =>
        lines.map((line) => {
          const f = line.split(':');
          const others = (f[3] ?? '').split(',').filter((m) => m && m !== name);
          const inside = opts.r
            ? f[3]?.split(',').includes(name) && !wanted.includes(f[0])
            : wanted.includes(f[0]);
          return [...f.slice(0, 3), [...others, ...(inside ? [name] : [])].join(',')].join(':');
        })
      );
  }
  const next: User = {
    ...user,
    name: typeof opts.l === 'string' ? opts.l : user.name,
    uid: opts.u ? Number(opts.u) : user.uid,
    gid: typeof opts.g === 'string' ? groupsNamed(p, opts.g)[0].gid : user.gid,
    gecos: typeof opts.c === 'string' ? opts.c : user.gecos,
    home: typeof opts.d === 'string' ? opts.d : user.home,
    shell: typeof opts.s === 'string' ? opts.s : user.shell
  };
  if (typeof opts.p === 'string') await setPassword(p, name, () => String(opts.p));
  if (opts.L) await setPassword(p, name, (b) => `!${b.replace(/^!/, '')}`);
  if (opts.U) await setPassword(p, name, (b) => b.replace(/^!/, ''));
  if (JSON.stringify(next) !== JSON.stringify(user))
    await edit(p, PASSWD, (lines) =>
      lines.map((l) =>
        l.startsWith(`${name}:`)
          ? [next.name, 'x', next.uid, next.gid, next.gecos, next.home, next.shell].join(':')
          : l
      )
    );
  if (next.name !== name) {
    await edit(p, SHADOW, (lines) =>
      lines.map((l) => (l.startsWith(`${name}:`) ? next.name + l.slice(name.length) : l))
    );
    await edit(p, GROUP, (lines) =>
      lines.map((l) => {
        const f = l.split(':');
        return [
          ...f.slice(0, 3),
          (f[3] ?? '')
            .split(',')
            .map((m) => (m === name ? next.name : m))
            .join(',')
        ].join(':');
      })
    );
  }
  if (opts.m && next.home !== user.home && (await p.fs.exists(user.home)))
    await p.fs.rename(user.home, next.home);
  return 0;
};

export const userdel: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'rfq',
    {
      remove: 'r',
      force: 'f',
      'remove-home': 'r',
      'remove-all-files': 'r',
      quiet: 'q',
      system: 's',
      backup: 'b'
    },
    { status: 2 }
  );
  const [name, from] = rest;
  const debian = p.name === 'deluser';
  if (!name) throw new Fatal('Usage: userdel [options] LOGIN', 2, false);
  const { accounts } = p.host;
  const user = accounts.users.find((u) => u.name === name);
  if (!user)
    throw new Fatal(
      debian ? `fatal: The user \`${name}' does not exist.` : `user '${name}' does not exist`,
      debian ? 2 : 6,
      !debian
    );
  needRoot(p);
  if (debian && from) {
    const group = accounts.group(from);
    if (!group?.members.includes(name))
      throw new Fatal(`fatal: The user \`${name}' is not a member of group \`${from}'.`, 6, false);
    p.line(`info: Removing user \`${name}' from group \`${from}' ...`);
    return dropMember(p, name, from);
  }
  const busy = p.host.processList().find((e) => e.user === name && !e.system);
  if (busy && !opts.f) throw new Fatal(`user ${name} is currently used by process ${busy.pid}`, 8);
  await edit(p, PASSWD, (lines) => lines.filter((l) => !l.startsWith(`${name}:`)));
  await edit(p, SHADOW, (lines) => lines.filter((l) => !l.startsWith(`${name}:`)));
  await edit(p, GROUP, (lines) =>
    lines
      .filter((l) => !(l.startsWith(`${name}:`) && l.split(':')[2] === String(user.gid)))
      .map((l) => {
        const f = l.split(':');
        return [
          ...f.slice(0, 3),
          (f[3] ?? '')
            .split(',')
            .filter((m) => m !== name)
            .join(',')
        ].join(':');
      })
  );
  if (opts.r) {
    if (await p.fs.exists(user.home)) await p.fs.rm(user.home);
    p.err(`userdel: ${name} mail spool (/var/mail/${name}) not found\n`);
  }
  return 0;
};
const dropMember = (p: Proc, user: string, group: string): Promise<void> =>
  edit(p, GROUP, (lines) =>
    lines.map((l) => {
      const f = l.split(':');
      return f[0] === group
        ? [
            ...f.slice(0, 3),
            (f[3] ?? '')
              .split(',')
              .filter((m) => m !== user)
              .join(',')
          ].join(':')
        : l;
    })
  );

export const groupadd: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'fg:K:op:rR:P:U:',
    { force: 'f', 'gid:': 'g', 'key:': 'K', 'non-unique': 'o', system: 'r', 'users:': 'U' },
    { status: 2 }
  );
  const { accounts } = p.host;
  const [name] = rest;
  if (!name) throw new Fatal('Usage: groupadd [options] GROUP', 2, false);
  if (!validName(name)) throw new Fatal(`'${name}' is not a valid group name`, 3);
  if (accounts.groups.some((g) => g.name === name)) {
    if (opts.f) return 0;
    throw new Fatal(`group '${name}' already exists`, 9);
  }
  let gid = opts.g
    ? Number(opts.g)
    : freeId(
        accounts.groups.map((g) => g.gid),
        !!opts.r
      );
  if (Number.isNaN(gid)) throw new Fatal(`invalid group ID '${String(opts.g)}'`, 3);
  if (opts.g && !opts.o && accounts.groups.some((g) => g.gid === gid)) {
    if (!opts.f) throw new Fatal(`GID '${gid}' already exists`, 4);
    gid = freeId(
      accounts.groups.map((g) => g.gid),
      !!opts.r
    );
  }
  needRoot(p, GROUP);
  await addGroup(p, name, gid);
  if (typeof opts.U === 'string') for (const user of opts.U.split(',')) await addMember(p, user, [name]);
  return 0;
};
export const groupmod: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'g:n:o',
    { 'gid:': 'g', 'new-name:': 'n', 'non-unique': 'o' },
    { status: 2 }
  );
  if (!p.host.accounts.groups.some((g) => g.name === rest[0]))
    throw new Fatal(`group '${rest[0]}' does not exist`, 6);
  needRoot(p, GROUP);
  await edit(p, GROUP, (lines) =>
    lines.map((l) => {
      const f = l.split(':');
      return f[0] === rest[0] ? [opts.n ?? f[0], f[1], opts.g ?? f[2], f[3]].join(':') : l;
    })
  );
};
export const groupdel: Program = async (p) => {
  const name = p.args.find((a) => !a.startsWith('-'));
  const group = p.host.accounts.groups.find((g) => g.name === name);
  if (!group) throw new Fatal(`group '${name}' does not exist`, 6);
  const owner = p.host.accounts.users.find((u) => u.gid === group.gid);
  if (owner) throw new Fatal(`cannot remove the primary group of user '${owner.name}'`, 8);
  needRoot(p, GROUP);
  await edit(p, GROUP, (lines) => lines.filter((l) => !l.startsWith(`${name}:`)));
};
export const gpasswd: Program = async (p) => {
  const { opts, rest } = options(p, 'a:d:rRA:M:', {
    'add:': 'a',
    'delete:': 'd',
    'members:': 'M',
    'administrators:': 'A'
  });
  const { accounts } = p.host;
  const [name] = rest;
  if (!accounts.groups.some((g) => g.name === name))
    throw new Fatal(`group '${name}' does not exist in /etc/group`, 3);
  if (p.uid) throw new Fatal('Permission denied.', 1);
  if (typeof opts.a === 'string') {
    if (!accounts.users.some((u) => u.name === opts.a)) throw new Fatal(`user '${opts.a}' does not exist`, 3);
    p.line(`Adding user ${opts.a} to group ${name}`);
    return addMember(p, opts.a, [name]);
  }
  if (typeof opts.d === 'string') {
    p.line(`Removing user ${opts.d} from group ${name}`);
    if (!accounts.group(name)?.members.includes(opts.d))
      throw new Fatal(`user '${opts.d}' is not a member of '${name}'`, 3);
    return dropMember(p, opts.d, name);
  }
  if (typeof opts.M === 'string') {
    const members = opts.M;
    return edit(p, GROUP, (lines) =>
      lines.map((l) => (l.startsWith(`${name}:`) ? [...l.split(':').slice(0, 3), members].join(':') : l))
    );
  }
  throw new Fatal('Usage: gpasswd [option] GROUP', 2, false);
};

export const newgrp: Program = async (p) => {
  const name = p.args.find((a) => !a.startsWith('-')) ?? p.user;
  const group = p.host.accounts.group(name);
  if (!group) throw new Fatal(`group '${name}' does not exist`);
  if (p.uid && !p.host.accounts.groupsOf(p.user).includes(group)) {
    await p.ask('Password: ', { secret: true });
    await p.sleep(1200);
    p.err('Invalid password.\n');
    return 1;
  }
  return p.exec([p.env.SHELL || '/bin/bash']);
};
export const sg: Program = async (p) => {
  const [name, flag, ...rest] = p.args;
  if (!p.host.accounts.group(name ?? '')) throw new Fatal(`group '${name}' does not exist`);
  const command = flag === '-c' ? rest.join(' ') : [flag, ...rest].filter(Boolean).join(' ');
  return p.exec(['/bin/sh', '-c', command]);
};

export const nologin: Program = (p) => {
  p.line('This account is currently not available.');
  return 1;
};

/** Whether sudo would read a sudoers file. Returns line and place of the first mistake. */
function sudoersProblem(text: string): { line: number; near: string } | null {
  const lines = text.replace(/\\\n/g, '  ').split('\n');
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || (line.startsWith('#') && !/^#include/.test(line)) || /^@include/.test(line)) continue;
    if (
      /^Defaults([:@>!]\S+)?\s+\S/.test(line) ||
      /^(User|Runas|Host|Cmnd|Cmd)_Alias\s+[A-Z]\w*\s*=\s*\S/.test(line)
    )
      continue;
    if (
      /^[%+\w#"\\][^\s=]*(\s*,\s*[^\s=]+)*\s+[^=\s]+(\s*,\s*[^=\s]+)*\s*=\s*(\([^)]*\)\s*)?([A-Z_]+:\s*)*\S/.test(
        line
      )
    )
      continue;
    return { line: i + 1, near: raw };
  }
  return null;
}
export const visudo: Program = async (p) => {
  const { opts, rest } = options(p, 'cf:qsxOPIV', { check: 'c', 'file:': 'f', quiet: 'q', strict: 's' });
  if (p.uid) throw new Fatal('/etc/sudoers: Permission denied');
  const file = typeof opts.f === 'string' ? opts.f : (rest[0] ?? '/etc/sudoers');
  const check = async (path: string, shown: string): Promise<boolean> => {
    const text = path === '-' ? await p.stdin.text() : await p.fs.readText(p.path(path)).catch(() => null);
    if (text === null) throw new Fatal(`${shown}: No such file or directory`);
    const problem = sudoersProblem(text);
    if (problem) {
      if (!opts.q)
        p.err(
          `${shown}:${problem.line}:${problem.near.length}: syntax error\n${problem.near}\n${' '.repeat(Math.max(0, problem.near.length - 1))}^\n`
        );
      return false;
    }
    if (!opts.q) p.line(`${shown === '-' ? 'stdin' : shown}: parsed OK`);
    return true;
  };
  if (opts.c) {
    if (!(await check(file, file))) return 1;
    if (opts.f || rest[0]) return 0;
    for (const { path, name } of await p.fs.list('/etc/sudoers.d'))
      if (!/[.~]/.test(name) && !(await check(path, path))) return 1;
    return 0;
  }
  const copy = `${p.path(file)}.tmp`;
  await p.fs.write(copy, await p.fs.readText(p.path(file)).catch(() => ''));
  try {
    for (;;) {
      await p.exec([p.env.EDITOR || 'nano', copy]);
      const problem = sudoersProblem(await p.fs.readText(copy));
      if (!problem) break;
      p.line(`${file}:${problem.line}: syntax error\n${problem.near}\n^`);
      const answer = (await p.ask('What now? '))?.trim();
      if (answer === 'x' || answer === undefined) return 1;
      if (answer === 'Q') break;
    }
    await p.fs.write(p.path(file), await p.fs.readText(copy));
    await p.fs.chmod(p.path(file), 0o440);
  } finally {
    await p.fs.rm(copy).catch(() => undefined);
  }
  return 0;
};

/* --------------------------------------------------------- owners -------------------------------------------------- */

export const chown: Program = async (p) => {
  const { opts, rest } = options(p, 'RhvcfHLP', {
    recursive: 'R',
    verbose: 'v',
    changes: 'c',
    'no-dereference': 'h',
    dereference: 'deref',
    'preserve-root': 'x',
    'reference:': 'ref',
    'from:': 'from',
    silent: 'f',
    quiet: 'f'
  });
  const { accounts } = p.host;
  const groupOnly = p.name === 'chgrp';
  const like = typeof opts.ref === 'string' ? await p.statOf(opts.ref) : null;
  const spec = like ? `${like.owner}:${like.group}` : rest.shift();
  if (!spec || !rest.length)
    throw new Fatal(
      `missing operand${spec ? ` after ‘${spec}’` : ''}\nTry '${p.name} --help' for more information.`
    );
  const cut = /[:.]/.exec(spec)?.index ?? -1;
  const [ownerText, groupText] = groupOnly
    ? ['', spec]
    : cut < 0 || (accounts.find(spec) && !spec.includes(':'))
      ? [spec, null]
      : [spec.slice(0, cut), spec.slice(cut + 1)];
  let owner: string | undefined;
  let group: string | undefined;
  if (ownerText) {
    const user = accounts.find(ownerText);
    if (!user && !/^\d+$/.test(ownerText)) throw new Fatal(`invalid user: ‘${spec}’`);
    owner = user?.name ?? ownerText;
    // 'name:' means the login group of that user.
    if (groupText === '' && user) group = accounts.groups.find((g) => g.gid === user.gid)?.name;
  }
  if (groupText) {
    const found = accounts.group(groupText);
    if (!found && !/^\d+$/.test(groupText)) throw new Fatal(`invalid group: ‘${spec}’`);
    group = found?.name ?? groupText;
  }
  let status = 0;
  const change = async (path: string, shown: string, inside = false): Promise<void> => {
    // Below a directory the links themselves change hands, not what they point to.
    const follow = !opts.h && !inside;
    const stat = await p.fs.stat(path, { follow });
    if (!stat) {
      if (!opts.f) p.err(`${p.name}: cannot access '${shown}': No such file or directory\n`);
      status = 1;
      return;
    }
    if (p.uid && (stat.owner !== p.user || (owner && owner !== p.user))) {
      if (!opts.f) p.err(`${p.name}: changing ownership of '${shown}': Operation not permitted\n`);
      status = 1;
      return;
    }
    const moved = (owner && owner !== stat.owner) || (group && group !== stat.group);
    if (moved) await p.fs.note(path, { owner: owner ?? stat.owner, group: group ?? stat.group }, follow);
    if (opts.v || (opts.c && moved))
      p.line(
        moved
          ? `changed ownership of '${shown}' from ${stat.owner}:${stat.group} to ${owner ?? ''}${group ? `:${group}` : ''}`
          : `ownership of '${shown}' retained as ${stat.owner}`
      );
    if (opts.R && stat.type === 'dir')
      for (const child of await p.fs.list(path))
        if (!/^\/(proc|sys|dev)$/.test(child.path))
          await change(child.path, `${shown.replace(/\/$/, '')}/${child.name}`, true);
  };
  for (const name of rest) await change(p.path(name), name);
  return status;
};

export const install: Program = async (p) => {
  const { opts, rest } = options(p, 'bcCdDg:m:o:pst:Tv', {
    directory: 'd',
    'group:': 'g',
    'mode:': 'm',
    'owner:': 'o',
    'preserve-timestamps': 'p',
    strip: 's',
    'target-directory:': 't',
    'no-target-directory': 'T',
    verbose: 'v',
    compare: 'C'
  });
  const { applyMode } = await import('./files');
  const { accounts } = p.host;
  const mode = typeof opts.m === 'string' ? applyMode(opts.m, 0, !!opts.d) : 0o755;
  if (mode === null) throw new Fatal(`invalid mode ‘${String(opts.m)}’`);
  const owner =
    typeof opts.o === 'string'
      ? (accounts.find(opts.o)?.name ?? (/^\d+$/.test(opts.o) ? opts.o : null))
      : undefined;
  if (owner === null) throw new Fatal(`invalid user ‘${String(opts.o)}’`);
  const group =
    typeof opts.g === 'string'
      ? (accounts.group(opts.g)?.name ?? (/^\d+$/.test(opts.g) ? opts.g : null))
      : undefined;
  if (group === null) throw new Fatal(`invalid group ‘${String(opts.g)}’`);
  const finish = async (path: string): Promise<void> => {
    await p.fs.chmod(path, mode);
    if (owner || group) await p.fs.note(path, { owner: owner ?? p.user, group: group ?? p.user });
  };
  if (!rest.length) throw new Fatal("missing file operand\nTry 'install --help' for more information.");
  if (opts.d) {
    for (const name of rest) {
      const path = p.path(name);
      const there = await p.fs.stat(path);
      if (there && there.type !== 'dir') throw new Fatal(`cannot create directory '${name}': File exists`);
      if (!there) {
        await p.fs.mkdir(path, { parents: true });
        if (opts.v) p.line(`install: creating directory '${name}'`);
      }
      await finish(path);
    }
    return 0;
  }
  const into = typeof opts.t === 'string' ? opts.t : undefined;
  const files = into ? rest : rest.slice(0, -1);
  const last = into ?? rest.at(-1) ?? '';
  if (!files.length)
    throw new Fatal(
      `missing destination file operand after '${rest[0]}'\nTry 'install --help' for more information.`
    );
  const folder = !opts.T && (!!into || (await p.fs.isDir(p.path(last))));
  if (files.length > 1 && !folder) throw new Fatal(`target '${last}': No such file or directory`);
  if (opts.D) await p.fs.mkdir(into ? p.path(last) : p.path(`${last}/..`), { parents: true });
  let status = 0;
  for (const name of files) {
    const to = folder ? `${p.path(last)}/${basename(name)}` : p.path(last);
    const stat = await p.fs.stat(p.path(name));
    if (!stat || stat.type === 'dir') {
      p.err(
        stat
          ? `install: omitting directory '${name}'\n`
          : `install: cannot stat '${name}': No such file or directory\n`
      );
      status = 1;
      continue;
    }
    if (!(await p.fs.isDir(p.path(`${to}/..`))))
      throw new Fatal(
        `cannot create regular file '${folder ? `${last}/${basename(name)}` : last}': No such file or directory`
      );
    if (stat.type === 'char') await p.fs.write(to, name === '-' ? await p.stdin.bytes() : '');
    else await p.fs.copyFile(p.path(name), to, { preserve: !!opts.p });
    await finish(to);
    if (opts.v) p.line(`'${name}' -> '${folder ? `${last.replace(/\/$/, '')}/${basename(name)}` : last}'`);
  }
  return status;
};
