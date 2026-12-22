export interface Emoji {
  char: string;
  name: string;
  /** Lower-case words it can be found by: name, tags and shortcodes. */
  search: string;
  shortcode: string;
  /** Light to dark, when it has skin tones. */
  skins?: string[];
}
export interface EmojiGroup {
  id: string;
  name: string;
  emojis: Emoji[];
}

const GROUPS: { id: string; name: string; from: number[] }[] = [
  { id: 'people', name: 'Smileys & People', from: [0, 1] },
  { id: 'nature', name: 'Animals & Nature', from: [3] },
  { id: 'food', name: 'Food & Drink', from: [4] },
  { id: 'activity', name: 'Activity', from: [6] },
  { id: 'travel', name: 'Travel & Places', from: [5] },
  { id: 'objects', name: 'Objects', from: [7] },
  { id: 'symbols', name: 'Symbols', from: [8] },
  { id: 'flags', name: 'Flags', from: [9] }
];

type Codes = Record<string, string | string[]>;
const asList = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

/**
 * Tells emoji this device's font knows from ones it would draw as a box or fall apart into parts. New emoji arrive
 * every year; phones hide those they cannot draw.
 */
function supportCheck(): (char: string) => boolean {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!context) return () => true;
  context.canvas.width = context.canvas.height = 24;
  context.font = '16px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
  context.textBaseline = 'top';
  const normal = context.measureText('😀').width;
  const coloured = (char: string): boolean => {
    context.clearRect(0, 0, 24, 24);
    context.fillStyle = '#000';
    context.fillText(char, 0, 2);
    const { data } = context.getImageData(0, 0, 24, 24);
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] > 40 && Math.max(data[i], data[i + 1], data[i + 2]) > 60) return true;
    return false;
  };
  if (!coloured('😀')) return () => true;
  return (char) => {
    if (context.measureText(char).width > normal * 1.4) return false;
    const code = char.codePointAt(0) ?? 0;
    return code < 0x1fa70 || code > 0x1faff || coloured(char);
  };
}

let groups: Promise<EmojiGroup[]> | undefined;
/** Every emoji people can type, grouped like on phones. Loaded once, on first use. */
export function loadEmoji(): Promise<EmojiGroup[]> {
  groups ??= Promise.all([
    import('emojibase-data/en/compact.json'),
    import('emojibase-data/en/shortcodes/emojibase.json')
  ]).then(([data, codes]) => {
    const shortcodes = codes.default as Codes;
    const drawable = supportCheck();
    const sorted = [...data.default].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return GROUPS.map(({ id, name, from }) => ({
      id,
      name,
      emojis: from.flatMap((group) =>
        sorted
          .filter((entry) => entry.group === group && drawable(entry.unicode))
          .map((entry) => {
            const names = asList(shortcodes[entry.hexcode]);
            return {
              char: entry.unicode,
              name: entry.label,
              shortcode: names[0] ?? entry.label.replace(/\s+/g, '_'),
              search: [entry.label, ...(entry.tags ?? []), ...names].join(' ').toLowerCase(),
              skins: entry.skins
                ?.filter((skin) => !/-1F3F[B-F].*-1F3F[B-F]/.test(skin.hexcode))
                .slice(0, 5)
                .map((skin) => skin.unicode)
            };
          })
      )
    }));
  });
  groups.catch(() => (groups = undefined));
  return groups;
}

let table: Promise<Map<string, string>> | undefined;
/** GitHub's `:shortcodes:`. */
export function loadShortcodes(): Promise<Map<string, string>> {
  table ??= Promise.all([
    import('emojibase-data/en/compact.json'),
    import('emojibase-data/en/shortcodes/github.json')
  ]).then(([data, codes]) => {
    const shortcodes = codes.default as Codes;
    const map = new Map<string, string>();
    for (const entry of data.default)
      for (const name of asList(shortcodes[entry.hexcode])) map.set(name, entry.unicode);
    return map;
  });
  table.catch(() => (table = undefined));
  return table;
}

/** Best matches first: whole name, then word starts, then anywhere. */
export function searchEmoji(all: EmojiGroup[], query: string): Emoji[] {
  const words = query
    .toLowerCase()
    .replace(/:/g, '')
    .trim()
    .split(/[\s_]+/)
    .filter(Boolean);
  if (!words.length) return [];
  const scored: [number, Emoji][] = [];
  for (const group of all)
    for (const emoji of group.emojis) {
      let score = 0;
      for (const word of words) {
        const at = emoji.search.indexOf(word);
        if (at < 0) {
          score = -1;
          break;
        }
        const wordStart =
          at === 0 ||
          /[\s_]/.test(emoji.search[at - 1]) ||
          new RegExp(`[\\s_]${escape(word)}`).test(emoji.search);
        score += emoji.name === word || emoji.shortcode === word ? 0 : at === 0 ? 1 : wordStart ? 2 : 5;
      }
      if (score >= 0) scored.push([score, emoji]);
    }
  return scored.sort((a, b) => a[0] - b[0]).map(([, emoji]) => emoji);
}
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
