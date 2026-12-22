import { clock } from '@/kernel/clock';
import { uuidOf } from './storage';
import { toText } from './streams';
import type { Ms } from '@/contracts/common';
import type { Host } from './host';
import type { Chunk, Writer } from './streams';

export interface JournalEntry {
  at: Ms;
  /** Unit it belongs to, '' for the kernel and for people. */
  unit: string;
  /** 'systemd', 'bash', 'sshd' */
  who: string;
  pid: number;
  text: string;
  /** syslog priority, 6 is info. */
  level?: number;
  uid?: number;
}

const KEEP = 6000;

/** What systemd-journald collects. Kept in a file, so it is still there after the browser was closed. */
export class Journal {
  private entries: JournalEntry[] | null = null;
  private loading?: Promise<JournalEntry[]>;
  private fresh: JournalEntry[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private readonly followers = new Set<(entry: JournalEntry) => void>();

  constructor(private readonly host: Host) {}

  get machineId(): string {
    return uuidOf(`machine:${this.host.key}`).replace(/-/g, '');
  }
  get path(): string {
    return `/var/log/journal/${this.machineId}/system.journal`;
  }

  add(entry: Omit<JournalEntry, 'at'> & { at?: Ms }): void {
    const full: JournalEntry = { at: clock.now(), ...entry };
    this.fresh.push(full);
    this.entries?.push(full);
    for (const follower of [...this.followers]) follower(full);
    this.timer ??= setTimeout(() => void this.flush(), 700);
  }
  /** systemd's own words about a unit. */
  systemd(unit: string, text: string, level = 6): void {
    this.add({ unit, who: 'systemd', pid: 1, text, level });
  }

  async all(): Promise<JournalEntry[]> {
    this.loading ??= this.host.fs
      .readText(this.path)
      .catch(() => '')
      .then((text) => {
        const old = text.split('\n').flatMap((line): JournalEntry[] => {
          try {
            return line ? [JSON.parse(line) as JournalEntry] : [];
          } catch {
            return [];
          }
        });
        return (this.entries = [...old, ...this.fresh]);
      });
    await this.loading;
    return this.entries ?? [];
  }
  follow(listener: (entry: JournalEntry) => void): () => void {
    this.followers.add(listener);
    return () => void this.followers.delete(listener);
  }

  private async flush(): Promise<void> {
    this.timer = undefined;
    const all = await this.all();
    const added = this.fresh.splice(0);
    const lines = (list: JournalEntry[]): string => list.map((e) => `${JSON.stringify(e)}\n`).join('');
    try {
      if (all.length > KEEP * 1.5) {
        all.splice(0, all.length - KEEP);
        await this.host.fs.save(this.path, lines(all));
      } else {
        await this.host.fs.mkdir(this.path.slice(0, this.path.lastIndexOf('/')), { parents: true });
        await this.host.fs.append(this.path, lines(added));
      }
    } catch {
      // The disk is full or went away with the machine; the entries stay in memory.
    }
  }

  /** Output of a service, line by line. */
  writer(unit: string, who: string, pid: () => number, level = 6): Writer {
    let rest = '';
    const put = (text: string): void => this.add({ unit, who, pid: pid(), text, level });
    return {
      isTty: false,
      write: (data: Chunk) => {
        const lines = (rest + toText(data)).split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) if (line) put(line.split('\r').at(-1) || line);
      },
      drain: () => Promise.resolve(),
      close: () => {
        if (rest) put(rest);
        rest = '';
      }
    };
  }
}
