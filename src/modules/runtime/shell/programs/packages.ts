import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { request } from '../host/network';
import { normalizeDist } from '../host/host';
import { APT, PREINSTALLED } from '../host/packages';
import { Fatal, options } from '../host/proc';
import { reason } from '../host/errors';
import { runScript } from './node';
import { stamp } from './util';
import type { Host } from '../host/host';
import type { Proc, Program } from '../host/proc';
import type { SimResponse } from '@/contracts/web';

const preinstalled = (host: Host): Iterable<string> => (host.kind === 'phone' ? [] : PREINSTALLED[host.kind]);
const isRoot = (p: Proc): boolean => p.host.uid === 0 || p.host.kind === 'phone' || 'SUDO_USER' in p.env;
/** Bytes per second of the machine's line. */
const lineSpeed = (p: Proc): number =>
  p.host.kind === 'phone' ? 9e6 : p.host.kind === 'owned' ? 60e6 : 95e6;

async function json<T>(p: Proc, url: string): Promise<T | null | 'offline'> {
  try {
    const response = await p.race(request(p.host, { url, headers: { accept: 'application/json' } }));
    if (response.status === 404) return null;
    return response.status === 200 ? (JSON.parse(response.body) as T) : 'offline';
  } catch {
    p.job.check();
    return 'offline';
  }
}

/* ---------------------------------------------------------- apt ---------------------------------------------------- */

interface Archive {
  version: string;
  kb: number;
  about: string;
  needs?: string[];
}
const codename = (p: Proc): string => ({ '22.04': 'jammy', '20.04': 'focal' })[p.host.ubuntu] ?? 'noble';

/** A package of the archive: from the table, or asked from Launchpad, which knows them all. */
async function archive(p: Proc, name: string): Promise<Archive | null> {
  if (APT[name]) return APT[name];
  if (!/^[a-z0-9][a-z0-9+.-]+$/.test(name)) return null;
  const series = `https://api.launchpad.net/1.0/ubuntu/${codename(p)}/amd64`;
  const found = await json<{
    entries: {
      source_package_name: string;
      binary_package_version?: string;
      source_package_version: string;
    }[];
  }>(
    p,
    `https://api.launchpad.net/1.0/ubuntu/+archive/primary?ws.op=getPublishedBinaries&binary_name=${name}&exact_match=true&status=Published&distro_arch_series=${series}`
  );
  if (!found || found === 'offline' || !found.entries.length) return null;
  const [entry] = found.entries;
  return {
    version: entry.binary_package_version ?? entry.source_package_version,
    kb: 120 + (hash(name) % 4000),
    about: `package from ${entry.source_package_name}`
  };
}

export const apt: Program = async (p) => {
  if (p.host.kind === 'phone') return (await import('./termux/apt')).termuxApt(p);
  const { opts, rest } = options(
    p,
    'yqfmVst:o:',
    {
      yes: 'y',
      'assume-yes': 'y',
      quiet: 'q',
      'no-install-recommends': 'R',
      'fix-missing': 'm',
      'fix-broken': 'f',
      installed: 'installed',
      upgradable: 'upgradable',
      'only-upgrade': 'only',
      reinstall: 'reinstall',
      purge: 'purge',
      'allow-unauthenticated': 'allow',
      version: 'v',
      'dry-run': 's',
      'no-cache': 'nc',
      autoremove: 'ar'
    },
    { status: 100, args: p.args.map((a) => (a === '-qq' ? '-q' : a)) }
  );
  const { host } = p;
  const [verb, ...names] = rest;
  if (opts.v) return p.line('apt 2.7.14 (amd64)');
  if (p.name === 'apt' && !p.isTty)
    p.err('\nWARNING: apt does not have a stable CLI interface. Use with caution in scripts.\n\n');
  const needRoot = (): void => {
    if (!isRoot(p))
      throw new Fatal(
        verb === 'update'
          ? 'E: Could not open lock file /var/lib/apt/lists/lock - open (13: Permission denied)\nE: Unable to lock directory /var/lib/apt/lists/'
          : 'E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?',
        100,
        false
      );
  };
  const reading = (): void =>
    p.out(
      `Reading package lists... Done\nBuilding dependency tree... Done\nReading state information... Done\n`
    );
  const installed = (name: string): boolean => host.hasPackage(name);
  const fresh = host.record.aptUpdated || host.kind === 'owned' || host.kind === 'notebook';
  const label = (name: string, version: string): string => `${name}/${codename(p)}-updates ${version} amd64`;

  switch (verb) {
    case 'update': {
      needRoot();
      const suite = codename(p);
      const sources = [
        `http://archive.ubuntu.com/ubuntu ${suite}`,
        `http://security.ubuntu.com/ubuntu ${suite}-security`,
        `http://archive.ubuntu.com/ubuntu ${suite}-updates`,
        `http://archive.ubuntu.com/ubuntu ${suite}-backports`
      ];
      if (!(await online(p))) {
        const bad = sources[0].split('/')[2];
        p.err(
          `${sources.map((s, i) => `Err:${i + 1} ${s} InRelease\n  Temporary failure resolving '${bad}'`).join('\n')}\nReading package lists... Done\nW: Failed to fetch ${sources[0].replace(' ', '/dists/')}/InRelease  Temporary failure resolving '${bad}'\nW: Some index files failed to download. They have been ignored, or old ones used instead.\n`
        );
        return 0;
      }
      const again = host.record.aptUpdated;
      let n = 1;
      let kb = 0;
      const get = async (text: string, size: number): Promise<void> => {
        if (p.isTty)
          p.out(
            `\r\x1b[K${Math.min(99, n * 12)}% [${n} ${text.split(' ')[0]} ${Math.round(size / 3)} kB/${size} kB]`
          );
        await p.sleep(Math.min(900, 60 + ((size * 1000) / lineSpeed(p)) * 1000));
        p.out(
          `${p.isTty ? '\r\x1b[K' : ''}Get:${n++} ${text} [${size > 1000 ? `${(size / 1000).toFixed(size > 10_000 ? 1 : 0)} ${size > 1000 ? 'MB' : 'kB'}` : `${size} kB`}]\n`
        );
        kb += size;
      };
      const began = performance.now();
      for (const [i, s] of sources.entries()) {
        if (again && !i) p.line(`Hit:${n++} ${s} InRelease`);
        else await get(`${s} InRelease`, [256, 126, 126, 126][i]);
      }
      if (!again)
        for (const [s, size] of [
          [`${sources[0]}/universe amd64 Packages`, 19300],
          [`${sources[0]}/main amd64 Packages`, 1808],
          [`${sources[1]}/main amd64 Packages`, 1754],
          [`${sources[2]}/main amd64 Packages`, 2120],
          [`${sources[2]}/universe amd64 Packages`, 1960]
        ] as const)
          await get(s, size);
      p.line(
        `Fetched ${kb > 1000 ? `${(kb / 1000).toFixed(1)} MB` : `${kb} kB`} in ${Math.max(1, Math.round((performance.now() - began) / 1000))}s (${Math.round(kb / Math.max(1, (performance.now() - began) / 1000)).toLocaleString('en-US')} kB/s)`
      );
      host.update((r) => void (r.aptUpdated = true));
      p.out('Reading package lists... Done\n');
      if (p.name === 'apt')
        p.out(
          'Building dependency tree... Done\nReading state information... Done\nAll packages are up to date.\n'
        );
      return 0;
    }
    case 'upgrade':
    case 'dist-upgrade':
    case 'full-upgrade':
      needRoot();
      reading();
      return p.line(
        'Calculating upgrade... Done\n0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.'
      );
    case 'install':
    case 'reinstall': {
      needRoot();
      reading();
      const wanted: string[] = [];
      const missing: string[] = [];
      for (const raw of names) {
        if (raw.startsWith('.') || raw.startsWith('/') || raw.endsWith('.deb'))
          throw new Fatal(`E: Unsupported file ${raw} given on commandline`, 100, false);
        const name = raw.split('=')[0].replace(/:amd64$/, '');
        if (installed(name))
          p.line(
            `${name} is already the newest version (${host.record.packages[name] ?? APT[name]?.version ?? '1.0-1'}).`
          );
        else if (!fresh || !(await archive(p, name))) missing.push(name);
        else wanted.push(name);
      }
      if (missing.length)
        throw new Fatal(missing.map((m) => `E: Unable to locate package ${m}`).join('\n'), 100, false);
      const packages = new Map<string, Archive>();
      for (const name of wanted) {
        const entry = (await archive(p, name)) as Archive;
        packages.set(name, entry);
        for (const need of entry.needs ?? [])
          if (!installed(need))
            packages.set(
              need,
              APT[need] ?? {
                version: entry.version,
                kb: Math.round(entry.kb * 0.35) + (hash(need) % 90),
                about: ''
              }
            );
      }
      if (!packages.size) return p.line('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
      const extra = [...packages.keys()].filter((n) => !wanted.includes(n));
      const wrapped = (list: string[]): string =>
        list
          .sort()
          .join(' ')
          .replace(new RegExp(`(.{1,${Math.max(20, p.cols - 4)}})( |$)`, 'g'), '  $1\n');
      if (extra.length) p.out(`The following additional packages will be installed:\n${wrapped(extra)}`);
      p.out(`The following NEW packages will be installed:\n${wrapped([...packages.keys()])}`);
      const kb = [...packages.values()].reduce((sum, e) => sum + e.kb, 0);
      const download = Math.round(kb * 0.28);
      const size = (n: number): string =>
        n >= 10_000
          ? `${(n / 1000).toFixed(1)} MB`
          : n >= 1000
            ? `${n.toLocaleString('en-US')} kB`
            : `${n} kB`;
      p.line(
        `0 upgraded, ${packages.size} newly installed, 0 to remove and 0 not upgraded.\nNeed to get ${size(download)} of archives.\nAfter this operation, ${size(kb)} of additional disk space will be used.`
      );
      if (opts.s) return 0;
      if (extra.length && !opts.y) {
        const answer = await p.ask('Do you want to continue? [Y/n] ');
        if (answer === null || (answer.trim() && !/^y/i.test(answer.trim())))
          throw new Fatal('Abort.', 1, false);
      }
      if (!(await online(p)))
        throw new Fatal(
          `E: Failed to fetch http://archive.ubuntu.com/ubuntu/pool/main/  Temporary failure resolving 'archive.ubuntu.com'\nE: Unable to fetch some archives, maybe run apt-get update or try with --fix-missing?`,
          100,
          false
        );
      const base = `http://archive.ubuntu.com/ubuntu ${codename(p)}-updates/main amd64`;
      let i = 0;
      const began = performance.now();
      for (const [name, entry] of packages) {
        await p.sleep(Math.max(30, ((entry.kb * 280) / lineSpeed(p)) * 1000));
        p.line(`Get:${++i} ${base} ${name} amd64 ${entry.version} [${size(Math.round(entry.kb * 0.28))}]`);
      }
      const seconds = Math.max(1, Math.round((performance.now() - began) / 1000));
      p.line(
        `Fetched ${size(download)} in ${seconds}s (${Math.round(download / seconds).toLocaleString('en-US')} kB/s)`
      );
      p.err('debconf: delaying package configuration, since apt-utils is not installed\n');
      const progress = (done: number): void => {
        if (!p.isTty || opts.q) return;
        const width = Math.max(10, p.cols - 20);
        p.out(
          `\x1b[42;30mProgress: [${String(Math.round(done * 100)).padStart(3)}%]\x1b[0m [${'#'.repeat(Math.round(done * width)).padEnd(width, '.')}]\r`
        );
      };
      let step = 0;
      const files = 14_000 + (hash(host.key) % 9000);
      for (const [name, entry] of packages) {
        p.line(
          `${p.isTty ? '\x1b[K' : ''}Selecting previously unselected package ${name}.${step ? '' : `\n(Reading database ... ${files} files and directories currently installed.)`}\nPreparing to unpack .../${name}_${entry.version.replace(/^\d+:/, '')}_amd64.deb ...\nUnpacking ${name} (${entry.version}) ...`
        );
        progress(++step / (packages.size * 2));
        await p.sleep(40 + entry.kb / 60);
      }
      for (const [name, entry] of packages) {
        p.line(`${p.isTty ? '\x1b[K' : ''}Setting up ${name} (${entry.version}) ...`);
        progress(++step / (packages.size * 2));
        await p.sleep(40 + entry.kb / 120);
      }
      if (p.isTty) p.out('\x1b[K');
      p.line('Processing triggers for libc-bin (2.39-0ubuntu8.6) ...');
      host.update((r) => {
        for (const [name, entry] of packages) r.packages[name] = entry.version;
      });
      return 0;
    }
    case 'remove':
    case 'purge': {
      needRoot();
      reading();
      const gone = names.filter(installed);
      for (const name of names.filter((n) => !installed(n)))
        p.line(`Package '${name}' is not installed, so not removed`);
      if (!gone.length) return p.line('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
      const base = gone.filter((n) => !(n in host.record.packages));
      if (base.length)
        throw new Fatal(
          `E: Removing essential system-critical packages is not permitted: ${base.join(' ')}`,
          100,
          false
        );
      p.line(
        `The following packages will be REMOVED:\n  ${gone.join(' ')}\n0 upgraded, 0 newly installed, ${gone.length} to remove and 0 not upgraded.`
      );
      if (!opts.y) {
        const answer = await p.ask('Do you want to continue? [Y/n] ');
        if (answer === null || (answer.trim() && !/^y/i.test(answer.trim())))
          throw new Fatal('Abort.', 1, false);
      }
      for (const name of gone) {
        await p.sleep(150);
        p.line(`Removing ${name} (${host.record.packages[name]}) ...`);
      }
      host.update((r) => {
        for (const name of gone) delete r.packages[name];
      });
      return 0;
    }
    case 'autoremove':
    case 'autoclean':
    case 'clean':
      needRoot();
      if (verb === 'clean') return 0;
      reading();
      return p.line('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
    case 'list':
    case 'list-installed': {
      p.out('Listing... Done\n');
      if (opts.upgradable) return 0;
      const all = [...preinstalled(host), ...Object.keys(host.record.packages)];
      for (const name of (opts.installed || verb === 'list-installed' ? all : Object.keys(APT)).sort())
        if (!names.length || names.some((n) => name.includes(n.replace(/\*/g, ''))))
          p.line(
            `${label(name, host.record.packages[name] ?? APT[name]?.version ?? '')}${installed(name) ? ' [installed]' : ''}`
          );
      return 0;
    }
    case 'search': {
      const words = names.map((n) => n.toLowerCase());
      if (!words.length) throw new Fatal('E: You must give at least one search pattern', 100, false);
      if (p.name !== 'apt-cache') p.out('Sorting... Done\nFull Text Search... Done\n');
      for (const [name, entry] of Object.entries(APT))
        if (words.every((w) => `${name} ${entry.about}`.toLowerCase().includes(w)))
          p.out(
            p.name === 'apt-cache'
              ? `${name} - ${entry.about}\n`
              : `${p.isTty ? `\x1b[32m${name}\x1b[0m` : name}${label(name, entry.version).slice(name.length)}${installed(name) ? ' [installed]' : ''}\n  ${entry.about}\n\n`
          );
      return 0;
    }
    case 'show':
    case 'policy': {
      for (const name of names) {
        const entry = fresh || APT[name] ? await archive(p, name) : null;
        if (!entry)
          throw new Fatal(
            verb === 'show'
              ? `N: Unable to locate package ${name}\nE: No packages found`
              : `N: Unable to locate package ${name}`,
            100,
            false
          );
        if (verb === 'policy')
          p.line(
            `${name}:\n  Installed: ${installed(name) ? entry.version : '(none)'}\n  Candidate: ${entry.version}\n  Version table:\n     ${entry.version} 500\n        500 http://archive.ubuntu.com/ubuntu ${codename(p)}-updates/main amd64 Packages`
          );
        else
          p.line(
            `Package: ${name}\nVersion: ${entry.version}\nPriority: optional\nSection: utils\nInstalled-Size: ${entry.kb.toLocaleString('en-US')} kB\n${entry.needs ? `Depends: ${entry.needs.join(', ')}\n` : ''}Download-Size: ${Math.round(entry.kb * 0.28)} kB\nAPT-Sources: http://archive.ubuntu.com/ubuntu ${codename(p)}-updates/main amd64 Packages\nDescription: ${entry.about}\n`
          );
      }
      return 0;
    }
    case undefined:
      return p.line(
        'apt 2.7.14 (amd64)\nUsage: apt [options] command\n\napt is a commandline package manager and provides commands for\nsearching and managing as well as querying information about packages.\n\nMost used commands:\n  list - list packages based on package names\n  search - search in package descriptions\n  show - show package details\n  install - install packages\n  remove - remove packages\n  update - update list of available packages\n  upgrade - upgrade the system by installing/upgrading packages'
      );
    default:
      throw new Fatal(`E: Invalid operation ${verb}`, 100, false);
  }
};

const online = async (p: Proc): Promise<boolean> => {
  const { lookupDns } = await import('../host/network');
  return (await p.race(lookupDns('archive.ubuntu.com', 'A'))) !== null;
};

export const dpkg: Program = async (p) => {
  if (p.host.kind === 'phone') return (await import('./termux/apt')).termuxDpkg(p);
  const [flag, ...names] = p.args;
  const all = [...new Set([...preinstalled(p.host), ...Object.keys(p.host.record.packages)])].sort();
  const arch = 'amd64';
  if (flag === '--print-architecture') return p.line(arch);
  if (flag === '-l' || flag === '--list') {
    p.line(
      `Desired=Unknown/Install/Remove/Purge/Hold\n| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend\n|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)\n||/ ${'Name'.padEnd(22)} ${'Version'.padEnd(30)} ${'Architecture'.padEnd(12)} Description\n+++-${'='.repeat(22)}-${'='.repeat(30)}-${'='.repeat(12)}-${'='.repeat(40)}`
    );
    for (const name of all)
      if (!names.length || names.some((n) => name.includes(n.replace(/\*/g, ''))))
        p.line(
          `ii  ${name.padEnd(22)} ${(p.host.record.packages[name] ?? APT[name]?.version ?? '').padEnd(30)} ${arch.padEnd(12)} ${APT[name]?.about ?? ''}`
        );
    return 0;
  }
  if (flag === '-s') {
    if (!all.includes(names[0]))
      throw new Fatal(`package '${names[0]}' is not installed and no information is available`);
    return p.line(
      `Package: ${names[0]}\nStatus: install ok installed\nPriority: optional\nArchitecture: ${arch}\nVersion: ${p.host.record.packages[names[0]] ?? APT[names[0]]?.version}\nDescription: ${APT[names[0]]?.about ?? ''}`
    );
  }
  if (flag === '-i')
    throw new Fatal(
      `error processing archive ${names[0]} (--install):\n cannot access archive: No such file or directory\nErrors were encountered while processing:\n ${names[0]}`
    );
  throw new Fatal(
    "error: need an action option\n\nType dpkg --help for help about installing and deinstalling packages [*];\nUse 'apt' or 'aptitude' for user-friendly package management.",
    2
  );
};

/* ---------------------------------------------------------- pip ---------------------------------------------------- */

interface PypiFile {
  filename: string;
  size: number;
  packagetype: string;
}
interface Pypi {
  info: {
    name: string;
    version: string;
    summary: string;
    requires_dist: string[] | null;
    home_page: string | null;
    license: string | null;
    author: string | null;
    project_urls?: Record<string, string> | null;
  };
  releases?: Record<string, unknown[]>;
  urls: PypiFile[];
}
interface Pick {
  name: string;
  version: string;
  file?: PypiFile;
  requires: string[];
}
interface Requirement {
  name: string;
  extras: string[];
  spec: string;
  marker: string;
}

export function parseRequirement(text: string): Requirement | null {
  const [body, marker = ''] = text.split(';').map((s) => s.trim());
  const match =
    /^([A-Za-z0-9][\w.-]*)\s*(?:\[([^\]]*)\])?\s*\(?\s*((?:(?:===|==|~=|!=|<=|>=|<|>)[^()]*)?)\)?$/.exec(
      body
    );
  return (
    match && {
      name: match[1],
      extras: (match[2] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      spec: match[3].trim(),
      marker
    }
  );
}

/** PEP 440 order for the versions that matter here: numbers first, then pre-releases before finals. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): { nums: number[]; pre: number } => {
    const [, release, tail] = /^v?(\d+(?:\.\d+)*)(.*?)(?:\+.*)?$/.exec(v) ?? ['', '0', ''];
    const kind = /dev/.test(tail)
      ? -4
      : /a/.test(tail)
        ? -3
        : /b/.test(tail)
          ? -2
          : /rc|c\d/.test(tail)
            ? -1
            : /post/.test(tail)
              ? 1
              : 0;
    return {
      nums: release.split('.').map(Number),
      pre: kind * 1000 + (kind ? Number(/(\d+)$/.exec(tail)?.[1] ?? 0) : 0)
    };
  };
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return d;
  }
  return x.pre - y.pre;
}
export function satisfies(version: string, spec: string): boolean {
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .every((part) => {
      const [, op, want] = /^(===|==|~=|!=|<=|>=|<|>)\s*(.+)$/.exec(part) ?? [];
      if (!op) return true;
      if (want.endsWith('.*')) {
        const same = `${version}.`.startsWith(want.slice(0, -1));
        return op === '!=' ? !same : same;
      }
      const d = compareVersions(version, want);
      if (op === '~=')
        return d >= 0 && `${version}.`.startsWith(`${want.split('.').slice(0, -1).join('.')}.`);
      return (
        { '===': d === 0, '==': d === 0, '!=': d !== 0, '<=': d <= 0, '>=': d >= 0, '<': d < 0, '>': d > 0 }[
          op
        ] ?? true
      );
    });
}
const prerelease = (v: string): boolean => /(a|b|rc|dev)\d*/.test(v);

/** Does a dependency apply to CPython 3.14 on Linux with these extras? */
export function markerApplies(marker: string, extras: string[], machine = 'x86_64'): boolean {
  if (!marker) return true;
  const values: Record<string, string> = {
    python_version: '3.14',
    python_full_version: '3.14.2',
    sys_platform: 'linux',
    platform_system: 'Linux',
    os_name: 'posix',
    platform_machine: machine,
    implementation_name: 'cpython',
    platform_python_implementation: 'CPython'
  };
  const tokens = marker.match(/\(|\)|\band\b|\bor\b|not in|in\b|[<>=!~]=?=?|"[^"]*"|'[^']*'|[\w.]+/g) ?? [];
  let at = 0;
  const atom = (): boolean => {
    if (tokens[at] === '(') {
      at++;
      const value = either();
      at++;
      return value;
    }
    const [left, op, right] = tokens.slice(at, (at += 3));
    const read = (t = ''): string => (/^["']/.test(t) ? t.slice(1, -1) : (values[t] ?? ''));
    if (left === 'extra' || right === 'extra')
      return (
        extras.map(normalizeDist).includes(normalizeDist(read(left === 'extra' ? right : left))) ===
        (op === '==')
      );
    const [a, b] = [read(left), read(right)];
    if (op === 'in') return b.includes(a);
    if (op === 'not in') return !b.includes(a);
    return /version/.test(`${left}${right}`) ? satisfies(a, `${op}${b}`) : op === '!=' ? a !== b : a === b;
  };
  const both = (): boolean => {
    let value = atom();
    while (tokens[at] === 'and') {
      at++;
      value = atom() && value;
    }
    return value;
  };
  function either(): boolean {
    let value = both();
    while (tokens[at] === 'or') {
      at++;
      value = both() || value;
    }
    return value;
  }
  return either();
}

const mb = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(1)} kB`);

/** The file pip would take on this machine. */
function pickFile(files: PypiFile[], phone: boolean): PypiFile | undefined {
  const wheels = files.filter((f) => f.packagetype === 'bdist_wheel');
  const any = wheels.find((f) => /-none-any\.whl$/.test(f.filename));
  const native = phone
    ? undefined
    : (wheels.find((f) => /cp314-cp314-.*manylinux.*x86_64/.test(f.filename)) ??
      wheels.find((f) => /(abi3|py3-none|cp31\d-abi3)-.*manylinux.*x86_64/.test(f.filename)) ??
      wheels.find((f) => /manylinux.*x86_64/.test(f.filename)));
  return native ?? any ?? files.find((f) => f.packagetype === 'sdist');
}

interface CondaRelease {
  summary?: string | null;
  license?: string | null;
  home_page?: string | null;
  distributions: {
    version: string;
    size: number;
    upload_time: string;
    attrs: { subdir?: string; build?: string; depends?: string[] };
  }[];
}
/** Names that differ between conda-forge and PyPI. */
const CONDA_NAMES: Record<string, string> = {
  pytorch: 'torch',
  'matplotlib-base': 'matplotlib',
  'uvicorn-standard': 'uvicorn',
  'msgpack-python': 'msgpack'
};
/** Parts of a conda environment that no wheel depends on. */
const NOT_PYTHON =
  /^(python|python_abi|_.*|lib.*|.*-gpl-tools|cuda.*|cudnn|mkl|nccl|openssl|zlib|zstd|bzip2|ca-certificates|tzdata|qhull|freetype|c-ares|snappy|lz4-c|vc|ucrt|vs.*|.*-abi3-compat|numpy_abi|sleef|magma|orc|aws-.*|re2|readline|ncurses|icu)$/;

/**
 * PyPI's JSON files are closed to readers like the mirror; its release feeds are open. They tell which versions exist,
 * and conda-forge, which builds the same releases, what each one needs and how big it is.
 */
async function fromFeed(p: Proc, name: string, version?: string): Promise<Pypi | null | 'offline'> {
  const text = (url: string): Promise<SimResponse | null> =>
    p.race(request(p.host, { url })).catch(() => null);
  const feed = await text(`https://pypi.org/rss/project/${name}/releases.xml`);
  p.job.check();
  if (feed?.status === 404) return null;
  if (feed?.status !== 200) return 'offline';
  const items = [
    ...feed.body.matchAll(
      /<item>\s*<title>([^<]+)<\/title>[\s\S]*?(?:<description>([^<]*)<\/description>[\s\S]*?)?<\/item>/g
    )
  ];
  const versions = items.map((m) => m[1]).sort(compareVersions);
  const latest = version ?? versions.findLast((v) => !prerelease(v)) ?? versions.at(-1);
  if (!latest) return null;
  // The same release, or the closest one before it that conda-forge has built.
  let known: CondaRelease | null = null;
  for (const v of [
    latest,
    ...versions
      .filter((v) => compareVersions(v, latest) < 0 && !prerelease(v))
      .slice(-3)
      .reverse()
  ]) {
    const answer = await text(
      `https://api.anaconda.org/release/conda-forge/${name === 'torch' ? 'pytorch' : name}/${v}`
    );
    if (answer?.status !== 200) continue;
    known = JSON.parse(answer.body) as CondaRelease;
    break;
  }
  p.job.check();
  if (version && !versions.includes(version) && !known?.distributions.some((f) => f.version === version))
    return null;
  const build = (known?.distributions ?? [])
    .filter(
      (f) =>
        f.attrs.subdir === 'noarch' ||
        (f.attrs.subdir === 'linux-64' && /py312|abi3/.test(f.attrs.build ?? ''))
    )
    .sort((x, y) => x.upload_time.localeCompare(y.upload_time))
    .at(-1);
  const pure = build?.attrs.subdir === 'noarch' || !build;
  const requires = (build?.attrs.depends ?? []).flatMap((line) => {
    const [dep, spec = ''] = line.split(' ');
    return NOT_PYTHON.test(dep)
      ? []
      : [`${CONDA_NAMES[dep] ?? dep}${/^[<>=!~]/.test(spec) ? spec.replace(/\.\*|(?<=\d)a0/g, '') : ''}`];
  });
  const file = name.replace(/-/g, '_');
  return {
    info: {
      name,
      version: latest,
      summary: items[0]?.[2] || (known?.summary ?? ''),
      requires_dist: [...new Set(requires)],
      home_page: known?.home_page ?? null,
      license: known?.license ?? null,
      author: null
    },
    releases: Object.fromEntries(versions.map((v) => [v, [v]])),
    urls: [
      {
        filename: `${file}-${latest}-${pure ? 'py3-none-any' : 'cp314-cp314-manylinux_2_28_x86_64'}.whl`,
        size: build?.size ?? 0,
        packagetype: 'bdist_wheel'
      }
    ]
  };
}
const catalogue = async (p: Proc, name: string, version?: string): Promise<Pypi | null | 'offline'> => {
  const answer = await json<Pypi>(p, `https://pypi.org/pypi/${name}${version ? `/${version}` : ''}/json`);
  return answer === 'offline' ? fromFeed(p, name, version) : answer;
};

async function choose(p: Proc, req: Requirement, upgrade: boolean): Promise<Pick | { error: string }> {
  const name = normalizeDist(req.name);
  const have = p.host.pipPackages()[name];
  if (have && !upgrade && satisfies(have, req.spec)) return { name: req.name, version: have, requires: [] };
  const latest = await catalogue(p, name);
  if (latest === 'offline')
    return {
      error: `WARNING: Retrying (Retry(total=4, connect=None, read=None, redirect=None, status=None)) after connection broken by 'NewConnectionError('Failed to establish a new connection: [Errno -3] Temporary failure in name resolution')': /simple/${name}/\nERROR: Could not find a version that satisfies the requirement ${req.name}${req.spec} (from versions: none)\nERROR: No matching distribution found for ${req.name}${req.spec}`
    };
  if (!latest)
    return {
      error: `ERROR: Could not find a version that satisfies the requirement ${req.name}${req.spec} (from versions: none)\nERROR: No matching distribution found for ${req.name}${req.spec}`
    };
  let found = latest;
  if (req.spec && !satisfies(latest.info.version, req.spec)) {
    const versions = Object.keys(latest.releases ?? {})
      .filter((v) => latest.releases?.[v].length)
      .sort(compareVersions);
    const fits = versions.filter((v) => satisfies(v, req.spec) && (!prerelease(v) || req.spec.includes(v)));
    const best = fits.at(-1);
    const exact = best ? await catalogue(p, name, best) : null;
    if (!exact || exact === 'offline')
      return {
        error: `ERROR: Could not find a version that satisfies the requirement ${req.name}${req.spec} (from versions: ${
          versions
            .filter((v) => !prerelease(v))
            .slice(-40)
            .join(', ') || 'none'
        })\nERROR: No matching distribution found for ${req.name}${req.spec}`
      };
    found = exact;
  }
  const file = pickFile(found.urls, p.host.kind === 'phone');
  if (!file)
    return {
      error: `ERROR: Could not find a version that satisfies the requirement ${req.name} (from versions: none)\nERROR: No matching distribution found for ${req.name}`
    };
  return {
    name: found.info.name,
    version: found.info.version,
    file,
    requires: (found.info.requires_dist ?? []).filter((r) =>
      markerApplies(
        parseRequirement(r)?.marker ?? '',
        req.extras,
        p.host.kind === 'phone' ? 'aarch64' : 'x86_64'
      )
    )
  };
}

/** Everything a set of requirements pulls in, breadth first, the way it is on PyPI today. */
async function resolve(
  p: Proc,
  reqs: Requirement[],
  upgrade: boolean,
  on: (event: { req: Requirement; from?: string; pick: Pick; have: boolean }) => void
): Promise<Map<string, Pick>> {
  const chosen = new Map<string, Pick>();
  let level = reqs.map((req) => ({ req, from: undefined as string | undefined }));
  while (level.length && chosen.size < 90) {
    const fresh = level.filter(
      ({ req }, i) =>
        !chosen.has(normalizeDist(req.name)) &&
        level.findIndex((o) => normalizeDist(o.req.name) === normalizeDist(req.name)) === i
    );
    const next: typeof level = [];
    for (let i = 0; i < fresh.length; i += 6) {
      const batch = fresh.slice(i, i + 6);
      const picks = await Promise.all(batch.map(({ req, from }) => choose(p, req, upgrade && !from)));
      for (const [k, pick] of picks.entries()) {
        const { req, from } = batch[k];
        if ('error' in pick) {
          if (!from || p.host.kind === 'phone') throw new Fatal(pick.error, 1, false);
          continue;
        }
        chosen.set(normalizeDist(req.name), pick);
        on({ req, from, pick, have: !pick.file });
        for (const text of pick.requires) {
          const need = parseRequirement(text);
          if (need) next.push({ req: need, from: `${pick.name}` });
        }
      }
    }
    level = next;
  }
  return chosen;
}

/** Reads requirement files and "-e .", "git+https://..." arguments. */
async function requirementsOf(
  p: Proc,
  args: string[],
  files: string[]
): Promise<{ reqs: Requirement[]; local: { name: string; version: string; path: string }[] }> {
  const reqs: Requirement[] = [];
  const local: { name: string; version: string; path: string }[] = [];
  const project = async (path: string): Promise<void> => {
    const dir = path.replace(/\[.*\]$/, '');
    const extras = (/\[(.*)\]$/.exec(path)?.[1] ?? '').split(',');
    const toml = await p.fs.readText(p.path(`${dir}/pyproject.toml`)).catch(() => null);
    const setup = await p.fs.readText(p.path(`${dir}/setup.py`)).catch(() => null);
    if (toml === null && setup === null)
      throw new Fatal(
        `ERROR: file://${p.path(dir)} does not appear to be a Python project: neither 'setup.py' nor 'pyproject.toml' found.`,
        1,
        false
      );
    const text = toml ?? setup ?? '';
    local.push({
      name: /name\s*=\s*["']([^"']+)/.exec(text)?.[1] ?? p.path(dir).split('/').pop() ?? 'project',
      version: /version\s*=\s*["']([^"']+)/.exec(text)?.[1] ?? '0.1.0',
      path: p.path(dir)
    });
    const lists = [
      /(?:^|\n)\s*(?:dependencies|install_requires)\s*=\s*\[([\s\S]*?)\]\s*(?:\n|,|$)/.exec(text)?.[1],
      ...extras
        .filter(Boolean)
        .map((e) => new RegExp(`(?:^|\\n)\\s*["']?${e}["']?\\s*[=:]\\s*\\[([\\s\\S]*?)\\]`).exec(text)?.[1])
    ];
    for (const list of lists)
      for (const m of (list ?? '').matchAll(/["']([^"'\n]+)["']/g)) await one(m[1], 'pyproject.toml');
  };
  const one = async (raw: string, from?: string): Promise<void> => {
    const text = raw.replace(/\s+#.*$/, '').trim();
    if (!text || text.startsWith('#')) return;
    if (/^-r\s*/.test(text)) return file(text.replace(/^-r\s*/, ''));
    if (/^(-e|--editable)\s+/.test(text)) return project(text.replace(/^\S+\s+/, ''));
    if (text.startsWith('-')) return;
    if (/^\.{0,2}\/|^\.(\[|$)/.test(text)) return project(text);
    const git =
      /(?:^|@\s*)git\+https?:\/\/(?:[^/]*@)?[^/]+\/[^/]+\/([\w.-]+?)(?:\.git)?(?:@[^#]*)?(?:#egg=([\w.-]+).*)?$/.exec(
        text
      );
    const req = git ? parseRequirement(git[2] ?? git[1]) : parseRequirement(text);
    if (!req)
      throw new Fatal(
        `ERROR: Invalid requirement: '${text}': Expected package name at the start of dependency specifier${from ? ` (from ${from})` : ''}`,
        1,
        false
      );
    if (markerApplies(req.marker, [])) reqs.push(req);
  };
  const file = async (path: string): Promise<void> => {
    const text = await p.fs.readText(p.path(path)).catch(() => {
      throw new Fatal(
        `ERROR: Could not open requirements file: [Errno 2] No such file or directory: '${path}'`,
        1,
        false
      );
    });
    for (const line of text.replace(/\\\n/g, '').split('\n')) await one(line, path);
  };
  for (const path of files) await file(path);
  for (const arg of args) await one(arg);
  return { reqs, local };
}

const managed = (p: Proc): boolean => p.host.kind === 'owned' && !p.env.VIRTUAL_ENV && !p.env.CONDA_PREFIX;
const EXTERNALLY_MANAGED = `error: externally-managed-environment

× This environment is externally managed
╰─> To install Python packages system-wide, try apt install
    python3-xyz, where xyz is the package you are trying to
    install.
    
    If you wish to install a non-Debian-packaged Python package,
    create a virtual environment using python3 -m venv path/to/venv.
    Then use path/to/venv/bin/python and path/to/venv/bin/pip. Make
    sure you have python3-full installed.
    
    If you wish to install a non-Debian packaged Python application,
    it may be easiest to use pipx install xyz, which will manage a
    virtual environment for you. Make sure you have pipx installed.
    
    See /usr/share/doc/python3.14/README.venv for more information.

note: If you believe this is a mistake, please contact your Python installation or OS distribution provider. You can override this, at the risk of breaking your Python installation or OS, by passing --break-system-packages.
hint: See PEP 668 for the detailed specification.`;

export const pip: Program = async (p) => {
  const { host } = p;
  const { opts, all, rest } = options(
    p,
    'r:e:Uqvyi:f:c:Vt:',
    {
      'requirement:': 'r',
      'editable:': 'e',
      upgrade: 'U',
      quiet: 'q',
      verbose: 'v',
      yes: 'y',
      'index-url:': 'i',
      'extra-index-url:': 'extra',
      'find-links:': 'f',
      'constraint:': 'c',
      'no-cache-dir': 'nc',
      'break-system-packages': 'break',
      user: 'user',
      pre: 'pre',
      'force-reinstall': 'force',
      'no-deps': 'nodeps',
      version: 'V',
      'root-user-action:': 'rua',
      'no-build-isolation': 'nbi',
      'format:': 'format',
      outdated: 'outdated',
      'progress-bar:': 'bar',
      'disable-pip-version-check': 'dvc',
      'target:': 't',
      'trusted-host:': 'th',
      'default-timeout:': 'dt',
      'timeout:': 'dt',
      'prefer-binary': 'pb',
      'only-binary:': 'ob',
      'dry-run': 'dry'
    },
    { status: 2 }
  );
  const [verb, ...names] = rest;
  const installed = host.pipPackages();
  const site = p.env.VIRTUAL_ENV
    ? `${p.env.VIRTUAL_ENV}/lib/python3.14/site-packages`
    : host.kind === 'phone'
      ? '/data/data/com.termux/files/usr/lib/python3.14/site-packages'
      : '/usr/local/lib/python3.14/dist-packages';
  if (opts.V) return p.line(`pip ${installed.pip} from ${site}/pip (python 3.14)`);
  const say = (text: string): void => {
    if (!opts.q) p.out(text);
  };
  switch (verb) {
    case 'install': {
      if (managed(p) && !opts.break) throw new Fatal(EXTERNALLY_MANAGED, 1, false);
      const { reqs, local } = await requirementsOf(p, [...names, ...(all.e ?? [])], all.r ?? []);
      if (!reqs.length && !local.length)
        throw new Fatal(
          'ERROR: You must give at least one requirement to install (see "pip help install")',
          1,
          false
        );
      for (const l of local) {
        say(`Obtaining file://${l.path}\n  Installing build dependencies ... `);
        await p.sleep(900);
        say(
          'done\n  Getting requirements to build editable ... done\n  Preparing editable metadata (pyproject.toml) ... done\n'
        );
      }
      const chosen = opts.nodeps
        ? await resolve(
            p,
            reqs.map((r) => ({ ...r })),
            !!opts.U,
            () => undefined
          ).then((m) => new Map([...m].filter(([n]) => reqs.some((r) => normalizeDist(r.name) === n))))
        : await resolve(p, reqs, !!opts.U || !!opts.force, ({ req, from, pick, have }) => {
            const wanted = `${req.name}${req.extras.length ? `[${req.extras.join(',')}]` : ''}${req.spec.replace(/\s/g, '')}`;
            if (have)
              return say(
                `Requirement already satisfied: ${wanted} in ${site}${from ? ` (from ${from})` : ''} (${pick.version})\n`
              );
            say(`Collecting ${wanted}${from ? ` (from ${from})` : ''}\n`);
            if (pick.file)
              say(
                `  Downloading ${pick.file.filename}${pick.file.filename.endsWith('.whl') ? '.metadata' : ''} (${pick.file.filename.endsWith('.whl') ? `${(1 + (hash(pick.name) % 90) / 10).toFixed(1)} kB` : mb(pick.file.size)})\n`
              );
          });
      const fresh = [...chosen.values()].filter((c) => c.file);
      for (const c of fresh) {
        const file = c.file as PypiFile;
        say(`Downloading ${file.filename}${file.size ? ` (${mb(file.size)})` : ''}\n`);
        const speed = lineSpeed(p);
        const seconds = file.size / speed;
        if (!p.isTty || opts.q || file.size < 300_000 || opts.bar === 'off') {
          await p.sleep(Math.max(15, seconds * 1000));
          continue;
        }
        for (let t = 0; ; t += 0.2) {
          const done = Math.min(1, seconds ? t / seconds : 1);
          const cells = Math.round(done * 40);
          p.out(
            `\r   \x1b[${done === 1 ? 32 : 31}m${'━'.repeat(cells)}\x1b[90m${'━'.repeat(40 - cells)}\x1b[0m \x1b[32m${mb(file.size * done).replace(/ .*/, '')}/${mb(file.size)}\x1b[0m \x1b[31m${mb(speed)}/s\x1b[0m eta \x1b[36m0:${String(Math.floor((seconds - Math.min(t, seconds)) / 60)).padStart(2, '0')}:${String(Math.ceil(seconds - Math.min(t, seconds)) % 60).padStart(2, '0')}\x1b[0m`
          );
          if (done === 1) break;
          await p.sleep(Math.min(200, (seconds - t) * 1000));
        }
        p.out('\n');
      }
      for (const c of fresh.filter((f) => f.file?.packagetype === 'sdist')) {
        say(
          `Building wheels for collected packages: ${c.name}\n  Building wheel for ${c.name} (pyproject.toml) ... `
        );
        await p.sleep(1500 + (c.file?.size ?? 0) / 500);
        say(
          `done\n  Created wheel for ${c.name}: filename=${c.name.replace(/-/g, '_')}-${c.version}-py3-none-any.whl size=${c.file?.size}\nSuccessfully built ${c.name}\n`
        );
      }
      if (!fresh.length && !local.length) return 0;
      say(
        `Installing collected packages: ${[...fresh.map((c) => c.name)]
          .reverse()
          .concat(local.map((l) => l.name))
          .join(', ')}\n`
      );
      const replaced = fresh.filter((c) => installed[normalizeDist(c.name)]);
      for (const c of replaced)
        say(
          `  Attempting uninstall: ${c.name}\n    Found existing installation: ${c.name} ${installed[normalizeDist(c.name)]}\n    Uninstalling ${c.name}-${installed[normalizeDist(c.name)]}:\n      Successfully uninstalled ${c.name}-${installed[normalizeDist(c.name)]}\n`
        );
      await p.sleep(Math.min(20_000, 200 + fresh.reduce((s, c) => s + (c.file?.size ?? 0), 0) / 60_000));
      host.update((r) => {
        for (const c of fresh) r.pip[normalizeDist(c.name)] = c.version;
        for (const l of local) r.pip[normalizeDist(l.name)] = l.version;
      });
      say(
        `Successfully installed ${[...fresh, ...local]
          .map((c) => `${c.name}-${c.version}`)
          .sort()
          .join(' ')}\n`
      );
      if (host.uid === 0 && !p.env.VIRTUAL_ENV && !opts.rua && !p.env.PIP_ROOT_USER_ACTION && !opts.q)
        p.err(
          `${p.isTty ? '\x1b[33m' : ''}WARNING: Running pip as the 'root' user can result in broken permissions and conflicting behaviour with the system package manager, possibly rendering your system unusable. It is recommended to use a virtual environment instead: https://pip.pypa.io/warnings/venv. Use the --root-user-action option if you know what you are doing and want to suppress this warning.${p.isTty ? '\x1b[0m' : ''}\n`
        );
      return 0;
    }
    case 'uninstall': {
      if (managed(p) && !opts.break) throw new Fatal(EXTERNALLY_MANAGED, 1, false);
      if (!names.length)
        throw new Fatal(
          'ERROR: You must give at least one requirement to uninstall (see "pip help uninstall")',
          1,
          false
        );
      for (const name of names) {
        const key = normalizeDist(name);
        const version = installed[key];
        if (!version) {
          p.err(`WARNING: Skipping ${name} as it is not installed.\n`);
          continue;
        }
        p.line(`Found existing installation: ${name} ${version}\nUninstalling ${name}-${version}:`);
        if (!opts.y) {
          p.line(
            `  Would remove:\n    ${site}/${key.replace(/-/g, '_')}-${version}.dist-info/*\n    ${site}/${key.replace(/-/g, '_')}/*`
          );
          const answer = await p.ask('Proceed (Y/n)? ');
          if (answer === null || (answer.trim() && !/^y/i.test(answer.trim()))) continue;
        }
        host.update((r) => void (r.pip[key] = ''));
        p.line(`  Successfully uninstalled ${name}-${version}`);
      }
      return 0;
    }
    case 'freeze':
      for (const [name, version] of Object.entries(installed).sort())
        if (!/^(pip|setuptools|wheel)$/.test(name)) p.line(`${name}==${version}`);
      return 0;
    case 'list': {
      if (opts.format === 'json')
        return p.line(
          JSON.stringify(
            Object.entries(installed)
              .sort()
              .map(([name, version]) => ({ name, version }))
          )
        );
      const width = Math.max(7, ...Object.keys(installed).map((n) => n.length));
      const second = Math.max(7, ...Object.values(installed).map((v) => v.length));
      p.line(`${'Package'.padEnd(width)} Version\n${'-'.repeat(width)} ${'-'.repeat(second)}`);
      for (const [name, version] of Object.entries(installed).sort())
        p.line(`${name.padEnd(width)} ${version}`);
      return 0;
    }
    case 'show': {
      for (const name of names) {
        const version = installed[normalizeDist(name)];
        if (!version) {
          p.err(`WARNING: Package(s) not found: ${name}\n`);
          return 1;
        }
        const found = await catalogue(p, normalizeDist(name));
        const info = found && found !== 'offline' ? found.info : null;
        p.line(
          `Name: ${info?.name ?? name}\nVersion: ${version}\nSummary: ${info?.summary ?? ''}\nHome-page: ${info?.home_page || info?.project_urls?.Homepage || ''}\nAuthor: ${info?.author ?? ''}\nLicense: ${(info?.license ?? '').split('\n')[0].slice(0, 80)}\nLocation: ${site}\nRequires: ${(
            info?.requires_dist ?? []
          )
            .filter((r) => markerApplies(parseRequirement(r)?.marker ?? '', []))
            .map((r) => parseRequirement(r)?.name)
            .filter(Boolean)
            .join(', ')}\nRequired-by: `
        );
      }
      return 0;
    }
    case 'check':
      return p.line('No broken requirements found.');
    case 'cache':
      return names[0] === 'purge'
        ? p.line('Files removed: 0')
        : p.line(
            names[0] === 'dir'
              ? `${host.home}/.cache/pip`
              : `Package index page cache location: ${host.home}/.cache/pip/http-v2`
          );
    case 'config':
      return 0;
    case undefined:
    case 'help':
      return p.line(
        "\nUsage:   \n  pip <command> [options]\n\nCommands:\n  install                     Install packages.\n  uninstall                   Uninstall packages.\n  freeze                      Output installed packages in requirements format.\n  list                        List installed packages.\n  show                        Show information about installed packages.\n  check                       Verify installed packages have compatible dependencies.\n  cache                       Inspect and manage pip's wheel cache.\n  help                        Show help for commands."
      );
    default:
      throw new Fatal(`ERROR: unknown command "${verb}"`, 1, false);
  }
};

/** Files of a virtual environment, as venv and uv create them. */
export async function createVenv(p: Proc, dir: string): Promise<void> {
  const root = p.path(dir);
  const name = root.split('/').pop();
  await p.fs.mkdir(`${root}/bin`, { parents: true });
  await p.fs.mkdir(`${root}/lib/python3.14/site-packages`, { parents: true });
  await p.fs.write(
    `${root}/pyvenv.cfg`,
    `home = /usr/bin\ninclude-system-site-packages = false\nversion = 3.14.2\nexecutable = /usr/bin/python3.14\ncommand = /usr/bin/python3 -m venv ${root}\n`
  );
  await p.fs.save(
    `${root}/bin/activate`,
    `# This file must be used with "source bin/activate" *from bash*\n# You cannot run it directly\n\ndeactivate () {\n    if [ -n "\${_OLD_VIRTUAL_PATH:-}" ] ; then\n        PATH="\${_OLD_VIRTUAL_PATH:-}"\n        export PATH\n        unset _OLD_VIRTUAL_PATH\n    fi\n    if [ -n "\${_OLD_VIRTUAL_PS1:-}" ] ; then\n        PS1="\${_OLD_VIRTUAL_PS1:-}"\n        export PS1\n        unset _OLD_VIRTUAL_PS1\n    fi\n    unset VIRTUAL_ENV\n    unset VIRTUAL_ENV_PROMPT\n    if [ ! "\${1:-}" = "nondestructive" ] ; then\n        unset -f deactivate\n    fi\n}\n\ndeactivate nondestructive\n\nexport VIRTUAL_ENV='${root}'\n\n_OLD_VIRTUAL_PATH="$PATH"\nPATH="$VIRTUAL_ENV/bin:$PATH"\nexport PATH\n\nif [ -z "\${VIRTUAL_ENV_DISABLE_PROMPT:-}" ] ; then\n    _OLD_VIRTUAL_PS1="\${PS1:-}"\n    PS1="(${name}) \${PS1:-}"\n    export PS1\nfi\n`
  );
  const bin = p.host.kind === 'phone' ? '/data/data/com.termux/files/usr/bin' : '/usr/bin';
  for (const tool of ['python', 'python3', 'pip', 'pip3'])
    if (!(await p.fs.exists(`${root}/bin/${tool}`)))
      await p.fs.symlink(`${bin}/${tool.startsWith('python') ? 'python3' : 'pip3'}`, `${root}/bin/${tool}`);
}

/* ---------------------------------------------------------- uv ----------------------------------------------------- */

export const uv: Program = async (p) => {
  const [verb, sub] = p.args;
  const dim = (text: string): string => (p.stderr.isTty ? `\x1b[2m${text}\x1b[0m` : text);
  const green = (text: string): string => (p.stderr.isTty ? `\x1b[32m${text}\x1b[39m` : text);
  const version = p.host.record.packages.uv ?? p.host.pipPackages().uv ?? '0.9.18';
  const install = async (args: string[]): Promise<number> => {
    const files = args.flatMap((a, i) =>
      a === '-r' || a === '--requirement'
        ? [args[i + 1]]
        : a.startsWith('-r') && a.length > 2
          ? [a.slice(2)]
          : []
    );
    const names = args.filter(
      (a, i) =>
        !a.startsWith('-') &&
        !/^(-r|--requirement|--index-url|--extra-index-url|--torch-backend|--python|-p)$/.test(
          args[i - 1] ?? ''
        )
    );
    if (managed(p) && !args.includes('--system') && !args.includes('--break-system-packages'))
      throw new Fatal(
        'error: No virtual environment found; run `uv venv` to create an environment, or pass `--system` to install into a non-virtual environment',
        2,
        false
      );
    const { reqs, local } = await requirementsOf(
      p,
      [...names, ...args.flatMap((a, i) => (a === '-e' ? [args[i + 1]] : []))].filter(
        (n, i, list) => list.indexOf(n) === i
      ),
      files
    );
    const began = performance.now();
    const all = await resolve(p, reqs, args.includes('-U') || args.includes('--upgrade'), () => undefined);
    const span = (): string => {
      const ms = Math.round(performance.now() - began);
      return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(2)}s`;
    };
    const many = (n: number): string => `${n} package${n === 1 ? '' : 's'}`;
    const fresh = [...all.values()].filter((c) => c.file);
    if (!fresh.length && !local.length) {
      p.err(`${dim(`Audited ${many(all.size)} in ${span()}`)}\n`);
      return 0;
    }
    p.err(`${dim(`Resolved ${many(all.size + local.length)} in ${span()}`)}\n`);
    await p.sleep((fresh.reduce((s, c) => s + (c.file?.size ?? 0), 0) / lineSpeed(p)) * 1000);
    p.err(
      `${dim(`Prepared ${many(fresh.length)} in ${span()}`)}\n${dim(`Installed ${many(fresh.length + local.length)} in ${40 + fresh.length * 9}ms`)}\n`
    );
    for (const c of [...fresh, ...local].sort((a, b) => a.name.localeCompare(b.name)))
      p.err(` ${green('+')} ${c.name}${dim(`==${c.version}`)}\n`);
    p.host.update((r) => {
      for (const c of [...fresh, ...local]) r.pip[normalizeDist(c.name)] = c.version;
    });
    return 0;
  };
  const project = async (): Promise<string> =>
    p.fs.readText(p.path('pyproject.toml')).catch(() => {
      throw new Fatal(
        'error: No `pyproject.toml` found in current directory or any parent directory',
        2,
        false
      );
    });
  switch (verb) {
    case '--version':
    case '-V':
    case 'version':
      return p.line(`uv ${version}`);
    case 'pip':
      if (sub === 'install') return install(p.args.slice(2));
      if (sub === 'list' || sub === 'freeze' || sub === 'show' || sub === 'check')
        return p.exec(['pip', ...p.args.slice(1).filter((a) => a !== '--system')], {
          env: { ...p.env, VIRTUAL_ENV: p.env.VIRTUAL_ENV ?? '/usr' }
        });
      if (sub === 'uninstall')
        return p.exec(['pip', 'uninstall', '-y', ...p.args.slice(2).filter((a) => a !== '--system')], {
          env: { ...p.env, VIRTUAL_ENV: p.env.VIRTUAL_ENV ?? '/usr' }
        });
      throw new Fatal(
        `error: unrecognized subcommand '${sub ?? ''}'\n\nUsage: uv pip [OPTIONS] <COMMAND>\n\nFor more information, try '--help'.`,
        2,
        false
      );
    case 'venv': {
      const dir =
        p.args.slice(1).find((a, i, l) => !a.startsWith('-') && !/^(-p|--python)$/.test(l[i - 1] ?? '')) ??
        '.venv';
      p.err(
        `Using CPython 3.14.2 interpreter at: \x1b[36m/usr/bin/python3\x1b[39m\nCreating virtual environment at: \x1b[36m${dir}\x1b[39m\n`
      );
      await createVenv(p, dir);
      p.err(`Activate with: ${green(`source ${dir}/bin/activate`)}\n`);
      return 0;
    }
    case 'init': {
      const name = sub && !sub.startsWith('-') ? sub : (p.cwd.split('/').pop() ?? 'app');
      const dir = sub && !sub.startsWith('-') ? p.path(sub) : p.cwd;
      if (await p.fs.exists(`${dir}/pyproject.toml`))
        throw new Fatal(
          'error: Project is already initialized in `' + dir + '` (`pyproject.toml` file exists)',
          2,
          false
        );
      await p.fs.mkdir(dir, { parents: true });
      await p.fs.write(
        `${dir}/pyproject.toml`,
        `[project]\nname = "${name}"\nversion = "0.1.0"\ndescription = "Add your description here"\nreadme = "README.md"\nrequires-python = ">=3.14"\ndependencies = []\n`
      );
      if (!(await p.fs.exists(`${dir}/main.py`)))
        await p.fs.write(
          `${dir}/main.py`,
          `def main():\n    print("Hello from ${name}!")\n\n\nif __name__ == "__main__":\n    main()\n`
        );
      if (!(await p.fs.exists(`${dir}/README.md`))) await p.fs.write(`${dir}/README.md`, '');
      await p.fs.write(`${dir}/.python-version`, '3.14\n');
      p.err(
        `Initialized project \`\x1b[36m${name}\x1b[39m\`${sub ? ` at \`\x1b[36m${dir}\x1b[39m\`` : ''}\n`
      );
      return 0;
    }
    case 'add': {
      const text = await project();
      const names = p.args.slice(1).filter((a) => !a.startsWith('-'));
      const status = await install(['--system', ...names]);
      const versions = p.host.pipPackages();
      const known = [
        ...(/dependencies\s*=\s*\[([\s\S]*?)\]/.exec(text)?.[1] ?? '').matchAll(/"([^"]+)"/g)
      ].map((m) => m[1]);
      const lines = [
        ...known.filter(
          (k) =>
            !names.some(
              (n) =>
                normalizeDist(parseRequirement(n)?.name ?? n) ===
                normalizeDist(parseRequirement(k)?.name ?? k)
            )
        ),
        ...names.map((n) =>
          parseRequirement(n)?.spec
            ? n
            : `${n}>=${versions[normalizeDist(parseRequirement(n)?.name ?? n)] ?? '0'}`
        )
      ].sort();
      await p.fs.write(
        p.path('pyproject.toml'),
        text.replace(
          /dependencies\s*=\s*\[[\s\S]*?\]/,
          `dependencies = [\n${lines.map((l) => `    "${l}",\n`).join('')}]`
        )
      );
      return status;
    }
    case 'sync':
      await project();
      await createVenv(p, '.venv');
      return install(['--system', '.']);
    case 'run': {
      const words = p.args.slice(1).filter((a, i, l) => !(a.startsWith('--with') || l[i - 1] === '--with'));
      if (!words.length)
        throw new Fatal(
          'error: Provide a command or script to invoke with `uv run <command>` or `uv run <script>.py`.',
          2,
          false
        );
      return p.exec(words[0].endsWith('.py') ? ['python3', ...words] : words);
    }
    case 'tool':
      if (sub === 'install') return install(['--system', ...p.args.slice(2)]);
      break;
    case 'python':
      if (sub === 'list') return p.line('cpython-3.14.2-linux-x86_64-gnu    /usr/bin/python3.14');
      break;
    case 'cache':
      return p.line(sub === 'dir' ? `${p.host.home}/.cache/uv` : 'No cache entries found');
    case undefined:
    case 'help':
    case '--help':
      return p.line(
        "An extremely fast Python package manager.\n\nUsage: uv [OPTIONS] <COMMAND>\n\nCommands:\n  run      Run a command or script\n  init     Create a new project\n  add      Add dependencies to the project\n  sync     Update the project's environment\n  tool     Run and install commands provided by Python packages\n  python   Manage Python versions and installations\n  pip      Manage Python packages with a pip-compatible interface\n  venv     Create a virtual environment\n  cache    Manage uv's cache\n  version  Read or update the project's version"
      );
  }
  throw new Fatal(
    `error: unrecognized subcommand '${verb}${sub ? ` ${sub}` : ''}'\n\nUsage: uv [OPTIONS] <COMMAND>\n\nFor more information, try '--help'.`,
    2,
    false
  );
};
export const uvx: Program = async (p) => {
  const [name, ...rest] = p.args;
  if (!name) throw new Fatal('Provide a command to run with `uvx <command>`.', 2, false);
  if (!(await p.shell.which(name))) await p.exec(['uv', 'pip', 'install', '--system', name]);
  return p.exec([name, ...rest]);
};

/* --------------------------------------------------------- conda --------------------------------------------------- */

export const conda: Program = async (p) => {
  const [verb, ...args] = p.args;
  const base = `${p.host.home}/miniconda3`;
  const envs = async (): Promise<string[]> =>
    (await p.fs.isDir(`${base}/envs`)) ? (await p.fs.list(`${base}/envs`)).map((s) => s.name) : [];
  const named = args.flatMap((a, i) => (a === '-n' || a === '--name' ? [args[i + 1]] : []))[0];
  const packages = args.filter(
    (a, i) => !a.startsWith('-') && !/^(-n|--name|-c|--channel|-p|--prefix)$/.test(args[i - 1] ?? '')
  );
  switch (verb) {
    case '--version':
    case '-V':
      return p.line('conda 25.11.0');
    case 'create': {
      if (!named)
        throw new Fatal(
          '\nArgumentError: one of the arguments -n/--name -p/--prefix is required\n',
          1,
          false
        );
      p.out('Channels:\n - defaults\nPlatform: linux-64\nCollecting package metadata (repodata.json): ');
      await p.sleep(1200);
      p.out(
        `done\nSolving environment: done\n\n## Package Plan ##\n\n  environment location: ${base}/envs/${named}\n\n${packages.length ? `  added / updated specs:\n${packages.map((n) => `    - ${n}\n`).join('')}\n` : ''}`
      );
      if (
        !args.includes('-y') &&
        !args.includes('--yes') &&
        !/^(y.*)?$/i.test(((await p.ask('Proceed ([y]/n)? ')) ?? 'n').trim())
      )
        throw new Fatal('\nCondaSystemExit: Exiting.\n', 1, false);
      await createVenv(p, `${base}/envs/${named}`);
      return p.line(
        `\nPreparing transaction: done\nVerifying transaction: done\nExecuting transaction: done\n#\n# To activate this environment, use\n#\n#     $ conda activate ${named}\n#\n# To deactivate an active environment, use\n#\n#     $ conda deactivate\n`
      );
    }
    case 'env':
    case 'info':
      if (verb === 'env' && args[0] !== 'list') break;
      return p.line(
        `\n# conda environments:\n#\nbase                 ${p.env.CONDA_DEFAULT_ENV ? ' ' : '*'} ${base}\n${(await envs()).map((e) => `${e.padEnd(20)} ${p.env.CONDA_DEFAULT_ENV === e ? '*' : ' '} ${base}/envs/${e}\n`).join('')}`
      );
    case 'activate':
    case 'deactivate':
      throw new Fatal("\nCondaError: Run 'conda init' before 'conda activate'\n", 1, false);
    case 'init': {
      const rc = `${p.host.home}/.bashrc`;
      const text = await p.fs.readText(rc).catch(() => '');
      if (text.includes('>>> conda initialize >>>')) return p.line(`no change     ${rc}\nNo action taken.`);
      await p.fs.append(
        rc,
        `\n# >>> conda initialize >>>\n# !! Contents within this block are managed by 'conda init' !!\nconda () {\n    case "$1" in\n        activate)\n            local target="\${2:-base}"\n            if [ "$target" = base ]; then CONDA_PREFIX="${base}"; else CONDA_PREFIX="${base}/envs/$target"; fi\n            if [ ! -d "$CONDA_PREFIX" ]; then echo "EnvironmentNameNotFound: Could not find conda environment: $target" >&2; unset CONDA_PREFIX; return 1; fi\n            if [ -n "$CONDA_DEFAULT_ENV" ]; then PATH="$_CONDA_PATH"; PS1="$_CONDA_PS1"; fi\n            export CONDA_PREFIX CONDA_DEFAULT_ENV="$target"\n            _CONDA_PATH="$PATH"; _CONDA_PS1="$PS1"\n            export PATH="$CONDA_PREFIX/bin:$PATH"\n            PS1="($target) $PS1" ;;\n        deactivate)\n            if [ -n "$CONDA_DEFAULT_ENV" ]; then PATH="$_CONDA_PATH"; PS1="$_CONDA_PS1"; fi\n            unset CONDA_PREFIX CONDA_DEFAULT_ENV ;;\n        *) command conda "$@" ;;\n    esac\n}\nconda activate base\n# <<< conda initialize <<<\n`
      );
      return p.line(
        `modified      ${rc}\n\n==> For changes to take effect, close and re-open your current shell. <==\n`
      );
    }
    case 'install':
      return p.exec(
        [
          'pip',
          'install',
          ...packages.map((n) => n.replace(/^pytorch$/, 'torch').replace(/^([\w.-]+)=(?!=)/, '$1=='))
        ],
        { env: { ...p.env, CONDA_PREFIX: p.env.CONDA_PREFIX ?? base } }
      );
    case 'list':
      p.line(
        `# packages in environment at ${p.env.CONDA_PREFIX ?? base}:\n#\n# Name                    Version                   Build  Channel`
      );
      for (const [name, version] of Object.entries(p.host.pipPackages()).sort())
        p.line(`${name.padEnd(25)} ${version.padEnd(25)} pypi_0    pypi`);
      return 0;
    case undefined:
      return p.line(
        'usage: conda [-h] [-v] [--no-plugins] [-V] COMMAND ...\n\nconda is a tool for managing and deploying applications, environments and packages.\n\ncommands:\n  activate deactivate create env info init install list'
      );
  }
  throw new Fatal(`conda: error: argument COMMAND: invalid choice: '${verb}'`, 2, false);
};

/* ------------------------------------------------------- node & npm ------------------------------------------------ */

interface Manifest {
  name?: string;
  version?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}
export const npm: Program = async (p) => {
  const flags = p.args.filter((a) => a.startsWith('-'));
  const [verb, ...names] = p.args.filter((a) => !a.startsWith('-'));
  const global = flags.some((f) => f === '-g' || f === '--global');
  const dev = flags.some((f) => f === '-D' || f === '--save-dev');
  const file = p.path('package.json');
  const manifest = async (): Promise<Manifest | null> => {
    const text = await p.fs.readText(file).catch(() => null);
    if (text === null) return null;
    try {
      return JSON.parse(text) as Manifest;
    } catch (error) {
      throw new Fatal(
        `npm error code EJSONPARSE\nnpm error JSON.parse Invalid package.json: ${reason(error)}`,
        1,
        false
      );
    }
  };
  if (flags.includes('-v') || flags.includes('--version'))
    return p.line({ pnpm: '10.25.0', yarn: '1.22.22' }[p.name] ?? '10.8.2');
  const began = performance.now();
  switch (verb ?? (p.name === 'yarn' ? 'install' : undefined)) {
    case 'init': {
      if (await p.fs.exists(file)) return p.line('package.json already exists');
      const name =
        p.cwd
          .split('/')
          .pop()
          ?.toLowerCase()
          .replace(/[^a-z0-9-_.]/g, '-') || 'app';
      const text = JSON.stringify(
        {
          name,
          version: '1.0.0',
          description: '',
          main: 'index.js',
          scripts: { test: 'echo "Error: no test specified" && exit 1' },
          keywords: [],
          author: '',
          license: 'ISC'
        },
        null,
        2
      );
      await p.fs.write(file, `${text}\n`);
      return p.line(`Wrote to ${file}:\n\n${text}\n`);
    }
    case 'install':
    case 'i':
    case 'add':
    case 'ci': {
      const pkgJson = await manifest();
      if (!names.length && !pkgJson)
        throw new Fatal(
          `npm error code ENOENT\nnpm error syscall open\nnpm error path ${file}\nnpm error errno -2\nnpm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open '${file}'`,
          254,
          false
        );
      if (global && !isRoot(p))
        throw new Fatal(
          `npm error code EACCES\nnpm error syscall mkdir\nnpm error path /usr/local/lib/node_modules\nnpm error errno -13\nnpm error Error: EACCES: permission denied, mkdir '/usr/local/lib/node_modules'`,
          243,
          false
        );
      const wanted = names.length
        ? names
        : Object.entries({ ...pkgJson?.dependencies, ...pkgJson?.devDependencies }).map(
            ([n, v]) => `${n}@${v}`
          );
      const seen = new Map<string, string>();
      let level = wanted;
      const top = new Map<string, string>();
      for (let depth = 0; depth < 4 && level.length && seen.size < 60; depth++) {
        const next: string[] = [];
        for (let i = 0; i < level.length; i += 8)
          await Promise.all(
            level.slice(i, i + 8).map(async (spec) => {
              const [, name, tag = 'latest'] = /^(@?[^@]+)(?:@(.*))?$/.exec(spec) ?? [];
              if (!name || seen.has(name)) return;
              seen.set(name, '');
              const version = tag.replace(/^[\^~>=\s]+/, '').split(/[\s|]/)[0] || 'latest';
              const found = await json<{
                version: string;
                dependencies?: Record<string, string>;
                description?: string;
              }>(
                p,
                `https://registry.npmjs.org/${name.replace('/', '%2F')}/${/^\d+(\.\d+){2}/.test(version) || /^[a-z]/.test(version) ? version : 'latest'}`
              );
              if (found === 'offline')
                throw new Fatal(
                  'npm error code EAI_AGAIN\nnpm error syscall getaddrinfo\nnpm error errno EAI_AGAIN\nnpm error request to https://registry.npmjs.org failed, reason: getaddrinfo EAI_AGAIN registry.npmjs.org',
                  1,
                  false
                );
              if (!found) {
                if (depth) return;
                throw new Fatal(
                  `npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/${name} - Not found\nnpm error 404\nnpm error 404  '${name}@${tag === 'latest' ? '*' : tag}' is not in this registry.`,
                  1,
                  false
                );
              }
              seen.set(name, found.version);
              if (!depth) top.set(name, found.version);
              next.push(...Object.entries(found.dependencies ?? {}).map(([n, v]) => `${n}@${v}`));
            })
          );
        level = next;
      }
      await p.sleep(300 + seen.size * 25);
      if (global)
        p.host.update((r) => {
          for (const [name, version] of top) r.packages[`npm:${name}`] = version;
        });
      else {
        for (const [name, version] of seen)
          if (version)
            await p.fs.save(
              p.path(`node_modules/${name}/package.json`),
              `${JSON.stringify({ name, version }, null, 2)}\n`
            );
        if (names.length) {
          const next: Manifest = pkgJson ?? {};
          const key = dev ? 'devDependencies' : 'dependencies';
          next[key] = Object.fromEntries(
            Object.entries({
              ...next[key],
              ...Object.fromEntries([...top].map(([n, v]) => [n, `^${v}`]))
            }).sort()
          );
          await p.fs.write(file, `${JSON.stringify(next, null, 2)}\n`);
        }
      }
      const count = [...seen.values()].filter(Boolean).length;
      return p.line(
        `\nadded ${count} package${count === 1 ? '' : 's'} in ${Math.max(1, Math.round((performance.now() - began) / 1000))}s${global ? '' : '\n\nfound 0 vulnerabilities'}`
      );
    }
    case 'uninstall':
    case 'remove':
    case 'rm': {
      if (global) p.host.update((r) => names.forEach((n) => delete r.packages[`npm:${n}`]));
      else {
        const pkgJson = (await manifest()) ?? {};
        for (const n of names) {
          delete pkgJson.dependencies?.[n];
          delete pkgJson.devDependencies?.[n];
          await p.fs.rm(p.path(`node_modules/${n}`)).catch(() => undefined);
        }
        await p.fs.write(file, `${JSON.stringify(pkgJson, null, 2)}\n`);
      }
      return p.line(`\nremoved ${names.length} package${names.length === 1 ? '' : 's'} in 1s`);
    }
    case 'run':
    case 'run-script':
    case 'start':
    case 'test':
    case 'dev':
    case 'build': {
      const pkgJson = await manifest();
      if (!pkgJson)
        throw new Fatal(
          `npm error code ENOENT\nnpm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open '${file}'`,
          254,
          false
        );
      const name = verb?.startsWith('run') ? names[0] : (verb as string);
      if (!name)
        return p.line(
          `Scripts available in ${pkgJson.name}@${pkgJson.version} via \`npm run-script\`:\n${Object.entries(
            pkgJson.scripts ?? {}
          )
            .map(([n, s]) => `  ${n}\n    ${s}`)
            .join('\n')}`
        );
      const script = pkgJson.scripts?.[name];
      if (!script)
        throw new Fatal(
          `npm error Missing script: "${name}"\nnpm error\nnpm error To see a list of scripts, run:\nnpm error   npm run`,
          1,
          false
        );
      const extra = p.args.includes('--') ? p.args.slice(p.args.indexOf('--') + 1) : [];
      p.line(`\n> ${pkgJson.name}@${pkgJson.version} ${name}\n> ${script}\n`);
      return p.exec(['bash', '-c', [script, ...extra].join(' ')]);
    }
    case 'ls':
    case 'list': {
      if (global)
        return p.line(
          `/usr/local/lib\n${Object.entries(p.host.record.packages)
            .filter(([n]) => n.startsWith('npm:'))
            .map(([n, v]) => `├── ${n.slice(4)}@${v}`)
            .join('\n')}`
        );
      const pkgJson = await manifest();
      return p.line(
        `${pkgJson?.name ?? p.cwd.split('/').pop()}@${pkgJson?.version ?? '1.0.0'} ${p.cwd}\n${
          Object.entries({ ...pkgJson?.dependencies, ...pkgJson?.devDependencies })
            .map(([n, v]) => `├── ${n}@${v.replace(/^[\^~]/, '')}`)
            .join('\n') || '└── (empty)'
        }`
      );
    }
    case 'view':
    case 'info': {
      const found = names[0]
        ? await json<{
            name: string;
            version: string;
            description?: string;
            license?: string;
            homepage?: string;
          }>(p, `https://registry.npmjs.org/${names[0].replace('/', '%2F')}/latest`)
        : null;
      if (!found || found === 'offline')
        throw new Fatal(
          `npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/${names[0]}`,
          1,
          false
        );
      if (names[1] === 'version') return p.line(found.version);
      return p.line(
        `\n${found.name}@${found.version} | ${found.license ?? 'Proprietary'}\n${found.description ?? ''}\n${found.homepage ?? ''}\n`
      );
    }
    case undefined:
      return p.line(
        "npm <command>\n\nUsage:\n\nnpm install        install all the dependencies in your project\nnpm install <foo>  add the <foo> dependency to your project\nnpm test           run this project's tests\nnpm run <foo>      run the script named <foo>\nnpm ls             list installed packages"
      );
    default:
      throw new Fatal(
        `Unknown command: "${verb}"\n\nTo see a list of supported npm commands, run:\n  npm help`,
        1,
        false
      );
  }
};

export const npx: Program = async (p) => {
  const words = p.args.filter(
    (a, i) => !(p.args.slice(0, i + 1).every((x) => x.startsWith('-')) && a.startsWith('-'))
  );
  const [spec, ...rest] = words;
  if (!spec) throw new Fatal('npm error npx: a package name or command is required', 1, false);
  const name = spec.replace(/(.)@.*$/, '$1');
  if (!(await p.shell.which(name, p.env.PATH))) {
    const found = await json<{ version: string }>(
      p,
      `https://registry.npmjs.org/${name.replace('/', '%2F')}/latest`
    );
    if (!found || found === 'offline')
      throw new Fatal(
        `npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/${name}\nnpm error 404  '${name}@*' is not in this registry.`,
        1,
        false
      );
    if (!p.args.some((a) => a === '-y' || a === '--yes')) {
      p.line(`Need to install the following packages:\n${name}@${found.version}`);
      const answer = await p.ask('Ok to proceed? (y) ');
      if (answer === null || (answer.trim() && !/^y/i.test(answer.trim())))
        throw new Fatal('npm error canceled', 1, false);
    }
    p.host.update((r) => void (r.packages[`npm:${name}`] = found.version));
    if (!(await p.shell.which(name, p.env.PATH)))
      throw new Fatal(
        `npm error could not determine executable to run\nnpm error A complete log of this run can be found in: ${p.host.home}/.npm/_logs/${stamp(p.host, '%Y-%m-%dT%H_%M_%S', clock.now())}-debug-0.log`,
        1,
        false
      );
  }
  return p.exec([name, ...rest]);
};

export const node: Program = (p) => runScript(p);
