import { vfs } from '@/kernel/vfs';
import { languageOf } from '@/ui/code-language';
import { heavy } from './files';
import { relative } from './folders';
import type { Folder } from './types';

export type SymbolKind =
  'class' | 'function' | 'method' | 'variable' | 'interface' | 'heading' | 'key' | 'rule';
export interface CodeSymbol {
  name: string;
  kind: SymbolKind;
  line: number;
  column: number;
  /** How deep it is nested. */
  depth: number;
}

type Rule = [RegExp, SymbolKind];
const JS: Rule[] = [
  [/^(\s*)(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([\w$]+)/, 'class'],
  [/^(\s*)(?:export\s+)?(?:interface|type|enum)\s+([\w$]+)/, 'interface'],
  [/^(\s*)(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)/, 'function'],
  [
    /^(\s*)(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*(?::[^=]+)?=>/,
    'function'
  ],
  [/^()(?:export\s+)?(?:const|let|var)\s+([\w$]+)/, 'variable'],
  [
    /^(\s+)(?:static\s+|async\s+|get\s+|set\s+|private\s+|public\s+)*(?!if\b|for\b|while\b|switch\b|catch\b|return\b)([\w$]+)\s*\([^)]*\)\s*(?::\s*[\w<>[\]| ]+)?\s*\{/,
    'method'
  ]
];
const RULES: Record<string, Rule[]> = {
  python: [
    [/^(\s*)class\s+(\w+)/, 'class'],
    [/^(\s*)(?:async\s+)?def\s+(\w+)/, 'function'],
    [/^()([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/, 'variable']
  ],
  javascript: JS,
  typescript: JS,
  jsx: JS,
  tsx: JS,
  markdown: [[/^(#{1,6})\s+(.+?)\s*#*$/, 'heading']],
  css: [[/^(\s*)([^\s{}@/*][^{}]*?)\s*\{/, 'rule']],
  rust: [
    [/^(\s*)(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|impl)\s+(\w+)/, 'class'],
    [/^(\s*)(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/, 'function']
  ],
  go: [
    [/^()type\s+(\w+)/, 'class'],
    [/^()func\s+(?:\([^)]*\)\s*)?(\w+)/, 'function']
  ],
  shell: [[/^(\s*)(?:function\s+)?([\w-]+)\s*\(\)\s*\{/, 'function']],
  yaml: [[/^(\s*)([\w.-]+):/, 'key']],
  properties: [[/^()\[?([\w.-]+)[\]=]/, 'key']]
};

/** What the outline, "Go to Symbol" and "Go to Definition" know about a file. */
export function symbolsOf(path: string, text: string): CodeSymbol[] {
  const language = languageOf(path);
  const rules = RULES[language];
  if (!rules) return [];
  const out: (CodeSymbol & { indent: number })[] = [];
  const stack: { indent: number; kind: SymbolKind }[] = [];
  let quoted: string | null = null;
  text.split('\n').forEach((line, i) => {
    // Code inside docstrings and fences is not code of the file.
    if (language === 'python' || language === 'markdown') {
      const marks = line.match(language === 'python' ? /"""|'''/g : /^```/g) ?? [];
      const inside = quoted !== null;
      for (const mark of marks) quoted = quoted === null ? mark : quoted === mark ? null : quoted;
      if (inside || quoted !== null) return;
    }
    for (const [pattern, kind] of rules) {
      const found = pattern.exec(line);
      if (!found) continue;
      const indent = found[1].length;
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      const parent = stack.at(-1);
      const [, , name] = found;
      out.push({
        name,
        kind: kind === 'function' && parent?.kind === 'class' ? 'method' : kind,
        line: i + 1,
        column: line.indexOf(name, indent) + 1,
        depth: stack.length,
        indent
      });
      if (kind !== 'variable') stack.push({ indent, kind });
      return;
    }
  });
  return out.map(({ indent: _, ...symbol }) => symbol);
}

/** The definition of a name: in the same file first, then in the rest of the folder. */
export async function definitionOf(
  folder: Folder,
  path: string,
  text: string,
  name: string
): Promise<{ path: string; symbol: CodeSymbol } | null> {
  const here = symbolsOf(path, text).find((symbol) => symbol.name === name);
  if (here) return { path, symbol: here };
  for (const file of await vfs.tree(folder.volume, folder.root)) {
    if (
      file.type !== 'file' ||
      file.path === path ||
      heavy(relative(folder, file.path)) ||
      file.size > 500_000 ||
      !RULES[languageOf(file.path)]
    )
      continue;
    const symbol = symbolsOf(file.path, await vfs.readText(folder.volume, file.path)).find(
      (one) => one.name === name && !['heading', 'key', 'rule'].includes(one.kind)
    );
    if (symbol) return { path: file.path, symbol };
  }
  return null;
}
