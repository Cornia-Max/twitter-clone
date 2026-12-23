import { SECOND } from '@/kernel/clock';
import { clusterOf } from './network';
import type { Host } from './host';

const SYSTEM_USERS = `root:x:0:0:root:/root:/bin/bash
daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin
bin:x:2:2:bin:/bin:/usr/sbin/nologin
sys:x:3:3:sys:/dev:/usr/sbin/nologin
sync:x:4:65534:sync:/bin:/bin/sync
games:x:5:60:games:/usr/games:/usr/sbin/nologin
man:x:6:12:man:/var/cache/man:/usr/sbin/nologin
lp:x:7:7:lp:/var/spool/lpd:/usr/sbin/nologin
mail:x:8:8:mail:/var/mail:/usr/sbin/nologin
news:x:9:9:news:/var/spool/news:/usr/sbin/nologin
uucp:x:10:10:uucp:/var/spool/uucp:/usr/sbin/nologin
proxy:x:13:13:proxy:/bin:/usr/sbin/nologin
www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin
backup:x:34:34:backup:/var/backups:/usr/sbin/nologin
list:x:38:38:Mailing List Manager:/var/list:/usr/sbin/nologin
irc:x:39:39:ircd:/run/ircd:/usr/sbin/nologin
_apt:x:42:65534::/nonexistent:/usr/sbin/nologin
nobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin
systemd-network:x:998:998:systemd Network Management:/:/usr/sbin/nologin
systemd-timesync:x:997:997:systemd Time Synchronization:/:/usr/sbin/nologin
dhcpcd:x:100:65534:DHCP Client Daemon,,,:/usr/lib/dhcpcd:/bin/false
messagebus:x:101:102::/nonexistent:/usr/sbin/nologin
systemd-resolve:x:992:992:systemd Resolver:/:/usr/sbin/nologin
polkitd:x:991:991:User for polkitd:/:/usr/sbin/nologin
syslog:x:103:104::/nonexistent:/usr/sbin/nologin
uuidd:x:104:105::/run/uuidd:/usr/sbin/nologin
tcpdump:x:105:107::/nonexistent:/usr/sbin/nologin
sshd:x:106:65534::/run/sshd:/usr/sbin/nologin
`;
const GROUPS = `root:x:0:
daemon:x:1:
bin:x:2:
sys:x:3:
adm:x:4:syslog%
tty:x:5:
disk:x:6:
lp:x:7:
mail:x:8:
news:x:9:
uucp:x:10:
man:x:12:
proxy:x:13:
kmem:x:15:
dialout:x:20:
fax:x:21:
voice:x:22:
cdrom:x:24:%
floppy:x:25:
tape:x:26:
sudo:x:27:%
audio:x:29:
dip:x:30:%
www-data:x:33:
backup:x:34:
operator:x:37:
list:x:38:
irc:x:39:
src:x:40:
shadow:x:42:
utmp:x:43:
video:x:44:%
sasl:x:45:
plugdev:x:46:
staff:x:50:
games:x:60:
users:x:100:
nogroup:x:65534:
systemd-journal:x:999:
systemd-network:x:998:
systemd-timesync:x:997:
input:x:996:
sgx:x:995:
kvm:x:994:
render:x:993:%
messagebus:x:102:
systemd-resolve:x:992:
polkitd:x:991:
_ssh:x:103:
syslog:x:104:
uuidd:x:105:
crontab:x:106:
tcpdump:x:107:
lxd:x:108:%
netdev:x:109:
`;

export const BASH_LOGOUT = `# ~/.bash_logout: executed by bash(1) when login shell exits.

# when leaving the console clear the screen to increase privacy

if [ "$SHLVL" = 1 ]; then
    [ -x /usr/bin/clear_console ] && /usr/bin/clear_console -q
fi
`;

const SUDOERS = `#
# This file MUST be edited with the 'visudo' command as root.
#
# Please consider adding local content in /etc/sudoers.d/ instead of
# directly modifying this file.
#
# See the man page for details on how to write a sudoers file.
#
Defaults	env_reset
Defaults	mail_badpass
Defaults	secure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin"
Defaults	use_pty

# Host alias specification

# User alias specification

# Cmnd alias specification

# User privilege specification
root	ALL=(ALL:ALL) ALL

# Members of the admin group may gain root privileges
%admin ALL=(ALL) ALL

# Allow members of group sudo to execute any command
%sudo	ALL=(ALL:ALL) ALL

# See sudoers(5) for more information on "@include" directives:

@includedir /etc/sudoers.d
`;

/** Modes of seeded files that are not 644 or 755. */
export const SEED_MODES: Record<string, number> = {
  '/etc/shadow': 0o640,
  '/etc/gshadow': 0o640,
  '/etc/sudoers': 0o440,
  '/etc/sudoers.d': 0o750,
  '/etc/sudoers.d/90-cloud-init-users': 0o440,
  '/var/spool/cron/crontabs': 0o1730,
  '/etc/netplan/50-cloud-init.yaml': 0o600,
  '/var/log/auth.log': 0o640,
  '/var/log/syslog': 0o640
};

/** What an Ubuntu server has on its disk beyond any container: accounts, services, start-up, packages. */
export function serverFiles(
  host: Host,
  skeleton: { bashrc: string; profile: string }
): Record<string, string | null> {
  const { user, name, machine } = host;
  const own = user === 'root' ? '' : user;
  const codename = host.ubuntu === '22.04' ? 'jammy' : host.ubuntu === '20.04' ? 'focal' : 'noble';
  const content = (part: string): string => host.storage.content(part)?.uuid ?? '';
  const virtual = !!machine?.vm;
  const label = host.personal ? `${user},,,` : 'Ubuntu';
  const passwd = `${SYSTEM_USERS}${own ? `${own}:x:1000:1000:${label}:/home/${own}:/bin/bash\n` : ''}`;
  const days = Math.floor((host.bootedAt || 0) / (86_400 * SECOND));
  const files: Record<string, string | null> = {
    '/etc/passwd': passwd,
    '/etc/group': `${GROUPS.replace(/(:|syslog)%/g, (_, before: string) => (own ? (before === ':' ? `:${own}` : `${before},${own}`) : before))}${own ? `${own}:x:1000:\n` : ''}`,
    '/etc/shadow': passwd
      .split('\n')
      .filter(Boolean)
      .map(
        (line) =>
          `${line.split(':')[0]}:${line.startsWith('root:') || line.startsWith(`${own}:`) ? '!' : '*'}:${days}:0:99999:7:::\n`
      )
      .join(''),
    '/etc/subuid': own ? `${own}:100000:65536\n` : '',
    '/etc/subgid': own ? `${own}:100000:65536\n` : '',
    '/etc/sudoers': SUDOERS,
    '/etc/sudoers.d/README':
      '#\n# The default /etc/sudoers file created on installation of the\n# package now includes the directive:\n# \n# \t@includedir /etc/sudoers.d\n',
    '/etc/sudoers.d/90-cloud-init-users': own
      ? `# Created by cloud-init v. 25.2-0ubuntu1~${host.ubuntu}.1\n\n# User rules for ${own}\n${own} ALL=(ALL) NOPASSWD:ALL\n`
      : '# Created by cloud-init\n',
    '/etc/skel/.bashrc': skeleton.bashrc,
    '/etc/skel/.profile': skeleton.profile,
    '/etc/skel/.bash_logout': BASH_LOGOUT,
    '/etc/environment':
      'PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/games:/usr/local/games:/snap/bin"\n',
    '/etc/default/locale': 'LANG=en_US.UTF-8\n',
    '/etc/default/grub':
      '# If you change this file, run \'update-grub\' afterwards to update\n# /boot/grub/grub.cfg.\nGRUB_DEFAULT=0\nGRUB_TIMEOUT_STYLE=hidden\nGRUB_TIMEOUT=0\nGRUB_DISTRIBUTOR=`( . /etc/os-release; echo ${NAME:-Ubuntu} ) 2>/dev/null || echo Ubuntu`\nGRUB_CMDLINE_LINUX_DEFAULT="quiet splash"\nGRUB_CMDLINE_LINUX=""\n',
    '/etc/default/useradd': 'SHELL=/bin/sh\n',
    '/etc/login.defs':
      'MAIL_DIR\t/var/mail\nUMASK\t\t022\nHOME_MODE\t0750\nPASS_MAX_DAYS\t99999\nPASS_MIN_DAYS\t0\nPASS_WARN_AGE\t7\nUID_MIN\t\t1000\nUID_MAX\t\t60000\nGID_MIN\t\t1000\nGID_MAX\t\t60000\nUSERGROUPS_ENAB\tyes\nENCRYPT_METHOD\tSHA512\n',
    '/etc/nsswitch.conf':
      'passwd:         files systemd\ngroup:          files systemd\nshadow:         files systemd\ngshadow:        files systemd\n\nhosts:          files dns\nnetworks:       files\n\nprotocols:      db files\nservices:       db files\nethers:         db files\nrpc:            db files\n\nnetgroup:       nis\n',
    '/etc/fstab': virtual
      ? `LABEL=cloudimg-rootfs\t/\t ext4\tdiscard,commit=30,errors=remount-ro\t0 1\n${codename === 'noble' ? 'LABEL=BOOT\t/boot\text4\tdefaults\t0 2\n' : ''}LABEL=UEFI\t/boot/efi\tvfat\tumask=0077\t0 1\n`
      : `# /etc/fstab: static file system information.\n#\n# <file system> <mount point>   <type>  <options>       <dump>  <pass>\nUUID=${content('nvme0n1p2')} / ext4 defaults 0 1\nUUID=${content('nvme0n1p1')} /boot/efi vfat defaults 0 1\n`,
    '/etc/crypttab': '# <target name>\t<source device>\t\t<key file>\t<options>\n',
    '/etc/modules':
      '# /etc/modules: kernel modules to load at boot time.\n#\n# This file contains the names of kernel modules that should be loaded\n# at boot time, one per line. Lines beginning with "#" are ignored.\n',
    '/etc/modules-load.d': null,
    '/etc/modprobe.d/blacklist.conf':
      "# This file lists those modules which we don't want to be loaded by\n# alias expansion, usually so some other driver will be loaded for the\n# device instead.\n",
    '/etc/sysctl.conf':
      '#\n# /etc/sysctl.conf - Configuration file for setting system variables\n# See /etc/sysctl.d/ for additional system variables.\n# See sysctl.conf (5) for information.\n#\n\n#net.ipv4.ip_forward=1\n',
    '/etc/sysctl.d/10-console-messages.conf':
      '\n# the following stops low-level messages on console\nkernel.printk = 4 4 1 7\n',
    '/etc/sysctl.d/10-kernel-hardening.conf': 'kernel.kptr_restrict = 1\n',
    '/etc/sysctl.d/10-magic-sysrq.conf': 'kernel.sysrq = 176\n',
    '/etc/sysctl.d/10-map-count.conf': 'vm.max_map_count=1048576\n',
    '/etc/sysctl.d/10-network-security.conf':
      '\n# Turn on Source Address Verification in all interfaces to\n# prevent some spoofing attacks.\nnet.ipv4.conf.default.rp_filter=2\nnet.ipv4.conf.all.rp_filter=2\n',
    '/etc/sysctl.d/10-ptrace.conf': 'kernel.yama.ptrace_scope = 1\n',
    '/etc/sysctl.d/10-zeropage.conf': 'vm.mmap_min_addr = 65536\n',
    '/etc/security/limits.conf':
      '# /etc/security/limits.conf\n#\n#This file sets the resource limits for the users logged in via PAM.\n#It does not affect resource limits of the system services.\n#\n#<domain>      <type>  <item>         <value>\n#\n\n#*               soft    core            0\n#root            hard    core            100000\n#*               hard    rss             10000\n#@student        hard    nproc           20\n\n# End of file\n',
    '/etc/security/limits.d': null,
    '/etc/pam.d/common-session':
      'session\t[default=1]\t\t\tpam_permit.so\nsession\trequisite\t\t\tpam_deny.so\nsession\trequired\t\t\tpam_permit.so\nsession optional\t\t\tpam_umask.so\nsession\trequired\tpam_unix.so \nsession\toptional\tpam_systemd.so \n',
    '/etc/pam.d/sudo':
      '#%PAM-1.0\n\n# Set up user limits from /etc/security/limits.conf.\nsession    required   pam_limits.so\n\nsession    required   pam_env.so readenv=1 user_readenv=0\nsession    required   pam_env.so readenv=1 envfile=/etc/default/locale user_readenv=0\n\n@include common-auth\n@include common-account\n@include common-session-noninteractive\n',
    '/etc/crontab':
      "# /etc/crontab: system-wide crontab\n# Unlike any other crontab you don't have to run the `crontab'\n# command to install the new version when you edit this file\n# and files in /etc/cron.d. These files also have username fields,\n# that none of the other crontabs do.\n\nSHELL=/bin/sh\n# You can also override PATH, but by default, newer versions inherit it from the environment\n#PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin\n\n# m h dom mon dow user\tcommand\n17 *\t* * *\troot\tcd / && run-parts --report /etc/cron.hourly\n",
    '/etc/cron.d': null,
    '/etc/cron.hourly': null,
    '/etc/cron.daily': null,
    '/etc/cron.weekly': null,
    '/etc/cron.monthly': null,
    '/var/spool/cron/crontabs': null,
    '/etc/systemd/system.conf':
      '#  This file is part of systemd.\n#\n# See systemd-system.conf(5) for details.\n\n[Manager]\n#DefaultLimitNOFILE=1024:524288\n',
    '/etc/systemd/user.conf': '[Manager]\n',
    '/etc/systemd/journald.conf': '[Journal]\n#Storage=auto\n#SystemMaxUse=\n',
    '/etc/systemd/logind.conf': '[Login]\n#KillUserProcesses=no\n',
    '/etc/systemd/resolved.conf': '[Resolve]\n#DNS=\n',
    '/etc/systemd/system/multi-user.target.wants': null,
    '/etc/systemd/system/timers.target.wants': null,
    '/etc/logrotate.conf':
      '# see "man logrotate" for details\n\n# global options do not affect preceding include directives\n\n# rotate log files weekly\nweekly\n\n# use the adm group by default, since this is the owning group\n# of /var/log/.\nsu root adm\n\n# keep 4 weeks worth of backlogs\nrotate 4\n\n# create new (empty) log files after rotating old ones\ncreate\n\n# packages drop log rotation information into this directory\ninclude /etc/logrotate.d\n',
    '/etc/logrotate.d/apt':
      '/var/log/apt/term.log {\n  rotate 12\n  monthly\n  compress\n  missingok\n  notifempty\n}\n',
    '/etc/ld.so.conf': 'include /etc/ld.so.conf.d/*.conf\n\n',
    '/etc/ld.so.conf.d/x86_64-linux-gnu.conf':
      '# Multiarch support\n/usr/local/lib/x86_64-linux-gnu\n/lib/x86_64-linux-gnu\n/usr/lib/x86_64-linux-gnu\n',
    '/etc/profile':
      '# /etc/profile: system-wide .profile file for the Bourne shell (sh(1))\n# and Bourne compatible shells (bash(1), ksh(1), ash(1), ...).\n\nif [ -d /etc/profile.d ]; then\n  for i in /etc/profile.d/*.sh; do\n    if [ -r $i ]; then\n      . $i\n    fi\n  done\n  unset i\nfi\n',
    '/etc/profile.d/01-locale-fix.sh': '# Make sure the locale variables are set to valid values.\n',
    '/etc/machine-id': `${host.journal.machineId}\n`,
    '/etc/locale.gen': '# This file lists locales that you wish to have built.\nen_US.UTF-8 UTF-8\n',
    '/etc/netplan/50-cloud-init.yaml':
      'network:\n  version: 2\n  ethernets:\n    eth0:\n      dhcp4: true\n      dhcp6: false\n',
    '/etc/needrestart/conf.d': null,
    '/etc/needrestart/needrestart.conf':
      "# needrestart - Restart daemons after library updates.\n\n#$nrconf{restart} = 'i';\n",
    '/etc/apt/keyrings': null,
    '/etc/apt/trusted.gpg.d': null,
    '/etc/apt/preferences.d': null,
    '/etc/apt/sources.list':
      codename === 'noble'
        ? '# Ubuntu sources have moved to the /etc/apt/sources.list.d/ubuntu.sources\n# file, which uses the deb822 format.\n'
        : `deb http://archive.ubuntu.com/ubuntu/ ${codename} main restricted universe multiverse\ndeb http://archive.ubuntu.com/ubuntu/ ${codename}-updates main restricted universe multiverse\ndeb http://security.ubuntu.com/ubuntu ${codename}-security main restricted universe multiverse\n`,
    '/etc/apt/apt.conf.d/20auto-upgrades':
      'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n',
    '/etc/apt/apt.conf.d/70debconf':
      '// Pre-configure all packages with debconf before they are installed.\n// If you don\'t like it, comment it out.\nDPkg::Pre-Install-Pkgs {"/usr/sbin/dpkg-preconfigure --apt || true";};\n',
    '/etc/alternatives': null,
    '/etc/udev/rules.d': null,
    '/etc/init.d': null,
    '/etc/cloud/cloud.cfg': 'users:\n  - default\ndisable_root: true\npreserve_hostname: false\n',
    '/etc/cloud/cloud.cfg.d': null,
    '/etc/mdadm/mdadm.conf':
      '# mdadm.conf\n#\n# !NB! Run update-initramfs -u after updating this file.\n# !NB! This will ensure that initramfs has an uptodate copy.\n\n# automatically tag new arrays as belonging to the local system\nHOMEHOST <system>\n\n# instruct the monitoring daemon where to send mail alerts\nMAILADDR root\n\n# definitions of existing MD arrays\n',
    '/var/lib/cloud/instance': null,
    '/var/lib/cloud/data/status.json': '',
    '/var/lib/cloud/scripts/per-boot': null,
    '/var/lib/cloud/scripts/per-instance': null,
    '/var/lib/cloud/scripts/per-once': null,
    '/var/lib/dpkg/lock': '',
    '/var/lib/dpkg/lock-frontend': '',
    '/var/lib/apt/lists/lock': '',
    '/var/lib/apt/lists/partial': null,
    '/var/cache/apt/archives/partial': null,
    '/var/lib/systemd': null,
    '/var/log/apt': null,
    '/var/log/journal': null,
    '/var/log/auth.log': '',
    '/var/log/syslog': '',
    '/var/log/dpkg.log': '',
    '/var/log/unattended-upgrades': null,
    '/var/mail': null,
    '/var/backups': null,
    '/var/spool/mail': null,
    [`/usr/lib/modules/${host.kernel}/kernel/drivers`]: null,
    [`/usr/lib/modules/${host.kernel}/modules.dep`]: '',
    '/usr/lib/systemd/system': null,
    '/usr/lib/x86_64-linux-gnu': null,
    '/usr/lib/sysctl.d': null,
    '/usr/share/keyrings/ubuntu-archive-keyring.gpg': '',
    '/usr/share/doc': null,
    '/usr/share/zoneinfo/UTC': 'TZif2\n',
    '/usr/src': null,
    '/usr/include': null,
    '/usr/local/lib': null,
    '/usr/local/include': null,
    '/usr/local/share': null,
    '/usr/local/src': null,
    '/usr/local/etc': null,
    '/lost+found': null,
    '/snap': null,
    '/run/lock': null,
    '/run/systemd/system': null,
    '/run/user': null,
    [`/boot/vmlinuz-${host.kernel}`]: '',
    [`/boot/initrd.img-${host.kernel}`]: '',
    [`/boot/config-${host.kernel}`]:
      'CONFIG_TRANSPARENT_HUGEPAGE=y\nCONFIG_TCP_CONG_BBR=m\nCONFIG_MD_RAID0=m\nCONFIG_XFS_FS=m\n',
    '/boot/grub': null,
    '/boot/efi/EFI/ubuntu': null,
    [`/etc/hosts`]: `127.0.0.1 localhost\n127.0.1.1 ${name}\n\n# The following lines are desirable for IPv6 capable hosts\n::1 ip6-localhost ip6-loopback\nfe00::0 ip6-localnet\nff00::0 ip6-mcastprefix\nff02::1 ip6-allnodes\nff02::2 ip6-allrouters\n${clusterOf(
      host
    )
      .map((one) => `${one.machine.ssh.host} ${one.name}\n`)
      .join('')}`
  };
  if (own) files[`/home/${own}/.bash_logout`] = BASH_LOGOUT;
  return files;
}
