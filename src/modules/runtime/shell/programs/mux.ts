import { clock } from '@/kernel/clock';
import { Fatal, options } from '../host/proc';
import { decodeKeys, press } from '../tty/keys';
import { clip, padEnd, textWidth } from '../tty/width';
import { serverOf, startServer } from './mux-server';
import { stamp } from './util';
import type { Proc, Program } from '../host/proc';
import type { Key } from '../tty/keys';
import type { Kind, MuxServer, MuxSession, Pane, Window } from './mux-server';

type End = 'detached' | 'exited' | 'closed';

const TMUX_HELP = `C-b C-b   Send the prefix key          C-b c     Create a new window
C-b d     Detach the client            C-b ,     Rename current window
C-b %     Split window left and right  C-b n p   Next / previous window
C-b "     Split window top and bottom  C-b 0-9   Select window 0 to 9
C-b o     Select the next pane         C-b l     Select the last window
C-b ;     Move to the last active pane C-b w     Choose a window from a list
C-b Up..  Select the pane above, ...   C-b s     Choose a session from a list
C-b C-Up  Resize the pane              C-b $     Rename current session
C-b z     Zoom the active pane         C-b [     Enter copy mode (scroll back)
C-b x     Kill the active pane         C-b :     Prompt for a command
C-b &     Kill the current window      C-b ?     List key bindings`;
const SCREEN_HELP = `C-a c     Create a new window          C-a d     Detach the session
C-a n p   Next / previous window       C-a 0-9   Select window 0 to 9
C-a S     Split the display            C-a |     Split vertically
C-a Tab   Next region                  C-a X     Remove the region
C-a A     Rename the window            C-a k     Kill the window
C-a [     Copy mode (scroll back)      C-a "     List windows`;

/** Shows a session on the terminal and passes keys on, until it is detached or its last shell ends. */
async function client(p: Proc, session: MuxSession): Promise<End> {
  const { tty } = p;
  if (!tty || !p.stdin.isTty || !p.stdout.isTty)
    throw new Fatal('open terminal failed: not a terminal', 1, false);
  let current = session;
  const { kind } = session;
  const lead = kind === 'tmux' ? '^b' : '^a';
  const input = tty.raw(p.job);
  let prefix = false;
  let end: End | null = null;
  let overlay = null as { title: string; lines: string[]; at: number; pick?: (i: number) => void } | null;
  let prompt = null as { label: string; text: string; confirm?: boolean; run: (text: string) => void } | null;
  let shown: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = 0;

  const fit = (): void => {
    shown = [];
    current.resize(tty.cols, tty.rows - (kind === 'tmux' ? 1 : 0));
  };
  const status = (): string => {
    const { cols } = tty;
    if (prompt) return `\x1b[30;43m${padEnd(clip(`${prompt.label}${prompt.text}`, cols), cols)}\x1b[0m`;
    if (current.message && current.message.until > Date.now())
      return `\x1b[30;43m${padEnd(clip(current.message.text, cols), cols)}\x1b[0m`;
    if (kind === 'screen') return '';
    const left = `[${current.name}] `;
    const windows = current.windows
      .map(
        (w) =>
          `${w.index}:${w.label}${w === current.active ? '*' : w === current.previous ? '-' : ''}${w.zoomed ? 'Z' : ''}`
      )
      .join(' ');
    const right = `"${clip(p.host.name, 21)}" ${stamp(p.host, '%H:%M %d-%b-%y', clock.now())}`;
    const room = Math.max(0, cols - right.length - 1);
    return `\x1b[30;42m${padEnd(clip(left + windows, room), room)} ${right}\x1b[0m`;
  };
  /** Text of a pane, one string per row, exactly as wide as its box. */
  const content = (pane: Pane, cols: number, rows: number): string[] => {
    const lines = pane.term.lines();
    if (pane.copy === null) return lines;
    const all = [...pane.term.history, ...lines];
    const from = Math.max(0, all.length - rows - pane.copy);
    const view = all.slice(from, from + rows);
    const mark = `[${pane.copy}/${pane.term.history.length}]`;
    view[0] = `${padEnd(clip(view[0] ?? '', cols - mark.length), cols - mark.length)}\x1b[30;43m${mark}\x1b[0m`;
    return view;
  };
  const paint = (): void => {
    timer = undefined;
    last = Date.now();
    const { active: window } = current;
    const { cols, rows } = current;
    const boxes = window.boxes();
    const grid: { x: number; text: string }[][] = Array.from({ length: rows }, () => []);
    for (const [pane, box] of boxes) {
      const lines = content(pane, box.cols, box.rows);
      for (let r = 0; r < box.rows && box.y + r < rows; r++)
        grid[box.y + r].push({ x: box.x, text: padEnd(clip(lines[r] ?? '', box.cols), box.cols) });
      const near = (color: boolean, ch: string): string => `\x1b[${color ? 32 : 90}m${ch}\x1b[0m`;
      const mine = pane === window.active;
      if (box.x + box.cols < cols)
        for (let r = 0; r < box.rows && box.y + r < rows; r++)
          grid[box.y + r].push({
            x: box.x + box.cols,
            text: near(
              mine ||
                [...boxes].some(
                  ([q, b]) =>
                    q === window.active &&
                    b.x === box.x + box.cols + 1 &&
                    box.y + r >= b.y &&
                    box.y + r < b.y + b.rows
                ),
              '│'
            )
          });
      if (box.y + box.rows < rows) {
        const lit = mine || [...boxes].some(([q, b]) => q === window.active && b.y === box.y + box.rows + 1);
        grid[box.y + box.rows].push({ x: box.x, text: near(lit, '─'.repeat(box.cols)) });
        if (box.x + box.cols < cols)
          grid[box.y + box.rows].push({ x: box.x + box.cols, text: near(lit, '┼') });
      }
    }
    const lines = grid.map((parts) =>
      parts
        .sort((a, b) => a.x - b.x)
        .map((part) => part.text)
        .join('\x1b[0m')
    );
    if (overlay) {
      const { title, lines: rowsOf, at, pick } = overlay;
      const body = [
        `\x1b[7m${padEnd(title, cols)}\x1b[0m`,
        ...rowsOf.map((l, i) =>
          pick && i === at ? `\x1b[30;43m${padEnd(clip(l, cols), cols)}\x1b[0m` : clip(l, cols)
        )
      ];
      for (let r = 0; r < rows; r++) lines[r] = body[r + Math.max(0, at - rows + 3)] ?? '';
    }
    const bar = status();
    if (bar) lines[kind === 'tmux' ? rows : rows - 1] = bar;
    let out = '\x1b[?25l';
    lines.forEach((line, r) => {
      if (shown[r] !== line) out += `\x1b[${r + 1};1H${line}\x1b[0m${textWidth(line) < cols ? '\x1b[K' : ''}`;
    });
    shown = lines;
    const { active } = window;
    const box = boxes.get(active);
    if (prompt)
      out += `\x1b[${tty.rows};${Math.min(cols, textWidth(prompt.label + prompt.text) + 1)}H\x1b[?25h`;
    else if (box && !overlay && active.copy === null)
      out += `\x1b[${box.y + active.term.y + 1};${box.x + Math.min(active.term.x, box.cols - 1) + 1}H${active.term.cursorVisible ? '\x1b[?25h' : ''}`;
    tty.write(out);
  };
  const redraw = (): void => {
    if (current.closed && !end) {
      end = 'exited';
      input.poke();
      return;
    }
    timer ??= setTimeout(paint, Math.max(0, 33 - (Date.now() - last)));
  };
  let off = current.onChange(redraw);
  const go = (next: MuxSession): void => {
    if (next === current) return;
    current.attached--;
    off();
    current = next;
    current.attached++;
    off = current.onChange(redraw);
    fit();
    redraw();
  };
  const list = (title: string, items: { text: string; run: () => void }[], at: number): void => {
    overlay = { title, lines: items.map((i) => i.text), at, pick: (i) => items[i]?.run() };
  };

  const command = (key: Key): void => {
    const k = key.ctrl && key.name !== 'char' ? `C-${key.name}` : press(key);
    const window = current.active;
    const digit = /^[0-9]$/.test(k) ? current.windows.find((w) => w.index === Number(k)) : undefined;
    if (digit) return current.select(digit);
    if (k === lead) return window.active.tty.input(key.raw);
    if (kind === 'screen') {
      const mapped: Record<string, string> = {
        S: '"',
        '|': '%',
        tab: 'o',
        Q: 'z',
        X: 'x',
        A: ',',
        '"': 'w',
        ' ': 'n',
        k: '&',
        '^d': 'd',
        '^c': 'c',
        '^n': 'n',
        '^p': 'p'
      };
      return act(mapped[k] ?? k, window);
    }
    act(k, window);
  };
  const act = (k: string, window: Window): void => {
    switch (k) {
      case 'd':
        end = 'detached';
        return;
      case 'c':
        current.open({ cwd: window.active.cwd });
        return;
      case 'n':
        return current.step(1);
      case 'p':
        return current.step(-1);
      case 'l':
        if (current.previous) current.select(current.previous);
        return;
      case '%':
      case '"':
        if (!window.split(k === '%')) current.say('no space for new pane');
        return;
      case 'o': {
        const { panes } = window;
        return window.focus(panes[(panes.indexOf(window.active) + 1) % panes.length]);
      }
      case ';':
        if (window.last && window.panes.includes(window.last)) window.focus(window.last);
        return;
      case 'up':
      case 'down':
      case 'left':
      case 'right':
        return window.towards(k);
      case 'C-up':
      case 'C-down':
      case 'C-left':
      case 'C-right':
        return window.resizeActive(k.slice(2) as 'up', 2);
      case 'z':
        window.zoomed = !window.zoomed && window.panes.length > 1;
        return window.fit();
      case 'x':
        prompt = {
          label: `kill-pane ${window.panes.indexOf(window.active)}? (y/n) `,
          text: '',
          confirm: true,
          run: () => window.active.kill()
        };
        return;
      case '&':
        prompt = {
          label: `kill-window ${window.label}? (y/n) `,
          text: '',
          confirm: true,
          run: () => window.panes.forEach((pane) => pane.kill())
        };
        return;
      case ',':
        prompt = {
          label: '(rename-window) ',
          text: window.label,
          run: (text) => void (window.name = text || null)
        };
        return;
      case '$':
        prompt = {
          label: '(rename-session) ',
          text: current.name,
          run: (text) => void (current.name = text || current.name)
        };
        return;
      case ':':
        prompt = {
          label: ':',
          text: '',
          run: (text) => {
            const problem = control(
              p,
              current.server,
              text
                .trim()
                .match(/"[^"]*"|'[^']*'|\S+/g)
                ?.map((w) => w.replace(/^["']|["']$/g, '')) ?? [],
              current
            );
            if (problem) current.say(problem);
          }
        };
        return;
      case '[':
      case 'pageup':
        window.active.copy =
          k === 'pageup' ? Math.min(window.active.term.history.length, window.active.term.rows - 2) : 0;
        return;
      case 'w':
        return list(
          '(0) Windows',
          current.windows.map((w) => ({
            text: `(${w.index})  ${w.index}: ${w.label}${w === current.active ? '*' : ''} (${w.panes.length} panes) "${w.active.term.title || p.host.name}"`,
            run: () => current.select(w)
          })),
          current.windows.indexOf(current.active)
        );
      case 's':
        return list(
          '(0) Sessions',
          current.server.sessions.map((s, i) => ({ text: `(${i})  ${describe(p, s)}`, run: () => go(s) })),
          current.server.sessions.indexOf(current)
        );
      case '?':
        overlay = {
          title: 'Key bindings, q to close',
          lines: (kind === 'tmux' ? TMUX_HELP : SCREEN_HELP)
            .split('\n')
            .flatMap((l) => (tty.cols < 78 ? [l.slice(0, 39).trimEnd(), l.slice(39)] : [l]))
            .filter(Boolean),
          at: 0
        };
        return;
      case '^l':
        shown = [];
    }
  };
  const scroll = (pane: Pane, k: string): void => {
    const page = Math.max(1, pane.term.rows - 2);
    const by: Record<string, number> = {
      up: 1,
      k: 1,
      '^y': 1,
      down: -1,
      j: -1,
      '^e': -1,
      pageup: page,
      '^b': page,
      pagedown: -page,
      '^f': -page,
      ' ': -page,
      '^u': page >> 1,
      '^d': -(page >> 1),
      g: 1e6,
      G: -1e6
    };
    if (['q', 'escape', '^c', 'enter'].includes(k)) pane.copy = null;
    else pane.copy = Math.max(0, Math.min(pane.term.history.length, (pane.copy ?? 0) + (by[k] ?? 0)));
  };

  const resized = tty.onResize(fit);
  tty.write('\x1b[?1049h\x1b[H\x1b[2J');
  current.attached++;
  fit();
  redraw();
  const minute = setInterval(redraw, 15_000);
  try {
    while (!end) {
      const data = await input.read();
      if (data === null) return 'closed';
      let forward = '';
      const { active } = current.active;
      for (const key of decodeKeys(data)) {
        const k = press(key);
        if (end) break;
        if (prompt) {
          const { confirm, run, text } = prompt;
          if (confirm) {
            prompt = null;
            if (/^y$/i.test(k)) run('');
          } else if (k === 'enter') {
            prompt = null;
            run(text);
          } else if (k === 'escape' || k === '^c') prompt = null;
          else if (k === 'backspace') prompt.text = text.slice(0, -1);
          else if (k === '^u') prompt.text = '';
          else if (key.name === 'char' && !key.ctrl) prompt.text += key.ch;
        } else if (overlay) {
          const { pick, lines } = overlay;
          if (k === 'q' || k === 'escape' || k === '^c') overlay = null;
          else if (k === 'up' || k === 'k') overlay.at = Math.max(0, overlay.at - 1);
          else if (k === 'down' || k === 'j') overlay.at = Math.min(lines.length - 1, overlay.at + 1);
          else if (k === 'enter' || /^[0-9]$/.test(k)) {
            const i = k === 'enter' ? overlay.at : Number(k);
            overlay = null;
            pick?.(i);
          }
          shown = [];
        } else if (prefix) {
          prefix = false;
          command(key);
        } else if (k === lead) prefix = true;
        else if (active.copy !== null) scroll(active, k);
        else
          forward +=
            key.name === 'paste' && !active.term.bracketedPaste ? key.ch.replace(/\n/g, '\r') : key.raw;
      }
      if (forward) current.active.active.tty.input(forward);
      redraw();
    }
    return end;
  } finally {
    clearInterval(minute);
    clearTimeout(timer);
    current.attached--;
    off();
    resized();
    input.close();
    tty.write('\x1b[?25h\x1b[?1049l');
  }
}

const describe = (p: Proc, s: MuxSession): string =>
  `${s.name}: ${s.windows.length} windows (created ${stamp(p.host, '%a %b %e %H:%M:%S %Y', s.createdAt)})${s.attached ? ' (attached)' : ''}`;

const KEYS: Record<string, string> = {
  enter: '\r',
  'c-m': '\r',
  space: ' ',
  tab: '\t',
  escape: '\x1b',
  bspace: '\x7f',
  up: '\x1b[A',
  down: '\x1b[B',
  right: '\x1b[C',
  left: '\x1b[D'
};
const NOT_HERE = 'no current target';

/** A tmux command that needs no client of its own. Returns an error or information line, or undefined. */
function control(p: Proc, server: MuxServer, words: string[], here?: MuxSession): string | undefined {
  const [verb, ...args] = words;
  const value = (flag: string): string | undefined =>
    args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
  const plain = args.filter((a, i) => !a.startsWith('-') && !/^-[tncsFpxylL]$/.test(args[i - 1] ?? ''));
  const target = value('-t');
  const session =
    target && !target.startsWith('%') && !/^[:.]/.test(target)
      ? server.find(target)
      : (here ?? server.find());
  if (target && !session) return `can't find session: ${target}`;
  if (!session) return NOT_HERE;
  const [, w, q] =
    /:?([^.]*)?(?:\.(\d+))?$/.exec(
      target?.includes(':') ? target.slice(target.indexOf(':')) : target?.startsWith('.') ? target : ''
    ) ?? [];
  const window =
    (w ? session.windows.find((x) => x.index === Number(w) || x.label === w) : undefined) ?? session.active;
  const pane = (q !== undefined ? window.panes[Number(q)] : undefined) ?? window.active;
  switch (verb) {
    case 'split-window':
    case 'splitw': {
      const share = /^(\d+)%?$/.exec(
        value('-p') ?? (value('-l')?.endsWith('%') ? (value('-l') as string) : '')
      )?.[1];
      if (
        !window.split(args.includes('-h'), {
          command: plain.join(' ') || undefined,
          cwd: value('-c'),
          share: share ? 1 - Number(share) / 100 : undefined
        })
      )
        return 'no space for new pane';
      return;
    }
    case 'new-window':
    case 'neww':
      session.open({
        cwd: value('-c') ?? window.active.cwd,
        name: value('-n'),
        command: plain.join(' ') || undefined
      });
      return;
    case 'send-keys':
    case 'send':
      pane.tty.input(
        plain
          .map((word) =>
            args.includes('-l')
              ? word
              : (KEYS[word.toLowerCase()] ??
                (/^(C-|\^)[a-z[\]\\]$/i.test(word)
                  ? String.fromCharCode(word.toUpperCase().charCodeAt(word.length - 1) & 31)
                  : word))
          )
          .join('')
      );
      return;
    case 'select-window':
    case 'selectw':
      session.select(window);
      return;
    case 'select-pane':
    case 'selectp': {
      const direction = { '-L': 'left', '-R': 'right', '-U': 'up', '-D': 'down' }[
        args.find((a) => /^-[LRUD]$/.test(a)) ?? ''
      ] as 'left' | undefined;
      if (direction) window.towards(direction);
      else window.focus(pane);
      return;
    }
    case 'next-window':
    case 'next':
    case 'previous-window':
    case 'prev':
      session.step(verb.startsWith('n') ? 1 : -1);
      return;
    case 'resize-pane':
    case 'resizep': {
      if (args.includes('-Z')) {
        window.zoomed = !window.zoomed && window.panes.length > 1;
        window.fit();
        return;
      }
      const flag = args.find((a) => /^-[LRUD]$/.test(a));
      if (flag)
        window.resizeActive(
          ({ '-L': 'left', '-R': 'right', '-U': 'up', '-D': 'down' } as const)[flag as '-L'],
          Number(plain[0] ?? 1)
        );
      return;
    }
    case 'kill-pane':
    case 'killp':
      pane.kill();
      return;
    case 'kill-window':
    case 'killw':
      window.panes.forEach((x) => x.kill());
      return;
    case 'kill-session':
      session.kill();
      return;
    case 'rename-session':
    case 'rename':
      if (plain[0]) session.name = plain[0];
      session.changed();
      return;
    case 'rename-window':
    case 'renamew':
      window.name = plain[0] ?? null;
      session.changed();
      return;
    case 'clear-history':
      pane.term.history.length = 0;
      return;
    case 'set':
    case 'set-option':
    case 'setw':
    case 'set-window-option':
    case 'bind':
    case 'bind-key':
    case 'unbind':
    case 'unbind-key':
    case 'source-file':
    case 'source':
    case 'display-message':
      return verb === 'display-message' ? plain.join(' ') : undefined;
    default:
      return `unknown command: ${verb}`;
  }
}

async function attach(p: Proc, kind: Kind, session: MuxSession): Promise<number> {
  if (p.env[kind === 'tmux' ? 'TMUX' : 'STY'])
    throw new Fatal(
      kind === 'tmux'
        ? 'sessions should be nested with care, unset $TMUX to force'
        : 'Attaching from inside of screen?',
      1,
      false
    );
  const end = await client(p, session);
  const id = `${session.entry.pid + session.index}.${session.name}`;
  if (kind === 'tmux')
    p.line(
      end === 'detached'
        ? `[detached (from session ${session.name})]`
        : session.server.killed
          ? '[server exited]'
          : '[exited]'
    );
  else p.line(end === 'detached' ? `[detached from ${id}]` : '[screen is terminating]');
  return 0;
}

export const tmux: Program = async (p) => {
  const kind = 'tmux' as const;
  let args = [...p.args];
  while (/^-(f|L|S)$/.test(args[0] ?? '')) args = args.slice(2);
  while (/^-[2uCq]$/.test(args[0] ?? '')) args = args.slice(1);
  if (args[0] === '-V') return p.line('tmux 3.4');
  const [verb = 'new-session', ...rest] = args;
  const socket = `/tmp/tmux-${p.uid}/default`;
  const running = serverOf(p.host, kind, p.user);
  const none = (): Fatal => new Fatal(running ? 'no sessions' : `no server running on ${socket}`, 1, false);

  if (/^(new|new-session)$/.test(verb)) {
    const { opts, rest: words } = options(p, 's:n:dt:c:x:y:APDEe:', {}, { args: rest, stopAtFirst: true });
    const name = typeof opts.s === 'string' ? opts.s.replace(/[.:]/g, '_') : undefined;
    const existing = name ? running?.sessions.find((s) => s.name === name) : undefined;
    if (existing) {
      if (!opts.A) throw new Fatal(`duplicate session: ${name}`, 1, false);
      return attach(p, kind, existing);
    }
    if (!opts.d && p.env.TMUX)
      throw new Fatal('sessions should be nested with care, unset $TMUX to force', 1, false);
    if (!opts.d && (!p.tty || !p.stdin.isTty))
      throw new Fatal('open terminal failed: not a terminal', 1, false);
    const command =
      words.length === 1
        ? words[0]
        : words.map((w) => (/\s/.test(w) ? `'${w.replace(/'/g, "'\\''")}'` : w)).join(' ');
    const session = startServer(p.host, kind, p.user).create({
      name,
      cwd: typeof opts.c === 'string' ? p.path(opts.c) : p.cwd,
      window: typeof opts.n === 'string' ? opts.n : undefined,
      command: command || undefined,
      cols: Number(opts.x ?? p.cols),
      rows: Number(opts.y ?? p.rows) - 1,
      env: p.env
    });
    return opts.d ? 0 : attach(p, kind, session);
  }
  if (/^(a|at|attach|attach-session)$/.test(verb)) {
    const target = rest.includes('-t') ? rest[rest.indexOf('-t') + 1] : undefined;
    if (!running?.sessions.length) throw none();
    const session = running.find(target);
    if (!session) throw new Fatal(`can't find session: ${target}`, 1, false);
    return attach(p, kind, session);
  }
  if (/^(ls|list-sessions)$/.test(verb)) {
    if (!running?.sessions.length) throw none();
    return running.sessions.forEach((s) => p.line(describe(p, s)));
  }
  if (verb === 'kill-server') {
    if (!running) throw none();
    running.killed = true;
    return [...running.sessions].forEach((s) => s.kill());
  }
  if (verb === 'start-server' || verb === 'start') return 0;
  if (!running?.sessions.length) throw none();
  const inside = p.env.TMUX
    ? running.sessions.find((s) => String(s.index) === p.env.TMUX.split(',')[2])
    : undefined;
  if (/^(has|has-session)$/.test(verb)) {
    const target = rest[rest.indexOf('-t') + 1];
    if (!running.find(target)) throw new Fatal(`can't find session: ${target}`, 1, false);
    return 0;
  }
  if (/^(lsw|list-windows)$/.test(verb)) {
    const session =
      running.find(rest.includes('-t') ? rest[rest.indexOf('-t') + 1] : undefined) ?? running.sessions[0];
    return session.windows.forEach((w) =>
      p.line(
        `${w.index}: ${w.label}${w === session.active ? '*' : '-'} (${w.panes.length} panes) [${session.cols}x${session.rows}] @${w.index}${w === session.active ? ' (active)' : ''}`
      )
    );
  }
  if (/^(lsp|list-panes)$/.test(verb)) {
    const session =
      running.find(rest.includes('-t') ? rest[rest.indexOf('-t') + 1] : undefined) ?? running.sessions[0];
    return session.active.panes.forEach((x, i) =>
      p.line(
        `${i}: [${x.term.cols}x${x.term.rows}] [history ${x.term.history.length}/2000] %${x.id}${x === session.active.active ? ' (active)' : ''}`
      )
    );
  }
  if (/^(capturep|capture-pane)$/.test(verb)) {
    const target = rest.includes('-t') ? rest[rest.indexOf('-t') + 1] : undefined;
    const session = target ? running.find(target) : (inside ?? running.find());
    if (!session) throw new Fatal(`can't find pane: ${target}`, 1, false);
    const { term } = session.active.active;
    const { stripAnsi } = await import('../tty/width');
    const back = rest.includes('-S')
      ? term.history
          .slice(rest[rest.indexOf('-S') + 1] === '-' ? 0 : Number(rest[rest.indexOf('-S') + 1]))
          .map(stripAnsi)
      : [];
    return p.line([...back, ...term.plain()].join('\n').trimEnd());
  }
  if (/^(detach|detach-client)$/.test(verb)) {
    if (!inside) throw new Fatal('no current client', 1, false);
    return;
  }
  const problem = control(p, running, [verb, ...rest], inside);
  if (problem) {
    if (verb === 'display-message') return p.line(problem);
    throw new Fatal(problem, 1, false);
  }
};

export const screen: Program = async (p) => {
  const kind = 'screen' as const;
  const { args } = p;
  if (args[0] === '-v' || args[0] === '--version') return p.line('Screen version 4.09.01 (GNU) 20-Aug-23');
  const running = serverOf(p.host, kind, p.user);
  const sessions = running?.sessions ?? [];
  const id = (s: MuxSession): string => `${s.entry.pid + s.index}.${s.name}`;
  const listing = (): string =>
    sessions
      .map(
        (s) =>
          `\t${id(s)}\t(${stamp(p.host, '%m/%d/%y %H:%M:%S', s.createdAt)})\t(${s.attached ? 'Attached' : 'Detached'})\n`
      )
      .join('');
  const directory = `/run/screen/S-${p.user}`;
  if (args.some((a) => /^-(ls|list)$/.test(a))) {
    p.out(
      sessions.length
        ? `There ${sessions.length === 1 ? 'is a screen' : 'are screens'} on:\n${listing()}${sessions.length} Socket${sessions.length === 1 ? '' : 's'} in ${directory}.\n`
        : `No Sockets found in ${directory}.\n\n`
    );
    return sessions.length ? 0 : 1;
  }
  const at = args.findIndex((a) => /^-[dDRmS]*S$/.test(a));
  const name = at >= 0 ? args[at + 1] : undefined;
  if (args.includes('-X')) {
    const session = running?.find(name);
    if (!session) throw new Fatal('No screen session found.', 1, false);
    const [verb, ...words] = args.slice(args.indexOf('-X') + 1);
    if (verb === 'quit' || verb === 'kill') return session.kill();
    if (verb === 'stuff') return session.active.active.tty.input(words.join(' ').replace(/\\n|\^M/g, '\r'));
    throw new Fatal(`-X: unknown command '${verb}'`, 1, false);
  }
  const resume = args.findIndex((a) => /^-(r|R|x|dr|dR|DR|RR|Dr)+$/.test(a));
  if (resume >= 0) {
    const target = args.slice(resume + 1).find((a) => !a.startsWith('-')) ?? name;
    const found = target ? running?.find(target) : sessions.length === 1 ? sessions[0] : undefined;
    if (found) {
      if (found.attached && args[resume] === '-r' && !args.includes('-d'))
        throw new Fatal(`There is a screen on:\n${listing()}There is no screen to be resumed.`, 1, false);
      return attach(p, kind, found);
    }
    if (!/R/.test(args[resume])) {
      if (sessions.length > 1 && !target)
        throw new Fatal(
          `There are several suitable screens on:\n${listing()}Type "screen [-d] -r [pid.]tty.host" to resume one of them.`,
          1,
          false
        );
      throw new Fatal('There is no screen to be resumed' + (target ? ` matching ${target}.` : '.'), 1, false);
    }
  }
  if (args[0] === '-d' && args.length <= 2 && !args.includes('-m')) return 0;
  if (p.env.STY && running) {
    const here = running.sessions.find((s) => p.env.STY.endsWith(`.${s.name}`));
    if (here) {
      here.open({ cwd: p.cwd, command: args.filter((a) => !a.startsWith('-')).join(' ') || undefined });
      return 0;
    }
  }
  const words = args.filter((a, i) => !(a.startsWith('-') && !/\s/.test(a)) && i !== at + 1);
  const rest = at >= 0 ? words : args.filter((a) => !a.startsWith('-'));
  const detached =
    args.some((a) => /^-[dD]mS?$|^-dmS$/.test(a)) || (args.includes('-d') && args.includes('-m'));
  const session = startServer(p.host, kind, p.user).create({
    name: name ?? `${p.tty?.name.replace('/', '-') ?? 'tty'}.${p.host.name}`,
    cwd: p.cwd,
    command: rest.length
      ? rest.map((w) => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, "'\\''")}'`)).join(' ')
      : undefined,
    cols: p.cols,
    rows: p.rows,
    env: p.env
  });
  return detached ? 0 : attach(p, kind, session);
};
