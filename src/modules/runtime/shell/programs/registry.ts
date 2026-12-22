import type { Program } from '../host/proc';

type Loader = () => Promise<Program>;
const programs = new Map<string, Loader>();

/** Registers commands whose program is the export of the same name, or of the name after '='. Modules load on first use. */
function group<M extends object>(load: () => Promise<M>, commands: string): void {
  for (const item of commands.split(' ')) {
    const [command, name = command] = item.split('=');
    programs.set(command, async () => (await load())[name as keyof M] as Program);
  }
}

group(
  () => import('./files'),
  'ls dir=ls vdir=ls tree cp mv rm mkdir rmdir touch ln chmod stat du df file readlink realpath basename=basenameCommand dirname=dirnameCommand mktemp truncate dd dircolors sync'
);
group(
  () => import('./text'),
  'cat tac rev head tail wc sort shuf uniq comm cut paste join expand unexpand column nl fold tr tee split seq yes md5sum sha1sum sha256sum sha384sum sha512sum base64 xxd hexdump hd=hexdump od strings envsubst'
);
group(() => import('./search'), 'grep egrep=grep fgrep=grep rgrep=grep rg find xargs');
group(() => import('./sed'), 'sed');
group(() => import('./perl'), 'perl');
group(() => import('./awk'), 'awk gawk=awk mawk=awk');
group(() => import('./diff'), 'diff cmp patch');
group(() => import('./jq'), 'jq');
group(() => import('./archive'), 'tar gzip gunzip=gzip zcat=gzip pigz=gzip unpigz=gzip zip unzip');
group(
  () => import('./packers'),
  'xz=packer unxz=packer xzcat=packer bzip2=packer bunzip2=packer bzcat=packer zstd=packer unzstd=packer zstdcat=packer'
);
group(() => import('./less'), 'less more=less');
group(
  () => import('./system'),
  'whoami hostname uname arch nproc uptime w who tty=ttyName date cal sleep timeout nohup watch ps pgrep pkill killall pidof free vmstat top htop bash sh=bash dash=bash env printenv which whereis nice setsid stdbuf time clear reset tput stty lscpu lspci lsb_release=lsbRelease ss netstat=ss lsof ifconfig expr bc factor uuidgen man apropos whatis info neofetch fastfetch=neofetch cowsay reboot shutdown=reboot poweroff=reboot halt=reboot'
);
group(
  () => import('./users'),
  'id groups getent loginctl sudo su runuser useradd adduser addgroup=adduser usermod userdel deluser=userdel groupadd groupmod groupdel delgroup=groupdel gpasswd newgrp sg nologin chage chsh passwd chpasswd visudo chown chgrp=chown install'
);
group(
  () => import('./storage'),
  'lsblk blkid findmnt mountpoint mount umount mkfs mkfs.ext4=mkfsExt4 mkfs.ext3=mkfsExt3 mkfs.ext2=mke2fs mke2fs mkfs.xfs=mkfsXfs mkfs.vfat=mkfsVfat mkfs.fat=mkfsVfat tune2fs e2label resize2fs fsck fsck.ext4=fsck e2fsck=fsck xfs_growfs=xfsGrowfs fstrim wipefs parted partprobe fdisk sgdisk growpart mdadm pvcreate vgcreate vgextend lvcreate lvextend lvremove vgremove pvremove pvs=lvmList vgs=lvmList lvs=lvmList pvdisplay=lvmList vgdisplay=lvmList lvdisplay=lvmList pvscan=lvmList vgscan=lvmList losetup mkswap swapon swapoff blockdev nvme update-initramfs=updateInitramfs'
);
group(
  () => import('./systemd'),
  'systemctl journalctl logger dmesg systemd-run=systemdRun systemd-analyze=systemdAnalyze systemd-detect-virt=systemdDetectVirt systemd-cat=systemdCat systemd-notify=systemdNotify systemd-tmpfiles=systemdTmpfiles hostnamectl timedatectl localectl service crontab at atq=at atrm=at batch=at'
);
group(
  () => import('./filesmore'),
  'flock fallocate link unlink shred run-parts=runParts namei lsattr chattr getfacl setfacl cksum sum fmt csplit tsort numfmt iconv dos2unix unix2dos=dos2unix pr getopt getconf parallel script'
);
group(
  () => import('./kernel'),
  'sysctl modprobe rmmod lsmod modinfo depmod taskset numactl ionice renice chrt prlimit cpupower fuser update-grub=updateGrub hwclock'
);
group(
  () => import('./more'),
  'locale-gen=localeGen update-locale=updateLocale locale update-ca-certificates=updateCaCertificates update-rc.d=updateRcD invoke-rc.d=invokeRcD dpkg-reconfigure=dpkgReconfigure needrestart unattended-upgrade=unattendedUpgrade last logname hostid dnsdomainname pstree pwdx b2sum sha224sum shasum base32 zgrep=zfile zegrep=zfile zfgrep=zfile zless=zfile zmore=zfile zdiff=zfile zcmp=zfile xzgrep=zfile bzgrep=zfile zstdgrep=zfile xzless=zfile bzless=zfile zstdless=zfile'
);
group(
  () => import('./netadmin'),
  'ip ethtool iptables iptables-save=iptables iptables-restore=iptables ip6tables=iptables ip6tables-save=iptables ip6tables-restore=iptables ufw resolvectl netplan networkctl'
);
group(() => import('./gpg'), 'gpg gpg2=gpg gpgconf');
group(() => import('./openssl'), 'openssl');
group(() => import('./lz4'), 'lz4 unlz4=lz4 lz4cat=lz4');
group(() => import('./sqlite'), 'sqlite3');
group(() => import('./seven-zip'), '7z=sevenZip 7za=sevenZip 7zr=sevenZip');
group(
  () => import('./extras'),
  'mkfifo mknod setcap getcap sponge ts pv col aria2c axel yq git-lfs=gitLfs systemd-escape=systemdEscape mpstat iostat udevadm wall mesg sshd snap setarch=passOn linux64=passOn x86_64=passOn systemd-inhibit=passOn run-one=passOn'
);
group(() => import('./cloud'), 'cloud-init=cloudInit');
group(() => import('./make'), 'make gmake=make');
group(
  () => import('./build'),
  'gcc g++=gcc cc=gcc c++=gcc gcc-13=gcc g++-13=gcc cmake ninja pkg-config=pkgConfig pkgconf=pkgConfig ld=binutils ar=binutils as=binutils nm=binutils strip=binutils objdump=binutils objcopy=binutils readelf=binutils ranlib=binutils ldd ldconfig'
);
group(
  () => import('./gputools'),
  'nvidia-ctk=nvidiaCtk nvidia-container-cli=nvidiaContainerCli nvidia-persistenced=nvidiaPersistenced nvidia-modprobe=nvidiaModprobe nvidia-bug-report.sh=nvidiaBugReport nv-hostengine=nvHostengine dcgmi ibstat=ibv ibstatus=ibv ibv_devinfo=ibv ibv_devices=ibv rdma=ibv'
);
group(() => import('./twins'), 'true=yes false=no echo printf pwd kill test [=bracket');
group(
  () => import('./net'),
  'curl wget ping dig nslookup host=hostCommand traceroute nc nc.openbsd=nc ping4=ping ping6=ping'
);
group(() => import('./ssh'), 'ssh ssh-copy-id=sshCopyId sshpass');
group(() => import('./openssh/keygen'), 'ssh-keygen=sshKeygen ssh-keyscan=sshKeyscan');
group(() => import('./openssh/agent'), 'ssh-agent=sshAgent ssh-add=sshAdd');
group(() => import('./openssh/copy'), 'scp sftp rsync');
group(() => import('./gpu'), 'nvidia-smi=nvidiaSmi nvtop nvitop=nvtop gpustat nvcc');
group(
  () => import('./apt'),
  'apt apt-get=apt apt-cache=apt dpkg dpkg-query=dpkgQuery apt-mark=aptMark apt-config=aptConfig apt-key=aptKey add-apt-repository=addAptRepository apt-add-repository=addAptRepository debconf-set-selections=debconfSetSelections update-alternatives=updateAlternatives'
);
group(
  () => import('./packages'),
  'pip pip3=pip pip3.12=pip uv uvx conda mamba=conda npm npx pnpm=npm yarn=npm node nodejs=node'
);
group(() => import('./termux/apt'), 'pkg=termuxPkg');
group(
  () => import('./termux/commands'),
  'termux-setup-storage=setupStorage termux-reload-settings=reloadSettings termux-open-url=openUrl termux-open=open xdg-open=open termux-wake-lock=wakeLock termux-wake-unlock=wakeUnlock termux-info=info termux-change-repo=changeRepo termux-clipboard-get=clipboardGet termux-clipboard-set=clipboardSet termux-toast=toast termux-vibrate=vibrate termux-notification=notification termux-battery-status=battery'
);
group(
  () => import('./python'),
  'python python3=python python3.12=python ipython jupyter jupyter-lab=jupyter torchrun accelerate deepspeed tensorboard trl transformers=consoleScript lm_eval=consoleScript lm-eval=consoleScript datasets-cli=consoleScript'
);
group(() => import('./docker'), 'docker');
group(() => import('./hub'), 'hf huggingface-cli=hf wandb');
group(() => import('./serve'), 'vllm llama-server=llamaServer llama-cli=llamaCli ollama');
group(() => import('./deploy'), 'vercel vc=vercel stripe');
group(() => import('./nano'), 'nano rnano=nano');
group(() => import('./vim'), 'vim vi=vim vim.basic=vim vim.tiny=vim');
group(() => import('./mux'), 'tmux screen');
group(() => import('../git'), 'git');

export const findProgram = (name: string): Loader | undefined => programs.get(name);
export const PROGRAM_NAMES: ReadonlySet<string> = new Set(programs.keys());
