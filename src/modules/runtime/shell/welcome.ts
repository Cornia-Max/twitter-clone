import { clock } from '@/kernel/clock';
import { stamp } from './programs/util';
import { motd } from './programs/termux/files';
import type { Host } from './host/host';

const RUNPOD = `
  _____                 _____            _
 |  __ \\               |  __ \\          | |
 | |__) |   _ _ __     | |__) |__   __ _| |
 |  _  / | | | '_ \\    |  ___/ _ \\ / _\` | |
 | | \\ \\ |_| | | | |   | |  | (_) | (_| |_|
 |_|  \\_\\__,_|_| |_|   |_|   \\___/ \\__,_(_)

For detailed documentation and guides, please visit:
\x1b[1;34mhttps://docs.runpod.io/\x1b[0m and \x1b[1;34mhttps://blog.runpod.io/\x1b[0m

`;

/** Says honestly what the page took with it when it was closed. */
function cutOff(host: Host): string {
  const lost = host.cutOff.length ? host.cutOff : host.machine?.cutOff ? [host.machine.cutOff] : [];
  host.cutOff = [];
  if (!lost.length) return '';
  const [it, was, billing] = [
    lost.length > 1 ? 'they' : 'it',
    lost.length > 1 ? 'were' : 'was',
    host.machine?.hourlyCents ? ', and the machine went on running and billing' : ''
  ];
  return `\n[mirrorworld] ${lost.join(', ')} ${was} still running here when Mirrorworld was closed or reloaded. Programs are computed by the device you are holding, so ${it} stopped with the page. What ${it} had saved is on the disk${billing}. Start ${it === 'it' ? 'it' : 'them'} again to go on.\n`;
}

/** What a login prints before the first prompt. */
export async function welcome(host: Host, cols = 80): Promise<string> {
  const { fs, home, machine } = host;
  if (await fs.exists(`${home}/.hushlogin`)) return '';
  if (host.kind === 'phone') {
    const lost = cutOff(host);
    return `${motd(cols, host.environment().TERMUX_VERSION)}${lost && `${lost.trimStart()}\n`}`;
  }
  if (host.kind === 'workspace' || host.kind === 'notebook') return '';

  const before = host.record.lastLogin;
  host.update((r) => void (r.lastLogin = clock.now()));
  const last =
    (before ? `Last login: ${stamp(host, '%a %b %e %H:%M:%S %Y', before)} from 100.64.0.23\n` : '') +
    cutOff(host);
  if (host.kind === 'pod' && machine?.provider === 'runpod') return `${RUNPOD}${last}`;

  const release =
    /PRETTY_NAME="([^"]+)"/.exec(await fs.readText('/etc/os-release').catch(() => ''))?.[1] ??
    'Ubuntu 24.04 LTS';
  const head = `Welcome to ${release} (GNU/Linux ${host.kernel} x86_64)\n\n * Documentation:  https://help.ubuntu.com\n * Management:     https://landscape.canonical.com\n * Support:        https://ubuntu.com/pro\n\n`;
  // The banner of Vast.ai's SSH server comes before anything of the container.
  const banner =
    machine?.provider === 'vast'
      ? 'Welcome to vast.ai. If authentication fails, try again after a few seconds, and double check your ssh key.\nHave fun!\n'
      : '';
  if (host.kind === 'pod')
    return `${banner}${head}This system has been minimized by removing packages and content that are\nnot required on a system that users do not log into.\n\nTo restore this content, you can run the 'unminimize' command.\n${last}`;
  const [disk] = await host.disks();
  const memory = host.memory();
  const facts: [string, string][] = [
    ['System load:', host.loadAverage()[0].toFixed(2)],
    [
      'Usage of /:',
      `${((disk.used / disk.size) * 100).toFixed(1)}% of ${(disk.size / 1024 ** 3).toFixed(2)}GB`
    ],
    ['Memory usage:', `${Math.round((memory.used / memory.total) * 100)}%`],
    ['Processes:', String(host.processList().length)],
    ['Users logged in:', '0']
  ];
  return `${head} System information as of ${stamp(host, '%a %b %e %H:%M:%S %Z %Y', clock.now())}\n\n${facts.map(([k, v]) => `  ${k.padEnd(17)}${v}`).join('\n')}\n\n${last}`;
}
