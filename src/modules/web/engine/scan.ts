import {
  javascriptLanguage,
  jsxLanguage,
  tsxLanguage,
  typescriptLanguage
} from '@codemirror/lang-javascript';
import type { SyntaxNode, Tree } from '@lezer/common';

/** Reads JavaScript and TypeScript without running it. */

export interface ImportRef {
  specifier: string;
  /** Position of the text between the quotes. */
  from: number;
  to: number;
  kind: 'static' | 'dynamic' | 'require';
}

function languageFor(path: string): typeof javascriptLanguage {
  if (/\.tsx$/.test(path)) return tsxLanguage;
  if (/\.[mc]?ts$/.test(path)) return typescriptLanguage;
  if (/\.jsx$/.test(path)) return jsxLanguage;
  return javascriptLanguage;
}

export const parseScript = (code: string, path = 'x.js'): Tree => languageFor(path).parser.parse(code);

export function position(code: string, offset: number): { line: number; column: number } {
  const before = code.slice(0, offset);
  return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') };
}

/** First syntax error, or null. */
export function syntaxError(
  code: string,
  path: string
): { line: number; column: number; near: string } | null {
  let at = -1;
  parseScript(code, path).iterate({
    enter: (node) => {
      if (at >= 0) return false;
      if (node.type.isError) at = node.from;
    }
  });
  if (at < 0) return null;
  const near = code.slice(at).split('\n')[0].trim().slice(0, 40);
  return { ...position(code, at), near: near || 'end of file' };
}

const unquoted = (code: string, node: SyntaxNode): Pick<ImportRef, 'specifier' | 'from' | 'to'> => ({
  specifier: code.slice(node.from + 1, node.to - 1),
  from: node.from + 1,
  to: node.to - 1
});

export function findImports(code: string, path = 'x.js'): ImportRef[] {
  if (!/\b(import|export|require)\b/.test(code)) return [];
  const found: ImportRef[] = [];
  parseScript(code, path).iterate({
    enter: ({ node, name }) => {
      if (name === 'ImportDeclaration' || name === 'ExportDeclaration') {
        const source = node.getChild('String');
        if (source) found.push({ ...unquoted(code, source), kind: 'static' });
      } else if (name === 'DynamicImport' || (name === 'CallExpression' && node.firstChild)) {
        const callee = name === 'DynamicImport' ? null : node.firstChild!;
        const dynamic = name === 'DynamicImport';
        const required = !dynamic && callee && code.slice(callee.from, callee.to) === 'require';
        if (!dynamic && !required) return;
        const first = node.getChild('ArgList')?.getChild('String') ?? node.getChild('String');
        if (first && !found.some(({ from }) => from === first.from + 1))
          found.push({ ...unquoted(code, first), kind: required ? 'require' : 'dynamic' });
      }
    }
  });
  return found.sort((a, b) => a.from - b.from);
}

/** Replaces the import specifiers of a module. `map` returns null to leave one alone. */
export function rewriteImports(
  code: string,
  map: (specifier: string) => string | null,
  path = 'x.js'
): string {
  let out = '';
  let last = 0;
  for (const ref of findImports(code, path)) {
    if (ref.kind === 'require') continue;
    const next = map(ref.specifier);
    if (next === null) continue;
    out += code.slice(last, ref.from) + next;
    last = ref.to;
  }
  return out + code.slice(last);
}

/* --------------------------------------------------- page scripts ------------------------------------------------- */

/**
 * `window.location` cannot be replaced from inside a page, and in a sandboxed frame it is not the site's address. Page
 * scripts are therefore pointed at an accessor the shim installs: `x.location` becomes `x.__mwLocation` (which falls
 * back to the real property for every object that is not the window or the document) and a free `location` becomes the
 * global `__mwLocation`.
 */
export const LOCATION = '__mwLocation';

const SCOPES = new Set([
  'Script',
  'Block',
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunction',
  'MethodDeclaration',
  'Property',
  'ForStatement',
  'CatchClause',
  'ClassBody',
  'StaticBlock',
  'SwitchBody'
]);

const scopeKey = (node: SyntaxNode): string => `${node.from}:${node.to}`;

const scopeOf = (node: SyntaxNode): string => {
  for (let up = node.parent; up; up = up.parent)
    if (SCOPES.has(up.name) && !(up.name === 'FunctionDeclaration' && node.parent === up))
      return scopeKey(up);
  return '';
};

interface TextEdit {
  from: number;
  to: number;
  text: string;
}

function locationEdits(code: string, tree: Tree): TextEdit[] {
  const edits: TextEdit[] = [];
  const declared = new Set<string>();
  const free: SyntaxNode[] = [];
  const shorthand: SyntaxNode[] = [];
  const edit = ({ from, to }: SyntaxNode, text: string): void => void edits.push({ from, to, text });
  const is = (node: SyntaxNode): boolean =>
    node.to - node.from === 8 && code.slice(node.from, node.to) === 'location';

  tree.iterate({
    enter: ({ node, name }) => {
      if (node.to - node.from !== 8) return;
      if (!is(node)) return;
      const holder = node.parent;
      const alone = !!holder && holder.firstChild?.from === holder.lastChild?.from;
      if (name === 'VariableDefinition') {
        declared.add(scopeOf(node));
        if (holder?.name === 'PatternProperty' && alone) edit(node, `${LOCATION}: location`);
      } else if (name === 'VariableName') free.push(node);
      else if (
        name === 'PropertyName' &&
        (holder?.name === 'MemberExpression' || holder?.name === 'PatternProperty')
      )
        edit(node, LOCATION);
      else if (name === 'PropertyDefinition' && holder?.name === 'Property' && alone) shorthand.push(node);
    }
  });
  for (const node of free) if (!isDeclared(node, declared)) edit(node, LOCATION);
  for (const node of shorthand) if (!isDeclared(node, declared)) edit(node, `location: ${LOCATION}`);

  return edits;
}

function isDeclared(node: SyntaxNode, declared: Set<string>): boolean {
  if (!declared.size) return false;
  for (let up = node.parent; up; up = up.parent)
    if (SCOPES.has(up.name) && declared.has(scopeKey(up))) return true;
  return false;
}

/**
 * A page shares its thread with the world around it, so a loop that never ends would freeze both. Every round of a loop
 * therefore passes the shim's guard, which throws after a while. Code that ends up in a worker has no guard to call.
 */
const GUARD = 'globalThis.__mwLoop?.();';

function loopEdits(tree: Tree): TextEdit[] {
  const edits: TextEdit[] = [];
  let broken = false;
  tree.iterate({
    enter: ({ node, name, type }) => {
      if (type.isError) broken = true;
      if (!/^(While|For|Do)Statement$/.test(name)) return;
      const body = name === 'DoStatement' ? node.firstChild?.nextSibling : node.lastChild;
      if (!body) return;
      if (body.name === 'Block') edits.push({ from: body.from + 1, to: body.from + 1, text: GUARD });
      else
        edits.push(
          { from: body.from, to: body.from, text: `{${GUARD}` },
          { from: body.to, to: body.to, text: '}' }
        );
    }
  });
  // A script with a syntax error does not run at all; its positions are not to be trusted.
  return broken ? [] : edits;
}

/** Makes a script fit to run in a page of the player's site. Lines keep their numbers. */
export function adaptScript(code: string): string {
  const moves = /\blocation\b/.test(code);
  const loops = /\b(while|for|do)\b/.test(code);
  if (!moves && !loops) return code;
  const tree = parseScript(code);
  const edits = [...(moves ? locationEdits(code, tree) : []), ...(loops ? loopEdits(tree) : [])];
  let out = '';
  let last = 0;
  for (const { from, to, text } of edits.sort((a, b) => a.from - b.from || a.to - b.to)) {
    out += code.slice(last, from) + text;
    last = to;
  }
  return out + code.slice(last);
}
