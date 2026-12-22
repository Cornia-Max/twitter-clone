import { clock } from '@/kernel/clock';
import { basename, dirname, normalizePath, vfs } from '@/kernel/vfs';
import { planOf } from './plans';
import { accountOf, editAccount } from './state';
import type { HostingAccount } from './state';

/** What cPanel's File Manager does with the files of an account, permissions and quota included. */

export const TRASH = '/.trash';
/** cPanel's own list of where things in the trash came from. */
const ORIGIN = '/.cpanel/trash_restore';

export const modeOf = (account: HostingAccount, path: string, dir: boolean): number =>
  account.modes[path] ?? (dir ? (path === '/public_html' ? 0o750 : 0o755) : 0o644);

export function setMode(account: HostingAccount, path: string, mode: number): void {
  editAccount(account.id, (a) => void (a.modes[path] = mode));
}

/** Permissions travel with a file that is moved, and go when it goes. */
function carryModes(account: HostingAccount, from: string, to: string | null): void {
  editAccount(account.id, (a) => {
    for (const [path, mode] of Object.entries(a.modes))
      if (path === from || path.startsWith(`${from}/`)) {
        delete a.modes[path];
        if (to) a.modes[to + path.slice(from.length)] = mode;
      }
  });
}

export class QuotaError extends Error {}

/** Throws when so many more bytes or files do not fit any more. */
export async function needRoom(account: HostingAccount, bytes: number, files = 1): Promise<void> {
  const plan = planOf(accountOf(account.id)?.plan ?? account.plan);
  const tree = await vfs.tree(account.volume);
  const used = tree.reduce((sum, { size }) => sum + size, 0);
  if (plan.diskGb !== null && used + bytes > plan.diskGb * 1e9)
    throw new QuotaError('Disk quota exceeded. Delete some files or upgrade your plan.');
  if (tree.length + files > plan.inodes)
    throw new QuotaError(`Your account cannot hold more than ${plan.inodes.toLocaleString('en-US')} files.`);
}

export async function freeName(volume: string, path: string): Promise<string> {
  const dot = basename(path).lastIndexOf('.');
  const [stem, ending] =
    dot > 0
      ? [path.slice(0, path.length - basename(path).length + dot), basename(path).slice(dot)]
      : [path, ''];
  let free = path;
  for (let n = 1; await vfs.exists(volume, free); n++) free = `${stem}.${n}${ending}`;
  return free;
}

export async function moveTo(account: HostingAccount, from: string, to: string): Promise<void> {
  const target = normalizePath(to);
  if (target === from) return;
  if (target.startsWith(`${from}/`)) throw new Error('A folder cannot be moved into itself.');
  if (await vfs.exists(account.volume, target)) throw new Error(`${target.slice(1)} exists already.`);
  await vfs.move(account.volume, from, target);
  carryModes(account, from, target);
}

export async function copyTo(account: HostingAccount, from: string, to: string): Promise<void> {
  const target = normalizePath(to);
  if (target === from || target.startsWith(`${from}/`)) throw new Error('Choose another folder.');
  const tree = await vfs.tree(account.volume, from);
  const own = await vfs.stat(account.volume, from);
  await needRoom(
    account,
    tree.reduce((sum, { size }) => sum + size, own?.size ?? 0),
    tree.length + 1
  );
  await vfs.copy(account.volume, from, account.volume, target);
}

const origins = async (volume: string): Promise<Record<string, string>> =>
  Object.fromEntries(
    (await vfs.readText(volume, ORIGIN).catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('=') as [string, string])
  );
const saveOrigins = (volume: string, map: Record<string, string>): Promise<void> =>
  vfs.write(
    volume,
    ORIGIN,
    Object.entries(map)
      .map(([name, path]) => `${name}=${path}`)
      .join('\n')
  );

export async function remove(account: HostingAccount, path: string, forGood: boolean): Promise<void> {
  const { volume } = account;
  if (forGood || path.startsWith(`${TRASH}/`)) {
    await vfs.rm(volume, path);
    return carryModes(account, path, null);
  }
  const target = await freeName(volume, `${TRASH}/${basename(path)}`);
  await vfs.move(volume, path, target);
  carryModes(account, path, target);
  await saveOrigins(volume, { ...(await origins(volume)), [basename(target)]: path });
}

export async function restore(account: HostingAccount, path: string): Promise<string> {
  const map = await origins(account.volume);
  const home = map[basename(path)] ?? `/${basename(path)}`;
  const target = await freeName(account.volume, home);
  await vfs.move(account.volume, path, target);
  carryModes(account, path, target);
  delete map[basename(path)];
  await saveOrigins(account.volume, map);
  return target;
}

export async function emptyTrash(account: HostingAccount): Promise<void> {
  if (await vfs.exists(account.volume, TRASH)) await vfs.rm(account.volume, TRASH);
  await saveOrigins(account.volume, {});
}

/** Never leaves the folder it is unpacked into: archives are not to be trusted. */
const inside = (dir: string, name: string): string =>
  normalizePath(`${dir}/${normalizePath(`/${name.replace(/\\/g, '/')}`)}`);

export const isArchive = (name: string): boolean => /\.(zip|tar|tgz|tar\.gz|gz)$/i.test(name);

/** Entries of a tar archive: 512-byte headers, each followed by the file. */
function untar(data: Uint8Array): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const text = (at: number, length: number): string =>
    new TextDecoder().decode(data.subarray(at, at + length)).replace(/\0.*$/s, '');
  for (let at = 0; at + 512 <= data.length;) {
    const name = text(at, 100);
    if (!name) break;
    const size = parseInt(text(at + 124, 12).trim() || '0', 8);
    const kind = text(at + 156, 1);
    const prefix = text(at + 257, 5) === 'ustar' ? text(at + 345, 155) : '';
    const full = prefix ? `${prefix}/${name}` : name;
    if (kind === '5') out[full.endsWith('/') ? full : `${full}/`] = new Uint8Array();
    else if (kind === '0' || kind === '') out[full] = data.slice(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

/** Unpacks an archive into a folder and returns what was written, as the result window lists it. */
export async function extract(account: HostingAccount, path: string, into: string): Promise<string[]> {
  const { volume } = account;
  const { unzipSync, gunzipSync } = await import('fflate');
  const data = await vfs.read(volume, path);
  let entries: Record<string, Uint8Array>;
  try {
    if (/\.zip$/i.test(path)) entries = unzipSync(data);
    else if (/\.tar$/i.test(path)) entries = untar(data);
    else if (/\.(tgz|tar\.gz)$/i.test(path)) entries = untar(gunzipSync(data));
    else entries = { [basename(path).replace(/\.gz$/i, '')]: gunzipSync(data) };
  } catch {
    throw new Error('The archive is damaged or not a real archive.');
  }
  const names = Object.keys(entries).filter((name) => !/(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(name));
  await needRoom(
    account,
    names.reduce((sum, name) => sum + entries[name].length, 0),
    names.length
  );
  const written: string[] = [];
  for (const name of names) {
    const target = inside(into, name);
    if (name.endsWith('/')) await vfs.mkdir(volume, target);
    else await vfs.write(volume, target, entries[name]);
    written.push(target);
  }
  return written;
}

export async function compress(account: HostingAccount, paths: string[], to: string): Promise<void> {
  const { zipSync } = await import('fflate');
  const { volume } = account;
  const files: Record<string, Uint8Array> = {};
  for (const path of paths) {
    const base = dirname(path);
    const cut = base === '/' ? 1 : base.length + 1;
    const own = await vfs.stat(volume, path);
    const list = own?.type === 'dir' ? await vfs.tree(volume, path) : own ? [own] : [];
    for (const entry of list)
      if (entry.type === 'file') files[entry.path.slice(cut)] = await vfs.read(volume, entry.path);
  }
  const data = zipSync(files, { level: 6 });
  await needRoom(account, data.length);
  await vfs.write(volume, to, data);
}

/** A copy of the whole home directory, as cPanel makes it. */
export async function backUp(account: HostingAccount): Promise<string> {
  const now = clock.now();
  const d = new Date(now);
  const file = `/backup-${d.getUTCMonth() + 1}.${d.getUTCDate()}.${d.getUTCFullYear()}_${d.getUTCHours()}-${String(d.getUTCMinutes()).padStart(2, '0')}-${String(d.getUTCSeconds()).padStart(2, '0')}_${account.username}.zip`;
  const parts = (await vfs.list(account.volume, '/')).filter(
    ({ name }) => !/^(backup-.*\.zip|\.trash|tmp)$/.test(name)
  );
  await compress(
    account,
    parts.map(({ path }) => path),
    file
  );
  const bytes = (await vfs.stat(account.volume, file))?.size ?? 0;
  editAccount(account.id, (a) => void a.backups.unshift({ id: file, at: now, bytes, file }));
  return file;
}
