import { dirname } from '@/kernel/vfs';
import { FsError } from './errors';
import type { Fs, Stat } from './fs';
import type { Host } from './host';

type Want = 'r' | 'w' | 'x';
const BIT = { r: 4, w: 2, x: 1 } as const;

/** Whether the mode, the owner, the group and the access list of a file allow this to a user who is not root. */
function allows(host: Host, stat: Stat, user: string, want: Want): boolean {
  const { mode, owner, group, path } = stat;
  if (owner === user) return !!((mode >> 6) & BIT[want]);
  const groups = host.accounts.groupsOf(user).map(({ name }) => name);
  for (const entry of host.fs.noted(path).acl ?? []) {
    const [kind, who, bits] = entry.split(':');
    if (kind === 'user' ? who === user : kind === 'group' && groups.includes(who)) return bits.includes(want);
  }
  return !!((mode >> (groups.includes(group) ? 3 : 0)) & BIT[want]);
}

const guards = new WeakMap<Host, Map<string, Fs>>();

/** The files of a machine as this user may use them. On a server only root may do everything, as on Linux. */
export function filesFor(host: Host, user = host.user): Fs {
  if (host.kind !== 'owned' || host.personal || host.accounts.user(user)?.uid === 0 || user === 'root')
    return host.fs;
  let known = guards.get(host);
  if (!known) guards.set(host, (known = new Map()));
  let fs = known.get(user);
  if (!fs) known.set(user, (fs = guard(host, user)));
  return fs;
}

const masks = new WeakMap<Fs, Map<number, Fs>>();
/** The same files for somebody who set a umask: what is new gets less than the usual rights. */
export function withMask(fs: Fs, mask: number): Fs {
  if (mask === 0o022) return fs;
  let known = masks.get(fs);
  if (!known) masks.set(fs, (known = new Map()));
  let own = known.get(mask);
  if (own) return own;
  own = Object.create(fs) as Fs;
  known.set(mask, own);
  const making = async (path: string, mode: number, change: () => Promise<void>): Promise<void> => {
    const there = fs.streams.has(path) || (await fs.base.exists(path));
    await change();
    if (!there && !fs.isSink(path)) await fs.base.chmod(path, mode & ~mask);
  };
  own.write = (path, data) => making(path, 0o666, () => fs.write(path, data));
  own.append = (path, data) => making(path, 0o666, () => fs.append(path, data));
  own.create = (path) => making(path, 0o666, () => fs.create(path));
  own.mkdir = (path, options) => making(path, 0o777, () => fs.mkdir(path, options));
  return own;
}

function guard(host: Host, user: string): Fs {
  const { fs: base } = host;
  const own = Object.create(base) as Fs;

  /** Every directory on the way has to let the user through. */
  const reach = async (path: string): Promise<void> => {
    for (let dir = dirname(path); dir !== '/'; dir = dirname(dir)) {
      const stat = await base.stat(dir);
      if (stat && !allows(host, stat, user, 'x')) throw new FsError('EACCES', path);
    }
  };
  const check = async (path: string, want: Want): Promise<Stat | null> => {
    if (base.streams.has(path)) return null;
    const real = base.real(path);
    await reach(real);
    const stat = await base.stat(real);
    if (stat && !allows(host, stat, user, want)) throw new FsError('EACCES', path);
    return stat;
  };
  /** To make, rename or remove something is to write to the directory it is in. */
  const checkParent = async (path: string, removing = false): Promise<void> => {
    const real = base.real(path, false);
    const parent = await base.stat(dirname(real));
    if (!parent) return;
    await reach(real);
    if (!allows(host, parent, user, 'w')) throw new FsError('EACCES', path);
    if (!removing || !(parent.mode & 0o1000) || parent.owner === user) return;
    // /tmp: only whoever made something takes it away.
    const stat = await base.stat(real, { follow: false });
    if (stat && stat.owner !== user) throw new FsError('EPERM', path);
  };
  /** Runs a change, and notes whose the new file is when its place does not say so. */
  const making = async (path: string, change: () => Promise<void>): Promise<void> => {
    const there = await base.stat(path, { follow: false });
    await change();
    if (there) return;
    const made = await base.stat(path, { follow: false });
    if (made && made.owner !== user) await base.note(path, { owner: user, group: user }, false);
  };
  const writing = async (path: string, change: () => Promise<void>): Promise<void> => {
    if (base.streams.has(path)) return change();
    if (await check(path, 'w')) return change();
    await checkParent(path);
    return making(path, change);
  };

  own.may = (path, want) =>
    check(path, want).then(
      (stat) => stat !== null,
      () => false
    );
  own.setMounts = (extra) => base.setMounts(extra);
  own.read = async (path) => {
    await check(path, 'r');
    return base.read(path);
  };
  own.list = async (path) => {
    await check(path, 'r');
    return base.list(path);
  };
  own.stat = async (path, options) => {
    try {
      if (!base.streams.has(path)) await reach(base.real(path, options?.follow ?? true));
    } catch (error) {
      if (error instanceof FsError && error.code === 'EACCES') return null;
      throw error;
    }
    return base.stat(path, options);
  };
  own.write = (path, data) => writing(path, () => base.write(path, data));
  own.append = (path, data) => writing(path, () => base.append(path, data));
  own.create = (path) => writing(path, () => base.create(path));
  own.setNominalSize = async (path, size) => {
    await check(path, 'w');
    return base.setNominalSize(path, size);
  };
  own.mkdir = async (path, options = {}) => {
    const real = base.real(path);
    // From the first directory that is missing downwards, each one is the user's.
    const missing: string[] = [];
    for (let dir = real; dir !== '/' && !(await base.stat(dir)); dir = dirname(dir)) missing.unshift(dir);
    if (!missing.length || (missing.length > 1 && !options.parents)) return base.mkdir(path, options);
    await checkParent(missing[0]).catch((error: unknown) => {
      throw error instanceof FsError ? new FsError(error.code, options.parents ? missing[0] : path) : error;
    });
    for (const dir of missing) await making(dir, () => base.mkdir(dir));
  };
  own.symlink = async (target, path) => {
    await checkParent(path);
    return making(path, () => base.symlink(target, path));
  };
  own.rm = async (path) => {
    if (await base.stat(path, { follow: false })) await checkParent(path, true);
    return base.rm(path);
  };
  own.copyFile = async (from, to, options) => {
    await check(from, 'r');
    return writing(to, () => base.copyFile(from, to, options));
  };
  own.rename = async (from, to) => {
    await checkParent(from, true);
    await checkParent(to);
    return base.rename(from, to);
  };
  own.chmod = async (path, mode) => {
    const stat = await own.stat(path);
    if (stat && stat.owner !== user) throw new FsError('EPERM', path);
    return base.chmod(path, mode);
  };
  own.utimes = async (path, at) => {
    const stat = await own.stat(path);
    if (stat && stat.owner !== user && !allows(host, stat, user, 'w')) throw new FsError('EACCES', path);
    return base.utimes(path, at);
  };
  return own;
}
