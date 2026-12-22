/**
 * What browsers of the last two or three years lack and the apps use. Loaded before everything else (pages/_app).
 * Safari before 17.4 and Chrome before 117 cannot group; Firefox and Safari before 26 do not let a field grow with its
 * text.
 */

type KeyOf<T, K> = (item: T, index: number) => K;

export function mapGroupBy<T, K>(items: Iterable<T>, keyOf: KeyOf<T, K>): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  let index = 0;
  for (const item of items) {
    const key = keyOf(item, index++);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export function objectGroupBy<T, K extends PropertyKey>(
  items: Iterable<T>,
  keyOf: KeyOf<T, K>
): Partial<Record<K, T[]>> {
  const groups = Object.create(null) as Partial<Record<K, T[]>>;
  for (const [key, group] of mapGroupBy(items, keyOf)) (groups[key] ??= []).push(...group);
  return groups;
}

const add = (target: object | undefined, name: string, value: unknown): void => {
  if (target && !(name in target))
    Object.defineProperty(target, name, { value, writable: true, configurable: true });
};

/** Fields that grow with their text. React changes them without an event, for example when a message was sent. */
function growFields(): void {
  let planned = false;
  const seen = new WeakMap<HTMLTextAreaElement, string>();
  const fit = (): void => {
    planned = false;
    for (const field of document.querySelectorAll<HTMLTextAreaElement>('textarea.field-sizing-content')) {
      const now = `${field.clientWidth} ${field.value || field.placeholder}`;
      if (!field.clientWidth || seen.get(field) === now) continue;
      seen.set(field, now);
      field.style.height = 'auto';
      field.rows = 1;
      field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
    }
  };
  const plan = (): void => {
    if (planned) return;
    planned = true;
    requestAnimationFrame(fit);
  };
  for (const event of ['input', 'focusin', 'resize']) addEventListener(event, plan, { passive: true });
  new MutationObserver(plan).observe(document.documentElement, { childList: true, subtree: true });
}

/**
 * Safari, and every browser of an iPhone, erases what a page has saved once it was not opened for seven days of
 * browsing. Pages on the home screen are spared, but they have a storage of their own.
 */
export const forgetsUnvisited = (): boolean =>
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrom(e|ium)|Android/.test(navigator.userAgent) &&
  !matchMedia('(display-mode: standalone)').matches;

export function install(): void {
  add(Map, 'groupBy', mapGroupBy);
  add(Object, 'groupBy', objectGroupBy);
  if (typeof window === 'undefined') return;
  add(window, 'requestIdleCallback', (run: IdleRequestCallback) =>
    setTimeout(() => run({ didTimeout: false, timeRemaining: () => 10 }), 50)
  );
  add(window, 'cancelIdleCallback', (id: number) => clearTimeout(id));
  add(Element.prototype, 'checkVisibility', function (this: Element) {
    return this.getClientRects().length > 0 && getComputedStyle(this).visibility !== 'hidden';
  });
  if (!CSS.supports('field-sizing', 'content')) growFields();
}
