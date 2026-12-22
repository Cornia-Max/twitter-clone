import { vi } from 'vitest';
import { openShell } from './index';
import { terminals } from './session';
import { VTerm } from './tty/vterm';
import type { ShellSession, TerminalSession } from '@/contracts/runtime';

let volumes = 0;

/** Tests: a shell on a fresh volume that collects its output. */
export function testShell(
  options: { volume?: string; user?: string; answers?: string[] } = {}
): ShellSession & { $: (line: string) => Promise<{ out: string; err: string; status: number }> } {
  const shell = openShell({
    volume: options.volume ?? `t${++volumes}`,
    cwd: '/',
    user: options.user ?? 'root',
    host: 'box'
  });
  const answers = [...(options.answers ?? [])];
  return Object.assign(shell, {
    $: async (line: string) => {
      let out = '';
      let err = '';
      const status = await shell.run(line, {
        out: (t) => (out += t),
        err: (t) => (err += t),
        readLine: () => Promise.resolve(answers.shift() ?? ''),
        cols: 80,
        rows: 24
      });
      return { out, err, status };
    }
  });
}

export interface TestTerminal {
  session: TerminalSession;
  /** Types text; '\r' is Enter. */
  type: (text: string) => void;
  /** What the window shows now, without blank lines at the end. */
  screen: () => string;
  /** Resolves once the window shows this text. */
  shows: (text: string | RegExp) => Promise<string>;
}

/** Tests: an interactive shell in a window. */
export function testTerminal(
  options: { volume?: string; cols?: number; rows?: number; user?: string; host?: string } = {}
): TestTerminal {
  const { cols = 80, rows = 24 } = options;
  const view = new VTerm(cols, rows);
  const session = terminals.open({
    volume: options.volume ?? `t${++volumes}`,
    cwd: '/',
    user: options.user ?? 'root',
    host: options.host ?? 'box'
  });
  session.attach({ cols, rows, write: (data) => view.write(data) });
  const screen = (): string => view.plain().join('\n').trimEnd();
  return {
    session,
    type: (text) => session.input(text),
    screen,
    shows: (text) =>
      vi.waitFor(
        () => {
          const now = screen();
          if (typeof text === 'string' ? !now.includes(text) : !text.test(now))
            throw new Error(`"${text}" is not on the screen:\n${now}`);
          return now;
        },
        { timeout: 4000, interval: 10 }
      )
  };
}
