import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { isOnline } from '@/os/api';
import { Fatal, options } from '../../host/proc';
import { BOOTSTRAP, installedNames, installedVersion, pythonPackages, termuxRepo } from './repo';
import type { TermuxPackage } from './repo';
import type { Proc, Program } from '../../host/proc';

const PREFIX = '/data/data/com.termux/files/usr';
const CACHE = '/data/data/com.termux/cache/apt/pkgcache.bin';
const SOURCES = `${PREFIX}/etc/apt/sources.list`;
export const MIRRORS = `${PREFIX}/etc/termux/chosen_mirrors`;
const DEFAULT_MIRROR = 'https://packages-cf.termux.dev/apt/termux-main';
/** Bytes per second of the phone's Wi-Fi. */
const LINE_SPEED = 9e6;

/** apt's way to write sizes: 968 kB, 4,901 kB, 12.3 MB. */
export function aptSize(bytes: number): string {
  let size = bytes;
  for (const unit of ['', 'k', 'M', 'G', 'T']) {
    if (unit && size < 100) return `${size.toFixed(1)} ${unit}B`;
    if (size < 10_000) return `${Math.round(size).toLocaleString('en-US')} ${unit}B`;
    size /= 1000;
  }
  return `${size.toFixed(1)} PB`;
}

const wrap = (p: Proc, names: string[]): string => {
  let out = '';
  let line = ' ';
  for (const name of [...names].sort()) {
    if (line.length + name.length + 1 > p.cols - 1 && line.trim()) {
      out += `${line}\n`;
      line = ' ';
    }
    line += ` ${name}`;
  }
  return `${out}${line}\n`;
};

const mirrorOf = async (p: Proc): Promise<string> =>
  /^\s*deb\s+(https?:\/\/\S+?)\/?\s/m.exec(await p.fs.readText(SOURCES).catch(() => ''))?.[1] ??
  DEFAULT_MIRROR;

/** Bar on the last line of the window while dpkg works; the text scrolls above it. */
class Progress {
  private shown = false;
  constructor(private readonly p: Proc) {}
  draw(done: number): void {
    const { p } = this;
    if (!p.isTty || p.rows < 6) return;
    if (!this.shown) {
      p.stdout.write(`\n\x1b7\x1b[0;${p.rows - 1}r\x1b8\x1b[1A`);
      this.shown = true;
    }
    const percent = `Progress: [${String(Math.round(done * 100)).padStart(3)}%]`;
    const width = p.cols - percent.length - 4;
    const bar = width > 4 ? ` [${'#'.repeat(Math.round(done * width)).padEnd(width, '.')}] ` : '';
    p.stdout.write(`\x1b7\x1b[${p.rows};0f\x1b[42m\x1b[30m${percent}\x1b[49m\x1b[39m${bar}\x1b8`);
  }
  end(): void {
    if (!this.shown) return;
    this.shown = false;
    const { rows } = this.p;
    this.p.stdout.write(`\x1b7\x1b[0;${rows}r\x1b[${rows};0f\x1b[2K\x1b8`);
  }
}

async function update(p: Proc): Promise<void> {
  const mirror = await mirrorOf(p);
  const host = mirror.split('/')[2];
  if (!isOnline()) {
    p.line(`Err:1 ${mirror} stable InRelease\n  Could not resolve '${host}'`);
    p.line('Reading package lists... Done');
    if (p.name === 'apt') p.line('Building dependency tree... Done\nAll packages are up to date.');
    p.err(
      `W: Failed to fetch ${mirror}/dists/stable/InRelease  Could not resolve '${host}'\nW: Some index files failed to download. They have been ignored, or old ones used instead.\n`
    );
    return;
  }
  const began = performance.now();
  if (p.isTty) p.out('0% [Working]');
  await p.sleep(180 + (hash(host) % 200));
  const clear = p.isTty ? '\r\x1b[K' : '';
  if (p.host.record.aptUpdated) p.line(`${clear}Hit:1 ${mirror} stable InRelease`);
  else {
    p.line(`${clear}Get:1 ${mirror} stable InRelease [14.0 kB]`);
    const { packages } = await p.race(termuxRepo());
    const size = packages.size * 196;
    await download(p, [{ label: 'main aarch64 Packages', size }], 14_000, size + 14_000);
    p.line(`${clear}Get:2 ${mirror} stable/main aarch64 Packages [${aptSize(size)}]`);
    const seconds = Math.max(1, Math.round((performance.now() - began) / 1000));
    p.line(`Fetched ${aptSize(size + 14_000)} in ${seconds}s (${aptSize((size + 14_000) / seconds)}/s)`);
  }
  p.host.update((r) => void (r.aptUpdated = true));
  await p.fs.mkdir(CACHE.slice(0, CACHE.lastIndexOf('/')), { parents: true });
  await p.fs.write(CACHE, String(clock.now()));
  p.line('Reading package lists... Done');
  if (p.name === 'apt') p.line('Building dependency tree... Done\nAll packages are up to date.');
}

/** Waits as long as the bytes take, with apt's status line. `before` bytes of `total` are already here. */
async function download(
  p: Proc,
  files: { label: string; size: number }[],
  before: number,
  total: number
): Promise<void> {
  let done = before;
  const speed = LINE_SPEED * (0.75 + (hash(`${files[0]?.label}${clock.now()}`) % 50) / 100);
  for (const [i, file] of files.entries()) {
    const ms = Math.max(25, (file.size / speed) * 1000);
    for (let at = 0; at < ms; at += 250) {
      if (p.isTty && ms > 250) {
        const here = Math.min(file.size, (at / 1000) * speed);
        const status = `${Math.floor(((done + here) / total) * 100)}% [${i + 1} ${file.label} ${aptSize(here).replace(' ', '')}/${aptSize(file.size)} ${Math.floor((here / file.size) * 100)}%]`;
        p.out(`\r\x1b[K${status.slice(0, p.cols - 1)}`);
      }
      await p.sleep(Math.min(250, ms - at));
    }
    done += file.size;
  }
}

interface Plan {
  wanted: TermuxPackage[];
  extra: TermuxPackage[];
  suggested: string[];
}

/** Everything that has to come along, dependencies before what needs them. */
async function plan(p: Proc, names: string[], again: boolean): Promise<Plan> {
  const { find } = await p.race(termuxRepo());
  const missing: string[] = [];
  const wanted: TermuxPackage[] = [];
  for (const raw of names) {
    if (/^\.{0,2}\/|\.deb$/.test(raw))
      throw new Fatal(`E: Unsupported file ${raw} given on commandline`, 100, false);
    const [name, version] = raw.replace(/:aarch64$/, '').split('=');
    const entry = p.host.record.aptUpdated || name in BOOTSTRAP ? find(name) : undefined;
    if (!entry) missing.push(`E: Unable to locate package ${name}`);
    else if (version && version !== entry.version)
      missing.push(`E: Version '${version}' for '${name}' was not found`);
    else {
      if (entry.name !== name) p.line(`Note, selecting '${entry.name}' instead of '${name}'`);
      const own = installedVersion(p.host, entry.name);
      if (own && !again) p.line(`${entry.name} is already the newest version (${own}).`);
      else if (!wanted.includes(entry)) wanted.push(entry);
    }
  }
  if (missing.length) throw new Fatal(missing.join('\n'), 100, false);
  const order: TermuxPackage[] = [];
  const seen = new Set<string>();
  const visit = (entry: TermuxPackage): void => {
    if (seen.has(entry.name)) return;
    seen.add(entry.name);
    for (const name of [...entry.needs, ...entry.recommends]) {
      const next = find(name);
      if (next && !installedVersion(p.host, next.name)) visit(next);
    }
    order.push(entry);
  };
  wanted.forEach(visit);
  return {
    wanted,
    extra: order.filter((entry) => !wanted.includes(entry)),
    suggested: [...new Set(order.flatMap((entry) => entry.suggests))].filter(
      (name) => !seen.has(name) && !installedVersion(p.host, name)
    )
  };
}

const confirm = async (p: Proc, yes: boolean): Promise<void> => {
  if (yes) return;
  if (!p.stdin.isTty) throw new Fatal('Do you want to continue? [Y/n] Abort.', 1, false);
  const answer = await p.ask('Do you want to continue? [Y/n] ');
  if (answer === null || (answer.trim() && !/^y/i.test(answer.trim()))) throw new Fatal('Abort.', 1, false);
};

/** Scripts that packages run once they are there. */
async function afterInstall(p: Proc, name: string): Promise<void> {
  if (name !== 'openssh') return;
  const { home } = p.host;
  if (!(await p.fs.exists(`${home}/.ssh`))) await p.fs.mkdir(`${home}/.ssh`, { parents: true });
  if (!(await p.fs.exists(`${home}/.ssh/authorized_keys`)))
    await p.fs.write(`${home}/.ssh/authorized_keys`, '');
  await p.fs.chmod(`${home}/.ssh`, 0o700);
  await p.fs.chmod(`${home}/.ssh/authorized_keys`, 0o600);
  await p.fs.mkdir(`${PREFIX}/etc/ssh`, { parents: true });
  for (const type of ['rsa', 'ecdsa', 'ed25519']) {
    const file = `${PREFIX}/etc/ssh/ssh_host_${type}_key`;
    if (!(await p.fs.exists(file))) await p.exec(['ssh-keygen', '-N', '', '-t', type, '-f', file]);
  }
  p.line(
    "\nIf you plan to use the 'ssh-agent'\nit is recommended to run it as a service.\nRun 'pkg i termux-services'\nto install the ('runit') service manager\n\nYou can enable the ssh-agent service\nusing 'sv-enable ssh-agent'\nYou can also enable sshd to autostart\nusing 'sv-enable sshd'\n\nAlternatively, the 'ssha', 'sftpa' and 'scpa' wrapper\nscripts start ssh-agent on demand without termux-services."
  );
}

/** Files dpkg says it knows: a rough count from what is installed. */
const fileCount = (p: Proc, packages: ReadonlyMap<string, TermuxPackage>): number =>
  installedNames(p.host).reduce(
    (sum, name) => sum + 9 + Math.round((packages.get(name)?.installed ?? 100) / 24),
    1200
  );

async function install(
  p: Proc,
  names: string[],
  flags: { yes: boolean; dry: boolean; again: boolean; quiet: boolean }
): Promise<void> {
  p.line('Reading package lists... Done\nBuilding dependency tree... Done');
  const { wanted, extra, suggested } = await plan(p, names, flags.again);
  if (!wanted.length) return p.line('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
  const all = [...extra, ...wanted];
  const fresh = all.filter((entry) => !installedVersion(p.host, entry.name));
  if (extra.length)
    p.out(
      `The following additional packages will be installed:\n${wrap(
        p,
        extra.map((e) => e.name)
      )}`
    );
  if (suggested.length) p.out(`Suggested packages:\n${wrap(p, suggested)}`);
  if (fresh.length)
    p.out(
      `The following NEW packages will be installed:\n${wrap(
        p,
        fresh.map((e) => e.name)
      )}`
    );
  const bytes = all.reduce((sum, entry) => sum + entry.size, 0);
  const disk = fresh.reduce((sum, entry) => sum + entry.installed * 1024, 0);
  p.line(
    `0 upgraded, ${fresh.length} newly installed, ${all.length > fresh.length ? `${all.length - fresh.length} reinstalled, ` : ''}0 to remove and 0 not upgraded.\nNeed to get ${aptSize(bytes)} of archives.\nAfter this operation, ${aptSize(disk)} of additional disk space will be used.`
  );
  if (flags.dry) return;
  if (extra.length) await confirm(p, flags.yes);

  const mirror = await mirrorOf(p);
  if (!isOnline())
    throw new Fatal(
      `${all.map((entry, i) => `Err:${i + 1} ${mirror} stable/main aarch64 ${entry.name} aarch64 ${entry.version}\n  Could not resolve '${mirror.split('/')[2]}'`).join('\n')}\nE: Unable to fetch some archives, maybe run apt-get update or try with --fix-missing?`,
      100,
      false
    );
  const began = performance.now();
  let got = 0;
  for (const [i, entry] of all.entries()) {
    await download(p, [{ label: entry.name, size: entry.size }], got, bytes);
    got += entry.size;
    p.line(
      `${p.isTty ? '\r\x1b[K' : ''}Get:${i + 1} ${mirror} stable/main aarch64 ${entry.name} aarch64 ${entry.version} [${aptSize(entry.size)}]`
    );
  }
  const seconds = Math.max(1, Math.round((performance.now() - began) / 1000));
  p.line(`Fetched ${aptSize(bytes)} in ${seconds}s (${aptSize(bytes / seconds)}/s)`);

  const { packages } = await termuxRepo();
  const bar = new Progress(p);
  let step = 0;
  const files = fileCount(p, packages);
  const digits = String(all.length - 1).length;
  try {
    bar.draw(0);
    for (const [i, entry] of all.entries()) {
      const again = !fresh.includes(entry);
      if (!again) p.line(`Selecting previously unselected package ${entry.name}.`);
      if (!i) p.line(`(Reading database ... ${files} files and directories currently installed.)`);
      const file = `${all.length > 1 ? `${String(i).padStart(digits, '0')}-` : ''}${entry.name}_${entry.version.replace(':', '%3a')}_aarch64.deb`;
      p.line(`Preparing to unpack .../${file} ...`);
      p.line(
        `Unpacking ${entry.name} (${entry.version})${again ? ` over (${installedVersion(p.host, entry.name)})` : ''} ...`
      );
      await p.sleep(25 + entry.installed / 90);
      bar.draw(++step / (all.length * 2));
    }
    for (const entry of all) {
      p.line(`Setting up ${entry.name} (${entry.version}) ...`);
      await p.sleep(20);
      p.host.update((r) => {
        r.packages[entry.name] = entry.version;
        // What "pip uninstall" took away is back.
        for (const dist of Object.keys(pythonPackages({ [entry.name]: entry.version })))
          if (r.pip[dist] === '') delete r.pip[dist];
        if (wanted.includes(entry) && !r.manual?.includes(entry.name)) (r.manual ??= []).push(entry.name);
      });
      await afterInstall(p, entry.name);
      bar.draw(++step / (all.length * 2));
    }
  } finally {
    bar.end();
  }
}

/** Packages nobody asked for and nothing needs any more. */
async function unused(p: Proc, gone: string[] = []): Promise<string[]> {
  const { find } = await termuxRepo();
  const { record } = p.host;
  const needed = new Set<string>();
  const visit = (name: string): void => {
    const entry = find(name);
    if (!entry || needed.has(entry.name) || gone.includes(entry.name)) return;
    needed.add(entry.name);
    [...entry.needs, ...entry.recommends].forEach(visit);
  };
  [...Object.keys(BOOTSTRAP), ...(record.manual ?? [])].forEach(visit);
  return Object.keys(record.packages).filter(
    (name) => /^[a-z0-9][a-z0-9+.-]*$/.test(name) && !gone.includes(name) && !needed.has(name)
  );
}

async function remove(p: Proc, names: string[], flags: { yes: boolean; purge: boolean }): Promise<void> {
  p.line('Reading package lists... Done\nBuilding dependency tree... Done');
  const { find, packages } = await p.race(termuxRepo());
  const gone = new Set<string>();
  for (const name of names) {
    const entry = find(name);
    if (!entry && !(name in p.host.record.packages))
      throw new Fatal(`E: Unable to locate package ${name}`, 100, false);
    if (!entry || !installedVersion(p.host, entry.name))
      p.line(`Package '${name}' is not installed, so not removed`);
    else gone.add(entry.name);
  }
  for (let size = -1; size !== gone.size;) {
    size = gone.size;
    for (const name of installedNames(p.host))
      if (packages.get(name)?.needs.some((need) => gone.has(find(need)?.name ?? ''))) gone.add(name);
  }
  if (!gone.size) return p.line('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
  const list = [...gone].sort();
  const idle = await unused(p, list);
  if (idle.length)
    p.out(
      `The following packages were automatically installed and are no longer required:\n${wrap(p, idle)}Use 'apt autoremove' to remove them.\n`
    );
  p.out(
    `The following packages will be REMOVED:\n${wrap(
      p,
      list.map((n) => (flags.purge ? `${n}*` : n))
    )}`
  );
  const essential = list.filter((name) => packages.get(name)?.essential);
  if (essential.length)
    throw new Fatal(
      `WARNING: The following essential packages will be removed.\nThis should NOT be done unless you know exactly what you are doing!\n${wrap(p, essential)}0 upgraded, 0 newly installed, ${list.length} to remove and 0 not upgraded.\nE: Essential packages were removed and -y was used without --allow-remove-essential.`,
      100,
      false
    );
  await erase(p, list, flags.yes);
}

async function erase(p: Proc, list: string[], yes: boolean): Promise<void> {
  const { packages } = await termuxRepo();
  const disk = list.reduce((sum, name) => sum + (packages.get(name)?.installed ?? 0) * 1024, 0);
  p.line(
    `0 upgraded, 0 newly installed, ${list.length} to remove and 0 not upgraded.\nAfter this operation, ${aptSize(disk)} disk space will be freed.`
  );
  await confirm(p, yes);
  p.line(`(Reading database ... ${fileCount(p, packages)} files and directories currently installed.)`);
  for (const name of list) {
    p.line(`Removing ${name} (${installedVersion(p.host, name)}) ...`);
    await p.sleep(60);
    p.host.update((r) => {
      delete r.packages[name];
      if (r.manual) r.manual = r.manual.filter((n) => n !== name);
    });
  }
}

const USAGE =
  'apt 2.8.4 (aarch64)\nUsage: apt [options] command\n\napt is a commandline package manager and provides commands for\nsearching and managing as well as querying information about packages.\nIt provides the same functionality as the specialized APT tools,\nlike apt-get and apt-cache, but enables options more suitable for\ninteractive use by default.\n\nMost used commands:\n  list - list packages based on package names\n  search - search in package descriptions\n  show - show package details\n  install - install packages\n  reinstall - reinstall packages\n  remove - remove packages\n  autoremove - automatically remove all unused packages\n  update - update list of available packages\n  upgrade - upgrade the system by installing/upgrading packages\n  full-upgrade - upgrade the system by removing/installing/upgrading packages\n  edit-sources - edit the source information file\n  satisfy - satisfy dependency strings\n\nSee apt(8) for more information about the available commands.\nConfiguration options and syntax is detailed in apt.conf(5).\nInformation about how to configure sources can be found in sources.list(5).\nPackage and version choices can be expressed via apt_preferences(5).\nSecurity details are available in apt-secure(8).\n                                        This APT has Super Cow Powers.';

export const termuxApt: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'yqfmVsuo:t:',
    {
      yes: 'y',
      'assume-yes': 'y',
      quiet: 'q',
      'no-install-recommends': 'R',
      'fix-missing': 'm',
      'fix-broken': 'f',
      installed: 'installed',
      upgradable: 'upgradable',
      'manual-installed': 'manual',
      'all-versions': 'a',
      reinstall: 'reinstall',
      purge: 'purge',
      'names-only': 'n',
      version: 'v',
      'dry-run': 's',
      simulate: 's',
      autoremove: 'ar'
    },
    { status: 100, args: p.args.map((a) => (a === '-qq' ? '-q' : a)) }
  );
  const { host } = p;
  const [verb, ...names] = rest;
  if (opts.v) return p.line('apt 2.8.4 (aarch64)');
  if (p.name === 'apt' && !p.isTty && verb)
    p.err('\nWARNING: apt does not have a stable CLI interface. Use with caution in scripts.\n\n');
  const mark = (name: string): string =>
    installedVersion(host, name)
      ? ` [installed${name in BOOTSTRAP || host.record.manual?.includes(name) ? '' : ',automatic'}]`
      : '';
  const paint = (name: string): string => (p.isTty && p.name === 'apt' ? `\x1b[32m${name}\x1b[0m` : name);
  const yes = Boolean(opts.y);

  switch (verb) {
    case 'update':
      return update(p);
    case 'upgrade':
    case 'dist-upgrade':
    case 'full-upgrade':
      return p.line(
        'Reading package lists... Done\nBuilding dependency tree... Done\nCalculating upgrade... Done\n0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.'
      );
    case 'install':
    case 'reinstall':
      return install(p, names, {
        yes,
        dry: Boolean(opts.s),
        again: verb === 'reinstall' || Boolean(opts.reinstall),
        quiet: Boolean(opts.q)
      });
    case 'remove':
    case 'purge':
      return remove(p, names, { yes, purge: verb === 'purge' || Boolean(opts.purge) });
    case 'autoremove':
    case 'autopurge': {
      p.line('Reading package lists... Done\nBuilding dependency tree... Done');
      const idle = await unused(p);
      if (!idle.length) return p.line('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
      p.out(`The following packages will be REMOVED:\n${wrap(p, idle)}`);
      return erase(p, idle.sort(), yes);
    }
    case 'clean':
    case 'autoclean':
      if (verb === 'autoclean') p.line('Reading package lists... Done\nBuilding dependency tree... Done');
      return;
    case 'list': {
      const { packages } = await p.race(termuxRepo());
      p.line('Listing... Done');
      if (opts.upgradable) return;
      const fits = names.map(
        (n) => new RegExp(`^${n.replace(/[.+]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
      );
      const own = new Set(installedNames(host));
      const every =
        opts.installed || opts.manual || !host.record.aptUpdated
          ? own
          : new Set([...packages.keys(), ...own]);
      for (const name of [...every].sort()) {
        if (fits.length && !fits.some((f) => f.test(name))) continue;
        if (opts.manual && !(name in BOOTSTRAP || host.record.manual?.includes(name))) continue;
        p.line(
          `${paint(name)}/stable${own.has(name) ? ',now' : ''} ${installedVersion(host, name) ?? packages.get(name)?.version} aarch64${mark(name)}`
        );
      }
      return p.drain();
    }
    case 'search': {
      if (!names.length) throw new Fatal('E: You must give at least one search pattern', 100, false);
      const { packages } = await p.race(termuxRepo());
      const patterns = names.map((n) => {
        try {
          return new RegExp(n, 'i');
        } catch {
          throw new Fatal(`E: Regex compilation error - ${n}`, 100, false);
        }
      });
      const known = host.record.aptUpdated ? [...packages.values()] : [];
      const found = known.filter((e) =>
        patterns.every((r) => r.test(opts.n ? e.name : `${e.name}\n${e.about}`))
      );
      if (p.name === 'apt-cache') return p.out(found.map((e) => `${e.name} - ${e.about}\n`).join(''));
      p.line('Sorting... Done\nFull Text Search... Done');
      for (const e of found.sort((a, b) => (a.name < b.name ? -1 : 1)))
        p.line(
          `${paint(e.name)}/stable${mark(e.name) ? ',now' : ''} ${e.version} aarch64${mark(e.name)}\n  ${e.about}\n`
        );
      return p.drain();
    }
    case 'show':
    case 'policy': {
      const { find, packages } = await p.race(termuxRepo());
      const mirror = await mirrorOf(p);
      for (const name of names) {
        const e =
          host.record.aptUpdated || name in BOOTSTRAP ? (packages.get(name) ?? find(name)) : undefined;
        if (!e) {
          p.err(`N: Unable to locate package ${name}\n${verb === 'show' ? 'E: No packages found\n' : ''}`);
          return 100;
        }
        const own = installedVersion(host, e.name);
        if (verb === 'policy') {
          p.line(
            `${e.name}:\n  Installed: ${own ?? '(none)'}\n  Candidate: ${e.version}\n  Version table:\n ${own ? '***' : '   '} ${e.version} 500\n        500 ${mirror} stable/main aarch64 Packages${own ? `\n        100 ${PREFIX}/var/lib/dpkg/status` : ''}`
          );
          continue;
        }
        const rows: [string, string][] = [
          ['Package', e.name],
          ['Version', e.version],
          ['Essential', e.essential ? 'yes' : ''],
          ['Installed-Size', aptSize(e.installed * 1024)],
          ['Provides', e.provides.join(', ')],
          ['Depends', e.needs.join(', ')],
          ['Recommends', e.recommends.join(', ')],
          ['Suggests', e.suggests.join(', ')],
          ['Homepage', e.homepage],
          ['Download-Size', aptSize(e.size)],
          ['APT-Manual-Installed', own ? (mark(e.name).includes('automatic') ? 'no' : 'yes') : ''],
          ['APT-Sources', `${mirror} stable/main aarch64 Packages`],
          ['Description', e.about]
        ];
        p.line(
          rows
            .flatMap(([k, v]) => (v ? [`${p.isTty ? `\x1b[1m${k}: \x1b[0m` : `${k}: `}${v}`] : []))
            .join('\n') + '\n'
        );
      }
      return;
    }
    case 'edit-sources':
      return p.exec([p.env.EDITOR ?? 'nano', SOURCES]);
    case undefined:
      return p.line(USAGE);
    default:
      throw new Fatal(`E: Invalid operation ${verb}`, 100, false);
  }
};

/* ---------------------------------------------------------- pkg ---------------------------------------------------- */

const ageOf = async (p: Proc, path: string): Promise<number> => {
  const stat = await p.fs.stat(path);
  return stat ? clock.now() - stat.mtime : Infinity;
};

/** pkg asks its mirrors every six hours, or when told to, and takes one of those that answer. */
async function selectMirror(p: Proc, force: boolean): Promise<void> {
  const { mirrors } = await p.race(termuxRepo());
  const chosen = (await p.fs.stat(MIRRORS, { follow: false }))?.link?.split('/mirrors/')[1];
  if (chosen === undefined)
    p.line(
      "No mirror or mirror group selected. You might want to select one by running 'termux-change-repo'"
    );
  const picked =
    chosen === undefined || chosen === 'all'
      ? mirrors
      : mirrors.filter((m) =>
          chosen === 'default' ? m.name === 'default' : `${m.group}/${m.name}`.startsWith(chosen)
        );
  const online = isOnline();
  if (!force && (await ageOf(p, CACHE)) <= 6 * HOUR) {
    p.out(`Checking availability of current mirror:\n[*] ${await mirrorOf(p)}: `);
    await p.sleep(online ? 220 : 60);
    p.line(online ? 'ok' : 'bad');
    if (online) return;
  }
  p.line('Testing the available mirrors:');
  for (let i = 0; i < picked.length; i += 10) {
    // Ten at a time; the slowest decides.
    const group = picked.slice(i, i + 10);
    await p.sleep(online ? Math.max(...group.map((m) => 160 + (hash(m.url) % 700))) : 120);
    for (const m of group) p.line(`[*] (${m.weight}) ${m.url}: ${online ? 'ok' : 'bad'}`);
  }
  if (!online) throw new Fatal('Error: None of the mirrors are accessible', 1, false);
  const tickets = picked.flatMap((m) => Array.from({ length: m.weight }, () => m));
  const draw = Math.floor(Math.random() * tickets.length);
  const winner = tickets[draw];
  p.line(
    `Picking mirror: (${draw}) ${PREFIX}/etc/termux/mirrors/${winner.group === '.' ? '' : `${winner.group}/`}${winner.name}`
  );
  await p.fs.write(SOURCES, `deb ${winner.url} stable main\n`);
}

const HELP = `Usage: pkg [--check-mirror] command [arguments]

A tool for managing apt packages.
  --check-mirror forces a re-check of availability of mirrors

Commands:

  autoclean            - Remove all outdated packages from apt
                         cache.

  clean                - Remove all packages from apt cache.

  files <packages>     - Show all files installed by packages.

  install <packages>   - Install specified packages.

  list-all             - List all packages available in repositories.

  list-installed       - List installed packages.

  reinstall <packages> - Reinstall specified installed packages at the
                         latest version.

  search <query>       - Search package by query, for example by name or
                         description part.

  show <packages>      - Show basic metadata, such as dependencies.

  uninstall <packages> - Uninstall specified packages. Configuration files
                         will be left intact.

  upgrade              - Upgrade all installed packages to the latest
                         version.

  update               - Update apt databases from configured
                         repositories.
`;

export const termuxPkg: Program = async (p) => {
  const args = [...p.args];
  const force = args[0] === '--check-mirror';
  if (force) args.shift();
  const [verb = 'help', ...names] = args;
  if (/^h|^-/.test(verb)) {
    p.line(HELP);
    return 1;
  }
  const apt = (...argv: string[]): Promise<number> => p.exec(['apt', ...argv]);
  /** The lists are renewed when they are older than 20 minutes. */
  const refresh = async (): Promise<void> => {
    const age = await ageOf(p, CACHE);
    if (!p.host.record.aptUpdated || age > 20 * MINUTE || (await ageOf(p, SOURCES)) <= age)
      await apt('update');
  };
  const is = (...starts: string[]): boolean => starts.some((s) => verb.startsWith(s));
  if (is('f')) return p.exec(['dpkg', '-L', ...names]);
  if (is('sh', 'inf')) return apt('show', ...names);
  if (verb === 'add' || is('i')) {
    await selectMirror(p, force);
    await refresh();
    return apt('install', ...names);
  }
  if (is('autoc')) return apt('autoclean');
  if (is('cl')) return apt('clean');
  if (is('list-a')) return apt('list', ...names);
  if (is('list-i')) return apt('list', '--installed', ...names);
  if (is('rei')) return apt('install', '--reinstall', ...names);
  if (is('se')) {
    await selectMirror(p, force);
    await refresh();
    return apt('search', ...names);
  }
  if (verb === 'rm' || is('un', 'rem', 'del')) return apt('remove', ...names);
  if (is('upd')) {
    await selectMirror(p, force);
    return apt('update');
  }
  if (verb === 'up' || is('upg')) {
    await selectMirror(p, force);
    await apt('update');
    return apt('full-upgrade', ...names);
  }
  p.line(`Unknown command: '${verb}' (run 'pkg help' for usage information)`);
  return 1;
};

/** dpkg on the phone: -l, -s, -L, -S. */
export const termuxDpkg: Program = async (p) => {
  const [flag, ...names] = p.args;
  const { packages, having } = await p.race(termuxRepo());
  const own = installedNames(p.host);
  switch (flag) {
    case '--print-architecture':
      return p.line('aarch64');
    case '--version':
      return p.line("Debian 'dpkg' package management program version 1.22.6 (aarch64).");
    case '-l':
    case '--list': {
      p.line(
        `Desired=Unknown/Install/Remove/Purge/Hold\n| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend\n|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)\n||/ ${'Name'.padEnd(27)} ${'Version'.padEnd(20)} ${'Architecture'.padEnd(12)} Description\n+++-${'='.repeat(27)}-${'='.repeat(20)}-${'='.repeat(12)}-${'='.repeat(40)}`
      );
      for (const name of own)
        if (!names.length || names.some((n) => new RegExp(`^${n.replace(/\*/g, '.*')}$`).test(name)))
          p.line(
            `ii  ${name.padEnd(27)} ${(installedVersion(p.host, name) ?? '').padEnd(20)} ${'aarch64'.padEnd(12)} ${packages.get(name)?.about ?? ''}`
          );
      return;
    }
    case '-s':
    case '--status': {
      const e = packages.get(names[0]);
      if (!e || !own.includes(e.name)) {
        p.err(
          `dpkg-query: package '${names[0]}' is not installed and no information is available\nUse dpkg --info (= dpkg-deb --info) to examine archive files.\n`
        );
        return 1;
      }
      return p.line(
        `Package: ${e.name}\n${e.essential ? 'Essential: yes\n' : ''}Status: install ok installed\nInstalled-Size: ${e.installed}\nArchitecture: aarch64\nVersion: ${installedVersion(p.host, e.name)}\n${e.needs.length ? `Depends: ${e.needs.join(', ')}\n` : ''}Description: ${e.about}\nHomepage: ${e.homepage}`
      );
    }
    case '-L':
    case '--listfiles': {
      let status = 0;
      for (const name of names) {
        const e = packages.get(name);
        if (!e || !own.includes(name)) {
          p.err(
            `dpkg-query: package '${name}' is not installed\nUse dpkg --contents (= dpkg-deb --contents) to list archive files contents.\n`
          );
          status = 1;
          continue;
        }
        const parents = PREFIX.split('/')
          .slice(1)
          .map((_, i, all) => `/${all.slice(0, i + 1).join('/')}`);
        p.line(
          [
            '/.',
            ...parents,
            `${PREFIX}/bin`,
            ...e.commands.map((c) => `${PREFIX}/bin/${c}`),
            `${PREFIX}/share/doc/${name}/copyright`
          ].join('\n')
        );
      }
      return status;
    }
    case '-S':
    case '--search': {
      const command = names[0]?.split('/').pop() ?? '';
      const e = having(command).find((entry) => own.includes(entry.name));
      if (!e) {
        p.err(`dpkg-query: no path found matching pattern ${names[0]}\n`);
        return 1;
      }
      return p.line(`${e.name}: ${PREFIX}/bin/${command}`);
    }
    case '-i':
    case '--install':
      throw new Fatal(
        `error processing archive ${names[0]} (--install):\n cannot access archive '${names[0]}': No such file or directory\nErrors were encountered while processing:\n ${names[0]}`
      );
    default:
      p.err(
        "dpkg: error: need an action option\n\nType dpkg --help for help about installing and deinstalling packages [*];\nUse 'apt' or 'aptitude' for user-friendly package management;\n"
      );
      return 2;
  }
};
