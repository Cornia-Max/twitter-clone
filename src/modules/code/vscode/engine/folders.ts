import { containerVolume } from '@/contracts/runtime';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { basename, normalizePath, vfs } from '@/kernel/vfs';
import { findRepo, fullNameOf } from '../../github/engine/state';
import { input, notice, patchNotice } from './ask';
import { code, live, log } from './state';
import type { Machine } from '@/contracts/compute';
import type { Folder } from './types';

/** Projects that live in the editor's own storage; a shell sees them under /workspace. */
export const LOCAL = 'vscode';
export const PHONE = 'phone';
export const TERMUX = containerVolume(PHONE);
export const TERMUX_HOME = '/data/data/com.termux/files/home';

export const localFolder = (root: string): Folder => ({
  id: `${LOCAL}:${root}`,
  name: basename(root) || 'workspace',
  volume: LOCAL,
  root,
  mount: '/workspace',
  user: 'root',
  host: 'vscode'
});
/** Any disk by name, as other apps link to it. */
export function volumeFolder(volume: string, root = '/', name?: string): Folder {
  if (volume === LOCAL) return localFolder(root);
  if (volume === PHONE)
    return {
      id: `${volume}:${root}`,
      name: name ?? (basename(root) || 'Internal storage'),
      volume,
      root,
      mount: '/storage/emulated/0',
      user: 'u0_a287',
      host: 'localhost'
    };
  if (volume === TERMUX)
    return {
      id: `${volume}:${root}`,
      name: name ?? (basename(root) || 'Termux'),
      volume,
      root,
      mount: '',
      user: 'u0_a287',
      host: 'localhost'
    };
  return {
    id: `${volume}:${root}`,
    name: name ?? (basename(root) || volume.replace(/^[a-z]+_/, '')),
    volume,
    root,
    mount: '/workspace',
    user: 'root',
    host: volume.replace(/_/g, '-')
  };
}
export const machineFolder = (machine: Machine, root = '/'): Folder => ({
  id: `${machine.id}:${root}`,
  name: basename(root) || (machine.kind === 'notebook' ? 'content' : 'workspace'),
  volume: machine.volume,
  root,
  machineId: machine.id,
  mount: machine.kind === 'notebook' ? '/content' : '/workspace',
  user: machine.ssh.user,
  host: machine.ssh.host,
  remote: machine.name
});

/** Where a shell finds a file of the folder. */
export const shellPath = (folder: Folder, path = folder.root): string =>
  normalizePath(`${folder.mount}/${path}`);
export const relative = (folder: Folder, path: string): string =>
  folder.root === '/' ? path.slice(1) : path.slice(folder.root.length + 1);
export const inFolder = (folder: Folder, path: string): string => normalizePath(`${folder.root}/${path}`);

export const machineOf = (folder: Folder | null): Machine | undefined =>
  folder?.machineId ? tryService('compute')?.machine(folder.machineId) : undefined;
/** Why a remote folder cannot be used right now, or null. */
export function trouble(folder: Folder | null): string | null {
  if (!folder?.machineId) return null;
  const machine = machineOf(folder);
  if (!machine || machine.status === 'terminated') return `${folder.remote} does not exist any more.`;
  if (machine.status === 'running' || machine.status === 'degraded') return null;
  return `${folder.remote} is ${machine.status}.`;
}

export function openFolder(folder: Folder | null): void {
  code.set((s) => {
    s.folder = folder;
    if (!folder) return;
    s.recent = [folder, ...s.recent.filter(({ id }) => id !== folder.id)];
    s.layouts[folder.id] ??= { groups: [{ tabs: [], active: null }], focused: 0, open: [] };
    s.side = 'explorer';
    s.sideOpen = true;
  });
  const empty = !!folder && !code.get().layouts[folder.id].groups.some(({ tabs }) => tabs.length);
  live.set((s) => {
    s.cursor = null;
    // On a phone the files lie behind a button; somebody who has just opened a folder wants to see them.
    s.drawer = empty;
  });
}
export const forgetFolder = (id: string): void =>
  code.set((s) => void (s.recent = s.recent.filter((one) => one.id !== id)));

const names = async (): Promise<string[]> =>
  (await vfs.list(LOCAL).catch(() => [])).filter(({ type }) => type === 'dir').map(({ name }) => name);
export const localFolders = async (): Promise<Folder[]> =>
  (await names()).map((name) => localFolder(`/${name}`));

export const nameProblem = (name: string): string | null =>
  !name.trim()
    ? 'A file or folder name must be provided.'
    : /[\\:*?"<>|]/.test(name) || name.split('/').some((part) => part === '..')
      ? `The name ${name} is not valid as a file or folder name. Please choose a different name.`
      : null;

export async function newProject(): Promise<void> {
  const taken = await names();
  const name = await input({
    title: 'New Folder',
    placeholder: 'my-project',
    prompt: 'Name of the folder',
    problem: (text) =>
      nameProblem(text) ??
      (taken.includes(text.trim())
        ? `A folder ${text.trim()} already exists.`
        : text.includes('/')
          ? 'One folder, please.'
          : null)
  });
  if (!name) return;
  await vfs.mkdir(LOCAL, `/${name.trim()}`);
  openFolder(localFolder(`/${name.trim()}`));
}

/** `git clone` in the editor's own storage, by the shell's git: public, private and mirrored repositories alike. */
export async function cloneRepo(address: string): Promise<Folder | null> {
  const short = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(address.trim())?.[1];
  const url = short ? `https://github.com/${short}.git` : address.trim();
  const stem = basename(url.replace(/\/$/, '')).replace(/\.git$/, '') || newId('repo');
  const taken = await names();
  if (short && taken.includes(stem)) {
    const config = await vfs.readText(LOCAL, `/${stem}/.git/config`).catch(() => '');
    if (config.toLowerCase().includes(`github.com/${short.toLowerCase()}`)) {
      const known = localFolder(`/${stem}`);
      openFolder(known);
      return known;
    }
  }
  let name = stem;
  for (let n = 1; taken.includes(name); n++) name = `${stem}-${n}`;
  const { signedIn } = await import('./credentials');
  const repo = short ? findRepo(short) : undefined;
  if (repo?.private && !(await signedIn(localFolder('/')))) return null;
  const id = notice(`Cloning git repository "${url}"…`, { source: 'Git', busy: true });
  const { sh } = await import('./sh');
  await vfs.mkdir(LOCAL, '/');
  const folder = localFolder(`/${name}`);
  const done = await sh(localFolder('/'), `git clone ${url} ${name}`);
  log('Git', `> git clone ${url} ${name}\n${done.out}${done.err}`);
  if (done.exit !== 0) {
    patchNotice(id, (n) => {
      n.busy = false;
      n.severity = 'error';
      n.text = done.err.trim().split('\n').at(-1) || 'git clone failed.';
      n.actions = [{ label: 'Try Again', run: () => void cloneRepo(address) }];
    });
    return null;
  }
  patchNotice(id, (n) => {
    n.busy = false;
    n.hidden = true;
    n.text = `Cloned ${short ?? url}.`;
  });
  openFolder(folder);
  return folder;
}

/** What a link of another app asks for. */
export async function follow(params: URLSearchParams): Promise<string | null> {
  const clone = params.get('clone');
  const volume = params.get('volume');
  const machineId = params.get('machine');
  const open = params.get('open');
  let folder: Folder | null = null;
  if (clone) folder = await cloneRepo(clone);
  else if (machineId) {
    const machine = tryService('compute')?.machine(machineId);
    if (!machine) {
      notice('That machine does not exist any more.', { severity: 'error', source: 'Remote - SSH' });
      return null;
    }
    folder = machineFolder(machine);
  } else if (volume?.startsWith('gh_')) {
    // The disk of a repository is GitHub's side of it. Work happens in a clone, as everywhere.
    const { allRepos } = await import('../../github/engine/state');
    const repo = allRepos().find((one) => one.volume === volume);
    folder = repo ? await cloneRepo(fullNameOf(repo)) : null;
  } else if (volume) folder = volumeFolder(volume, normalizePath(params.get('folder') ?? '/'));
  if (!folder) return null;
  if (!clone && !volume?.startsWith('gh_')) openFolder(folder);
  return open ? inFolder(folder, open) : null;
}
