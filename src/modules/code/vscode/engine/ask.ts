import { newId } from '@/kernel/ids';
import { clock, SECOND } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { live } from './state';
import type { CodiconName } from '../ui/icon';
import type { Notice } from './state';

export interface Pick<T = unknown> {
  label: string;
  description?: string;
  detail?: string;
  icon?: CodiconName;
  /** A line above it with this name. */
  group?: string;
  /** Right-aligned, for shortcuts. */
  hint?: string;
  value: T;
  /** Stays whatever is typed. */
  always?: boolean;
}
export type Asking =
  | {
      kind: 'pick';
      title?: string;
      placeholder: string;
      items: Pick[];
      /** Offers something for what was typed. */
      typed?: (text: string) => Pick | null;
      done: (value: unknown) => void;
    }
  | {
      kind: 'input';
      title?: string;
      placeholder?: string;
      prompt?: string;
      value: string;
      secret?: boolean;
      problem?: (text: string) => string | null;
      done: (value: string | null) => void;
    }
  /** '' finds files, '>' commands, ':' a line, '@' a symbol. */
  | { kind: 'open'; text: string }
  | {
      kind: 'box';
      text: string;
      detail?: string;
      severity: 'info' | 'warning' | 'error';
      buttons: string[];
      done: (button: string | null) => void;
    };

export const asking = createSlice(
  'vscode_asking',
  () => ({
    now: null as Asking | null,
    /** Counts questions, so that each starts with empty fields. */
    round: 0
  }),
  {
    persist: false
  }
);

const show = (next: Asking): void => {
  const { now } = asking.get();
  asking.set((s) => {
    s.now = next;
    s.round++;
  });
  if (now && 'done' in now) now.done(null as never);
};
export const dismiss = (): void => {
  const { now } = asking.get();
  asking.set((s) => void (s.now = null));
  if (now && 'done' in now) now.done(null as never);
};
/** Answers the question on the screen and closes it. */
export function answer(value: unknown): void {
  const { now } = asking.get();
  asking.set((s) => void (s.now = null));
  if (now && 'done' in now) (now.done as (value: unknown) => void)(value);
}

export const quickOpen = (text = ''): void => show({ kind: 'open', text });

export const pick = <T>(input: {
  title?: string;
  placeholder: string;
  items: Pick<T>[];
  typed?: (text: string) => Pick<T> | null;
}): Promise<T | null> =>
  new Promise((resolve) =>
    show({ kind: 'pick', ...input, done: (value) => resolve(value as T | null) } as Asking)
  );

export const input = (options: {
  title?: string;
  placeholder?: string;
  prompt?: string;
  value?: string;
  secret?: boolean;
  problem?: (text: string) => string | null;
}): Promise<string | null> =>
  new Promise((resolve) => show({ kind: 'input', value: '', ...options, done: resolve }));

/** A modal box. Resolves with the button, or null when it was cancelled. */
export const box = <B extends string>(
  text: string,
  options: { detail?: string; severity?: 'info' | 'warning' | 'error'; buttons: B[] }
): Promise<B | null> =>
  new Promise((resolve) =>
    show({
      kind: 'box',
      text,
      severity: 'warning',
      ...options,
      done: (button) => resolve(button as B | null)
    })
  );

/** A message in the corner. Those without buttons go away by themselves. */
export function notice(
  text: string,
  options: {
    severity?: Notice['severity'];
    source?: string;
    actions?: Notice['actions'];
    busy?: boolean;
  } = {}
): string {
  const id = newId('note');
  const { severity = 'info', actions = [], source, busy } = options;
  live.set((s) => {
    s.notices.unshift({ id, at: clock.now(), text, severity, actions, source, busy });
    s.notices.splice(30);
  });
  if (!actions.length && !busy)
    setTimeout(
      () => patchNotice(id, (n) => void (n.hidden = true)),
      severity === 'info' ? 6 * SECOND : 12 * SECOND
    );
  return id;
}
export const patchNotice = (id: string, change: (notice: Notice) => void): void =>
  live.set((s) => {
    const found = s.notices.find((one) => one.id === id);
    if (found) change(found);
  });
export const dropNotice = (id: string): void =>
  live.set((s) => void (s.notices = s.notices.filter((one) => one.id !== id)));
