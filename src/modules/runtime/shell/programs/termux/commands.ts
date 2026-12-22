import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { openUrl as browse, share, toast as showToast } from '@/os/api';
import { copyToClipboard, readClipboard } from '@/ui/terminal/clipboard';
import { dismissNotifications, notify } from '@/world/comms';
import { Fatal, options } from '../../host/proc';
import { termuxRepo } from './repo';
import { MIRRORS } from './apt';
import { chooseFrom } from './menu';
import type { Proc, Program } from '../../host/proc';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** `termux-reload-settings`: the app reads ~/.termux again. */
    'termux.reloadSettings': Record<string, never>;
    /** `termux-setup-storage`: the app asks for Android's permission and answers with 'termux.storageAnswer'. */
    'termux.askStorage': { id: string };
    'termux.storageAnswer': { id: string; granted: boolean };
    'termux.wakeLock': { on: boolean };
  }
}

const PREFIX = '/data/data/com.termux/files/usr';
const usage = (text: string, status = 1): Fatal => new Fatal(text, status, false);
/** `am` takes about as long to start the app's part as Android needs for a new process. */
const broadcast = (p: Proc): Promise<void> => p.sleep(350);

const LINKS: Record<string, string> = {
  shared: '',
  documents: '/Documents',
  downloads: '/Download',
  dcim: '/DCIM',
  pictures: '/Pictures',
  music: '/Music',
  movies: '/Movies',
  podcasts: '/Podcasts',
  audiobooks: '/Audiobooks'
};

export const setupStorage: Program = async (p) => {
  if (p.args.length) {
    p.line(
      'usage: termux-setup-storage\nUse without arguments to ensure storage permission granted\nand symlinks to storage available in $HOME/storage'
    );
    return 0;
  }
  const { fs, home } = p.host;
  const dir = `${home}/storage`;
  if (await fs.isDir(dir)) {
    p.line(
      "\nIt appears that directory '~/storage' already exists.\nThis script is going to rebuild its structure from\nscratch, wiping all dangling files. The actual storage\ncontent IS NOT going to be deleted.\n"
    );
    if (!/y/i.test((await p.ask('Do you want to continue? (y/n) ')) ?? '')) {
      p.line("Aborting configuration and leaving directory '~/storage' intact.");
      return 1;
    }
  }
  await broadcast(p);
  // The script is done; the app asks, and makes the links once it may.
  const id = newId('perm');
  const off = bus.on('termux.storageAnswer', (answer) => {
    if (answer.id !== id) return;
    off();
    if (!answer.granted) return;
    void (async () => {
      if (await fs.exists(dir)) await fs.rm(dir);
      await fs.mkdir(dir, { parents: true });
      for (const [name, folder] of Object.entries(LINKS)) {
        const target = `/storage/emulated/0${folder}`;
        if (folder && !(await fs.exists(target))) await fs.mkdir(target, { parents: true });
        await fs.symlink(target, `${dir}/${name}`);
      }
    })();
  });
  bus.emit('termux.askStorage', { id });
  return 0;
};

export const reloadSettings: Program = async (p) => {
  if (p.args.length)
    return p.line(
      'usage: termux-reload-settings\nUse without arguments to reload settings after modifying any of:\n  ~/.termux/colors.properties\n  ~/.termux/font.ttf \n  ~/.termux/termux.properties'
    );
  await broadcast(p);
  bus.emit('termux.reloadSettings', {});
};

export const openUrl: Program = async (p) => {
  if (p.args.length !== 1 && p.args.length !== 2)
    throw usage('usage: termux-open-url <url> [app_package_or_component]\nOpen an URL for viewing.');
  await broadcast(p);
  browse(p.args[0]);
};

export const open: Program = async (p) => {
  const { opts, rest } = options(p, 'h', {
    send: 'send',
    view: 'view',
    chooser: 'chooser',
    'content-type:': 'type',
    help: 'h'
  });
  if (opts.h || rest.length !== 1)
    return p.line(
      `Usage: ${p.name} [options] path-or-url\nOpen a file or URL in an external app.\n  --send               if the file should be shared for sending\n  --view               if the file should be shared for viewing (default)\n  --chooser            if an app chooser should always be shown\n  --content-type type  specify the content type to use`
    );
  const [name] = rest;
  await broadcast(p);
  if (/^[a-z][a-z0-9+.-]+:/i.test(name)) return browse(name);
  const path = p.path(name);
  const stat = await p.fs.stat(path);
  if (!stat || stat.type === 'dir') return showToast(`Error: cannot find file ${path}`);
  // Android hands the file over; which app takes it is the player's choice.
  const text = /\.(png|jpe?g|gif|webp|mp4|zip|gz|bin|pt|safetensors)$/i.test(path)
    ? ''
    : await p.fs.readText(path);
  await share({ title: stat.name, text: text.slice(0, 100_000) });
};

export const wakeLock: Program = async (p) => {
  if (p.args.length)
    throw usage('usage: termux-wake-lock\nAcquire the Termux wake lock to prevent the CPU from sleeping.');
  await broadcast(p);
  bus.emit('termux.wakeLock', { on: true });
};
export const wakeUnlock: Program = async (p) => {
  if (p.args.length) throw usage('usage: termux-wake-unlock\nRelease the Termux wake lock.');
  await broadcast(p);
  bus.emit('termux.wakeLock', { on: false });
};

/* ---------------------------------------------- termux-api package ------------------------------------------------ */

export const clipboardGet: Program = async (p) => {
  await broadcast(p);
  p.out(await p.race(readClipboard()));
};
export const clipboardSet: Program = async (p) => {
  const text = p.args.length ? p.args.join(' ') : await p.stdin.text();
  await broadcast(p);
  await p.race(copyToClipboard(text));
};
export const toast: Program = async (p) => {
  const { rest } = options(p, 'hsb:c:g:');
  const text = rest.length ? rest.join(' ') : await p.stdin.text();
  await broadcast(p);
  showToast(text.trim());
};
export const vibrate: Program = async (p) => {
  const { opts } = options(p, 'hd:f');
  await broadcast(p);
  if ('vibrate' in navigator) navigator.vibrate(Number(opts.d ?? 1000));
};
export const notification: Program = async (p) => {
  const { opts } = options(p, 'ht:c:i:', { 'title:': 't', 'content:': 'c', 'id:': 'i', help: 'h' });
  const body = typeof opts.c === 'string' ? opts.c : p.stdin.isTty ? '' : (await p.stdin.text()).trim();
  await broadcast(p);
  const group = `termux-api-${typeof opts.i === 'string' ? opts.i : newId('n')}`;
  dismissNotifications((n) => n.appId === 'terminal' && n.group === group);
  notify({ appId: 'terminal', title: String(opts.t ?? ''), body, group });
};
export const battery: Program = async (p) => {
  await broadcast(p);
  const manager = (
    navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> }
  ).getBattery;
  const now = await p.race(manager?.call(navigator).catch(() => undefined) ?? Promise.resolve(undefined));
  const percentage = Math.round((now?.level ?? 1) * 100);
  p.line(
    JSON.stringify(
      {
        health: 'GOOD',
        percentage,
        plugged: now?.charging === false ? 'UNPLUGGED' : 'PLUGGED_AC',
        status: now?.charging === false ? 'DISCHARGING' : percentage === 100 ? 'FULL' : 'CHARGING'
      },
      null,
      2
    )
  );
};

/* ----------------------------------------------------- information ------------------------------------------------ */

export const info: Program = async (p) => {
  if (p.args.some((a) => a !== '--no-set-clipboard'))
    return p.line(
      'usage: termux-info [--no-set-clipboard]\nProvides information about Termux, and the current system. Helpful for debugging.'
    );
  const sources = (await p.fs.readText(`${PREFIX}/etc/apt/sources.list`).catch(() => '')).trim();
  const { packages } = await p.race(termuxRepo());
  const abis = 'arm64-v8a,armeabi-v7a,armeabi';
  const text = `Termux Variables:\nTERMUX_APP_PACKAGE_MANAGER=apt\nTERMUX_VERSION=${p.env.TERMUX_VERSION}\nPackages CPU architecture:\naarch64\nSubscribed repositories:\n# sources.list [legacy]\n${sources}\nUpdatable packages:\nAll packages up to date\ntermux-tools version:\n${packages.get('termux-tools')?.version ?? ''}\nAndroid version:\n16\nKernel build information:\nLinux localhost ${p.host.kernel} aarch64 Android\nDevice manufacturer:\nGoogle\nDevice model:\nPixel 10 Pro\nSupported ABIs:\nSUPPORTED_ABIS: ${abis}\nSUPPORTED_32_BIT_ABIS: armeabi-v7a,armeabi\nSUPPORTED_64_BIT_ABIS: arm64-v8a\nLD Variables:\nLD_LIBRARY_PATH=\nLD_PRELOAD=${PREFIX}/lib/libtermux-exec-ld-preload.so`;
  p.line(text);
  if (!p.args.length && p.isTty) await copyToClipboard(text);
};

const REGIONS: [name: string, about: string, folder: string][] = [
  ['All mirrors', 'All in the entire world', 'all'],
  ['Mirrors in Asia', 'All in Asia (excl. Chinese Mainland and Russia)', 'asia'],
  ['Mirrors in Chinese Mainland', 'All in Chinese Mainland', 'chinese_mainland'],
  ['Mirrors in Europe', 'All in Europe', 'europe'],
  ['Mirrors in North America', 'All in North America', 'north_america'],
  ['Mirrors in Oceania', 'All in Oceania', 'oceania'],
  ['Mirrors in Russia', 'All in Russia', 'russia'],
  ['Mirrors in South America', 'All in South America', 'south_america']
];

export const changeRepo: Program = async (p) => {
  if (/^--?help$/.test(p.args[0] ?? ''))
    return p.line(
      'Script for choosing a group of mirrors to use.\nAll mirrors are listed at\nhttps://github.com/termux/termux-packages/wiki/Mirrors'
    );
  if (p.args.length)
    p.line(
      'Usage: termux-change-repo\n\ntermux-change-repo is a utility used to simplify which mirror(s)\npkg (our apt wrapper) should use.'
    );
  const title = 'termux-change-repo';
  const kind = await chooseFrom(p, title, 'Do you want to choose a mirror group or a single mirror?', [
    ['Mirror group', 'Rotate between several mirrors (recommended)'],
    ['Single mirror', 'Choose a single mirror to use']
  ]);
  if (kind === null) return 0;
  let folder: string;
  let said: string;
  if (kind === 0) {
    const chosen = await chooseFrom(
      p,
      title,
      'Which group of mirrors do you want to use?',
      REGIONS.map(([name, about]) => [name, about])
    );
    if (chosen === null) return 0;
    const [name, about, path] = REGIONS[chosen];
    folder = path;
    said = `${name}${path === 'asia' ? about.slice(about.indexOf(' (')) : ''} selected`;
  } else {
    const { mirrors } = await p.race(termuxRepo());
    const rank = (name: string): number => ['default', 'packages.termux.dev'].indexOf(name) + 1 || 9;
    const list = [...mirrors].sort((a, b) => rank(a.name) - rank(b.name));
    const chosen = await chooseFrom(
      p,
      title,
      'Which mirror do you want to use?',
      list.map((m) => [
        m.name,
        m.about.replace('Mirror by ', 'M: ').replace('. Hosted in ', '. ').replace(/\.$/, '')
      ])
    );
    if (chosen === null) return 0;
    const mirror = list[chosen];
    folder = mirror.group === '.' ? mirror.name : `${mirror.group}/${mirror.name}`;
    said = `Mirror '${mirror.url}' selected`;
  }
  p.line(`[*] ${said}`);
  await p.fs.mkdir(MIRRORS.slice(0, MIRRORS.lastIndexOf('/')), { parents: true });
  if (await p.fs.stat(MIRRORS, { follow: false })) await p.fs.rm(MIRRORS);
  await p.fs.symlink(`${PREFIX}/etc/termux/mirrors/${folder}`, MIRRORS);
  p.line('[*] pkg --check-mirror update');
  return p.exec(['pkg', '--check-mirror', 'update']);
};
