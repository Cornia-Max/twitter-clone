import { mirror } from '@/mirror';

const SYSTEM_FONTS =
  /^(system-ui|ui-[\w-]+|-apple-system|blinkmacsystemfont|serif|sans-serif|monospace|cursive|fantasy|inherit|initial|unset|arial|helvetica( neue)?|verdana|tahoma|trebuchet ms|georgia|garamond|palatino( linotype)?|book antiqua|times( new roman)?|courier( new)?|menlo|monaco|consolas|segoe ui|roboto mono fallback|impact|comic sans ms|lucida.*|var\(.*)$/i;
const LETTERS =
  Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') +
  'àáâäåæçèéêëìíîïñòóôöøùúûüßœÀÁÄÅÆÇÉÈÖØÜ£€©®™°·•–—‘’“”…→←↗×✓';
const MOST_FAMILIES = 3;

/** Families a style sheet names first, without the ones every computer has. */
export function familiesIn(css: string): string[] {
  const found = [
    ...css.matchAll(
      /(?:font-family\s*:|font\s*:[^;{}]*?\d(?:px|rem|em|%)(?:\s*\/\s*[\d.]+\w*)?\s|--[\w-]*(?:font|sans|serif|mono|display|body|head|text|type)[\w-]*\s*:)\s*([^;{}]+)/gi
    )
  ]
    .map(([, value]) =>
      value
        .split(',')[0]
        .trim()
        .replace(/^['"]|['"]$/g, '')
    )
    .filter((name) => /^[A-Z][\w ]{1,40}$/.test(name) && !SYSTEM_FONTS.test(name));
  return [...new Set(found)].slice(0, MOST_FAMILIES);
}

const weightsIn = (css: string): string[] => {
  const named = css.replace(/font-weight\s*:\s*bold/gi, 'font-weight:700');
  const used = [...named.matchAll(/font-weight\s*:\s*([1-9]00)|font\s*:\s*(?:italic\s+)?([1-9]00)\s/gi)].map(
    ([, a, b]) => a ?? b
  );
  return [...new Set(['400', ...used, '700'])].slice(0, 4).sort();
};

async function family(name: string, weights: string[]): Promise<string> {
  for (const axis of [`:wght@${weights.join(';')}`, '']) {
    const address = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name)}${axis}&display=swap&text=${encodeURIComponent(LETTERS)}`;
    const sheet = await mirror.raw(address);
    if (sheet?.status !== 200 || !/css/.test(sheet.contentType)) continue;
    const rules = await Promise.all(
      [...sheet.body.matchAll(/@font-face\s*\{[^}]*\}/g)].slice(0, 6).map(async ([rule]) => {
        const [, url] = /url\((https:[^)]+)\)/.exec(rule) ?? [];
        const file = url && (await mirror.raw(url, { base64: true }));
        if (!file || file.status !== 200 || !file.encoding || file.truncated) return '';
        return rule.replace(/url\([^)]+\)/, `url(data:font/ttf;base64,${file.body})`);
      })
    );
    return rules.join('');
  }
  return '';
}

/**
 * The typefaces of an invented site as data: addresses, so that its pages never ask anybody for anything. Only the letters
 * of western languages; a face that cannot be had leaves the next one of its stack.
 */
export async function typefaces(css: string): Promise<string> {
  const weights = weightsIn(css);
  const faces = await Promise.all(familiesIn(css).map((name) => family(name, weights).catch(() => '')));
  return faces.join('');
}
