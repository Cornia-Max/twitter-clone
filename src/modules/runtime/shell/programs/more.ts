import { Fatal, options } from '../host/proc';
import { toBytes } from '../host/streams';
import { packedWith, unpackWith } from './packers';
import { visitsTo } from './openssh/logins';
import { stamp } from './util';
import type { Proc, Program } from '../host/proc';

const root = (p: Proc, text: string, status = 1): void => {
  if (p.uid && p.host.kind !== 'phone') throw new Fatal(text, status, false);
};

/* ----------------------------------------------------------- locale ------------------------------------------------- */

const enabled = async (p: Proc): Promise<string[]> =>
  (await p.fs.readText('/etc/locale.gen').catch(() => ''))
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => l.trim());
export const localeGen: Program = async (p) => {
  root(p, `/usr/sbin/locale-gen: 5: cannot create /var/lib/locales/supported.d/local: Permission denied`);
  const names = p.args.filter((a) => !a.startsWith('-'));
  if (names.length) {
    let text = await p.fs.readText('/etc/locale.gen').catch(() => '');
    for (const name of names) {
      const full = name.includes('.') ? name : `${name}.UTF-8`;
      if (!/^[a-z]{2,3}(_[A-Z]{2})?(\.[\w-]+)?(@\w+)?$/i.test(name))
        throw new Fatal(`Error: '${name}' is not a supported language or locale`, 1, false);
      const line = `${full} UTF-8`;
      const off = new RegExp(`^#\\s*${line.replace(/\./g, '\\.')}\\s*$`, 'm');
      if (off.test(text)) text = text.replace(off, line);
      else if (!text.split('\n').includes(line))
        text += `${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`;
    }
    await p.fs.save('/etc/locale.gen', text);
  }
  p.line('Generating locales (this might take a while)...');
  const list = await enabled(p);
  for (const line of list) {
    p.out(`  ${line.split(' ')[0]}...`);
    await p.sleep(700);
    p.line(' done');
  }
  p.host.update(
    (r) => void (r.kernel = { ...r.kernel, 'unit:locales': list.map((l) => l.split(' ')[0]).join(' ') })
  );
  p.line('Generation complete.');
};
export const updateLocale: Program = async (p) => {
  root(p, '*** update-locale: Error: cannot open /etc/default/locale: Permission denied');
  const have = [
    ...(p.host.record.kernel?.['unit:locales'] ?? '').split(' '),
    'C.UTF-8',
    'C',
    'POSIX',
    'en_US.UTF-8'
  ];
  let text = await p.fs.readText('/etc/default/locale').catch(() => '');
  if (p.args.includes('--reset')) text = '';
  for (const arg of p.args) {
    const set = /^([A-Z_]+)(?:=(.*))?$/.exec(arg);
    if (!set) continue;
    const plain = (t: string): string => t.replace(/utf-?8/i, 'UTF-8');
    if (set[2] && set[1] !== 'LANGUAGE' && !have.some((h) => plain(h) === plain(set[2])))
      throw new Fatal('*** update-locale: Error: invalid locale settings:  ' + arg, 1, false);
    text = text
      .split('\n')
      .filter((l) => l && !l.startsWith(`${set[1]}=`))
      .concat(set[2] ? [`${set[1]}=${set[2]}`] : [])
      .join('\n');
  }
  await p.fs.save('/etc/default/locale', `${text.trim()}\n`);
};
export const locale: Program = (p) => {
  if (p.args[0] === '-a')
    return p.line(
      [
        ...new Set([
          'C',
          'C.utf8',
          ...(p.host.kind === 'owned' ? ['en_US.utf8'] : []),
          ...(p.host.record.kernel?.['unit:locales'] ?? '')
            .split(' ')
            .filter(Boolean)
            .map((l) => l.replace('UTF-8', 'utf8')),
          'POSIX'
        ])
      ].join('\n')
    );
  if (p.args[0] === 'charmap')
    return p.line(
      /utf-?8/i.test(p.env.LC_ALL || p.env.LC_CTYPE || p.env.LANG || '') ? 'UTF-8' : 'ANSI_X3.4-1968'
    );
  const lang = p.env.LANG ?? '';
  const all = p.env.LC_ALL ?? '';
  p.line(`LANG=${lang}\nLANGUAGE=${p.env.LANGUAGE ?? ''}`);
  for (const key of [
    'CTYPE',
    'NUMERIC',
    'TIME',
    'COLLATE',
    'MONETARY',
    'MESSAGES',
    'PAPER',
    'NAME',
    'ADDRESS',
    'TELEPHONE',
    'MEASUREMENT',
    'IDENTIFICATION'
  ])
    p.line(
      p.env[`LC_${key}`] && !all ? `LC_${key}=${p.env[`LC_${key}`]}` : `LC_${key}="${all || lang || 'POSIX'}"`
    );
  p.line(`LC_ALL=${all}`);
};

/* ------------------------------------------------------- administration --------------------------------------------- */

export const updateCaCertificates: Program = async (p) => {
  root(
    p,
    '/usr/sbin/update-ca-certificates: 101: cannot create /etc/ssl/certs/ca-certificates.crt.new: Permission denied',
    2
  );
  const extra: string[] = [];
  for await (const { stat } of p.fs.walk('/usr/local/share/ca-certificates'))
    if (stat.path.endsWith('.crt')) extra.push(stat.path);
  const known = new Set((p.host.record.kernel?.['unit:certs'] ?? '').split(' ').filter(Boolean));
  const added = extra.filter((e) => !known.has(e)).length;
  const removed = [...known].filter((e) => !extra.includes(e)).length;
  p.host.update((r) => void (r.kernel = { ...r.kernel, 'unit:certs': extra.join(' ') }));
  await p.sleep(400);
  p.line(
    `Updating certificates in /etc/ssl/certs...\n${added} added, ${removed} removed; done.\nRunning hooks in /etc/ca-certificates/update.d...\ndone.`
  );
};
export const updateRcD: Program = (p) => {
  const [name, verb] = p.args.filter((a) => !a.startsWith('-'));
  if (!name || !verb)
    throw new Fatal(
      'usage: update-rc.d [-f] <basename> remove\n       update-rc.d [-f] <basename> defaults\n       update-rc.d [-f] <basename> defaults-disabled\n       update-rc.d <basename> disable|enable [S|2|3|4|5]',
      1,
      false
    );
  root(p, 'update-rc.d: error: Permission denied');
  return p.exec([
    'systemctl',
    '--quiet',
    verb === 'remove' || verb === 'disable' ? 'disable' : 'enable',
    name
  ]);
};
export const invokeRcD: Program = (p) => {
  const [name, verb] = p.args.filter((a) => !a.startsWith('-'));
  return p.exec(['service', name ?? '', verb ?? 'status']);
};
export const dpkgReconfigure: Program = async (p) => {
  root(p, '/usr/sbin/dpkg-reconfigure must be run as root');
  const name = p.args.filter((a, i) => !a.startsWith('-') && !/^-[fpu]$/.test(p.args[i - 1] ?? '')).at(-1);
  if (!name) throw new Fatal('dpkg-reconfigure: please specify a package to reconfigure', 1, false);
  if (
    !p.host.hasPackage(name) &&
    !/^(tzdata|locales|debconf|console-setup|keyboard-configuration|unattended-upgrades|openssh-server)$/.test(
      name
    )
  )
    throw new Fatal(
      `dpkg-query: package '${name}' is not installed and no information is available\nUse dpkg --info (= dpkg-deb --info) to examine archive files.\n/usr/sbin/dpkg-reconfigure: ${name} is not installed`,
      1,
      false
    );
  if (name === 'locales') return localeGen(p);
  if (name === 'tzdata')
    p.line(
      `\nCurrent default time zone: '${(await p.fs.readText('/etc/timezone').catch(() => 'Etc/UTC')).trim()}'\nLocal time is now:      ${stamp(p.host, '%a %b %e %H:%M:%S %Z %Y')}.\nUniversal Time is now:  ${stamp(p.host, '%a %b %e %H:%M:%S')} UTC ${stamp(p.host, '%Y')}.\n`
    );
};
export const needrestart: Program = (p) =>
  p.line(
    'Scanning processes...\nScanning linux images...\n\nRunning kernel seems to be up-to-date.\n\nNo services need to be restarted.\n\nNo containers need to be restarted.\n\nNo user sessions are running outdated binaries.'
  );
export const unattendedUpgrade: Program = (p) => {
  root(p, 'You need to be root to run this application');
};

/* ----------------------------------------------------------- facts --------------------------------------------------- */

export const last: Program = (p) => {
  const user = p.user === 'root' ? p.host.user : p.user;
  const others = visitsTo(p.host)
    .reverse()
    .map(({ user: who, from, at, seenAt, open }, i) => {
      const minutes = Math.max(1, Math.round((seenAt - at) / 60_000));
      const long = `(${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')})`;
      return `${who.padEnd(8)} ${`pts/${5 + (i % 4)}`.padEnd(12)} ${from.padEnd(16)} ${stamp(p.host, '%a %b %e %H:%M', at)}   ${open ? 'still logged in' : `- ${stamp(p.host, '%H:%M', at + minutes * 60_000)}  ${long}`}\n`;
    })
    .join('');
  p.line(
    `${user.padEnd(8)} pts/0        10.0.0.1         ${stamp(p.host, '%a %b %e %H:%M')}   still logged in\n${others}reboot   system boot  ${p.host.kernel.slice(0, 16).padEnd(16)} ${stamp(p.host, '%a %b %e %H:%M', p.host.bootedAt)}   still running\n\nwtmp begins ${stamp(p.host, '%a %b %e %H:%M:%S %Y', p.host.bootedAt)}`
  );
};
export const logname: Program = (p) => p.line(p.host.user);
export const hostid: Program = (p) => p.line('007f0101');
export const dnsdomainname: Program = () => 0;
export const pstree: Program = (p) => {
  const pids = p.args.some((a) => /^-\w*p/.test(a));
  const all = p.host.processList();
  const label = (e: (typeof all)[number]): string =>
    `${(e.command.split(' ')[0].split('/').pop() ?? '').replace(/^-/, '')}${pids ? `(${e.pid})` : ''}`;
  const others = all.filter((e) => e.pid !== 1 && !e.command.startsWith('['));
  const head = `systemd${pids ? '(1)' : ''}`;
  others.forEach((e, i) =>
    p.line(
      `${i ? ' '.repeat(head.length) : head}-${others.length === 1 ? '-' : i === 0 ? '+' : i === others.length - 1 ? '`' : '|'}-${label(e)}`
    )
  );
  if (!others.length) p.line(head);
};
export const pwdx: Program = (p) => {
  let status = 0;
  for (const pid of p.args) {
    const found = p.host.processList().find((e) => String(e.pid) === pid.replace(/^\/proc\//, ''));
    if (found) p.line(`${pid}: ${p.host.home}`);
    else {
      p.err(`${pid}: No such process\n`);
      status = 1;
    }
  }
  return status;
};

/* ---------------------------------------------------------- checksums ------------------------------------------------- */

const IV = [
  0x6a09e667f3bcc908n,
  0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn,
  0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n,
  0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn,
  0x5be0cd19137e2179n
];
const SIGMA = [
  '0123456789abcdef',
  'ea489fd61c02b753',
  'b8c052fdae367194',
  '7931dcbe265a40f8',
  '9057fe342d1a6c8b',
  '2c6a0b834d75fe19',
  'c51fed4a0763928b',
  'db7ec13950f4862a',
  '6fe9b308c2d714a5',
  'a2847615fb9e3cd0'
].map((row) => [...row].map((c) => Number.parseInt(c, 16)));
/** BLAKE2b, RFC 7693. */
export function blake2b(data: Uint8Array, size = 64): string {
  const M = 0xffffffffffffffffn;
  const h = [...IV];
  h[0] ^= 0x01010000n ^ BigInt(size);
  const turn = (x: bigint, n: bigint): bigint => ((x >> n) | (x << (64n - n))) & M;
  const blocks = Math.max(1, Math.ceil(data.length / 128));
  for (let b = 0; b < blocks; b++) {
    const last = b === blocks - 1;
    const chunk = new Uint8Array(128);
    chunk.set(data.subarray(b * 128, b * 128 + 128));
    const view = new DataView(chunk.buffer);
    const m = Array.from({ length: 16 }, (_, i) => view.getBigUint64(i * 8, true));
    const v = [...h, ...IV];
    v[12] ^= BigInt(last ? data.length : (b + 1) * 128);
    if (last) v[14] ^= M;
    const mix = (a: number, b2: number, c: number, d: number, x: bigint, y: bigint): void => {
      v[a] = (v[a] + v[b2] + x) & M;
      v[d] = turn(v[d] ^ v[a], 32n);
      v[c] = (v[c] + v[d]) & M;
      v[b2] = turn(v[b2] ^ v[c], 24n);
      v[a] = (v[a] + v[b2] + y) & M;
      v[d] = turn(v[d] ^ v[a], 16n);
      v[c] = (v[c] + v[d]) & M;
      v[b2] = turn(v[b2] ^ v[c], 63n);
    };
    for (let r = 0; r < 12; r++) {
      const s = SIGMA[r % 10];
      mix(0, 4, 8, 12, m[s[0]], m[s[1]]);
      mix(1, 5, 9, 13, m[s[2]], m[s[3]]);
      mix(2, 6, 10, 14, m[s[4]], m[s[5]]);
      mix(3, 7, 11, 15, m[s[6]], m[s[7]]);
      mix(0, 5, 10, 15, m[s[8]], m[s[9]]);
      mix(1, 6, 11, 12, m[s[10]], m[s[11]]);
      mix(2, 7, 8, 13, m[s[12]], m[s[13]]);
      mix(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  }
  const out = new Uint8Array(64);
  const view = new DataView(out.buffer);
  h.forEach((word, i) => view.setBigUint64(i * 8, word, true));
  return [...out.subarray(0, size)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const sums =
  (digest: (data: Uint8Array, size: number) => string): Program =>
  async (p) => {
    const { opts, rest } = options(p, 'l:cbt', {
      'length:': 'l',
      check: 'c',
      status: 'status',
      quiet: 'quiet',
      binary: 'b',
      text: 't'
    });
    const size = Number(opts.l ?? 512) / 8 || 64;
    if (opts.c) {
      let bad = 0;
      let read = 0;
      for await (const { reader } of p.inputs(rest))
        for await (const line of reader.lines()) {
          const [, sum, name] = /^([0-9a-f]{8,})\s[ *](.+)$/.exec(line) ?? [];
          if (!name) continue;
          read++;
          const data = await p.fs.read(p.path(name)).catch(() => null);
          const ok = !!data && digest(data, sum.length / 2) === sum;
          if (!ok) bad++;
          if (!opts.status && !(ok && opts.quiet))
            p.line(`${name}: ${ok ? 'OK' : data ? 'FAILED' : 'FAILED open or read'}`);
        }
      if (!read) throw new Fatal(`${rest[0] ?? '-'}: no properly formatted checksum lines found`);
      if (bad && !opts.status) p.warn(`WARNING: ${bad} computed checksum${bad > 1 ? 's' : ''} did NOT match`);
      return bad ? 1 : 0;
    }
    for await (const { name, reader } of p.inputs(rest))
      p.line(`${digest(await reader.bytes(), size)}  ${name}`);
  };
export const b2sum = sums(blake2b);
export const sha224sum = sums((data) => sha224(data));
/** SHA-224 (FIPS 180-4). The browser has the other sizes, not this one. */
export function sha224(data: Uint8Array): string {
  const roots: number[] = [];
  for (let n = 2; roots.length < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (prime) roots.push(Math.floor((Math.cbrt(n) % 1) * 2 ** 32));
  }
  const h = [0xc1059ed8, 0x367cd507, 0x3070dd17, 0xf70e5939, 0xffc00b31, 0x68581511, 0x64f98fa7, 0xbefa4fa4];
  const size = Math.ceil((data.length + 9) / 64) * 64;
  const all = new Uint8Array(size);
  all.set(data);
  all[data.length] = 0x80;
  const view = new DataView(all.buffer);
  view.setBigUint64(size - 8, BigInt(data.length) * 8n);
  const turn = (x: number, n: number): number => (x >>> n) | (x << (32 - n));
  const w = new Array<number>(64);
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) {
        w[i] = view.getUint32(at + i * 4);
        continue;
      }
      const [a, b] = [w[i - 15], w[i - 2]];
      w[i] =
        (w[i - 16] +
          (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) +
          w[i - 7] +
          (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10))) >>>
        0;
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const one =
        (k + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + roots[i] + w[i]) >>> 0;
      const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      [k, g, f, e, d, c, b, a] = [g, f, e, (d + one) >>> 0, c, b, a, (one + two) >>> 0];
    }
    [a, b, c, d, e, f, g, k].forEach((x, i) => (h[i] = (h[i] + x) >>> 0));
  }
  return h
    .slice(0, 7)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}
export const shasum: Program = (p) => {
  const { opts, rest } = options(p, 'a:cbtsq', {
    'algorithm:': 'a',
    check: 'c',
    binary: 'b',
    status: 's',
    quiet: 'q'
  });
  const kind = String(opts.a ?? '1');
  if (!/^(1|224|256|384|512)$/.test(kind))
    throw new Fatal(`shasum: Unrecognized algorithm\nType shasum -h for help`, 1, false);
  return p.exec([`sha${kind}sum`, ...(opts.c ? ['-c'] : []), ...(opts.s ? ['--status'] : []), ...rest]);
};
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const base32: Program = async (p) => {
  const { opts, rest } = options(p, 'diw:', { decode: 'd', 'ignore-garbage': 'i', 'wrap:': 'w' });
  for await (const { reader } of p.inputs(rest.slice(0, 1))) {
    const data = toBytes(await reader.bytes());
    if (opts.d) {
      const text = new TextDecoder().decode(data).replace(/[\s=]+/g, '');
      if (!/^[A-Z2-7]*$/.test(text)) throw new Fatal('invalid input');
      const out: number[] = [];
      let bits = 0;
      let have = 0;
      for (const c of text) {
        bits = (bits << 5) | ALPHABET.indexOf(c);
        have += 5;
        if (have >= 8) {
          have -= 8;
          out.push((bits >> have) & 255);
          bits &= (1 << have) - 1;
        }
      }
      p.out(Uint8Array.from(out));
      continue;
    }
    let out = '';
    let bits = 0;
    let have = 0;
    for (const byte of data) {
      bits = (bits << 8) | byte;
      have += 8;
      while (have >= 5) {
        have -= 5;
        out += ALPHABET[(bits >> have) & 31];
        bits &= (1 << have) - 1;
      }
    }
    if (have) out += ALPHABET[(bits << (5 - have)) & 31];
    out = out.padEnd(Math.ceil(out.length / 8) * 8, '=');
    const width = opts.w === undefined ? 76 : Number(opts.w);
    p.out(width ? `${out.replace(new RegExp(`.{1,${width}}`, 'g'), '$&\n')}` : out);
  }
};

/* ------------------------------------------------------- compressed texts --------------------------------------------- */

/** zgrep, zless and the others: the plain program with what the files contain. */
export const zfile: Program = async (p) => {
  const tool = p.name.replace(/^(bz|xz|zstd|z)/, '');
  const words: string[] = [];
  const temporary: string[] = [];
  let pattern = /grep/.test(tool);
  for (const [i, arg] of p.args.entries()) {
    if (arg.startsWith('-') || (pattern && !p.args.slice(0, i).some((a) => /^-[ef]/.test(a)))) {
      if (!arg.startsWith('-')) pattern = false;
      words.push(arg);
      continue;
    }
    const data = await p.fs.read(p.path(arg)).catch(() => null);
    const kind = data && packedWith(data);
    if (!data || !kind) {
      words.push(arg);
      continue;
    }
    const copy = `/tmp/${p.name}.${crypto.randomUUID().slice(0, 8)}/${
      arg
        .split('/')
        .pop()
        ?.replace(/\.(gz|xz|bz2|zst)$/, '') ?? 'file'
    }`;
    await p.fs.save(
      copy,
      kind !== 'gzip'
        ? await unpackWith(kind, data)
        : new Uint8Array(
            await new Response(
              new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream('gzip'))
            ).arrayBuffer()
          )
    );
    temporary.push(copy.replace(/\/[^/]*$/, ''));
    words.push(copy);
  }
  try {
    return await p.exec([tool, ...words]);
  } finally {
    for (const dir of temporary) await p.fs.rm(dir).catch(() => undefined);
  }
};
