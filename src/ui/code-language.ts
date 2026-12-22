import { extensionOf } from './mime';
import type { Extension } from '@codemirror/state';
import type { Language, LanguageSupport, StreamParser } from '@codemirror/language';

const stream =
  <M>(load: () => Promise<M>, pick: (module: M) => StreamParser<unknown>) =>
  async (): Promise<Language> => {
    const [{ StreamLanguage }, module] = await Promise.all([import('@codemirror/language'), load()]);
    return StreamLanguage.define(pick(module));
  };
const clike = (name: 'c' | 'cpp' | 'java' | 'kotlin' | 'csharp'): (() => Promise<Language>) =>
  stream(
    () => import('@codemirror/legacy-modes/mode/clike'),
    (m) => m[name] as StreamParser<unknown>
  );
const script = (options: { jsx?: boolean; typescript?: boolean }) => (): Promise<LanguageSupport> =>
  import('@codemirror/lang-javascript').then((m) => m.javascript(options));

/** The grammar files `from`, `with` and `as` under definitions; VS Code colours them like `import`. */
async function pythonLikeVsCode(): Promise<LanguageSupport> {
  const [{ python, pythonLanguage }, { LanguageSupport }, { styleTags, tags }] = await Promise.all([
    import('@codemirror/lang-python'),
    import('@codemirror/language'),
    import('@lezer/highlight')
  ]);
  const language = pythonLanguage.configure({
    props: [
      styleTags({ 'from with as async await': tags.controlKeyword, print: tags.function(tags.variableName) })
    ]
  });
  return new LanguageSupport(language, python().support);
}

const LOADERS = {
  python: pythonLikeVsCode,
  javascript: script({ jsx: true }),
  jsx: script({ jsx: true }),
  typescript: script({ typescript: true }),
  tsx: script({ typescript: true, jsx: true }),
  html: () => import('@codemirror/lang-html').then((m) => m.html()),
  css: () => import('@codemirror/lang-css').then((m) => m.css()),
  json: () => import('@codemirror/lang-json').then((m) => m.json()),
  markdown: () => import('@codemirror/lang-markdown').then((m) => m.markdown({ base: m.markdownLanguage })),
  yaml: () => import('@codemirror/lang-yaml').then((m) => m.yaml()),
  shell: stream(
    () => import('@codemirror/legacy-modes/mode/shell'),
    (m) => m.shell as StreamParser<unknown>
  ),
  toml: stream(
    () => import('@codemirror/legacy-modes/mode/toml'),
    (m) => m.toml as StreamParser<unknown>
  ),
  dockerfile: stream(
    () => import('@codemirror/legacy-modes/mode/dockerfile'),
    (m) => m.dockerFile as StreamParser<unknown>
  ),
  properties: stream(
    () => import('@codemirror/legacy-modes/mode/properties'),
    (m) => m.properties as StreamParser<unknown>
  ),
  diff: stream(
    () => import('@codemirror/legacy-modes/mode/diff'),
    (m) => m.diff as StreamParser<unknown>
  ),
  rust: stream(
    () => import('@codemirror/legacy-modes/mode/rust'),
    (m) => m.rust as StreamParser<unknown>
  ),
  go: stream(
    () => import('@codemirror/legacy-modes/mode/go'),
    (m) => m.go as StreamParser<unknown>
  ),
  sql: stream(
    () => import('@codemirror/legacy-modes/mode/sql'),
    (m) => m.standardSQL as StreamParser<unknown>
  ),
  ruby: stream(
    () => import('@codemirror/legacy-modes/mode/ruby'),
    (m) => m.ruby as StreamParser<unknown>
  ),
  lua: stream(
    () => import('@codemirror/legacy-modes/mode/lua'),
    (m) => m.lua as StreamParser<unknown>
  ),
  c: clike('c'),
  cpp: clike('cpp'),
  java: clike('java'),
  kotlin: clike('kotlin'),
  csharp: clike('csharp')
} satisfies Record<string, () => Promise<Extension>>;

export type CodeLanguage = keyof typeof LOADERS | 'text';

/** Fence names and file extensions. */
const ALIASES: Record<string, CodeLanguage> = {
  py: 'python',
  python3: 'python',
  pyi: 'python',
  pycon: 'python',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  node: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  htm: 'html',
  xml: 'html',
  svg: 'html',
  vue: 'html',
  scss: 'css',
  less: 'css',
  jsonl: 'json',
  json5: 'json',
  jsonc: 'json',
  ipynb: 'json',
  webmanifest: 'json',
  md: 'markdown',
  mdx: 'markdown',
  yml: 'yaml',
  bash: 'shell',
  sh: 'shell',
  zsh: 'shell',
  console: 'shell',
  shellscript: 'shell',
  docker: 'dockerfile',
  ini: 'properties',
  env: 'properties',
  cfg: 'properties',
  conf: 'properties',
  patch: 'diff',
  rs: 'rust',
  golang: 'go',
  rb: 'ruby',
  h: 'cpp',
  hpp: 'cpp',
  cc: 'cpp',
  'c++': 'cpp',
  cuda: 'cpp',
  kt: 'kotlin',
  cs: 'csharp',
  'c#': 'csharp'
};

/** 'py', 'Bash', 'python title="x"' → a language we can highlight, or 'text'. */
export function toLanguage(name: string | undefined): CodeLanguage {
  const key = (name ?? '')
    .trim()
    .toLowerCase()
    .split(/[\s,{:]/)[0];
  return Object.hasOwn(LOADERS, key) ? (key as CodeLanguage) : (ALIASES[key] ?? 'text');
}

/** The language of a file, by its name. */
export function languageOf(path: string): CodeLanguage {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (/^(dockerfile|containerfile)(\.|$)/.test(name) || name.endsWith('.dockerfile')) return 'dockerfile';
  if (/^\.env(\.|$)/.test(name) || /^\.(gitconfig|editorconfig|npmrc)$/.test(name)) return 'properties';
  if (/^\.(bashrc|bash_profile|zshrc|profile)$/.test(name) || name === 'makefile') return 'shell';
  if (/^\.(prettierrc|eslintrc|babelrc)$/.test(name)) return 'json';
  return toLanguage(extensionOf(name));
}

const loaded = new Map<CodeLanguage, Promise<Language | LanguageSupport | null>>();
/** Each grammar is its own chunk, fetched the first time it is needed. */
export function loadLanguage(name: CodeLanguage): Promise<Language | LanguageSupport | null> {
  let pending = loaded.get(name);
  if (!pending) {
    pending =
      name === 'text' ? Promise.resolve(null) : (LOADERS[name]() as Promise<Language | LanguageSupport>);
    pending.catch(() => loaded.delete(name));
    loaded.set(name, pending);
  }
  return pending;
}
