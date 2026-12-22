import { clock } from '@/kernel/clock';
import { Fatal, options } from '../host/proc';
import { reason } from '../host/errors';
import { human, stamp } from './util';
import type { MountEntry } from '../host/state';
import type { Block } from '../host/storage';
import type { Proc, Program } from '../host/proc';

const KIB = 1024;
const MIB = KIB ** 2;
const GIB = KIB ** 3;

const root = (p: Proc, message: string, status = 1): void => {
  if (p.uid) throw new Fatal(message, status);
};
/** '10G', '512MiB', '100%' of a whole. */
function bytes(text: string, whole = 0, unit = 1): number {
  const m = /^([\d.]+)\s*([kKmMgGtT%]?)(i?[bB])?$/.exec(text);
  if (!m) return NaN;
  if (m[2] === '%') return Math.floor((whole * Number(m[1])) / 100);
  const base = m[3] && !m[3].startsWith('i') ? 1000 : 1024;
  return Math.floor(Number(m[1]) * (m[2] ? base ** ' kmgt'.indexOf(m[2].toLowerCase()) : unit));
}

/* -------------------------------------------------------- lists ---------------------------------------------------- */

type Row = Record<string, string | null | (string | null)[]>;

/** Lines up columns the way util-linux does; `right` ones to the right. The last column is not padded. */
function columns(rows: string[][], right: boolean[]): string[] {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) =>
    r
      .map((cell, i) =>
        right[i] ? cell.padStart(widths[i]) : i === r.length - 1 ? cell : cell.padEnd(widths[i])
      )
      .join(' ')
  );
}

async function blockRow(
  p: Proc,
  b: Block,
  usage: Map<string, { size: number; used: number; avail: number }>,
  inBytes: boolean
): Promise<Row> {
  const { storage } = p.host;
  const content = storage.content(b.name);
  const at = storage
    .mounts()
    .filter((m) => m.device === b.path && !m.root)
    .map((m) => m.at);
  const swapped = storage.record.swaps.some((s) => s.device === b.path);
  const points = swapped ? ['[SWAP]'] : at;
  const show = (n: number): string => (inBytes ? String(n) : human(n));
  const space = usage.get(b.path);
  const virtual = !!p.host.machine?.vm;
  const pttype = storage.record.tables[b.name] ?? (/^(vda|nvme0n1)$/.test(b.name) ? 'gpt' : null);
  const versions: Record<string, string> = {
    ext4: '1.0',
    vfat: 'FAT32',
    linux_raid_member: '1.2',
    swap: '1',
    LVM2_member: 'LVM2 001'
  };
  return {
    NAME: b.name,
    KNAME: b.type === 'lvm' ? `dm-${b.minor}` : b.name,
    PATH: b.path,
    'MAJ:MIN': `${b.major}:${b.minor}`,
    RM: '0',
    SIZE: show(b.size),
    RO: '0',
    TYPE: b.type,
    MOUNTPOINT: points[0] ?? null,
    MOUNTPOINTS: points.length ? points : [null],
    FSTYPE: content?.type ?? null,
    FSVER: content ? (versions[content.type] ?? null) : null,
    LABEL: content?.label ?? null,
    UUID: content?.uuid ?? null,
    FSAVAIL: space ? show(space.avail) : null,
    FSSIZE: space ? show(space.size) : null,
    FSUSED: space ? show(space.used) : null,
    'FSUSE%': space ? `${Math.round((space.used / space.size) * 100)}%` : null,
    PARTUUID: b.type === 'part' ? `${b.parents[0]}-${b.number}` : null,
    PARTLABEL: b.partName ?? null,
    PARTN: b.number ? String(b.number) : null,
    PARTTYPE: b.type === 'part' ? '0fc63daf-8483-4772-8e79-3d69d8477de4' : null,
    PARTTYPENAME: b.type === 'part' ? (content?.type === 'vfat' ? 'EFI System' : 'Linux filesystem') : null,
    PTTYPE: b.type === 'part' ? (storage.record.tables[b.parents[0]] ?? 'gpt') : pttype,
    PTUUID: null,
    PKNAME: b.parents[0] ?? null,
    MODEL: b.model ?? null,
    SERIAL: b.serial ?? null,
    VENDOR: null,
    REV: null,
    WWN: null,
    ROTA: virtual && b.type !== 'loop' && !b.type.startsWith('raid') ? '1' : '0',
    RA: '128',
    SCHED: b.type.startsWith('raid') || b.type === 'lvm' ? null : 'none',
    'RQ-SIZE': '256',
    'PHY-SEC': '512',
    'LOG-SEC': '512',
    'MIN-IO': '512',
    'OPT-IO': '0',
    ALIGNMENT: '0',
    RAND: '0',
    'DISC-GRAN': '512B',
    'DISC-MAX': '2T',
    'DISC-ZERO': '0',
    'DISC-ALN': '0',
    TRAN: virtual ? (b.type === 'disk' ? 'virtio' : null) : b.name.startsWith('nvme') ? 'nvme' : null,
    STATE: null,
    SUBSYSTEMS: virtual ? 'block:virtio:pci' : 'block:nvme:pci',
    HOTPLUG: '0',
    OWNER: 'root',
    GROUP: 'disk',
    MODE: 'brw-rw----',
    HCTL: null,
    ZONED: 'none',
    WSAME: '0B',
    START: b.start ? String(b.start / 512) : null
  };
}
const RIGHT =
  /^(SIZE|FSAVAIL|FSSIZE|FSUSED|FSUSE%|RM|RO|ROTA|RAND|RA|PHY-SEC|LOG-SEC|MIN-IO|OPT-IO|ALIGNMENT|RQ-SIZE|DISC-GRAN|DISC-MAX|DISC-ZERO|DISC-ALN|PARTN|START|HOTPLUG|WSAME)$/;

export const lsblk: Program = async (p) => {
  const { opts, rest } = options(p, 'AaDbde:E:fI:iJlmMNno:OpPrsStT:vVw:x:yz', {
    bytes: 'b',
    nodeps: 'd',
    'exclude:': 'e',
    'include:': 'I',
    fs: 'f',
    ascii: 'i',
    json: 'J',
    list: 'l',
    perms: 'm',
    noheadings: 'n',
    'output:': 'o',
    'output-all': 'O',
    paths: 'p',
    pairs: 'P',
    raw: 'r',
    inverse: 's',
    topology: 't',
    'sort:': 'x',
    all: 'a',
    noempty: 'A',
    version: 'V',
    nvme: 'N',
    'tree?': 'tree'
  });
  if (opts.V) return p.line('lsblk from util-linux 2.39.3');
  const { storage } = p.host;
  let blocks = storage.blocks();
  if (p.host.kind !== 'owned') {
    // A container sees the array its volume lies on and nothing else.
    blocks = (await p.host.disks())
      .filter((d) => d.device !== 'overlay')
      .map((d, i) => ({
        name: `md${i}`,
        path: d.device,
        type: 'raid0',
        size: d.size,
        parents: [],
        major: 9,
        minor: i
      }));
  }
  const usage = new Map<string, { size: number; used: number; avail: number }>();
  for (const d of await p.host.disks())
    usage.set(d.device, { size: d.size, used: d.used, avail: d.size - d.used });
  const all: Record<string, Row> = {};
  for (const b of blocks) {
    all[b.name] = await blockRow(p, b, usage, !!opts.b);
    if (p.host.kind !== 'owned') all[b.name].MOUNTPOINTS = [(all[b.name].MOUNTPOINT = '/workspace')];
  }
  const known = Object.keys(
    Object.values(all)[0] ??
      (await blockRow(
        p,
        { name: '', path: '', type: '', size: 0, parents: [], major: 0, minor: 0 },
        usage,
        false
      ))
  );
  let names = ['NAME', 'MAJ:MIN', 'RM', 'SIZE', 'RO', 'TYPE', 'MOUNTPOINTS'];
  if (opts.f) names = ['NAME', 'FSTYPE', 'FSVER', 'LABEL', 'UUID', 'FSAVAIL', 'FSUSE%', 'MOUNTPOINTS'];
  if (opts.m) names = ['NAME', 'SIZE', 'OWNER', 'GROUP', 'MODE'];
  if (opts.t)
    names = [
      'NAME',
      'ALIGNMENT',
      'MIN-IO',
      'OPT-IO',
      'PHY-SEC',
      'LOG-SEC',
      'ROTA',
      'SCHED',
      'RQ-SIZE',
      'RA',
      'WSAME'
    ];
  if (opts.O) names = known;
  if (typeof opts.o === 'string') {
    const wanted = opts.o
      .replace(/^\+/, '')
      .split(',')
      .map((n) => n.trim().toUpperCase());
    const bad = wanted.find((n) => !known.includes(n));
    if (bad)
      throw new Fatal(`unknown column: ${opts.o.split(',').find((n) => n.trim().toUpperCase() === bad)}`);
    names = opts.o.startsWith('+') ? [...names, ...wanted] : wanted;
  }
  let tops = blocks.filter((b) => !b.parents.length || !blocks.some((o) => b.parents.includes(o.name)));
  let status = 0;
  if (rest.length) {
    tops = [];
    for (const name of rest) {
      const found = storage.find(p.fs.real(p.path(name))) ?? storage.find(name);
      if (found) tops.push(found);
      else {
        p.warn(`${name}: not a block device`);
        status = 32;
      }
    }
  }
  if (typeof opts.I === 'string')
    tops = tops.filter((b) => String(opts.I).split(',').includes(String(b.major)));
  if (typeof opts.e === 'string')
    tops = tops.filter((b) => !String(opts.e).split(',').includes(String(b.major)));
  if (opts.N) tops = tops.filter((b) => b.name.startsWith('nvme'));
  const children = (b: Block): Block[] =>
    opts.d
      ? []
      : opts.s
        ? blocks.filter((o) => b.parents.includes(o.name))
        : blocks.filter((o) => o.parents.includes(b.name));
  if (opts.s && !rest.length) tops = blocks.filter((b) => !blocks.some((o) => o.parents.includes(b.name)));
  const flat = !!(opts.l || opts.r || opts.P);
  const nameOf = (b: Block): string => (opts.p ? b.path : b.name);

  if (opts.J) {
    const value = (row: Row, key: string): unknown => {
      const v = row[key];
      if (/^(RM|RO|ROTA|RAND|HOTPLUG)$/.test(key)) return v === '1';
      if (opts.b && /^(SIZE|FSAVAIL|FSSIZE|FSUSED)$/.test(key)) return v === null ? null : Number(v);
      if (/^(PHY-SEC|LOG-SEC|MIN-IO|OPT-IO|RA|RQ-SIZE|ALIGNMENT|PARTN|START)$/.test(key))
        return v === null ? null : Number(v);
      return v;
    };
    const make = (b: Block): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const key of names) out[key.toLowerCase()] = key === 'NAME' ? nameOf(b) : value(all[b.name], key);
      const below = children(b);
      if (below.length && !opts.l) out.children = below.map(make);
      return out;
    };
    const text = JSON.stringify({ blockdevices: tops.map(make) }, null, 3)
      .replace(/\[\n\s+null\n(\s+)\]/g, '[\n$1    null\n$1]')
      .replace(/\},\n\s+\{/g, '},{');
    p.line(text);
    return status;
  }
  const rows: { b: Block; prefix: string }[] = [];
  const [mid, last, bar] = opts.i ? ['|-', '`-', '| '] : ['├─', '└─', '│ '];
  const visit = (b: Block, prefix: string, tail: string): void => {
    if (flat && rows.some((r) => r.b === b)) return;
    rows.push({ b, prefix });
    const below = children(b);
    below.forEach((c, i) => {
      const end = i === below.length - 1;
      visit(c, flat ? '' : tail + (end ? last : mid), flat ? '' : tail + (end ? '  ' : bar));
    });
  };
  for (const b of tops) visit(b, '', '');
  if (typeof opts.x === 'string') {
    const key = opts.x.toUpperCase();
    rows.sort((a, b) =>
      key === 'SIZE' ? a.b.size - b.b.size : String(all[a.b.name][key]) < String(all[b.b.name][key]) ? -1 : 1
    );
  }
  const cell = (row: { b: Block; prefix: string }, key: string): string => {
    const v = all[row.b.name][key];
    return key === 'NAME'
      ? row.prefix + nameOf(row.b)
      : Array.isArray(v)
        ? v.map((x) => x ?? '').join('\n')
        : (v ?? '');
  };
  if (opts.P) for (const row of rows) p.line(names.map((n) => `${n}="${cell(row, n)}"`).join(' '));
  else if (opts.r) {
    if (!opts.n) p.line(names.join(' '));
    for (const row of rows) p.line(names.map((n) => cell(row, n).replace(/ /g, '\\x20')).join(' '));
  } else {
    const lines = columns(
      [...(opts.n ? [] : [names]), ...rows.map((r) => names.map((n) => cell(r, n)))].concat(
        rows.length || !opts.n ? [] : [names.map(() => '')]
      ),
      names.map((n) => RIGHT.test(n))
    );
    for (const line of lines) p.line(line);
  }
  return status;
};

export const blkid: Program = (p) => {
  const { opts, rest } = options(
    p,
    'c:gkL:U:no:pis:t:wuO:S:h',
    {
      'output:': 'o',
      'match-tag:': 's',
      'match-token:': 't',
      'label:': 'L',
      'uuid:': 'U',
      probe: 'p',
      'cache-file:': 'c'
    },
    { status: 4 }
  );
  const { storage } = p.host;
  // Only root may look at the disks; others get what root found out last.
  let blocks = storage.blocks().filter((b) => storage.content(b.name));
  if (typeof opts.L === 'string' || typeof opts.U === 'string') {
    const found = blocks.find((b) =>
      opts.L ? storage.content(b.name)?.label === opts.L : storage.content(b.name)?.uuid === opts.U
    );
    if (!found) return 2;
    return p.line(found.path);
  }
  if (rest.length)
    blocks = rest
      .map((r) => storage.find(p.fs.real(p.path(r))))
      .filter((b): b is Block => !!b && !!storage.content(b.name));
  if (typeof opts.t === 'string') {
    const [key, value] = opts.t.split('=');
    blocks = blocks.filter((b) => {
      const c = storage.content(b.name);
      return { TYPE: c?.type, UUID: c?.uuid, LABEL: c?.label }[key] === value?.replace(/"/g, '');
    });
  }
  if (!blocks.length) return 2;
  for (const b of blocks) {
    const c = storage.content(b.name);
    if (!c) continue;
    const tags: [string, string][] = [
      ...(c.label && c.type !== 'linux_raid_member' ? ([['LABEL', c.label]] as [string, string][]) : []),
      ['UUID', c.uuid],
      ...(c.type === 'linux_raid_member' ? ([['LABEL', c.label ?? '']] as [string, string][]) : []),
      ...(/^(ext4|xfs)$/.test(c.type)
        ? ([['BLOCK_SIZE', c.type === 'xfs' ? '512' : '4096']] as [string, string][])
        : []),
      ['TYPE', c.type],
      ...(b.type === 'part'
        ? ([['PARTUUID', `${c.uuid.slice(0, 8)}-0${b.number}`]] as [string, string][])
        : [])
    ];
    const shown = tags.filter(([k]) => !opts.s || String(opts.s) === k);
    if (opts.o === 'value') for (const [, v] of shown) p.line(v);
    else if (opts.o === 'device') p.line(b.path);
    else if (opts.o === 'export')
      p.line(`DEVNAME=${b.path}\n${shown.map(([k, v]) => `${k}=${v}`).join('\n')}`);
    else p.line(`${b.path}: ${shown.map(([k, v]) => `${k}="${v}"`).join(' ')}`);
  }
  return 0;
};

/* -------------------------------------------------------- mounts --------------------------------------------------- */

const PSEUDO: [string, string, string, string][] = [
  ['/sys', 'sysfs', 'sysfs', 'rw,nosuid,nodev,noexec,relatime'],
  ['/proc', 'proc', 'proc', 'rw,nosuid,nodev,noexec,relatime'],
  ['/dev', 'udev', 'devtmpfs', 'rw,nosuid,relatime,mode=755,inode64'],
  ['/dev/pts', 'devpts', 'devpts', 'rw,nosuid,noexec,relatime,gid=5,mode=620,ptmxmode=000'],
  ['/dev/shm', 'tmpfs', 'tmpfs', 'rw,nosuid,nodev,inode64'],
  ['/run', 'tmpfs', 'tmpfs', 'rw,nosuid,nodev,noexec,relatime,mode=755,inode64'],
  ['/sys/fs/cgroup', 'cgroup2', 'cgroup2', 'rw,nosuid,nodev,noexec,relatime,nsdelegate,memory_recursiveprot']
];
interface Mounted {
  at: string;
  device: string;
  type: string;
  options: string;
  size?: number;
  used?: number;
}
async function mounted(p: Proc): Promise<Mounted[]> {
  const disks = await p.host.disks();
  const real: Mounted[] =
    p.host.kind === 'owned'
      ? p.host.storage.mounts().map((m) => ({
          at: m.at,
          device: m.root ? `${m.device}[${m.root}]` : m.device,
          type: m.type,
          options: m.options.join(',')
        }))
      : disks.map((d) => ({ at: d.at, device: d.device, type: d.type, options: 'rw,relatime' }));
  for (const m of real) {
    const d = disks.find((x) => x.at === m.at);
    if (d) Object.assign(m, { size: d.size, used: d.used });
  }
  const pseudo = PSEUDO.map(([at, device, type, o]): Mounted => {
    const own = p.host.record.kernel?.[`mount:${at}`];
    return { at, device, type, options: own ? `${o},${own}` : o };
  });
  const top = real.filter((m) => m.at === '/');
  return [...top, ...pseudo, ...real.filter((m) => m.at !== '/')];
}

export const findmnt: Program = async (p) => {
  const { opts, rest } = options(p, 'sFt:T:S:M:o:nrlJPDbCeAfRkmup:N:vxcd:O:iaU', {
    fstab: 's',
    'types:': 't',
    'target:': 'T',
    'source:': 'S',
    'mountpoint:': 'M',
    'output:': 'o',
    noheadings: 'n',
    raw: 'r',
    list: 'l',
    json: 'J',
    pairs: 'P',
    df: 'D',
    bytes: 'b',
    'first-only': 'f',
    evaluate: 'e',
    nofsroot: 'v',
    verify: 'x',
    submounts: 'R',
    real: 'real',
    pseudo: 'pseudo'
  });
  if (opts.x) {
    let bad = 0;
    for (const line of await p.host.storage.fstab())
      if (
        line.type !== 'tmpfs' &&
        line.type !== 'swap' &&
        !p.host.storage.find(line.device) &&
        !line.options.includes('bind')
      ) {
        p.line(`${line.at}\n   [E] unreachable: ${line.device}: No such file or directory`);
        bad++;
      }
    p.line(
      bad
        ? `\n0 parse errors, ${bad} error${bad > 1 ? 's' : ''}, 0 warnings`
        : 'Success, no errors or warnings detected'
    );
    return bad ? 1 : 0;
  }
  let list = opts.s
    ? (await p.host.storage.fstab()).map((l): Mounted => ({
        at: l.at,
        device: l.device,
        type: l.type,
        options: l.options.join(',')
      }))
    : await mounted(p);
  const whole = list;
  const over = (path: string): Mounted | undefined =>
    [...whole]
      .sort((a, b) => b.at.length - a.at.length)
      .find((m) => m.at === '/' || path === m.at || path.startsWith(`${m.at}/`));
  const device = (text: string): string => p.host.storage.find(text)?.path ?? text;
  if (typeof opts.T === 'string') {
    if (!(await p.fs.exists(p.path(opts.T)))) return 1;
    const found = over(p.fs.real(p.path(opts.T)));
    list = found ? [found] : [];
  }
  const target = typeof opts.M === 'string' ? opts.M : undefined;
  if (target) list = list.filter((m) => m.at === p.path(target)).slice(-1);
  if (typeof opts.S === 'string') list = list.filter((m) => m.device === device(String(opts.S)));
  if (rest.length === 1) {
    const path = p.path(rest[0]);
    const at = list.filter((m) => m.at === path || (rest[0].length > 1 && m.at === path.replace(/\/$/, '')));
    list = at.length ? at.slice(-1) : list.filter((m) => m.device === device(rest[0]));
  } else if (rest.length > 1)
    list = list.filter((m) => m.device === device(rest[0]) && m.at === p.path(rest[1]));
  if (typeof opts.t === 'string') {
    const not = opts.t.startsWith('no');
    const types = opts.t.replace(/^no/, '').split(',');
    list = list.filter((m) => types.includes(m.type) !== not);
  }
  if (opts.real) list = list.filter((m) => m.device.startsWith('/dev/'));
  if (!list.length) return 1;
  if (opts.f) list = list.slice(0, 1);
  const show = (n: number | undefined): string =>
    n === undefined ? '0' : opts.b ? String(Math.floor(n)) : human(n);
  const fields: Record<string, (m: Mounted) => string> = {
    TARGET: (m) => m.at,
    SOURCE: (m) => (opts.v ? m.device.replace(/\[.*/, '') : m.device),
    FSTYPE: (m) => m.type,
    OPTIONS: (m) => m.options,
    'VFS-OPTIONS': (m) => m.options,
    'FS-OPTIONS': (m) => m.options.split(',')[0],
    SIZE: (m) => show(m.size),
    USED: (m) => show(m.used),
    AVAIL: (m) => show((m.size ?? 0) - (m.used ?? 0)),
    'USE%': (m) => (m.size ? `${Math.round(((m.used ?? 0) / m.size) * 100)}%` : '-'),
    UUID: (m) => p.host.storage.content(m.device.replace('/dev/', ''))?.uuid ?? '',
    LABEL: (m) => p.host.storage.content(m.device.replace('/dev/', ''))?.label ?? '',
    'MAJ:MIN': (m) => {
      const b = p.host.storage.find(m.device);
      return b ? `${b.major}:${b.minor}` : '0:25';
    },
    PROPAGATION: () => 'shared',
    FSROOT: (m) => /\[(.*)\]/.exec(m.device)?.[1] ?? '/'
  };
  let names = opts.D
    ? ['SOURCE', 'FSTYPE', 'SIZE', 'USED', 'AVAIL', 'USE%', 'TARGET']
    : ['TARGET', 'SOURCE', 'FSTYPE', 'OPTIONS'];
  if (typeof opts.o === 'string') {
    names = opts.o.split(',').map((n) => n.trim().toUpperCase());
    const bad = names.find((n) => !fields[n]);
    if (bad) throw new Fatal(`unknown column: ${bad.toLowerCase()}`);
  }
  if (opts.J)
    return p.line(
      JSON.stringify(
        {
          filesystems: list.map((m) => Object.fromEntries(names.map((n) => [n.toLowerCase(), fields[n](m)])))
        },
        null,
        3
      ).replace(/\},\n\s+\{/g, '},{')
    );
  if (opts.P) {
    for (const m of list) p.line(names.map((n) => `${n}="${fields[n](m)}"`).join(' '));
    return 0;
  }
  if (opts.r) {
    if (!opts.n) p.line(names.join(' '));
    for (const m of list) p.line(names.map((n) => fields[n](m).replace(/ /g, '\\x20')).join(' '));
    return 0;
  }
  const tree = !opts.l && !opts.D && list.length > 1 && !opts.s;
  const rows = list.map((m) =>
    names.map((n) => (n === 'TARGET' && tree && m.at !== '/' ? `├─${m.at}` : fields[n](m)))
  );
  if (tree) {
    const i = names.indexOf('TARGET');
    const tail = rows.at(-1);
    if (i >= 0 && tail) tail[i] = tail[i].replace('├', '└');
  }
  for (const line of columns(
    [...(opts.n ? [] : [names]), ...rows],
    names.map((n) => /^(SIZE|USED|AVAIL|USE%)$/.test(n))
  ))
    p.line(line);
  return 0;
};

export const mountpoint: Program = async (p) => {
  const { opts, rest } = options(p, 'qdxh', {
    quiet: 'q',
    'fs-devno': 'd',
    devno: 'x',
    nofollow: 'nofollow'
  });
  const [name] = rest;
  if (!name) throw new Fatal("bad usage\nTry 'mountpoint --help' for more information.");
  const path = p.path(name);
  if (!(await p.fs.exists(path))) {
    if (!opts.q) p.err(`mountpoint: ${name}: No such file or directory\n`);
    return 1;
  }
  const found = (await mounted(p)).find((m) => m.at === p.fs.real(path));
  if (opts.q) return found ? 0 : 32;
  p.line(`${name} is ${found ? '' : 'not '}a mountpoint`);
  return found ? 0 : 32;
};

const mountFail = (at: string, message: string): Fatal =>
  new Fatal(
    `${at}: ${message}${/^\S+ is|^wrong|does not exist/.test(message) ? '\n       dmesg(1) may have more information after failed mount system call.' : ''}`,
    32
  );

export const mount: Program = async (p) => {
  const { opts, all, rest } = options(p, 'at:o:rwvnlsL:U:BRMFT:O:h', {
    all: 'a',
    'types:': 't',
    'options:': 'o',
    'read-only': 'r',
    'read-write': 'w',
    verbose: 'v',
    bind: 'B',
    rbind: 'R',
    move: 'M',
    'label:': 'L',
    'uuid:': 'U',
    mkdir: 'mkdir',
    'source:': 'source',
    'target:': 'target',
    'make-shared': 'x',
    'make-rshared': 'x',
    'make-private': 'x',
    'make-rprivate': 'x',
    'make-slave': 'x',
    'make-rslave': 'x'
  });
  const { storage, kind } = p.host;
  if (!opts.a && !rest.length && !opts.o && !opts.L && !opts.U && !opts.source) {
    for (const m of await mounted(p))
      if (!opts.t || String(opts.t).split(',').includes(m.type))
        p.line(`${m.device} on ${m.at} type ${m.type} (${m.options})`);
    return 0;
  }
  if (kind !== 'owned')
    throw new Fatal(
      p.uid
        ? 'only root can do that'
        : `${rest.at(-1)}: permission denied.\n       dmesg(1) may have more information after failed mount system call.`,
      32
    );
  const given = (all.o ?? []).flatMap((o) => o.split(',')).filter(Boolean);
  if (opts.r) given.push('ro');
  if (opts.B) given.push('bind');
  if (opts.R) given.push('rbind');
  if (opts.a) {
    root(p, 'only root can do that', 1);
    let status = 0;
    for (const line of await storage.fstab()) {
      if (
        line.type === 'swap' ||
        line.options.includes('noauto') ||
        (opts.t && !String(opts.t).split(',').includes(line.type))
      )
        continue;
      if (storage.mounts().some((m) => m.at === line.at)) continue;
      try {
        if (!(await p.fs.isDir(line.at))) throw new Error('mount point does not exist.');
        await storage.attach(line);
        if (opts.v) p.line(`${line.at.padEnd(24)} : successfully mounted`);
      } catch (error) {
        if (
          line.options.includes('nofail') &&
          /does not exist/.test(reason(error)) &&
          !/mount point/.test(reason(error))
        )
          continue;
        const text = reason(error).replace(/^special device (\S+) does not exist/, (_, d: string) =>
          /^UUID=/.test(line.device) ? `can't find ${line.device}` : `special device ${d} does not exist`
        );
        p.err(`mount: ${line.at}: ${text}\n`);
        status = 32;
      }
    }
    return status;
  }
  if (opts.x) return 0;
  let device =
    typeof opts.source === 'string'
      ? opts.source
      : typeof opts.L === 'string'
        ? `LABEL=${opts.L}`
        : typeof opts.U === 'string'
          ? `UUID=${opts.U}`
          : undefined;
  let at = typeof opts.target === 'string' ? opts.target : undefined;
  const names = [...rest];
  if (!device && names.length > 1) device = names.shift();
  if (!at) at = names.shift();
  let type = typeof opts.t === 'string' ? opts.t : '';
  // One name: the rest is in /etc/fstab.
  if (!device && at) {
    root(p, `${at}: must be superuser to use mount.`, 32);
    const path = p.path(at);
    if (given.includes('remount')) return remount(p, path, at, given);
    const spec = /^\w+=/.test(at) ? at : path;
    const line = (await storage.fstab()).find(
      (l) =>
        l.at === path ||
        l.device === at ||
        (storage.find(l.device)?.path === storage.find(spec)?.path && !!storage.find(spec))
    );
    if (!line) throw new Fatal(`${at}: can't find in /etc/fstab.`, 32);
    device = line.device;
    at = line.at;
    type ||= line.type;
    given.push(...line.options);
  }
  if (!device || !at) throw new Fatal("bad usage\nTry 'mount --help' for more information.", 1);
  root(p, `${at}: must be superuser to use mount.`, 32);
  const path = p.path(at);
  if (given.includes('remount')) return remount(p, path, at, given);
  if (!(await p.fs.isDir(path))) {
    if (!opts.mkdir)
      throw new Fatal(
        `${at}: mount point ${(await p.fs.exists(path)) ? 'is not a directory' : 'does not exist'}.`,
        32
      );
    await p.fs.mkdir(path, { parents: true });
  }
  const bind = given.includes('bind') || given.includes('rbind');
  let from = device;
  if (bind) {
    from = p.path(device);
    if (!(await p.fs.exists(from))) throw mountFail(at, `special device ${device} does not exist.`);
  } else if (type === 'nfs' || type === 'nfs4' || type === 'cifs' || /^[\w.-]+:\//.test(device)) {
    await p.sleep(3000);
    throw new Fatal(`${device}: No route to host`, 32);
  } else if (!/^(tmpfs|ramfs)$/.test(type) && !/^\w+=/.test(device)) {
    const file = await p.fs.stat(p.path(device)).catch(() => null);
    // A file goes through a loop device.
    if (file?.type === 'file') from = `/dev/loop${attachLoop(p, file.path, file.size)}`;
    else from = p.fs.real(p.path(device));
  }
  if (/^(proc|sysfs|devtmpfs|devpts|cgroup2?|debugfs|hugetlbfs|overlay)$/.test(type)) {
    if (type === 'overlay') throw mountFail(at, "unknown filesystem type 'overlay'.");
    return 0;
  }
  const taken = storage.mounts().find((m) => m.at === path && m.device === storage.find(from)?.path);
  if (taken) throw mountFail(at, `${taken.device} already mounted on ${path}.`);
  try {
    const entry = await storage.attach({
      device: /^(tmpfs|ramfs)$/.test(type) ? device : from,
      at: path,
      type,
      options: given
    });
    p.host.journal.add({
      unit: '',
      who: 'kernel',
      pid: 0,
      text:
        entry.type === 'xfs'
          ? `XFS (${entry.device.slice(5)}): Ending clean mount`
          : `EXT4-fs (${entry.device.slice(5)}): mounted filesystem ${storage.content(entry.device.slice(5))?.uuid ?? ''} r/w with ordered data mode. Quota mode: none.`
    });
  } catch (error) {
    throw mountFail(at, reason(error));
  }
  return 0;
};

async function remount(p: Proc, path: string, at: string, given: string[]): Promise<number> {
  const { storage } = p.host;
  const flags = given.filter((o) => o !== 'remount' && o !== 'bind' && o !== 'defaults');
  const own = storage.record.mounts.findLastIndex((m) => m.at === path);
  if (own >= 0) {
    storage.edit((s) => {
      const m = s.mounts[own];
      for (const flag of flags) {
        if (flag === 'ro' || flag === 'rw')
          m.options = [flag, ...m.options.filter((o) => o !== 'ro' && o !== 'rw')];
        else m.options = [...m.options.filter((o) => o.split('=')[0] !== flag.split('=')[0]), flag];
        if (flag.startsWith('size=')) m.size = storage.memorySize(flag.slice(5));
      }
    });
    storage.show();
    return 0;
  }
  if (PSEUDO.some(([place]) => place === path)) {
    if (flags.length)
      p.host.update((r) => void (r.kernel = { ...r.kernel, [`mount:${path}`]: flags.join(',') }));
    return 0;
  }
  if (storage.mounts().some((m) => m.at === path)) return 0;
  void (await p.fs.exists(path));
  throw new Fatal(
    `${at}: mount point not mounted or bad option.\n       dmesg(1) may have more information after failed mount system call.`,
    32
  );
}

export const umount: Program = async (p) => {
  const { opts, rest } = options(p, 'aflRrvnqdt:O:A', {
    all: 'a',
    force: 'f',
    lazy: 'l',
    recursive: 'R',
    verbose: 'v',
    quiet: 'q',
    'types:': 't',
    'all-targets': 'A'
  });
  const { storage } = p.host;
  if (!rest.length && !opts.a) throw new Fatal("bad usage\nTry 'umount --help' for more information.");
  let status = 0;
  for (const name of opts.a ? storage.record.mounts.map((m) => m.at).reverse() : rest) {
    const path = p.fs.real(p.path(name));
    const block = storage.find(path);
    const entry = storage.mounts().findLast((m) => m.at === path || (block && m.device === block.path));
    if (!entry) {
      if (!opts.q)
        p.err(
          `umount: ${name}: ${(await p.fs.exists(path)) ? 'not mounted' : 'no mount point specified'}.\n`
        );
      status = 32;
      continue;
    }
    if (p.uid) throw new Fatal(`${name}: must be superuser to unmount.`, 32);
    const below = storage.record.mounts.filter((m) => m.at.startsWith(`${entry.at}/`));
    const busy =
      !storage.record.mounts.includes(entry) ||
      p.shell.cwd === entry.at ||
      p.shell.cwd.startsWith(`${entry.at}/`) ||
      (below.length > 0 && !opts.R);
    if (busy && !opts.l) {
      p.err(`umount: ${name}: target is busy.\n`);
      status = 32;
      continue;
    }
    if (opts.R) for (const m of below.reverse()) await storage.unmount(m.at);
    if (storage.record.mounts.includes(entry)) await storage.unmount(entry.at);
    if (opts.v) p.line(`umount: ${entry.at} unmounted`);
  }
  return status;
};

/* --------------------------------------------------------- mkfs ---------------------------------------------------- */

/** The device a program was given. Files work too: they are used through their size. */
function device(p: Proc, name: string): Block | undefined {
  return p.host.storage.find(p.fs.real(p.path(name)));
}

const mke =
  (type: 'ext2' | 'ext3' | 'ext4'): Program =>
  async (p) => {
    const { opts, rest } = options(p, 'b:C:cE:e:FfG:g:i:I:J:jKL:l:m:M:N:nO:o:qr:ST:t:U:vVz:d:');
    p.err('');
    const about = 'mke2fs 1.47.0 (5-Feb-2023)\n';
    if (opts.V) return p.err(`${about}\tUsing EXT2FS Library version 1.47.0\n`);
    const kind = typeof opts.t === 'string' ? opts.t : type;
    const [name] = rest;
    if (!name)
      throw new Fatal(
        'Usage: mkfs.ext4 [-c|-l filename] [-b block-size] [-C cluster-size]\n\t[-i bytes-per-inode] [-I inode-size] [-J journal-options]\n\t[-G flex-group-size] [-N number-of-inodes] [-d root-directory]\n\t[-m reserved-blocks-percentage] [-o creator-os]\n\t[-g blocks-per-group] [-L volume-label] [-M last-mounted-directory]\n\t[-O feature[,...]] [-r fs-revision] [-E extended-option[,...]]\n\t[-t fs-type] [-T usage-type ] [-U UUID] [-e errors_behavior][-z undo_file]\n\t[-jnqvDFSV] device [blocks-count]',
        1,
        false
      );
    const { storage } = p.host;
    let block = device(p, name);
    const file = block ? null : await p.fs.stat(p.path(name));
    if (!opts.q) p.err(about);
    if (!block && !file)
      throw new Fatal(`The file ${name} does not exist and no size was specified.`, 1, false);
    if (p.uid && block) throw new Fatal(`Could not open ${name}: Permission denied`, 1, false);
    if (file && file.type !== 'file') throw new Fatal(`${name} is not a block special device.`, 1, false);
    // An image in a file stays known under the loop device it gets.
    if (!block && file)
      block = storage.blocks().find((b) => b.path === `/dev/loop${attachLoop(p, file.path, file.size)}`);
    if (!block) return 1;
    const used = storage.user(block.name);
    if (used)
      throw new Fatal(
        used.kind === 'mounted'
          ? `${name} is mounted; will not make a filesystem here!`
          : `${name} is apparently in use by the system; will not make a filesystem here!`,
        1,
        false
      );
    const old = storage.content(block.name);
    if (old && !opts.F && !file) {
      p.line(`${name} contains a ${old.type} file system${old.label ? ` labelled '${old.label}'` : ''}`);
      const answer = p.stdin.isTty ? await p.ask('Proceed anyway? (y,N) ') : '';
      if (!/^y/i.test(answer ?? '')) return 1;
    }
    const blocks = Math.floor(block.size / 4096);
    const inodes = Math.floor(block.size / 16_384 / 8) * 8;
    const made = await storage.format(block.name, kind, {
      label: typeof opts.L === 'string' ? opts.L : undefined,
      uuid: typeof opts.U === 'string' && opts.U.length > 30 ? opts.U : undefined
    });
    if (!opts.q) {
      p.line(
        `${opts.K || !/^(vd|nvme)/.test(block.name) ? '' : 'Discarding device blocks: done                            \n'}Creating filesystem with ${blocks} 4k blocks and ${inodes} inodes`
      );
      p.line(`Filesystem UUID: ${made.uuid}`);
      const backups: number[] = [];
      for (let n = 1; n * 32_768 < blocks && backups.length < 24; n++)
        if (isPower(n, 3) || isPower(n, 5) || isPower(n, 7)) backups.push(n * 32_768);
      if (backups.length) p.line(`Superblock backups stored on blocks: \n${wrap(backups, 70)}`);
      await p.sleep(Math.min(1500, 80 + block.size / (400 * GIB)));
      p.line(
        `\nAllocating group tables: done                            \nWriting inode tables: done                            \nCreating journal (${Math.min(262_144, Math.max(1024, Math.floor(blocks / 64)))} blocks): done\nWriting superblocks and filesystem accounting information: done   \n`
      );
    }
    if (file) {
      const loop = Number(block.name.slice(4));
      keepImage(p, file.path, block.name);
      storage.edit((s) => void (s.loops = s.loops.filter((l) => l.number !== loop)));
    }
    return 0;
  };
const isPower = (n: number, base: number): boolean => {
  while (n % base === 0) n /= base;
  return n === 1;
};
const wrap = (list: number[], width: number): string => {
  let line = '\t';
  const out: string[] = [];
  for (const [i, n] of list.entries()) {
    const text = `${n}${i < list.length - 1 ? ', ' : ''}`;
    if (line.length + text.length > width) {
      out.push(line);
      line = '\t';
    }
    line += text;
  }
  return [...out, line].join('\n');
};
/** What is in an image file goes with the file, not with the loop device it had. */
function keepImage(p: Proc, file: string, name: string): void {
  p.host.storage.edit((s) => {
    if (s.content[name]) s.content[`file:${file}`] = s.content[name];
    delete s.content[name];
  });
}
export const mkfsExt4 = mke('ext4');
export const mkfsExt3 = mke('ext3');
export const mke2fs = mke('ext2');

export const mkfsXfs: Program = async (p) => {
  const { opts, rest } = options(p, 'b:d:fi:Kl:L:m:n:Np:qr:s:V');
  if (opts.V) return p.line('mkfs.xfs version 6.6.0');
  const [name] = rest;
  if (!name) throw new Fatal('no device name given in argument list', 1, false);
  const { storage } = p.host;
  const block = device(p, name);
  if (!block) throw new Fatal(`${name}: No such file or directory\nUsage: mkfs.xfs`, 1, false);
  root(p, `cannot open ${name}: Permission denied`);
  const used = storage.user(block.name);
  if (used)
    throw new Fatal(
      used.kind === 'mounted'
        ? `${name} contains a mounted filesystem`
        : `cannot open ${name}: Device or resource busy`
    );
  const old = storage.content(block.name);
  if (old && !opts.f) {
    p.err(
      `mkfs.xfs: ${name} appears to contain an existing filesystem (${old.type}).\nmkfs.xfs: Use the -f option to force overwrite.\n`
    );
    return 1;
  }
  if (block.size < 300 * MIB)
    throw new Fatal('Filesystem must be larger than 300MB.\nUsage: mkfs.xfs', 1, false);
  if (typeof opts.L === 'string' && opts.L.length > 12)
    throw new Fatal('Invalid value for -L option. Too long: limit is 12 characters', 1, false);
  await p.sleep(Math.min(1200, 100 + block.size / (500 * GIB)));
  if (!opts.N)
    await storage.format(block.name, 'xfs', { label: typeof opts.L === 'string' ? opts.L : undefined });
  if (opts.q) return 0;
  const blocks = Math.floor(block.size / 4096);
  const ags =
    blocks > 268_435_455 * 4 ? Math.ceil(blocks / 268_435_455) : block.type.startsWith('raid') ? 32 : 4;
  const log = Math.min(521_728, Math.max(16_384, Math.floor(blocks / 2048)));
  const stripe = block.type.startsWith('raid') ? 128 : 0;
  p.line(
    [
      `meta-data=${name.padEnd(22)} isize=512    agcount=${ags}, agsize=${Math.ceil(blocks / ags)} blks`,
      '         =                       sectsz=512   attr=2, projid32bit=1',
      '         =                       crc=1        finobt=1, sparse=1, rmapbt=1',
      '         =                       reflink=1    bigtime=1 inobtcount=1 nrext64=0',
      `data     =                       bsize=4096   blocks=${blocks}, imaxpct=${blocks > 268_435_456 ? 5 : 25}`,
      `         =                       sunit=${String(stripe).padEnd(6)} swidth=${stripe * Math.max(1, block.parents.length)} blks`,
      'naming   =version 2              bsize=4096   ascii-ci=0, ftype=1',
      `log      =internal log           bsize=4096   blocks=${log}, version=2`,
      `         =                       sectsz=512   sunit=${stripe ? 8 : 0} blks, lazy-count=1`,
      'realtime =none                   extsz=4096   blocks=0, rtextents=0'
    ].join('\n')
  );
  if (!block.type.startsWith('raid')) p.line('Discarding blocks...Done.');
  return 0;
};
export const mkfsVfat: Program = async (p) => {
  const { opts, rest } = options(p, 'F:n:i:s:S:v');
  const block = device(p, rest[0] ?? '');
  if (!block) throw new Fatal(`unable to open ${rest[0]}: No such file or directory`, 1);
  root(p, `unable to open ${rest[0]}: Permission denied`);
  const used = p.host.storage.user(block.name);
  if (used) throw new Fatal(`${rest[0]} contains a mounted filesystem.`);
  p.line('mkfs.fat 4.2 (2021-01-31)');
  await p.host.storage.format(block.name, 'vfat', {
    label: typeof opts.n === 'string' ? opts.n : undefined,
    uuid: crypto
      .randomUUID()
      .slice(0, 9)
      .toUpperCase()
      .replace(/^(.{4})(.{4})-/, '$1-$2')
  });
};
export const mkfs: Program = async (p) => {
  const { opts } = options(
    p,
    't:Vv',
    { 'type:': 't', version: 'V' },
    {
      args: p.args.slice(
        0,
        p.args[0] === '-t'
          ? 2
          : p.args[0]?.startsWith('-t') || p.args[0]?.startsWith('--type=') || p.args[0] === '-V'
            ? 1
            : 0
      )
    }
  );
  if (opts.V) return p.line('mkfs from util-linux 2.39.3');
  const type = typeof opts.t === 'string' ? opts.t : 'ext2';
  const rest = p.args.slice(p.args[0] === '-t' ? 2 : p.args[0]?.startsWith('-') ? 1 : 0);
  const found = await p.shell.which(`mkfs.${type}`, p.env.PATH);
  if (!found) throw new Fatal(`failed to execute mkfs.${type}: No such file or directory`, 1);
  return p.exec([`mkfs.${type}`, ...rest]);
};

export const tune2fs: Program = (p) => {
  const { opts, rest } = options(p, 'lc:C:e:E:fg:i:I:jJ:L:m:M:o:O:Q:r:T:u:U:z:');
  p.err('tune2fs 1.47.0 (5-Feb-2023)\n');
  const block = device(p, rest[0] ?? '');
  if (!block)
    throw new Fatal(
      `No such file or directory while trying to open ${rest[0]}\nCouldn't find valid filesystem superblock.`
    );
  root(p, `Permission denied while trying to open ${rest[0]}\nCouldn't find valid filesystem superblock.`);
  const { storage } = p.host;
  const content = storage.content(block.name);
  if (!content?.type.startsWith('ext'))
    throw new Fatal(
      `Bad magic number in super-block while trying to open ${rest[0]}\n${rest[0]} ${content ? `contains a ${content.type} file system` : 'has no recognised file system'}`
    );
  if (typeof opts.L === 'string') relabel(p, block, opts.L);
  if (typeof opts.m === 'string')
    p.line(
      `Setting reserved blocks percentage to ${opts.m}% (${Math.floor(((block.size / 4096) * Number(opts.m)) / 100)} blocks)`
    );
  if (typeof opts.c === 'string') p.line(`Setting maximal mount count to ${opts.c}`);
  if (typeof opts.i === 'string')
    p.line(`Setting interval between checks to ${Number.parseInt(opts.i, 10) * 86_400 || 0} seconds`);
  if (opts.l) {
    const blocks = Math.floor(block.size / 4096);
    p.line(
      `Filesystem volume name:   ${content.label ?? '<none>'}\nLast mounted on:          ${storage.mounts().find((m) => m.device === block.path)?.at ?? '<not available>'}\nFilesystem UUID:          ${content.uuid}\nFilesystem magic number:  0xEF53\nFilesystem revision #:    1 (dynamic)\nFilesystem state:         clean\nErrors behavior:          Continue\nFilesystem OS type:       Linux\nInode count:              ${Math.floor(block.size / 16_384)}\nBlock count:              ${blocks}\nReserved block count:     ${Math.floor(blocks / 20)}\nFirst block:              0\nBlock size:               4096\nFragment size:            4096`
    );
  }
  return 0;
};
function relabel(p: Proc, block: Block, label: string): void {
  const now = p.host.storage.content(block.name);
  if (now) p.host.storage.edit((s) => void (s.content[block.name] = { ...now, label }));
}
export const e2label: Program = (p) => {
  const block = device(p, p.args[0] ?? '');
  if (!block) throw new Fatal(`No such file or directory while trying to open ${p.args[0]}`);
  if (p.args[1] === undefined) return p.line(p.host.storage.content(block.name)?.label ?? '');
  root(p, `Permission denied while trying to open ${p.args[0]}`);
  relabel(p, block, p.args[1]);
};
export const resize2fs: Program = (p) => {
  const [name] = p.args.filter((a) => !a.startsWith('-'));
  p.err('resize2fs 1.47.0 (5-Feb-2023)\n');
  const block = device(p, name ?? '');
  if (!block) throw new Fatal(`open: No such file or directory while opening ${name}`, 1, false);
  root(p, `open: Permission denied while opening ${name}`);
  const content = p.host.storage.content(block.name);
  if (!content?.type.startsWith('ext'))
    throw new Fatal(
      `resize2fs: Bad magic number in super-block while trying to open ${name}\nCouldn't find valid filesystem superblock.`,
      1,
      false
    );
  p.line(`The filesystem is already ${Math.floor(block.size / 4096)} (4k) blocks long.  Nothing to do!\n`);
};
export const fsck: Program = (p) => {
  const names = p.args.filter((a) => a.startsWith('/'));
  const block = device(p, names[0] ?? '');
  if (p.name === 'fsck') p.line('fsck from util-linux 2.39.3');
  p.err('e2fsck 1.47.0 (5-Feb-2023)\n');
  if (!block) {
    p.err(`${p.name}: No such file or directory while trying to open ${names[0]}\n`);
    return 8;
  }
  const { storage } = p.host;
  const used = storage.user(block.name);
  if (used?.kind === 'mounted') {
    p.err(`${names[0]} is mounted.\ne2fsck: Cannot continue, aborting.\n\n`);
    return 8;
  }
  const inodes = Math.floor(block.size / 16_384);
  p.line(
    `${storage.content(block.name)?.label ?? names[0]}: clean, 11/${inodes} files, ${Math.floor(block.size / 4096 / 60)}/${Math.floor(block.size / 4096)} blocks`
  );
  return 0;
};
export const xfsGrowfs: Program = (p) => {
  const [name] = p.args.filter((a) => !a.startsWith('-'));
  const entry = p.host.storage.mounts().find((m) => m.at === p.path(name ?? '') || m.device === name);
  if (entry?.type !== 'xfs') throw new Fatal(`xfs_growfs: ${name} is not a mounted XFS filesystem`, 1, false);
  p.line(`data size unchanged, skipping`);
};
export const fstrim: Program = async (p) => {
  root(p, 'cannot open: Permission denied');
  for (const d of await p.host.disks())
    if (p.args.some((a) => /^-\w*a|--all/.test(a)) || p.args.includes(d.at))
      p.line(
        `${d.at}: ${human(d.size - d.used).replace(/([A-Z])$/, ' $1iB')} (${Math.floor(d.size - d.used)} bytes) trimmed on ${d.device}`
      );
};

export const wipefs: Program = async (p) => {
  const { opts, rest } = options(p, 'afno:t:qpbiJO:', {
    all: 'a',
    force: 'f',
    'no-act': 'n',
    quiet: 'q',
    'types:': 't',
    parsable: 'p'
  });
  const { storage } = p.host;
  if (!rest.length) throw new Fatal("no device specified\nTry 'wipefs --help' for more information.");
  const magic: Record<string, [string, string]> = {
    ext4: ['0x438', '53 ef'],
    xfs: ['0x0', '58 46 53 42'],
    linux_raid_member: ['0x1000', 'fc 4e 2b a9'],
    LVM2_member: ['0x218', '4c 56 4d 32 20 30 30 31'],
    swap: ['0xff6', '53 57 41 50 53 50 41 43 45 32'],
    vfat: ['0x52', '46 41 54 33 32 20 20 20']
  };
  if (!opts.a && rest.length) {
    const rows = rest.flatMap((name) => {
      const block = device(p, name);
      if (!block) throw new Fatal(`error: ${name}: probing initialization failed: No such file or directory`);
      const c = storage.content(block.name);
      return c ? [[block.name, magic[c.type]?.[0] ?? '0x0', c.type, c.uuid, c.label ?? '']] : [];
    });
    if (rows.length)
      for (const line of columns([['DEVICE', 'OFFSET', 'TYPE', 'UUID', 'LABEL'], ...rows], [])) p.line(line);
    return 0;
  }
  for (const name of rest) {
    const block = device(p, name);
    if (!block) throw new Fatal(`error: ${name}: probing initialization failed: No such file or directory`);
    root(p, `error: ${name}: probing initialization failed: Permission denied`);
    if (storage.user(block.name) && !opts.f)
      throw new Fatal(`error: ${name}: probing initialization failed: Device or resource busy`);
    const c = storage.content(block.name);
    if (c && !opts.q)
      p.line(
        `${name}: ${magic[c.type]?.[1].split(' ').length ?? 2} bytes were erased at offset ${(magic[c.type]?.[0] ?? '0x0').replace('0x', '0x0000')} (${c.type}): ${magic[c.type]?.[1] ?? ''}`
      );
    if (storage.record.tables[block.name] && !opts.q)
      p.line(
        `${name}: 8 bytes were erased at offset 0x00000200 (gpt): 45 46 49 20 50 41 52 54\n${name}: calling ioctl to re-read partition table: Success`
      );
    if (!opts.n) await storage.wipe(block.name);
  }
  return 0;
};

/* ------------------------------------------------------ partitions ------------------------------------------------- */

function addPartition(p: Proc, disk: Block, start: number, end: number, name?: string): number {
  const { storage } = p.host;
  const taken = storage.record.partitions.filter((x) => x.disk === disk.name);
  let number = 1;
  while (taken.some((x) => x.number === number)) number++;
  storage.edit((s) => {
    s.partitions.push({ disk: disk.name, number, start, size: end - start, ...(name ? { name } : {}) });
  });
  return number;
}
const partitionsOf = (p: Proc, disk: Block): Block[] =>
  p.host.storage.blocks().filter((b) => b.type === 'part' && b.parents[0] === disk.name);

function label(p: Proc, disk: Block, kind: string): void {
  p.host.storage.edit((s) => {
    s.tables[disk.name] = kind;
    s.partitions = s.partitions.filter((x) => x.disk !== disk.name);
    delete s.content[disk.name];
  });
}
/** The first free place after the last partition. */
const free = (p: Proc, disk: Block): number =>
  Math.max(MIB, ...partitionsOf(p, disk).map((b) => (b.start ?? 0) + b.size));

export const parted: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'hlmsva:f',
    { list: 'l', machine: 'm', script: 's', version: 'v', 'align:': 'a', fix: 'f', json: 'j' },
    { stopAtFirst: false, args: p.args.filter((a) => !/^-\d/.test(a)) }
  );
  const { storage } = p.host;
  if (opts.v) return p.line('parted (GNU parted) 3.6');
  const print = (disk: Block): void => {
    const table = storage.record.tables[disk.name] ?? (/^(vda|nvme0n1)$/.test(disk.name) ? 'gpt' : null);
    const size = (n: number): string =>
      n >= 1e12
        ? `${(n / 1e12).toFixed(2)}TB`
        : n >= 1e9
          ? `${Math.round(n / 1e8) / 10}GB`
          : `${Math.round(n / 1e6)}MB`;
    if (!table) p.err(`Error: ${disk.path}: unrecognised disk label\n`);
    p.line(
      `Model: ${disk.model ?? (disk.type === 'disk' ? 'Virtio Block Device (virtblk)' : 'Linux Software RAID Array (md)')}\nDisk ${disk.path}: ${size(disk.size)}\nSector size (logical/physical): 512B/512B\nPartition Table: ${table ?? 'unknown'}\nDisk Flags: \n`
    );
    if (!table) return;
    const rows = partitionsOf(p, disk).map((b) => [
      String(b.number),
      size(b.start ?? 0),
      size((b.start ?? 0) + b.size),
      size(b.size),
      storage.content(b.name)?.type.replace('vfat', 'fat32') ?? '',
      b.partName ?? '',
      ''
    ]);
    for (const line of columns(
      [['Number', 'Start', 'End', 'Size', 'File system', 'Name', 'Flags'], ...rows],
      []
    ))
      p.line(line.replace(/^(\S+)\s/, (m) => m));
    p.line();
  };
  if (opts.l) {
    for (const disk of storage.blocks().filter((b) => b.type === 'disk')) print(disk);
    return 0;
  }
  const [name, ...words] = rest;
  const disk = name ? device(p, name) : storage.blocks()[0];
  if (!disk) throw new Fatal(`Error: Could not stat device ${name} - No such file or directory.`, 1, false);
  root(p, `Error: Error opening ${name}: Permission denied`);
  const script = !!opts.s;
  const list = words.length ? words : [];
  if (!list.length) {
    p.line(
      `GNU Parted 3.6\nUsing ${disk.path}\nWelcome to GNU Parted! Type 'help' to view a list of commands.`
    );
    for (;;) {
      const line = await p.ask('(parted) ');
      if (line === null || /^(q|quit)$/.test(line.trim())) return 0;
      if (line.trim()) await work(line.trim().split(/\s+/));
    }
  }
  await work(list);
  return 0;

  async function work(items: string[]): Promise<void> {
    const block = disk as Block;
    let unit = 1e6;
    const place = (text: string): number => {
      if (/^-?[\d.]+s$/.test(text)) return Number(text.slice(0, -1)) * 512;
      const n = bytes(text.replace(/^-/, ''), block.size, unit);
      if (Number.isNaN(n)) throw new Fatal(`Error: Invalid number.`, 1, false);
      return text.startsWith('-') ? block.size - n : n;
    };
    while (items.length) {
      const verb = items.shift() as string;
      if (/^p(rint)?$/.test(verb)) {
        while (/^(free|all|devices|list)$/.test(items[0] ?? '')) items.shift();
        print(block);
      } else if (verb === 'unit')
        unit = { MiB: MIB, GiB: GIB, KiB: KIB, B: 1, s: 512, GB: 1e9, MB: 1e6 }[items.shift() ?? ''] ?? unit;
      else if (/^mk(label|table)$/.test(verb)) {
        const kind = items.shift() ?? 'gpt';
        const used = storage.user(block.name);
        if (used) throw new Fatal(`Error: Partition(s) on ${block.path} are being used.`, 1, false);
        if (!/^(gpt|msdos|dos)$/.test(kind))
          throw new Fatal(`parted: invalid token: ${kind}\nError: Expecting a disk label type.`, 1, false);
        if (
          !script &&
          storage.record.tables[block.name] &&
          !/^y/i.test(
            (await p.ask(
              `Warning: The existing disk label on ${block.path} will be destroyed and all data on this disk will be lost. Do you want to continue?\nYes/No? `
            )) ?? ''
          )
        )
          return;
        label(p, block, kind === 'gpt' ? 'gpt' : 'dos');
      } else if (verb === 'mkpart') {
        if (!storage.record.tables[block.name])
          throw new Fatal(`Error: ${block.path}: unrecognised disk label`, 1, false);
        let title = items.shift() ?? '';
        if (/^[\d.]/.test(title)) {
          items.unshift(title);
          title = '';
        }
        if (/^(ext[234]|xfs|fat32|fat16|linux-swap|btrfs|ntfs)$/.test(items[0] ?? '')) items.shift();
        const [from, to] = [items.shift(), items.shift()];
        if (!from || !to) throw new Fatal('Error: Expecting a partition start and end.', 1, false);
        const start = Math.max(MIB, Math.ceil(place(from) / MIB) * MIB);
        const end = Math.min(place(to), block.size - MIB);
        if (partitionsOf(p, block).some((b) => start < (b.start ?? 0) + b.size && end > (b.start ?? 0)))
          throw new Fatal("Error: Can't have overlapping partitions.", 1, false);
        addPartition(
          p,
          block,
          start,
          end,
          /^(primary|logical|extended)$/.test(title) && storage.record.tables[block.name] === 'dos'
            ? undefined
            : title.replace(/^["']|["']$/g, '') || undefined
        );
      } else if (verb === 'rm') {
        const number = Number(items.shift());
        if (!storage.record.partitions.some((x) => x.disk === block.name && x.number === number))
          throw new Fatal("Error: Partition doesn't exist.", 1, false);
        storage.edit(
          (s) =>
            void (s.partitions = s.partitions.filter((x) => !(x.disk === block.name && x.number === number)))
        );
      } else if (verb === 'name') items.splice(0, 2);
      else if (verb === 'set' || verb === 'toggle') items.splice(0, 3);
      else if (verb === 'align-check') {
        const [, n] = [items.shift(), items.shift()];
        p.line(`${n} aligned`);
      } else if (verb === 'resizepart') items.splice(0, 2);
      else if (verb === 'select') items.shift();
      else throw new Fatal(`parted: invalid token: ${verb}\nError: Expecting a command.`, 1, false);
    }
    if (!script) p.line('Information: You may need to update /etc/fstab.\n');
  }
};
export const partprobe: Program = () => 0;

function tableOf(p: Proc, disk: Block): void {
  const table = p.host.storage.record.tables[disk.name] ?? (/^(vda|nvme0n1)$/.test(disk.name) ? 'gpt' : null);
  p.line(
    `Disk ${disk.path}: ${human(disk.size).replace(/([KMGT])$/, ' $1iB')}, ${disk.size} bytes, ${Math.floor(disk.size / 512)} sectors\n${disk.model ? `Disk model: ${disk.model}\n` : ''}Units: sectors of 1 * 512 = 512 bytes\nSector size (logical/physical): 512 bytes / 512 bytes\nI/O size (minimum/optimal): 512 bytes / 512 bytes${table ? `\nDisklabel type: ${table}` : ''}`
  );
  const parts = partitionsOf(p, disk).sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  if (!table || !parts.length) return;
  p.line();
  const rows = parts.map((b) => {
    const from = (b.start ?? 0) / 512;
    const count = Math.floor(b.size / 512);
    return [
      b.path,
      String(from),
      String(from + count - 1),
      String(count),
      human(b.size),
      p.host.storage.content(b.name)?.type === 'vfat' ? 'EFI System' : 'Linux filesystem'
    ];
  });
  for (const line of columns(
    [['Device', 'Start', 'End', 'Sectors', 'Size', 'Type'], ...rows],
    [false, true, true, true, true, false]
  ))
    p.line(line);
}
export const fdisk: Program = async (p) => {
  const { opts, rest } = options(p, 'lb:Bc:C:H:L:no:S:st:u:Vvw:W:x', {
    list: 'l',
    version: 'V',
    'wipe:': 'w',
    bytes: 'B'
  });
  if (opts.V || opts.v) return p.line('fdisk from util-linux 2.39.3');
  const { storage } = p.host;
  if (p.uid) {
    for (const name of rest.length
      ? rest
      : storage
          .blocks()
          .filter((b) => b.type === 'disk')
          .map((b) => b.path))
      p.err(`fdisk: cannot open ${name}: Permission denied\n`);
    return 1;
  }
  if (opts.l) {
    const disks = rest.length
      ? rest.map((r) => {
          const found = device(p, r);
          if (!found) throw new Fatal(`cannot open ${r}: No such file or directory`);
          return found;
        })
      : storage.blocks().filter((b) => b.type !== 'part');
    for (const [i, disk] of disks.entries()) {
      if (i) p.line('\n');
      tableOf(p, disk);
    }
    return 0;
  }
  const disk = device(p, rest[0] ?? '');
  if (!disk)
    throw new Fatal(
      rest[0]
        ? `cannot open ${rest[0]}: No such file or directory`
        : "bad usage\nTry 'fdisk --help' for more information."
    );
  p.line(
    `\nWelcome to fdisk (util-linux 2.39.3).\nChanges will remain in memory only, until you decide to write them.\nBe careful before using the write command.\n`
  );
  const before = { tables: storage.record.tables[disk.name], partitions: storage.record.partitions };
  const undo = (): void =>
    storage.edit((s) => {
      s.partitions = [...before.partitions];
      if (before.tables) s.tables[disk.name] = before.tables;
      else delete s.tables[disk.name];
    });
  if (!before.tables && !/^(vda|nvme0n1)$/.test(disk.name)) {
    p.line(
      `Device does not contain a recognized partition table.\nCreated a new DOS (MBR) disklabel with disk identifier 0x${crypto.randomUUID().slice(0, 8)}.\n`
    );
    label(p, disk, 'dos');
  }
  const ask = async (text: string): Promise<string | null> =>
    p.stdin.isTty ? p.ask(text) : (p.out(text), p.stdin.readLine().then((l) => (p.line(), l)));
  for (;;) {
    const line = await ask('Command (m for help): ');
    const verb = line?.trim() ?? 'q';
    if (verb === 'q') {
      undo();
      return 0;
    }
    if (verb === 'w') {
      p.line(
        'The partition table has been altered.\nCalling ioctl() to re-read partition table.\nSyncing disks.\n'
      );
      return 0;
    }
    if (verb === 'p') tableOf(p, disk);
    else if (verb === 'g' || verb === 'o') {
      label(p, disk, verb === 'g' ? 'gpt' : 'dos');
      p.line(
        `Created a new ${verb === 'g' ? 'GPT' : 'DOS (MBR)'} disklabel (${verb === 'g' ? 'GUID' : 'disk identifier'}: ${crypto.randomUUID().toUpperCase()}).`
      );
    } else if (verb === 'n') {
      if (storage.record.tables[disk.name] === 'dos')
        await ask(
          'Partition type\n   p   primary (0 primary, 0 extended, 4 free)\n   e   extended (container for logical partitions)\nSelect (default p): '
        );
      const next = partitionsOf(p, disk).length + 1;
      await ask(`Partition number (${next}-128, default ${next}): `);
      const from = Math.ceil(free(p, disk) / MIB) * MIB;
      const to = disk.size - MIB;
      const first = (await ask(`First sector (${from / 512}-${to / 512}, default ${from / 512}): `))?.trim();
      const start = first ? Number(first) * 512 : from;
      const last = (
        await ask(
          `Last sector, +/-sectors or +/-size{K,M,G,T,P} (${start / 512}-${to / 512}, default ${to / 512}): `
        )
      )?.trim();
      const end = !last
        ? to
        : last.startsWith('+')
          ? start + bytes(last.slice(1), 0, 512)
          : Number(last) * 512;
      if (Number.isNaN(end) || end <= start) p.line('Value out of range.');
      else
        p.line(
          `\nCreated a new partition ${addPartition(p, disk, start, Math.min(end, to))} of type 'Linux filesystem' and of size ${human(Math.min(end, to) - start).replace(/([KMGT])$/, ' $1iB')}.`
        );
    } else if (verb === 'd') {
      const last = partitionsOf(p, disk).at(-1);
      if (last) {
        storage.edit(
          (s) =>
            void (s.partitions = s.partitions.filter(
              (x) => !(x.disk === disk.name && x.number === last.number)
            ))
        );
        p.line(`Partition ${last.number} has been deleted.`);
      } else p.line('No partition is defined yet!');
    } else if (verb === 't') {
      await ask('Partition type or alias (type L to list all): ');
      p.line("Changed type of partition 'Linux filesystem' to 'Linux filesystem'.");
    } else if (verb === 'm')
      p.line(
        '\nHelp:\n\n  GPT\n   M   enter protective/hybrid MBR\n\n  Generic\n   d   delete a partition\n   n   add a new partition\n   p   print the partition table\n   t   change a partition type\n\n  Save & Exit\n   w   write table to disk and exit\n   q   quit without saving changes\n\n  Create a new label\n   g   create a new empty GPT partition table\n   o   create a new empty MBR (DOS) partition table\n'
      );
    else if (verb) p.line(`${verb}: unknown command`);
  }
};
export const sgdisk: Program = (p) => {
  const { opts, all, rest } = options(
    p,
    'zZpon:t:c:d:GgLlvPiF:E:u:',
    {
      'zap-all': 'Z',
      zap: 'z',
      clear: 'o',
      print: 'p',
      'new:': 'n',
      'typecode:': 't',
      'change-name:': 'c',
      'delete:': 'd',
      'largest-new:': 'N'
    },
    { args: p.args.map((a) => (/^-N\d*$/.test(a) ? `--largest-new=${a.slice(2)}` : a)) }
  );
  const disk = device(p, rest[0] ?? '');
  if (!disk)
    throw new Fatal(
      `Problem opening ${rest[0]} for reading! Error is 2.\nThe specified file does not exist!`,
      2,
      false
    );
  root(p, `Problem opening ${rest[0]} for writing! Error is 13.`, 4);
  const { storage } = p.host;
  if (storage.user(disk.name) && (opts.Z || opts.z || opts.o))
    p.line('Warning: The kernel is still using the old partition table.');
  if (opts.Z || opts.z) {
    void storage.wipe(disk.name);
    p.line(
      opts.Z
        ? 'GPT data structures destroyed! You may now partition the disk using fdisk or\nother utilities.'
        : 'GPT data structures destroyed!'
    );
  }
  if (opts.o) label(p, disk, 'gpt');
  for (const spec of [...(all.n ?? []), ...(all.N ?? []).map((n) => `${n}:0:0`)]) {
    if (!storage.record.tables[disk.name]) label(p, disk, 'gpt');
    const [, from = '0', to = '0'] = spec.split(':');
    const start =
      from === '0' || !from ? Math.ceil(free(p, disk) / MIB) * MIB : bytes(from.replace(/^\+/, ''), 0, 512);
    const limit = disk.size - MIB;
    const end =
      to === '0' || !to
        ? limit
        : to.startsWith('+')
          ? start + bytes(to.slice(1), 0, 512)
          : to.startsWith('-')
            ? limit - bytes(to.slice(1), 0, 512)
            : bytes(to, 0, 512);
    if (Number.isNaN(end) || end <= start) {
      p.err(`Could not create partition from ${start / 512} to ${end / 512}\n`);
      return 4;
    }
    addPartition(p, disk, start, Math.min(end, limit));
  }
  for (const spec of all.c ?? []) {
    const [number, name] = spec.split(':');
    storage.edit((s) => {
      const part = s.partitions.find((x) => x.disk === disk.name && x.number === Number(number));
      if (part) part.name = name;
    });
  }
  for (const number of all.d ?? [])
    storage.edit(
      (s) =>
        void (s.partitions = s.partitions.filter(
          (x) => !(x.disk === disk.name && x.number === Number(number))
        ))
    );
  if (opts.p) tableOf(p, disk);
  else p.line('The operation has completed successfully.');
  return 0;
};
export const growpart: Program = (p) => {
  const [name, number] = p.args.filter((a) => !a.startsWith('-'));
  const block = p.host.storage
    .blocks()
    .find((b) => b.type === 'part' && b.path.startsWith(name ?? ' ') && b.number === Number(number));
  if (!block) throw new Fatal(`FAILED: unable to determine partition info for ${name} ${number}`, 2, false);
  p.line(`NOCHANGE: partition ${number} is size ${Math.floor(block.size / 512)}. it cannot be grown`);
  return 1;
};

/* --------------------------------------------------------- RAID ---------------------------------------------------- */

export const mdadm: Program = async (p) => {
  const { storage } = p.host;
  const args = p.args.flatMap((a) =>
    /^-(Cv|vC)$/.test(a)
      ? ['-C', '-v']
      : a === '-Dsv' || a === '-Ds' || a === '-Es'
        ? [`${a.slice(0, 2)}`, '-s']
        : [a]
  );
  const { opts, rest } = options(
    p,
    'CADESQFGl:n:c:x:vqRfe:N:u:o:sXa:m:p:tbIrVh',
    {
      create: 'C',
      assemble: 'A',
      detail: 'D',
      examine: 'E',
      stop: 'S',
      query: 'Q',
      grow: 'G',
      monitor: 'M',
      'level:': 'l',
      'raid-devices:': 'n',
      'raid-disks:': 'n',
      'chunk:': 'c',
      'spare-devices:': 'x',
      verbose: 'v',
      quiet: 'q',
      run: 'R',
      force: 'f',
      'metadata:': 'e',
      'name:': 'N',
      'uuid:': 'u',
      'homehost:': 'homehost',
      scan: 's',
      'bitmap:': 'bitmap',
      'assume-clean': 'clean',
      'zero-superblock': 'zero',
      fail: 'fail',
      remove: 'r',
      add: 'add',
      misc: 'misc',
      brief: 'b',
      version: 'V',
      wait: 'wait',
      test: 't'
    },
    { args, status: 2 }
  );
  if (opts.V) return p.err('mdadm - v4.3 - 2024-02-15 - Ubuntu 4.3-1ubuntu2.1\n');
  const nameOf = (text: string): string =>
    /^\/dev\/md\//.test(text)
      ? `md${/^\d+$/.test(text.slice(8)) ? text.slice(8) : 127}`
      : text.replace('/dev/', '');
  const uuidText = (uuid: string): string => uuid.replace(/-/g, '').replace(/(.{8})(?=.)/g, '$1:');
  if (p.uid) throw new Fatal('must be super-user to perform this action');
  if (opts.C) {
    const [array, ...names] = rest;
    if (!array) throw new Fatal('an md device must be given in this mode', 2);
    if (!opts.l) throw new Fatal('a RAID level is needed to create an array.', 2);
    const level = String(opts.l).replace(/^raid/, '').replace('stripe', '0').replace('mirror', '1');
    if (!/^(0|1|4|5|6|10)$/.test(level)) throw new Fatal(`invalid raid level: ${String(opts.l)}`, 2);
    if (!opts.n)
      throw new Fatal(
        'a RAID level is needed to create an array.'.replace('RAID level', 'number of --raid-devices'),
        2
      );
    const count = Number(opts.n);
    if (names.length !== count + Number(opts.x ?? 0))
      throw new Fatal(
        names.length > count
          ? `You have listed more devices (${names.length}) than are in the array(${count})!`
          : `You haven't given enough devices (real or spare) to create this array`,
        1
      );
    if (count === 1 && !opts.f)
      throw new Fatal(
        `'1' is an unusual number of drives for an array, so it is probably\n     a mistake.  If you really mean it you will need to specify --force before\n     setting the number of drives.`,
        2
      );
    const minimum = { 5: 2, 6: 4, 10: 2 }[level] ?? 1;
    if (count < minimum) throw new Fatal(`at least ${minimum} raid-devices needed for level ${level}`, 2);
    const name = nameOf(array);
    if (storage.record.arrays.some((a) => a.name === name))
      throw new Fatal(`cannot open ${array}: Device or resource busy`);
    const members: string[] = [];
    let old = false;
    for (const text of names) {
      const block = device(p, text);
      if (!block) throw new Fatal(`cannot open ${text}: No such file or directory`);
      if (storage.user(block.name)) throw new Fatal(`cannot open ${text}: Device or resource busy`);
      const content = storage.content(block.name);
      if (content) {
        old = true;
        p.err(
          `mdadm: ${text} appears to contain ${content.type === 'linux_raid_member' ? 'an md array' : `an ${content.type}fs file system`}\n       size=${Math.floor(block.size / 1024)}K  mtime=${stamp(p.host, '%a %b %e %H:%M:%S %Y')}\n`
        );
      }
      members.push(block.name);
    }
    if (level === '1' && !opts.e)
      p.err(
        "mdadm: Note: this array has metadata at the start and\n    may not be suitable as a boot device.  If you plan to\n    store '/boot' on this device please ensure that\n    your boot-loader understands md/v1.x metadata, or use\n    --metadata=0.90\n"
      );
    const chunk =
      typeof opts.c === 'string' ? (/^\d+$/.test(opts.c) ? Number(opts.c) : bytes(opts.c) / 1024) : 512;
    if (opts.v)
      p.err(
        `mdadm: ${level === '1' ? `size set to ${Math.floor(Math.min(...members.map((m) => storage.find(m)?.size ?? 0)) / 1024)}K` : `chunk size defaults to ${chunk}K`}\n`
      );
    if ((old || level === '1') && !opts.R && !opts.f) {
      const answer = p.stdin.isTty ? await p.ask('Continue creating array? ') : await p.stdin.readLine();
      if (!/^y/i.test(answer ?? '')) throw new Fatal('create aborted.');
    }
    if (typeof opts.e !== 'string' || opts.e === 'default')
      p.err('mdadm: Defaulting to version 1.2 metadata\n');
    const uuid = crypto.randomUUID();
    storage.edit((s) => {
      for (const m of members)
        s.content[m] = {
          type: 'linux_raid_member',
          uuid,
          label: `${p.host.name}:${/\d+$/.exec(name)?.[0] ?? name}`
        };
      s.arrays.push({ name, level, members, chunkKb: chunk, uuid, createdAt: clock.now() });
      delete s.content[name];
    });
    await p.sleep(250);
    p.err(`mdadm: array ${array} started.\n`);
    return 0;
  }
  if (opts.D || opts.E) {
    const arrays = storage.record.arrays;
    if (opts.s || opts.b) {
      for (const a of arrays)
        p.line(
          `ARRAY /dev/${opts.E ? a.name.replace('md', 'md/') : a.name} metadata=1.2 name=${p.host.name}:${/\d+$/.exec(a.name)?.[0]} UUID=${uuidText(a.uuid)}`
        );
      return 0;
    }
    for (const text of rest) {
      const a = arrays.find((x) => x.name === nameOf(text));
      const block = device(p, text);
      if (!a || !block) {
        if (opts.E && block) {
          const c = storage.content(block.name);
          if (c?.type === 'linux_raid_member') {
            const own = arrays.find((x) => x.members.includes(block.name));
            p.line(
              `${text}:\n          Magic : a92b4efc\n        Version : 1.2\n     Array UUID : ${uuidText(c.uuid)}\n           Name : ${c.label}\n     Raid Level : raid${own?.level ?? '0'}\n   Raid Devices : ${own?.members.length ?? 1}\n          State : clean`
            );
            continue;
          }
          p.err(`mdadm: No md superblock detected on ${text}.\n`);
          return 1;
        }
        p.err(
          block
            ? `mdadm: ${text} does not appear to be an md device\n`
            : `mdadm: cannot open ${text}: No such file or directory\n`
        );
        return 1;
      }
      const kib = Math.floor(block.size / 1024);
      p.line(
        [
          `/dev/${a.name}:`,
          '           Version : 1.2',
          `     Creation Time : ${stamp(p.host, '%a %b %e %H:%M:%S %Y', a.createdAt)}`,
          `        Raid Level : raid${a.level}`,
          `        Array Size : ${kib} (${(block.size / GIB).toFixed(2)} GiB ${(block.size / 1e9).toFixed(2)} GB)`,
          `      Raid Devices : ${a.members.length}`,
          `     Total Devices : ${a.members.length}`,
          '       Persistence : Superblock is persistent',
          '',
          `       Update Time : ${stamp(p.host, '%a %b %e %H:%M:%S %Y', a.createdAt)}`,
          '             State : clean ',
          `    Active Devices : ${a.members.length}`,
          `   Working Devices : ${a.members.length}`,
          '    Failed Devices : 0',
          '     Spare Devices : 0',
          '',
          ...(a.level === '1'
            ? []
            : [
                `            Layout : ${a.level === '0' ? '-unknown-' : a.level === '10' ? 'near=2' : 'left-symmetric'}`,
                `        Chunk Size : ${a.chunkKb}K`,
                ''
              ]),
          `Consistency Policy : ${a.level === '0' ? 'none' : 'resync'}`,
          '',
          `              Name : ${p.host.name}:${/\d+$/.exec(a.name)?.[0]}  (local to host ${p.host.name})`,
          `              UUID : ${uuidText(a.uuid)}`,
          '            Events : 0',
          '',
          '    Number   Major   Minor   RaidDevice State',
          ...a.members.map((m, i) => {
            const b = storage.find(m);
            return `    ${String(i).padStart(4)}     ${String(b?.major ?? 0).padStart(3)}      ${String(b?.minor ?? 0).padStart(3)}     ${String(i).padStart(5)}      active sync   /dev/${m}`;
          })
        ].join('\n')
      );
    }
    return 0;
  }
  if (opts.S) {
    const names = opts.s ? storage.record.arrays.map((a) => a.name) : rest.map(nameOf);
    for (const name of names) {
      if (!storage.record.arrays.some((a) => a.name === name))
        throw new Fatal(`error opening ${rest[0]}: No such file or directory`);
      if (storage.user(name))
        throw new Fatal(
          `Cannot get exclusive access to /dev/${name}:Perhaps a running process, mounted filesystem or active volume group?`
        );
      const uuid = storage.content(name);
      storage.edit((s) => {
        s.arrays = s.arrays.filter((a) => a.name !== name);
        void uuid;
      });
      p.err(`mdadm: stopped /dev/${name}\n`);
    }
    return 0;
  }
  if (opts.zero) {
    for (const text of rest) {
      const block = device(p, text);
      if (!block) throw new Fatal(`Couldn't open ${text} for write - not zeroing`);
      if (storage.user(block.name)) throw new Fatal(`Couldn't open ${text} for write - not zeroing`);
      if (storage.content(block.name)?.type !== 'linux_raid_member')
        p.err(`mdadm: Unrecognised md component device - ${text}\n`);
      else await storage.wipe(block.name);
    }
    return 0;
  }
  if (opts.A) {
    if (opts.s) {
      if (!storage.record.arrays.length) p.err('mdadm: No arrays found in config file or automatically\n');
      return storage.record.arrays.length ? 0 : 1;
    }
    const [array, ...names] = rest;
    const name = nameOf(array ?? '');
    if (storage.record.arrays.some((a) => a.name === name)) throw new Fatal(`${array} is already in use.`, 2);
    const members = names.map((n) => device(p, n)?.name ?? '');
    const first = storage.content(members[0] ?? '');
    if (first?.type !== 'linux_raid_member') throw new Fatal(`no recogniseable superblock on ${names[0]}`, 1);
    storage.edit(
      (s) =>
        void s.arrays.push({
          name,
          level: '0',
          members,
          chunkKb: 512,
          uuid: first.uuid,
          createdAt: clock.now()
        })
    );
    p.err(`mdadm: ${array} has been started with ${members.length} drives.\n`);
    return 0;
  }
  if (opts.G || opts.wait || opts.M) return 0;
  throw new Fatal('No action given', 2);
};

/* ---------------------------------------------------------- LVM ---------------------------------------------------- */

const lvmRoot = (p: Proc): void => {
  if (p.uid)
    throw new Fatal(
      '  WARNING: Running as a non-root user. Functionality may be unavailable.\n  /run/lock/lvm/P_global:aux: open failed: Permission denied',
      5,
      false
    );
};
const small = (n: number): string =>
  human(n)
    .toLowerCase()
    .replace(/^([\d.]+)([kmgt])$/, (_, a: string, u: string) => `${Number(a).toFixed(2)}${u}`);
const groupSize = (p: Proc, name: string): number =>
  (p.host.storage.record.groups.find((g) => g.name === name)?.devices ?? []).reduce(
    (sum, d) => sum + Math.floor((p.host.storage.find(d)?.size ?? 0) / (4 * MIB) - 1) * 4 * MIB,
    0
  );
const groupFree = (p: Proc, name: string): number =>
  groupSize(p, name) -
  p.host.storage.record.logical.filter((l) => l.group === name).reduce((sum, l) => sum + l.size, 0);

export const pvcreate: Program = (p) => {
  const { opts, rest } = options(
    p,
    'fyuZ:v',
    { force: 'f', yes: 'y', 'dataalignment:': 'x', 'zero:': 'Z', 'metadatasize:': 'x', verbose: 'v' },
    { status: 3 }
  );
  lvmRoot(p);
  if (!rest.length) throw new Fatal('  Please enter a physical volume path.', 3, false);
  const { storage } = p.host;
  for (const name of rest) {
    const block = device(p, name);
    if (!block) throw new Fatal(`  No device found for ${name}.`, 5, false);
    if (storage.user(block.name))
      throw new Fatal(
        `  Cannot use ${name}: device is ${storage.user(block.name)?.kind === 'partitions' ? 'partitioned' : 'in use'}`,
        5,
        false
      );
    const old = storage.content(block.name);
    if (old && old.type !== 'LVM2_member' && !opts.y && !opts.f)
      throw new Fatal(
        `WARNING: ${old.type} signature detected on ${name}. Wipe it? [y/n]: [n]\n  Aborted wiping of ${old.type}.\n  1 existing signature left on the device.`,
        5,
        false
      );
    storage.edit((s) => void (s.content[block.name] = { type: 'LVM2_member', uuid: crypto.randomUUID() }));
    p.line(`  Physical volume "${name}" successfully created.`);
  }
};
export const vgcreate: Program = async (p) => {
  const { rest } = options(p, 'fyS:s:v', { 'physicalextentsize:': 's', yes: 'y', force: 'f' }, { status: 3 });
  lvmRoot(p);
  const [name, ...devices] = rest;
  if (!name || !devices.length)
    throw new Fatal('  Please provide volume group name and physical volumes', 3, false);
  const { storage } = p.host;
  if (storage.record.groups.some((g) => g.name === name))
    throw new Fatal(`  A volume group called ${name} already exists.`, 5, false);
  const names: string[] = [];
  for (const text of devices) {
    const block = device(p, text);
    if (!block) throw new Fatal(`  No device found for ${text}.`, 5, false);
    if (storage.content(block.name)?.type !== 'LVM2_member') {
      if (storage.user(block.name)) throw new Fatal(`  Cannot use ${text}: device is in use`, 5, false);
      storage.edit((s) => void (s.content[block.name] = { type: 'LVM2_member', uuid: crypto.randomUUID() }));
      p.line(`  Physical volume "${text}" successfully created.`);
    }
    names.push(block.name);
  }
  storage.edit((s) => void s.groups.push({ name, devices: names, uuid: crypto.randomUUID() }));
  p.line(`  Volume group "${name}" successfully created`);
};
export const vgextend: Program = (p) => {
  const { rest } = options(p, 'fyv');
  lvmRoot(p);
  const [name, ...devices] = rest;
  if (!p.host.storage.record.groups.some((g) => g.name === name))
    throw new Fatal(`  Volume group "${name}" not found`, 5, false);
  const names = devices.map((d) => device(p, d)?.name).filter((d): d is string => !!d);
  p.host.storage.edit((s) => {
    for (const d of names) s.content[d] = { type: 'LVM2_member', uuid: crypto.randomUUID() };
    s.groups.find((g) => g.name === name)?.devices.push(...names);
  });
  p.line(`  Volume group "${name}" successfully extended`);
};
export const lvcreate: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'l:L:n:i:I:yT:ZW:rm:',
    {
      'extents:': 'l',
      'size:': 'L',
      'name:': 'n',
      'stripes:': 'i',
      'stripesize:': 'I',
      yes: 'y',
      'type:': 'type',
      'thinpool:': 'T'
    },
    { status: 3 }
  );
  lvmRoot(p);
  const { storage } = p.host;
  const [text] = rest;
  const group = text?.replace(/^\/dev\//, '');
  if (!storage.record.groups.some((g) => g.name === group))
    throw new Fatal(`  Volume group "${group}" not found\n  Cannot process volume group ${group}`, 5, false);
  const room = groupFree(p, group);
  let size = NaN;
  if (typeof opts.L === 'string') size = bytes(opts.L, 0, MIB);
  else if (typeof opts.l === 'string') {
    const m = /^(\d+)%(FREE|VG|PVS)$/i.exec(opts.l);
    size = m
      ? ((m[2].toUpperCase() === 'FREE' ? room : groupSize(p, group)) * Number(m[1])) / 100
      : Number(opts.l) * 4 * MIB;
  }
  if (Number.isNaN(size)) throw new Fatal('  Please specify a logical volume size (-L or -l).', 3, false);
  size = Math.ceil(size / (4 * MIB) - 1e-9) * 4 * MIB;
  if (size > room)
    throw new Fatal(
      `  Volume group "${group}" has insufficient free space (${Math.floor(room / (4 * MIB))} extents): ${size / (4 * MIB)} required.`,
      5,
      false
    );
  let name = typeof opts.n === 'string' ? opts.n.replace(/^.*\//, '') : '';
  if (!name) {
    let n = 0;
    while (storage.record.logical.some((l) => l.group === group && l.name === `lvol${n}`)) n++;
    name = `lvol${n}`;
  }
  if (storage.record.logical.some((l) => l.group === group && l.name === name))
    throw new Fatal(`  Logical Volume "${name}" already exists in volume group "${group}"`, 5, false);
  storage.edit((s) => void s.logical.push({ group, name, size }));
  p.line(`  Logical volume "${name}" created.`);
};
const lvOf = (p: Proc, text: string): { group: string; name: string; size: number } => {
  const [group, name] = text.replace(/^\/dev\//, '').split('/');
  const found =
    p.host.storage.record.logical.find((l) => l.group === group && l.name === name) ??
    p.host.storage.record.logical.find((l) => text === `/dev/mapper/${l.group}-${l.name}`);
  if (!found) throw new Fatal(`  Failed to find logical volume "${group}/${name}"`, 5, false);
  return found;
};
export const lvextend: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'l:L:rnfy',
    { 'extents:': 'l', 'size:': 'L', resizefs: 'r' },
    { status: 3 }
  );
  lvmRoot(p);
  const lv = lvOf(p, rest[0] ?? '');
  const room = groupFree(p, lv.group);
  const text = String(opts.L ?? opts.l ?? '');
  const plus = text.startsWith('+');
  const m = /^\+?(\d+)%(FREE|VG)$/i.exec(text);
  const amount = m
    ? ((m[2].toUpperCase() === 'FREE' ? room : groupSize(p, lv.group)) * Number(m[1])) / 100
    : opts.L
      ? bytes(text.replace('+', ''), 0, MIB)
      : Number(text.replace('+', '')) * 4 * MIB;
  const size = Math.floor((plus ? lv.size + amount : amount) / (4 * MIB)) * 4 * MIB;
  if (!(size > lv.size))
    throw new Fatal(
      `  New size given (${size / (4 * MIB)} extents) not larger than existing size (${lv.size / (4 * MIB)} extents)`,
      5,
      false
    );
  if (size - lv.size > room)
    throw new Fatal(
      `  Insufficient free space: ${(size - lv.size) / (4 * MIB)} extents needed, but only ${room / (4 * MIB)} available`,
      5,
      false
    );
  p.line(
    `  Size of logical volume ${lv.group}/${lv.name} changed from ${small(lv.size)} (${lv.size / (4 * MIB)} extents) to ${small(size)} (${size / (4 * MIB)} extents).\n  Logical volume ${lv.group}/${lv.name} successfully resized.`
  );
  p.host.storage.edit((s) => {
    const found = s.logical.find((l) => l.group === lv.group && l.name === lv.name);
    if (found) found.size = size;
  });
};
export const lvremove: Program = (p) => {
  const { rest } = options(p, 'fyv');
  lvmRoot(p);
  const lv = lvOf(p, rest[0] ?? '');
  const block = p.host.storage.find(`/dev/${lv.group}/${lv.name}`);
  if (block && p.host.storage.user(block.name))
    throw new Fatal(`  Logical volume ${lv.group}/${lv.name} contains a filesystem in use.`, 5, false);
  p.host.storage.edit(
    (s) => void (s.logical = s.logical.filter((l) => !(l.group === lv.group && l.name === lv.name)))
  );
  p.line(`  Logical volume "${lv.name}" successfully removed.`);
};
export const vgremove: Program = (p) => {
  const { rest } = options(p, 'fyv');
  lvmRoot(p);
  const [name] = rest;
  const { storage } = p.host;
  if (!storage.record.groups.some((g) => g.name === name))
    throw new Fatal(`  Volume group "${name}" not found\n  Cannot process volume group ${name}`, 5, false);
  if (storage.record.logical.some((l) => l.group === name) && !p.args.some((a) => /^-\w*[fy]/.test(a)))
    throw new Fatal(`  Volume group ${name} still contains logical volumes.`, 5, false);
  storage.edit((s) => {
    s.groups = s.groups.filter((g) => g.name !== name);
    s.logical = s.logical.filter((l) => l.group !== name);
  });
  p.line(`  Volume group "${name}" successfully removed`);
};
export const pvremove: Program = async (p) => {
  lvmRoot(p);
  for (const name of p.args.filter((a) => !a.startsWith('-'))) {
    const block = device(p, name);
    if (!block || p.host.storage.content(block.name)?.type !== 'LVM2_member')
      throw new Fatal(`  No PV found on device ${name}.`, 5, false);
    if (p.host.storage.record.groups.some((g) => g.devices.includes(block.name)))
      throw new Fatal(
        `  PV ${name} is used by VG ${p.host.storage.record.groups.find((g) => g.devices.includes(block.name))?.name} so please use vgreduce first.`,
        5,
        false
      );
    await p.host.storage.wipe(block.name);
    p.line(`  Labels on physical volume "${name}" successfully wiped.`);
  }
};
/** pvs, vgs, lvs and their long forms. */
export const lvmList: Program = (p) => {
  const { opts } = options(
    p,
    'aso:vS:',
    { noheadings: 'n', 'options:': 'o', 'units:': 'units', nosuffix: 'nosuffix' },
    { status: 3 }
  );
  lvmRoot(p);
  const { storage } = p.host;
  const { groups, logical, content } = storage.record;
  const pvs = Object.entries(content)
    .filter(([, c]) => c.type === 'LVM2_member')
    .map(([n]) => n);
  const head = !opts.n;
  const print = (names: string[], rows: string[][], right: boolean[]): void => {
    if (rows.length)
      for (const line of columns([...(head ? [names] : []), ...rows], right)) p.line(`  ${line}`);
  };
  if (p.name === 'pvs')
    print(
      ['PV', 'VG', 'Fmt', 'Attr', 'PSize', 'PFree'],
      pvs.map((n) => {
        const g = groups.find((x) => x.devices.includes(n));
        const size = storage.find(n)?.size ?? 0;
        return [
          storage.find(n)?.path ?? n,
          g?.name ?? '',
          'lvm2',
          g ? 'a--' : '---',
          small(size),
          g ? small(Math.min(size, groupFree(p, g.name))) : small(size)
        ];
      }),
      [false, false, false, false, true, true]
    );
  else if (p.name === 'vgs')
    print(
      ['VG', '#PV', '#LV', '#SN', 'Attr', 'VSize', 'VFree'],
      groups.map((g) => [
        g.name,
        String(g.devices.length),
        String(logical.filter((l) => l.group === g.name).length),
        '0',
        'wz--n-',
        small(groupSize(p, g.name)),
        small(groupFree(p, g.name))
      ]),
      [false, true, true, true, false, true, true]
    );
  else if (p.name === 'lvs')
    print(
      ['LV', 'VG', 'Attr', 'LSize'],
      logical.map((l) => [
        l.name,
        l.group,
        storage.mounts().some((m) => m.device === storage.find(`/dev/${l.group}/${l.name}`)?.path)
          ? '-wi-ao----'
          : '-wi-a-----',
        small(l.size)
      ]),
      [false, false, false, true]
    );
  else if (p.name === 'vgdisplay')
    for (const g of groups)
      p.line(
        `  --- Volume group ---\n  VG Name               ${g.name}\n  Format                lvm2\n  VG Access             read/write\n  VG Status             resizable\n  Cur LV                ${logical.filter((l) => l.group === g.name).length}\n  Cur PV                ${g.devices.length}\n  VG Size               ${human(groupSize(p, g.name))}iB\n  PE Size               4.00 MiB\n  Free  PE / Size       ${groupFree(p, g.name) / (4 * MIB)} / ${human(groupFree(p, g.name))}iB\n  VG UUID               ${g.uuid}\n   `
      );
  else if (p.name === 'lvdisplay')
    for (const l of logical)
      p.line(
        `  --- Logical volume ---\n  LV Path                /dev/${l.group}/${l.name}\n  LV Name                ${l.name}\n  VG Name                ${l.group}\n  LV Write Access        read/write\n  LV Status              available\n  LV Size                ${human(l.size)}iB\n  Segments               1\n   `
      );
  else if (p.name === 'pvdisplay')
    for (const n of pvs)
      p.line(
        `  --- Physical volume ---\n  PV Name               /dev/${n}\n  VG Name               ${groups.find((g) => g.devices.includes(n))?.name ?? ''}\n  PV Size               ${human(storage.find(n)?.size ?? 0)}iB\n   `
      );
  else if (p.name === 'pvscan' || p.name === 'vgscan')
    p.line(pvs.length ? `  Total: ${pvs.length} in use` : '  No matching physical volumes found');
};

/* ------------------------------------------------------ loop and swap ----------------------------------------------- */

function attachLoop(p: Proc, file: string, size: number, wanted?: number): number {
  const { storage } = p.host;
  let number = wanted ?? 0;
  if (wanted === undefined) while (storage.record.loops.some((l) => l.number === number)) number++;
  storage.edit((s) => {
    s.loops.push({ number, file, size: Math.floor(size / 512) * 512 });
    const image = s.content[`file:${file}`];
    if (image) s.content[`loop${number}`] = image;
    else delete s.content[`loop${number}`];
  });
  return number;
}
export const losetup: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'aAb:c:d:Dfj:lLo:PrnO:v',
    {
      all: 'a',
      find: 'f',
      show: 'show',
      detach: 'dd',
      'detach-all': 'D',
      'associated:': 'j',
      partscan: 'P',
      'read-only': 'r',
      'offset:': 'o',
      list: 'l',
      noheadings: 'n',
      'output:': 'O',
      'direct-io?': 'x'
    },
    { args: p.args.flatMap((a) => (a === '-fP' ? ['-f', '-P'] : [a])) }
  );
  const { storage } = p.host;
  const { loops } = storage.record;
  const letGo = (number: number): void => {
    const loop = loops.find((l) => l.number === number);
    if (!loop) throw new Fatal(`/dev/loop${number}: detach failed: No such device or address`);
    keepImage(p, loop.file, `loop${number}`);
    storage.edit((s) => void (s.loops = s.loops.filter((l) => l.number !== number)));
  };
  if (opts.d || opts.dd || opts.D) {
    root(p, 'detach failed: Permission denied');
    for (const name of opts.D
      ? loops.map((l) => `/dev/loop${l.number}`)
      : [...(typeof opts.d === 'string' ? [opts.d] : []), ...rest])
      letGo(Number(name.replace('/dev/loop', '')));
    return 0;
  }
  if (opts.f && !rest.length) {
    let n = 0;
    while (loops.some((l) => l.number === n)) n++;
    return p.line(`/dev/loop${n}`);
  }
  const file = opts.f ? rest[0] : rest[1];
  if (file) {
    root(p, `${file}: failed to set up loop device: Permission denied`);
    const stat = await p.fs.stat(p.path(file));
    if (stat?.type !== 'file')
      throw new Fatal(`${file}: failed to set up loop device: No such file or directory`);
    const n = attachLoop(
      p,
      stat.path,
      stat.size,
      opts.f ? undefined : Number(rest[0].replace('/dev/loop', ''))
    );
    if (opts.show) p.line(`/dev/loop${n}`);
    return 0;
  }
  const shown = loops.filter(
    (l) => (!opts.j || l.file === p.path(String(opts.j))) && (!rest[0] || rest[0] === `/dev/loop${l.number}`)
  );
  if (opts.a || opts.j || rest[0]) for (const l of shown) p.line(`/dev/loop${l.number}: []: (${l.file})`);
  else if (shown.length)
    for (const line of columns(
      [
        ['NAME', 'SIZELIMIT', 'OFFSET', 'AUTOCLEAR', 'RO', 'BACK-FILE', 'DIO', 'LOG-SEC'],
        ...shown.map((l) => [`/dev/loop${l.number}`, '0', '0', '0', '0', l.file, '0', '512'])
      ],
      [false, true, true, true, true, false, true, true]
    ))
      p.line(line);
  return 0;
};

export const mkswap: Program = async (p) => {
  const { opts, rest } = options(p, 'cfL:p:U:v:', { 'label:': 'L', force: 'f', 'uuid:': 'U' });
  const [name] = rest;
  if (!name) throw new Fatal('error: Nowhere to set up swap on?');
  const block = device(p, name);
  const stat = block ? null : await p.fs.stat(p.path(name));
  const size = block?.size ?? stat?.size ?? 0;
  if (!block && stat?.type !== 'file') throw new Fatal(`cannot open ${name}: No such file or directory`);
  if (size < 40 * KIB) throw new Fatal(`error: swap area needs to be at least 40 KiB`);
  if (stat && stat.mode & 0o077)
    p.err(
      `mkswap: ${name}: insecure permissions ${stat.mode.toString(8).padStart(4, '0')}, fix with: chmod 0600 ${name}\n`
    );
  if (block && p.host.storage.user(block.name))
    throw new Fatal(`error: ${name} is mounted; will not make swapspace`);
  const uuid = crypto.randomUUID();
  p.host.storage.edit(
    (s) =>
      void (s.content[block?.name ?? `file:${stat?.path}`] = {
        type: 'swap',
        uuid,
        ...(typeof opts.L === 'string' ? { label: opts.L } : {})
      })
  );
  p.line(
    `Setting up swapspace version 1, size = ${human(size - 4096).replace(/([KMGT])$/, ' $1iB')} (${size - 4096} bytes)\n${typeof opts.L === 'string' ? `LABEL=${opts.L}` : 'no label'}, UUID=${uuid}`
  );
};
export const swapon: Program = async (p) => {
  const { opts, rest } = options(p, 'ad::efp:sv', {
    all: 'a',
    'show?': 'show',
    summary: 's',
    'priority:': 'p',
    noheadings: 'n',
    bytes: 'b',
    verbose: 'v'
  });
  const { storage } = p.host;
  const { swaps } = storage.record;
  if (opts.s) return p.out(swaps.length ? await p.fs.readText('/proc/swaps') : '');
  if (opts.show || (!rest.length && !opts.a)) {
    if (!swaps.length) return 0;
    const names =
      typeof opts.show === 'string'
        ? opts.show.toUpperCase().split(',')
        : ['NAME', 'TYPE', 'SIZE', 'USED', 'PRIO'];
    const value = (s: (typeof swaps)[number], key: string): string =>
      ({
        NAME: s.device,
        TYPE: s.device.startsWith('/dev/') ? 'partition' : 'file',
        SIZE: opts.b ? String(s.size) : human(s.size),
        USED: opts.b ? '0' : '0B',
        PRIO: String(s.priority)
      })[key] ?? '';
    for (const line of columns(
      [...(opts.n ? [] : [names]), ...swaps.map((s) => names.map((n) => value(s, n)))],
      names.map((n) => /SIZE|USED|PRIO/.test(n))
    ))
      p.line(line);
    return 0;
  }
  root(p, `cannot open ${rest[0] ?? '/etc/fstab'}: Permission denied`, 255);
  const names = opts.a ? (await storage.fstab()).filter((l) => l.type === 'swap').map((l) => l.device) : rest;
  for (const name of names) {
    const block = storage.find(name) ?? device(p, name);
    const stat = block ? null : await p.fs.stat(p.path(name));
    const size = block?.size ?? stat?.size;
    const path = block?.path ?? stat?.path ?? name;
    if (!size) throw new Fatal(`cannot open ${name}: No such file or directory`, 255);
    if (storage.record.swaps.some((s) => s.device === path)) {
      if (opts.a) continue;
      throw new Fatal(`${name}: swapon failed: Device or resource busy`, 255);
    }
    if (storage.content(block?.name ?? `file:${path}`)?.type !== 'swap')
      throw new Fatal(`${name}: read swap header failed`, 255);
    if (stat && stat.mode & 0o077)
      p.err(
        `swapon: ${name}: insecure permissions ${stat.mode.toString(8).padStart(4, '0')}, 0600 suggested.\n`
      );
    storage.edit(
      (s) =>
        void s.swaps.push({ device: path, size, priority: opts.p ? Number(opts.p) : -2 - s.swaps.length })
    );
  }
  return 0;
};
export const swapoff: Program = (p) => {
  const { opts, rest } = options(p, 'av', { all: 'a', verbose: 'v' });
  root(p, 'Not superuser.', 1);
  const { storage } = p.host;
  if (opts.a) storage.edit((s) => void (s.swaps = []));
  for (const name of rest) {
    const path = storage.find(name)?.path ?? p.path(name);
    if (!storage.record.swaps.some((s) => s.device === path))
      throw new Fatal(
        `${name}: swapoff failed: ${storage.find(name) ? 'Invalid argument' : 'No such file or directory'}`,
        4
      );
    storage.edit((s) => void (s.swaps = s.swaps.filter((x) => x.device !== path)));
  }
};

export const blockdev: Program = (p) => {
  const flags = p.args.filter((a) => a.startsWith('--'));
  const names = p.args.filter((a) => a.startsWith('/'));
  for (const name of names) {
    const block = device(p, name);
    if (!block) throw new Fatal(`cannot open ${name}: No such file or directory`);
    root(p, `cannot open ${name}: Permission denied`);
    const path = `/sys/block/${block.name}/queue/read_ahead_kb`;
    for (const flag of flags) {
      if (flag === '--getsize64') p.line(String(block.size));
      else if (flag === '--getsz') p.line(String(Math.floor(block.size / 512)));
      else if (flag === '--getss' || flag === '--getpbsz') p.line('512');
      else if (flag === '--getbsz') p.line('4096');
      else if (flag === '--getro') p.line('0');
      else if (flag === '--getra') p.line(String(Number(p.host.record.kernel?.[path] ?? 128) * 2));
      else if (flag.startsWith('--setra')) {
        const n = Number(p.args[p.args.indexOf(flag) + 1] ?? 256);
        p.host.update((r) => void (r.kernel = { ...r.kernel, [path]: String(Math.floor(n / 2)) }));
      } else if (!/^--(flushbufs|rereadpt|setro|setrw|report)$/.test(flag))
        throw new Fatal(`Unknown command: ${flag}`);
    }
  }
};

export const nvme: Program = (p) => {
  const [verb = 'help', ...rest] = p.args;
  const disks = p.host.storage.blocks().filter((b) => b.name.startsWith('nvme') && b.type === 'disk');
  if (verb === 'version') return p.line('nvme version 2.8 (git 2.8)\nlibnvme version 1.8 (git 1.8)');
  if (verb === 'list') {
    if (rest.some((a) => /json/.test(a)))
      return p.line(
        JSON.stringify(
          {
            Devices: disks.map((d) => ({
              DevicePath: d.path,
              ModelNumber: d.model,
              SerialNumber: d.serial,
              PhysicalSize: d.size,
              SectorSize: 512
            }))
          },
          null,
          2
        )
      );
    p.line(
      'Node                  Generic               SN                   Model                                    Namespace  Usage                      Format           FW Rev  \n--------------------- --------------------- -------------------- ---------------------------------------- ---------- -------------------------- ---------------- --------'
    );
    for (const d of disks)
      p.line(
        `${d.path.padEnd(21)} ${d.path.replace('nvme', 'ng').padEnd(21)} ${(d.serial ?? '').padEnd(20)} ${(d.model ?? '').padEnd(40)} 0x1        ${(d.size / 1e9).toFixed(2)}  GB / ${(d.size / 1e9).toFixed(2)}  GB    512   B +  0 B   GDC7502Q`
      );
    return 0;
  }
  if (verb === 'smart-log') {
    const disk = disks.find((d) => d.path === rest[0] || d.path.startsWith(rest[0] ?? ' '));
    if (!disk) throw new Fatal(`Failed to open ${rest[0]}: No such file or directory`, 1, false);
    root(p, `Failed to open ${rest[0]}: Permission denied`);
    return p.line(
      `Smart Log for NVME device:${disk.name} namespace-id:ffffffff\ncritical_warning\t\t\t: 0\ntemperature\t\t\t\t: 36 °C (309 K)\navailable_spare\t\t\t\t: 100%\navailable_spare_threshold\t\t: 10%\npercentage_used\t\t\t\t: 0%`
    );
  }
  throw new Fatal(`ERROR: Invalid sub-command '${verb}' for global (null)`, 1, false);
};

export const updateInitramfs: Program = async (p) => {
  root(p, 'You need to be root to do that.');
  p.line(`update-initramfs: Generating /boot/initrd.img-${p.host.kernel}`);
  await p.sleep(1500);
};

export type { MountEntry };
