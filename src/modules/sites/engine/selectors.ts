/* Selectors that still find an element after the site was rebuilt around it. */

const quote = (value: string): string => `"${value.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ')}"`;
const escapeName = (name: string): string =>
  name.replace(/^(\d)/, '\\3$1 ').replace(/[^\w\-\\ \u00a0-\uffff]/g, '\\$&');

/** Generated names change with the next build; long or numbered ones usually are generated. */
const lasting = (name: string): boolean =>
  /^[a-z][\w-]{1,48}$/i.test(name) &&
  !/\d{3,}|^(css|sc|jsx|svelte|radix|react|headlessui)-|__\w{5,}$|[a-z]\d[A-Z]|^(?=\w{0,6}[A-Z\d])[A-Za-z\d]{5,7}_/.test(
    name
  );

const OWN = /^data-mw/;

function byItself(element: Element): string[] {
  const tag = element.localName;
  const found: string[] = [];
  const id = element.getAttribute('id');
  if (id && lasting(id)) found.push(`#${escapeName(id)}`);
  for (const name of ['data-testid', 'data-test', 'data-section', 'data-component', 'name', 'aria-label']) {
    const value = element.getAttribute(name);
    if (value && value.length < 80) found.push(`${tag}[${name}=${quote(value)}]`);
  }
  if (tag === 'a') {
    const href = element.getAttribute('href');
    if (href && href.length > 1 && href.length < 300) found.push(`a[href=${quote(href)}]`);
  }
  if (tag === 'img') {
    const alt = element.getAttribute('alt');
    if (alt && alt.length < 120) found.push(`img[alt=${quote(alt)}]`);
  }
  const classes = [...element.classList].filter(lasting);
  for (const name of classes.slice(0, 6)) found.push(`${tag}.${escapeName(name)}`);
  if (classes.length > 1)
    found.push(
      `${tag}${classes
        .slice(0, 4)
        .map((c) => `.${escapeName(c)}`)
        .join('')}`
    );
  return found;
}

const only = (root: ParentNode, selector: string, element: Element): boolean => {
  try {
    const found = root.querySelectorAll(selector);
    return found.length === 1 && found[0] === element;
  } catch {
    return false;
  }
};

const step = (element: Element): string => {
  const tag = element.localName;
  const same = element.parentElement
    ? [...element.parentElement.children].filter(({ localName }) => localName === tag)
    : [element];
  return same.length === 1 ? tag : `${tag}:nth-of-type(${same.indexOf(element) + 1})`;
};

/** A selector that finds exactly this element under `root` (the body). */
export function selectorOf(element: Element, root: Element): string {
  if (element === root) return 'body';
  const own = byItself(element).find((selector) => only(root, selector, element));
  if (own) return own;
  // The nearest ancestor that can be named, and the way down from there.
  let way = step(element);
  for (let up = element.parentElement; up; up = up.parentElement) {
    if (up === root) return `body > ${way}`;
    const anchor = byItself(up).find((selector) => only(root, selector, up));
    if (anchor) return `${anchor} > ${way}`;
    way = `${step(up)} > ${way}`;
  }
  return way;
}

/** The way from `root` down to an element inside it; ':scope' for the root itself. */
export function selectorWithin(element: Element, root: Element): string {
  let way = '';
  for (let at: Element | null = element; at && at !== root; at = at.parentElement)
    way = ` > ${step(at)}${way}`;
  return `:scope${way}`;
}

export const withoutMarks = (element: Element): Element => {
  const copy = element.cloneNode(true) as Element;
  for (const node of [copy, ...copy.querySelectorAll('*')])
    for (const { name } of [...node.attributes]) if (OWN.test(name)) node.removeAttribute(name);
  return copy;
};
