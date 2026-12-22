import { mirror } from '@/mirror';

/* Every typeface a layout uses is put into the picture itself, because a picture cannot load anything and phones and
   computers have different ones installed. */

/** What stands in for the system typefaces everybody writes into style sheets. Same widths where such a twin exists. */
const TWINS: Record<string, string> = {
  arial: 'Arimo',
  helvetica: 'Arimo',
  'helvetica neue': 'Inter',
  'segoe ui': 'Inter',
  '-apple-system': 'Inter',
  blinkmacsystemfont: 'Inter',
  'system-ui': 'Inter',
  'ui-sans-serif': 'Inter',
  'sf pro display': 'Inter',
  'sf pro text': 'Inter',
  'sans-serif': 'Inter',
  'times new roman': 'Tinos',
  times: 'Tinos',
  georgia: 'Gelasio',
  cambria: 'Caladea',
  calibri: 'Carlito',
  'ui-serif': 'Source Serif 4',
  serif: 'Source Serif 4',
  'courier new': 'Cousine',
  courier: 'Cousine',
  menlo: 'JetBrains Mono',
  monaco: 'JetBrains Mono',
  consolas: 'Inconsolata',
  'sf mono': 'JetBrains Mono',
  'ui-monospace': 'JetBrains Mono',
  monospace: 'JetBrains Mono',
  impact: 'Anton',
  'comic sans ms': 'Comic Neue',
  cursive: 'Caveat'
};
const GENERIC = new Set([
  '',
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace'
]);
/** A generic name cannot be given a file, so such text gets a family of this name in front of the real one. */
const OWN = 'mw ';
/** Emoji come from the device: no picture should carry a font of 10 MB for them. */
const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\u200d\ufe0f\u{1f1e6}-\u{1f1ff}]/gu;

interface Use {
  family: string;
  weight: number;
  italic: boolean;
  size: number;
  text: Set<string>;
}

export const familiesOf = (value: string): string[] =>
  value.split(',').map((name) => name.trim().replace(/^['"]|['"]$/g, ''));

/** Which cuts of which typefaces are really seen, and for which characters. */
function usesOf(document: Document): Use[] {
  const view = document.defaultView;
  const uses = new Map<string, Use>();
  if (!view) return [];
  const note = (style: CSSStyleDeclaration, text: string): void => {
    const written = text.replace(EMOJI, '');
    if (!written.trim()) return;
    const weight = Math.min(Math.max(Math.round(Number(style.fontWeight) / 100) || 4, 1), 9) * 100;
    const italic = style.fontStyle !== 'normal';
    const size = parseFloat(style.fontSize) || 16;
    // A picture that names no family at all gets the sans serif.
    const [family = 'sans-serif'] = familiesOf(style.fontFamily).filter(Boolean);
    const key = `${family}|${weight}|${italic}`;
    const use = uses.get(key) ?? { family, weight, italic, size: 0, text: new Set<string>() };
    use.size = Math.max(use.size, size);
    const all =
      style.textTransform === 'none' ? written : written + written.toUpperCase() + written.toLowerCase();
    for (const character of all) if (character > ' ') use.text.add(character);
    uses.set(key, use);
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent && !parent.closest('style,title')) note(view.getComputedStyle(parent), node.textContent ?? '');
  }
  for (const element of document.body.querySelectorAll('*'))
    for (const part of ['::before', '::after']) {
      const style = view.getComputedStyle(element, part);
      const written = /^"(.+)"$/s.exec(style.content)?.[1];
      if (written) note(style, written);
    }
  return [...uses.values()].sort((a, b) => b.text.size - a.text.size).slice(0, 9);
}

/** Puts the typefaces into the document. Returns the names nobody knows. */
export async function dress(document: Document): Promise<string[]> {
  const view = document.defaultView;
  if (!view) return [];
  for (const element of [document.body, ...document.body.querySelectorAll<HTMLElement>('*')]) {
    const [first = ''] = familiesOf(view.getComputedStyle(element).fontFamily);
    if (GENERIC.has(first.toLowerCase()))
      element.style.fontFamily = `"${OWN}${TWINS[first.toLowerCase()] ?? 'Inter'}"`;
  }
  const unknown = new Set<string>();
  const rules = await Promise.all(
    usesOf(document).map(async ({ family, weight, italic, size, text }) => {
      const wanted = family.startsWith(OWN)
        ? family.slice(OWN.length)
        : (TWINS[family.toLowerCase()] ?? family);
      const cut = { weight, italic, size, text: [...text].sort().join('') };
      let face = await mirror.typeface({ family: wanted, ...cut });
      if (!face) {
        unknown.add(family);
        face = await mirror.typeface({ family: 'Inter', ...cut });
      }
      return face
        ? `@font-face{font-family:${JSON.stringify(family)};font-weight:${face.weight};font-style:${face.italic ? 'italic' : 'normal'};src:url(${face.dataUrl})}`
        : '';
    })
  );
  const style = document.createElement('style');
  style.textContent = rules.join('\n');
  document.head.append(style);
  await Promise.all([...document.fonts].map((face) => face.load().catch(() => undefined)));
  return [...unknown];
}
