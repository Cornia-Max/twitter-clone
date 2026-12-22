import { hash } from '@/kernel/rng';
import type { Host } from './host';

export interface User {
  name: string;
  uid: number;
  gid: number;
  gecos: string;
  home: string;
  shell: string;
}
export interface Group {
  name: string;
  gid: number;
  members: string[];
}

export const parseUsers = (text: string): User[] =>
  text
    .split('\n')
    .map((line) => line.split(':'))
    .filter((f) => f.length >= 7)
    .map(([name, , uid, gid, gecos, home, shell]) => ({
      name,
      uid: Number(uid),
      gid: Number(gid),
      gecos,
      home,
      shell
    }));
export const parseGroups = (text: string): Group[] =>
  text
    .split('\n')
    .map((line) => line.split(':'))
    .filter((f) => f.length >= 4)
    .map(([name, , gid, members]) => ({
      name,
      gid: Number(gid),
      members: members.split(',').filter(Boolean)
    }));

/** Who exists on a machine: /etc/passwd and /etc/group, read again whenever they change. */
export class Accounts {
  users: User[] = [];
  groups: Group[] = [];
  /** user or %group -> may run everything without a password. */
  private sudoers: { who: string; free: boolean }[] = [];
  private following = false;

  constructor(private readonly host: Host) {}

  async load(): Promise<void> {
    const { fs } = this.host;
    const text = (path: string): Promise<string> => fs.readText(path).catch(() => '');
    const [passwd, group] = await Promise.all([text('/etc/passwd'), text('/etc/group')]);
    this.users = parseUsers(passwd);
    this.groups = parseGroups(group);
    const rules = [await text('/etc/sudoers')];
    if (await fs.isDir('/etc/sudoers.d'))
      for (const { name, path } of await fs.list('/etc/sudoers.d'))
        // sudo skips backup files and anything with a dot in its name.
        if (!/[.~]/.test(name)) rules.push(await text(path));
    this.sudoers = rules
      .join('\n')
      .split('\n')
      .map((line) => /^([%\w][\w.-]*)\s+[^=#]+=\s*(?:\([^)]*\)\s*)?(NOPASSWD:)?\s*\S/.exec(line.trim()))
      .filter((m) => !!m && !/^(Defaults|User_Alias|Cmnd_Alias|Host_Alias)$/.test(m[1]))
      .map((m) => ({ who: m?.[1] ?? '', free: !!m?.[2] }));
    if (this.following) return;
    this.following = true;
    fs.watchTree(/^\/etc\/(passwd|group|sudoers(\.d\/.*)?)$/, () => void this.load());
  }

  user(name: string): User | undefined {
    const { host } = this;
    return (
      this.users.find((u) => u.name === name) ??
      // Before the files are read, and on machines without them (Android).
      (name === 'root'
        ? { name, uid: 0, gid: 0, gecos: 'root', home: '/root', shell: '/bin/bash' }
        : name === host.user
          ? { name, uid: host.uid, gid: host.uid, gecos: '', home: host.home, shell: '/bin/bash' }
          : undefined)
    );
  }
  byId(uid: number): User | undefined {
    return this.users.find((u) => u.uid === uid);
  }
  /** A login name or '#1000'. */
  find(text: string): User | undefined {
    return /^#?\d+$/.test(text) ? this.byId(Number(text.replace('#', ''))) : this.user(text);
  }
  group(name: string): Group | undefined {
    return this.groups.find((g) => g.name === name) ?? this.groups.find((g) => String(g.gid) === name);
  }
  /** Primary group first, the others by number, as id prints them. */
  groupsOf(name: string): Group[] {
    const user = this.user(name);
    if (!user) return [];
    const own = this.groups.find((g) => g.gid === user.gid) ?? {
      name: String(user.name),
      gid: user.gid,
      members: []
    };
    return [
      own,
      ...this.groups
        .filter((g) => g !== own && g.members.includes(name))
        .sort((a, b) => a.gid - b.gid || hash(a.name) - hash(b.name))
    ];
  }
  /** 'free' runs without a password, 'password' asks for one, null is not allowed at all. */
  mayBecomeRoot(name: string): 'free' | 'password' | null {
    if (name === 'root') return 'free';
    const groups = this.groupsOf(name).map((g) => `%${g.name}`);
    const rules = this.sudoers.filter((r) => r.who === name || groups.includes(r.who));
    // The last rule that matches decides.
    return rules.length ? (rules.at(-1)?.free ? 'free' : 'password') : null;
  }
}
