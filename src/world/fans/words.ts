/* Whether a name stands in a text: as a word of its own, or a company called Arc is met in every research paper. */

export const plainWords = (text: string): string =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

export function mentions(text: string, ...names: string[]): boolean {
  const said = plainWords(text);
  return names.some((name) => {
    const wanted = plainWords(name);
    return wanted.trim() !== '' && said.includes(wanted);
  });
}
