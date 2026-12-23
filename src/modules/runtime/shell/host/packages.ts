import type { HostKind } from './host';

/** apt package that brings a command; commands not listed here are part of every system. For Termux see programs/termux/repo.ts. */
export const COMMAND_PACKAGE: Record<string, string> = {
  git: 'git',
  ssh: 'openssh-client',
  scp: 'openssh-client',
  'ssh-keygen': 'openssh-client',
  'ssh-copy-id': 'openssh-client',
  rsync: 'rsync',
  curl: 'curl',
  wget: 'wget',
  nano: 'nano',
  vim: 'vim',
  vi: 'vim',
  tmux: 'tmux',
  screen: 'screen',
  htop: 'htop',
  nvtop: 'nvtop',
  tree: 'tree',
  jq: 'jq',
  zip: 'zip',
  unzip: 'unzip',
  rg: 'ripgrep',
  file: 'file',
  xxd: 'xxd',
  bc: 'bc',
  ping: 'iputils-ping',
  dig: 'bind9-dnsutils',
  nslookup: 'bind9-dnsutils',
  host: 'bind9-dnsutils',
  whois: 'whois',
  traceroute: 'traceroute',
  nc: 'netcat-openbsd',
  neofetch: 'neofetch',
  fastfetch: 'fastfetch',
  docker: 'docker.io',
  node: 'nodejs',
  npm: 'npm',
  npx: 'npm',
  python: 'python3',
  python3: 'python3',
  pip: 'python3-pip',
  pip3: 'python3-pip',
  man: 'man-db',
  figlet: 'figlet',
  cowsay: 'cowsay',
  sudo: 'sudo',
  'llama-server': 'llama.cpp',
  'llama-cli': 'llama.cpp',
  'llama-quantize': 'llama.cpp',
  lspci: 'pciutils',
  numactl: 'numactl',
  'mkfs.xfs': 'xfsprogs',
  xfs_growfs: 'xfsprogs',
  xfs_info: 'xfsprogs',
  'mkfs.vfat': 'dosfstools',
  'mkfs.fat': 'dosfstools',
  parted: 'parted',
  partprobe: 'parted',
  sgdisk: 'gdisk',
  growpart: 'cloud-guest-utils',
  mdadm: 'mdadm',
  pvcreate: 'lvm2',
  vgcreate: 'lvm2',
  vgextend: 'lvm2',
  lvcreate: 'lvm2',
  lvextend: 'lvm2',
  lvremove: 'lvm2',
  vgremove: 'lvm2',
  pvremove: 'lvm2',
  pvs: 'lvm2',
  vgs: 'lvm2',
  lvs: 'lvm2',
  pvdisplay: 'lvm2',
  vgdisplay: 'lvm2',
  lvdisplay: 'lvm2',
  pvscan: 'lvm2',
  vgscan: 'lvm2',
  nvme: 'nvme-cli',
  modprobe: 'kmod',
  rmmod: 'kmod',
  lsmod: 'kmod',
  modinfo: 'kmod',
  depmod: 'kmod',
  cpupower: 'linux-tools-common',
  fuser: 'psmisc',
  killall: 'psmisc',
  pstree: 'psmisc',
  setfacl: 'acl',
  getfacl: 'acl',
  at: 'at',
  atq: 'at',
  atrm: 'at',
  batch: 'at',
  crontab: 'cron',
  dos2unix: 'dos2unix',
  unix2dos: 'dos2unix',
  parallel: 'parallel',
  'add-apt-repository': 'software-properties-common',
  'apt-add-repository': 'software-properties-common',
  lsof: 'lsof',
  netstat: 'net-tools',
  ifconfig: 'net-tools',
  'update-initramfs': 'initramfs-tools',
  'update-grub': 'grub2-common',
  ethtool: 'ethtool',
  iptables: 'iptables',
  'iptables-save': 'iptables',
  'iptables-restore': 'iptables',
  ip6tables: 'iptables',
  'ip6tables-save': 'iptables',
  'ip6tables-restore': 'iptables',
  ufw: 'ufw',
  netplan: 'netplan.io',
  'cloud-init': 'cloud-init',
  gpg: 'gnupg',
  gpg2: 'gnupg',
  gpgconf: 'gnupg',
  make: 'make',
  gmake: 'make',
  gcc: 'gcc',
  cc: 'gcc',
  'gcc-13': 'gcc',
  'g++': 'g++',
  'c++': 'g++',
  'g++-13': 'g++',
  'pkg-config': 'pkg-config',
  pkgconf: 'pkg-config',
  ld: 'binutils',
  ar: 'binutils',
  as: 'binutils',
  nm: 'binutils',
  strip: 'binutils',
  objdump: 'binutils',
  objcopy: 'binutils',
  readelf: 'binutils',
  ranlib: 'binutils',
  'nvidia-ctk': 'nvidia-container-toolkit',
  'nvidia-container-cli': 'nvidia-container-toolkit',
  dcgmi: 'datacenter-gpu-manager',
  'nv-hostengine': 'datacenter-gpu-manager',
  ibstat: 'infiniband-diags',
  ibstatus: 'infiniband-diags',
  ibv_devinfo: 'ibverbs-utils',
  ibv_devices: 'ibverbs-utils',
  'locale-gen': 'locales',
  'update-locale': 'locales',
  'update-ca-certificates': 'ca-certificates',
  needrestart: 'needrestart',
  'unattended-upgrade': 'unattended-upgrades',
  pigz: 'pigz',
  xz: 'xz-utils',
  unxz: 'xz-utils',
  xzcat: 'xz-utils',
  bzip2: 'bzip2',
  bunzip2: 'bzip2',
  bzcat: 'bzip2',
  zstd: 'zstd',
  unzstd: 'zstd',
  zstdcat: 'zstd',
  unpigz: 'pigz',
  less: 'less',
  'python3.12': 'python3',
  'pip3.12': 'python3-pip',
  'ssh-keyscan': 'openssh-client',
  'nc.openbsd': 'netcat-openbsd',
  ping4: 'iputils-ping',
  ping6: 'iputils-ping',
  rnano: 'nano',
  'vim.basic': 'vim',
  'vim.tiny': 'vim',
  lz4: 'lz4',
  unlz4: 'lz4',
  lz4cat: 'lz4',
  sqlite3: 'sqlite3',
  '7z': '7zip',
  '7za': '7zip',
  '7zr': '7zip',
  ts: 'moreutils',
  sponge: 'moreutils',
  pv: 'pv',
  aria2c: 'aria2',
  axel: 'axel',
  yq: 'yq',
  'git-lfs': 'git-lfs',
  'systemd-escape': 'systemd',
  mpstat: 'sysstat',
  iostat: 'sysstat',
  udevadm: 'udev',
  setcap: 'libcap2-bin',
  getcap: 'libcap2-bin',
  sshd: 'openssh-server',
  snap: 'snapd',
  'run-one': 'run-one',
  col: 'bsdextrautils',
  xzgrep: 'xz-utils',
  xzless: 'xz-utils',
  bzgrep: 'bzip2',
  bzless: 'bzip2',
  zstdgrep: 'zstd',
  zstdless: 'zstd'
};

/** Python distributions that install a command. */
export const PIP_COMMANDS: Record<string, string> = {
  accelerate: 'accelerate',
  trl: 'trl',
  transformers: 'transformers',
  lm_eval: 'lm_eval',
  'lm-eval': 'lm_eval',
  'datasets-cli': 'datasets',
  hf: 'huggingface_hub',
  'huggingface-cli': 'huggingface_hub',
  vllm: 'vllm',
  wandb: 'wandb',
  uv: 'uv',
  uvx: 'uv',
  ipython: 'ipython',
  jupyter: 'jupyterlab',
  'jupyter-lab': 'jupyterlab',
  torchrun: 'torch',
  tensorboard: 'tensorboard',
  nvitop: 'nvitop',
  gpustat: 'gpustat',
  deepspeed: 'deepspeed',
  tqdm: 'tqdm'
};

/** Commands that arrive through npm or an installer script; keys of HostRecord.packages. */
export const TOOL_COMMANDS: Record<string, string> = {
  vercel: 'npm:vercel',
  vc: 'npm:vercel',
  pnpm: 'npm:pnpm',
  yarn: 'npm:yarn',
  stripe: 'stripe',
  ollama: 'ollama',
  conda: 'miniconda3',
  mamba: 'miniforge3'
};

const POD =
  'git openssh-client rsync curl wget nano vim tmux unzip zip file xxd python3 python3-pip less sudo pciutils nodejs npm';
export const PREINSTALLED: Record<Exclude<HostKind, 'phone'>, Set<string>> = {
  pod: new Set(POD.split(' ')),
  workspace: new Set(POD.split(' ')),
  notebook: new Set(
    'git openssh-client rsync curl wget unzip zip file xxd python3 python3-pip less sudo nodejs npm vim tmux'.split(
      ' '
    )
  ),
  owned: new Set(
    `${POD} htop screen iputils-ping dnsutils bind9-dnsutils man-db bc netcat-openbsd traceroute xfsprogs dosfstools parted gdisk cloud-guest-utils mdadm lvm2 kmod psmisc acl cron software-properties-common lsof net-tools initramfs-tools grub2-common jq numactl xz-utils bzip2 zstd linux-tools-common ethtool iptables ufw netplan.io cloud-init gnupg locales ca-certificates needrestart unattended-upgrades apt-utils`
      .split(' ')
      .filter((p) => !/^(zip|nodejs|npm)$/.test(p))
  )
};

/** Real packages of the archive with their versions in Ubuntu 24.04 and installed size in kB. */
export const APT: Record<string, { version: string; kb: number; about: string; needs?: string[] }> = {
  git: {
    version: '1:2.43.0-1ubuntu7.3',
    kb: 22300,
    about: 'fast, scalable, distributed revision control system',
    needs: ['git-man', 'liberror-perl']
  },
  'git-lfs': { version: '3.4.1-1ubuntu0.3', kb: 12200, about: 'Git Large File Support' },
  'openssh-client': {
    version: '1:9.6p1-3ubuntu13.14',
    kb: 4300,
    about: 'secure shell (SSH) client, for secure access to remote machines'
  },
  'openssh-server': {
    version: '1:9.6p1-3ubuntu13.14',
    kb: 2100,
    about: 'secure shell (SSH) server, for secure access from remote machines',
    needs: ['openssh-sftp-server']
  },
  openssh: {
    version: '10.2p1-1',
    kb: 6200,
    about: 'Secure shell for logging into a remote machine',
    needs: ['ldns', 'libedit', 'krb5']
  },
  rsync: {
    version: '3.2.7-1ubuntu1.2',
    kb: 780,
    about: 'fast, versatile, remote (and local) file-copying tool'
  },
  curl: {
    version: '8.5.0-2ubuntu10.6',
    kb: 534,
    about: 'command line tool for transferring data with URL syntax',
    needs: ['libcurl4t64']
  },
  wget: { version: '1.21.4-1ubuntu4.1', kb: 980, about: 'retrieves files from the web' },
  nano: { version: '7.2-2ubuntu0.1', kb: 880, about: 'small, friendly text editor inspired by Pico' },
  vim: {
    version: '2:9.1.0016-1ubuntu7.9',
    kb: 4100,
    about: 'Vi IMproved - enhanced vi editor',
    needs: ['vim-runtime', 'libgpm2']
  },
  tmux: {
    version: '3.4-1ubuntu0.1',
    kb: 1100,
    about: 'terminal multiplexer',
    needs: ['libevent-core-2.1-7t64', 'libutempter0']
  },
  screen: {
    version: '4.9.1-1build1',
    kb: 1015,
    about: 'terminal multiplexer with VT100/ANSI terminal emulation'
  },
  htop: {
    version: '3.3.0-4build1',
    kb: 434,
    about: 'interactive processes viewer',
    needs: ['libnl-3-200', 'libnl-genl-3-200']
  },
  nvtop: { version: '3.0.2-1', kb: 195, about: 'Interactive GPU process viewer' },
  tree: { version: '2.1.1-2ubuntu3', kb: 111, about: 'displays an indented directory tree, in color' },
  jq: {
    version: '1.7.1-3ubuntu0.24.04.1',
    kb: 109,
    about: 'lightweight and flexible command-line JSON processor',
    needs: ['libjq1', 'libonig5']
  },
  zip: { version: '3.0-13ubuntu0.2', kb: 540, about: 'Archiver for .zip files' },
  unzip: { version: '6.0-28ubuntu4.1', kb: 384, about: 'De-archiver for .zip files' },
  ripgrep: { version: '14.1.0-1', kb: 4400, about: 'Recursively searches directories for a regex pattern' },
  file: {
    version: '1:5.45-3build1',
    kb: 92,
    about: 'Recognize the type of data in a file using "magic" numbers',
    needs: ['libmagic1t64']
  },
  xxd: { version: '2:9.1.0016-1ubuntu7.9', kb: 290, about: 'tool to make (or reverse) a hex dump' },
  bc: { version: '1.07.1-3ubuntu4', kb: 210, about: 'GNU bc arbitrary precision calculator language' },
  'iputils-ping': {
    version: '3:20240117-1ubuntu0.1',
    kb: 110,
    about: 'Tools to test the reachability of network hosts',
    needs: ['libcap2-bin']
  },
  dnsutils: {
    version: '1:9.18.39-0ubuntu0.24.04.2',
    kb: 18,
    about: 'Transitional package for bind9-dnsutils',
    needs: ['bind9-dnsutils', 'bind9-host', 'bind9-libs']
  },
  'net-tools': { version: '2.10-0.1ubuntu4', kb: 810, about: 'NET-3 networking toolkit' },
  traceroute: {
    version: '1:2.1.5-1',
    kb: 152,
    about: 'Traces the route taken by packets over an IPv4/IPv6 network'
  },
  'netcat-openbsd': { version: '1.226-1ubuntu2', kb: 109, about: 'TCP/IP swiss army knife' },
  neofetch: { version: '7.1.0-4', kb: 353, about: 'Shows Linux System Information with Distribution Logo' },
  fastfetch: {
    version: '2.8.9+dfsg-1',
    kb: 1500,
    about: 'neofetch-like tool for fetching system information'
  },
  'docker.io': {
    version: '28.2.2-0ubuntu1~24.04.1',
    kb: 118000,
    about: 'Linux container runtime',
    needs: ['containerd', 'runc', 'pigz', 'bridge-utils']
  },
  nodejs: {
    version: '18.19.1+dfsg-6ubuntu5',
    kb: 1800,
    about: 'evented I/O for V8 javascript - runtime executable',
    needs: ['libnode109', 'node-acorn', 'libuv1t64']
  },
  npm: {
    version: '9.2.0~ds1-2',
    kb: 2400,
    about: 'package manager for Node.js',
    needs: ['nodejs', 'node-gyp']
  },
  python3: {
    version: '3.14.2-1+noble1',
    kb: 90,
    about: 'interactive high-level object-oriented language (default python3 version)'
  },
  python: {
    version: '3.14.2',
    kb: 48000,
    about: 'Python 3 programming language',
    needs: ['libffi', 'openssl', 'gdbm']
  },
  'python3-pip': {
    version: '24.0+dfsg-1ubuntu1.3',
    kb: 7600,
    about: 'Python package installer',
    needs: ['python3-wheel', 'python3-setuptools']
  },
  'python-pip': {
    version: '25.3',
    kb: 9000,
    about: 'The PyPA recommended tool for installing Python packages'
  },
  'python3-venv': {
    version: '3.14.2-1+noble1',
    kb: 6,
    about: 'venv module for python3',
    needs: ['python3.14-venv']
  },
  'python3.14-venv': {
    version: '3.14.2-1+noble1',
    kb: 1700,
    about: 'Interactive high-level object-oriented language (pyvenv binary, version 3.14)',
    needs: ['python3-pip-whl', 'python3-setuptools-whl']
  },
  'python3-dev': {
    version: '3.14.2-1+noble1',
    kb: 6,
    about: 'header files and a static library for Python',
    needs: ['libpython3-dev', 'python3.14-dev']
  },
  'man-db': {
    version: '2.12.0-4build2',
    kb: 2800,
    about: 'tools for reading manual pages',
    needs: ['groff-base']
  },
  man: { version: '1.14.6', kb: 900, about: 'Man page viewer from the mandoc toolset' },
  figlet: { version: '2.2.5-3', kb: 752, about: 'Make large character ASCII banners out of ordinary text' },
  cowsay: { version: '3.03+dfsg2-8', kb: 93, about: 'configurable talking cow' },
  sudo: {
    version: '1.9.15p5-3ubuntu5.24.04.1',
    kb: 2900,
    about: 'Provide limited super user privileges to specific users'
  },
  'llama.cpp': {
    version: '5882+dfsg-3',
    kb: 46000,
    about: 'LLM inference in C/C++',
    needs: ['libggml0', 'libllama0', 'libgomp1']
  },
  pciutils: { version: '1:3.10.0-2build1', kb: 200, about: 'PCI utilities', needs: ['libpci3'] },
  numactl: { version: '2.0.18-1build1', kb: 90, about: 'NUMA scheduling and memory placement tool' },
  stripe: { version: '1.33.0', kb: 28000, about: 'Stripe CLI utility' },
  less: { version: '590-2ubuntu2.1', kb: 325, about: 'pager program similar to more' },
  ffmpeg: {
    version: '7:6.1.1-3ubuntu5',
    kb: 2300,
    about: 'Tools for transcoding, streaming and playing of multimedia files',
    needs: ['libavcodec60', 'libavformat60', 'libavfilter9']
  },
  'build-essential': {
    version: '12.10ubuntu1',
    kb: 16,
    about: 'Informational list of build-essential packages',
    needs: ['gcc', 'g++', 'make', 'dpkg-dev']
  },
  cmake: {
    version: '3.28.3-1build7',
    kb: 34000,
    about: 'cross-platform, open-source make system',
    needs: ['cmake-data', 'libuv1t64']
  },
  'software-properties-common': {
    version: '0.99.49.3',
    kb: 240,
    about: 'manage the repositories that you install software from'
  },
  'ca-certificates': { version: '20240203', kb: 340, about: 'Common CA certificates' },
  gnupg: { version: '2.4.4-2ubuntu17.4', kb: 420, about: 'GNU privacy guard - a free PGP replacement' },
  nginx: { version: '1.24.0-2ubuntu7.5', kb: 1600, about: 'small, powerful, scalable web/proxy server' },
  libgl1: { version: '1.7.0-1build1', kb: 600, about: 'Vendor neutral GL dispatch library' },
  libsm6: { version: '2:1.2.3-1build3', kb: 60, about: 'X11 Session Management library' },
  ninja: { version: '1.11.1-2', kb: 400, about: 'small build system closest in spirit to Make' },
  aria2: { version: '1.37.0+debian-1build3', kb: 1900, about: 'High speed download utility' }
};
