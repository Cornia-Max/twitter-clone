/**
 * In a chat the name stands above every message, so nobody there begins with "Sam here." as on the phone.
 * What is left starts with a capital again; a message that says nothing else stays.
 */
export function withoutOwnName(text: string, name: string): string {
  const first = name.trim().split(/\s+/)[0];
  if (!first) return text;
  const escaped = [name.trim(), first].map((one) => one.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const intro = new RegExp(
    `^((?:hi|hey|hello|morning|good morning)(?: [\\p{L}-]+)?[,.!]? )?(?:it['’]?s |this is )?(?:${escaped})(?: (?:from|in) [\\p{L} &]{2,30})?(?: here)\\s*[.,!:;–—-]+\\s*`,
    'iu'
  );
  const rest = text.replace(intro, (_all, greeting?: string) => greeting ?? '');
  if (rest === text || rest.trim().length < 3) return text;
  return /^\p{Lu}/u.test(text) ? rest.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()) : rest;
}
