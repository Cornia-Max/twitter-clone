const NAMES: Record<string, string> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ' ': 'space',
  Escape: 'escape',
  '`': '`',
  '\\': '\\'
};
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

type Press = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;
/** 'ctrl+shift+p'. Cmd counts as Ctrl on a Mac. Null for a modifier alone. */
export function pressOf(event: Press, mac = isMac): string | null {
  if (/^(Control|Shift|Alt|Meta|Dead|Unidentified)$/.test(event.key)) return null;
  const digit = /^Digit(\d)$/.exec(event.code)?.[1];
  const sign = {
    Backquote: '`',
    Backslash: '\\',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Minus: '-',
    Equal: '='
  }[event.code];
  const letter = /^Key([A-Z])$/.exec(event.code)?.[1];
  // With Alt or Shift held the key itself reads differently; what is printed on it does not.
  const key = event.altKey || event.shiftKey ? (digit ?? sign ?? letter) : undefined;
  const name = NAMES[event.key] ?? (key ?? event.key).toLowerCase();
  const ctrl = mac ? event.metaKey || event.ctrlKey : event.ctrlKey;
  return `${ctrl ? 'ctrl+' : ''}${event.shiftKey ? 'shift+' : ''}${event.altKey ? 'alt+' : ''}${name}`;
}

const SHOWN: Record<string, string> = {
  ctrl: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  escape: 'Escape',
  space: 'Space',
  enter: 'Enter',
  delete: 'Delete',
  pagedown: 'PageDown',
  pageup: 'PageUp'
};
/** 'ctrl+k ctrl+t' → [['Ctrl', 'K'], ['Ctrl', 'T']] */
export const keyCaps = (keys: string): string[][] =>
  keys
    .split(' ')
    .map((press) =>
      press
        .split(/\+(?!$)/)
        .map((part) => SHOWN[part] ?? (part.length === 1 || /^f\d+$/.test(part) ? part.toUpperCase() : part))
    );
export const keyText = (keys: string): string =>
  keyCaps(keys)
    .map((caps) => caps.join('+'))
    .join(' ');

/** Follows two-step shortcuts such as Ctrl+K Ctrl+T. */
export function createMatcher(): (
  press: string,
  bindings: Map<string, string>
) => { command?: string; waiting?: string } {
  let first = '';
  return (press, bindings) => {
    const keys = first ? `${first} ${press}` : press;
    first = '';
    const command = bindings.get(keys);
    if (command) return { command };
    if ([...bindings.keys()].some((known) => known.startsWith(`${keys} `))) {
      first = keys;
      return { waiting: keys };
    }
    return {};
  };
}
