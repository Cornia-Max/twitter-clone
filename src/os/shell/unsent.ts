import { MINUTE } from '@/kernel/clock';
import { os } from '../api';
import type { Unsubscribe } from '@/contracts/common';

/* What the player has typed and not sent yet. Most of it lives in the fields only and is gone after a restart. */

interface Typed {
  field: WeakRef<HTMLElement>;
  /** The screen it was typed on. */
  screen: string;
  at: number;
  empty: boolean;
}
const typed: Typed[] = [];
/** A form in several steps keeps its first fields only in memory while the next step is shown. */
const STEPS_FOR = 15 * MINUTE;

const screenNow = (): string => {
  const { front, tasks } = os.get();
  return `${front} ${tasks.find((task) => task.appId === front)?.stack.at(-1)}`;
};
const textIn = (field: HTMLElement): string =>
  field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
    ? field.value
    : (field.textContent ?? '');
/** Nobody misses a search, a switch or the line of a terminal. */
const isText = (field: HTMLElement): boolean =>
  !(
    field instanceof HTMLInputElement &&
    /^(checkbox|radio|range|color|file|search|button|submit)$/.test(field.type)
  ) && !field.closest('[role=search], [role=searchbox], [role=combobox], .xterm');

function remember(event: Event): void {
  const field = event.target;
  if (!(field instanceof HTMLElement) || !isText(field)) return;
  const known = typed.findIndex((entry) => entry.field.deref() === field);
  if (known >= 0) typed.splice(known, 1);
  typed.push({
    field: new WeakRef(field),
    screen: screenNow(),
    at: Date.now(),
    empty: !textIn(field).trim()
  });
  if (typed.length > 40) typed.shift();
}

export function hasUnsent(): boolean {
  const screen = screenNow();
  return typed.some(({ field, screen: where, at, empty }) => {
    const el = field.deref();
    if (el?.isConnected) return textIn(el).trim() !== '';
    // An app empties its field after sending.
    if (empty || (el && !textIn(el).trim())) return false;
    return where === screen && Date.now() - at < STEPS_FOR;
  });
}

export function watchTyping(): Unsubscribe {
  document.addEventListener('input', remember, true);
  return () => document.removeEventListener('input', remember, true);
}
