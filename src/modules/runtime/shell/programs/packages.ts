import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { normalizeDist } from '../host/host';
import { request } from '../host/network';
import { PIP_COMMANDS } from '../host/packages';
import { Fatal, options } from '../host/proc';
import { reason } from '../host/errors';
import { runScript } from './node';
import { broken, complete, forget, metadataOf, record } from './pip/installed';
import { installedRequires, resolve } from './pip/resolve';
import { markerApplies, parseRequirement } from './pip/versions';
import { stamp } from './util';
import type { Proc, Program } from '../host/proc';
import type { Release } from './pip/catalogue';
import type { Requirement } from './pip/versions';

const isRoot = (p: Proc): boolean => p.uid === 0 || p.host.kind === 'phone';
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

/* ---------------------------------------------------------- pip ---------------------------------------------------- */

const mb = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(1)} kB`);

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
    // A file of `pip download`: its name says which release it is.
    const wheel = /(?:^|\/)([A-Za-z0-9_.]+)-(\d[^-/]*)(?:-[^/]+\.whl|\.tar\.gz)$/.exec(text);
    if (wheel && !text.includes('://')) {
      if (!(await p.fs.exists(p.path(text))))
        throw new Fatal(
          `WARNING: Requirement '${text}' looks like a filename, but the file does not exist\nERROR: ${text} does not exist.`,
          1,
          false
        );
      return void reqs.push({
        name: wheel[1].replace(/_/g, '-'),
        extras: [],
        spec: `==${wheel[2]}`,
        marker: ''
      });
    }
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
    const text = await p.textOf(path).catch(() => {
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

const managed = (p: Proc): boolean =>
  p.host.kind === 'owned' &&
  !p.host.personal &&
  p.host.ubuntu >= '24' &&
  !p.env.VIRTUAL_ENV &&
  !p.env.CONDA_PREFIX;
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

const wantedOf = (req: Requirement): string =>
  `${req.name}${req.extras.length ? `[${req.extras.join(',')}]` : ''}${req.spec.replace(/\s/g, '')}`;
const collecting = (req: Requirement, from: string | undefined, { name, file }: Release): string =>
  `Collecting ${wantedOf(req)}${from ? ` (from ${from})` : ''}\n  Downloading ${file.filename}${file.source ? '' : '.metadata'} (${file.source ? mb(file.size) : `${(1 + (hash(name) % 90) / 10).toFixed(1)} kB`})\n`;

/** Bigger files would only fill the storage of the device: nobody reads a compiled library here. */
const KEEP_WHEELS = 8_000_000;
/** The real file, to be opened like any other. Null when it is too big or cannot be had. */
async function wheelOf(p: Proc, { url, size }: Release['file']): Promise<Uint8Array | null> {
  if (!url?.startsWith('https://files.pythonhosted.org/') || size > KEEP_WHEELS) return null;
  const answer = await p.race(fetch(url).catch(() => null));
  return answer?.ok ? new Uint8Array(await p.race(answer.arrayBuffer())) : null;
}

export const pip: Program = async (p) => {
  const { host } = p;
  const { opts, all, rest } = options(
    p,
    'r:e:Uqvyi:f:c:Vt:d:',
    {
      'dest:': 'd',
      'destination-directory:': 'd',
      'no-index': 'noindex',
      'no-binary:': 'nob',
      'platform:': 'platform',
      'python-version:': 'pyv',
      'implementation:': 'impl',
      'abi:': 'abi',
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
  const venv = await venvOf(p);
  if (venv) p.env.VIRTUAL_ENV = venv;
  const installed = host.pipPackages(venv);
  const site = p.env.VIRTUAL_ENV
    ? `${p.env.VIRTUAL_ENV}/lib/python3.14/site-packages`
    : host.kind === 'phone'
      ? '/data/data/com.termux/files/usr/lib/python3.14/site-packages'
      : '/usr/local/lib/python3.14/dist-packages';
  const bin = p.env.VIRTUAL_ENV
    ? `${p.env.VIRTUAL_ENV}/bin`
    : host.kind === 'phone'
      ? '/data/data/com.termux/files/usr/bin'
      : '/usr/local/bin';
  if (opts.V) return p.line(`pip ${installed.pip} from ${site}/pip (python 3.14)`);
  const say = (text: string): void => {
    if (!opts.q) p.out(text);
  };
  const lookingFor = (name: string): void =>
    say(
      `INFO: pip is looking at multiple versions of ${name} to determine which version is compatible with other requirements. This could take a while.\n`
    );
  const fetched = async (file: Release['file']): Promise<void> => {
    say(`Downloading ${file.filename}${file.size ? ` (${mb(file.size)})` : ''}\n`);
    const speed = lineSpeed(p);
    const seconds = file.size / speed;
    if (!p.isTty || opts.q || file.size < 300_000 || opts.bar === 'off') {
      await p.sleep(Math.max(15, seconds * 1000));
      return;
    }
    for (let t = 0; ; t += 0.2) {
      const done = Math.min(1, seconds ? t / seconds : 1);
      const left = seconds - Math.min(t, seconds);
      const parts = [
        `${mb(file.size * done).replace(/ .*/, '')}/${mb(file.size)}`,
        `${mb(speed)}/s`,
        `0:${String(Math.floor(left / 60)).padStart(2, '0')}:${String(Math.ceil(left) % 60).padStart(2, '0')}`
      ];
      // On a phone the bar gives way: a line that wraps cannot be drawn over.
      const wide = Math.max(0, Math.min(40, p.cols - parts.join(' ').length - 10));
      const cells = Math.round(done * wide);
      p.out(
        `\r\x1b[K   \x1b[${done === 1 ? 32 : 31}m${'━'.repeat(cells)}\x1b[90m${'━'.repeat(wide - cells)}\x1b[0m \x1b[32m${parts[0]}\x1b[0m \x1b[31m${parts[1]}\x1b[0m eta \x1b[36m${parts[2]}\x1b[0m`
      );
      if (done === 1) break;
      await p.sleep(Math.min(200, (seconds - t) * 1000));
    }
    p.out('\n');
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
      const chosen = await resolve(p, site, reqs, {
        upgrade: !!opts.U,
        force: !!opts.force,
        noDeps: !!opts.nodeps,
        pre: !!opts.pre,
        onRetry: lookingFor,
        on: ({ req, from, pick }) =>
          say(
            pick.release
              ? collecting(req, from, pick.release)
              : `Requirement already satisfied: ${wantedOf(req)} in ${site}${from ? ` (from ${from})` : ''} (${pick.version})\n`
          )
      });
      const fresh = chosen.flatMap((c) => c.release ?? []);
      if (opts.dry) {
        if (fresh.length || local.length)
          say(
            `Would install ${[...fresh, ...local]
              .map((c) => `${c.name}-${c.version}`)
              .sort()
              .join(' ')}\n`
          );
        return 0;
      }
      for (const { file } of fresh) await fetched(file);
      for (const c of fresh.filter((f) => f.file.source)) {
        say(
          `Building wheels for collected packages: ${c.name}\n  Building wheel for ${c.name} (pyproject.toml) ... `
        );
        await p.sleep(1500 + c.file.size / 500);
        say(
          `done\n  Created wheel for ${c.name}: filename=${c.name.replace(/-/g, '_')}-${c.version}-py3-none-any.whl size=${c.file.size}\nSuccessfully built ${c.name}\n`
        );
      }
      for (const { name } of reqs) {
        const here = chosen.find((c) => !c.release && normalizeDist(c.name) === normalizeDist(name));
        if (here) await complete(p, site, bin, here.name, here.version);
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
      await p.sleep(Math.min(20_000, 200 + fresh.reduce((s, c) => s + c.file.size, 0) / 60_000));
      for (const c of replaced) await forget(p, site, bin, c.name, installed[normalizeDist(c.name)]);
      host.setPip(Object.fromEntries([...fresh, ...local].map((c) => [c.name, c.version])), venv);
      for (const c of fresh) await record(p, site, bin, c);
      await linkCommands(p, venv);
      const problems = await broken(p, site);
      if (problems.length)
        p.err(
          `${p.isTty ? '\x1b[31m' : ''}ERROR: pip's dependency resolver does not currently take into account all the packages that are installed. This behaviour is the source of the following dependency conflicts.\n${problems.join('\n')}${p.isTty ? '\x1b[0m' : ''}\n`
        );
      say(
        `Successfully installed ${[...fresh, ...local]
          .map((c) => `${c.name}-${c.version}`)
          .sort()
          .join(' ')}\n`
      );
      if (p.uid === 0 && !p.env.VIRTUAL_ENV && !opts.rua && !p.env.PIP_ROOT_USER_ACTION && !opts.q)
        p.err(
          `${p.isTty ? '\x1b[33m' : ''}WARNING: Running pip as the 'root' user can result in broken permissions and conflicting behaviour with the system package manager, possibly rendering your system unusable. It is recommended to use a virtual environment instead: https://pip.pypa.io/warnings/venv. Use the --root-user-action option if you know what you are doing and want to suppress this warning.${p.isTty ? '\x1b[0m' : ''}\n`
        );
      return 0;
    }
    case 'download': {
      const { reqs } = await requirementsOf(p, names, all.r ?? []);
      if (!reqs.length)
        throw new Fatal(
          'ERROR: You must give at least one requirement to download (see "pip help download")',
          1,
          false
        );
      const dir = p.path(typeof opts.d === 'string' ? opts.d : '.');
      const chosen = await resolve(p, site, reqs, {
        apart: true,
        noDeps: !!opts.nodeps,
        pre: !!opts.pre,
        onRetry: lookingFor,
        on: ({ req, from, pick }) => say(collecting(req, from, pick.release!))
      });
      await p.fs.mkdir(dir, { parents: true });
      const releases = chosen.flatMap((c) => c.release ?? []);
      for (const { file } of releases) {
        const path = `${dir}/${file.filename}`;
        if (await p.fs.exists(path)) {
          say(`File was already downloaded ${path}\n`);
          continue;
        }
        await fetched(file);
        const bytes = await wheelOf(p, file);
        await p.fs.write(
          path,
          bytes ?? `[mirrorworld] ${file.filename}: only its name and size are kept here.\n`
        );
        if (!bytes && file.size) await p.fs.setNominalSize(path, file.size);
        say(`Saved ${path}\n`);
      }
      say(`Successfully downloaded ${releases.map((c) => c.name).join(' ')}\n`);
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
        host.setPip({ [key]: '' }, venv);
        await forget(p, site, bin, name, version);
        p.line(`  Successfully uninstalled ${name}-${version}`);
      }
      await linkCommands(p, venv);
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
        const key = normalizeDist(name);
        const about = await metadataOf(p, site, key, version);
        const names = (lines: string[]): string[] =>
          lines.flatMap((line) => {
            const need = parseRequirement(line);
            return need && markerApplies(need.marker, []) ? normalizeDist(need.name) : [];
          });
        const users: string[] = [];
        const others = Object.entries(installed);
        for (let i = 0; i < others.length; i += 8)
          await Promise.all(
            others.slice(i, i + 8).map(async ([other, at]) => {
              if (names(await installedRequires(p, site, other, at)).includes(key)) users.push(other);
            })
          );
        p.line(
          `Name: ${about?.name ?? name}\nVersion: ${version}\nSummary: ${about?.summary ?? ''}\nHome-page: ${about?.homepage ?? ''}\nAuthor: ${about?.author ?? ''}\nLicense: ${about?.license ?? ''}\nLocation: ${site}\nRequires: ${[...new Set(names(about?.requires ?? []))].sort().join(', ')}\nRequired-by: ${users.sort().join(', ')}`
        );
      }
      return 0;
    }
    case 'check': {
      const problems = await broken(p, site);
      p.line(problems.join('\n') || 'No broken requirements found.');
      return problems.length ? 1 : 0;
    }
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
        "\nUsage:   \n  pip <command> [options]\n\nCommands:\n  install                     Install packages.\n  download                    Download packages.\n  uninstall                   Uninstall packages.\n  freeze                      Output installed packages in requirements format.\n  list                        List installed packages.\n  show                        Show information about installed packages.\n  check                       Verify installed packages have compatible dependencies.\n  cache                       Inspect and manage pip's wheel cache.\n  help                        Show help for commands."
      );
    default:
      throw new Fatal(`ERROR: unknown command "${verb}"`, 1, false);
  }
};

/** The virtual environment a command belongs to: the active one, or the one it was called from by path. */
export async function venvOf(p: Proc): Promise<string | null> {
  const [name] = p.argv;
  const found = name.includes('/') ? name : await p.shell.which(name, p.env.PATH);
  const root = found && p.path(found).replace(/\/bin\/[^/]+$/, '');
  if (root && (await p.fs.exists(`${root}/pyvenv.cfg`))) return root;
  return p.env.VIRTUAL_ENV || null;
}
/** Commands of the installed distributions appear in and disappear from bin/ of the environment. */
async function linkCommands(p: Proc, root: string | null): Promise<void> {
  if (!root || p.host.venv(root) || !(await p.fs.exists(`${root}/pyvenv.cfg`))) return;
  for (const [command, dist] of Object.entries(PIP_COMMANDS)) {
    const at = `${root}/bin/${command}`;
    const there = await p.fs.stat(at, { follow: false }).catch(() => null);
    if (p.host.hasPip(dist) && !there && (await p.fs.exists(`/usr/local/bin/${command}`)))
      await p.fs.symlink(`/usr/local/bin/${command}`, at);
    else if (!p.host.hasPip(dist) && there?.type === 'link') await p.fs.rm(at);
  }
}

/** Files of a virtual environment, as venv and uv create them. It starts empty, except for pip where that comes along. */
export async function createVenv(
  p: Proc,
  dir: string,
  { pip = true, clear = false, system = false }: { pip?: boolean; clear?: boolean; system?: boolean } = {}
): Promise<void> {
  const root = p.path(dir);
  const { pip: version } = p.host.pipPackages();
  if (clear && (await p.fs.exists(`${root}/pyvenv.cfg`))) await p.fs.rm(root);
  if (!(await p.fs.exists(`${root}/pyvenv.cfg`)))
    p.host.update((r) => {
      const { [root]: _, ...others } = r.venvs ?? {};
      r.venvs = system ? others : { ...others, [root]: pip && version ? { pip: version } : {} };
    });
  const name = root.split('/').pop();
  await p.fs.mkdir(`${root}/bin`, { parents: true });
  await p.fs.mkdir(`${root}/lib/python3.14/site-packages`, { parents: true });
  await p.fs.write(
    `${root}/pyvenv.cfg`,
    `home = /usr/bin\ninclude-system-site-packages = ${system}\nversion = 3.14.2\nexecutable = /usr/bin/python3.14\ncommand = /usr/bin/python3 -m venv ${root}\n`
  );
  await p.fs.save(
    `${root}/bin/activate`,
    `# This file must be used with "source bin/activate" *from bash*\n# You cannot run it directly\n\ndeactivate () {\n    if [ -n "\${_OLD_VIRTUAL_PATH:-}" ] ; then\n        PATH="\${_OLD_VIRTUAL_PATH:-}"\n        export PATH\n        unset _OLD_VIRTUAL_PATH\n    fi\n    if [ -n "\${_OLD_VIRTUAL_PS1:-}" ] ; then\n        PS1="\${_OLD_VIRTUAL_PS1:-}"\n        export PS1\n        unset _OLD_VIRTUAL_PS1\n    fi\n    unset VIRTUAL_ENV\n    unset VIRTUAL_ENV_PROMPT\n    if [ ! "\${1:-}" = "nondestructive" ] ; then\n        unset -f deactivate\n    fi\n}\n\ndeactivate nondestructive\n\nexport VIRTUAL_ENV='${root}'\n\n_OLD_VIRTUAL_PATH="$PATH"\nPATH="$VIRTUAL_ENV/bin:$PATH"\nexport PATH\n\nif [ -z "\${VIRTUAL_ENV_DISABLE_PROMPT:-}" ] ; then\n    _OLD_VIRTUAL_PS1="\${PS1:-}"\n    PS1="(${name}) \${PS1:-}"\n    export PS1\nfi\n`
  );
  const bin = p.host.kind === 'phone' ? '/data/data/com.termux/files/usr/bin' : '/usr/bin';
  for (const tool of ['python', 'python3', ...(pip ? ['pip', 'pip3'] : [])])
    if (!(await p.fs.exists(`${root}/bin/${tool}`)))
      await p.fs.symlink(`${bin}/${tool.startsWith('python') ? 'python3' : 'pip3'}`, `${root}/bin/${tool}`);
  await linkCommands(p, root);
}

/* ---------------------------------------------------------- uv ----------------------------------------------------- */

export const uv: Program = async (p) => {
  const [verb, sub] = p.args;
  const dim = (text: string): string => (p.stderr.isTty ? `\x1b[2m${text}\x1b[0m` : text);
  const green = (text: string): string => (p.stderr.isTty ? `\x1b[32m${text}\x1b[39m` : text);
  const cyan = (text: string): string => (p.stderr.isTty ? `\x1b[36m${text}\x1b[39m` : text);
  const version = p.host.record.packages.uv ?? p.host.pipPackages().uv ?? '0.9.18';
  /** The environment uv works on without being told: the active one, or the one of this directory. */
  const inUse = async (): Promise<string> =>
    p.env.VIRTUAL_ENV ??
    (!p.args.includes('--system') && (await p.fs.exists(p.path('.venv/pyvenv.cfg')))
      ? p.path('.venv')
      : '/usr');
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
    const at = args.indexOf('--python') >= 0 ? args.indexOf('--python') : args.indexOf('-p');
    const python =
      at >= 0 && args[at + 1]?.includes('/')
        ? p.path(args[at + 1]).replace(/\/bin\/python[\d.]*$/, '')
        : null;
    for (const root of [python, p.env.VIRTUAL_ENV, p.path('.venv')])
      if (root && !args.includes('--system') && (await p.fs.exists(`${root}/pyvenv.cfg`))) {
        p.env.VIRTUAL_ENV = root;
        break;
      }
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
    const root = p.env.VIRTUAL_ENV ?? '/usr/local';
    const site = `${root}/lib/python3.14/${p.env.VIRTUAL_ENV ? 'site' : 'dist'}-packages`;
    const before = p.host.pipPackages(p.env.VIRTUAL_ENV);
    const all = await resolve(p, site, reqs, {
      upgrade: args.includes('-U') || args.includes('--upgrade')
    });
    const span = (): string => {
      const ms = Math.round(performance.now() - began);
      return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(2)}s`;
    };
    const many = (n: number): string => `${n} package${n === 1 ? '' : 's'}`;
    const fresh = all.flatMap((c) => c.release ?? []);
    if (!fresh.length && !local.length) {
      p.err(`${dim(`Audited ${many(all.length)} in ${span()}`)}\n`);
      return 0;
    }
    p.err(`${dim(`Resolved ${many(all.length + local.length)} in ${span()}`)}\n`);
    await p.sleep((fresh.reduce((s, c) => s + c.file.size, 0) / lineSpeed(p)) * 1000);
    p.err(
      `${dim(`Prepared ${many(fresh.length)} in ${span()}`)}\n${dim(`Installed ${many(fresh.length + local.length)} in ${40 + fresh.length * 9}ms`)}\n`
    );
    for (const c of [...fresh, ...local].sort((a, b) => a.name.localeCompare(b.name)))
      p.err(` ${green('+')} ${c.name}${dim(`==${c.version}`)}\n`);
    for (const c of fresh) {
      const old = before[normalizeDist(c.name)];
      if (old) await forget(p, site, `${root}/bin`, c.name, old);
    }
    p.host.setPip(
      Object.fromEntries([...fresh, ...local].map((c) => [c.name, c.version])),
      p.env.VIRTUAL_ENV
    );
    for (const c of fresh) await record(p, site, `${root}/bin`, c);
    await linkCommands(p, p.env.VIRTUAL_ENV ?? null);
    return 0;
  };
  const announceVenv = (dir: string): void =>
    void p.err(
      `Using CPython 3.14.2 interpreter at: ${cyan('/usr/bin/python3')}\nCreating virtual environment at: ${cyan(dir)}\n`
    );
  /** The environment of the project in this directory, made when it is first needed. */
  const projectVenv = async (): Promise<string> => {
    const root = p.path('.venv');
    if (!(await p.fs.exists(`${root}/pyvenv.cfg`))) {
      announceVenv('.venv');
      await createVenv(p, '.venv', { pip: false });
    }
    p.env.VIRTUAL_ENV = root;
    return root;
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
          env: { ...p.env, VIRTUAL_ENV: await inUse() }
        });
      if (sub === 'uninstall')
        return p.exec(['pip', 'uninstall', '-y', ...p.args.slice(2).filter((a) => a !== '--system')], {
          env: { ...p.env, VIRTUAL_ENV: await inUse() }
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
      announceVenv(dir);
      await createVenv(p, dir, {
        pip: p.args.includes('--seed'),
        clear: p.args.includes('--clear'),
        system: p.args.includes('--system-site-packages')
      });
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
      p.err(`Initialized project \`${cyan(name)}\`${sub ? ` at \`${cyan(dir)}\`` : ''}\n`);
      return 0;
    }
    case 'add': {
      const text = await project();
      const names = p.args.slice(1).filter((a) => !a.startsWith('-'));
      const root = await projectVenv();
      const status = await install(names);
      const versions = p.host.pipPackages(root);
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
      await projectVenv();
      return install(['.']);
    case 'run': {
      const words = p.args.slice(1).filter((a, i, l) => !(a.startsWith('--with') || l[i - 1] === '--with'));
      if (!words.length)
        throw new Fatal(
          'error: Provide a command or script to invoke with `uv run <command>` or `uv run <script>.py`.',
          2,
          false
        );
      const inProject = await p.fs.exists(p.path('pyproject.toml'));
      if (inProject && !(await p.fs.exists(p.path('.venv/pyvenv.cfg')))) {
        await projectVenv();
        const status = await install(['.']);
        if (status) return status;
      }
      const root = (await p.fs.exists(p.path('.venv/pyvenv.cfg'))) ? p.path('.venv') : null;
      return p.exec(
        words[0].endsWith('.py') ? ['python3', ...words] : words,
        root ? { env: { ...p.env, VIRTUAL_ENV: root, PATH: `${root}/bin:${p.env.PATH}` } } : {}
      );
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

/** What conda calls a package, in pip's words. */
const pipName = (name: string): string =>
  name.replace(/^pytorch\b/, 'torch').replace(/^([\w.-]+)=(?!=)/, '$1==');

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
      const wanted = packages.filter((n) => !/^(python|pip)\b/.test(n)).map(pipName);
      if (wanted.length) {
        const root = p.path(`${base}/envs/${named}`);
        const status = await p.exec([`${root}/bin/pip`, 'install', '-q', ...wanted], {
          env: { ...p.env, VIRTUAL_ENV: root }
        });
        if (status) return status;
      }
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
      return p.exec(['pip', 'install', ...packages.map(pipName)], {
        env: { ...p.env, CONDA_PREFIX: p.env.CONDA_PREFIX ?? base }
      });
    case 'list':
      p.line(
        `# packages in environment at ${p.env.CONDA_PREFIX ?? base}:\n#\n# Name                    Version                   Build  Channel`
      );
      for (const [name, version] of Object.entries(p.host.pipPackages(p.env.CONDA_PREFIX)).sort())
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
