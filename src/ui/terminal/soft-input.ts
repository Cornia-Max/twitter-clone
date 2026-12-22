/**
 * Typing on a phone. On-screen keyboards do not send key presses: they edit the text field, a word at a time, and go
 * back to correct what they wrote. Every edit is turned into the backspaces and characters that repeat it in the
 * terminal, at once instead of at the end of the word.
 */

/** Something for Backspace to delete, or the keyboard would report nothing. */
const FILLER = '\u00a0'.repeat(8);

/** What to type so that `before` becomes `after`. */
export function keystrokesFor(before: string, after: string): string {
  const old = [...before];
  const now = [...after];
  let same = 0;
  while (same < old.length && same < now.length && old[same] === now[same]) same++;
  return '\x7f'.repeat(old.length - same) + now.slice(same).join('').replace(/\r?\n/g, '\r');
}

/**
 * Takes over a terminal's text field while `active()` says that the player types on glass. `host` must be an ancestor
 * of the field, so that the terminal's own handlers never see what is handled here.
 */
export function attachSoftInput(
  host: HTMLElement,
  field: HTMLTextAreaElement,
  options: { active: () => boolean; send: (data: string) => void }
): () => void {
  let known = FILLER;
  let composing = false;

  const refill = (): void => {
    if (composing || !options.active()) return;
    field.value = known = FILLER;
    field.setSelectionRange(FILLER.length, FILLER.length);
  };
  const isField = (event: Event): boolean => event.target === field && options.active();

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!isField(event)) return;
    // 229 announces an edit; a real key code is a hardware keyboard or Enter, which the terminal handles itself.
    if (event.keyCode === 229 || event.key === 'Unidentified') event.stopPropagation();
    else setTimeout(refill, 0);
  };
  const onInput = (event: Event): void => {
    if (!isField(event)) return;
    event.stopPropagation();
    const { value } = field;
    const data = keystrokesFor(known, value);
    known = value;
    if (data) options.send(data);
    if (!composing && (value.length < FILLER.length || value.length > 200 || /\n/.test(value))) refill();
  };
  const onComposition = (event: Event): void => {
    if (!isField(event)) return;
    event.stopPropagation();
    composing = event.type !== 'compositionend';
  };
  const onFocus = (event: Event): void => {
    composing = false;
    if (event.target === field) refill();
  };

  const listeners: [string, (event: never) => void][] = [
    ['keydown', onKeyDown],
    ['input', onInput],
    ['compositionstart', onComposition],
    ['compositionupdate', onComposition],
    ['compositionend', onComposition],
    ['focus', onFocus]
  ];
  for (const [type, listener] of listeners) host.addEventListener(type, listener as EventListener, true);
  return () => {
    for (const [type, listener] of listeners) host.removeEventListener(type, listener as EventListener, true);
  };
}
