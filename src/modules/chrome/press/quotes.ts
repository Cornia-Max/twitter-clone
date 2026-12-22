const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** What stands between quotation marks. */
export function quotesIn(text: string): string[] {
  return [...text.matchAll(/[“"]([^“”"\n]{3,600})[”"]/g)].map((match) => match[1]);
}

/**
 * Quotations of four words and more that nobody said. Shorter ones are names, titles and scare quotes. A quotation may
 * be cut with an ellipsis or have its end changed ('...,' he wrote); every piece must still be word for word.
 */
export function inventedQuotes(text: string, sources: string[]): string[] {
  const said = sources.map(plain);
  return quotesIn(text).filter((quote) => {
    const pieces = quote
      .split(/…|\.\.\.|\[[^\]]*\]/)
      .map(plain)
      .filter(Boolean);
    if (plain(quote).split(' ').length < 4) return false;
    return !pieces.every((piece) => said.some((source) => source.includes(piece)));
  });
}

/** Leaves out the paragraphs that hold one of these quotations. */
export const without = (text: string, quotes: string[]): string =>
  text
    .split(/\n{2,}/)
    .filter((paragraph) => !quotes.some((quote) => paragraph.includes(quote)))
    .join('\n\n');

/** What the player wrote, without the mail they answered. */
export function answerIn(mail: string): string {
  const lines: string[] = [];
  for (const line of mail.replace(/\r/g, '').split('\n')) {
    if (
      /^\s*>/.test(line) ||
      /^On .{6,120} wrote:\s*$/.test(line) ||
      /^-{2,}\s*(Original|Forwarded)/i.test(line)
    )
      break;
    if (/^--\s*$/.test(line) || /^Sent from my /i.test(line)) break;
    lines.push(line);
  }
  return lines.join('\n').trim();
}
