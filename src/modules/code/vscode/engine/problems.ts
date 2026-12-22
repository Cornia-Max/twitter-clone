import { languageOf, loadLanguage } from '@/ui/code-language';
import type { Parser } from '@lezer/common';
import type { CodeDiagnostic } from '@/ui/code-editor';

const NAMES: Record<string, string> = {
  json: 'json',
  python: 'Pylance',
  javascript: 'js',
  typescript: 'ts',
  jsx: 'js',
  tsx: 'ts',
  css: 'css',
  yaml: 'YAML'
};
/** Grammars that tell what does not belong; the others only colour words. */
const STRICT = new Set(Object.keys(NAMES));

export function placeOf(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, offset);
  const start = before.lastIndexOf('\n') + 1;
  return { line: before.split('\n').length, column: offset - start + 1 };
}

const CLOSING: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
/** The bracket that is never closed: more help than the place where the parser gave up. */
export function openBracket(text: string, language: string): number | null {
  const stack: { at: number; want: string }[] = [];
  const quotes =
    language === 'python'
      ? /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#.*/y
      : /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/.*|\/\*[\s\S]*?\*\//y;
  for (let i = 0; i < text.length; i++) {
    quotes.lastIndex = i;
    const skip = quotes.exec(text);
    if (skip) i += skip[0].length - 1;
    else if (CLOSING[text[i]]) stack.push({ at: i, want: CLOSING[text[i]] });
    else if (/[)\]}]/.test(text[i])) {
      if (stack.at(-1)?.want !== text[i]) return null;
      stack.pop();
    }
  }
  return stack[0]?.at ?? null;
}

function jsonProblem(text: string): CodeDiagnostic[] {
  if (!text.trim()) return [];
  try {
    JSON.parse(text);
    return [];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid JSON';
    const position = /position (\d+)/.exec(message);
    const place = placeOf(text, position ? Number(position[1]) : text.trimEnd().length - 1);
    const what = message
      .replace(/^JSON\.parse: /, '')
      .replace(/ in JSON at position.*| at position.*|, "?.*is not valid JSON$/, '')
      .replace(/\(line.*$/, '')
      .trim();
    return [{ ...place, message: what, severity: 'error', source: 'json' }];
  }
}

/** What is wrong with the text by its grammar, plus merge conflicts nobody resolved. */
export async function check(path: string, text: string): Promise<CodeDiagnostic[]> {
  const language = languageOf(path);
  const out: CodeDiagnostic[] = [];
  text.split('\n').forEach((line, i) => {
    if (/^(<{7}|>{7}) \S/.test(line))
      out.push({
        line: i + 1,
        message: 'Merge conflict marker encountered.',
        severity: 'error',
        source: 'git'
      });
  });
  if (!STRICT.has(language) || text.length > 400_000 || out.length) return out;
  if (
    language === 'json' &&
    !/\.(jsonl|jsonc|json5)$/.test(path) &&
    !/(^|\/)(tsconfig|\.eslintrc)[^/]*$/.test(path)
  )
    return jsonProblem(text);
  if (language === 'json') return out;
  const support = await loadLanguage(language);
  if (!support) return out;
  const { parser } = ('language' in support ? support.language : support) as { parser: Parser };
  const source = NAMES[language];
  const seen = new Set<number>();
  parser.parse(text).iterate({
    enter: (node) => {
      if (!node.type.isError || out.length >= 20) return;
      const at = Math.min(node.from, Math.max(0, text.trimEnd().length));
      const place = placeOf(text, at);
      if (seen.has(place.line)) return;
      seen.add(place.line);
      const word = /^(\w+|\S)/.exec(text.slice(node.from, node.to || node.from + 20))?.[0];
      out.push({
        ...place,
        message: word && node.to > node.from ? `Unexpected “${word}”` : 'Expected expression',
        severity: 'error',
        source
      });
    }
  });
  if (out.length) {
    const bracket = openBracket(text, language);
    if (bracket !== null)
      return [
        { ...placeOf(text, bracket), message: `“${text[bracket]}” was not closed`, severity: 'error', source }
      ];
  }
  return out;
}
