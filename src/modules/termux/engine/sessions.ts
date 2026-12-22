import { service as kernelService, tryService } from '@/kernel/services';
import { closeTask, os, osUi, toast } from '@/os/api';
import { config, HOME } from './config';
import { service } from './state';
import type { TerminalSession } from '@/contracts/runtime';
import type { OpenSession } from './state';

export const MAX_SESSIONS = 8;
export const APP = 'terminal';

/** What the shell tells about a session beyond the shared contract. */
type Details = TerminalSession & {
  exitCode?: number;
  pid?: number;
  windowTitle?: string;
  /** SIGKILL for the shell; the window stays and says so. */
  kill?: () => void;
};

export const terminalOf = (id: string | null): Details | undefined =>
  id ? tryService('terminals')?.get(id) : undefined;

const inFront = (): boolean => os.get().front === APP;

export function sessionLabel(session: OpenSession): string {
  const index = service.get().sessions.findIndex((s) => s.id === session.id);
  const title = terminalOf(session.id)?.windowTitle ?? '';
  return `[${index + 1}]${session.name ? ` ${session.name}` : ''}${title ? `${session.name ? '\n' : ' '}${title}` : ''}`;
}

let lastToast: string | undefined;
/** One message at a time: the next session's name takes the place of the one before. */
function announce(text: string): void {
  osUi.set((s) => void (s.toasts = s.toasts.filter((t) => t.id !== lastToast)));
  toast(text);
  lastToast = osUi.get().toasts.at(-1)?.id;
}

/** Makes a session the visible one. */
export function switchTo(id: string, quiet = false): void {
  const { sessions, current } = service.get();
  const session = sessions.find((s) => s.id === id);
  if (!session || current === id) return;
  service.set((s) => void (s.current = id));
  if (!quiet && inFront() && config.get().sessionToasts) announce(sessionLabel(session));
}

export function step(by: 1 | -1): void {
  const { sessions, current } = service.get();
  if (!sessions.length) return;
  const at = sessions.findIndex((s) => s.id === current);
  switchTo(sessions[(at + by + sessions.length) % sessions.length].id);
}

export interface NewSession {
  name?: string;
  failsafe?: boolean;
  /** A rented machine instead of the phone. */
  machineId?: string;
}

/** Returns the id, or null when there are already as many as the app allows. */
export function newSession({ name = '', failsafe = false, machineId }: NewSession = {}): string | null {
  const { sessions, current } = service.get();
  if (sessions.length >= MAX_SESSIONS) return null;
  const terminals = kernelService('terminals');
  const machine = machineId ? tryService('compute')?.machine(machineId) : undefined;
  const here = terminalOf(current);
  const local = {
    volume: 'phone',
    // A second window starts where the first one is.
    cwd: here && !here.machineId && !failsafe ? here.cwd : config.get().startDirectory || HOME,
    user: 'u0_a287',
    host: 'localhost',
    /** Android's bare shell, for when a mistake in ~/.bashrc locks the normal one out. */
    failsafe
  };
  const opened = machine
    ? terminals.open({
        machineId: machine.id,
        volume: machine.volume,
        cwd: '~',
        user: machine.ssh?.user ?? 'root',
        host: machine.ssh?.host ?? machine.name
      })
    : terminals.open(local);
  service.set((s) => {
    s.sessions.push({ id: opened.id, name: name || (machine?.name ?? ''), failsafe });
    if (!s.current) s.current = opened.id;
  });
  switchTo(opened.id, sessions.length === 0);
  return opened.id;
}

export function rename(id: string, name: string): void {
  service.set((s) => {
    const session = s.sessions.find((one) => one.id === id);
    if (session) session.name = name.trim();
  });
}

/** Closes the window of a session. Without any left the app closes. */
export function remove(id: string): void {
  const { sessions, current } = service.get();
  const at = sessions.findIndex((s) => s.id === id);
  if (at < 0) return;
  const terminal = terminalOf(id);
  const left = sessions.filter((s) => s.id !== id);
  service.set((s) => {
    s.sessions = left;
    if (current === id) s.current = null;
  });
  terminal?.close();
  if (!left.length) {
    if (inFront()) closeTask(APP);
  } else if (current === id) switchTo(left[Math.min(at, left.length - 1)].id);
}

/** "Kill process": ends the program; its window says so and stays until Enter. */
export function kill(id: string): void {
  const terminal = terminalOf(id);
  if (terminal?.kill) terminal.kill();
  else remove(id);
}

/** The notification's Exit: every session, the wake lock and the app. */
export function exitApp(): void {
  const { sessions } = service.get();
  service.set((s) => {
    s.sessions = [];
    s.current = null;
    s.wakeLock = false;
  });
  for (const { id } of sessions) terminalOf(id)?.close();
  closeTask(APP);
}

/** Notices sessions whose program ended or that somebody else closed. */
export function watchSessions(): () => void {
  const terminals = kernelService('terminals');
  return terminals.subscribe(() => {
    for (const session of service.get().sessions) {
      const terminal: Details | undefined = terminals.get(session.id);
      if (!terminal) remove(session.id);
      else if (terminal.status === 'exited' && !session.ended) {
        const code = terminal.exitCode ?? 0;
        const label = sessionLabel(session);
        if (service.get().current !== session.id || !inFront()) toast(`${label} - exited`);
        // 130 is Ctrl+C: nobody needs to read what happened.
        if (code === 0 || code === 130) remove(session.id);
        else
          service.set((s) => {
            const one = s.sessions.find((other) => other.id === session.id);
            if (one) one.ended = { failed: true };
          });
      }
    }
  });
}
