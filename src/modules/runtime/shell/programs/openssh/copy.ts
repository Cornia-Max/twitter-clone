import { clock } from '@/kernel/clock';
import { basename } from '@/kernel/vfs';
import { reason } from '../../host/errors';
import { roundTrip } from '../../host/network';
import { Fatal, options } from '../../host/proc';
import { human } from '../util';
import { connect, isPodProxy, targetFor } from './connect';
import { filesFor } from '../../host/access';
import type { Fs } from '../../host/fs';
import type { Host } from '../../host/host';
import type { Proc, Program } from '../../host/proc';
import type { Stat } from '../../host/fs';
import type { Login } from './connect';

interface Side {
  host: Host;
  /** Its files, as whoever copies may use them there. */
  fs: Fs;
  remote: boolean;
  path: string;
  /** Milliseconds to the machine and back. */
  trip: number;
}

const SPEC = /^((?:[^@/:]+@)?(?:\[[^\]]+\]|[^/:]+)):(.*)$/;
const URL_SPEC = /^s(?:cp|ftp):\/\/((?:[^@/]+@)?[^/:]+)(?::(\d+))?\/?(.*)$/;

/** The two or more ends of a copy; every machine is logged into once. */
async function sides(p: Proc, specs: string[], login: Login): Promise<Side[]> {
  const open = new Map<string, { host: Host; fs: Fs; trip: number }>();
  const out: Side[] = [];
  for (const spec of specs) {
    const url = URL_SPEC.exec(spec);
    const match = url ? [spec, url[1], url[3]] : SPEC.exec(spec);
    if (!match) {
      out.push({ host: p.host, fs: p.fs, remote: false, path: p.path(spec), trip: 0 });
      continue;
    }
    let far = open.get(match[1]);
    if (!far) {
      const target = await targetFor(p, match[1], { ...login, port: url?.[2] ?? login.port });
      const host = await connect(p, target, login);
      if (isPodProxy(target))
        throw new Fatal(`subsystem request failed on channel 0\n${p.name}: Connection closed`, 255, false);
      far = { host, fs: filesFor(host), trip: roundTrip(p.host, target.host) };
      open.set(match[1], far);
    }
    const { home } = far.host;
    const path = match[2].replace(/^~(?=\/|$)/, home) || '.';
    out.push({
      ...far,
      remote: true,
      path: path.startsWith('/') ? path : `${home}/${path}`.replace(/\/\.?$/, '')
    });
  }
  return out;
}

/** Bytes per second between two machines; the phone is on Wi-Fi. */
const lineSpeed = (a: Host, b: Host): number =>
  a.kind === 'phone' || b.kind === 'phone' ? 21e6 : a === b ? 900e6 : 110e6;

const time = (seconds: number): string => {
  const parts = [Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((n) => String(n).padStart(2, '0')).join(':');
};
/** Size as the progress meter writes it: 1115KB, 88MB. */
const meterSize = (bytes: number): string => {
  let size = bytes;
  let unit = 0;
  while (size >= 10_000 && unit < 4) {
    size /= 1024;
    unit++;
  }
  return `${Math.floor(size)}${[' B', 'KB', 'MB', 'GB', 'TB'][unit]}`;
};
const meterSpeed = (bytes: number): string => {
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1000 && unit < 3) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(1)}${['KB', 'MB', 'GB', 'TB'][unit]}/s`;
};
const meter = (p: Proc, name: string, size: number, done: number, seconds: number): string => {
  const left = done < 1 ? ((1 - done) * seconds) / Math.max(done, 0.001) : seconds;
  const right = ` ${`${Math.floor(done * 100)}%`.padStart(4)} ${meterSize(size * done).padStart(6)} ${meterSpeed((size * done) / Math.max(seconds, 0.001)).padStart(9)}   ${seconds > 0 || done === 1 ? time(done < 1 ? left : seconds) : '--:--'} ${done < 1 ? 'ETA' : '   '}`;
  const room = Math.max(8, p.cols - right.length - 1);
  return `\r${name.slice(0, room).padEnd(room)}${right}`;
};

interface Copying {
  /** Draw the progress meter. */
  shown: boolean;
  /** -p, -a: keep times and modes. */
  keep?: boolean;
}
/** Copies one file from machine to machine, as long as the line needs for it. */
async function transfer(
  p: Proc,
  from: Side,
  stat: Stat,
  to: Side,
  target: string,
  how: Copying
): Promise<void> {
  const data = await from.fs.read(stat.path);
  const trip = Math.max(from.trip, to.trip);
  const seconds = stat.size / lineSpeed(from.host, to.host) + trip / 1000;
  const began = performance.now();
  if (how.shown) p.out(meter(p, stat.name, stat.size, 0, 0));
  for (let at = 0; at < seconds; at += 1) {
    await p.sleep(Math.min(1, seconds - at) * 1000);
    if (how.shown && at + 1 < seconds) p.out(meter(p, stat.name, stat.size, (at + 1) / seconds, at + 1));
  }
  await to.fs.save(target, data);
  if (stat.size > stat.stored) await to.fs.setNominalSize(target, stat.size);
  if (stat.mode & 0o111 || how.keep) await to.fs.chmod(target, stat.mode);
  if (how.keep) await to.fs.utimes(target, stat.mtime);
  if (how.shown) p.line(meter(p, stat.name, stat.size, 1, (performance.now() - began) / 1000));
}

/** Files a name or a pattern stands for. */
async function matching(side: Side): Promise<string[]> {
  if (!/[*?[]/.test(side.path)) return [side.path];
  const { matchPaths } = await import('../../lang/expand');
  const found = await matchPaths(side.path, side.fs, '/', {
    dotglob: false,
    globstar: false,
    nocaseglob: false
  });
  return found.length ? found : [side.path];
}

async function copyTree(
  p: Proc,
  from: Side,
  stat: Stat,
  to: Side,
  target: string,
  how: Copying
): Promise<void> {
  if (stat.type !== 'dir') return transfer(p, from, stat, to, target, how);
  await to.fs.mkdir(target, { parents: true });
  for (const child of await from.fs.list(stat.path))
    await copyTree(p, from, child, to, `${target}/${child.name}`, how);
}

export const scp: Program = async (p) => {
  const { opts, all, rest } = options(p, '346ABCOpqRrsTvP:i:o:F:c:l:J:S:X:D:', {}, { status: 1 });
  if (rest.length < 2)
    throw new Fatal(
      'usage: scp [-346ABCOpqRrsTv] [-c cipher] [-D sftp_server_path] [-F ssh_config]\n           [-i identity_file] [-J destination] [-l limit] [-o ssh_option]\n           [-P port] [-S program] [-X sftp_option] source ... target',
      1,
      false
    );
  const ends = await sides(p, rest, {
    port: opts.P,
    file: opts.F,
    identities: all.i,
    options: all.o,
    verbose: Boolean(opts.v)
  });
  const to = ends.pop() as Side;
  const intoDir = await to.fs.isDir(to.path);
  if (ends.length > 1 && !intoDir) throw new Fatal(`${to.path}: No such file or directory`);
  const how = { shown: !opts.q && p.isTty, keep: Boolean(opts.p) };
  let status = 0;
  const complain = (text: string): void => {
    p.err(`scp: ${text}\n`);
    status = 1;
  };
  for (const [i, from] of ends.entries())
    for (const path of await matching(from)) {
      const stat = await from.fs.stat(path);
      if (!stat) {
        complain(
          from.remote
            ? `${path}: No such file or directory`
            : `stat local "${rest[i]}": No such file or directory`
        );
        continue;
      }
      if (stat.type === 'dir' && !opts.r) {
        complain(
          from.remote ? `download ${path}: not a regular file` : `local "${rest[i]}" is not a regular file`
        );
        continue;
      }
      try {
        const target = intoDir ? `${to.path.replace(/\/$/, '')}/${basename(path)}` : to.path;
        await copyTree(p, from, stat, to, target, how);
      } catch (error) {
        p.job.check();
        complain(`${to.remote ? 'dest open' : 'open local'} "${to.path}": ${reason(error)}`);
      }
    }
  return status;
};

/* ------------------------------------------------------- rsync ---------------------------------------------------- */

const counted = (n: number): string => Math.round(n).toLocaleString('en-US');

export const rsync: Program = async (p) => {
  const { opts, all, rest } = options(p, 'avzrhPnutlpogDe:qWcimxHAXS', {
    archive: 'a',
    verbose: 'v',
    compress: 'z',
    recursive: 'r',
    'human-readable': 'h',
    'dry-run': 'n',
    delete: 'delete',
    progress: 'P',
    'exclude:': 'exclude',
    'include:': 'include',
    partial: 'partial',
    'rsh:': 'e',
    quiet: 'q',
    stats: 'stats',
    update: 'u',
    'ignore-existing': 'ignore',
    'info:': 'info',
    version: 'V'
  });
  const own = (p.host.record.packages.rsync ?? '3.2.7').replace(/-.*$/, '');
  if (opts.V) return p.line(`rsync  version ${own}  protocol version ${own.startsWith('3.4') ? 32 : 31}`);
  if (rest.length < 2)
    throw new Fatal(`rsync error: syntax or usage error (code 1) at main.c(1795) [client=${own}]`, 1, false);
  const remoteShell = String(opts.e ?? '');
  const ends = await sides(p, rest, {
    port: /-p\s*(\d+)/.exec(remoteShell)?.[1],
    identities: [...remoteShell.matchAll(/-i\s*(\S+)/g)].map((m) => m[1]),
    options: [...remoteShell.matchAll(/-o\s*(\S+)/g)].map((m) => m[1])
  });
  const to = ends.pop() as Side;
  const { globToRegex } = await import('../../lang/glob');
  const patterns = (list: string[] = []): RegExp[] => list.map((g) => globToRegex(g.replace(/^\/|\/$/g, '')));
  const [excluded, included] = [patterns(all.exclude), patterns(all.include)];
  const recursive = Boolean(opts.r || opts.a);
  const overall = /progress2/.test(String(opts.info ?? ''));
  const pushing = !ends.some((end) => end.remote);
  const started = clock.now();
  const size = (n: number): string => (opts.h ? `${human(n)}`.toUpperCase() : counted(n));
  if (opts.v || opts.P) p.line(pushing ? 'sending incremental file list' : 'receiving incremental file list');

  // The list of files comes first, as rsync 3 builds it.
  const list: { from: Side; stat: Stat; target: string; shown: string }[] = [];
  const keep = new Set<string>();
  const gather = async (from: Side, stat: Stat, target: string, shown: string): Promise<void> => {
    if (excluded.some((g) => g.test(stat.name)) && !included.some((g) => g.test(stat.name))) return;
    keep.add(target);
    list.push({ from, stat, target, shown });
    if (stat.type === 'dir')
      for (const child of await from.fs.list(stat.path))
        await gather(from, child, `${target}/${child.name}`, shown ? `${shown}/${child.name}` : child.name);
  };
  let status = 0;
  for (const [i, from] of ends.entries())
    for (const path of await matching(from)) {
      const stat = await from.fs.stat(path);
      if (!stat) {
        p.err(`rsync: [sender] link_stat "${path}" failed: No such file or directory (2)\n`);
        status = 23;
        continue;
      }
      if (stat.type === 'dir' && !recursive) {
        p.line(`skipping directory ${basename(path)}`);
        continue;
      }
      const base = to.path.replace(/\/$/, '');
      if (stat.type === 'dir') {
        const contents = rest[i].endsWith('/');
        await gather(from, stat, contents ? base : `${base}/${stat.name}`, contents ? '' : stat.name);
      } else {
        const into = rest.at(-1)?.endsWith('/') || ends.length > 1 || (await to.fs.isDir(to.path));
        await gather(from, stat, into ? `${base}/${stat.name}` : to.path, stat.name);
      }
    }

  let sent = 0;
  let total = 0;
  let count = 0;
  for (const [i, { from, stat, target, shown }] of list.entries()) {
    const existing = await to.fs.stat(target);
    if (stat.type === 'dir') {
      if (!existing && (opts.v || opts.P)) p.line(`${shown || '.'}/`);
      if (!opts.n) await to.fs.mkdir(target, { parents: true });
      continue;
    }
    total += stat.size;
    const same =
      existing?.size === stat.size &&
      (existing.mtime === stat.mtime || (!opts.a && !opts.t && existing.mtime >= stat.mtime));
    if (existing && (same || opts.ignore || (opts.u && existing.mtime > stat.mtime))) continue;
    if (opts.v || (opts.P && !overall)) p.line(shown);
    sent += stat.size;
    count++;
    if (opts.n) continue;
    const began = performance.now();
    await transfer(p, from, stat, to, target, { shown: false, keep: Boolean(opts.a || opts.t || opts.p) });
    if (opts.P && !overall) {
      const seconds = Math.max(0.001, (performance.now() - began) / 1000);
      p.line(
        `${size(stat.size).padStart(15)} 100% ${`${(stat.size / seconds / 1048576).toFixed(2)}MB/s`.padStart(11)}    0:${time(seconds)} (xfr#${count}, to-chk=${list.length - i - 1}/${list.length})`
      );
    }
  }
  if (opts.delete && (await to.fs.isDir(to.path)))
    for await (const { stat } of to.fs.walk(to.path)) {
      if (stat.path === to.path || keep.has(stat.path) || !(await to.fs.exists(stat.path))) continue;
      if (opts.v) p.line(`deleting ${stat.path.slice(to.path.length).replace(/^\//, '')}`);
      if (!opts.n) await to.fs.rm(stat.path);
    }
  if (opts.v || opts.stats || overall) {
    const seconds = Math.max(0.5, (clock.now() - started) / 1000);
    const [out, back] = pushing
      ? [sent + 87 * list.length + 40, 35 + 19 * count]
      : [43 + 19 * count, sent + 87 * list.length + 40];
    p.line(
      `\nsent ${size(out)} bytes  received ${size(back)} bytes  ${((out + back) / seconds).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} bytes/sec\ntotal size is ${size(total)}  speedup is ${(total / (out + back)).toFixed(2)}${opts.n ? ' (DRY RUN)' : ''}`
    );
  }
  if (status)
    p.err(
      `rsync error: some files/attrs were not transferred (see previous errors) (code 23) at main.c(1338) [sender=${own}]\n`
    );
  return status;
};

/* -------------------------------------------------------- sftp ---------------------------------------------------- */

const SFTP_HELP = `Available commands:
bye                                Quit sftp
cd path                            Change remote directory to 'path'
chmod [-h] mode path               Change permissions of file 'path' to 'mode'
exit                               Quit sftp
get [-afpR] remote [local]         Download file
help                               Display this help text
lcd path                           Change local directory to 'path'
lls [ls-options [path]]            Display local directory listing
lmkdir path                        Create local directory
lpwd                               Print local working directory
ls [-1afhlnrSt] [path]             Display remote directory listing
mkdir path                         Create remote directory
put [-afpR] local [remote]         Upload file
pwd                                Display remote working directory
quit                               Quit sftp
rename oldpath newpath             Rename remote file
rm path                            Delete remote file
rmdir path                         Remove remote directory
version                            Show SFTP version
!command                           Execute 'command' in local shell
!                                  Escape to local shell
?                                  Synonym for help`;

export const sftp: Program = async (p) => {
  const { opts, all, rest } = options(p, '46aCfNpqrvP:i:o:F:b:B:c:D:J:l:R:S:s:X:', {}, { status: 1 });
  if (!rest[0])
    throw new Fatal(
      'usage: sftp [-46AaCfNpqrv] [-B buffer_size] [-b batchfile] [-c cipher]\n            [-D sftp_server_command] [-F ssh_config] [-i identity_file]\n            [-J destination] [-l limit] [-o ssh_option] [-P port]\n            [-R num_requests] [-S program] [-s subsystem | sftp_server]\n            [-X sftp_option] destination',
      1,
      false
    );
  const [far] = await sides(p, [SPEC.test(rest[0]) || URL_SPEC.test(rest[0]) ? rest[0] : `${rest[0]}:`], {
    port: opts.P,
    file: opts.F,
    identities: all.i,
    options: all.o,
    verbose: Boolean(opts.v)
  });
  const { fs } = far.host;
  const near: Side = { host: p.host, fs: p.fs, remote: false, path: p.cwd, trip: 0 };
  if (!opts.q) p.err(`Connected to ${rest[0].replace(/^.*@/, '').replace(/:.*$/, '')}.\n`);
  const batch = typeof opts.b === 'string' ? (await p.textOf(opts.b)).split('\n') : null;
  const at = (side: Side, path: string): string =>
    path.startsWith('/') ? path : `${side.path}/${path}`.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  const move = async (side: Side, path: string): Promise<void> => {
    const { normalizePath } = await import('@/kernel/vfs');
    const next = normalizePath(path || side.host.home, side.path);
    const stat = await side.fs.stat(next);
    if (!stat)
      throw new Error(
        side.remote
          ? `stat remote: No such file or directory`
          : `local chdir "${path}": No such file or directory`
      );
    if (stat.type !== 'dir')
      throw new Error(`${side.remote ? "Can't change directory: " : ''}"${next}" is not a directory`);
    side.path = next;
  };
  const send = async (
    from: Side,
    to: Side,
    name: string,
    target: string | undefined,
    recursive: boolean
  ): Promise<void> => {
    const paths = await matching({ ...from, path: at(from, name) });
    for (const path of paths) {
      const stat = await from.fs.stat(path);
      if (!stat)
        throw new Error(
          from.remote ? `File "${path}" not found.` : `stat ${name}: No such file or directory`
        );
      if (stat.type === 'dir' && !recursive) {
        p.err(`${from.remote ? 'download' : 'upload'} "${path}": not a regular file\n`);
        continue;
      }
      const goal = target ? at(to, target) : at(to, stat.name);
      const into = target && (await to.fs.isDir(goal)) ? `${goal}/${stat.name}` : goal;
      p.line(from.remote ? `Fetching ${path} to ${target ?? stat.name}` : `Uploading ${name} to ${into}`);
      await copyTree(p, from, stat, to, into, { shown: !opts.q && p.isTty, keep: Boolean(opts.p) });
    }
  };
  let status = 0;
  for (;;) {
    let line: string | null;
    if (batch) {
      line = batch.shift() ?? null;
      if (line !== null && line.trim() && !line.startsWith('#')) p.line(`sftp> ${line}`);
    } else line = await p.ask('sftp> ');
    if (line === null) {
      if (!batch) p.line();
      return status;
    }
    if (!line.trim() || line.startsWith('#')) continue;
    if (line.startsWith('!')) {
      await p.exec(line.slice(1).trim() ? ['bash', '-c', line.slice(1)] : ['bash'], { cwd: near.path });
      continue;
    }
    const words = (line.match(/"[^"]*"|'[^']*'|(?:\\.|[^\s\\])+/g) ?? []).map((w) =>
      w.replace(/^(["'])(.*)\1$/, '$2').replace(/\\(.)/g, '$1')
    );
    const [command, ...args] = words;
    const flags = args.filter((a) => /^-./.test(a)).join('');
    const names = args.filter((a) => !/^-./.test(a));
    const recursive = Boolean(opts.r) || /[rR]/.test(flags);
    const need = (): string => {
      if (!names[0]) throw new Error(`You must specify a path after a ${command} command.`);
      return names[0];
    };
    try {
      await p.sleep(far.trip);
      switch (command.toLowerCase()) {
        case 'bye':
        case 'exit':
        case 'quit':
          return status;
        case 'help':
        case '?':
          p.line(SFTP_HELP);
          break;
        case 'version':
          p.line('SFTP protocol version 3');
          break;
        case 'pwd':
          p.line(`Remote working directory: ${far.path}`);
          break;
        case 'lpwd':
          p.line(`Local working directory: ${near.path}`);
          break;
        case 'cd':
          await move(far, names[0]);
          break;
        case 'lcd':
          await move(near, names[0]);
          break;
        case 'ls':
        case 'dir': {
          const { Shell } = await import('../../lang/shell');
          const { parse } = await import('../../lang/parser');
          const quoted = (names.length ? names : ['.']).map((n) =>
            /[*?[]/.test(n) ? n : `'${n.replace(/'/g, `'\\''`)}'`
          );
          const shell = new Shell(far.host, {
            cwd: far.path,
            tty: null,
            size: { cols: p.cols, rows: p.rows }
          });
          await shell.isolated(
            parse(`ls -p${/l/.test(flags) ? 'l' : 'C'}${flags.replace(/[-lnf1]/g, '')} ${quoted.join(' ')}`),
            { stdin: p.stdin, stdout: p.stdout, stderr: p.stderr },
            p.job
          );
          break;
        }
        case 'lls':
          await p.exec(['ls', ...args], { cwd: near.path });
          break;
        case 'mkdir':
          await fs.mkdir(at(far, need()));
          break;
        case 'lmkdir':
          await near.fs.mkdir(at(near, need()));
          break;
        case 'rm':
        case 'delete':
          for (const path of await matching({ ...far, path: at(far, need()) })) {
            p.line(`Removing ${path}`);
            if (await fs.isDir(path)) throw new Error('remote delete: Failure');
            await fs.rm(path);
          }
          break;
        case 'rmdir':
          if ((await fs.list(at(far, need()))).length) throw new Error('remote rmdir: Failure');
          await fs.rm(at(far, need()));
          break;
        case 'rename':
          need();
          if (!names[1]) throw new Error('You must specify two paths after a rename command.');
          await fs.rename(at(far, names[0]), at(far, names[1]));
          break;
        case 'chmod':
          if (!/^[0-7]{3,4}$/.test(names[0] ?? ''))
            throw new Error('You must supply a numeric argument to the chmod command.');
          p.line(`Changing mode on ${at(far, names[1] ?? '')}`);
          await fs.chmod(at(far, names[1] ?? ''), parseInt(names[0], 8));
          break;
        case 'get':
          need();
          await send(far, near, names[0], names[1], recursive);
          break;
        case 'put':
          need();
          await send(near, far, names[0], names[1], recursive);
          break;
        default:
          throw new Error('Invalid command.');
      }
    } catch (error) {
      p.job.check();
      p.err(`${error instanceof Error && !('code' in error) ? error.message : reason(error)}\n`);
      status = 1;
      if (batch) return 1;
    }
  }
};
