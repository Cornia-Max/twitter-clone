import { clock } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { reason, SIGNALS, signalNumber } from '../host/errors';
import { Job } from '../host/job';
import { Fatal, options } from '../host/proc';
import { Capture, TextReader, toBytes } from '../host/streams';
import { strftime } from '../lang/printf';
import { decodeKeys, press } from '../tty/keys';
import { clip, padEnd, stripAnsi } from '../tty/width';
import { parseDate } from './files';
import { allHelp, helpFor, helpText } from './help';
import { toBase64 } from './text';
import { elapsed, human, stamp } from './util';
import type { ProcessEntry } from '../host/host';
import type { Proc, Program } from '../host/proc';

/* ----------------------------------------------------- identity ---------------------------------------------------- */

export const whoami: Program = (p) => p.line(p.user);

export const id: Program = (p) => {
  const { opts } = options(p, 'ugnG', { user: 'u', group: 'g', name: 'n', groups: 'G' });
  const { uid, user } = p;
  if (opts.u || opts.g || opts.G) return p.line(opts.n ? user : String(uid));
  const extra =
    uid === 0
      ? ''
      : p.host.kind === 'owned'
        ? ',4(adm),24(cdrom),27(sudo),30(dip),44(video),46(plugdev),992(render)'
        : p.host.kind === 'phone'
          ? ',3003(inet),9997(everybody),20287(u0_a287_cache),50287(all_a287)'
          : '';
  p.line(`uid=${uid}(${user}) gid=${uid}(${user}) groups=${uid}(${user})${extra}`);
};
export const groups: Program = (p) =>
  p.line(p.uid && p.host.kind === 'owned' ? `${p.user} adm cdrom sudo dip video plugdev render` : p.user);

export const hostname: Program = (p) => {
  const { opts, rest } = options(p, 'fiIsd', {
    fqdn: 'f',
    'all-ip-addresses': 'I',
    'ip-address': 'i',
    short: 's'
  });
  if (rest.length) throw new Fatal('you must be root to change the host name');
  p.line(opts.I || opts.i ? `${privateIp(p)}${opts.I ? ' ' : ''}` : p.host.name);
};
export const privateIp = (p: Proc): string =>
  p.host.kind === 'owned'
    ? `10.0.${hash(p.host.key) % 32}.${10 + (hash(`${p.host.key}ip`) % 200)}`
    : p.host.kind === 'phone'
      ? '192.168.1.24'
      : `172.${18 + (hash(p.host.key) % 6)}.0.2`;

export const uname: Program = (p) => {
  const { opts } = options(p, 'asnrvmpio', {
    all: 'a',
    'kernel-name': 's',
    nodename: 'n',
    'kernel-release': 'r',
    'kernel-version': 'v',
    machine: 'm',
    processor: 'p',
    'hardware-platform': 'i',
    'operating-system': 'o'
  });
  const phone = p.host.kind === 'phone';
  const arch = phone ? 'aarch64' : 'x86_64';
  const fields: Record<string, string> = {
    s: 'Linux',
    n: p.host.name,
    r: p.host.kernel,
    v: phone
      ? '#1 SMP PREEMPT Tue Oct 14 08:12:51 UTC 2026'
      : '#79-Ubuntu SMP PREEMPT_DYNAMIC Tue Aug 12 14:42:46 UTC 2026',
    m: arch,
    p: arch,
    i: arch,
    o: phone ? 'Android' : 'GNU/Linux'
  };
  const keys = opts.a ? (phone ? 'snrvmo' : 'snrvmpio') : Object.keys(opts).join('') || 's';
  p.line(
    [...'snrvmpio']
      .filter((k) => keys.includes(k))
      .map((k) => fields[k])
      .join(' ')
  );
};
export const arch: Program = (p) => p.line(p.host.kind === 'phone' ? 'aarch64' : 'x86_64');
export const nproc: Program = (p) => p.line(String(p.host.vcpus));

const phrase = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return `${days ? `${days} day${days > 1 ? 's' : ''}, ` : ''}${hours ? `${hours}:${String(rest).padStart(2, '0')}` : `${rest} min`}`.replace(
    /^(\d+ days?, )?(\d):/,
    '$1 $2:'
  );
};
const uptimeLine = (p: Proc): string => {
  const users =
    new Set(
      p.host
        .processList()
        .filter((e) => e.tty !== '?')
        .map((e) => e.tty)
    ).size || 1;
  return `${stamp(p.host, '%H:%M:%S', clock.now())} up ${phrase(p.host.uptimeMs())},  ${users} user${users > 1 ? 's' : ''},  load average: ${p.host
    .loadAverage()
    .map((n) => n.toFixed(2))
    .join(', ')}`;
};
export const uptime: Program = (p) => {
  const { opts } = options(p, 'ps', { pretty: 'p', since: 's' });
  if (opts.s) return p.line(stamp(p.host, '%Y-%m-%d %H:%M:%S', p.host.bootedAt));
  if (opts.p) {
    const minutes = Math.floor(p.host.uptimeMs() / 60_000);
    const parts = [
      [Math.floor(minutes / 10080), 'week'],
      [Math.floor((minutes % 10080) / 1440), 'day'],
      [Math.floor((minutes % 1440) / 60), 'hour'],
      [minutes % 60, 'minute']
    ] as const;
    return p.line(
      `up ${
        parts
          .filter(([n]) => n)
          .map(([n, u]) => `${n} ${u}${n > 1 ? 's' : ''}`)
          .join(', ') || '0 minutes'
      }`
    );
  }
  p.line(` ${uptimeLine(p)}`);
};
export const w: Program = (p) => {
  p.line(` ${uptimeLine(p)}`);
  p.line('USER     TTY      FROM             LOGIN@   IDLE   JCPU   PCPU WHAT');
  for (const e of p.host.processList().filter((e) => /^pts/.test(e.tty) && /^-?bash/.test(e.command)))
    p.line(
      `${e.user.padEnd(8)} ${e.tty.padEnd(8)} ${privateIp(p).replace(/\d+$/, '1').padEnd(16)} ${stamp(p.host, '%H:%M', e.startedAt)}    0.00s  0.02s  0.00s w`
    );
};
export const who: Program = (p) => {
  for (const e of p.host.processList().filter((e) => /^pts/.test(e.tty) && /^-?bash/.test(e.command)))
    p.line(`${e.user.padEnd(8)} ${e.tty.padEnd(12)} ${stamp(p.host, '%Y-%m-%d %H:%M', e.startedAt)}`);
};
export const ttyName: Program = (p) => {
  if (!p.stdin.isTty) {
    p.line('not a tty');
    return 1;
  }
  p.line(`/dev/${p.tty?.name ?? 'pts/0'}`);
  return 0;
};

/* ------------------------------------------------------- time ------------------------------------------------------ */

export const date: Program = (p) => {
  const { opts, rest } = options(
    p,
    'd:r:uRI',
    {
      'date:': 'd',
      'reference:': 'r',
      utc: 'u',
      universal: 'u',
      'rfc-email': 'R',
      'iso-8601?': 'I',
      'rfc-3339:': 'rfc'
    },
    { args: p.args.flatMap((a) => (/^-I.+/.test(a) ? [`--iso-8601=${a.slice(2)}`] : [a])) }
  );
  const zone = opts.u
    ? { offsetMinutes: 0, name: 'UTC' }
    : p.env.TZ === 'UTC'
      ? { offsetMinutes: 0, name: 'UTC' }
      : p.host.zone;
  let at = clock.now();
  if (typeof opts.d === 'string') {
    const parsed = parseDate(opts.d, at);
    if (parsed === null) throw new Fatal(`invalid date '${opts.d}'`);
    at = parsed;
  }
  const print = (when: number): void => {
    let format = rest[0]?.startsWith('+') ? rest[0].slice(1) : '%a %b %e %H:%M:%S %Z %Y';
    if (opts.R) format = '%a, %d %b %Y %H:%M:%S %z';
    if (opts.I)
      format =
        opts.I === true || opts.I === 'date'
          ? '%Y-%m-%d'
          : opts.I.startsWith('s')
            ? '%Y-%m-%dT%H:%M:%S%:z'
            : opts.I.startsWith('m')
              ? '%Y-%m-%dT%H:%M%:z'
              : '%Y-%m-%dT%H%:z';
    if (opts.rfc)
      format =
        opts.rfc === 'date'
          ? '%Y-%m-%d'
          : opts.rfc === 'ns'
            ? '%Y-%m-%d %H:%M:%S.%N%:z'
            : '%Y-%m-%d %H:%M:%S%:z';
    p.line(strftime(format, new Date(when), zone));
  };
  if (rest[0] && !rest[0].startsWith('+'))
    throw new Fatal(p.uid ? 'cannot set date: Operation not permitted' : `invalid date '${rest[0]}'`);
  if (typeof opts.r === 'string') return p.statOf(opts.r).then((s) => print(s.mtime));
  print(at);
};

export const cal: Program = (p) => {
  const now = new Date(clock.now() + p.host.zone.offsetMinutes * 60_000);
  const [a, b] = p.args.map(Number);
  const year = b || (a > 31 ? a : now.getUTCFullYear());
  const month = b || (a && a <= 12) ? a - 1 : now.getUTCMonth();
  const title = strftime('%B %Y', new Date(Date.UTC(year, month, 1)));
  p.line(`${' '.repeat(Math.max(0, Math.floor((20 - title.length) / 2)))}${title}`);
  p.line('Su Mo Tu We Th Fr Sa');
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  let row = '   '.repeat(first);
  for (let d = 1; d <= days; d++) {
    const today = year === now.getUTCFullYear() && month === now.getUTCMonth() && d === now.getUTCDate();
    const cell = String(d).padStart(2);
    row += `${today && p.isTty ? `\x1b[7m${cell}\x1b[0m` : cell} `;
    if ((first + d) % 7 === 0 || d === days) {
      p.line(row.trimEnd());
      row = '';
    }
  }
};

export const duration = (text: string): number | null => {
  const match = /^(\d*\.?\d+)([smhd]?)$/.exec(text);
  return match
    ? Number(match[1]) * { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[match[2] as ''] * 1000
    : text === 'infinity'
      ? 2 ** 31 - 1
      : null;
};
export const sleep: Program = async (p) => {
  if (!p.args.length)
    throw new Fatal("sleep: missing operand\nTry 'sleep --help' for more information.", 1, false);
  let ms = 0;
  for (const arg of p.args) {
    const part = duration(arg);
    if (part === null)
      throw new Fatal(
        `sleep: invalid time interval '${arg}'\nTry 'sleep --help' for more information.`,
        1,
        false
      );
    ms += part;
  }
  await p.sleep(Math.min(ms, 2 ** 31 - 1));
};

/** Runs a command as a job of its own inside the caller's, so it can be killed alone. */
async function supervised(
  p: Proc,
  argv: string[],
  limit: number | null,
  signal: number
): Promise<{ status: number; expired: boolean }> {
  const inner = new Job(argv.join(' '), p.job);
  let expired = false;
  const timer =
    limit === null
      ? undefined
      : setTimeout(() => {
          expired = true;
          inner.kill(signal);
        }, limit);
  try {
    const status = await p.shell.supervise(inner, () =>
      p.shell.execute(argv, { stdin: p.stdin, stdout: p.stdout, stderr: p.stderr }, inner, { env: p.env })
    );
    p.job.check();
    return { status, expired };
  } finally {
    clearTimeout(timer);
  }
}
export const timeout: Program = async (p) => {
  const { opts, rest } = options(
    p,
    's:k:v',
    { 'signal:': 's', 'kill-after:': 'k', 'preserve-status': 'keep', foreground: 'f', verbose: 'v' },
    { stopAtFirst: true, status: 125 }
  );
  const [limit, ...command] = rest;
  if (!command.length)
    throw new Fatal("timeout: missing operand\nTry 'timeout --help' for more information.", 125, false);
  const ms = duration(limit);
  if (ms === null) throw new Fatal(`invalid time interval '${limit}'`, 125);
  const { status, expired } = await supervised(
    p,
    command,
    ms || null,
    signalNumber(String(opts.s ?? 'TERM')) ?? SIGNALS.TERM
  );
  return expired && !opts.keep ? 124 : status;
};
export const nohup: Program = async (p) => {
  if (!p.args.length)
    throw new Fatal("nohup: missing operand\nTry 'nohup --help' for more information.", 125, false);
  p.job.ignoresHangup = true;
  if (!p.stdout.isTty) {
    if (p.stdin.isTty) p.err('nohup: ignoring input\n');
    return p.exec(p.args, { stdin: new TextReader('') });
  }
  p.err("nohup: ignoring input and appending output to 'nohup.out'\n");
  const file = await p.shell.openFile(p.path('nohup.out'), true);
  try {
    return await p.exec(p.args, { stdin: new TextReader(''), stdout: file, stderr: file });
  } finally {
    await file.close();
  }
};

export const watch: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'n:dtcex',
    { 'interval:': 'n', differences: 'd', 'no-title': 't', color: 'c', exec: 'x' },
    { stopAtFirst: true }
  );
  if (!rest.length) throw new Fatal('Usage:\n watch [options] command', 1, false);
  const seconds = Math.max(0.1, Number(opts.n ?? 2) || 2);
  const command = rest.join(' ');
  if (!p.tty || !p.isTty) throw new Fatal('standard output is not a terminal');
  const { tty } = p;
  let before: string[] = [];
  tty.write('\x1b[?1049h\x1b[?25l');
  try {
    for (;;) {
      const capture = new Capture();
      await p.exec(opts.x ? rest : ['sh', '-c', command], {
        stdout: capture,
        stderr: capture,
        stdin: new TextReader('')
      });
      const lines = capture.text
        .replace(/\n$/, '')
        .split('\n')
        .map((l) => (opts.c ? l : stripAnsi(l)));
      let out = '\x1b[H';
      if (!opts.t) {
        const left = `Every ${seconds.toFixed(1)}s: ${command}`;
        const right = `${p.host.name}: ${stamp(p.host, '%a %b %e %H:%M:%S %Y', clock.now())}`;
        const room = tty.cols - right.length - 1;
        out += `${room > 8 ? `${padEnd(clip(left, room), room)} ${right}` : clip(left, tty.cols)}\x1b[K\r\n\x1b[K\r\n`;
      }
      const height = tty.rows - (opts.t ? 0 : 2);
      const shown = lines.slice(0, height).map((l) => clip(l, tty.cols));
      out += shown
        .map(
          (line, i) =>
            `${opts.d && before[i] !== undefined && before[i] !== line ? [...line].map((c, k) => (before[i][k] === c ? c : `\x1b[7m${c}\x1b[27m`)).join('') : line}\x1b[K`
        )
        .join('\r\n');
      tty.write(`${out}\x1b[J`);
      before = shown;
      await p.sleep(seconds * 1000);
    }
  } finally {
    tty.write('\x1b[?25h\x1b[?1049l');
  }
};

/* ------------------------------------------------------ processes -------------------------------------------------- */

const cpuTime = (e: ProcessEntry): number => ((clock.now() - e.startedAt) / 1000) * (e.cpu / 100);
const shortName = (e: ProcessEntry): string => {
  const first = e.command.split(' ')[0];
  return /:$/.test(first) ? first.slice(0, -1) : (first.split('/').pop() ?? first).replace(/^-/, '');
};
const startText = (p: Proc, at: number): string =>
  stamp(p.host, clock.now() - at < 864e5 ? '%H:%M' : '%b%d', at);

export const ps: Program = (p) => {
  const args = [...p.args];
  const letters = args
    .filter((a) => /^-?[a-zA-Z]+$/.test(a) && !a.startsWith('--'))
    .join('')
    .replace(/-/g, '');
  const valueOf = (flag: string): string | undefined => {
    const at = args.indexOf(flag);
    return at < 0
      ? args
          .find((a) => a.startsWith(`--${{ '-p': 'pid', '-o': 'format', '-u': 'user' }[flag]}=`))
          ?.split('=')[1]
      : args[at + 1];
  };
  const sorted = args.find((a) => a.startsWith('--sort'))?.split('=')[1];
  const bsd = args[0] !== undefined && !args[0].startsWith('-');
  let list = p.host.processList();
  const pids = valueOf('-p');
  const user = bsd ? undefined : valueOf('-u');
  if (pids) list = list.filter((e) => pids.split(',').includes(String(e.pid)));
  else if (user) list = list.filter((e) => e.user === user);
  else if (!(bsd ? letters.includes('x') || letters.includes('a') : /[eA]/.test(letters)))
    list = list.filter((e) => e.tty === (p.tty?.name ?? '?') && !e.system);
  const memTotal = p.host.ramGb * 1024;
  if (sorted) {
    const key = sorted.replace(/^[-+]/, '');
    const value = (e: ProcessEntry): number =>
      /cpu/.test(key) ? e.cpu : /mem|rss/.test(key) ? e.memoryMb : e.pid;
    list.sort((a, b) => (sorted.startsWith('-') ? value(b) - value(a) : value(a) - value(b)));
  }
  const minutes = (e: ProcessEntry): string =>
    `${Math.floor(cpuTime(e) / 60)}:${String(Math.floor(cpuTime(e) % 60)).padStart(2, '0')}`;
  const long = (e: ProcessEntry): string =>
    [cpuTime(e) / 3600, (cpuTime(e) / 60) % 60, cpuTime(e) % 60]
      .map((n) => String(Math.floor(n)).padStart(2, '0'))
      .join(':');
  const cut = (line: string): string => (p.isTty && !/w/.test(letters) ? clip(line, p.cols) : line);
  const format = valueOf('-o') ?? (letters.includes('o') ? args.at(-1) : undefined);
  if (format) {
    const columns: Record<string, [string, (e: ProcessEntry) => string, boolean?]> = {
      pid: ['PID', (e) => String(e.pid), true],
      ppid: ['PPID', (e) => String(e.pid === 1 ? 0 : 1), true],
      user: ['USER', (e) => e.user],
      '%cpu': ['%CPU', (e) => e.cpu.toFixed(1), true],
      '%mem': ['%MEM', (e) => ((e.memoryMb / memTotal) * 100).toFixed(1), true],
      rss: ['RSS', (e) => String(Math.round(e.memoryMb * 1024)), true],
      stat: ['STAT', (e) => e.state],
      tty: ['TT', (e) => e.tty],
      etime: ['ELAPSED', (e) => elapsed((clock.now() - e.startedAt) / 1000), true],
      time: ['TIME', long, true],
      start: ['START', (e) => startText(p, e.startedAt)],
      cmd: ['CMD', (e) => e.command],
      comm: ['COMMAND', shortName]
    };
    const alias: Record<string, string> = {
      pcpu: '%cpu',
      pmem: '%mem',
      args: 'cmd',
      command: 'cmd',
      tt: 'tty',
      s: 'stat',
      lstart: 'start'
    };
    const picked = format.split(',').map((spec) => {
      const [name, title] = spec.split('=');
      const column = columns[alias[name] ?? name];
      if (!column) throw new Fatal(`error: unknown user-defined format specifier "${name}"`);
      return { title: spec.includes('=') ? title : column[0], cell: column[1], right: column[2] };
    });
    const rows = list.map((e) => picked.map((c) => c.cell(e)));
    const widths = picked.map((c, i) => Math.max(c.title.length, ...rows.map((r) => r[i].length)));
    const show = (cells: string[]): string =>
      cells
        .map((c, i) =>
          i === cells.length - 1 && !picked[i].right
            ? c
            : picked[i].right
              ? c.padStart(widths[i])
              : c.padEnd(widths[i])
        )
        .join(' ');
    if (picked.some((c) => c.title)) p.line(show(picked.map((c) => c.title)));
    for (const row of rows) p.line(cut(show(row)));
    return;
  }
  if (bsd && letters.includes('u')) {
    p.line('USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND');
    for (const e of list)
      p.line(
        cut(
          `${e.user.slice(0, 8).padEnd(8)} ${String(e.pid).padStart(7)} ${(e.cpu >= 100 ? e.cpu.toFixed(0) : e.cpu.toFixed(1)).padStart(4)} ${((e.memoryMb / memTotal) * 100).toFixed(1).padStart(4)} ${String(Math.round(e.memoryMb * 1024 * 3.1)).padStart(6)} ${String(Math.round(e.memoryMb * 1024)).padStart(5)} ${e.tty.padEnd(8)} ${e.state.padEnd(4)} ${startText(p, e.startedAt)} ${minutes(e).padStart(6)} ${e.command}`
        )
      );
    return;
  }
  if (letters.includes('f')) {
    p.line('UID          PID    PPID  C STIME TTY          TIME CMD');
    for (const e of list)
      p.line(
        cut(
          `${e.user.slice(0, 8).padEnd(8)} ${String(e.pid).padStart(7)} ${String(e.pid === 1 ? 0 : 1).padStart(7)} ${String(Math.round(Math.min(99, e.cpu))).padStart(2)} ${startText(p, e.startedAt)} ${e.tty.padEnd(8)} ${long(e)} ${e.command}`
        )
      );
    return;
  }
  p.line('    PID TTY          TIME CMD');
  for (const e of list) p.line(`${String(e.pid).padStart(7)} ${e.tty.padEnd(8)} ${long(e)} ${shortName(e)}`);
};

const matching = (p: Proc, pattern: string, full: boolean, exact = false): ProcessEntry[] => {
  const regex = new RegExp(exact ? `^(?:${pattern})$` : pattern);
  return p.host.processList().filter((e) => e.job !== p.job && regex.test(full ? e.command : shortName(e)));
};
export const pgrep: Program = (p) => {
  const { opts, rest } = options(p, 'flaxu:cn', {
    full: 'f',
    'list-name': 'l',
    'list-full': 'a',
    exact: 'x',
    count: 'c'
  });
  if (!rest.length) throw new Fatal('no matching criteria specified', 2);
  const found = matching(p, rest[0], !!opts.f, !!opts.x);
  if (opts.c) p.line(String(found.length));
  else
    for (const e of found)
      p.line(opts.a ? `${e.pid} ${e.command}` : opts.l ? `${e.pid} ${shortName(e)}` : String(e.pid));
  return found.length ? 0 : 1;
};
const killAll =
  (style: 'pkill' | 'killall'): Program =>
  (p) => {
    let signal = SIGNALS.TERM;
    const args = p.args.filter((a) => {
      const n = /^-([A-Z0-9]+)$/.test(a) ? signalNumber(a.slice(1)) : null;
      if (n !== null) signal = n;
      return n === null;
    });
    const { opts, rest } = options(
      p,
      'fxqeiu:s:',
      { full: 'f', exact: 'x', quiet: 'q', 'signal:': 's' },
      { args }
    );
    if (typeof opts.s === 'string') signal = signalNumber(opts.s) ?? signal;
    if (!rest.length)
      throw new Fatal(
        style === 'pkill' ? 'no matching criteria specified' : 'Usage: killall [OPTION]... [--] NAME...',
        2,
        style === 'pkill'
      );
    let any = false;
    for (const name of rest) {
      const found = matching(p, name, !!opts.f, style === 'killall' || !!opts.x);
      if (!found.length && style === 'killall' && !opts.q) p.err(`${name}: no process found\n`);
      for (const e of found) {
        const problem = p.host.signal(e.pid, signal);
        if (problem)
          p.err(
            `${p.name}: ${style === 'pkill' ? `killing pid ${e.pid} failed` : `${name}(${e.pid})`}: ${problem}\n`
          );
        else any = true;
      }
    }
    return any ? 0 : 1;
  };
export const pkill = killAll('pkill');
export const killall = killAll('killall');
export const pidof: Program = (p) => {
  const found = p.args.flatMap((n) => matching(p, n, false, true));
  if (found.length)
    p.line(
      found
        .map((e) => e.pid)
        .reverse()
        .join(' ')
    );
  return found.length ? 0 : 1;
};

export const free: Program = async (p) => {
  const { opts } = options(p, 'bkmghs:c:tw', {
    bytes: 'b',
    kibi: 'k',
    mebi: 'm',
    gibi: 'g',
    human: 'h',
    'seconds:': 's',
    'count:': 'c',
    total: 't',
    wide: 'w'
  });
  const unit = (mib: number): string => {
    if (opts.h)
      return human(mib * 1048576)
        .replace(/([KMGTP])$/, '$1i')
        .replace(/^0$/, '0B');
    return String(Math.floor(opts.b ? mib * 1048576 : opts.m ? mib : opts.g ? mib / 1024 : mib * 1024));
  };
  for (let i = 1; ; i++) {
    const m = p.host.memory();
    const swap = p.host.kind === 'owned' ? 8192 : p.host.kind === 'phone' ? 6144 : 0;
    const row = (label: string, cells: number[]): void =>
      p.line(`${label.padEnd(8)}${cells.map((c) => unit(c).padStart(12)).join('')}`);
    p.line(
      `        ${['total', 'used', 'free', 'shared', 'buff/cache', 'available'].map((h) => h.padStart(12)).join('')}`
    );
    row('Mem:', [m.total, m.used, m.total - m.used - m.cache, m.shared, m.cache, m.total - m.used]);
    row('Swap:', [swap, 0, swap]);
    if (!opts.s || (opts.c && i >= Number(opts.c))) return;
    p.line();
    await p.sleep(Number(opts.s) * 1000);
  }
};
export const vmstat: Program = async (p) => {
  const [every, count] = p.args.map(Number);
  p.line('procs -----------memory---------- ---swap-- -----io---- -system-- -------cpu-------');
  p.line(' r  b   swpd   free   buff  cache   si   so    bi    bo   in   cs us sy id wa st gu');
  for (let i = 1; ; i++) {
    const m = p.host.memory();
    const busy = Math.min(99, Math.round((p.host.loadAverage()[0] / p.host.vcpus) * 100));
    p.line(
      ` ${Math.round(p.host.loadAverage()[0])}  0      0 ${String((m.total - m.used - m.cache) * 1024).padStart(6)} ${String(Math.round(m.cache * 41)).padStart(6)} ${String(m.cache * 983).padStart(6)}    0    0     2    ${String(18 + (clock.now() % 37)).padStart(2)}  ${300 + (clock.now() % 211)}  ${600 + (clock.now() % 413)} ${String(busy).padStart(2)}  1 ${99 - busy}  0  0  0`
    );
    if (!every || (count && i >= count)) return;
    await p.sleep(every * 1000);
  }
};

/** Process rows ordered by CPU with a little life in the numbers. */
function live(p: Proc): { entry: ProcessEntry; cpu: number }[] {
  const slot = Math.floor(clock.now() / 1500);
  return p.host.processList().map((entry) => ({
    entry,
    cpu: entry.cpu
      ? Math.max(0, entry.cpu * rng(`top:${entry.pid}:${slot}`).float(0.93, 1.06))
      : entry.job && entry.command.startsWith('top')
        ? 0.3
        : 0
  }));
}

function topScreen(
  p: Proc,
  cols: number,
  rows: number,
  batch: boolean,
  order: 'cpu' | 'mem' | 'pid',
  showCommand: boolean
): string[] {
  const list = live(p);
  list.sort((a, b) =>
    order === 'cpu'
      ? b.cpu - a.cpu || a.entry.pid - b.entry.pid
      : order === 'mem'
        ? b.entry.memoryMb - a.entry.memoryMb
        : b.entry.pid - a.entry.pid
  );
  const running = list.filter((x) => /^R/.test(x.entry.state)).length || 1;
  const user = Math.min(99.5, list.reduce((s, x) => s + x.cpu, 0) / p.host.vcpus || 0);
  const m = p.host.memory();
  const mib = (n: number): string => n.toFixed(1).padStart(8);
  const bold = (text: string): string => (batch ? text : text.replace(/([\d.]+)/g, '\x1b[1m$1\x1b[0m'));
  const lines = [
    `top - ${uptimeLine(p)}`,
    bold(
      `Tasks: ${String(list.length).padStart(3)} total,   ${running} running, ${String(list.length - running).padStart(3)} sleeping,   0 stopped,   0 zombie`
    ),
    bold(
      `%Cpu(s): ${user.toFixed(1).padStart(4)} us, ${(user * 0.06 + 0.1).toFixed(1).padStart(4)} sy,  0.0 ni, ${Math.max(
        0,
        99.8 - user * 1.06
      )
        .toFixed(1)
        .padStart(4)} id,  0.0 wa,  0.0 hi,  0.1 si,  0.0 st`
    ),
    bold(
      `MiB Mem : ${mib(m.total)} total, ${mib(m.total - m.used - m.cache)} free, ${mib(m.used)} used, ${mib(m.cache)} buff/cache`
    ),
    bold(
      `MiB Swap: ${mib(p.host.kind === 'owned' ? 8192 : 0)} total, ${mib(p.host.kind === 'owned' ? 8192 : 0)} free, ${mib(0)} used. ${mib(m.total - m.used)} avail Mem`
    ),
    ''
  ];
  const head = '    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND';
  lines.push(batch ? head : `\x1b[7m${padEnd(clip(head, cols), cols)}\x1b[0m`);
  const size = (mb: number): string =>
    mb * 1024 < 1e6
      ? String(Math.round(mb * 1024))
      : mb < 10240
        ? `${(mb / 1024).toFixed(1)}g`
        : `${(mb / 1024).toFixed(1)}g`;
  for (const { entry, cpu } of list.slice(0, batch ? undefined : Math.max(0, rows - lines.length))) {
    const t = cpuTime(entry);
    const row = `${String(entry.pid).padStart(7)} ${entry.user.slice(0, 8).padEnd(8)}  20   0 ${size(entry.memoryMb * 3.1).padStart(7)} ${size(entry.memoryMb).padStart(6)} ${size(entry.memoryMb * 0.35).padStart(6)} ${entry.state[0]} ${cpu.toFixed(1).padStart(5)} ${((entry.memoryMb / m.total) * 100).toFixed(1).padStart(5)} ${`${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`.padStart(9)} ${showCommand ? entry.command : shortName(entry)}`;
    lines.push(/^R/.test(entry.state) && !batch ? `\x1b[1m${clip(row, cols)}\x1b[0m` : clip(row, cols));
  }
  return lines;
}

export const top: Program = async (p) => {
  const { opts } = options(p, 'bn:d:p:u:cHi', {});
  const delay = Number(opts.d ?? 3) * 1000;
  if (opts.b || !p.tty || !p.isTty) {
    for (let i = 0; i < Number(opts.n ?? (opts.b ? Infinity : 1)); i++) {
      if (i) {
        await p.sleep(delay);
        p.line();
      }
      for (const line of topScreen(p, 512, 0, true, 'cpu', !!opts.c)) p.line(line);
    }
    return;
  }
  const { tty } = p;
  const input = tty.raw(p.job);
  let order: 'cpu' | 'mem' | 'pid' = 'cpu';
  let command = !!opts.c;
  tty.write('\x1b[?25l\x1b[H\x1b[2J');
  const stop = tty.onResize(() => input.poke());
  try {
    for (let i = 0; i < Number(opts.n ?? Infinity); i++) {
      tty.write(
        `\x1b[H${topScreen(p, tty.cols, tty.rows - 1, false, order, command)
          .map((l) => `${clip(l, tty.cols)}\x1b[K`)
          .join('\r\n')}\x1b[J`
      );
      for (const name of decodeKeys((await input.read(delay)) ?? 'q').map(press)) {
        if (name === 'q' || name === '^c') return;
        if (name === 'M') order = 'mem';
        if (name === 'P') order = 'cpu';
        if (name === 'N') order = 'pid';
        if (name === 'c') command = !command;
        if (name === 'k') {
          tty.write(`\x1b[6;1H\x1b[KPID to signal/kill [default pid = ${live(p)[0]?.entry.pid}] `);
          input.close();
          const pid = Number((await tty.readLine(p.job))?.trim());
          if (pid) p.host.signal(pid, SIGNALS.TERM);
          return top(p);
        }
      }
    }
  } finally {
    stop();
    input.close();
    tty.write(`\x1b[?25h\x1b[${tty.rows};1H\r\n`);
  }
};

const bar = (width: number, share: number, label: string, color: string): string => {
  const inner = Math.max(4, width - 2);
  const filled = Math.round(inner * Math.min(1, share));
  const cells = [...`${'|'.repeat(filled)}${' '.repeat(inner - filled)}`];
  const at = inner - label.length;
  let out = '';
  for (let i = 0; i < inner; i++) {
    if (i >= at) out += `\x1b[90m${i < filled ? '\x1b[0m' : ''}${label[i - at]}\x1b[0m`;
    else out += cells[i] === '|' ? `\x1b[${color}m|\x1b[0m` : ' ';
  }
  return `\x1b[1m[\x1b[0m${out}\x1b[1m]\x1b[0m`;
};

export const htop: Program = async (p) => {
  const { tty } = p;
  if (!tty || !p.isTty) throw new Fatal('Error opening terminal: unknown.', 1, false);
  const input = tty.raw(p.job);
  let selected = 0;
  let offset = 0;
  let order: 'cpu' | 'mem' | 'pid' | 'time' = 'cpu';
  let filter = '';
  let typing = false;
  const stop = tty.onResize(() => input.poke());
  tty.write('\x1b[?1049h\x1b[?25l');
  try {
    for (;;) {
      const { cols, rows } = tty;
      const all = live(p).filter(
        (x) => !filter || x.entry.command.toLowerCase().includes(filter.toLowerCase())
      );
      all.sort((a, b) =>
        order === 'cpu'
          ? b.cpu - a.cpu || b.entry.memoryMb - a.entry.memoryMb
          : order === 'mem'
            ? b.entry.memoryMb - a.entry.memoryMb
            : order === 'time'
              ? cpuTime(b.entry) - cpuTime(a.entry)
              : a.entry.pid - b.entry.pid
      );
      selected = Math.max(0, Math.min(all.length - 1, selected));
      const m = p.host.memory();
      const lines: string[] = [];
      const slot = Math.floor(clock.now() / 1500);
      const total = all.reduce((s, x) => s + x.cpu, 0) / p.host.vcpus / 100;
      // As many cores as fit; the rest are folded into one average bar, as htop's "CPU average" meter does.
      const perRow = cols >= 100 ? 4 : 2;
      const cores = p.host.vcpus <= perRow * 4 ? p.host.vcpus : 0;
      const cell = Math.floor(cols / (cores ? perRow : 1));
      if (cores)
        for (let r = 0; r < Math.ceil(cores / perRow); r++)
          lines.push(
            Array.from({ length: perRow }, (_, c) => c * Math.ceil(cores / perRow) + r)
              .filter((i) => i < cores)
              .map((i) => {
                const share = Math.min(
                  1,
                  Math.max(
                    0,
                    total * rng(`core:${i}:${slot}`).float(0.7, 1.3) + rng(`idle:${i}:${slot}`).float(0, 0.02)
                  )
                );
                return `\x1b[36m${String(i).padStart(3)}\x1b[0m${bar(cell - 4, share, `${(share * 100).toFixed(1)}%`, '32')} `;
              })
              .join('')
          );
      else lines.push(`\x1b[36mAvg\x1b[0m${bar(cell - 4, total, `${(total * 100).toFixed(1)}%`, '32')}`);
      const half = Math.max(24, Math.floor(cols / 2));
      const running = all.filter((x) => /^R/.test(x.entry.state)).length;
      const tasks = `\x1b[36mTasks: \x1b[1m${all.length}\x1b[0m\x1b[36m, \x1b[1;32m${all.length * 3}\x1b[0m\x1b[36m thr; \x1b[1;32m${running || 1}\x1b[0m\x1b[36m running\x1b[0m`;
      const averages = `\x1b[36mLoad average: \x1b[1;37m${p.host
        .loadAverage()
        .map((n) => n.toFixed(2))
        .join(' ')}\x1b[0m`;
      const memory = `\x1b[36mMem\x1b[0m${bar(half - 4, m.used / m.total, `${human(m.used * 1048576)}/${human(m.total * 1048576)}`, '32')} `;
      const swap = `\x1b[36mSwp\x1b[0m${bar(half - 4, 0, p.host.kind === 'owned' ? '0K/8.00G' : '0K/0K', '31')} `;
      const up = `\x1b[36mUptime: \x1b[1m${phrase(p.host.uptimeMs()).trim()}\x1b[0m`;
      if (cols >= 80) lines.push(memory + tasks, swap + averages, `${' '.repeat(half)}${up}`);
      else lines.push(memory, swap, tasks, averages, up);
      const mark = (name: typeof order, text: string): string =>
        order === name ? `\x1b[30;46m${text}\x1b[30;42m` : text;
      const heading = `    PID USER       PRI  NI  VIRT   RES S  ${mark('cpu', 'CPU%')}  ${mark('mem', 'MEM%')}  ${mark('time', ' TIME+')}  Command`;
      lines.push(`\x1b[30;42m${padEnd(clip(heading, cols), cols)}\x1b[0m`);
      const room = Math.max(1, rows - lines.length - 1);
      if (selected < offset) offset = selected;
      if (selected >= offset + room) offset = selected - room + 1;
      for (const [i, { entry, cpu }] of all.slice(offset, offset + room).entries()) {
        const t = cpuTime(entry);
        const plain = `${String(entry.pid).padStart(7)} ${entry.user.slice(0, 10).padEnd(10)}  20   0 ${human(entry.memoryMb * 3.1 * 1048576).padStart(5)} ${human(entry.memoryMb * 1048576).padStart(5)} ${entry.state[0]} ${cpu.toFixed(1).padStart(5)} ${((entry.memoryMb / m.total) * 100).toFixed(1).padStart(5)} ${`${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`.padStart(8)}  `;
        const row = clip(plain + entry.command, cols);
        if (offset + i === selected) lines.push(`\x1b[30;46m${padEnd(row, cols)}\x1b[0m`);
        else {
          const [exe, ...args] = entry.command.split(' ');
          const slash = exe.lastIndexOf('/') + 1;
          lines.push(
            clip(
              `${/^R/.test(entry.state) ? plain.replace(/ R /, ' \x1b[32mR\x1b[0m ') : plain}${exe.slice(0, slash)}\x1b[1;36m${exe.slice(slash)}\x1b[0m ${args.join(' ')}`,
              cols
            )
          );
        }
      }
      while (lines.length < rows - 1) lines.push('');
      const keysBar = [
        ['F1', 'Help  '],
        ['F3', 'Search'],
        ['F4', 'Filter'],
        ['F6', 'SortBy'],
        ['F9', 'Kill  '],
        ['F10', 'Quit  ']
      ];
      lines.push(
        typing
          ? `\x1b[30;46m${padEnd(clip(`Filter: ${filter}`, cols), cols)}\x1b[0m`
          : clip(keysBar.map(([k, v]) => `${k}\x1b[30;46m${v}\x1b[0m`).join(''), cols)
      );
      tty.write(
        `\x1b[H${lines
          .slice(0, rows)
          .map((l) => `${l}\x1b[K`)
          .join('\r\n')}`
      );
      const data = await input.read(1500);
      if (data === null) return;
      for (const key of decodeKeys(data)) {
        const name = press(key);
        if (name === '^c') return;
        if (typing) {
          if (name === 'enter') typing = false;
          else if (name === 'escape') {
            typing = false;
            filter = '';
          } else if (name === 'backspace') filter = filter.slice(0, -1);
          else if (key.name === 'char' && !key.ctrl) filter += key.ch;
          continue;
        }
        if (name === 'q' || name === 'f10' || name === 'escape') return;
        if (name === 'down' || name === 'j') selected++;
        if (name === 'up' || name === 'k') selected--;
        if (name === 'pagedown') selected += room;
        if (name === 'pageup') selected -= room;
        if (name === 'home') selected = 0;
        if (name === 'end') selected = all.length - 1;
        if (name === 'P') order = 'cpu';
        if (name === 'M') order = 'mem';
        if (name === 'T') order = 'time';
        if (name === 'N') order = 'pid';
        if (name === 'f6' || name === '>')
          order = ({ cpu: 'mem', mem: 'time', time: 'pid', pid: 'cpu' } as const)[order];
        if (name === '/' || name === '\\' || name === 'f3' || name === 'f4') {
          typing = true;
          filter = '';
        }
        if ((name === 'f9' || name === 'x') && all[selected])
          p.host.signal(all[selected].entry.pid, SIGNALS.TERM);
      }
    }
  } finally {
    stop();
    input.close();
    tty.write('\x1b[?25h\x1b[?1049l');
  }
};

/* ------------------------------------------------------- shells --------------------------------------------------- */

export const bash: Program = async (p) => {
  const args = [...p.args];
  if (args[0] === '--version')
    return p.line(
      'GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)\nCopyright (C) 2022 Free Software Foundation, Inc.\nLicense GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>\n\nThis is free software; you are free to change and redistribute it.\nThere is NO WARRANTY, to the extent permitted by law.'
    );
  const shell = p.shell.child(p.env);
  shell.cwd = p.cwd;
  const io = { stdin: p.stdin, stdout: p.stdout, stderr: p.stderr };
  let command: string | null = null;
  let interactive = false;
  while (args.length && /^[-+]./.test(args[0]) && args[0] !== '--') {
    const flag = args.shift() as string;
    if (/^-[a-z]*c$/.test(flag)) command = args.shift() ?? null;
    if (command === null && /c/.test(flag) && !flag.startsWith('--'))
      throw new Fatal(`${flag}: option requires an argument`, 2);
    if (/^-\w*x/.test(flag)) shell.options.xtrace = true;
    if (/^-\w*e/.test(flag)) shell.options.errexit = true;
    if (/^-\w*u/.test(flag)) shell.options.nounset = true;
    if (/^-\w*i/.test(flag)) interactive = true;
    if (/^-\w*n$/.test(flag) && args[0]) {
      const { parse } = await import('../lang/parser');
      try {
        parse(await p.textOf(args[0]));
        return 0;
      } catch (error) {
        p.err(`${args[0]}: ${reason(error)}\n`);
        return 2;
      }
    }
    if (flag === '-o') args.shift();
  }
  if (args[0] === '--') args.shift();
  if (command !== null) {
    shell.scriptName = args[0] ?? p.name;
    shell.positional = args.slice(1);
    shell.source = p.name;
    const { parse, SyntaxProblem } = await import('../lang/parser');
    try {
      return await shell.isolated(parse(command), io, p.job);
    } catch (error) {
      if (!(error instanceof SyntaxProblem)) throw error;
      p.err(`${p.name}: -c: line ${error.line}: ${error.message}\n`);
      return 2;
    }
  }
  if (args.length) {
    const stat = await p.fs.stat(p.path(args[0]));
    if (!stat || stat.type === 'dir')
      throw new Fatal(
        `${args[0]}: ${stat ? 'Is a directory' : 'No such file or directory'}`,
        stat ? 126 : 127
      );
    const text = await p.textOf(args[0]);
    const installer = await import('./installers').then((m) => m.recognise(text));
    return installer ? installer(p) : p.shell.runFile(text, args[0], args.slice(1), io, p.job, p.env);
  }
  if (p.stdin.isTty && p.tty) {
    const { interact } = await import('../interactive');
    return interact(p.host, p.tty, { cwd: p.cwd, env: p.env, parent: p.job });
  }
  if (interactive) throw new Fatal('cannot set terminal process group: Inappropriate ioctl for device');
  // Piped script: `curl ... | bash`.
  const text = await p.race(p.stdin.text());
  const installer = await import('./installers').then((m) => m.recognise(text));
  if (installer) return installer(p);
  return p.shell.runFile(text, p.name, [], { ...io, stdin: new TextReader('') }, p.job, p.env);
};

export const sudo: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'u:EHiskSnbv',
    { 'user:': 'u', 'preserve-env': 'E', login: 'i', version: 'version' },
    { stopAtFirst: true }
  );
  if (opts.version) return p.line('Sudo version 1.9.15p5\nSudoers policy plugin version 1.9.15p5');
  if (opts.k) return 0;
  while (/^[A-Za-z_]\w*=/.test(rest[0] ?? '')) {
    const [name, ...value] = (rest.shift() as string).split('=');
    p.env[name] = value.join('=');
  }
  const target = typeof opts.u === 'string' ? opts.u : 'root';
  if (target !== 'root' && target !== p.host.user) {
    p.err(`sudo: unknown user ${target}\nsudo: error initializing audit plugin sudoers_audit\n`);
    return 1;
  }
  if (opts.i || opts.s || !rest.length) {
    if (!opts.i && !opts.s)
      throw new Fatal('usage: sudo -h | -K | -k | -V\nusage: sudo [-u user] command [arg ...]', 1, false);
    if (rest.length) rest.splice(0, rest.length, 'bash', '-c', rest.join(' '));
    else rest.push('bash');
  }
  const found = await p.shell.which(rest[0], p.env.PATH);
  if (!found) {
    p.err(`sudo: ${rest[0]}: command not found\n`);
    return 1;
  }
  const home = p.shell.homeOf(target) ?? p.host.home;
  return p.exec(rest, {
    env: {
      ...p.env,
      USER: target,
      LOGNAME: target,
      HOME: opts.E ? p.env.HOME : home,
      SUDO_USER: p.user,
      SUDO_UID: String(p.uid),
      SUDO_GID: String(p.uid),
      SUDO_COMMAND: [found, ...rest.slice(1)].join(' ')
    },
    ...(opts.i ? { cwd: home } : {})
  });
};
export const su: Program = async (p) => {
  const target = p.args.filter((a) => !a.startsWith('-'))[0] ?? 'root';
  if (target !== 'root' && target !== p.host.user)
    throw new Fatal(
      `user ${target} does not exist or the user entry does not contain all the required fields`
    );
  if (p.uid !== 0 && target === 'root') {
    await p.ask('Password: ', { secret: true });
    await p.sleep(1500);
    throw new Fatal('Authentication failure');
  }
  if (target === p.user) return p.exec(['bash']);
  return p.exec(['bash'], {
    env: {
      ...p.env,
      USER: target,
      LOGNAME: target,
      HOME: p.shell.homeOf(target) ?? p.host.home,
      SUDO_USER: p.user
    }
  });
};

export const env: Program = (p) => {
  const { opts, all, rest } = options(
    p,
    'iu:0S:C:',
    { 'ignore-environment': 'i', 'unset:': 'u', null: '0' },
    { stopAtFirst: true, status: 125 }
  );
  const next: Record<string, string> = opts.i ? {} : { ...p.env };
  for (const name of all.u ?? []) delete next[name];
  const words = typeof opts.S === 'string' ? [...opts.S.split(/\s+/), ...rest] : rest;
  while (/^[^=]+=/.test(words[0] ?? '')) {
    const [name, ...value] = (words.shift() as string).split('=');
    next[name] = value.join('=');
  }
  if (words.length) return p.exec(words, { env: next });
  for (const [name, value] of Object.entries(next)) p.out(`${name}=${value}${opts['0'] ? '\0' : '\n'}`);
};
export const printenv: Program = (p) => {
  if (!p.args.length) return env(p);
  let status = 0;
  for (const name of p.args)
    if (p.env[name] === undefined) status = 1;
    else p.line(p.env[name]);
  return status;
};
export const which: Program = async (p) => {
  let status = 0;
  for (const name of p.args.filter((a) => a !== '-a')) {
    const path = await p.shell.which(name, p.env.PATH);
    if (path) p.line(path);
    else {
      status = 1;
      if (p.host.kind === 'phone') p.err(`which: no ${name} in (${p.env.PATH})\n`);
    }
  }
  return status;
};
export const whereis: Program = async (p) => {
  for (const name of p.args) {
    const path = await p.shell.which(name, p.env.PATH);
    p.line(
      `${name}:${path ? ` ${path}` : ''}${helpFor(name) && path ? ` /usr/share/man/man1/${name}.1.gz` : ''}`
    );
  }
};
export const nice: Program = (p) => {
  const { rest } = options(p, 'n:', { 'adjustment:': 'n' }, { stopAtFirst: true, numeric: 'n' });
  return rest.length ? p.exec(rest) : p.line('0');
};
export const setsid: Program = async (p) => {
  p.job.ignoresHangup = true;
  return p.exec(p.args.filter((a, i) => i > 0 || !/^-\w$/.test(a)));
};
export const stdbuf: Program = (p) => p.exec(p.args.slice(p.args.findIndex((a) => !a.startsWith('-'))));
export const time: Program = async (p) => {
  const started = performance.now();
  const args = p.args.filter((a, i) => i > 0 || !/^-[pv]$/.test(a));
  const status = await p.exec(args);
  const seconds = (performance.now() - started) / 1000;
  p.err(
    `${(seconds * 0.12).toFixed(2)}user ${(seconds * 0.04).toFixed(2)}system ${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, '0')}elapsed 16%CPU (0avgtext+0avgdata 11264maxresident)k\n0inputs+0outputs (0major+${900 + (hash(args.join(' ')) % 800)}minor)pagefaults 0swaps\n`
  );
  return status;
};

/* ----------------------------------------------------- terminal --------------------------------------------------- */

export const clear: Program = (p) => p.out('\x1b[H\x1b[2J\x1b[3J');
export const reset: Program = (p) => p.out('\x1bc\x1b[!p\x1b[?3;4l\x1b[4l\x1b>');
export const tput: Program = (p) => {
  const [name, a, b] = p.args;
  const codes: Record<string, string> = {
    cols: `${p.cols}\n`,
    lines: `${p.rows}\n`,
    colors: '256\n',
    bold: '\x1b[1m',
    dim: '\x1b[2m',
    smul: '\x1b[4m',
    rmul: '\x1b[24m',
    rev: '\x1b[7m',
    sgr0: '\x1b(B\x1b[m',
    clear: '\x1b[H\x1b[2J\x1b[3J',
    civis: '\x1b[?25l',
    cnorm: '\x1b[?12l\x1b[?25h',
    smcup: '\x1b[?1049h',
    rmcup: '\x1b[?1049l',
    el: '\x1b[K',
    ed: '\x1b[J',
    bel: '\x07',
    cuu1: '\x1b[A',
    home: '\x1b[H',
    sc: '\x1b7',
    rc: '\x1b8',
    setaf: Number(a) < 8 ? `\x1b[3${a}m` : Number(a) < 16 ? `\x1b[9${Number(a) - 8}m` : `\x1b[38;5;${a}m`,
    setab: Number(a) < 8 ? `\x1b[4${a}m` : `\x1b[48;5;${a}m`,
    cup: `\x1b[${Number(a) + 1};${Number(b) + 1}H`,
    reset: '\x1bc'
  };
  if (codes[name ?? ''] === undefined)
    throw new Fatal(
      name ? `unknown terminfo capability '${name}'` : 'usage: tput [-V] [-S] [-T term] capname',
      name ? 4 : 2,
      !!name
    );
  p.out(codes[name]);
};
export const stty: Program = (p) => {
  if (p.args[0] === 'size') return p.line(`${p.rows} ${p.cols}`);
  if (!p.args.length || p.args[0] === '-a')
    p.line(
      `speed 38400 baud; ${p.args.length ? `rows ${p.rows}; columns ${p.cols}; ` : ''}line = 0;\n-brkint -imaxbel iutf8`
    );
};

/* ----------------------------------------------------- hardware --------------------------------------------------- */

export const lscpu: Program = (p) => {
  const { vcpus, cpu } = p.host;
  const row = (k: string, v: string | number): void => p.line(`${`${k}:`.padEnd(33)}${v}`);
  if (p.host.kind === 'phone') {
    row('Architecture', 'aarch64');
    row('  CPU op-mode(s)', '32-bit, 64-bit');
    row('CPU(s)', 8);
    row('Vendor ID', 'ARM');
    return;
  }
  row('Architecture', 'x86_64');
  row('  CPU op-mode(s)', '32-bit, 64-bit');
  row('  Byte Order', 'Little Endian');
  row('CPU(s)', vcpus);
  row('  On-line CPU(s) list', `0-${vcpus - 1}`);
  row('Vendor ID', cpu.vendor);
  row('  Model name', cpu.model);
  row('    Thread(s) per core', 2);
  row('    Core(s) per socket', Math.ceil(vcpus / 2));
  row('    Socket(s)', 1);
  row('    CPU max MHz', `${cpu.mhz + 1050}.0000`);
  row('Virtualization features', '');
  row('  Hypervisor vendor', p.host.kind === 'owned' ? 'none' : 'KVM');
  row('NUMA', '');
  row('  NUMA node(s)', 1);
  row('  NUMA node0 CPU(s)', `0-${vcpus - 1}`);
};
export const lspci: Program = (p) => {
  const lines = [
    '00:00.0 Host bridge: Advanced Micro Devices, Inc. [AMD] Milan Data Fabric',
    '00:01.0 PCI bridge: Advanced Micro Devices, Inc. [AMD] Starship/Matisse GPP Bridge'
  ];
  const { machine, sku } = p.host;
  for (let i = 0; i < (machine?.gpuCount ?? 0); i++)
    lines.push(
      `${(0x41 + i * 0x20).toString(16)}:00.0 ${/A100|H100|H200|B200|A6000|L40|A40/.test(sku?.name ?? '') ? '3D' : 'VGA compatible'} controller: NVIDIA Corporation ${sku?.name ?? 'Device'} (rev a1)`
    );
  lines.push(
    'c1:00.0 Non-Volatile memory controller: Samsung Electronics Co Ltd NVMe SSD Controller PM9A3',
    'e1:00.0 Ethernet controller: Mellanox Technologies MT28908 Family [ConnectX-6]'
  );
  for (const l of lines) p.line(l);
};
export const lsblk: Program = async (p) => {
  const disks = await p.host.disks();
  p.line('NAME        MAJ:MIN RM   SIZE RO TYPE MOUNTPOINTS');
  for (const [i, d] of disks.entries()) {
    const size = human(d.size).padStart(6);
    if (p.host.kind === 'owned') {
      p.line(`nvme0n1     259:0    0 ${size}  0 disk `);
      p.line(`├─nvme0n1p1 259:1    0     1G  0 part /boot/efi`);
      p.line(`└─nvme0n1p2 259:2    0 ${size}  0 part /`);
    } else if (d.device !== 'overlay')
      p.line(`${`md${i - 1}`.padEnd(11)} 9:${i - 1}     0 ${size}  0 raid0 ${d.at}`);
  }
};
export const mount: Program = async (p) => {
  if (p.args.length)
    throw new Fatal(p.uid ? 'only root can do that' : `${p.args.at(-1)}: permission denied.`, 32);
  for (const d of await p.host.disks()) p.line(`${d.device} on ${d.at} type ${d.type} (rw,relatime)`);
  p.line(
    'proc on /proc type proc (rw,nosuid,nodev,noexec,relatime)\ntmpfs on /dev type tmpfs (rw,nosuid,size=65536k,mode=755)\ndevpts on /dev/pts type devpts (rw,nosuid,noexec,relatime,gid=5,mode=620,ptmxmode=666)\nsysfs on /sys type sysfs (ro,nosuid,nodev,noexec,relatime)\nshm on /dev/shm type tmpfs (rw,nosuid,nodev,noexec,relatime)'
  );
};
export const dmesg: Program = (p) => {
  if (p.host.kind !== 'owned') throw new Fatal('read kernel buffer failed: Operation not permitted');
  const { machine, sku, cpu } = p.host;
  const lines: [number, string][] = [
    [0, `Linux version ${p.host.kernel} (buildd@lcy02-amd64-109)`],
    [0, `Command line: BOOT_IMAGE=/vmlinuz-${p.host.kernel} root=/dev/nvme0n1p2 ro quiet`],
    [0.214, `smpboot: CPU0: ${cpu.model}`],
    [1.902, 'nvme nvme0: 32/0/0 default/read/poll queues'],
    [3.411, 'EXT4-fs (nvme0n1p2): mounted filesystem with ordered data mode'],
    ...Array.from({ length: machine?.gpuCount ?? 0 }, (_, i): [number, string] => [
      7.1 + i * 0.4,
      `nvidia 0000:${(0x41 + i * 0x20).toString(16)}:00.0: enabling device (0140 -> 0142)`
    ]),
    [
      9.8,
      sku
        ? `NVRM: loading NVIDIA UNIX Open Kernel Module for x86_64  580.95.05  Release Build`
        : 'e1000e: Intel(R) PRO/1000 Network Driver'
    ]
  ];
  for (const [t, text] of lines) p.line(`[${t.toFixed(6).padStart(12)}] ${text}`);
};
export const lsbRelease: Program = async (p) => {
  const { opts } = options(p, 'aidrcs', {
    all: 'a',
    id: 'i',
    description: 'd',
    release: 'r',
    codename: 'c',
    short: 's'
  });
  const text = await p.fs.readText('/etc/lsb-release');
  const get = (k: string): string => new RegExp(`DISTRIB_${k}="?([^"\n]+)`).exec(text)?.[1] ?? '';
  if (opts.a) p.err('No LSB modules are available.\n');
  for (const [letter, label, key] of [
    ['i', 'Distributor ID', 'ID'],
    ['d', 'Description', 'DESCRIPTION'],
    ['r', 'Release', 'RELEASE'],
    ['c', 'Codename', 'CODENAME']
  ])
    if (opts.a || opts[letter]) p.line(opts.s ? get(key) : `${label}:\t${get(key)}`);
};

/* ------------------------------------------------------- network state ---------------------------------------------- */

const listeners = (p: Proc): { port: number; process: string; pid: number; host: string }[] => [
  ...(p.host.kind === 'phone' || p.host.kind === 'workspace'
    ? []
    : [{ port: 22, process: 'sshd', pid: 58, host: '0.0.0.0' }]),
  ...(p.host.kind === 'pod' ? [{ port: 8888, process: 'jupyter-lab', pid: 63, host: '0.0.0.0' }] : []),
  ...p.host.record.daemons
    .filter((d) => d.data.port)
    .map((d) => ({
      port: Number(d.data.port),
      process: d.command.split(' ')[0].split('/').pop() ?? '',
      pid: d.pid,
      host: d.data.host || '0.0.0.0'
    }))
];
export const ss: Program = (p) => {
  const all = p.args.join('');
  const old = p.name === 'netstat';
  p.line(
    old
      ? 'Active Internet connections (only servers)\nProto Recv-Q Send-Q Local Address           Foreign Address         State       PID/Program name'
      : 'State   Recv-Q  Send-Q   Local Address:Port   Peer Address:Port  Process'
  );
  if (!/l/.test(all) && !old)
    p.line(`ESTAB   0       0        ${privateIp(p)}:22${''.padEnd(9)}10.0.0.1:51${hash(p.host.key) % 900}`);
  for (const l of listeners(p))
    p.line(
      old
        ? `tcp        0      0 ${`${l.host}:${l.port}`.padEnd(23)} 0.0.0.0:*               LISTEN      ${l.pid}/${l.process}`
        : `LISTEN  0       2048     ${`${l.host}:${l.port}`.padStart(18)}        0.0.0.0:*${/p/.test(all) ? `      users:(("${l.process}",pid=${l.pid},fd=7))` : ''}`
    );
};
export const lsof: Program = (p) => {
  const port = /:(\d+)/.exec(p.args.join(' '))?.[1];
  const found = listeners(p).filter((l) => !port || String(l.port) === port);
  if (!found.length) return 1;
  p.line('COMMAND       PID USER   FD   TYPE  DEVICE SIZE/OFF NODE NAME');
  for (const l of found)
    p.line(
      `${l.process.slice(0, 9).padEnd(9)} ${String(l.pid).padStart(7)} ${p.host.user}    7u  IPv4  ${hash(String(l.port)) % 999999}      0t0  TCP *:${l.port} (LISTEN)`
    );
  return 0;
};
export const ip: Program = (p) => {
  const [what = 'addr'] = p.args.filter((a) => !a.startsWith('-'));
  const own = privateIp(p);
  const gateway = own.replace(/\d+$/, '1');
  if ('route'.startsWith(what))
    return p.line(
      `default via ${gateway} dev eth0\n${own.replace(/\d+$/, '0')}/24 dev eth0 proto kernel scope link src ${own}`
    );
  if (!'address'.startsWith(what) && what !== 'link' && what !== 'addr')
    throw new Fatal(`Object "${what}" is unknown, try "ip help".`, 1, false);
  p.line(
    `1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000\n    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00\n    inet 127.0.0.1/8 scope host lo\n2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc noqueue state UP group default\n    link/ether 02:42:${own
      .split('.')
      .map((n) => Number(n).toString(16).padStart(2, '0'))
      .join(
        ':'
      )} brd ff:ff:ff:ff:ff:ff\n    inet ${own}/24 brd ${own.replace(/\d+$/, '255')} scope global eth0`
  );
};
export const ifconfig: Program = (p) => {
  const own = privateIp(p);
  p.line(
    `eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500\n        inet ${own}  netmask 255.255.255.0  broadcast ${own.replace(/\d+$/, '255')}\n        ether 02:42:${own
      .split('.')
      .map((n) => Number(n).toString(16).padStart(2, '0'))
      .join(
        ':'
      )}  txqueuelen 0  (Ethernet)\n\nlo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n        inet 127.0.0.1  netmask 255.0.0.0`
  );
};

/* ------------------------------------------------------- services -------------------------------------------------- */

const UNITS: Record<string, string> = {
  ssh: 'OpenBSD Secure Shell server',
  cron: 'Regular background program processing daemon',
  nginx: 'A high performance web server and a reverse proxy server',
  docker: 'Docker Application Container Engine',
  ollama: 'Ollama Service',
  'nvidia-persistenced': 'NVIDIA Persistence Daemon',
  'systemd-resolved': 'Network Name Resolution'
};
const installedUnits = (p: Proc): string[] => [
  'ssh',
  'cron',
  'systemd-resolved',
  ...(p.host.machine?.gpuCount ? ['nvidia-persistenced'] : []),
  ...(p.host.hasPackage('nginx') ? ['nginx'] : []),
  ...(p.host.hasPackage('docker.io') ? ['docker'] : []),
  ...(p.host.hasPackage('ollama') ? ['ollama'] : [])
];
const unitState = (p: Proc, unit: string): string => p.host.record.services[unit] ?? 'active';

export const systemctl: Program = async (p) => {
  if (p.host.kind !== 'owned')
    throw new Fatal(
      `System has not been booted with systemd as init system (PID 1). Can't operate.\nFailed to connect to bus: Host is down`,
      1,
      false
    );
  const [verb = 'list-units', ...names] = p.args.filter((a) => !a.startsWith('-'));
  const units = installedUnits(p);
  if (verb === 'list-units') {
    p.line('  UNIT                          LOAD   ACTIVE SUB     DESCRIPTION');
    for (const u of units)
      p.line(
        `  ${`${u}.service`.padEnd(29)} loaded ${unitState(p, u).padEnd(6)} ${(unitState(p, u) === 'active' ? 'running' : 'dead').padEnd(7)} ${UNITS[u]}`
      );
    return p.line(`\n${units.length} loaded units listed.`);
  }
  if (verb === 'daemon-reload') return 0;
  for (const raw of names) {
    const unit = raw.replace(/\.service$/, '').replace(/^sshd$/, 'ssh');
    if (!units.includes(unit)) {
      if (verb === 'is-active') {
        p.line('inactive');
        return 4;
      }
      p.err(
        verb === 'status'
          ? `Unit ${unit}.service could not be found.\n`
          : `Failed to ${verb} ${unit}.service: Unit ${unit}.service not found.\n`
      );
      return verb === 'status' ? 4 : 5;
    }
    const state = unitState(p, unit);
    if (verb === 'is-active') {
      p.line(state);
      return state === 'active' ? 0 : 3;
    }
    if (verb === 'status') {
      const on = state === 'active';
      p.line(`${p.isTty && on ? '\x1b[1;32m●\x1b[0m' : on ? '●' : '○'} ${unit}.service - ${UNITS[unit]}`);
      p.line(`     Loaded: loaded (/usr/lib/systemd/system/${unit}.service; enabled; preset: enabled)`);
      p.line(
        `     Active: ${p.isTty && on ? '\x1b[1;32m' : ''}${on ? 'active (running)' : 'inactive (dead)'}${p.isTty && on ? '\x1b[0m' : ''} since ${stamp(p.host, '%a %Y-%m-%d %H:%M:%S %Z', p.host.bootedAt)}; ${phrase(p.host.uptimeMs()).trim()} ago`
      );
      if (on)
        p.line(
          `   Main PID: ${800 + (hash(unit) % 200)} (${unit === 'ssh' ? 'sshd' : unit})\n      Tasks: 1 (limit: ${p.host.vcpus * 2400})\n     Memory: 5.2M`
        );
      return on ? 0 : 3;
    }
    if (/^(start|stop|restart|reload|enable|disable)$/.test(verb)) {
      if (p.uid)
        throw new Fatal(
          `Failed to ${verb} ${unit}.service: Interactive authentication required.\nSee system logs and 'systemctl status ${unit}.service' for details.`,
          1,
          false
        );
      await p.sleep(400);
      if (verb === 'enable')
        p.err(
          `Created symlink /etc/systemd/system/multi-user.target.wants/${unit}.service → /usr/lib/systemd/system/${unit}.service.\n`
        );
      else if (verb !== 'disable')
        p.host.update((r) => void (r.services[unit] = verb === 'stop' ? 'inactive' : 'active'));
    } else throw new Fatal(`Unknown command verb '${verb}'.`, 1, false);
  }
};
export const service: Program = async (p) => {
  const [name, verb] = p.args;
  const units = [
    ...new Set([
      ...(p.host.kind === 'pod' ? ['nginx', 'ssh'] : ['cron', 'ssh']),
      ...installedUnits(p).filter((u) => p.host.kind === 'owned' || /^(nginx|docker)$/.test(u))
    ])
  ];
  if (name === '--status-all')
    return units.forEach((u) => p.line(` [ ${unitState(p, u) === 'active' ? '+' : '-'} ]  ${u}`));
  if (!name || !verb)
    throw new Fatal(
      'Usage: service < option > | --status-all | [ service_name [ command | --full-restart ] ]',
      1,
      false
    );
  if (!units.includes(name)) throw new Fatal(`${name}: unrecognized service`, 1, false);
  const label =
    {
      ssh: 'OpenBSD Secure Shell server',
      nginx: 'nginx',
      cron: 'periodic command scheduler',
      docker: 'Docker'
    }[name] ?? name;
  if (verb === 'status') {
    p.line(
      ` * ${name === 'ssh' ? 'sshd' : name} is ${unitState(p, name) === 'active' ? 'running' : 'not running'}`
    );
    return unitState(p, name) === 'active' ? 0 : 3;
  }
  if (!/^(start|stop|restart|reload)$/.test(verb))
    throw new Fatal(`Usage: /etc/init.d/${name} {start|stop|status|restart|reload}`, 3, false);
  p.out(
    ` * ${{ start: 'Starting', stop: 'Stopping', restart: 'Restarting', reload: 'Reloading' }[verb as 'start']} ${label} ${name === 'ssh' ? 'sshd ' : ''}`
  );
  await p.sleep(300);
  p.host.update((r) => void (r.services[name] = verb === 'stop' ? 'inactive' : 'active'));
  p.line(`${' '.repeat(Math.max(1, p.cols - label.length - 26))}[ OK ]`);
};
export const journalctl: Program = async (p) => {
  const { opts } = options(p, 'u:fn:xeb', {
    'unit:': 'u',
    follow: 'f',
    'lines:': 'n',
    'no-pager': 'np',
    'since:': 'since'
  });
  if (p.host.kind !== 'owned') return p.line('No journal files were found.\n-- No entries --');
  const unit = typeof opts.u === 'string' ? opts.u.replace(/\.service$/, '') : null;
  const boot = p.host.bootedAt;
  const lines: [number, string, string][] = [
    [0, 'kernel', `Linux version ${p.host.kernel} (buildd@lcy02-amd64-109)`],
    [4200, 'systemd[1]', 'Reached target multi-user.target - Multi-User System.'],
    ...installedUnits(p).map((u, i): [number, string, string] => [
      5000 + i * 240,
      unit === u ? u : 'systemd[1]',
      `Started ${u}.service - ${UNITS[u]}.`
    ]),
    [6900, 'sshd[901]', 'Server listening on 0.0.0.0 port 22.']
  ];
  const shown = lines
    .filter(([, who, text]) => !unit || who.startsWith(unit) || text.includes(`${unit}.service`))
    .slice(-Number(opts.n ?? 1000));
  if (!shown.length) return p.line('-- No entries --');
  for (const [t, whoText, text] of shown)
    p.line(`${stamp(p.host, '%b %d %H:%M:%S', boot + t)} ${p.host.name} ${whoText}: ${text}`);
  if (opts.f) await p.sleep(2 ** 31 - 1);
};
export const docker: Program = (p) => {
  if (p.args[0] === '--version' || p.args[0] === '-v')
    return p.line('Docker version 28.2.2, build 28.2.2-0ubuntu1~24.04.1');
  if (!p.args.length)
    return p.line('Usage:  docker [OPTIONS] COMMAND\n\nA self-sufficient runtime for containers');
  // GPU pods are containers themselves; owned servers have the client but no daemon until one is set up.
  p.err(
    'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n'
  );
  return 1;
};
export const crontab: Program = async (p) => {
  const path = `/var/spool/cron/crontabs/${p.user}`;
  const text = await p.fs.readText(path).catch(() => null);
  if (p.args[0] === '-l') {
    if (text === null) {
      p.err(`no crontab for ${p.user}\n`);
      return 1;
    }
    p.out(text);
    return 0;
  }
  await p.fs.mkdir('/var/spool/cron/crontabs', { parents: true });
  if (p.args[0] === '-r') return p.fs.rm(path);
  if (p.args[0] === '-e') {
    if (text === null) await p.fs.write(path, '# m h  dom mon dow   command\n');
    const status = await p.exec([p.env.EDITOR || 'nano', path]);
    if (!status) p.line('crontab: installing new crontab');
    return status;
  }
  await p.fs.write(path, p.args[0] && p.args[0] !== '-' ? await p.textOf(p.args[0]) : await p.stdin.text());
};

/* ------------------------------------------------------ calculators ------------------------------------------------ */

/** expr(1) and bc share a precedence climber over their own tokens. */
export const expr: Program = (p) => {
  const tokens = [...p.args];
  let at = 0;
  const LEVELS = [['|'], ['&'], ['<', '<=', '=', '==', '!=', '>=', '>'], ['+', '-'], ['*', '/', '%'], [':']];
  const integer = (v: string): number => {
    if (!/^-?\d+$/.test(v)) throw new Fatal('non-integer argument', 2);
    return Number(v);
  };
  const level = (n: number): string => {
    if (n === LEVELS.length) {
      const token = tokens[at++];
      if (token === undefined)
        throw new Fatal(
          p.args.length
            ? `syntax error: missing argument after '${p.args.at(-1)}'`
            : "missing operand\nTry 'expr --help' for more information.",
          2
        );
      if (token === '(') {
        const v = level(0);
        if (tokens[at++] !== ')') throw new Fatal("syntax error: expecting ')'", 2);
        return v;
      }
      if (token === 'length') return String(level(n).length);
      if (token === 'substr') {
        const [text, from, count] = [level(n), Number(level(n)), Number(level(n))];
        return text.slice(from - 1, from - 1 + count);
      }
      if (token === 'index') {
        const [text, set] = [level(n), level(n)];
        return String([...text].findIndex((c) => set.includes(c)) + 1);
      }
      return token;
    }
    let a = level(n + 1);
    while (at < tokens.length && LEVELS[n].includes(tokens[at])) {
      const op = tokens[at++];
      const b = level(n + 1);
      const zero = (v: string): boolean => v === '' || /^-?0+$/.test(v);
      if (op === '|') a = zero(a) ? b : a;
      else if (op === '&') a = zero(a) || zero(b) ? '0' : a;
      else if (op === ':') {
        const match = new RegExp(`^(?:${b.replace(/\\([()])/g, '$1')})`).exec(a);
        a = b.includes('\\(') ? (match?.[1] ?? '') : String(match?.[0].length ?? 0);
      } else if (n === 2) {
        const numeric = /^-?\d+$/.test(a) && /^-?\d+$/.test(b);
        const order = numeric ? Number(a) - Number(b) : a < b ? -1 : +(a > b);
        a = String(
          +(op === '<'
            ? order < 0
            : op === '<='
              ? order <= 0
              : op === '>'
                ? order > 0
                : op === '>='
                  ? order >= 0
                  : (order === 0) === (op !== '!='))
        );
      } else {
        const [x, y] = [integer(a), integer(b)];
        if ((op === '/' || op === '%') && !y) throw new Fatal('division by zero', 2);
        a = String(
          op === '+'
            ? x + y
            : op === '-'
              ? x - y
              : op === '*'
                ? x * y
                : op === '/'
                  ? Math.trunc(x / y)
                  : x % y
        );
      }
    }
    return a;
  };
  const result = level(0);
  if (at < tokens.length) throw new Fatal(`syntax error: unexpected argument '${tokens[at]}'`, 2);
  p.line(result);
  return result === '' || result === '0' ? 1 : 0;
};

export const bc: Program = async (p) => {
  const { opts, rest } = options(p, 'lq', { mathlib: 'l', quiet: 'q' });
  const vars: Record<string, number> = { scale: opts.l ? 20 : 0 };
  const show = (v: number, exact: boolean): string => {
    const scale = Math.min(20, vars.scale);
    if (Number.isInteger(v) && (exact || !scale)) return String(v);
    const digits = scale || Math.min(10, (/\.(\d+)/.exec(String(v))?.[1] ?? '').length);
    const cut = Math.trunc(Math.abs(v) * 10 ** Math.min(digits, 14)) / 10 ** Math.min(digits, 14);
    return (v < 0 ? '-' : '') + cut.toFixed(digits).replace(/^0\./, '.');
  };
  const calc = (line: string): { value: number; divided: boolean } => {
    const tokens = line.match(/\d*\.?\d+|[a-z_]\w*|[<>=!]=|&&|\|\||[-+*/%^()<>=]/g) ?? [];
    let at = 0;
    let divided = false;
    const bad = (): never => {
      throw new Fatal(`(standard_in) 1: syntax error`, 1, false);
    };
    const round = (v: number): number => (vars.scale ? v : Math.trunc(v));
    const atom = (): number => {
      const t = tokens[at++];
      if (t === undefined) return bad();
      if (t === '-') return -power();
      if (t === '(') {
        const v = compare();
        if (tokens[at++] !== ')') return bad();
        return v;
      }
      if (/^[\d.]/.test(t)) return Number(t);
      if (tokens[at] === '(') {
        at++;
        const v = compare();
        at++;
        divided ||= t !== 'length';
        const fn: Record<string, (x: number) => number> = {
          sqrt: Math.sqrt,
          s: Math.sin,
          c: Math.cos,
          l: Math.log,
          e: Math.exp,
          a: Math.atan
        };
        return fn[t] ? fn[t](v) : bad();
      }
      if (/^[a-z]/.test(t)) return vars[t] ?? 0;
      return bad();
    };
    const power = (): number => {
      const a = atom();
      if (tokens[at] !== '^') return a;
      at++;
      return a ** power();
    };
    const product = (): number => {
      let a = power();
      while (/^[*/%]$/.test(tokens[at] ?? '')) {
        const op = tokens[at++];
        const b = power();
        if (op !== '*' && !b) throw new Fatal('Runtime error (func=(main), adr=3): Divide by zero', 0, false);
        if (op === '/') divided = true;
        a = op === '*' ? a * b : op === '/' ? round(a / b) : a % b;
      }
      return a;
    };
    const sum = (): number => {
      let a = product();
      while (/^[-+]$/.test(tokens[at] ?? '')) a = tokens[at++] === '+' ? a + product() : a - product();
      return a;
    };
    const compare = (): number => {
      const a = sum();
      const op = tokens[at];
      if (!/^([<>]=?|[=!]=)$/.test(op ?? '')) return a;
      at++;
      const b = sum();
      return +(op === '<'
        ? a < b
        : op === '>'
          ? a > b
          : op === '<='
            ? a <= b
            : op === '>='
              ? a >= b
              : op === '=='
                ? a === b
                : a !== b);
    };
    const value = compare();
    if (at < tokens.length || tokens.join('').length !== line.replace(/\s/g, '').length) bad();
    return {
      value: Math.abs(value - Math.round(value)) < 1e-12 ? Math.round(value) : Number(value.toPrecision(15)),
      divided
    };
  };
  const handle = (source: string): boolean => {
    for (const raw of source.split(/[;\n]/)) {
      const line = raw.replace(/#.*/, '').trim();
      if (!line) continue;
      if (line === 'quit' || line === 'halt') return true;
      const assign = /^([a-z_]\w*)\s*=(?!=)\s*(.+)$/.exec(line);
      try {
        const { value, divided } = calc(assign ? assign[2] : line);
        if (assign) vars[assign[1]] = value;
        else p.line(show(value, !divided));
      } catch (error) {
        if (!(error instanceof Fatal)) throw error;
        p.err(`${error.message}\n`);
      }
    }
    return false;
  };
  for (const file of rest) if (handle(await p.textOf(file))) return;
  if (p.stdin.isTty && !opts.q)
    p.line(
      'bc 1.07.1\nCopyright 1991-1994, 1997, 1998, 2000, 2004, 2006, 2008, 2012-2017 Free Software Foundation, Inc.\nThis is free software with ABSOLUTELY NO WARRANTY.'
    );
  for await (const line of p.stdin.lines()) if (handle(line)) return;
};
export const factor: Program = (p) => {
  for (const arg of p.args) {
    let n = Number(arg);
    const parts: number[] = [];
    for (let d = 2; d * d <= n; d++) for (; n % d === 0; n /= d) parts.push(d);
    if (n > 1) parts.push(n);
    p.line(`${arg}: ${parts.join(' ')}`);
  }
};

/* ------------------------------------------------------- openssl --------------------------------------------------- */

const hexOf = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export const openssl: Program = async (p) => {
  const [command, ...args] = p.args;
  switch (command) {
    case 'version':
      return p.line('OpenSSL 3.0.13 30 Jan 2024 (Library: OpenSSL 3.0.13 30 Jan 2024)');
    case 'rand': {
      const count = Number(args.find((a) => /^\d+$/.test(a)) ?? NaN);
      if (!count) throw new Fatal('Usage: rand [options] num[K|M|G|T]', 1, false);
      const bytes = crypto.getRandomValues(new Uint8Array(Math.min(count, 65536)));
      if (args.includes('-hex')) return p.line(hexOf(bytes));
      if (args.includes('-base64'))
        return p.line(
          toBase64(bytes)
            .replace(/.{1,64}/g, '$&\n')
            .trimEnd()
        );
      return p.out(bytes);
    }
    case 'base64':
    case 'enc':
      return p.exec(['base64', ...(args.includes('-d') ? ['-d'] : ['-w', args.includes('-A') ? '0' : '64'])]);
    case 'dgst':
    case 'sha256':
    case 'sha1':
    case 'md5': {
      const hmacAt = args.indexOf('-hmac');
      const kind =
        command === 'dgst' ? (/-(sha1|sha256|sha512|md5)/.exec(args.join(' '))?.[1] ?? 'sha256') : command;
      const file = args.find((a, i) => !a.startsWith('-') && i !== hmacAt + 1);
      const data = file ? await p.fs.read(p.path(file)) : await p.stdin.bytes();
      let digest: string;
      if (hmacAt >= 0) {
        const key = await crypto.subtle.importKey(
          'raw',
          toBytes(args[hmacAt + 1]).slice(),
          { name: 'HMAC', hash: kind.replace('sha', 'SHA-') },
          false,
          ['sign']
        );
        digest = hexOf(new Uint8Array(await crypto.subtle.sign('HMAC', key, data.slice())));
      } else
        digest =
          kind === 'md5'
            ? (await import('./text')).md5(data)
            : hexOf(new Uint8Array(await crypto.subtle.digest(kind.replace('sha', 'SHA-'), data.slice())));
      return p.line(
        args.includes('-r')
          ? `${digest} *${file ?? 'stdin'}`
          : `${hmacAt >= 0 ? 'HMAC-' : ''}${kind.toUpperCase().replace('SHA', 'SHA2-').replace('SHA2-1', 'SHA1')}(${file ?? 'stdin'})= ${digest}`
      );
    }
    case undefined:
      return p.line(
        'help:\n\nStandard commands\nbase64            dgst              enc               rand              version'
      );
    default:
      throw new Fatal(`Invalid command '${command}'; type "help" for a list.`, 1, false);
  }
};
export const uuidgen: Program = (p) => p.line(crypto.randomUUID());

/* ------------------------------------------------------ documentation ----------------------------------------------- */

export const man: Program = async (p) => {
  const names = p.args.filter((a) => !/^(-.*|\d)$/.test(a));
  if (p.args[0] === '-k') return apropos(p);
  if (!names.length) throw new Fatal("What manual page do you want?\nFor example, try 'man man'.", 1, false);
  const [name] = names;
  const help = helpFor(name);
  if (!help) throw new Fatal(`No manual entry for ${name}`, 16, false);
  const width = Math.min(p.cols, 100);
  const bold = (t: string): string => (p.isTty ? `\x1b[1m${t}\x1b[0m` : t);
  const title = `${name.toUpperCase()}(1)`;
  const middle = 'User Commands';
  const gap = ' '.repeat(Math.max(1, Math.floor((width - title.length * 2 - middle.length) / 2)));
  const wrap = (text: string, indent: number): string => {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      if (line && line.length + word.length + 1 > width - indent - 2) {
        lines.push(line);
        line = word;
      } else line += (line ? ' ' : '') + word;
    }
    return [...lines, line].map((l) => ' '.repeat(indent) + l).join('\n');
  };
  const page = [
    `${title}${gap}${middle}${gap}${title}`,
    '',
    bold('NAME'),
    wrap(`${name} - ${help.about}`, 7),
    '',
    bold('SYNOPSIS'),
    `       ${bold(name)} ${help.usage}`,
    ...(help.options.length
      ? [
          '',
          bold('OPTIONS'),
          ...help.options.flatMap((o) => [
            `       ${bold(o.slice(0, o.indexOf('  ')))}`,
            wrap(o.slice(o.indexOf('  ') + 2), 14),
            ''
          ])
        ]
      : []),
    ''
  ].join('\n');
  if (!p.isTty || !p.tty) return p.out(page);
  const { pager } = await import('./less');
  return pager(p, [{ name: `Manual page ${name}(1)`, text: page }], {});
};
const apropos: Program = (p) => {
  const word = p.args.filter((a) => !a.startsWith('-'))[0]?.toLowerCase() ?? '';
  const found = allHelp().filter(([n, h]) => n.includes(word) || h.about.includes(word));
  for (const [n, h] of found) p.line(`${`${n} (1)`.padEnd(20)} - ${h.about}`);
  if (!found.length) p.line(`${word}: nothing appropriate.`);
  return found.length ? 0 : 16;
};
export { apropos };
export const whatis: Program = (p) => {
  for (const n of p.args)
    p.line(helpFor(n) ? `${`${n} (1)`.padEnd(20)} - ${helpFor(n)?.about}` : `${n}: nothing appropriate.`);
};
export const info: Program = (p) =>
  p.out(helpText(p.args[0] ?? '') ?? `info: No menu item '${p.args[0] ?? ''}' in node '(dir)Top'\n`);

/* --------------------------------------------------------- show ---------------------------------------------------- */

const UBUNTU_LOGO = [
  '            .-/+oossssoo+/-.',
  '        `:+ssssssssssssssssss+:`',
  '      -+ssssssssssssssssssyyssss+-',
  '    .ossssssssssssssssss\x1b[1;37mdMMMNy\x1b[1;31msssso.',
  '   /sssssssssss\x1b[1;37mhdmmNNmmyNMMMMh\x1b[1;31mssssss/',
  '  +sssssssss\x1b[1;37mhm\x1b[1;31myd\x1b[1;37mMMMMMMMNddddy\x1b[1;31mssssssss+',
  ' /ssssssss\x1b[1;37mhNMMM\x1b[1;31myh\x1b[1;37mhyyyyhmNMMMNh\x1b[1;31mssssssss/',
  '.ssssssss\x1b[1;37mdMMMNh\x1b[1;31mssssssssss\x1b[1;37mhNMMMd\x1b[1;31mssssssss.',
  '+ssss\x1b[1;37mhhhyNMMNy\x1b[1;31mssssssssssss\x1b[1;37myNMMMy\x1b[1;31msssssss+',
  'oss\x1b[1;37myNMMMNyMMh\x1b[1;31mssssssssssssss\x1b[1;37mhmmmh\x1b[1;31mssssssso',
  'oss\x1b[1;37myNMMMNyMMh\x1b[1;31msssssssssssssshmmmhssssssso',
  '+ssss\x1b[1;37mhhhyNMMNy\x1b[1;31mssssssssssss\x1b[1;37myNMMMy\x1b[1;31msssssss+',
  '.ssssssss\x1b[1;37mdMMMNh\x1b[1;31mssssssssss\x1b[1;37mhNMMMd\x1b[1;31mssssssss.',
  ' /ssssssss\x1b[1;37mhNMMM\x1b[1;31myh\x1b[1;37mhyyyyhdNMMMNh\x1b[1;31mssssssss/',
  '  +sssssssss\x1b[1;37mdm\x1b[1;31myd\x1b[1;37mMMMMMMMMddddy\x1b[1;31mssssssss+',
  '   /sssssssssss\x1b[1;37mhdmNNNNmyNMMMMh\x1b[1;31mssssss/',
  '    .ossssssssssssssssss\x1b[1;37mdMMMNy\x1b[1;31msssso.',
  '      -+sssssssssssssssss\x1b[1;37myyy\x1b[1;31mssss+-',
  '        `:+ssssssssssssssssss+:`',
  '            .-/+oossssoo+/-.'
];
const ANDROID_LOGO = [
  '         -o          o-',
  '          +hydNNNNdyh+',
  '        +mMMMMMMMMMMMMm+',
  '      `dMM\x1b[1;37mm:\x1b[1;32mNMMMMMMN\x1b[1;37m:m\x1b[1;32mMMd`',
  '      hMMMMMMMMMMMMMMMMMMh',
  '  ..  yyyyyyyyyyyyyyyyyyyy  ..',
  '.mMMm`MMMMMMMMMMMMMMMMMMMM`mMMm.',
  ':MMMM-MMMMMMMMMMMMMMMMMMMM-MMMM:',
  ':MMMM-MMMMMMMMMMMMMMMMMMMM-MMMM:',
  ':MMMM-MMMMMMMMMMMMMMMMMMMM-MMMM:',
  '-MMMM-MMMMMMMMMMMMMMMMMMMM-MMMM-',
  ' +yy+ MMMMMMMMMMMMMMMMMMMM +yy+',
  '      mMMMMMMMMMMMMMMMMMMm',
  '      `/++MMMMh++hMMMM++/`',
  '          MMMMo  oMMMM',
  '          MMMMo  oMMMM',
  '          oNMm-  -mMNs'
];

export const neofetch: Program = async (p) => {
  const { host } = p;
  const phone = host.kind === 'phone';
  const accent = phone ? '\x1b[1;32m' : '\x1b[1;31m';
  const m = host.memory();
  const [disk] = await host.disks();
  const long =
    /PRETTY_NAME="([^"]+)"/.exec(await p.fs.readText('/etc/os-release').catch(() => ''))?.[1] ?? 'Android 16';
  const minutes = Math.floor(host.uptimeMs() / 60_000);
  const packages = Object.keys(host.record.packages).length + (phone ? 84 : 412);
  const who = `${host.user}@${host.name}`;
  const facts: [string, string][] = [
    ['OS', `${phone ? 'Android 16' : long} ${phone ? 'aarch64' : 'x86_64'}`],
    ['Kernel', host.kernel],
    [
      'Uptime',
      [
        [Math.floor(minutes / 1440), 'day'],
        [Math.floor((minutes % 1440) / 60), 'hour'],
        [minutes % 60, 'min']
      ]
        .filter(([n]) => n)
        .map(([n, u]) => `${n} ${u}${Number(n) > 1 ? 's' : ''}`)
        .join(', ') || '1 min'
    ],
    ['Packages', `${packages} (${phone ? 'pkg' : 'dpkg'})`],
    ['Shell', 'bash 5.2.21'],
    ['Terminal', host.kind === 'phone' ? 'com.termux' : (p.env.SSH_TTY ?? '/dev/pts/0')],
    [
      'CPU',
      phone
        ? 'ARMv9 (8)'
        : `${host.cpu.model.replace(' Processor', '')} (${host.vcpus}) @ ${(host.cpu.mhz / 1000).toFixed(3)}GHz`
    ],
    ...Array.from({ length: Math.min(4, host.machine?.gpuCount ?? 0) }, (): [string, string] => [
      'GPU',
      host.gpuName
    ]),
    ['Memory', `${m.used}MiB / ${m.total}MiB`],
    ['Disk (/)', `${human(disk.used)} / ${human(disk.size)} (${Math.round((disk.used / disk.size) * 100)}%)`]
  ];
  const right = [
    `${accent}${host.user}\x1b[0m@${accent}${host.name}\x1b[0m`,
    '-'.repeat(who.length),
    ...facts.map(([k, v]) => `${accent}${k}\x1b[0m: ${v}`),
    '',
    [0, 1, 2, 3, 4, 5, 6, 7].map((c) => `\x1b[4${c}m   `).join('') + '\x1b[0m',
    [0, 1, 2, 3, 4, 5, 6, 7].map((c) => `\x1b[10${c}m   `).join('') + '\x1b[0m'
  ];
  const logo = phone ? ANDROID_LOGO : UBUNTU_LOGO;
  const plain = (l: string): string => (p.isTty ? l : stripAnsi(l));
  if (p.cols < 78) {
    // On a narrow phone neofetch would wrap; the logo goes away as with --off.
    for (const line of right) p.line(plain(clip(line, p.cols)));
    return;
  }
  for (let i = 0; i < Math.max(logo.length, right.length); i++)
    p.line(plain(clip(`${accent}${padEnd(logo[i] ?? '', 43)}\x1b[0m${right[i] ?? ''}`, p.cols)));
};

export const cowsay: Program = async (p) => {
  const text = p.args.join(' ') || (await p.stdin.text()).trim();
  const lines = text.match(/.{1,38}(\s|$)|\S{1,38}/g)?.map((l) => l.trimEnd()) ?? [''];
  const width = Math.max(...lines.map((l) => l.length));
  p.line(` ${'_'.repeat(width + 2)}`);
  lines.forEach((l, i) => {
    const [a, b] =
      lines.length === 1
        ? ['<', '>']
        : i === 0
          ? ['/', '\\']
          : i === lines.length - 1
            ? ['\\', '/']
            : ['|', '|'];
    p.line(`${a} ${l.padEnd(width)} ${b}`);
  });
  p.line(
    ` ${'-'.repeat(width + 2)}\n        \\   ^__^\n         \\  (oo)\\_______\n            (__)\\       )\\/\\\n                ||----w |\n                ||     ||`
  );
};
export const reboot: Program = (p) => {
  if (p.host.kind === 'phone' || p.uid)
    throw new Fatal(
      p.host.kind === 'phone'
        ? 'Operation not permitted'
        : 'Call to Reboot failed: Interactive authentication required.'
    );
  throw new Fatal(
    p.host.kind === 'owned'
      ? "Failed to talk to init daemon: use the machine's own page to restart it."
      : "System has not been booted with systemd as init system (PID 1). Can't operate."
  );
};
export const useradd: Program = (p) => {
  if (p.uid) throw new Fatal('Permission denied.\nuseradd: cannot lock /etc/passwd; try again later.');
  const name = p.args.filter((a) => !a.startsWith('-')).at(-1);
  if (!name) throw new Fatal('Usage: useradd [options] LOGIN', 2, false);
  return p.fs
    .append(
      '/etc/passwd',
      `${name}:x:${1001 + (hash(name) % 60)}:${1001 + (hash(name) % 60)}::/home/${name}:/bin/sh\n`
    )
    .then(() => p.fs.mkdir(`/home/${name}`, { parents: true }));
};
