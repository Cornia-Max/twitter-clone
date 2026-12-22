import type { KeyboardEvent } from 'react';

const TYPED = /^(text|search|email|url|tel|password|number|date|datetime-local|time)$/;

/**
 * For the body of a dialog: Enter in one of its fields presses the last button of the row below, as the enter key of a
 * phone keyboard does in a form.
 */
export function enterSubmits(event: KeyboardEvent<HTMLElement>): void {
  const field = event.target;
  if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing) return;
  if (!(field instanceof HTMLInputElement) || field.form || !TYPED.test(field.type)) return;
  const last = [
    ...(event.currentTarget.nextElementSibling?.querySelectorAll<HTMLButtonElement>('button') ?? [])
  ].at(-1);
  if (!last || last.disabled) return;
  event.preventDefault();
  last.click();
}
