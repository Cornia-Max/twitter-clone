import { clock } from '@/kernel/clock';
import { basename } from '@/kernel/vfs';
import { FsError, reason } from '../host/errors';
import { isListening } from '../host/network';
import { Fatal, options } from '../host/proc';
import { Capture, TextReader, toBytes } from '../host/streams';
import { strftime } from '../lang/printf';
import { YamlError, parseYaml } from '../yaml';
import { human, stamp } from './util';
import type { Proc, Program } from '../host/proc';
import type { Yaml } from '../yaml';

/* Small tools that startup scripts and installers ask for. */

/* --------------------------------------------------------- nodes --------------------------------------------------- */

const modeOf = (given: string | true | undefined, usual: number): number => {
  if (typeof given !== 'string') return usual;
  if (!/^[0-7]{1,4}$/.test(given)) throw new Fatal(`invalid mode: '${given}'`);
  return Number.parseInt(given, 8);
};
async function makeNode(
  p: Proc,
  name: string,
  mode: number,
  node: 'fifo' | 'char' | 'block',
  device?: string
): Promise<void> {
  const path = p.path(name);
  if (await p.fs.stat(path, { follow: false })) throw new FsError('EEXIST', name);
  await p.fs.write(path, '');
  await p.fs.chmod(path, mode);
  await p.fs.note(path, { node, device }, false);
}
export const mkfifo: Program = async (p) => {
  const { opts, rest } = options(p, 'm:Z', { 'mode:': 'm' });
  if (!rest.length) throw new Fatal(`missing operand\nTry '${p.name} --help' for more information.`);
  for (const name of rest)
    try {
      await makeNode(p, name, modeOf(opts.m, 0o644), 'fifo');
    } catch (error) {
      if (error instanceof Fatal) throw error;
      p.err(`mkfifo: cannot create fifo '${name}': ${reason(error)}\n`);
      p.failed = true;
    }
};
export const mknod: Program = async (p) => {
  const { opts, rest } = options(p, 'm:Z', { 'mode:': 'm' });
  const [name, type, major, minor] = rest;
  if (!name || !type)
    throw new Fatal(
      `missing operand${name ? ` after '${name}'` : ''}\nTry 'mknod --help' for more information.`
    );
  if (!/^[bcup]$/.test(type)) throw new Fatal(`invalid device type '${type}'`);
  if (type !== 'p' && (major === undefined || minor === undefined))
    throw new Fatal(
      `missing operand after '${rest.at(-1)}'\nSpecial files require major and minor device numbers.`
    );
  if (type !== 'p' && p.uid) throw new Fatal(`${name}: Operation not permitted`);
  try {
    await makeNode(
      p,
      name,
      modeOf(opts.m, 0o644),
      type === 'p' ? 'fifo' : type === 'b' ? 'block' : 'char',
      type === 'p' ? undefined : `${Number(major)}, ${Number(minor)}`
    );
  } catch (error) {
    throw new Fatal(`${name}: ${reason(error)}`);
  }
};

const CAPABILITY = /^(cap_[a-z_]+(,cap_[a-z_]+)*)?([=+-][eip]*)+$/i;
export const setcap: Program = async (p) => {
  const args = p.args.filter((a) => !/^-[qv]$/.test(a));
  if (p.uid)
    throw new Fatal('unable to set CAP_SETFCAP effective capability: Operation not permitted', 1, false);
  const remove = args[0] === '-r';
  const [what, file] = remove ? ['', args[1]] : args;
  if (!file || (!remove && !CAPABILITY.test(what)))
    throw new Fatal(
      file
        ? `fatal error: Invalid argument\nusage: setcap [--license] [-f] [-h] [-n <rootid>] [-q] [-v] (-r|-|<caps>) <filename> [ ... (-r|-|<capsN>) <filenameN> ]`
        : 'usage: setcap [-h] [-q] [-v] (-r|-|<caps>) <filename>',
      1,
      false
    );
  const stat = await p.fs.stat(p.path(file));
  if (!stat)
    throw new Fatal(`Failed to set capabilities on file '${file}': No such file or directory`, 1, false);
  p.host.update((r) => {
    r.caps = { ...r.caps, [stat.path]: what.toLowerCase().replace(/=\+?|\+/, '=') };
    if (remove) delete r.caps[stat.path];
  });
};
export const getcap: Program = async (p) => {
  const { opts, rest } = options(p, 'hnrv');
  const caps = p.host.record.caps ?? {};
  for (const name of rest) {
    const path = p.path(name);
    if (!(await p.fs.exists(path))) {
      p.err(`${name} (No such file or directory)\n`);
      p.failed = true;
    }
    for (const [file, what] of Object.entries(caps))
      if (file === path || (opts.r && file.startsWith(`${path.replace(/\/$/, '')}/`)))
        p.line(`${file} ${what}`);
  }
};

/* --------------------------------------------------------- pipes --------------------------------------------------- */

export const sponge: Program = async (p) => {
  const { opts, rest } = options(p, 'a');
  const data = await p.race(p.stdin.bytes());
  if (!rest[0]) return p.out(data);
  if (opts.a) await p.fs.append(p.path(rest[0]), data);
  else await p.fs.write(p.path(rest[0]), data);
};

/** ts: puts the time in front of every line. */
export const ts: Program = async (p) => {
  const { opts, rest } = options(p, 'rism');
  if (opts.r) throw new Fatal('[mirrorworld] ts -r does not exist on this machine.', 1, false);
  const format = rest[0] ?? (opts.i || opts.s ? '%H:%M:%S' : '%b %d %H:%M:%S');
  const start = clock.now();
  let last = start;
  for (;;) {
    const line = await p.race(p.stdin.readLine());
    if (line === null) return;
    const now = clock.now();
    const spent = opts.i ? now - last : now - start;
    last = now;
    const fine = format.replace(
      /%\.([SsT])/g,
      (_, c: string) => `%${c}.${String(now % 1000).padStart(3, '0')}000`
    );
    const text = opts.i || opts.s ? strftime(fine, new Date(spent)) : stamp(p.host, fine, now);
    p.line(`${text} ${line}`);
    await p.drain();
  }
};

export const pv: Program = async (p) => {
  const { opts, rest } = options(p, 'ptebrafnqs:L:N:i:lWcB:', {
    'size:': 's',
    'rate-limit:': 'L',
    'name:': 'N',
    'interval:': 'i',
    quiet: 'q',
    numeric: 'n',
    'line-mode': 'l',
    force: 'f',
    wait: 'W',
    cursor: 'c',
    progress: 'p',
    timer: 't',
    eta: 'e',
    rate: 'r',
    'average-rate': 'a',
    bytes: 'b'
  });
  const amount = (text: string | true | undefined): number => {
    const [, digits, unit] = /^([\d.]+)([kmgt]?)i?b?$/i.exec(String(text ?? '')) ?? [];
    return digits ? Number(digits) * 1024 ** ' kmgt'.indexOf(unit.toLowerCase() || ' ') : 0;
  };
  let total = amount(opts.s);
  if (!total && rest.length) for (const name of rest) total += (await p.fs.stat(p.path(name)))?.size ?? 0;
  const start = performance.now();
  let passed = 0;
  let told = 0;
  const show = (end: boolean): void => {
    const now = performance.now();
    if (
      opts.q ||
      (!opts.f && !p.stderr.isTty && !opts.n) ||
      (!end && now - told < 1000 * Number(opts.i ?? 1))
    )
      return;
    told = now;
    const spent = (now - start) / 1000;
    if (opts.n) return p.err(`${total ? Math.round((passed / total) * 100) : passed}\n`);
    const share = total ? Math.min(1, passed / total) : 0;
    const time = `${Math.floor(spent / 3600)}:${String(Math.floor(spent / 60) % 60).padStart(2, '0')}:${String(Math.floor(spent) % 60).padStart(2, '0')}`;
    const bar = Math.max(10, p.cols - 48);
    const row = `${typeof opts.N === 'string' ? `${opts.N}: ` : ''}${human(passed).padStart(5)}iB ${time} [${human(passed / Math.max(spent, 0.001)).padStart(5)}iB/s]${total ? ` [${'='.repeat(Math.round(share * bar))}>${' '.repeat(bar - Math.round(share * bar))}] ${Math.round(share * 100)}%` : ''}`;
    p.err(`\r${row.slice(0, p.cols)}${end ? '\n' : ''}`);
  };
  const limit = amount(opts.L);
  for await (const { reader } of p.inputs(rest))
    for (let chunk = await p.race(reader.read()); chunk !== null; chunk = await p.race(reader.read())) {
      p.out(chunk);
      passed += chunk.length;
      await p.drain();
      show(false);
      if (limit) await p.sleep(Math.max(0, (passed / limit) * 1000 - (performance.now() - start)));
    }
  show(true);
};

/** Takes out what printers did with backspaces. */
export const col: Program = async (p) => {
  options(p, 'bfpxhl:');
  const text = await p.race(p.stdin.text());
  let clean = text;
  for (let before = ''; before !== clean;) [before, clean] = [clean, clean.replace(/[^\n\b]\b/g, '')];
  p.out(clean);
};

/* ------------------------------------------------------- downloads ------------------------------------------------- */

/** aria2c and axel: the same transfer as curl, with their own way of telling about it. */
export const aria2c: Program = async (p) => {
  const { opts, rest, all } = options(p, 'x:s:k:j:o:d:i:cqm:t:U:Vh:Z', {
    'max-connection-per-server:': 'x',
    'split:': 's',
    'min-split-size:': 'k',
    'max-concurrent-downloads:': 'j',
    'out:': 'o',
    'dir:': 'd',
    'input-file:': 'i',
    'continue?': 'c',
    'quiet?': 'q',
    'max-tries:': 'm',
    'retry-wait:': 'wait',
    'timeout:': 't',
    'connect-timeout:': 't',
    'header:': 'header',
    'user-agent:': 'U',
    'console-log-level:': 'level',
    'summary-interval:': 'summary',
    'file-allocation:': 'allocation',
    'allow-overwrite?': 'overwrite',
    'auto-file-renaming?': 'renaming',
    'check-certificate?': 'check',
    'download-result:': 'result',
    'show-console-readout?': 'readout',
    'optimize-concurrent-downloads?': 'optimize',
    'disable-ipv6?': 'v4',
    'checksum:': 'checksum',
    version: 'V'
  });
  if (opts.V) return p.line('aria2 version 1.37.0\nCopyright (C) 2006, 2019 Tatsuhiro Tsujikawa');
  const jobs: { url: string; out?: string; dir?: string; headers: string[] }[] = rest.map((url, i) => ({
    url,
    out: i ? undefined : (opts.o as string | undefined),
    headers: []
  }));
  if (typeof opts.i === 'string')
    for (const line of (opts.i === '-' ? await p.stdin.text() : await p.textOf(opts.i)).split('\n')) {
      const setting = /^\s+([\w-]+)=(.*)$/.exec(line);
      const job = jobs.at(-1);
      if (setting && job) {
        if (setting[1] === 'out') job.out = setting[2];
        if (setting[1] === 'dir') job.dir = setting[2];
        if (setting[1] === 'header') job.headers.push(setting[2]);
      } else if (line.trim() && !line.startsWith('#'))
        jobs.push({ url: line.trim().split('\t')[0], headers: [] });
    }
  if (!jobs.length)
    throw new Fatal(
      "Specify at least one URL.\nUsage: aria2c [OPTIONS] [URI | MAGNET | TORRENT_FILE | METALINK_FILE]...\nSee 'aria2c -h'.",
      1,
      false
    );
  const results: string[] = [];
  let status = 0;
  for (const { url, out, dir, headers } of jobs) {
    if (/^magnet:|\.torrent$/.test(url))
      throw new Fatal('[mirrorworld] BitTorrent does not exist on this machine.', 1, false);
    const id = crypto.randomUUID().slice(0, 6);
    const name =
      out ?? (basename(new URL(/^\w+:/.test(url) ? url : `http://${url}`).pathname) || 'index.html');
    const folder = p.path(dir ?? (typeof opts.d === 'string' ? opts.d : '.'));
    const path = name.startsWith('/') ? name : `${folder}/${name}`;
    const started = performance.now();
    const code = await p.exec([
      'curl',
      '-fsSL',
      '--create-dirs',
      ...[...(all.header ?? []), ...headers].flatMap((h) => ['-H', h]),
      ...(typeof opts.U === 'string' ? ['-A', opts.U] : []),
      '-o',
      path,
      url
    ]);
    const size = code ? 0 : ((await p.fs.stat(path))?.size ?? 0);
    const speed = size / Math.max(0.001, (performance.now() - started) / 1000);
    if (code) status = code === 22 ? 3 : code === 6 ? 19 : 1;
    if (!opts.q)
      p.line(
        code
          ? `\n${stamp(p.host, '%m/%d %H:%M:%S')} [ERROR] CUID#7 - Download aborted. URI=${url}`
          : `\n${stamp(p.host, '%m/%d %H:%M:%S')} [NOTICE] Download complete: ${path}`
      );
    results.push(`${id}|${code ? 'ERR ' : 'OK  '}|${`${human(speed)}iB/s`.padStart(11)}|${path}`);
  }
  if (!opts.q)
    p.line(
      `\nDownload Results:\ngid   |stat|avg speed  |path/URI\n======+====+===========+=======================================================\n${results.join('\n')}\n\nStatus Legend:\n${status ? '(ERR):error occurred.' : '(OK):download completed.'}`
    );
  return status;
};
export const axel: Program = async (p) => {
  const { opts, rest } = options(p, 'n:o:s:H:U:aqvkcVT:', {
    'num-connections:': 'n',
    'output:': 'o',
    quiet: 'q',
    alternate: 'a',
    'header:': 'H'
  });
  if (!rest[0]) throw new Fatal('Usage: axel [options] url1 [url2] [url...]', 1, false);
  const out = typeof opts.o === 'string' ? opts.o : basename(new URL(rest[0]).pathname) || 'default';
  if (!opts.q) p.line(`Initializing download: ${rest[0]}`);
  const code = await p.exec(['curl', '-fsSL', '-o', out, rest[0]]);
  if (code) return 1;
  const size = (await p.fs.stat(p.path(out)))?.size ?? 0;
  if (!opts.q)
    p.line(
      `File size: ${human(size)}iB (${size} bytes)\nOpening output file ${out}\n\nDownloaded ${human(size)}iB.`
    );
};

/* ---------------------------------------------------------- yq ----------------------------------------------------- */

const PLAIN = /^[A-Za-z_/][\w ./@%+-]*$/;
const scalar = (value: Yaml): string => {
  if (typeof value !== 'string') return value === null ? 'null' : String(value);
  return PLAIN.test(value) && !/^(true|false|yes|no|on|off|null|y|n)$/i.test(value) && !/\s$/.test(value)
    ? value
    : /^[^'\\\n]*$/.test(value)
      ? `'${value}'`
      : JSON.stringify(value);
};
function printYaml(value: Yaml, indent = ''): string {
  if (Array.isArray(value)) {
    if (!value.length) return `${indent}[]\n`;
    return value
      .map((one) =>
        one !== null && typeof one === 'object' && Object.keys(one).length
          ? `${indent}- ${printYaml(one, `${indent}  `).slice(indent.length + 2)}`
          : `${indent}- ${printYaml(one).trimStart()}`
      )
      .join('');
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.entries(value);
    if (!keys.length) return `${indent}{}\n`;
    return keys
      .map(([key, one]) =>
        one !== null && typeof one === 'object' && Object.keys(one).length
          ? `${indent}${scalar(key)}:\n${printYaml(one, Array.isArray(one) ? indent : `${indent}  `)}`
          : `${indent}${scalar(key)}: ${printYaml(one).trimStart()}`
      )
      .join('');
  }
  return `${indent}${scalar(value)}\n`;
}
/** The yq of Ubuntu: YAML into JSON, and jq does the rest. */
export const yq: Program = async (p) => {
  if (p.args[0] === '--version') return p.line('yq 3.1.0');
  const words = p.args.filter((a) => !/^(-y|-Y|--yaml-output|--yaml-roundtrip|-i|--in-place)$/.test(a));
  const yamlOut = words.length < p.args.length;
  const place = p.args.some((a) => /^(-i|--in-place)$/.test(a));
  const spare = new Set(['--arg', '--argjson', '--slurpfile', '--rawfile', '--indent']);
  const flags: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < words.length; i++) {
    if (spare.has(words[i]))
      flags.push(words[i], words[++i], ...(words[i - 1] === '--indent' ? [] : [words[++i]]));
    else if (words[i].startsWith('-') && words[i] !== '-') flags.push(words[i]);
    else rest.push(words[i]);
  }
  const [filter, ...files] = rest;
  if (filter === undefined) throw new Fatal('usage: yq [options] <jq filter> [YAML file...]', 2, false);
  for (const file of files.length ? files : ['-']) {
    let json = '';
    try {
      const text = file === '-' ? await p.race(p.stdin.text()) : await p.textOf(file);
      for (const part of text.split(/^---(?:\s.*)?$/m))
        if (part.trim()) json += `${JSON.stringify(parseYaml(part))}\n`;
    } catch (error) {
      if (!(error instanceof YamlError) && !(error instanceof FsError)) throw error;
      throw new Fatal(
        `Error running jq: ${error instanceof YamlError ? `ScannerError: ${error.message}` : reason(error)}.`
      );
    }
    if (!yamlOut) {
      const code = await p.exec(['jq', ...flags, filter], { stdin: new TextReader(json) });
      if (code) return code;
      continue;
    }
    const temporary = `/tmp/yq.${crypto.randomUUID().slice(0, 8)}`;
    await p.fs.write(temporary, json);
    try {
      const made = new Capture();
      const code = await p.exec(['jq', '-c', ...flags, filter, temporary], { stdout: made });
      if (code) return code;
      const yaml = made.text
        .split('\n')
        .filter(Boolean)
        .map((line) => printYaml(JSON.parse(line) as Yaml))
        .join('---\n');
      if (place && file !== '-') await p.fs.write(p.path(file), yaml);
      else p.out(yaml);
    } finally {
      await p.fs.rm(temporary).catch(() => undefined);
    }
  }
};

/* --------------------------------------------------------- system -------------------------------------------------- */

const date = (p: Proc): string => stamp(p.host, '%m/%d/%y');
const head = (p: Proc): string =>
  `Linux ${p.host.kernel} (${p.host.name}) \t${date(p)} \t_x86_64_\t(${p.host.vcpus} CPU)\n`;
/** Share of all processors in use, from what is running here. */
const busy = (p: Proc): number => Math.min(99.5, (p.host.loadAverage()[0] / p.host.vcpus) * 100);
async function repeated(p: Proc, show: () => Promise<void> | void): Promise<void> {
  const [every, count] = p.args.filter((a) => /^\d+$/.test(a)).map(Number);
  for (let i = 1; ; i++) {
    await show();
    if (!every || (count && i >= count)) return;
    await p.sleep(every * 1000);
  }
}
export const mpstat: Program = async (p) => {
  p.line(head(p));
  await repeated(p, () => {
    const user = busy(p);
    const cell = (n: number): string => n.toFixed(2).padStart(7);
    p.line(
      `${stamp(p.host, '%H:%M:%S')}     CPU    %usr   %nice    %sys %iowait    %irq   %soft  %steal  %guest  %gnice   %idle\n${stamp(p.host, '%H:%M:%S')}     all ${[user * 0.96, 0, user * 0.04, 0, 0, 0, 0, 0, 0, 100 - user].map(cell).join(' ')}`
    );
  });
};
export const iostat: Program = async (p) => {
  p.line(head(p));
  await repeated(p, () => {
    const user = busy(p);
    const cell = (n: number, width = 8): string => n.toFixed(2).padStart(width);
    p.line(
      `avg-cpu:  %user   %nice %system %iowait  %steal   %idle\n        ${[user * 0.96, 0, user * 0.04, 0, 0, 100 - user].map((n) => cell(n)).join('')}\n`
    );
    p.line('Device             tps    kB_read/s    kB_wrtn/s    kB_dscd/s    kB_read    kB_wrtn    kB_dscd');
    // What a file system of this world was read is not counted, and nothing is made up for it.
    for (const name of ['nvme0n1'])
      p.line(
        `${name.padEnd(12)}${cell(0, 10)}${cell(0, 13)}${cell(0, 13)}${cell(0, 13)}${'0'.padStart(11)}${'0'.padStart(11)}${'0'.padStart(11)}`
      );
    p.line();
  });
};

export const udevadm: Program = async (p) => {
  const [verb, ...args] = p.args;
  if (!verb) throw new Fatal('missing command');
  if (/^(settle|test-builtin)$/.test(verb)) return 0;
  if (/^(trigger|control)$/.test(verb)) {
    if (p.uid)
      throw new Fatal(
        `${verb === 'trigger' ? 'Failed to write to udev' : 'Failed to send request'}: Permission denied`,
        1,
        false
      );
    return 0;
  }
  if (verb === 'info') {
    const name = args.at(-1) ?? '';
    const path = name.startsWith('/dev/') ? name : `/dev/${name}`;
    const stat = await p.fs.stat(path);
    if (!stat || !/^(char|block)$/.test(stat.type))
      throw new Fatal(`Unknown device "${name}": No such device`);
    const [major, minor] = (stat.device ?? '0, 0').split(', ');
    return p.line(
      `E: DEVNAME=${path}\nE: DEVTYPE=${/\dp\d+$|[a-z]\d+$/.test(path) ? 'partition' : 'disk'}\nE: MAJOR=${major}\nE: MINOR=${minor}\nE: SUBSYSTEM=${stat.type === 'block' ? 'block' : 'char'}`
    );
  }
  throw new Fatal(`Unknown command ${verb}`);
};

export const wall: Program = async (p) => {
  const { opts, rest } = options(p, 'g:nt:', { nobanner: 'n', 'timeout:': 't', 'group:': 'g' });
  const text = rest.length ? rest.join(' ') : (await p.race(p.stdin.text())).trimEnd();
  p.err(
    opts.n
      ? `${text}\n`
      : `\nBroadcast message from ${p.user}@${p.host.name} (${p.tty?.name ?? 'somewhere'}) (${stamp(p.host, '%a %b %e %H:%M:%S %Y')}):\n\n${text}\n\n`
  );
};
export const mesg: Program = (p) => {
  if (!p.tty) {
    p.err('mesg: ttyname failed: Inappropriate ioctl for device\n');
    return 2;
  }
  if (!p.args.length) p.line('is y');
  return 0;
};

/** The server's half of ssh: only the checks of its settings, the service runs under systemd. */
export const sshd: Program = async (p) => {
  const { opts } = options(p, 'tTD46def:p:o:h:E:qiC:');
  if (p.uid && !opts.t && !opts.T) throw new Fatal('sshd: no hostkeys available -- exiting.', 1, false);
  const file = typeof opts.f === 'string' ? p.path(opts.f) : '/etc/ssh/sshd_config';
  const names = [file, ...(await p.fs.list('/etc/ssh/sshd_config.d').catch(() => [])).map((s) => s.path)];
  const set = new Map<string, string>([
    ['port', '22'],
    ['permitrootlogin', 'without-password'],
    ['passwordauthentication', 'yes'],
    ['pubkeyauthentication', 'yes'],
    ['maxsessions', '10'],
    ['usepam', 'yes']
  ]);
  const seen = new Set<string>();
  for (const name of names) {
    const text = await p.fs.readText(name).catch((error: unknown) => {
      throw new Fatal(`${name}: ${reason(error)}`, 1, false);
    });
    for (const [i, raw] of text.split('\n').entries()) {
      const [key, ...value] = raw.replace(/^\s+|\s+$/g, '').split(/\s*=\s*|\s+/);
      if (!key || key.startsWith('#')) continue;
      if (!/^[A-Za-z][A-Za-z0-9]+$/.test(key))
        throw new Fatal(
          `${name}: line ${i + 1}: Bad configuration option: ${key}\n${name}: terminating, 1 bad configuration options`,
          255,
          false
        );
      if (!value.length) throw new Fatal(`${name} line ${i + 1}: missing argument.`, 255, false);
      if (!seen.has(key.toLowerCase())) set.set(key.toLowerCase(), value.join(' '));
      seen.add(key.toLowerCase());
    }
  }
  if (opts.T) for (const [key, value] of set) p.line(`${key} ${value}`);
  if (opts.t || opts.T) return 0;
  if (isListening(p.host, 22)) {
    p.err('Bind to 0.0.0.0 port 22 failed: Address already in use.\nCannot bind any address.\n');
    return 255;
  }
  throw new Fatal('[mirrorworld] Start it with: sudo systemctl start ssh', 1, false);
};

/** The program behind `git lfs`. */
export const gitLfs: Program = (p) => p.exec(['git', 'lfs', ...p.args]);

const SNAPS =
  'Name    Version         Rev    Tracking       Publisher    Notes\ncore22  20260612        2411   latest/stable  canonical**  base\nlxd     5.21.4-8caf727  36558  5.21/stable/…  canonical**  -\nsnapd   2.71            25202  latest/stable  canonical**  snapd';
export const snap: Program = (p) => {
  const [verb, ...rest] = p.args.filter((a) => !a.startsWith('-'));
  if (!verb || verb === 'help')
    return p.line(
      'The snap command lets you install, configure, refresh and remove snaps.\n\nUsage: snap <command> [<options>...]'
    );
  if (verb === 'version')
    return p.line('snap    2.71\nsnapd   2.71\nseries  16\nubuntu  24.04\nkernel  ' + p.host.kernel);
  if (verb === 'list') return p.line(SNAPS);
  if (/^(wait|changes|warnings|services)$/.test(verb)) return 0;
  if (p.uid) throw new Fatal('error: access denied (try with sudo)', 1, false);
  p.err(
    `error: cannot ${verb === 'install' ? `install ${rest.map((r) => `"${r}"`).join(', ') || 'zero snaps'}` : `${verb}`}: persistent network error: the snap store is not part of this world\n[mirrorworld] Many programs come from apt, pip or an installer script as well.\n`
  );
  return 1;
};

/** What systemd makes of a path so that it can be the name of a unit. */
export const systemdEscape: Program = (p) => {
  const { opts, rest } = options(p, 'pum', {
    path: 'p',
    unescape: 'u',
    'suffix:': 'suffix',
    'template:': 'template',
    mangle: 'm'
  });
  const text = (name: string): string => {
    if (opts.u) {
      const plain = name
        .replace(/-/g, '/')
        .replace(/\\x([0-9a-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
      return opts.p ? `/${plain}` : plain;
    }
    const path = opts.p ? name.replace(/\/+/g, '/').replace(/^\/|\/$/g, '') : name;
    if (opts.p && !path) return '-';
    return [...toBytes(path)]
      .map((b, i) => {
        const c = String.fromCharCode(b);
        if (c === '/') return '-';
        return /[\w:]/.test(c) || (c === '.' && i) ? c : `\\x${b.toString(16).padStart(2, '0')}`;
      })
      .join('');
  };
  p.line(
    rest
      .map((name) =>
        typeof opts.template === 'string'
          ? opts.template.replace('@', `@${text(name)}`)
          : `${text(name)}${typeof opts.suffix === 'string' ? `.${opts.suffix}` : ''}`
      )
      .join(' ')
  );
};

/** setarch, linux64, systemd-inhibit, run-one: they start the command that stands behind them. */
export const passOn: Program = (p) => {
  const args = [...p.args];
  while (args[0]?.startsWith('-')) {
    const [flag] = args.splice(0, 1);
    if (flag === '--') break;
  }
  // The kind of processor may come before the options or after them.
  if (p.name === 'setarch' && /^(x86_64|i\d86|linux(32|64)|aarch64|arm64)$/.test(args[0] ?? '')) {
    args.splice(0, 1);
    while (args[0]?.startsWith('-')) args.splice(0, 1);
  }
  return p.exec(args.length ? args : ['sh']);
};
