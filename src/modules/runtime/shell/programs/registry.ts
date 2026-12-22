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
  'cat tac rev head tail wc sort shuf uniq comm cut paste join expand column nl fold tr tee split seq yes md5sum sha1sum sha256sum sha512sum base64 xxd hexdump od strings envsubst'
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
  'whoami hostname uname arch nproc uptime w who tty=ttyName date cal sleep timeout nohup watch ps pgrep pkill killall pidof free vmstat top htop bash sh=bash dash=bash env printenv which whereis nice setsid stdbuf time clear reset tput stty lscpu lspci lsblk mount dmesg lsb_release=lsbRelease ss netstat=ss lsof ip ifconfig systemctl service journalctl crontab expr bc factor openssl uuidgen man apropos whatis info neofetch fastfetch=neofetch cowsay reboot shutdown=reboot'
);
group(
  () => import('./users'),
  'id groups getent loginctl sudo su runuser useradd adduser addgroup=adduser usermod userdel deluser=userdel groupadd groupmod groupdel delgroup=groupdel gpasswd newgrp sg nologin passwd chpasswd visudo chown chgrp=chown install'
);
group(() => import('./twins'), 'true=yes false=no echo printf pwd kill test [=bracket');
group(() => import('./net'), 'curl wget ping dig nslookup host=hostCommand traceroute nc');
group(() => import('./ssh'), 'ssh ssh-copy-id=sshCopyId');
group(() => import('./openssh/keygen'), 'ssh-keygen=sshKeygen');
group(() => import('./openssh/agent'), 'ssh-agent=sshAgent ssh-add=sshAdd');
group(() => import('./openssh/copy'), 'scp sftp rsync');
group(() => import('./gpu'), 'nvidia-smi=nvidiaSmi nvtop nvitop=nvtop gpustat nvcc');
group(
  () => import('./packages'),
  'apt apt-get=apt apt-cache=apt dpkg pip pip3=pip uv uvx conda mamba=conda npm npx pnpm=npm yarn=npm node'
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
