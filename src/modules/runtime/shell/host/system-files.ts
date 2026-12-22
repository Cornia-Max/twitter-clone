import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { getPlayer } from '@/world/player';
import { PROGRAM_NAMES } from '../programs/registry';
import { compiledIn, isCompiled } from './commands';
import { termuxFiles } from '../programs/termux/files';
import { serverFiles } from './server-files';
import type { Host } from './host';
import type { SyntheticFile } from './fs';

type Node = SyntheticFile & { binary?: boolean };
export interface SystemTree {
  get(path: string): Node | undefined;
  list(dir: string): string[];
}

const cache = new WeakMap<Host, SystemTree>();
const TERMUX = '/data/data/com.termux/files/usr';

/** /proc, /dev, /sys and the installed programs: computed when somebody looks. */
export function systemFiles(host: Host): SystemTree {
  let tree = cache.get(host);
  if (!tree) {
    tree = build(host);
    cache.set(host, tree);
  }
  return tree;
}

/** Programs for administrators live in /usr/sbin. */
const SBIN = new Set(
  'service useradd usermod userdel groupadd groupdel groupmod groupmems adduser addgroup deluser delgroup chpasswd visudo nologin nginx sshd reboot shutdown poweroff halt sysctl modprobe insmod rmmod lsmod depmod modinfo mkfs mkfs.ext4 mkfs.ext3 mkfs.ext2 mke2fs mkfs.xfs mkfs.vfat mkfs.btrfs tune2fs resize2fs e2fsck fsck fsck.ext4 e2label dumpe2fs xfs_growfs xfs_repair xfs_info xfs_admin blkid wipefs blockdev parted partprobe fdisk sfdisk sgdisk gdisk mdadm pvcreate pvs pvdisplay pvremove vgcreate vgs vgdisplay vgextend vgremove vgchange lvcreate lvs lvdisplay lvextend lvremove losetup swapon swapoff mkswap nvme fstrim update-initramfs update-grub grub-install locale-gen update-locale netplan ethtool ufw iptables ip6tables iptables-save iptables-restore iptables-legacy nft ldconfig runuser chroot tc sysctl cron logrotate dcgmi arp route growpart hdparm smartctl iotop dmidecode aa-status update-ca-certificates add-shell invoke-rc.d update-rc.d policy-rc.d'.split(
    ' '
  )
);

const LOCAL =
  /^(accelerate|trl|transformers|lm_eval|lm-eval|datasets-cli|hf|huggingface-cli|vllm|wandb|uv|uvx|ipython|jupyter|jupyter-lab|torchrun|tensorboard|nvitop|gpustat|deepspeed|vercel|vc|pnpm|yarn|ollama|stripe|conda|mamba|tqdm)$/;

function build(host: Host): SystemTree {
  const phone = (): boolean => host.kind === 'phone';
  const dir: Node = { type: 'dir' };
  const fixed: Record<string, () => Node | undefined> = {
    '/dev': () => dir,
    '/dev/null': () => ({ type: 'char', mode: 0o666, device: '1, 3', sink: true }),
    '/dev/zero': () => ({
      type: 'char',
      mode: 0o666,
      device: '1, 5',
      sink: true,
      content: () => new Uint8Array(1 << 20)
    }),
    '/dev/full': () => ({ type: 'char', mode: 0o666, device: '1, 7' }),
    '/dev/random': () => ({ type: 'char', mode: 0o666, device: '1, 8', sink: true, content: noise }),
    '/dev/urandom': () => ({ type: 'char', mode: 0o666, device: '1, 9', sink: true, content: noise }),
    '/dev/tty': () => ({ type: 'char', mode: 0o666, device: '5, 0' }),
    '/dev/stdin': () => ({ type: 'link', link: '/proc/self/fd/0' }),
    '/dev/stdout': () => ({ type: 'link', link: '/proc/self/fd/1' }),
    '/dev/stderr': () => ({ type: 'link', link: '/proc/self/fd/2' }),
    '/dev/shm': () => ({ type: 'dir', mode: 0o1777 }),
    '/dev/pts': () => dir,
    '/proc': () => dir,
    '/proc/cpuinfo': () => text(cpuinfo(host)),
    '/proc/meminfo': () => text(meminfo(host)),
    '/proc/loadavg': () =>
      text(
        `${host
          .loadAverage()
          .map((n) => n.toFixed(2))
          .join(
            ' '
          )} ${1 + (host.machine?.load.length ?? 0)}/${host.processList().length * 9 + 80} ${host.newPid()}\n`
      ),
    '/proc/uptime': () =>
      text(
        `${(host.uptimeMs() / 1000).toFixed(2)} ${((host.uptimeMs() / 1000) * host.vcpus * 0.97).toFixed(2)}\n`
      ),
    '/proc/version': () =>
      text(
        `Linux version ${host.kernel} (buildd@lcy02-amd64-109) (x86_64-linux-gnu-gcc-13 (Ubuntu 13.3.0-6ubuntu2~24.04) 13.3.0, GNU ld (GNU Binutils for Ubuntu) 2.42) #90-Ubuntu SMP PREEMPT_DYNAMIC\n`
      ),
    '/proc/sys': () => dir,
    '/proc/driver': () => (host.machine?.gpuCount ? dir : undefined),
    '/proc/driver/nvidia': () => (host.machine?.gpuCount ? dir : undefined),
    '/proc/driver/nvidia/version': () =>
      host.machine?.gpuCount
        ? text(
            'NVRM version: NVIDIA UNIX Open Kernel Module for x86_64  580.95.05  Release Build  (dvs-builder@U22-I3-H04-01-5)\nGCC version:  gcc version 13.3.0 (Ubuntu 13.3.0-6ubuntu2~24.04)\n'
          )
        : undefined,
    '/sys': () => dir,
    '/sys/class': () => dir,
    '/usr': () => (phone() ? undefined : dir),
    '/usr/bin': () => (phone() ? undefined : dir),
    '/usr/sbin': () => (phone() ? undefined : dir),
    '/usr/lib': () => (phone() ? undefined : dir),
    '/usr/lib64': () => (phone() ? undefined : dir),
    '/usr/share': () => (phone() ? undefined : dir),
    '/usr/local': () => (phone() ? undefined : dir),
    '/usr/local/bin': () => (phone() ? undefined : dir),
    '/usr/local/sbin': () => (phone() ? undefined : dir),
    '/usr/local/cuda': () =>
      host.machine?.gpuCount ? { type: 'link', link: `/usr/local/cuda-${host.cudaVersion}` } : undefined,
    [`/usr/local/cuda-${host.cudaVersion}`]: () => (host.machine?.gpuCount ? dir : undefined),
    [`/usr/local/cuda-${host.cudaVersion}/bin`]: () => (host.machine?.gpuCount ? dir : undefined),
    '/bin': () => (phone() ? { type: 'link', link: '/system/bin' } : { type: 'link', link: 'usr/bin' }),
    '/sbin': () => (phone() ? undefined : { type: 'link', link: 'usr/sbin' }),
    '/lib': () => (phone() ? undefined : { type: 'link', link: 'usr/lib' }),
    '/var/lock': () => (phone() ? undefined : { type: 'link', link: '/run/lock' }),
    '/var/run': () => (phone() ? undefined : { type: 'link', link: '/run' }),
    '/lib64': () => (phone() ? undefined : { type: 'link', link: 'usr/lib64' }),
    '/boot': () => (phone() ? undefined : dir),
    '/media': () => (phone() ? undefined : dir),
    '/mnt': () => dir,
    '/opt': () => (phone() ? undefined : dir),
    '/srv': () => (phone() ? undefined : dir),
    '/run': () => (phone() ? undefined : dir),
    '/system': () => (phone() ? dir : undefined),
    '/system/bin': () => (phone() ? dir : undefined),
    '/data': () => (phone() ? dir : undefined),
    '/data/data': () => (phone() ? { type: 'dir', mode: 0o771 } : undefined),
    '/data/data/com.termux': () => (phone() ? dir : undefined),
    '/data/data/com.termux/files': () => (phone() ? dir : undefined),
    [TERMUX]: () => (phone() ? dir : undefined),
    [`${TERMUX}/bin`]: () => (phone() ? dir : undefined),
    '/storage': () => (phone() ? dir : undefined),
    '/storage/emulated': () => (phone() ? dir : undefined),
    '/sdcard': () => (phone() ? { type: 'link', link: '/storage/emulated/0' } : undefined)
  };
  for (let i = 0; i < 16; i++)
    fixed[`/dev/nvidia${i}`] = () =>
      i < (host.machine?.gpuCount ?? 0) ? { type: 'char', mode: 0o666, device: `195, ${i}` } : undefined;
  fixed['/dev/nvidiactl'] = () =>
    host.machine?.gpuCount ? { type: 'char', mode: 0o666, device: '195, 255' } : undefined;
  if (host.kind === 'pod') fixed['/start.sh'] = () => ({ ...text(START_SCRIPT), mode: 0o755 });

  const binDir = (name: string): string =>
    phone()
      ? `${TERMUX}/bin`
      : name === 'nvcc'
        ? `/usr/local/cuda-${host.cudaVersion}/bin`
        : LOCAL.test(name)
          ? '/usr/local/bin'
          : SBIN.has(name)
            ? '/usr/sbin'
            : '/usr/bin';
  const binary = (path: string): Node | undefined => {
    const slash = path.lastIndexOf('/');
    const name = path.slice(slash + 1);
    const place = path.slice(0, slash);
    const compiled = /^\/usr\/s?bin$/.test(place) && isCompiled(host, name, place === '/usr/sbin');
    if (!compiled && (!PROGRAM_NAMES.has(name) || !host.provides(name) || binDir(name) !== place))
      return undefined;
    const script = LOCAL.test(name) && !/^(uv|uvx|ollama|stripe)$/.test(name);
    return {
      type: 'file',
      mode: 0o755,
      binary: true,
      size: script ? 215 + name.length : rng(`bin:${name}`).int(14_000, 420_000),
      content: () =>
        script
          ? `#!/usr/bin/python3\n# -*- coding: utf-8 -*-\nimport re\nimport sys\nfrom ${name.replace(/-/g, '_')} import main\nif __name__ == '__main__':\n    sys.argv[0] = re.sub(r'(-script\\.pyw|\\.exe)?$', '', sys.argv[0])\n    sys.exit(main())\n`
          : new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0x3e, 0])
    };
  };

  return {
    get: (path) => fixed[path]?.() ?? host.tuning.get(path) ?? binary(path),
    list(path) {
      const prefix = path === '/' ? '/' : `${path}/`;
      const names = Object.keys(fixed)
        .filter(
          (p) => p.startsWith(prefix) && p !== '/' && !p.slice(prefix.length).includes('/') && fixed[p]()
        )
        .map((p) => p.slice(prefix.length));
      if (/bin$/.test(path))
        for (const name of PROGRAM_NAMES) if (binDir(name) === path && host.provides(name)) names.push(name);
      if (path === '/usr/bin' || path === '/usr/sbin')
        for (const name of compiledIn(host, path === '/usr/sbin')) names.push(name);
      return [...new Set([...names, ...host.tuning.list(path)])];
    }
  };
}

const text = (content: string): Node => ({ type: 'file', mode: 0o444, size: 0, content: () => content });

function noise(): Uint8Array {
  const out = new Uint8Array(1 << 18);
  for (let at = 0; at < out.length; at += 65536) crypto.getRandomValues(out.subarray(at, at + 65536));
  return out;
}

function cpuinfo(host: Host): string {
  if (host.kind === 'phone')
    return `${Array.from({ length: 8 }, (_, i) => `processor\t: ${i}\nBogoMIPS\t: 38.40\nFeatures\t: fp asimd evtstrm aes pmull sha1 sha2 crc32 atomics fphp asimdhp\nCPU implementer\t: 0x41\nCPU architecture: 8\n`).join('\n')}\n`;
  const { model, mhz, vendor, cache } = host.cpu;
  return `${Array.from(
    { length: host.vcpus },
    (_, i) =>
      `processor\t: ${i}\nvendor_id\t: ${vendor}\nmodel name\t: ${model}\ncpu MHz\t\t: ${(mhz + rng(`mhz:${i}`).float(0, 900)).toFixed(3)}\ncache size\t: ${cache} KB\nphysical id\t: 0\nsiblings\t: ${host.vcpus}\ncore id\t\t: ${i >> 1}\ncpu cores\t: ${Math.ceil(host.vcpus / 2)}\nflags\t\t: fpu vme de pse tsc msr pae mce cx8 sse sse2 ht syscall nx avx avx2 avx512f sha_ni\n`
  ).join('\n')}\n`;
}

function meminfo(host: Host): string {
  const { total, used, cache: cached } = host.memory();
  const row = (name: string, mib: number): string =>
    `${`${name}:`.padEnd(16)}${String(Math.round(mib * 1024)).padStart(8)} kB\n`;
  return (
    row('MemTotal', total) +
    row('MemFree', total - used - cached) +
    row('MemAvailable', total - used) +
    row('Buffers', cached * 0.04) +
    row('Cached', cached * 0.96) +
    row('SwapTotal', host.swap) +
    row('SwapFree', host.swap)
  );
}

const START_SCRIPT = `#!/bin/bash
set -e  # Exit the script if any statement returns a non-true return value

start_nginx() {
    echo "Starting Nginx service..."
    service nginx start
}

setup_ssh() {
    if [[ $PUBLIC_KEY ]]; then
        echo "Setting up SSH..."
        mkdir -p ~/.ssh
        echo "$PUBLIC_KEY" >> ~/.ssh/authorized_keys
        chmod 700 -R ~/.ssh
        service ssh start
    fi
}

start_jupyter() {
    if [[ $JUPYTER_PASSWORD ]]; then
        echo "Starting Jupyter Lab..."
        mkdir -p /workspace && cd /
        nohup jupyter lab --allow-root --no-browser --port=8888 --ip=* &> /jupyter.log &
        echo "Jupyter Lab started"
    fi
}

start_nginx
echo "Pod Started"
setup_ssh
start_jupyter
echo "Start script(s) finished, pod is ready to use."
sleep infinity
`;

const ROOT_BASHRC = `# ~/.bashrc: executed by bash(1) for non-login shells.

# If not running interactively, don't do anything
[ -z "$PS1" ] && return

# don't put duplicate lines in the history. See bash(1) for more options
HISTCONTROL=ignoredups:ignorespace

# append to the history file, don't overwrite it
shopt -s histappend

# for setting history length see HISTSIZE and HISTFILESIZE in bash(1)
HISTSIZE=1000
HISTFILESIZE=2000

# check the window size after each command and, if necessary,
# update the values of LINES and COLUMNS.
shopt -s checkwinsize

# set a fancy prompt (non-color, unless we know we "want" color)
case "$TERM" in
    xterm-color) color_prompt=yes;;
esac

if [ "$color_prompt" = yes ]; then
    PS1='\${debian_chroot:+($debian_chroot)}\\[\\033[01;32m\\]\\u@\\h\\[\\033[00m\\]:\\[\\033[01;34m\\]\\w\\[\\033[00m\\]\\$ '
else
    PS1='\${debian_chroot:+($debian_chroot)}\\u@\\h:\\w\\$ '
fi
unset color_prompt force_color_prompt

# If this is an xterm set the title to user@host:dir
case "$TERM" in
xterm*|rxvt*)
    PS1="\\[\\e]0;\${debian_chroot:+($debian_chroot)}\\u@\\h: \\w\\a\\]$PS1"
    ;;
*)
    ;;
esac

# enable color support of ls and also add handy aliases
if [ -x /usr/bin/dircolors ]; then
    alias ls='ls --color=auto'
    alias grep='grep --color=auto'
    alias fgrep='fgrep --color=auto'
    alias egrep='egrep --color=auto'
fi

# some more ls aliases
alias ll='ls -alF'
alias la='ls -A'
alias l='ls -CF'

# Alias definitions.
if [ -f ~/.bash_aliases ]; then
    . ~/.bash_aliases
fi
`;

const PROFILE = `# ~/.profile: executed by Bourne-compatible login shells.

if [ "$BASH" ]; then
  if [ -f ~/.bashrc ]; then
    . ~/.bashrc
  fi
fi
`;

/** Real files on a fresh container disk; null makes a directory. */
export function seedFiles(host: Host): Record<string, string | null> {
  const { home, user, name } = host;
  if (host.kind === 'phone') return { ...termuxFiles(home), '/tmp': null };
  const release = host.ubuntu;
  const codename = release === '22.04' ? 'jammy' : release === '20.04' ? 'focal' : 'noble';
  const point = release === '24.04' ? '24.04.3' : release === '22.04' ? '22.04.5' : `${release}.6`;
  const long = `Ubuntu ${point} LTS`;
  const files: Record<string, string | null> = {
    '/etc/hostname': `${name}\n`,
    '/etc/hosts': `127.0.0.1\tlocalhost\n::1\tlocalhost ip6-localhost ip6-loopback\nfe00::0\tip6-localnet\nff00::0\tip6-mcastprefix\nff02::1\tip6-allnodes\nff02::2\tip6-allrouters\n172.18.0.2\t${name}\n`,
    '/etc/resolv.conf': 'nameserver 8.8.8.8\nnameserver 1.1.1.1\n',
    '/etc/os-release': `PRETTY_NAME="${long}"\nNAME="Ubuntu"\nVERSION_ID="${release}"\nVERSION="${point} LTS (${{ jammy: 'Jammy Jellyfish', focal: 'Focal Fossa', noble: 'Noble Numbat' }[codename]})"\nVERSION_CODENAME=${codename}\nID=ubuntu\nID_LIKE=debian\nHOME_URL="https://www.ubuntu.com/"\nSUPPORT_URL="https://help.ubuntu.com/"\nBUG_REPORT_URL="https://bugs.launchpad.net/ubuntu/"\nPRIVACY_POLICY_URL="https://www.ubuntu.com/legal/terms-and-policies/privacy-policy"\nUBUNTU_CODENAME=${codename}\n`,
    '/etc/lsb-release': `DISTRIB_ID=Ubuntu\nDISTRIB_RELEASE=${release}\nDISTRIB_CODENAME=${codename}\nDISTRIB_DESCRIPTION="${long}"\n`,
    '/etc/issue': `${long} \\n \\l\n\n`,
    '/etc/debian_version': `${release === '24.04' ? 'trixie' : 'bookworm'}/sid\n`,
    '/etc/timezone': 'Etc/UTC\n',
    '/etc/shells':
      '# /etc/shells: valid login shells\n/bin/sh\n/usr/bin/sh\n/bin/bash\n/usr/bin/bash\n/bin/rbash\n/usr/bin/rbash\n/usr/bin/dash\n/usr/bin/tmux\n/usr/bin/screen\n',
    '/etc/passwd': `root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin\nbin:x:2:2:bin:/bin:/usr/sbin/nologin\nsys:x:3:3:sys:/dev:/usr/sbin/nologin\nwww-data:x:33:33:www-data:/var/www:/usr/sbin/nologin\nnobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin\nsshd:x:101:65534::/run/sshd:/usr/sbin/nologin\n${user === 'root' ? '' : `${user}:x:1000:1000:${host.personal ? `${user},,,` : playerLabel()}:/home/${user}:/bin/bash\n`}`,
    '/etc/group': `root:x:0:\ndaemon:x:1:\nadm:x:4:${user === 'root' ? '' : user}\nsudo:x:27:${user === 'root' ? '' : user}\nwww-data:x:33:\n${user === 'root' ? '' : `${user}:x:1000:\n`}`,
    '/etc/ssh/sshd_config':
      'Include /etc/ssh/sshd_config.d/*.conf\n\nPort 22\nPermitRootLogin prohibit-password\nPubkeyAuthentication yes\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nUsePAM yes\nX11Forwarding yes\nPrintMotd no\nAcceptEnv LANG LC_*\nSubsystem\tsftp\t/usr/lib/openssh/sftp-server\n',
    '/etc/apt/sources.list.d/ubuntu.sources': `Types: deb\nURIs: http://archive.ubuntu.com/ubuntu/\nSuites: ${codename} ${codename}-updates ${codename}-backports\nComponents: main universe restricted multiverse\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n`,
    '/etc/bash.bashrc': '# System-wide .bashrc file for interactive bash(1) shells.\n',
    '/root/.bashrc': ROOT_BASHRC,
    '/root/.profile': PROFILE,
    '/root/.cache': null,
    '/tmp': null,
    '/home': null,
    '/var/log': null,
    '/var/tmp': null,
    '/var/lib': null,
    '/var/www/html': null
  };
  if (user !== 'root') {
    files[`${home}/.bashrc`] = ROOT_BASHRC.replace('xterm-color) color', 'xterm-color|*-256color) color')
      .replace(
        '# If not running interactively',
        '# see /usr/share/doc/bash/examples/startup-files for examples\n\n# If not running interactively'
      )
      .replace(/ignoredups:ignorespace/, 'ignoreboth');
    files[`${home}/.profile`] = PROFILE;
    files[`${home}/.cache`] = null;
  }
  if (host.kind === 'pod') {
    files['/root/.ssh'] = null;
    files['/jupyter.log'] =
      `[I ${new Date(host.bootedAt || clock.now()).toISOString().replace('T', ' ').slice(0, 23)} ServerApp] Jupyter Server 2.17.0 is running at:\n`;
  }
  if (host.kind === 'notebook') files['/root/.config'] = null;
  if (host.kind === 'owned')
    Object.assign(
      files,
      serverFiles(host, { bashrc: files[`${home}/.bashrc`] ?? ROOT_BASHRC, profile: PROFILE })
    );
  return files;
}

const playerLabel = (): string => {
  const me = getPlayer();
  return me ? `${me.firstName} ${me.lastName},,,` : ',,,';
};
