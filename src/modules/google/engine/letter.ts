const GREETING =
  /^(?:(?:dear|hi|hello|good (?:morning|afternoon|evening))\s[^,.!?\n]{1,40}|[A-Z]\p{L}+(?: [A-Z]\p{L}+)?),\s+/iu;
const GOODBYE =
  /\s(?:(?:best|kind|warm|with (?:best|kind|warm))?\s?(?:regards|wishes)|sincerely|yours(?: sincerely| faithfully| truly)?|best|thanks|thank you|cheers),?\s*$/i;

/**
 * A long mail that arrived as one block, set the way people set a letter: the greeting, short paragraphs, the name.
 * Whatever has a line break of its own stays as it was written.
 */
export function asLetter(text: string, name = ''): string {
  const said = text.trim();
  if (said.length < 420 || said.includes('\n')) return text;
  const greeting = GREETING.exec(said)?.[0] ?? '';
  let body = said.slice(greeting.length);
  const end: string[] = [];
  for (const who of [name, name.split(' ')[0]]) {
    const low = body.replace(/\.$/, '').toLowerCase();
    if (!who || !low.endsWith(who.toLowerCase()) || !/[.!?,]\s+$/.test(low.slice(0, -who.length))) continue;
    const at = body.toLowerCase().lastIndexOf(who.toLowerCase());
    end.unshift(body.slice(at).replace(/\.$/, ''));
    body = body.slice(0, at).trimEnd();
    break;
  }
  const goodbye = end.length ? GOODBYE.exec(body)?.[0] : undefined;
  if (goodbye) {
    end.unshift(goodbye.trim());
    body = body.slice(0, -goodbye.length).trimEnd();
  }
  const paragraphs: string[] = [];
  let open = '';
  // After a full stop and before a capital: "3.5 percent" and "e.g. this" stay together.
  for (const sentence of body.split(/(?<=[.!?]["”’)]?)\s+(?=["“‘(]?\p{Lu})/u)) {
    if (open && open.length + sentence.length > 300) {
      paragraphs.push(open);
      open = '';
    }
    open += (open && ' ') + sentence;
  }
  // A last word of its own is no paragraph.
  if (open.length < 60 && paragraphs.length) paragraphs[paragraphs.length - 1] += ` ${open}`;
  else paragraphs.push(open);
  return [greeting.trim(), ...paragraphs, end.join('\n')].filter(Boolean).join('\n\n');
}
