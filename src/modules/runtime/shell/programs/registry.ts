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
  'cat tac rev head tail wc sort shuf uniq comm cut paste join expand column nl fold tr tee split seq yes md5sum sha1sum sha256sum sha384sum sha512sum base64 xxd hexdump od strings envsubst'
);
group(() => import('./search'), 'grep egrep=grep fgrep=grep rg find xargs');
group(() => import('./sed'), 'sed');
group(() => import('./awk'), 'awk gawk=awk mawk=awk');
group(() => import('./diff'), 'diff cmp patch');
group(() => import('./jq'), 'jq');
group(() => import('./archive'), 'tar gzip gunzip=gzip zcat=gzip zip unzip');
group(() => import('./less'), 'less more=less');
group(
  () => import('./system'),
  'whoami hostname uname arch nproc uptime w who tty=ttyName date cal sleep timeout nohup watch ps pgrep pkill killall pidof free vmstat top htop bash sh=bash dash=bash env printenv which whereis nice setsid stdbuf time clear reset tput stty lscpu lspci lsb_release=lsbRelease ss netstat=ss lsof ip ifconfig expr bc factor openssl uuidgen man apropos whatis info neofetch fastfetch=neofetch cowsay reboot shutdown=reboot'
);
group(
  () => import('./users'),
  'id groups getent loginctl sudo su runuser useradd adduser addgroup=adduser usermod userdel deluser=userdel groupadd groupmod groupdel delgroup=groupdel gpasswd newgrp sg nologin passwd chpasswd visudo chown chgrp=chown install'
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
group(() => import('./twins'), 'true=yes false=no echo printf pwd kill test [=bracket');
group(() => import('./net'), 'curl wget ping dig nslookup host=hostCommand traceroute nc');
group(() => import('./ssh'), 'ssh ssh-copy-id=sshCopyId');
group(() => import('./openssh/keygen'), 'ssh-keygen=sshKeygen');
group(() => import('./openssh/agent'), 'ssh-agent=sshAgent ssh-add=sshAdd');
group(() => import('./openssh/copy'), 'scp sftp rsync');
group(() => import('./gpu'), 'nvidia-smi=nvidiaSmi nvtop nvitop=nvtop gpustat nvcc');
group(
  () => import('./apt'),
  'apt apt-get=apt apt-cache=apt dpkg dpkg-query=dpkgQuery apt-mark=aptMark apt-config=aptConfig apt-key=aptKey add-apt-repository=addAptRepository apt-add-repository=addAptRepository debconf-set-selections=debconfSetSelections update-alternatives=updateAlternatives'
);
group(
  () => import('./packages'),
  'pip pip3=pip uv uvx conda mamba=conda npm npx pnpm=npm yarn=npm node'
);
group(() => import('./termux/apt'), 'pkg=termuxPkg');
group(
  () => import('./termux/commands'),
  'termux-setup-storage=setupStorage termux-reload-settings=reloadSettings termux-open-url=openUrl termux-open=open xdg-open=open termux-wake-lock=wakeLock termux-wake-unlock=wakeUnlock termux-info=info termux-change-repo=changeRepo termux-clipboard-get=clipboardGet termux-clipboard-set=clipboardSet termux-toast=toast termux-vibrate=vibrate termux-notification=notification termux-battery-status=battery'
);
group(
  () => import('./python'),
  'python python3=python ipython jupyter jupyter-lab=jupyter torchrun accelerate deepspeed tensorboard trl transformers=consoleScript lm_eval=consoleScript lm-eval=consoleScript datasets-cli=consoleScript'
);
group(() => import('./docker'), 'docker');
group(() => import('./hub'), 'hf huggingface-cli=hf wandb');
group(() => import('./serve'), 'vllm llama-server=llamaServer llama-cli=llamaCli ollama');
group(() => import('./deploy'), 'vercel vc=vercel stripe');
group(() => import('./nano'), 'nano');
group(() => import('./vim'), 'vim vi=vim');
group(() => import('./mux'), 'tmux screen');
group(() => import('../git'), 'git');

export const findProgram = (name: string): Loader | undefined => programs.get(name);
export const PROGRAM_NAMES: ReadonlySet<string> = new Set(programs.keys());
