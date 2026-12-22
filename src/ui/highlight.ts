import { highlightCode, tagHighlighter } from '@lezer/highlight';
import { loadLanguage } from './code-language';
import { TOKENS } from './code-tags';
import type { CodeLanguage } from './code-language';

const highlighter = tagHighlighter(TOKENS.map(({ tag }, i) => ({ tag, class: `t${i}` })));

/** A run of text with an index into TOKENS (-1 for plain). */
export type Token = [text: string, style: number];

/** Splits code into coloured runs, one array per line. */
export async function highlight(code: string, language: CodeLanguage): Promise<Token[][] | null> {
  const support = await loadLanguage(language);
  if (!support) return null;
  const { parser } = 'language' in support ? support.language : support;
  const lines: Token[][] = [[]];
  highlightCode(
    code,
    parser.parse(code),
    highlighter,
    (text, classes) => {
      const last = classes.split(' ').pop();
      lines[lines.length - 1].push([text, last ? Number(last.slice(1)) : -1]);
    },
    () => void lines.push([])
  );
  return lines;
}
