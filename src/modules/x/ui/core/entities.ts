export type TextPart =
  | { kind: 'text'; text: string }
  | { kind: 'mention'; text: string; handle: string }
  | { kind: 'tag'; text: string }
  | { kind: 'link'; text: string; url: string; /** As it was typed. */ raw: string };

const TLDS =
  'com|org|net|edu|gov|io|ai|co|dev|app|xyz|me|tv|gg|news|info|eu|uk|de|fr|nl|in|jp|ca|au|us|ly|sh|so|fm|to|cloud|tech|store|shop|blog|space|site|online|page|live|world';
const ENTITY = new RegExp(
  [
    '(https?:\\/\\/[^\\s<>"“”]+)',
    `((?<![\\w@./-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLDS})(?![\\w.@-])(?:\\/[^\\s<>"“”]*)?)`,
    '((?<![\\w@/&])@\\w{1,15}\\b(?!@))',
    '((?<![\\w&/])[#＃](?=[\\p{L}\\p{N}_]*[\\p{L}_])[\\p{L}\\p{N}\\p{M}_]+)',
    '((?<![\\w$])\\$[A-Za-z]{1,6}(?:[._][A-Za-z]{1,2})?\\b(?!\\d))'
  ].join('|'),
  'giu'
);

/** Trailing punctuation belongs to the sentence, not to the link; a closing bracket stays when it was opened. */
function trimLink(raw: string): string {
  let url = raw.replace(/[.,!?:;'"’”…]+$/u, '');
  while (/[)\]]$/.test(url)) {
    const [open, shut] = url.endsWith(')') ? ['(', ')'] : ['[', ']'];
    if (url.split(open).length >= url.split(shut).length) break;
    url = url.slice(0, -1).replace(/[.,!?:;]+$/, '');
  }
  return url;
}

/** How X shows a link: no scheme, cut after about 27 characters. */
export function shortLink(url: string): string {
  const bare = url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');
  return bare.length > 30 ? `${bare.slice(0, 27)}…` : bare;
}

/** Splits a post, bio or message into plain text and what can be tapped. */
export function parseText(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  const plain = (until: number): void => {
    if (until > at) parts.push({ kind: 'text', text: text.slice(at, until) });
  };
  for (const match of text.matchAll(ENTITY)) {
    const [raw, link, domain, mention, tag] = match;
    if (match.index < at) continue;
    plain(match.index);
    let used = raw;
    if (link || domain) {
      used = trimLink(raw);
      parts.push({ kind: 'link', text: shortLink(used), url: link ? used : `https://${used}`, raw: used });
    } else if (mention) parts.push({ kind: 'mention', text: raw, handle: raw.slice(1) });
    else parts.push({ kind: 'tag', text: raw.replace('＃', '#') });
    if (tag) used = raw;
    at = match.index + used.length;
  }
  plain(text.length);
  return parts;
}

/**
 * The names a reply starts with are shown as "Replying to", not in the text. `there` are those who are in the
 * conversation already, in small letters: whoever is called in by name stays readable. Left out: all of them.
 */
export function splitReplyNames(
  text: string,
  there?: ReadonlySet<string>
): { names: string[]; rest: string } {
  const names: string[] = [];
  let rest = text;
  for (let match; (match = /^@(\w{1,15})\s+/.exec(rest)); rest = rest.slice(match[0].length)) {
    if (there && !there.has(match[1].toLowerCase())) break;
    names.push(match[1]);
  }
  return { names, rest };
}

/** A link that is already drawn as a card, picture or quoted post is not repeated at the end of the text. */
export function dropLastLink(text: string, drawn: (url: string) => boolean): string {
  const match = /\s*(https?:\/\/\S+)\s*$/.exec(text);
  return match && drawn(match[1]) ? text.slice(0, match.index) : text;
}

/** Cuts a long post for the timeline at a word, or returns null when all of it fits. */
export function cutText(text: string, room = 280, lines = 14): string | null {
  // Links are drawn short, so their full address does not use up the room.
  const hidden = [...text.matchAll(/https?:\/\/\S+/g)].reduce(
    (sum, [url]) => sum + Math.max(0, url.length - 23),
    0
  );
  const limit = room + hidden;
  const byLine = text.split('\n').slice(0, lines).join('\n');
  if (byLine.length === text.length && text.length <= limit + 20) return null;
  if (byLine.length <= limit) return byLine.trimEnd();
  const cut = byLine.slice(0, limit);
  const space = cut.search(/\s\S*$/);
  return (space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd();
}
