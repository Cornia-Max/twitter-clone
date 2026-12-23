import { hash } from '@/kernel/rng';
import { request } from '../host/network';
import { cannotStart, commandFiles, packagesWith } from '../host/commands';
import { APT, PREINSTALLED } from '../host/packages';
import { Fatal, options } from '../host/proc';
import { stamp } from './util';
import type { Host } from '../host/host';
import type { Proc, Program } from '../host/proc';

const isRoot = (p: Proc): boolean => p.uid === 0 || p.host.kind === 'phone';
/** Bytes per second of the machine's line. */
const lineSpeed = (p: Proc): number => (p.host.kind === 'owned' ? 60e6 : 95e6);

interface Archive {
  version: string;
  /** Installed and download size. */
  kb: number;
  deb: number;
  about: string;
  needs: string[];
  section?: string;
  base?: boolean;
  /** Where it comes from when that is not Ubuntu: 'https://download.docker.com/linux/ubuntu' */
  origin?: string;
}
const codename = (host: Host): string => ({ '22.04': 'jammy', '20.04': 'focal' })[host.ubuntu] ?? 'noble';

let index: Map<string, Archive> | null = null;
async function ubuntu(): Promise<Map<string, Archive>> {
  if (index) return index;
  const { APT_INDEX } = await import('../host/apt-index');
  index = new Map(
    APT_INDEX.split('\n').map((line) => {
      const [name, version, kb, deb, flags, needs, about] = line.split('|');
      return [
        name,
        {
          version,
          kb: Number(kb),
          deb: Number(deb),
          about,
          needs: needs ? needs.split(' ') : [],
          section: flags.includes('u') ? 'universe' : 'main',
          base: flags.includes('b')
        }
      ];
    })
  );
  return index;
}

/** Packages companies offer from their own archives; they appear once a source for the host is set up. */
const VENDORS: { host: RegExp; packages: Record<string, [string, number, string, string?]> }[] = [
  {
    host: /download\.docker\.com/,
    packages: {
      'docker-ce': [
        '5:29.1.3-1~ubuntu.24.04~noble',
        90_000,
        'Docker: the open-source application container engine',
        'containerd.io docker-ce-cli iptables'
      ],
      'docker-ce-cli': [
        '5:29.1.3-1~ubuntu.24.04~noble',
        41_000,
        'Docker CLI: the open-source application container engine'
      ],
      'containerd.io': ['2.2.1-1~ubuntu.24.04~noble', 112_000, 'An open and reliable container runtime'],
      'docker-buildx-plugin': [
        '0.30.1-1~ubuntu.24.04~noble',
        60_000,
        'Docker Buildx plugin extends build capabilities with BuildKit.'
      ],
      'docker-compose-plugin': [
        '5.0.1-1~ubuntu.24.04~noble',
        62_000,
        'Docker Compose (V2) plugin for the Docker CLI.'
      ],
      'docker-ce-rootless-extras': [
        '5:29.1.3-1~ubuntu.24.04~noble',
        20_000,
        'Rootless support for Docker.',
        'slirp4netns uidmap'
      ],
      'docker-model-plugin': [
        '1.0.5-1~ubuntu.24.04~noble',
        30_000,
        'Docker Model Runner plugin for the Docker CLI.'
      ]
    }
  },
  {
    host: /nvidia\.github\.io\/libnvidia-container/,
    packages: {
      'nvidia-container-toolkit': [
        '1.18.1-1',
        5000,
        'NVIDIA Container toolkit',
        'libnvidia-container-tools nvidia-container-toolkit-base'
      ],
      'nvidia-container-toolkit-base': ['1.18.1-1', 15_000, 'NVIDIA Container Toolkit Base'],
      'libnvidia-container-tools': [
        '1.18.1-1',
        100,
        'NVIDIA container runtime library (command-line tools)',
        'libnvidia-container1'
      ],
      'libnvidia-container1': ['1.18.1-1', 3000, 'NVIDIA container runtime library']
    }
  },
  {
    host: /developer\.download\.nvidia\.com|^nvidia-image$/,
    packages: {
      cuda: ['13.0.2-1', 10, 'CUDA meta-package', 'cuda-toolkit nvidia-open'],
      'cuda-toolkit': ['13.0.2-1', 7_300_000, 'CUDA Toolkit meta-package'],
      'cuda-toolkit-13-0': ['13.0.2-1', 7_300_000, 'CUDA Toolkit 13.0 meta-package'],
      'cuda-toolkit-12-8': ['12.8.1-1', 7_100_000, 'CUDA Toolkit 12.8 meta-package'],
      'cuda-drivers': ['580.95.05-0ubuntu1', 10, 'NVIDIA Driver meta-package'],
      'nvidia-open': [
        '580.95.05-0ubuntu1',
        10,
        'NVIDIA Driver meta-package, Open GPU kernel modules, latest version'
      ],
      'nvidia-driver-580': ['580.95.05-0ubuntu1', 900_000, 'NVIDIA driver metapackage'],
      'nvidia-fabricmanager-580': [
        '580.95.05-0ubuntu0.24.04.2',
        24_000,
        'Fabric Manager for NVSwitch based systems.'
      ],
      'nvidia-fabricmanager': ['580.95.05-0ubuntu1', 24_000, 'Fabric Manager for NVSwitch based systems.'],
      nvlsm: ['2025.06.11-1', 14_000, 'NVIDIA NVLink Subnet Manager'],
      'datacenter-gpu-manager': ['1:3.3.9', 1_030_000, 'NVIDIA® Datacenter GPU Management Tools'],
      'datacenter-gpu-manager-4-cuda13': [
        '1:4.4.2-1',
        1_600_000,
        'NVIDIA® Datacenter GPU Management CUDA 13 components',
        'datacenter-gpu-manager-4-core'
      ],
      'datacenter-gpu-manager-4-cuda-all': [
        '1:4.4.2-1',
        3_100_000,
        'NVIDIA® Datacenter GPU Management components',
        'datacenter-gpu-manager-4-core'
      ],
      'datacenter-gpu-manager-4-core': ['1:4.4.2-1', 81_000, 'NVIDIA® Datacenter GPU Management Core'],
      libnccl2: ['2.27.7-1+cuda13.0', 260_000, 'NVIDIA Collective Communication Library (NCCL) Runtime'],
      'libnccl-dev': [
        '2.27.7-1+cuda13.0',
        340_000,
        'NVIDIA Collective Communication Library (NCCL) Development Files',
        'libnccl2'
      ]
    }
  },
  { host: /cli\.github\.com/, packages: { gh: ['2.83.2', 54_000, "GitHub's official command line tool"] } },
  {
    host: /deb\.nodesource\.com/,
    packages: {
      nodejs: ['22.21.1-1nodesource1', 230_000, 'Node.js event-based server-side javascript engine']
    }
  },
  {
    host: /packages\.cloud\.google\.com/,
    packages: {
      'google-cloud-cli': ['550.0.0-0', 430_000, 'Utilities for the Google Cloud Platform'],
      'google-cloud-sdk': ['550.0.0-0', 430_000, 'Utilities for the Google Cloud Platform'],
      gcsfuse: ['3.5.4', 30_000, 'User-space file system for Google Cloud Storage']
    }
  },
  {
    host: /deadsnakes/,
    packages: Object.fromEntries(
      ['3.9', '3.10', '3.11', '3.13'].flatMap((v) => {
        const version = `${{ '3.9': '3.9.25', '3.10': '3.10.19', '3.11': '3.11.14', '3.13': '3.13.11' }[v]}-1+noble1`;
        return [
          [`python${v}`, [version, 1100, `Interactive high-level object-oriented language (version ${v})`]],
          [
            `python${v}-venv`,
            [version, 6, `Interactive high-level object-oriented language (pyvenv binary, version ${v})`]
          ],
          [`python${v}-dev`, [version, 1200, `Header files and a static library for Python (v${v})`]],
          [`python${v}-distutils`, [version, 700, `distutils package for Python ${v}`]]
        ] as [string, [string, number, string]][];
      })
    )
  }
];

interface Source {
  url: string;
  suites: string[];
  components: string[];
  signedBy?: string;
  trusted?: boolean;
  file: string;
}
async function sources(host: Host): Promise<Source[]> {
  const { fs } = host;
  const out: Source[] = [];
  const files = [
    '/etc/apt/sources.list',
    ...(await fs.list('/etc/apt/sources.list.d').catch(() => [])).map((f) => f.path)
  ];
  for (const file of files) {
    const text = await fs.readText(file).catch(() => '');
    if (file.endsWith('.sources'))
      for (const block of text.split(/\n\s*\n/)) {
        const get = (key: string): string[] =>
          new RegExp(`^${key}:\\s*(.+)$`, 'im').exec(block)?.[1].trim().split(/\s+/) ?? [];
        if (/^enabled:\s*no/im.test(block)) continue;
        for (const url of get('URIs'))
          out.push({
            url,
            suites: get('Suites'),
            components: get('Components'),
            signedBy: get('Signed-By')[0],
            trusted: get('Trusted')[0] === 'yes',
            file
          });
      }
    else if (file.endsWith('.list'))
      text.split('\n').forEach((line, i) => {
        const bare = line.replace(/#.*/, '').trim();
        if (!bare || /^deb-src/.test(bare)) return;
        const m = /^deb\s+(?:\[([^\]]*)\]\s+)?(\S+)\s+(\S+)\s*(.*)$/.exec(bare);
        if (!m)
          throw new Fatal(
            `E: Malformed entry ${i + 1} in ${file.includes('.d/') ? 'list' : 'sources'} file ${file} (${/^deb/.test(bare) ? 'Suite' : 'type'})\nE: The list of sources could not be read.`,
            100,
            false
          );
        const get = (key: string): string | undefined => new RegExp(`${key}=(\\S+)`).exec(m[1] ?? '')?.[1];
        out.push({
          url: m[2],
          suites: [m[3]],
          components: m[4].split(/\s+/).filter(Boolean),
          signedBy: get('signed-by'),
          trusted: get('trusted') === 'yes',
          file
        });
      });
  }
  return out;
}
const foreign = (s: Source): boolean =>
  !/(archive|security|ports)\.ubuntu\.com|\/ubuntu\/?$/.test(s.url) || /docker|ppa\./.test(s.url);

/** A package some configured archive has: Ubuntu's own index, a vendor's, or asked from Launchpad, which knows them all. */
async function archive(p: Proc, raw: string): Promise<Archive | null> {
  const name = raw.replace(/:(amd64|any|all)$/, '');
  const { host } = p;
  const list = await sources(host).catch(() => []);
  for (const { host: where, packages } of VENDORS) {
    const from = list.find((s) => where.test(s.url));
    // The images with CUDA come with NVIDIA's archive already set up.
    const built =
      where.test('nvidia-image') &&
      !!host.machine?.gpuCount &&
      /cuda/i.test(host.machine.vm?.os ?? host.machine.image ?? '');
    if ((!from && !built) || !Object.hasOwn(packages, name)) continue;
    const [version, kb, about, needs] = packages[name];
    return {
      version,
      kb,
      deb: Math.round(kb * 0.42),
      about,
      needs: needs?.split(' ') ?? [],
      origin: from?.url ?? 'https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2404/x86_64'
    };
  }
  const all = await ubuntu();
  const known = all.get(name);
  if (known) return known;
  const own = APT[name];
  if (own) return { ...own, needs: own.needs ?? [], deb: Math.round(own.kb * 0.28), section: 'universe' };
  if (!/^[a-z0-9][a-z0-9+.-]+$/.test(name)) return null;
  try {
    const series = `https://api.launchpad.net/1.0/ubuntu/${codename(host)}/amd64`;
    const response = await p.race(
      request(host, {
        url: `https://api.launchpad.net/1.0/ubuntu/+archive/primary?ws.op=getPublishedBinaries&binary_name=${name}&exact_match=true&status=Published&distro_arch_series=${series}`,
        headers: { accept: 'application/json' }
      })
    );
    if (response.status !== 200) return null;
    const [entry] = (
      JSON.parse(response.body) as {
        entries: {
          source_package_name: string;
          binary_package_version?: string;
          source_package_version: string;
        }[];
      }
    ).entries;
    if (!entry) return null;
    const kb = 120 + (hash(name) % 4000);
    return {
      version: entry.binary_package_version ?? entry.source_package_version,
      kb,
      deb: Math.round(kb * 0.28),
      about: `package from ${entry.source_package_name}`,
      needs: [],
      section: 'universe'
    };
  } catch {
    p.job.check();
    return null;
  }
}

/** Names that stand for another package. */
const VIRTUAL: Record<string, string> = {
  'libgl1-mesa-glx': 'libgl1',
  dnsutils: 'bind9-dnsutils',
  'pkg-config': 'pkg-config',
  netcat: 'netcat-openbsd',
  'libncurses5-dev': 'libncurses-dev',
  'libncursesw5-dev': 'libncurses-dev',
  'libtcmalloc-minimal4': 'libtcmalloc-minimal4t64',
  'libglib2.0-0': 'libglib2.0-0t64',
  libaio1: 'libaio1t64'
};
/** Gone from this release, with what took their place. */
const GONE: Record<string, string> = {
  netcat:
    'is a virtual package provided by:\n  netcat-openbsd 1.226-1ubuntu2\n  netcat-traditional 1.10-48\nYou should explicitly select one to install.'
};

async function installed(p: Proc, name: string): Promise<string | null> {
  const { host } = p;
  if (host.record.packages[name]) return host.record.packages[name];
  if (host.hasPackage(name)) return ((await ubuntu()).get(name) ?? APT[name])?.version ?? '1.0-1';
  if (host.kind !== 'owned') return null;
  const entry = (await ubuntu()).get(name);
  return entry?.base ? entry.version : null;
}
const online = async (): Promise<boolean> => {
  const { lookupDns } = await import('../host/network');
  return (await lookupDns('archive.ubuntu.com', 'A')) !== null;
};
const size = (kb: number): string =>
  kb >= 100_000
    ? `${Math.round(kb / 1000).toLocaleString('en-US')} MB`
    : kb >= 10_000
      ? `${(kb / 1000).toFixed(1)} MB`
      : kb >= 1000
        ? `${kb.toLocaleString('en-US')} kB`
        : `${kb} kB`;

export const apt: Program = async (p) => {
  if (p.host.kind === 'phone') return (await import('./termux/apt')).termuxApt(p);
  const { opts, all, rest } = options(
    p,
    'yqfmuVsdt:o:c:abhv',
    {
      yes: 'y',
      'assume-yes': 'y',
      'assume-no': 'no',
      quiet: 'q',
      'no-install-recommends': 'x',
      'install-recommends': 'x',
      'no-install-suggests': 'x',
      'install-suggests': 'x',
      'no-upgrade': 'noup',
      'fix-missing': 'm',
      'fix-broken': 'f',
      installed: 'installed',
      upgradable: 'upgradable',
      upgradeable: 'upgradable',
      'only-upgrade': 'only',
      reinstall: 'reinstall',
      purge: 'purge',
      'allow-unauthenticated': 'allow',
      'allow-downgrades': 'x',
      'allow-change-held-packages': 'held',
      'allow-releaseinfo-change': 'x',
      'allow-insecure-repositories': 'x',
      'allow-remove-essential': 'x',
      'force-yes': 'y',
      'target-release:': 't',
      'default-release:': 't',
      'option:': 'o',
      'config-file:': 'c',
      version: 'v',
      simulate: 's',
      'just-print': 's',
      'dry-run': 's',
      'download-only': 'd',
      'no-download': 'x',
      'show-progress': 'x',
      'with-new-pkgs': 'x',
      'without-new-pkgs': 'x',
      'verbose-versions': 'V',
      autoremove: 'ar',
      'auto-remove': 'ar',
      'all-versions': 'a',
      'names-only': 'names',
      'print-uris': 's',
      'error-on:': 'x',
      'no-cache': 'x',
      'no-pager': 'x',
      update: 'update',
      list: 'x',
      generate: 'x'
    },
    {
      status: 100,
      args: p.args.flatMap((a) => (/^-q=\d$/.test(a) ? Array<string>(Number(a[3])).fill('-q') : [a]))
    }
  );
  const { host } = p;
  const [verb, ...names] = rest;
  const quiet = (all.q ?? []).length;
  if (quiet > 1) opts.y = true;
  if (opts.v) return p.line('apt 2.8.3 (amd64)');
  if (p.name === 'apt' && !p.isTty)
    p.err('\nWARNING: apt does not have a stable CLI interface. Use with caution in scripts.\n\n');
  const say = (text: string): void => void (quiet > 1 || p.out(text));
  const needRoot = (): void => {
    if (isRoot(p)) return;
    throw new Fatal(
      verb === 'update'
        ? 'Reading package lists... Done\nE: Could not open lock file /var/lib/apt/lists/lock - open (13: Permission denied)\nE: Unable to lock directory /var/lib/apt/lists/\nW: Problem unlinking the file /var/cache/apt/pkgcache.bin - RemoveCaches (13: Permission denied)\nW: Problem unlinking the file /var/cache/apt/srcpkgcache.bin - RemoveCaches (13: Permission denied)'
        : 'E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?',
      100,
      false
    );
  };
  const reading = (): void => {
    say(
      `Reading package lists...${quiet ? '\n' : ' Done\n'}Building dependency tree...${quiet ? '\n' : ' Done\n'}Reading state information...${quiet ? '\n' : ' Done\n'}`
    );
  };
  const fresh = host.record.aptUpdated || host.kind === 'owned' || host.kind === 'notebook';
  const suite = codename(host);
  const none = '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.\n';
  const wrapped = (list: string[]): string =>
    [...list]
      .sort()
      .join(' ')
      .replace(new RegExp(`(.{1,${Math.max(20, Math.min(78, p.cols - 4))}})( |$)`, 'g'), '  $1\n');
  const sure = async (): Promise<void> => {
    if (opts.y) return;
    if (opts.no) throw new Fatal('Do you want to continue? [Y/n] N\nAbort.', 1, false);
    const answer = await p.ask('Do you want to continue? [Y/n] ');
    if (answer === null || (answer.trim() && !/^y/i.test(answer.trim()))) throw new Fatal('Abort.', 1, false);
  };

  switch (verb) {
    case 'update': {
      needRoot();
      const list = await sources(host);
      const own = [
        `http://archive.ubuntu.com/ubuntu ${suite}`,
        `http://archive.ubuntu.com/ubuntu ${suite}-updates`,
        `http://archive.ubuntu.com/ubuntu ${suite}-backports`,
        `http://security.ubuntu.com/ubuntu ${suite}-security`
      ];
      const theirs = list.filter(foreign);
      if (!(await p.race(online()))) {
        const bad = (s: string): string => /\/\/([^/]+)/.exec(s)?.[1] ?? '';
        say(
          `${own.map((s, i) => `Err:${i + 1} ${s} InRelease\n  Temporary failure resolving '${bad(s)}'`).join('\n')}\nReading package lists...${quiet ? '' : ' Done'}\n`
        );
        p.err(
          `${own.map((s) => `W: Failed to fetch ${s.replace(' ', '/dists/')}/InRelease  Temporary failure resolving '${bad(s)}'`).join('\n')}\nW: Some index files failed to download. They have been ignored, or old ones used instead.\n`
        );
        return 0;
      }
      const again = host.record.aptUpdated;
      const began = performance.now();
      const problems: string[] = [];
      let failed = 0;
      let n = 1;
      let kb = 0;
      const get = async (text: string, amount: number): Promise<void> => {
        if (p.isTty && !quiet)
          p.out(
            `\r\x1b[K${Math.min(99, n * 9)}% [${n} ${text.split(' ')[0]} ${Math.round(amount / 3)} kB/${amount} kB]`
          );
        await p.sleep(Math.min(700, 40 + ((amount * 1000) / lineSpeed(p)) * 1000));
        say(`${p.isTty && !quiet ? '\r\x1b[K' : ''}Get:${n++} ${text} [${size(amount)}]\n`);
        kb += amount;
      };
      for (const [i, s] of own.entries()) {
        if (again) {
          await p.sleep(60);
          say(`Hit:${n++} ${s} InRelease\n`);
        } else if (!i && host.kind === 'owned') say(`Hit:${n++} ${s} InRelease\n`);
        else await get(`${s} InRelease`, i ? 126 : 256);
      }
      for (const s of theirs) {
        const at = s.suites[0]?.endsWith('/')
          ? `${s.url.replace(/\/$/, '')}/${s.suites[0] === '/' ? '' : s.suites[0]}`
          : `${s.url.replace(/\/$/, '')} ${s.suites[0]}`;
        const vendor = VENDORS.find((v) => v.host.test(s.url));
        const { lookupDns } = await import('../host/network');
        const name = /\/\/([^/]+)/.exec(s.url)?.[1] ?? '';
        const found = vendor ?? (await p.race(lookupDns(name, 'A')).catch(() => null))?.answers.length;
        if (!found) {
          say(`Err:${n++} ${at} InRelease\n  Could not resolve '${name}'\n`);
          problems.push(
            `W: Failed to fetch ${at.replace(' ', '/dists/')}/InRelease  Could not resolve '${name}'`
          );
          continue;
        }
        const key = s.signedBy?.startsWith('/') ? await host.fs.stat(s.signedBy) : null;
        const trusted =
          s.trusted ||
          (s.signedBy
            ? !!key?.size
            : (await host.fs.list('/etc/apt/trusted.gpg.d').catch(() => [])).length > 0);
        if (!trusted) {
          const id = (hash(`key:${name}`) >>> 0).toString(16).toUpperCase().padStart(8, '0').repeat(2);
          say(
            `Get:${n++} ${at} InRelease [48.8 kB]\nErr:${n - 1} ${at} InRelease\n  The following signatures couldn't be verified because the public key is not available: NO_PUBKEY ${id}\n`
          );
          problems.push(
            `W: GPG error: ${at} InRelease: The following signatures couldn't be verified because the public key is not available: NO_PUBKEY ${id}\nE: The repository '${at} InRelease' is not signed.\nN: Updating from such a repository can't be done securely, and is therefore disabled by default.\nN: See apt-secure(8) manpage for repository creation and user configuration details.`
          );
          failed = 100;
          continue;
        }
        if (again && host.record.kernel?.[`apt:${s.url}`]) say(`Hit:${n++} ${at} InRelease\n`);
        else {
          await get(`${at} InRelease`, 49);
          await get(
            `${at}${s.components.length ? `/${s.components[0]}` : ''} amd64 Packages`,
            24 + (hash(s.url) % 90)
          );
        }
      }
      if (!again)
        for (const [s, amount] of [
          [`${own[1]}/main amd64 Packages`, 1808],
          [`${own[1]}/universe amd64 Packages`, 1958],
          [`${own[3]}/main amd64 Packages`, 1754],
          [`${own[3]}/universe amd64 Packages`, 1210],
          ...(host.kind === 'owned'
            ? []
            : [
                [`${own[0]}/universe amd64 Packages`, 19_300],
                [`${own[0]}/main amd64 Packages`, 1808]
              ])
        ] as [string, number][])
          await get(s, amount);
      const seconds = Math.max(1, Math.round((performance.now() - began) / 1000));
      if (kb)
        say(
          `Fetched ${size(kb)} in ${seconds}s (${Math.round(kb / seconds).toLocaleString('en-US')} kB/s)\n`
        );
      host.update((r) => {
        r.aptUpdated = true;
      });
      say(`Reading package lists...${quiet ? '' : ' Done'}\n`);
      if (p.name === 'apt')
        say(
          'Building dependency tree... Done\nReading state information... Done\nAll packages are up to date.\n'
        );
      if (problems.length) p.err(`${problems.join('\n')}\n`);
      return failed;
    }
    case 'upgrade':
    case 'dist-upgrade':
    case 'full-upgrade':
      needRoot();
      reading();
      say(`Calculating upgrade...${quiet ? '' : ' Done'}\n${none}`);
      return 0;
    case 'check':
      reading();
      return 0;
    case 'build-dep':
      needRoot();
      reading();
      p.err("E: You must put some 'deb-src' URIs in your sources.list\n");
      return 100;
    case 'download':
    case 'source':
    case 'install':
    case 'reinstall': {
      if (verb !== 'download' && verb !== 'source') needRoot();
      reading();
      const wanted: string[] = [];
      const files = new Map<string, Archive>();
      const problems: string[] = [];
      for (const raw of names) {
        if (raw.endsWith('.deb')) {
          if (!raw.includes('/')) {
            problems.push(`E: Unable to locate package ${raw}`);
            continue;
          }
          const deb = await readDeb(p, raw);
          if (typeof deb === 'string') throw new Fatal(deb, 100, false);
          say(`Note, selecting '${deb.name}' instead of '${raw}'\n`);
          files.set(deb.name, deb.entry);
          wanted.push(deb.name);
          continue;
        }
        if (raw.startsWith('.') || raw.startsWith('/'))
          throw new Fatal(`E: Unsupported file ${raw} given on commandline`, 100, false);
        let name = raw
          .split('=')[0]
          .split('/')[0]
          .replace(/:(amd64|any)$/, '');
        if (/[+-]$/.test(name) && !/\+\+$/.test(name)) name = name.slice(0, -1);
        const version = raw.includes('=') ? raw.slice(raw.indexOf('=') + 1) : null;
        if (GONE[name]) {
          p.line(`Package ${name} ${GONE[name]}`);
          problems.push(`E: Package '${name}' has no installation candidate`);
          continue;
        }
        const other = VIRTUAL[name];
        if (other && other !== name) {
          if (await installed(p, name)) {
            say(`${name} is already the newest version (${await installed(p, name)}).\n`);
            continue;
          }
          say(`Note, selecting '${other}' instead of '${name}'\n`);
          name = other;
        }
        const have = await installed(p, name);
        if (have && !opts.reinstall && verb !== 'reinstall') {
          say(`${name} is already the newest version (${have}).\n`);
          host.update((r) => void (r.manual = [...new Set([...(r.manual ?? []), name])]));
          continue;
        }
        const entry = fresh || files.has(name) ? await archive(p, name) : null;
        if (!entry)
          problems.push(
            `E: Unable to locate package ${name}${/[.+]/.test(name) ? `\nE: Couldn't find any package by glob '${name}'${/\./.test(name) ? `\nE: Couldn't find any package by regex '${name}'` : ''}` : ''}`
          );
        else if (version && !/\*/.test(version) && version !== entry.version)
          problems.push(`E: Version '${version}' for '${name}' was not found`);
        else wanted.push(name);
      }
      if (problems.length) throw new Fatal(problems.join('\n'), 100, false);
      const held = (host.record.kernel?.['apt:held'] ?? '').split(' ');
      if (wanted.some((n) => held.includes(n)) && !opts.held && opts.y)
        throw new Fatal(
          'E: Held packages were changed and -y was used without --allow-change-held-packages.',
          100,
          false
        );
      const packages = new Map<string, Archive>();
      const visit = async (name: string, depth: number): Promise<void> => {
        if (packages.has(name)) return;
        const entry = files.get(name) ?? (await archive(p, name));
        if (!entry) return;
        // Dependencies first, the way dpkg unpacks them.
        for (const need of entry.needs)
          if (depth < 12 && !packages.has(need) && !(await installed(p, need)) && !wanted.includes(need))
            await visit(need, depth + 1);
        packages.set(name, entry);
      };
      for (const name of wanted) await visit(name, 0);
      if (!packages.size) {
        say(none);
        return 0;
      }
      const extra = [...packages.keys()].filter((n) => !wanted.includes(n));
      if (extra.length) say(`The following additional packages will be installed:\n${wrapped(extra)}`);
      say(`The following NEW packages will be installed:\n${wrapped([...packages.keys()])}`);
      const kb = [...packages.values()].reduce((sum, e) => sum + e.kb, 0);
      const download = [...packages.values()].reduce((sum, e) => sum + e.deb, 0);
      say(
        `0 upgraded, ${packages.size} newly installed, 0 to remove and 0 not upgraded.\nNeed to get ${size(download)} of archives.\nAfter this operation, ${size(kb)} of additional disk space will be used.\n`
      );
      if (opts.s) {
        for (const [name, e] of packages)
          p.line(`Inst ${name} (${e.version} Ubuntu:24.04/noble-updates [amd64])`);
        for (const [name, e] of packages)
          p.line(`Conf ${name} (${e.version} Ubuntu:24.04/noble-updates [amd64])`);
        return 0;
      }
      if (extra.length) await sure();
      if (!(await p.race(online())))
        throw new Fatal(
          `E: Failed to fetch http://archive.ubuntu.com/ubuntu/pool/main/  Temporary failure resolving 'archive.ubuntu.com'\nE: Unable to fetch some archives, maybe run apt-get update or try with --fix-missing?`,
          100,
          false
        );
      const began = performance.now();
      let i = 0;
      let owed = 0;
      const wait = async (ms: number): Promise<void> => {
        // Many small packages go by in one breath.
        owed += ms;
        if (owed < 30) return;
        await p.sleep(owed);
        owed = 0;
      };
      for (const [name, entry] of packages) {
        if (files.has(name)) continue;
        await wait(3 + Math.min(4000, ((entry.deb * 1000) / lineSpeed(p)) * 1000));
        say(
          `Get:${++i} ${entry.origin ? `${entry.origin} ${suite}` : `http://archive.ubuntu.com/ubuntu ${suite}${/ubuntu\d.*\.\d|24\.04/.test(entry.version) ? '-updates' : ''}/${entry.section ?? 'main'}`} amd64 ${name} amd64 ${entry.version} [${size(entry.deb)}]\n`
        );
      }
      const seconds = Math.max(1, Math.round((performance.now() - began) / 1000));
      if (i)
        say(
          `Fetched ${size(download)} in ${seconds}s (${Math.round(download / seconds).toLocaleString('en-US')} kB/s)\n`
        );
      if (host.kind !== 'owned')
        p.err('debconf: delaying package configuration, since apt-utils is not installed\n');
      if (opts.d || verb === 'download' || verb === 'source')
        return p.line('Download complete and in download only mode');
      const progress = (done: number): void => {
        if (!p.isTty || quiet) return;
        const width = Math.max(10, p.cols - 20);
        p.out(
          `\x1b[42;30mProgress: [${String(Math.round(done * 100)).padStart(3)}%]\x1b[0m [${'#'.repeat(Math.round(done * width)).padEnd(width, '.')}]\r`
        );
      };
      const steps = packages.size * 2;
      let step = 0;
      const count = (host.kind === 'owned' ? 92_000 : 14_000) + (hash(host.key) % 9000);
      const erase = p.isTty && !quiet ? '\x1b[K' : '';
      const log = [`\nStart-Date: ${stamp(host, '%Y-%m-%d  %H:%M:%S')}`, `Commandline: ${p.argv.join(' ')}`];
      for (const [name, entry] of packages) {
        const arch = /^(python3-|cmake-data|git-man|.*-common$|tzdata)/.test(name) ? 'all' : 'amd64';
        p.line(
          `${erase}Selecting previously unselected package ${name}.${step ? '' : `\n(Reading database ... ${count} files and directories currently installed.)`}\nPreparing to unpack .../${name}_${entry.version.replace(/:/, '%3a')}_${arch}.deb ...\nUnpacking ${name} (${entry.version}) ...`
        );
        progress(++step / steps);
        await wait(4 + Math.min(2500, entry.kb / 90));
      }
      for (const [name, entry] of packages) {
        p.line(`${erase}Setting up ${name} (${entry.version}) ...`);
        for (const line of afterwards(host, name)) p.line(line);
        progress(++step / steps);
        await wait(4 + Math.min(1500, entry.kb / 200));
      }
      const still = host.kind === 'owned' && !host.personal ? cannotStart(wanted) : [];
      if (erase) p.out(erase);
      p.line(
        'Processing triggers for man-db (2.12.0-4build2) ...\nProcessing triggers for libc-bin (2.39-0ubuntu8.6) ...'
      );
      host.addPackages(Object.fromEntries([...packages].map(([name, entry]) => [name, entry.version])));
      host.update((r) => {
        r.manual = [...new Set([...(r.manual ?? []), ...wanted])];
      });
      if (host.kind === 'owned') {
        await host.fs
          .append(
            '/var/log/apt/history.log',
            `${log.join('\n')}\nInstall: ${[...packages].map(([n, e]) => `${n}:amd64 (${e.version}${extra.includes(n) ? ', automatic' : ''})`).join(', ')}\nEnd-Date: ${stamp(host, '%Y-%m-%d  %H:%M:%S')}\n`
          )
          .catch(() => undefined);
        await host.fs
          .append(
            '/var/log/dpkg.log',
            [...packages]
              .map(
                ([n, e]) => `${stamp(host, '%Y-%m-%d %H:%M:%S')} status installed ${n}:amd64 ${e.version}\n`
              )
              .join('')
          )
          .catch(() => undefined);
        if (quiet < 2 && p.env.NEEDRESTART_SUSPEND === undefined)
          p.line(
            '\nRunning kernel seems to be up-to-date.\n\nNo services need to be restarted.\n\nNo containers need to be restarted.\n\nNo user sessions are running outdated binaries.\n\nNo VM guests are running outdated hypervisor (qemu) binaries on this host.'
          );
        if (still.length)
          p.err(
            `[mirrorworld] Installed, but this machine is a simulation and cannot start ${still.length > 1 ? 'these programs' : 'this program'}: ${still.slice(0, 12).join(' ')}${still.length > 12 ? ` and ${still.length - 12} more` : ''}\n`
          );
      }
      return 0;
    }
    case 'remove':
    case 'purge': {
      needRoot();
      reading();
      const every = [...Object.keys(host.record.packages)];
      const gone: string[] = [];
      for (const name of names) {
        if (/[*?^]/.test(name))
          gone.push(
            ...every.filter((n) =>
              new RegExp(`^${name.replace(/^\^/, '').replace(/\./g, '\\.').replace(/\*/g, '.*')}`).test(n)
            )
          );
        else if (await installed(p, name)) gone.push(name);
        else say(`Package '${name}' is not installed, so not removed\n`);
      }
      if (!gone.length) {
        say(none);
        return 0;
      }
      const base = gone.filter((n) => !(n in host.record.packages));
      if (
        base.some((n) =>
          /^(apt|bash|coreutils|dpkg|libc6|util-linux|init|systemd|sudo|login|base-files|e2fsprogs)$/.test(n)
        )
      )
        throw new Fatal(
          `E: Removing essential system-critical packages is not permitted. This might break the system.`,
          100,
          false
        );
      say(
        `The following packages will be REMOVED:\n${wrapped(gone.map((n) => `${n}${verb === 'purge' || opts.purge ? '*' : ''}`))}0 upgraded, 0 newly installed, ${gone.length} to remove and 0 not upgraded.\n`
      );
      await sure();
      for (const name of gone) {
        await p.sleep(120);
        p.line(`Removing ${name} (${await installed(p, name)}) ...`);
      }
      host.update((r) => {
        for (const name of gone) delete r.packages[name];
      });
      return 0;
    }
    case 'autoremove':
    case 'autopurge':
    case 'autoclean':
    case 'clean':
      needRoot();
      if (verb === 'clean') return 0;
      reading();
      if (verb !== 'autoclean') say(none);
      return 0;
    case 'list':
    case 'list-installed': {
      p.err('Listing...\n');
      if (opts.upgradable) return 0;
      const list = await ubuntu();
      const have = new Set([
        ...(host.kind === 'phone' ? [] : PREINSTALLED[host.kind as 'pod']),
        ...Object.keys(host.record.packages),
        ...(host.kind === 'owned' ? [...list].filter(([, e]) => e.base).map(([n]) => n) : [])
      ]);
      const like = names.map((n) => new RegExp(`^${n.replace(/[.+]/g, '\\$&').replace(/\*/g, '.*')}$`));
      for (const name of [
        ...new Set([
          ...(opts.installed || verb === 'list-installed' ? [] : [...list.keys(), ...Object.keys(APT)]),
          ...have
        ])
      ].sort())
        if (
          (!like.length || like.some((l) => l.test(name))) &&
          (have.has(name) || !(opts.installed || verb === 'list-installed'))
        )
          p.line(
            `${p.isTty ? `\x1b[32m${name}\x1b[0m` : name}/${suite}-updates${have.has(name) ? ',now' : ''} ${host.record.packages[name] ?? list.get(name)?.version ?? APT[name]?.version ?? '1.0-1'} amd64${have.has(name) ? ` [installed${host.record.packages[name] && !host.record.manual?.includes(name) ? ',automatic' : ''}]` : ''}`
          );
      return 0;
    }
    case 'search': {
      const words = names.map((n) => n.toLowerCase());
      if (!words.length) throw new Fatal('E: You must give at least one search pattern', 100, false);
      if (p.name !== 'apt-cache') p.out('Sorting... Done\nFull Text Search... Done\n');
      const list = new Map<string, { version: string; about: string }>([
        ...Object.entries(APT),
        ...(await ubuntu())
      ]);
      for (const [name, entry] of [...list].sort(([a], [b]) => (a < b ? -1 : 1)))
        if (entry.about && words.every((w) => `${name} ${entry.about}`.toLowerCase().includes(w)))
          p.out(
            p.name === 'apt-cache'
              ? `${name} - ${entry.about}\n`
              : `${p.isTty ? `\x1b[32m${name}\x1b[0m` : name}/${suite}-updates ${entry.version} amd64${(await installed(p, name)) ? ' [installed]' : ''}\n  ${entry.about}\n\n`
          );
      return 0;
    }
    case 'show':
    case 'policy':
    case 'madison':
    case 'depends':
    case 'rdepends': {
      for (const name of names) {
        const entry = fresh ? await archive(p, name) : null;
        if (!entry) {
          if (verb === 'policy') {
            p.err(`N: Unable to locate package ${name}\n`);
            continue;
          }
          throw new Fatal(
            verb === 'show'
              ? `N: Unable to locate package ${name}\nE: No packages found`
              : `N: Unable to locate package ${name}`,
            100,
            false
          );
        }
        const from = entry.origin
          ? `${entry.origin} ${suite}/stable`
          : `http://archive.ubuntu.com/ubuntu ${suite}-updates/${entry.section ?? 'main'}`;
        const have = await installed(p, name);
        if (verb === 'policy')
          p.line(
            `${name}:\n  Installed: ${have ?? '(none)'}\n  Candidate: ${entry.version}\n  Version table:\n ${have ? '***' : '   '} ${entry.version} 500\n        500 ${from} amd64 Packages${have ? '\n        100 /var/lib/dpkg/status' : ''}`
          );
        else if (verb === 'madison')
          p.line(`${name.padStart(10)} | ${entry.version} | ${from} amd64 Packages`);
        else if (verb === 'depends')
          p.line(`${name}\n${entry.needs.map((d) => `  Depends: ${d}`).join('\n')}`);
        else if (verb === 'show')
          p.line(
            `Package: ${name}\nVersion: ${entry.version}\nPriority: optional\nSection: ${entry.section === 'universe' ? 'universe/' : ''}utils\nInstalled-Size: ${size(entry.kb)}\n${entry.needs.length ? `Depends: ${entry.needs.join(', ')}\n` : ''}Download-Size: ${size(entry.deb)}\nAPT-Sources: ${from} amd64 Packages\nDescription: ${entry.about}\n`
          );
      }
      return 0;
    }
    case 'edit-sources':
      return p.exec([p.env.EDITOR || 'nano', '/etc/apt/sources.list']);
    case undefined:
      return p.line(
        'apt 2.8.3 (amd64)\nUsage: apt [options] command\n\napt is a commandline package manager and provides commands for\nsearching and managing as well as querying information about packages.\nIt provides the same functionality as the specialized APT tools,\nlike apt-get and apt-cache, but enables options more suitable for\ninteractive use by default.\n\nMost used commands:\n  list - list packages based on package names\n  search - search in package descriptions\n  show - show package details\n  install - install packages\n  reinstall - reinstall packages\n  remove - remove packages\n  autoremove - automatically remove all unused packages\n  update - update list of available packages\n  upgrade - upgrade the system by installing/upgrading packages\n  full-upgrade - upgrade the system by removing/installing/upgrading packages\n  edit-sources - edit the source information file'
      );
    default:
      throw new Fatal(`E: Invalid operation ${verb}`, 100, false);
  }
};

/** What the scripts of a package say when it is set up. */
function afterwards(host: Host, name: string): string[] {
  if (host.kind !== 'owned') return [];
  const link = (unit: string, target = 'multi-user.target'): string =>
    `Created symlink /etc/systemd/system/${target}.wants/${unit} → /usr/lib/systemd/system/${unit}.`;
  const lines: Record<string, string[]> = {
    'docker.io': [link('docker.service'), link('docker.socket', 'sockets.target')],
    'docker-ce': [link('docker.service'), link('docker.socket', 'sockets.target')],
    containerd: [link('containerd.service')],
    'containerd.io': [link('containerd.service')],
    nginx: [link('nginx.service')],
    'redis-server': [link('redis-server.service')],
    fail2ban: [link('fail2ban.service')],
    at: [link('atd.service')],
    irqbalance: [link('irqbalance.service')],
    'build-essential': [],
    'python3-pip': []
  };
  return lines[name] ?? [];
}

/** Name and version of a .deb file: an ar archive whose first member after debian-binary is control.tar. */
async function readDeb(p: Proc, file: string): Promise<{ name: string; entry: Archive } | string> {
  const data = await p.fs.read(p.path(file)).catch(() => null);
  if (!data) return `E: Unsupported file ${file} given on commandline`;
  const head = new TextDecoder('latin1').decode(data.subarray(0, 8));
  if (head !== '!<arch>\n')
    return `E: Invalid archive signature\nE: Internal error, could not locate member control.tar{.zst,.lz4,.gz,.xz,.bz2,.lzma,}\nE: Could not read meta data from ${p.path(file)}\nE: The package lists or status file could not be parsed or opened.`;
  let control = '';
  for (let at = 8; at + 60 <= data.length;) {
    const field = new TextDecoder('latin1').decode(data.subarray(at, at + 60));
    const name = field.slice(0, 16).trim().replace(/\/$/, '');
    const length = Number(field.slice(48, 58));
    const body = data.subarray(at + 60, at + 60 + length);
    if (name === 'control.tar.gz' && typeof DecompressionStream !== 'undefined') {
      const plain = await new Response(
        new Blob([body.slice()]).stream().pipeThrough(new DecompressionStream('gzip'))
      ).text();
      control = /Package: [\s\S]*?\n\0|Package: [\s\S]*?(?=\0)/.exec(plain)?.[0] ?? '';
    } else if (name === 'control.tar')
      control = /Package: [\s\S]*?(?=\0)/.exec(new TextDecoder().decode(body))?.[0] ?? '';
    at += 60 + length + (length % 2);
  }
  const get = (key: string): string | undefined => new RegExp(`^${key}: (.*)$`, 'm').exec(control)?.[1];
  // Newer packages compress with xz or zstd; their name says the same.
  const [byName, version] = (file.split('/').pop() as string).replace(/\.deb$/, '').split('_');
  const stat = await p.statOf(file);
  return {
    name: get('Package') ?? byName,
    entry: {
      version: get('Version') ?? version?.replace('%3a', ':') ?? '1.0',
      kb: Number(get('Installed-Size') ?? Math.round(stat.size / 300)),
      deb: Math.round(stat.size / 1000),
      about: get('Description') ?? '',
      needs: [],
      origin: 'local'
    }
  };
}

export const dpkg: Program = async (p) => {
  if (p.host.kind === 'phone') return (await import('./termux/apt')).termuxDpkg(p);
  const { opts, all, rest } = options(
    p,
    'lsiLSrPpECDcfxbIa',
    {
      list: 'l',
      status: 's',
      install: 'i',
      listfiles: 'L',
      search: 'S',
      remove: 'r',
      purge: 'P',
      configure: 'configure',
      unpack: 'i',
      'print-avail': 'p',
      'print-architecture': 'arch',
      'print-foreign-architectures': 'foreign',
      'add-architecture': 'add',
      'get-selections': 'sel',
      'set-selections': 'set',
      'compare-versions': 'compare',
      'force-all': 'x',
      'force-confdef': 'x',
      'force-confold': 'x',
      'force-confnew': 'x',
      'force-depends': 'x',
      'force-overwrite': 'x',
      'force-remove-reinstreq': 'x',
      'force-yes': 'x',
      pending: 'a',
      audit: 'audit',
      verify: 'x',
      version: 'V',
      contents: 'c',
      info: 'I'
    },
    { status: 2 }
  );
  void all;
  const { host } = p;
  const list = await ubuntu();
  const have = [
    ...new Set([
      ...PREINSTALLED[host.kind as 'pod'],
      ...Object.keys(host.record.packages),
      ...(host.kind === 'owned' ? [...list].filter(([, e]) => e.base).map(([n]) => n) : [])
    ])
  ].sort();
  const version = (name: string): string =>
    host.record.packages[name] ?? list.get(name)?.version ?? APT[name]?.version ?? '1.0-1';
  const about = (name: string): string => list.get(name)?.about || APT[name]?.about || '';
  if (opts.V)
    return p.line(
      "Debian 'dpkg' package management program version 1.22.6 (amd64).\nThis is free software; see the GNU General Public License version 2 or\nlater for copying conditions. There is NO warranty."
    );
  if (opts.arch) return p.line('amd64');
  if (opts.foreign)
    return p.out(host.record.kernel?.['dpkg:foreign'] ?? (host.kind === 'owned' ? 'i386\n' : ''));
  if (opts.add) {
    if (p.uid) throw new Fatal('error: requested operation requires superuser privilege', 2);
    host.update((r) => void (r.kernel = { ...r.kernel, 'dpkg:foreign': `${rest[0]}\n` }));
    return 0;
  }
  if (opts.compare) {
    const [a, op, b] = rest;
    const c = compareVersions(a, b);
    const fits = {
      lt: c < 0,
      le: c <= 0,
      eq: c === 0,
      ne: c !== 0,
      ge: c >= 0,
      gt: c > 0,
      '<<': c < 0,
      '<=': c <= 0,
      '=': c === 0,
      '>=': c >= 0,
      '>>': c > 0
    }[op];
    if (fits === undefined) throw new Fatal(`error: --compare-versions bad relation`, 2);
    return fits ? 0 : 1;
  }
  if (opts.sel) {
    const held = (host.record.kernel?.['apt:held'] ?? '').split(' ');
    for (const name of have) p.line(`${name.padEnd(47)} ${held.includes(name) ? 'hold' : 'install'}`);
    return 0;
  }
  if (opts.l) {
    const like = rest.map((n) => new RegExp(`^${n.replace(/[.+]/g, '\\$&').replace(/\*/g, '.*')}$`));
    const shown = have.filter((n) => !like.length || like.some((l) => l.test(n)));
    if (!shown.length && rest.length) {
      p.err(rest.map((n) => `dpkg-query: no packages found matching ${n}\n`).join(''));
      return 1;
    }
    const width = Math.max(14, ...shown.map((n) => n.length));
    const long = Math.max(20, ...shown.map((n) => version(n).length));
    p.line(
      `Desired=Unknown/Install/Remove/Purge/Hold\n| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend\n|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)\n||/ ${'Name'.padEnd(width)} ${'Version'.padEnd(long)} Architecture Description\n+++-${'='.repeat(width)}-${'='.repeat(long)}-${'='.repeat(12)}-${'='.repeat(41)}`
    );
    for (const name of shown)
      p.line(`ii  ${name.padEnd(width)} ${version(name).padEnd(long)} amd64        ${about(name)}`);
    return 0;
  }
  if (opts.s || opts.p) {
    let status = 0;
    for (const name of rest) {
      if (!have.includes(name)) {
        p.err(
          `dpkg-query: package '${name}' is not installed and no information is available\nUse dpkg --info (= dpkg-deb --info) to examine archive files.\n`
        );
        status = 1;
        continue;
      }
      p.line(
        `Package: ${name}\nStatus: install ok installed\nPriority: optional\nSection: utils\nInstalled-Size: ${list.get(name)?.kb ?? 120}\nMaintainer: Ubuntu Developers <ubuntu-devel-discuss@lists.ubuntu.com>\nArchitecture: amd64\nVersion: ${version(name)}\nDescription: ${about(name)}\n`
      );
    }
    return status;
  }
  if (opts.L) {
    if (!have.includes(rest[0]))
      throw new Fatal(
        `dpkg-query: package '${rest[0]}' is not installed\nUse dpkg --contents (= dpkg-deb --contents) to list archive files contents.`,
        1,
        false
      );
    const { COMMAND_PACKAGE } = await import('../host/packages');
    p.line(`/.\n/usr\n/usr/bin`);
    const files = commandFiles(rest[0]);
    for (const file of files) p.line(file);
    for (const [command, name] of Object.entries(COMMAND_PACKAGE))
      if (name === rest[0] && !files.some((f) => f.endsWith(`/${command}`)))
        p.line((await p.shell.which(command)) ?? `/usr/bin/${command}`);
    return p.line(
      `/usr/share\n/usr/share/doc\n/usr/share/doc/${rest[0]}\n/usr/share/doc/${rest[0]}/copyright`
    );
  }
  if (opts.S) {
    const path = rest[0] ?? '';
    const name = path.split('/').pop() as string;
    const owner =
      packagesWith(name).find((one) => one.base || host.hasPackage(one.name))?.name ?? host.aptName(name);
    if (!owner || !(await p.fs.exists(p.path(path))))
      throw new Fatal(`dpkg-query: no path found matching pattern ${path}`, 1, false);
    return p.line(`${owner}: ${path}`);
  }
  if (p.uid && (opts.i || opts.r || opts.P || opts.configure))
    throw new Fatal('error: requested operation requires superuser privilege', 2);
  if (opts.configure) return 0;
  if (opts.audit) return 0;
  if (opts.i) {
    let status = 0;
    for (const file of rest) {
      const deb = (await p.fs.exists(p.path(file))) ? await readDeb(p, file) : 'cannot access archive';
      if (typeof deb === 'string') {
        const why =
          deb === 'cannot access archive'
            ? 'cannot access archive: No such file or directory'
            : `dpkg-deb: error: '${file}' is not a Debian format archive`;
        p.err(
          deb === 'cannot access archive'
            ? `dpkg: error: ${why.replace('archive:', `archive '${file}':`)}\n`
            : `${why}\ndpkg: error processing archive ${file} (--install):\n dpkg-deb --control subprocess returned error exit status 2\nErrors were encountered while processing:\n ${file}\n`
        );
        status = deb === 'cannot access archive' ? 2 : 1;
        continue;
      }
      p.line(
        `Selecting previously unselected package ${deb.name}.\n(Reading database ... ${92_000 + (hash(host.key) % 9000)} files and directories currently installed.)\nPreparing to unpack ${file} ...\nUnpacking ${deb.name} (${deb.entry.version}) ...`
      );
      await p.sleep(200);
      p.line(`Setting up ${deb.name} (${deb.entry.version}) ...`);
      host.update((r) => void (r.packages[deb.name] = deb.entry.version));
    }
    return status;
  }
  if (opts.r || opts.P) {
    for (const name of rest) {
      if (!(name in host.record.packages)) {
        p.err(`dpkg: warning: ignoring request to remove ${name} which isn't installed\n`);
        continue;
      }
      p.line(`Removing ${name} (${version(name)}) ...`);
      host.update((r) => void delete r.packages[name]);
    }
    return 0;
  }
  throw new Fatal(
    "error: need an action option\n\nType dpkg --help for help about installing and deinstalling packages [*];\nUse 'apt' or 'aptitude' for user-friendly package management;",
    2
  );
};
export const dpkgQuery: Program = async (p) => {
  const { opts, rest } = options(p, 'WlsLSf:', {
    show: 'W',
    'showformat:': 'f',
    list: 'l',
    status: 's',
    listfiles: 'L',
    search: 'S'
  });
  if (!opts.W) return p.exec(['dpkg', ...p.args]);
  const format = typeof opts.f === 'string' ? opts.f : '${binary:Package}\\t${Version}\\n';
  const list = await ubuntu();
  const every = [
    ...new Set([
      ...PREINSTALLED[p.host.kind as 'pod'],
      ...Object.keys(p.host.record.packages),
      ...[...list].filter(([, e]) => e.base && p.host.kind === 'owned').map(([n]) => n)
    ])
  ].sort();
  let status = 0;
  const names: string[] = [];
  for (const n of rest.length ? rest : every) {
    if (/\*/.test(n)) names.push(...every.filter((e) => new RegExp(`^${n.replace(/\*/g, '.*')}$`).test(e)));
    else if (rest.length && !(await installed(p, n))) {
      p.err(`dpkg-query: no packages found matching ${n}\n`);
      status = 1;
    } else names.push(n);
  }
  for (const n of names) {
    const v = (await installed(p, n)) ?? '';
    p.out(
      format
        .replace(
          /\$\{([^};]+)[^}]*\}/g,
          (_, key: string) =>
            ({
              Package: n,
              'binary:Package': n,
              Version: v,
              Architecture: 'amd64',
              Status: 'install ok installed',
              'db:Status-Abbrev': 'ii ',
              'db:Status-Status': 'installed',
              'Installed-Size': String(list.get(n)?.kb ?? 120),
              'binary:Summary': list.get(n)?.about ?? ''
            })[key] ?? ''
        )
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
    );
  }
  return status;
};

/** Debian's order of versions: epochs, then digits as numbers and '~' before everything. */
export function compareVersions(a = '', b = ''): number {
  const split = (v: string): [number, string] =>
    /^\d+:/.test(v) ? [Number.parseInt(v, 10), v.slice(v.indexOf(':') + 1)] : [0, v];
  const [ea, ra] = split(a);
  const [eb, rb] = split(b);
  if (ea !== eb) return ea - eb;
  const order = (c: string | undefined): number =>
    c === undefined ? 0 : c === '~' ? -1 : /[a-z]/i.test(c) ? c.charCodeAt(0) : c.charCodeAt(0) + 256;
  const [x, y] = [ra.match(/\d+|\D+/g) ?? [], rb.match(/\d+|\D+/g) ?? []];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [s = '', t = ''] = [x[i], y[i]];
    if (/^\d/.test(s) && /^\d/.test(t)) {
      if (Number(s) !== Number(t)) return Number(s) - Number(t);
      continue;
    }
    for (let k = 0; k < Math.max(s.length, t.length); k++) {
      const d = (/^\d/.test(s) ? 0 : order(s[k])) - (/^\d/.test(t) ? 0 : order(t[k]));
      if (d) return d;
    }
  }
  return 0;
}

export const aptMark: Program = async (p) => {
  const [verb, ...names] = p.args.filter((a) => !a.startsWith('-'));
  const held = new Set((p.host.record.kernel?.['apt:held'] ?? '').split(' ').filter(Boolean));
  if (verb === 'showhold') {
    for (const n of [...held].sort()) p.line(n);
    return 0;
  }
  if (verb === 'showmanual' || verb === 'showauto') {
    const manual = new Set(p.host.record.manual ?? []);
    for (const n of Object.keys(p.host.record.packages).sort())
      if (manual.has(n) === (verb === 'showmanual')) p.line(n);
    return 0;
  }
  if (!/^(hold|unhold|manual|auto)$/.test(verb ?? ''))
    throw new Fatal(`E: Invalid operation ${verb ?? ''}`, 100, false);
  if (p.uid)
    throw new Fatal(
      'E: Could not create temporary file for /var/lib/apt/extended_states - mkstemp (13: Permission denied)',
      100,
      false
    );
  for (const n of names) {
    if (!(await archive(p, n)) && !(await installed(p, n)))
      throw new Fatal(`E: Unable to locate package ${n}\nE: No packages found`, 100, false);
    if (verb === 'hold') {
      p.line(held.has(n) ? `${n} was already set on hold.` : `${n} set on hold.`);
      held.add(n);
    } else if (verb === 'unhold')
      p.line(held.delete(n) ? `Canceled hold on ${n}.` : `${n} was already not on hold.`);
    else p.line(`${n} set to ${verb === 'manual' ? 'manually' : 'automatically'} installed.`);
  }
  p.host.update((r) => void (r.kernel = { ...r.kernel, 'apt:held': [...held].join(' ') }));
  return 0;
};
export const aptConfig: Program = (p) => {
  if (p.args[0] === 'dump')
    return p.line(
      'APT "";\nAPT::Architecture "amd64";\nAPT::Install-Recommends "1";\nAPT::Install-Suggests "0";'
    );
};
export const aptKey: Program = async (p) => {
  p.err('Warning: apt-key is deprecated. Manage keyring files in trusted.gpg.d instead (see apt-key(8)).\n');
  const [verb, ...rest] = p.args;
  if (verb === 'list' || verb === 'finger') return 0;
  if (p.uid) throw new Fatal('E: This command can only be used by root.', 255, false);
  if (verb === 'add') {
    const data = rest[0] && rest[0] !== '-' ? await p.textOf(rest[0]) : await p.stdin.text();
    if (!/BEGIN PGP PUBLIC KEY BLOCK/.test(data)) {
      p.err('gpg: no valid OpenPGP data found.\n');
      return 1;
    }
    await p.fs.save('/etc/apt/trusted.gpg.d/apt-key.gpg', data);
    return p.line('OK');
  }
  if (verb === 'adv') {
    p.err(
      'Executing: /tmp/apt-key-gpghome.Zk8Yq1/gpg.1.sh ' +
        rest.join(' ') +
        '\ngpg: keyserver receive failed: No route to host\n'
    );
    return 2;
  }
  throw new Fatal('Usage: apt-key [--keyring file] [command] [arguments]', 1, false);
};
export const addAptRepository: Program = async (p) => {
  const { opts, rest } = options(p, 'yrnmsducp:P:S:', {
    yes: 'y',
    remove: 'r',
    'no-update': 'n',
    update: 'u',
    list: 'L',
    'component:': 'c',
    'ppa:': 'P',
    'sourceslist:': 'S'
  });
  if (opts.L) {
    for (const s of await sources(p.host))
      p.line(`deb ${s.url} ${s.suites.join(' ')} ${s.components.join(' ')}`);
    return 0;
  }
  if (p.uid) throw new Fatal('Error: must run as root', 1, false);
  const what = rest.join(' ');
  const suite = codename(p.host);
  const ppa = /^ppa:([^/]+)\/(.+)$/.exec(typeof opts.P === 'string' ? `ppa:${opts.P}` : what);
  const ask = async (): Promise<boolean> => {
    if (opts.y || !p.stdin.isTty) return true;
    return (await p.ask('Press [ENTER] to continue or Ctrl-c to cancel.')) !== null;
  };
  if (ppa) {
    const [, owner, name] = ppa;
    const file = `/etc/apt/sources.list.d/${owner}-ubuntu-${name}-${suite}.sources`;
    if (opts.r) {
      await p.fs.rm(file).catch(() => undefined);
      return 0;
    }
    const response = await p
      .race(
        request(p.host, {
          url: `https://api.launchpad.net/1.0/~${owner}/+archive/ubuntu/${name}`,
          headers: { accept: 'application/json' }
        })
      )
      .catch(() => null);
    if (!response || (response.status !== 200 && response.status !== 404))
      throw new Fatal(
        `Cannot access PPA (https://launchpad.net/api/1.0/~${owner}/+archive/ubuntu/${name}) to get PPA information, please check your internet connection.`,
        1,
        false
      );
    if (response.status === 404)
      throw new Fatal(`ERROR: ppa '${owner}/${name}' not found (use --login if private)`, 1, false);
    let about = '';
    try {
      about = (JSON.parse(response.body) as { description?: string }).description ?? '';
    } catch {
      // The archive exists, that is what matters.
    }
    p.line(
      `PPA publishes dbgsym, you may need to include 'main/debug' component\nRepository: 'Types: deb\nURIs: https://ppa.launchpadcontent.net/${owner}/${name}/ubuntu/\nSuites: ${suite}\nComponents: main\n'\nDescription:\n${about}\nMore info: https://launchpad.net/~${owner}/+archive/ubuntu/${name}\nAdding repository.`
    );
    if (!(await ask())) return 1;
    await p.fs.save(
      file,
      `Types: deb\nURIs: https://ppa.launchpadcontent.net/${owner}/${name}/ubuntu/\nSuites: ${suite}\nComponents: main\nTrusted: yes\n`
    );
  } else if (/^(main|universe|restricted|multiverse)$/.test(what)) {
    p.line(`Adding component(s) '${what}' to all repositories.`);
    if (!(await ask())) return 1;
  } else if (/^deb\s|^https?:/.test(what)) {
    const line = /^deb/.test(what) ? what : `deb ${what} ${suite} main`;
    const url = /https?:\/\/([^\s]+)/.exec(line)?.[1] ?? 'archive';
    const file = `/etc/apt/sources.list.d/archive_uri-${url.replace(/[^a-z0-9]+/gi, '_').replace(/_$/, '')}-${suite}.list`;
    if (opts.r) {
      await p.fs.rm(file).catch(() => undefined);
      return 0;
    }
    p.line(
      `Repository: '${line}'\nDescription:\nArchive for codename: ${suite} components: main\nMore info: ${/https?:\/\/\S+/.exec(line)?.[0]}\nAdding repository.`
    );
    if (!(await ask())) return 1;
    p.line(`Adding deb entry to ${file}\nAdding disabled deb-src entry to ${file}`);
    await p.fs.save(file, `${line}\n# ${line.replace(/^deb/, 'deb-src')}\n`);
  } else throw new Fatal(`Error: '${what}' invalid`, 1, false);
  return opts.n ? 0 : p.exec(['apt-get', 'update']);
};

export const debconfSetSelections: Program = async (p) => {
  if (p.uid)
    throw new Fatal(
      'debconf: DbDriver "passwords" warning: could not open /var/cache/debconf/passwords.dat: Permission denied\ndebconf: DbDriver "config": could not write /var/cache/debconf/config.dat-new: Permission denied',
      1,
      false
    );
  const text = p.args.find((a) => !a.startsWith('-'))
    ? await p.textOf(p.args.find((a) => !a.startsWith('-')) as string)
    : await p.stdin.text();
  let status = 0;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const m = /^\s*(\S+)\s+(\S+)\s+(\S+)\s?(.*)$/.exec(line);
    if (!m) {
      p.err(`error: Cannot find a question for ${line}\n`);
      status = 1;
      continue;
    }
    await p.fs
      .append(
        '/var/cache/debconf/config.dat',
        `Name: ${m[2]}\nTemplate: ${m[2]}\nValue: ${m[4]}\nOwners: ${m[1]}\nFlags: seen\n\n`
      )
      .catch(async () => p.fs.save('/var/cache/debconf/config.dat', ''));
  }
  return status;
};
export const updateAlternatives: Program = async (p) => {
  const { opts, rest } = options(
    p,
    '',
    {
      install: 'install',
      set: 'set',
      config: 'config',
      auto: 'auto',
      display: 'display',
      list: 'list',
      remove: 'remove',
      'remove-all': 'remove',
      query: 'display',
      'get-selections': 'sel',
      quiet: 'q',
      verbose: 'v',
      slave: 'slave',
      force: 'f'
    },
    {
      args: p.args.filter((a, i, all) => {
        const at = all.indexOf('--slave');
        return at < 0 || i < at;
      })
    }
  );
  const root = (): void => {
    if (p.uid)
      throw new Fatal(
        `error: unable to create file '/var/lib/dpkg/alternatives/${rest[0]}.dpkg-tmp': Permission denied`,
        2
      );
  };
  const db = (name: string): string => `/var/lib/dpkg/alternatives/${name}`;
  const read = async (
    name: string
  ): Promise<{ auto: boolean; link: string; list: [string, number][] } | null> => {
    const text = await p.fs.readText(db(name)).catch(() => null);
    if (text === null) return null;
    const [mode, link, ...lines] = text.trim().split('\n');
    const list: [string, number][] = [];
    for (let i = 0; i + 1 < lines.length; i += 2) list.push([lines[i], Number(lines[i + 1])]);
    return { auto: mode === 'auto', link, list };
  };
  const write = async (
    name: string,
    state: { auto: boolean; link: string; list: [string, number][] },
    choice: string
  ): Promise<void> => {
    await p.fs.save(
      db(name),
      `${state.auto ? 'auto' : 'manual'}\n${state.link}\n${state.list.map(([a, n]) => `${a}\n${n}`).join('\n')}\n`
    );
    await p.fs.mkdir('/etc/alternatives', { parents: true });
    for (const [target, at] of [
      [choice, `/etc/alternatives/${name}`],
      [`/etc/alternatives/${name}`, state.link]
    ]) {
      if (await p.fs.stat(at, { follow: false }).catch(() => null)) await p.fs.rm(at).catch(() => undefined);
      await p.fs.symlink(target, at);
    }
  };
  const best = (list: [string, number][]): string => [...list].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  if (opts.install) {
    root();
    const [link, name, path, priority] = rest;
    if (!priority)
      throw new Fatal(
        "error: --install needs <link> <name> <path> <priority>\n\nUse 'update-alternatives --help' for program usage information.",
        2
      );
    if (!(await p.fs.exists(path))) throw new Fatal(`error: alternative path ${path} doesn't exist`, 2);
    const old = (await read(name)) ?? { auto: true, link, list: [] };
    old.list = [...old.list.filter(([a]) => a !== path), [path, Number(priority)]];
    if (old.auto) {
      if (best(old.list) === path)
        p.line(`update-alternatives: using ${path} to provide ${link} (${name}) in auto mode`);
      await write(name, old, best(old.list));
    } else
      await write(name, old, (await p.fs.stat(`/etc/alternatives/${name}`, { follow: false }))?.link ?? path);
    return 0;
  }
  const name = rest[0];
  const state = name ? await read(name) : null;
  if (!state) throw new Fatal(`error: no alternatives for ${name}`, 2);
  const now = (await p.fs.stat(`/etc/alternatives/${name}`, { follow: false }))?.link ?? '';
  if (opts.list) {
    for (const [a] of state.list) p.line(a);
    return 0;
  }
  if (opts.display)
    return p.line(
      `${name} - ${state.auto ? 'auto' : 'manual'} mode\n  link best version is ${best(state.list)}\n  link currently points to ${now}\n  link ${name} is ${state.link}\n${state.list.map(([a, n]) => `${a} - priority ${n}`).join('\n')}`
    );
  root();
  if (opts.set) {
    if (!state.list.some(([a]) => a === rest[1]))
      throw new Fatal(`error: alternative ${rest[1]} for ${name} not registered; not setting`, 2);
    p.line(`update-alternatives: using ${rest[1]} to provide ${state.link} (${name}) in manual mode`);
    await write(name, { ...state, auto: false }, rest[1]);
    return 0;
  }
  if (opts.auto) {
    await write(name, { ...state, auto: true }, best(state.list));
    return 0;
  }
  if (opts.config) {
    if (state.list.length < 2)
      return p.line(
        `There is only one alternative in link group ${name} (providing ${state.link}): ${state.list[0]?.[0]}\nNothing to configure.`
      );
    p.line(
      `There are ${state.list.length} choices for the alternative ${name} (providing ${state.link}).\n\n  Selection    Path${' '.repeat(20)}Priority   Status\n------------------------------------------------------------`
    );
    const rows = [
      [best(state.list), Math.max(...state.list.map(([, n]) => n)), 'auto mode'],
      ...state.list.map(([a, n]) => [a, n, 'manual mode'])
    ] as [string, number, string][];
    rows.forEach(([a, n, mode], i) =>
      p.line(
        `${a === now && (i === 0) === state.auto ? '*' : ' '} ${String(i).padEnd(12)} ${a.padEnd(24)}${String(n).padEnd(11)}${mode}`
      )
    );
    const answer = await p.ask('\nPress <enter> to keep the current choice[*], or type selection number: ');
    const pick = rows[Number(answer)];
    if (answer?.trim() && pick) await write(name, { ...state, auto: answer.trim() === '0' }, pick[0]);
    return 0;
  }
  if (opts.remove) {
    const list = rest[1] ? state.list.filter(([a]) => a !== rest[1]) : [];
    if (list.length) await write(name, { ...state, auto: true, list }, best(list));
    else
      for (const path of [db(name), `/etc/alternatives/${name}`, state.link])
        await p.fs.rm(path).catch(() => undefined);
  }
  return 0;
};
