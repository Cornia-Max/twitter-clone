import { clock } from '@/kernel/clock';
import { SIGNALS } from '../host/errors';
import { Job } from '../host/job';
import { interact } from '../interactive';
import { Tty } from '../tty/tty';
import { VTerm } from '../tty/vterm';
import type { Host, ProcessEntry } from '../host/host';
import type { SavedMux } from '../host/state';
import type { Shell } from '../lang/shell';

export type Kind = 'tmux' | 'screen';

const KEYWORDS = new Set(['while', 'until', 'for', 'if', 'case', 'select', 'function', 'time']);

/** One terminal inside the multiplexer: a shell that runs whether or not anybody is attached. */
export class Pane {
  readonly term: VTerm;
  readonly tty: Tty;
  readonly job: Job;
  shell: Shell | null = null;
  /** Lines scrolled back in copy mode; null when not in it. */
  copy: number | null = null;
  readonly startedAt = clock.now();

  constructor(
    readonly id: number,
    readonly window: Window,
    cwd: string,
    options: { command?: string; screen?: string; cols: number; rows: number }
  ) {
    const { host, kind } = window.session;
    this.term = new VTerm(options.cols, options.rows);
    this.tty = new Tty(`pts/${20 + id}`, options.cols, options.rows, (data) => {
      this.term.write(data);
      if (this.term.bell) this.term.bell = false;
      window.session.changed();
    });
    this.tty.onForeground = () => window.session.changed();
    this.job = new Job(`${kind}: pane`);
    this.job.ignoresHangup = true;
    host.jobs.add(this.job);
    if (options.screen) this.tty.write(options.screen);
    const env: Record<string, string> =
      kind === 'tmux'
        ? {
            TMUX: `/tmp/tmux-${host.uid}/default,${window.session.entry.pid},${window.session.index}`,
            TMUX_PANE: `%${id}`,
            TERM: 'tmux-256color'
          }
        : {
            STY: `${window.session.entry.pid}.${window.session.name}`,
            WINDOW: String(window.index),
            TERM: 'screen'
          };
    void interact(host, this.tty, {
      cwd,
      parent: this.job,
      env,
      command: options.command,
      onShell: (sh) => (this.shell = sh)
    })
      .catch(() => undefined)
      .finally(() => {
        host.jobs.delete(this.job);
        window.drop(this);
      });
  }
  get cwd(): string {
    return this.shell?.cwd ?? this.window.session.host.home;
  }
  get command(): string {
    const words =
      this.tty.foreground?.command
        .trim()
        .split(/\s+/)
        .filter((w) => !/^\w+=/.test(w)) ?? [];
    const name = words[0]?.split('/').pop() ?? '';
    // Loops, conditions and groups are run by the shell itself.
    return /^\w[\w.+-]*$/.test(name) && !KEYWORDS.has(name) ? name : 'bash';
  }
  kill(): void {
    this.job.kill(SIGNALS.KILL);
  }
}

/** Panes of a window as a tree of splits. */
export type Layout = { pane: Pane } | { across: boolean; share: number; a: Layout; b: Layout };
export interface Box {
  x: number;
  y: number;
  cols: number;
  rows: number;
}

export class Window {
  layout: Layout;
  active: Pane;
  zoomed = false;
  name: string | null = null;
  last: Pane | null = null;

  constructor(
    readonly session: MuxSession,
    public index: number,
    cwd: string,
    command?: string,
    screen?: string
  ) {
    const { cols, rows } = session;
    this.active = new Pane(session.nextPane(), this, cwd, { command, screen, cols, rows });
    this.layout = { pane: this.active };
  }
  get label(): string {
    return this.name ?? this.active.command;
  }
  get panes(): Pane[] {
    const list = (node: Layout): Pane[] =>
      'pane' in node ? [node.pane] : [...list(node.a), ...list(node.b)];
    return list(this.layout);
  }

  /** Where every visible pane is drawn, in window coordinates. One column or row between panes is the border. */
  boxes(): Map<Pane, Box> {
    const out = new Map<Pane, Box>();
    const place = (node: Layout, box: Box): void => {
      if ('pane' in node) return void out.set(node.pane, box);
      if (node.across) {
        const left = Math.max(1, Math.min(box.cols - 2, Math.round((box.cols - 1) * node.share)));
        place(node.a, { ...box, cols: left });
        place(node.b, { ...box, x: box.x + left + 1, cols: Math.max(1, box.cols - left - 1) });
      } else {
        const upper = Math.max(1, Math.min(box.rows - 2, Math.round((box.rows - 1) * node.share)));
        place(node.a, { ...box, rows: upper });
        place(node.b, { ...box, y: box.y + upper + 1, rows: Math.max(1, box.rows - upper - 1) });
      }
    };
    const whole = { x: 0, y: 0, cols: this.session.cols, rows: this.session.rows };
    if (this.zoomed) out.set(this.active, whole);
    else place(this.layout, whole);
    return out;
  }
  fit(): void {
    for (const [pane, box] of this.boxes()) {
      if (pane.term.cols === box.cols && pane.term.rows === box.rows) continue;
      pane.term.resize(box.cols, box.rows);
      pane.tty.resize(box.cols, box.rows);
    }
    this.session.changed();
  }

  split(
    across: boolean,
    options: { cwd?: string; command?: string; screen?: string; share?: number } = {}
  ): Pane | null {
    this.zoomed = false;
    const box = this.boxes().get(this.active);
    if (!box || (across ? box.cols < 5 : box.rows < 3)) return null;
    const pane = new Pane(this.session.nextPane(), this, options.cwd ?? this.active.cwd, {
      command: options.command,
      screen: options.screen,
      cols: box.cols,
      rows: box.rows
    });
    const replace = (node: Layout): Layout =>
      'pane' in node
        ? node.pane === this.active
          ? { across, share: options.share ?? 0.5, a: node, b: { pane } }
          : node
        : { ...node, a: replace(node.a), b: replace(node.b) };
    this.layout = replace(this.layout);
    this.focus(pane);
    this.fit();
    return pane;
  }
  focus(pane: Pane): void {
    if (pane !== this.active) this.last = this.active;
    this.active = pane;
    if (this.zoomed) this.fit();
    this.session.changed();
  }
  /** The neighbour in a direction, tmux picks the one level with the cursor. */
  towards(direction: 'up' | 'down' | 'left' | 'right'): void {
    const boxes = this.boxes();
    const from = boxes.get(this.active);
    if (!from) return;
    const x = from.x + Math.min(this.active.term.x, from.cols - 1);
    const y = from.y + Math.min(this.active.term.y, from.rows - 1);
    for (const [pane, box] of boxes) {
      const level =
        direction === 'left' || direction === 'right'
          ? y >= box.y && y <= box.y + box.rows
          : x >= box.x && x <= box.x + box.cols;
      const beside = {
        left: box.x + box.cols + 1 === from.x,
        right: from.x + from.cols + 1 === box.x,
        up: box.y + box.rows + 1 === from.y,
        down: from.y + from.rows + 1 === box.y
      }[direction];
      if (level && beside) return this.focus(pane);
    }
  }
  resizeActive(direction: 'up' | 'down' | 'left' | 'right', by: number): void {
    const across = direction === 'left' || direction === 'right';
    const total = across ? this.session.cols : this.session.rows;
    const delta = ((direction === 'left' || direction === 'up' ? -1 : 1) * by) / total;
    const adjust = (node: Layout): { node: Layout; done: boolean } => {
      if ('pane' in node) return { node, done: false };
      const inA = this.contains(node.a, this.active);
      const inner = adjust(inA ? node.a : node.b);
      const next = inA ? { ...node, a: inner.node } : { ...node, b: inner.node };
      if (inner.done || node.across !== across) return { node: next, done: inner.done };
      return { node: { ...next, share: Math.max(0.08, Math.min(0.92, node.share + delta)) }, done: true };
    };
    this.layout = adjust(this.layout).node;
    this.fit();
  }
  private contains = (node: Layout, pane: Pane): boolean =>
    'pane' in node ? node.pane === pane : this.contains(node.a, pane) || this.contains(node.b, pane);

  /** A pane's shell ended. */
  drop(pane: Pane): void {
    const remove = (node: Layout): Layout | null => {
      if ('pane' in node) return node.pane === pane ? null : node;
      const a = remove(node.a);
      const b = remove(node.b);
      return a && b ? { ...node, a, b } : (a ?? b);
    };
    const left = remove(this.layout);
    if (!left) return this.session.drop(this);
    this.layout = left;
    this.zoomed = false;
    if (this.active === pane)
      this.active = this.last && this.panes.includes(this.last) ? this.last : this.panes[0];
    this.fit();
  }
}

export class MuxSession {
  windows: Window[] = [];
  active!: Window;
  previous: Window | null = null;
  attached = 0;
  cols = 80;
  rows = 23;
  message: { text: string; until: number } | null = null;
  private listeners = new Set<() => void>();
  private saving?: ReturnType<typeof setTimeout>;
  closed = false;
  constructor(
    readonly server: MuxServer,
    public name: string,
    readonly index: number,
    readonly createdAt: number
  ) {}
  get host(): Host {
    return this.server.host;
  }
  get kind(): Kind {
    return this.server.kind;
  }
  get entry(): ProcessEntry {
    return this.server.entry;
  }
  nextPane = (): number => this.server.panes++;

  open(options: { cwd: string; command?: string; name?: string; screen?: string }): Window {
    let index = 0;
    while (this.windows.some((w) => w.index === index)) index++;
    const window = new Window(this, index, options.cwd, options.command, options.screen);
    if (options.name) window.name = options.name;
    this.windows = [...this.windows, window].sort((a, b) => a.index - b.index);
    this.select(window);
    return window;
  }
  select(window: Window): void {
    if (this.active && this.active !== window) this.previous = this.active;
    this.active = window;
    window.fit();
  }
  step(by: number): void {
    const at = this.windows.indexOf(this.active);
    this.select(this.windows[(at + by + this.windows.length) % this.windows.length]);
  }
  resize(cols: number, rows: number): void {
    this.cols = Math.max(2, cols);
    this.rows = Math.max(2, rows);
    for (const window of this.windows) window.fit();
  }
  say(text: string): void {
    this.message = { text, until: Date.now() + 1500 };
    setTimeout(() => this.changed(), 1550);
    this.changed();
  }
  drop(window: Window): void {
    this.windows = this.windows.filter((w) => w !== window);
    if (!this.windows.length) return this.close();
    if (this.active === window)
      this.select(this.previous && this.windows.includes(this.previous) ? this.previous : this.windows[0]);
    this.changed();
  }
  kill(): void {
    for (const pane of this.windows.flatMap((w) => w.panes)) pane.kill();
    this.close();
  }
  private close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.saving);
    this.server.drop(this);
    this.changed();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  changed(): void {
    for (const listener of [...this.listeners]) listener();
    if (this.closed) return;
    this.saving ??= setTimeout(() => {
      this.saving = undefined;
      if (!this.closed) this.server.save();
    }, 2000);
  }
  record(): SavedMux {
    return {
      name: this.name,
      kind: this.kind,
      createdAt: this.createdAt,
      active: this.windows.indexOf(this.active),
      windows: this.windows.map((w) => ({
        name: w.name ?? '',
        panes: w.panes.map((pane) => ({
          cwd: pane.cwd,
          screen: pane.term.alternate
            ? ''
            : [...pane.term.history.slice(-60), ...pane.term.lines()].join('\n').trimEnd().slice(-12_000)
        }))
      }))
    };
  }
}

export class MuxServer {
  sessions: MuxSession[] = [];
  panes = 0;
  /** Ended by `kill-server`. */
  killed = false;
  private count = 0;
  readonly entry: ProcessEntry;
  constructor(
    readonly host: Host,
    readonly kind: Kind
  ) {
    this.entry = host.addProcess({ command: kind === 'tmux' ? 'tmux: server' : 'SCREEN', state: 'Ss' });
  }
  find(name?: string): MuxSession | undefined {
    const wanted = name?.replace(/^=/, '').replace(/:.*$/, '');
    if (!wanted) return [...this.sessions].sort((a, b) => b.createdAt - a.createdAt)[0];
    return (
      this.sessions.find((s) => s.name === wanted) ??
      this.sessions.find((s) => `${this.entry.pid + s.index}.${s.name}`.startsWith(wanted)) ??
      this.sessions.find((s) => s.name.startsWith(wanted))
    );
  }
  create(options: {
    name?: string;
    cwd: string;
    command?: string;
    window?: string;
    cols: number;
    rows: number;
    createdAt?: number;
    screen?: string;
  }): MuxSession {
    let name = options.name;
    if (!name)
      for (let i = this.count; ; i++)
        if (!this.sessions.some((s) => s.name === String(i))) {
          name = String(i);
          break;
        }
    const session = new MuxSession(this, name as string, this.count++, options.createdAt ?? clock.now());
    session.cols = options.cols;
    session.rows = options.rows;
    this.sessions.push(session);
    session.open({
      cwd: options.cwd,
      command: options.command,
      name: options.window,
      screen: options.screen
    });
    return session;
  }
  drop(session: MuxSession): void {
    this.sessions = this.sessions.filter((s) => s !== session);
    this.save();
    if (this.sessions.length) return;
    this.host.unregister(this.entry);
    servers.delete(serverKey(this.host, this.kind));
  }
  save(): void {
    const mine = this.sessions.map((s) => s.record());
    this.host.update((r) => void (r.mux = [...r.mux.filter((m) => m.kind !== this.kind), ...mine]));
  }
}

const servers = new Map<string, MuxServer>();
const serverKey = (host: Host, kind: Kind): string => `${host.key}:${kind}`;
export const serverOf = (host: Host, kind: Kind): MuxServer | undefined => servers.get(serverKey(host, kind));
export function startServer(host: Host, kind: Kind): MuxServer {
  const known = serverOf(host, kind);
  if (known) return known;
  const server = new MuxServer(host, kind);
  servers.set(serverKey(host, kind), server);
  return server;
}
/** The machine went down. */
export function dropServers(host: Host): void {
  for (const kind of ['tmux', 'screen'] as const) {
    for (const session of [...(serverOf(host, kind)?.sessions ?? [])]) session.kill();
    servers.delete(serverKey(host, kind));
  }
}
