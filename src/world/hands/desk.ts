import { hash } from '@/kernel/rng';
import { service } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { basename, normalizePath, vfs } from '@/kernel/vfs';
import { KEYRING, PERSONAL } from '@/contracts/runtime';
import { mimeOf } from '@/ui/mime';
import { envOf, gitLoginsOf, mask } from './doors';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Desk, DeskFile } from '@/contracts/hands';
import type { ShellSession } from '@/contracts/runtime';

/*
 * Everybody's own computer: one disk, their name as the user, and a terminal that stays as they left it. Programs, files
 * and the internet on it are those of every machine of this world.
 */

interface Terminal {
  cwd: string;
  /** What they exported themselves. */
  env: Record<string, string>;
  /** Keys that were set for them, as they were then. What they set themselves afterwards stays. */
  gave?: Record<string, string>;
  /** The folder of the job they are at. */
  job?: string;
  /** With colours. The oldest lines fall out at the top, as in every terminal. */
  screen: string;
}
const terminals = createSlice(
  'hands.terminals',
  () => ({ byActor: {} as Record<Id, Terminal & { usedAt: number }> }),
  {
    // Their files stay. A terminal that nobody has touched for long starts afresh.
    compact: ({ byActor }) => ({
      byActor: Object.fromEntries(
        Object.entries(byActor)
          .sort(([, a], [, b]) => b.usedAt - a.usedAt)
          .slice(0, 12)
      )
    })
  }
);

const SCREEN = 24_000;
const COLS = 110;
/** Real time. Python has to start and load its packages first, on a phone that alone can take half a minute. */
export const LIMIT_SECONDS = 150;

export const deskVolume = (actorId: Id): string => `${PERSONAL}${actorId.replace(/[^\w-]+/g, '_')}`;
export const deskOwner = (volume: string): boolean => volume.startsWith(PERSONAL);

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[^\w]+/g, '')
    .toLowerCase();

const MACHINES = [
  'thinkpad',
  'xps13',
  'framework',
  'desktop',
  'pop-os',
  'x1carbon',
  'nuc',
  'workstation',
  'zbook'
];
function identity(actor: Actor): { user: string; host: string } {
  const words = actor.name.split(/\s+/).map(plain).filter(Boolean);
  const [first = 'user', last = ''] = words;
  const seed = hash(actor.id);
  const user = [first, `${first[0]}${last}`, last || first][seed % 3].slice(0, 20) || 'user';
  const machine = MACHINES[(seed >>> 3) % MACHINES.length];
  return { user: /^\d/.test(user) ? `u${user}` : user, host: seed % 2 ? `${first}-${machine}` : machine };
}

const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;
/** Progress bars rewrite their line; what is left of them is the last state. */
const settle = (text: string): string =>
  text
    .replace(/\r+\n/g, '\n')
    .split('\n')
    .map((line) => line.split('\r').filter(Boolean).at(-1) ?? '')
    .join('\n');
export const withoutColours = (text: string): string =>
  text.replace(/\x1b(?:\[[0-9;?]*[A-Za-z]|\][^\x07]*\x07)/g, '');

/** Interpreters need a lot of memory, and this runs on the player's phone: one of all these machines works at a time. */
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const next = line.catch(() => undefined).then(work);
  line = next;
  return next;
}

const pictureSize = async (data: Uint8Array, mime: string): Promise<{ width?: number; height?: number }> => {
  if (!mime.startsWith('image/') || typeof createImageBitmap === 'undefined') return {};
  try {
    const bitmap = await createImageBitmap(new Blob([data as BlobPart], { type: mime }));
    const { width, height } = bitmap;
    bitmap.close();
    return { width, height };
  } catch {
    return {};
  }
};

class Computer implements Desk {
  readonly volume: string;
  private readonly user: string;
  private readonly host: string;
  private shell: ShellSession | null = null;
  /** What the machine sets by itself, to tell it from what they set. */
  private given: Record<string, string> = {};

  constructor(private readonly actor: Actor) {
    this.volume = deskVolume(actor.id);
    ({ user: this.user, host: this.host } = identity(actor));
  }
  private get home(): string {
    return `/home/${this.user}`;
  }
  private get memory(): Terminal {
    return terminals.get().byActor[this.actor.id] ?? { cwd: this.home, env: {}, screen: '' };
  }
  get cwd(): string {
    return this.shell?.cwd ?? this.memory.cwd;
  }
  screen(): string {
    return this.memory.screen;
  }
  private keep(change: Partial<Terminal>): void {
    const now = { ...this.memory, ...change, usedAt: Date.now() };
    terminals.set((s) => void (s.byActor[this.actor.id] = now));
  }

  /** Runs without showing in the window or in their history. */
  private async quietly(shell: ShellSession, command: string): Promise<void> {
    await shell.run(command, {
      out: () => {},
      err: () => {},
      readLine: async () => '',
      cols: COLS,
      rows: 40
    });
    shell.history.pop();
  }
  private async open(): Promise<ShellSession> {
    if (this.shell) return this.shell;
    const { user, host, volume, memory } = this;
    const shell = service('runtime').openShell({ volume, cwd: '~', user, host });
    await this.quietly(shell, 'true');
    // Whoever uses git has told it once who they are.
    const git = `${this.home}/.gitconfig`;
    if (!(await vfs.exists(volume, git))) {
      const { name, handles } = this.actor;
      const mail = handles.email ?? `${user}@users.noreply.github.com`;
      await vfs.write(
        volume,
        git,
        `[user]\n\tname = ${name}\n\temail = ${mail}\n[init]\n\tdefaultBranch = main\n[pull]\n\trebase = false\n`
      );
    }
    // Nobody sits there to answer whether a new machine is the right one.
    const ssh = `${this.home}/.ssh/config`;
    if (!(await vfs.exists(volume, ssh)))
      await vfs.write(volume, ssh, 'Host *\n  StrictHostKeyChecking accept-new\n');
    this.given = { ...shell.env };
    const again = Object.entries(memory.env).map(([name, value]) => `export ${name}=${quote(value)}`);
    if (memory.job) again.push(`mkdir -p ${quote(memory.job)}`);
    if (memory.cwd !== shell.cwd) again.push(`cd ${quote(memory.cwd)} 2>/dev/null || cd`);
    if (again.length) await this.quietly(shell, again.join('; '));
    await this.tidyLogins();
    return (this.shell = shell);
  }

  workIn(folder: string | null): void {
    const at = folder === null ? undefined : `${this.home}/${folder}`;
    if (this.memory.job === at) return;
    // The next command opens the terminal there.
    this.shell?.dispose();
    this.shell = null;
    this.keep({ job: at, cwd: at ?? this.home });
  }

  /** On machines from before, the logins that were set for them lie in the home folder. */
  private async tidyLogins(): Promise<void> {
    const old = `${this.home}/.git-credentials`;
    const given = Object.entries(this.memory.gave ?? {}).filter(([name]) => name.startsWith('git '));
    if (!given.length || !(await vfs.exists(this.volume, old))) return;
    const lines = (await vfs.readText(this.volume, old)).split('\n').filter(Boolean);
    const [ours, own] = [true, false].map((mine) =>
      lines.filter((line) => given.some(([, secret]) => line.includes(`:${secret}@`)) === mine)
    );
    if (!ours.length) return;
    const there = await vfs.readText(this.volume, KEYRING).catch(() => '');
    await vfs.write(this.volume, KEYRING, `${ours.join('\n')}\n${there}`);
    if (own.length) await vfs.write(this.volume, old, `${own.join('\n')}\n`);
    else await vfs.rm(this.volume, old);
  }

  /** A key on this machine is one git knows too, or everybody has to find out at the first push. The newest counts. */
  private async signInGit(): Promise<void> {
    const { gave = {} } = this.memory;
    const fresh = Object.entries(gitLoginsOf(this.actor.id)).filter(
      ([server, secret]) => gave[`git ${server}`] !== secret
    );
    if (!fresh.length) return;
    const before = await vfs.readText(this.volume, KEYRING).catch(() => '');
    await vfs.write(
      this.volume,
      KEYRING,
      `${fresh.map(([server, secret]) => `https://user:${secret}@${server}\n`).join('')}${before}`
    );
    this.keep({
      gave: { ...gave, ...Object.fromEntries(fresh.map(([server, secret]) => [`git ${server}`, secret])) }
    });
  }

  run(command: string, signal?: AbortSignal): Promise<{ output: string; code: number }> {
    return inLine(async () => {
      if (signal?.aborted) return { output: '^C', code: 130 };
      const shell = await this.open();
      const given = envOf(this.actor.id);
      const { gave = {} } = this.memory;
      const keys = Object.entries(given).filter(([name, value]) => gave[name] !== value);
      if (keys.length) {
        await this.quietly(shell, keys.map(([name, value]) => `export ${name}=${quote(value)}`).join('; '));
        this.keep({ gave: { ...gave, ...given } });
      }
      await this.signInGit();

      const prompt = `\x1b[01;32m${shell.user}@${shell.host}\x1b[00m:\x1b[01;34m${shell.cwd.replace(this.home, '~')}\x1b[00m$ `;
      let raw = '';
      const add = (text: string): void => void (raw.length < 4e6 && (raw += text));
      let asked = 0;
      let ended = '';
      const running = shell
        .run(command, {
          out: add,
          err: add,
          // Nobody sits in front of it while it runs: a program that wants to be typed into gets nothing.
          readLine: async (question) => {
            add(`${question}\n`);
            if (++asked > 2) {
              ended = 'it kept waiting for something to be typed; pass it as an argument or pipe it in';
              setTimeout(() => shell.interrupt(), 0);
            }
            return '';
          },
          cols: COLS,
          rows: 40
        })
        .catch((error: unknown) => {
          add(`${error instanceof Error ? error.message : String(error)}\n`);
          return 1;
        });
      let code = 0;
      const stop = (): void => shell.interrupt();
      signal?.addEventListener('abort', stop);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const patience = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LIMIT_SECONDS * 1000);
      });
      const first = await Promise.race([running, patience]);
      if (first === null) {
        ended = `still running after ${LIMIT_SECONDS} seconds, so it was stopped with Ctrl+C`;
        shell.interrupt();
        const second = await Promise.race([
          running,
          new Promise<null>((r) => setTimeout(() => r(null), 4000))
        ]);
        code = second ?? 137;
        if (second === null) {
          shell.dispose();
          this.shell = null;
        }
      } else code = first;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      if (ended) add(`${raw.endsWith('\n') || !raw ? '' : '\n'}[${ended}]\n`);

      const shown = settle(raw);
      const env = this.shell ? shell.env : this.memory.env;
      const window = `${this.memory.screen}${prompt}${mask(command)}\n${mask(shown)}${!shown || shown.endsWith('\n') ? '' : '\n'}`;
      this.keep({
        cwd: this.shell ? shell.cwd : this.memory.cwd,
        env: this.shell
          ? Object.fromEntries(
              Object.entries(env).filter(
                ([name, value]) =>
                  this.given[name] !== value && !/^(PWD|OLDPWD|_|SHLVL)$/.test(name) && value.length < 2000
              )
            )
          : env,
        screen:
          window.length > SCREEN ? window.slice(window.indexOf('\n', window.length - SCREEN) + 1) : window
      });
      return { output: withoutColours(shown).trimEnd(), code };
    });
  }

  /** They get up. Files, folder and variables are kept, the memory of the player's phone is not. */
  rest(): void {
    void inLine(async () => {
      this.shell?.dispose();
      this.shell = null;
    });
  }

  private full(path: string): string {
    return normalizePath(path.replace(/^~(?=\/|$)/, this.home), this.home);
  }
  async save(path: string, data: string | Uint8Array, mime?: string): Promise<DeskFile> {
    // The disk has to exist before the first file lands on it.
    await this.open();
    const at = this.full(path);
    await vfs.write(this.volume, at, data);
    const file = await this.file(at);
    if (!file) throw new Error(`${at} could not be written`);
    return mime ? { ...file, mime } : file;
  }
  async file(path: string): Promise<DeskFile | null> {
    const at = this.full(path);
    const stat = await vfs.stat(this.volume, at);
    if (stat?.type !== 'file') return null;
    const mime = mimeOf(at);
    return {
      path: at,
      name: basename(at),
      mime,
      sizeBytes: stat.size,
      url: `vfs:${this.volume}:${at}`,
      ...(mime.startsWith('image/') &&
        stat.size < 2e7 &&
        (await pictureSize(await vfs.read(this.volume, at), mime)))
    };
  }
  readText(path: string): Promise<string> {
    return vfs.readText(this.volume, this.full(path));
  }
}

const computers = new Map<Id, Computer>();
export function deskOf(actor: Actor): Desk {
  let computer = computers.get(actor.id);
  if (!computer) computers.set(actor.id, (computer = new Computer(actor)));
  return computer;
}
export const leaveDesk = (actorId: Id): void => computers.get(actorId)?.rest();

const quoted = (path: string): string => {
  const [, home, rest] = /^(~\/?)?(.*)$/s.exec(path)!;
  const name = rest && `'${rest.replace(/'/g, `'\\''`)}'`;
  return home ? `"$HOME"/${name}` : name;
};
/** Where a folder they name really is: from where they stand in the terminal, or else from their home. */
export async function folderOf(desk: Desk, folder: string): Promise<string | null> {
  const name = folder.trim() || '.';
  const elsewhere = /^[/~]/.test(name) ? '' : ` || cd ${quoted(`~/${name}`)} 2>/dev/null`;
  const { output, code } = await desk.run(`(cd ${quoted(name)} 2>/dev/null${elsewhere} && pwd)`);
  const found = output.trim().split('\n').at(-1);
  return !code && found?.startsWith('/') ? found : null;
}
