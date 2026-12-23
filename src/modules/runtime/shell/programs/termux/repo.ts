import type { Host } from '../../host/host';

/**
 * The package index of Termux as it stood on `day`: see make-index.py. Real names, versions, sizes and dependencies; the
 * robots.txt of packages.termux.dev keeps programs away, so the phone reads this copy instead of asking the server.
 */
export interface TermuxPackage {
  name: string;
  version: string;
  /** Bytes to download. */
  size: number;
  /** kB on disk. */
  installed: number;
  about: string;
  needs: string[];
  recommends: string[];
  suggests: string[];
  provides: string[];
  commands: string[];
  homepage: string;
  essential: boolean;
}
export interface Mirror {
  group: string;
  name: string;
  url: string;
  weight: number;
  about: string;
}
export interface Repo {
  day: string;
  mirrors: Mirror[];
  packages: ReadonlyMap<string, TermuxPackage>;
  /** A package by its name or by something it stands in for ("python3"). */
  find: (name: string) => TermuxPackage | undefined;
  /** Packages that install a command. */
  having: (command: string) => TermuxPackage[];
  commands: () => string[];
}

/** `python --version` on every machine of this world. */
const PYTHON = '3.14.2';

type Row = [string, number, number, string, ...(string | number | undefined)[]];
let loading: Promise<Repo> | undefined;

export function termuxRepo(): Promise<Repo> {
  return (loading ??= load().catch((error: unknown) => {
    loading = undefined;
    throw error;
  }));
}

async function load(): Promise<Repo> {
  const { default: file } = await import('./index.json');
  const list = (value: string | number | undefined, by = ','): string[] =>
    typeof value === 'string' && value ? value.split(by) : [];
  const packages = new Map(
    Object.entries(file.packages as unknown as Record<string, Row>).map(([name, row]) => {
      const [
        version,
        size,
        installed,
        about,
        needs,
        recommends,
        suggests,
        provides,
        commands,
        homepage,
        essential
      ] = row;
      return [
        name,
        {
          name,
          // The interpreter that runs here says which one it is. The package has to say the same.
          version: name === 'python' ? PYTHON : version,
          size,
          installed,
          about,
          needs: list(needs),
          recommends: list(recommends),
          suggests: list(suggests),
          provides: list(provides),
          commands: list(commands, ' '),
          homepage: String(homepage ?? ''),
          essential: essential === 1
        }
      ];
    })
  );
  const standIns = new Map<string, string>();
  const owners = new Map<string, TermuxPackage[]>();
  for (const entry of packages.values()) {
    for (const name of entry.provides) if (!packages.has(name)) standIns.set(name, entry.name);
    for (const command of entry.commands) owners.set(command, [...(owners.get(command) ?? []), entry]);
  }
  return {
    day: file.day,
    mirrors: (file.mirrors as [string, string, string, number, string][]).map(
      ([group, name, url, weight, about]) => ({
        group,
        name,
        url: url.replace(/\/$/, ''),
        weight,
        about
      })
    ),
    packages,
    find: (name) => packages.get(name) ?? packages.get(standIns.get(name) ?? ''),
    having: (command) => owners.get(command) ?? [],
    commands: () => [...owners.keys()]
  };
}

/** What the app unpacks at its first start, with versions. */
export const BOOTSTRAP: Readonly<Record<string, string>> = Object.fromEntries(
  'apt=2.8.4 attr=2.6.0 bash=5.3.20 bzip2=1.0.8-8 ca-certificates=1:2026.12.03 command-not-found=3.5.0-24 coreutils=9.12-1 curl=8.24.0-1 dash=0.5.13.6 debianutils=5.24 dialog=1.3-20260721-0 diffutils=3.12-2 dos2unix=7.5.8 dpkg=1.22.6-5 ed=1.22.6 findutils=4.11.0 gawk=5.4.2 gpgv=2.5.25 grep=3.12-3 gzip=1.15 inetutils=2.8-1 less=710 libacl=2.4.0 libandroid-glob=0.6-3 libandroid-posix-semaphore=0.1-4 libandroid-selinux=14.0.0.11-2 libandroid-support=29-1 libassuan=3.0.2-1 libbz2=1.0.8-8 libc++=30 libcap-ng=2:1.0 libcurl=8.24.0-1 libevent=2.1.13 libffi=3.8.3 libgcrypt=1.12.5 libgmp=6.3.0-2 libgnutls=3.8.14 libgpg-error=1.61 libiconv=1.19.1 libidn2=2.3.8-1 liblz4=1.11.1 liblzma=5.8.5 libmagic=5.48-3 libmd=1.3.0 libmpfr=4.2.2 libnettle=4.0+really3.10.2 libnghttp2=1.72.0 libnghttp3=1.20.0 libngtcp2=1.27.0 libnpth=1.8 libsmartcols=2.42.4 libssh2=1.11.1-3 libtasn1=4.21.0 libtirpc=1.3.8 libunbound=1.26.3-1 libunistring=1.5 lsof=4.99.7 nano=9.4 ncurses=6.6.20260307+really6.5.20250830 net-tools=2.10.0-2 openssl3=3.6.5 openssl=1:4.1.1 p11-kit=0.26.6 patch=2.8.1 pcre2=10.50 procps=4.0.7-2 psmisc=23.7-1 readline=8.3.6 resolv-conf=1.3-1 sed=4.10 tar=1.35-3 termux-am-socket=1.5.0-1 termux-am=0.8.1 termux-core=0.4.0-1 termux-exec=1:2.5.0-1 termux-keyring=3.15 termux-licenses=2.2 termux-tools=1.46.0+really1.45.0-1 unzip=6.0-11 util-linux=2.42.4 xxhash=0.8.4 xz-utils=5.8.5 zlib=1.4 zstd=1.6.0'
    .split(' ')
    .map((entry) => entry.split('=') as [string, string])
);

/** Package on the phone that brings a command this world can run; '' when Termux has no such package. */
const COMMAND_PACKAGES: Record<string, string> = {
  ...Object.fromEntries(
    'apropos=mandoc bc=bc cowsay=cowsay crontab=cronie dig=dnsutils whois=whois docker=docker-cli envsubst=gettext fastfetch=fastfetch file=file git=git host=dnsutils htop=htop info=texinfo ip=iproute2 jq=jq llama-cli=llama-cpp llama-server=llama-cpp lsblk=blk-utils man=mandoc mount=mount-utils nc=netcat-openbsd neofetch=neofetch node=nodejs npm=npm npx=npm nslookup=dnsutils ollama=ollama openssl=openssl-tool pip=python-pip pip3=python-pip pnpm=pnpm python=python python3=python rg=ripgrep rsync=rsync scp=openssh sftp=openssh screen=screen ss=iproute2 ssh=openssh ssh-add=openssh ssh-agent=openssh ssh-copy-id=openssh ssh-keygen=openssh strings=llvm sudo=sudo time=time tmux=tmux tput=ncurses-utils traceroute=traceroute tree=tree uuidgen=uuid-utils uv=uv uvx=uv vi=vim vim=vim wget=wget whatis=mandoc which=which xxd=xxd ssh-keyscan=openssh sshd=openssh nc.openbsd=netcat-openbsd git-lfs=git-lfs lz4=lz4 unlz4=lz4 lz4cat=lz4 sqlite3=sqlite 7z=p7zip 7za=p7zip 7zr=p7zip ts=moreutils sponge=moreutils pv=pv aria2c=aria2 axel=axel yq=yq col=bsdextrautils yarn=yarn zip=zip'
      .split(' ')
      .map((entry) => entry.split('=') as [string, string])
  ),
  ...Object.fromEntries(
    'python3.12 pip3.12 ping4 vim.basic vim.tiny hd systemd-escape mpstat iostat udevadm wall mesg snap setarch linux64 x86_64 systemd-inhibit run-one setcap getcap chage arch conda journalctl loginctl lsb_release lspci mamba mawk nvidia-smi nvtop reboot service shutdown systemctl useradd w who'
      .split(' ')
      .map((command) => [command, ''])
  ),
  ...Object.fromEntries(
    'termux-battery-status termux-clipboard-get termux-clipboard-set termux-notification termux-share termux-toast termux-vibrate'
      .split(' ')
      .map((command) => [command, 'termux-api'])
  )
};

/** undefined: part of the bootstrap. */
export const packageOf = (command: string): string | undefined => COMMAND_PACKAGES[command];

/** Called otherwise than "python-" and the name on PyPI, or nothing that Python can import. */
const IN_PYTHON: Readonly<Record<string, string>> = {
  ...{ matplotlib: 'matplotlib', manim: 'manim', 'python-xlib': 'python-xlib', 'python-apt': 'python-apt' },
  ...{ 'python-tkinter': '', 'python-ensurepip-wheels': '', 'python-xcbgen': '', 'python-pipcl': '' }
};
/** What installed packages of Termux bring into Python: name on PyPI and version. */
export const pythonPackages = (installed: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(installed).flatMap(([name, version]) => {
      const known = IN_PYTHON[name] ?? (name.endsWith('-static') ? '' : /^python-(.+)$/.exec(name)?.[1]);
      return known ? [[known, version.replace(/^(\d+:|.*\+really)/, '').replace(/-\d+$/, '')]] : [];
    })
  );

export const installedVersion = (host: Host, name: string): string | undefined =>
  host.record.packages[name] ?? BOOTSTRAP[name];

export const installedNames = (host: Host): string[] =>
  [...new Set([...Object.keys(BOOTSTRAP), ...Object.keys(host.record.packages)])]
    .filter((name) => /^[a-z0-9][a-z0-9+.-]*$/.test(name))
    .sort();

/** Levenshtein. */
export function distance(a: string, b: string): number {
  let old = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(old[j] + 1, row[j - 1] + 1, old[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    old = row;
  }
  return old[b.length];
}

/** What bash prints for a command nobody installed. */
export async function commandNotFound(host: Host, command: string): Promise<string> {
  const known = packageOf(command);
  // The list of packages may not have come over the network yet.
  const repo = await termuxRepo().catch(() => null);
  if (!repo)
    return known
      ? `The program ${command} is not installed. Install it by executing:\n pkg install ${known}`
      : `${command}: command not found`;
  const owners = known ? [known] : repo.having(command).map((entry) => entry.name);
  const missing = owners.filter((name) => !host.hasPackage(name));
  if (owners.length && missing.length < owners.length)
    return `${command}: this program does not run in this world`;
  if (missing.length)
    return `The program ${command} is not installed. Install it by executing:\n${missing
      .sort()
      .map((name) => ` pkg install ${name}`)
      .join('\nor\n')}`;
  let best = 4;
  let near: string[] = [];
  for (const other of repo.commands()) {
    if (Math.abs(other.length - command.length) >= best) continue;
    const far = distance(command, other);
    if (far > best || far > 3) continue;
    if (far < best) near = [];
    best = far;
    near.push(other);
  }
  if (!near.length) return `${command}: command not found`;
  const byPackage = near
    .flatMap((name) => repo.having(name).map((entry) => ` Command ${name} in package ${entry.name}`))
    .sort();
  return `No command ${command} found, did you mean:\n${byPackage.join('\n')}`;
}
