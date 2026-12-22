import { fetchModule } from './packages';
import { BuildError } from './source';
import type { SourceTree } from './source';

interface Compiler {
  compile(
    css: string,
    options: {
      base?: string;
      loadStylesheet: (id: string, base: string) => Promise<{ path: string; base: string; content: string }>;
      loadModule: (id: string, base: string) => Promise<{ path: string; base: string; module: unknown }>;
    }
  ): Promise<{ build(candidates: string[]): string }>;
}

export const usesTailwind = (css: string): boolean =>
  /@import\s+(url\()?["']tailwindcss|@tailwind\s+(base|components|utilities)|@reference\b/.test(css);

/** Tailwind 3 entry files run on the version 4 compiler with version 3's default border colour. */
const V3 = `@import "tailwindcss";
@layer base { *, ::after, ::before, ::backdrop, ::file-selector-button { border-color: var(--color-gray-200, currentcolor); } }`;

/** Everything in the source that could be a class name; the compiler ignores what is not. */
function candidates(tree: SourceTree): string[] {
  const found = new Set<string>();
  for (const [, text] of tree.texts(/\.(html?|jsx?|tsx?|mjs|mdx?|vue|svelte|astro)$/))
    for (const word of text.split(/[\s"'`<>{};=]+/))
      if (/^[!-]?[a-z@*[]/.test(word) && word.length < 200) found.add(word);
  return [...found];
}

async function stylesheet(id: string): Promise<string> {
  const known: Record<string, string> = {
    tailwindcss: 'tailwindcss@4/index.css',
    'tailwindcss/theme': 'tailwindcss@4/theme.css',
    'tailwindcss/theme.css': 'tailwindcss@4/theme.css',
    'tailwindcss/preflight': 'tailwindcss@4/preflight.css',
    'tailwindcss/preflight.css': 'tailwindcss@4/preflight.css',
    'tailwindcss/utilities': 'tailwindcss@4/utilities.css',
    'tailwindcss/utilities.css': 'tailwindcss@4/utilities.css'
  };
  let path = known[id];
  if (!path && !id.endsWith('.css')) {
    const { text } = await fetchModule(`https://cdn.jsdelivr.net/npm/${id}/package.json`);
    const pkg = JSON.parse(text) as { style?: string; exports?: Record<string, { style?: string } | string> };
    const entry = pkg.exports?.['.'];
    const file = (typeof entry === 'object' ? entry.style : undefined) ?? pkg.style ?? 'index.css';
    path = `${id}/${file.replace(/^\.\//, '')}`;
  }
  return (await fetchModule(`https://cdn.jsdelivr.net/npm/${path ?? id}`)).text;
}

export async function compileTailwind(
  css: string,
  path: string,
  tree: SourceTree,
  loadConfig: (path: string) => Promise<unknown>
): Promise<string> {
  const { compile } = (await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ `${'https://esm.sh/'}tailwindcss@4`
  )) as Compiler;
  let source = css;
  if (/@tailwind\s/.test(css)) {
    const config = tree.find(
      '/tailwind.config.js',
      '/tailwind.config.ts',
      '/tailwind.config.cjs',
      '/tailwind.config.mjs'
    );
    let first = true;
    source = css.replace(/@tailwind\s+(base|components|utilities|screens|variants)\s*;?/g, () => {
      const out = first ? `${V3}\n${config ? `@config "${config}";` : ''}` : '';
      first = false;
      return out;
    });
  }
  try {
    const compiler = await compile(source, {
      base: '/',
      loadStylesheet: async (id, base) => {
        if (/^[./]/.test(id)) {
          const file = new URL(id, `file://${base.endsWith('/') ? base : `${base}/`}`).pathname;
          const content = tree.text(file) ?? tree.text(`${file}.css`);
          if (content === undefined) throw new Error(`Can't resolve '${id}' in '/vercel/path0${path}'`);
          return { path: file, base: file.slice(0, file.lastIndexOf('/')) || '/', content };
        }
        return { path: id, base: '/', content: await stylesheet(id) };
      },
      loadModule: async (id, base) => ({
        path: id,
        base,
        module: /^[./]/.test(id)
          ? await loadConfig(new URL(id, `file://${base.endsWith('/') ? base : `${base}/`}`).pathname)
          : (
              (await import(
                /* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ `${'https://esm.sh/'}${id}?deps=tailwindcss@4`
              )) as { default: unknown }
            ).default
      })
    });
    return compiler.build(candidates(tree));
  } catch (error) {
    if (error instanceof BuildError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new BuildError(`[@tailwindcss/vite] ${message}`, [
      `[@tailwindcss/vite:generate:build] ${message}`,
      `file: /vercel/path0${path}`
    ]);
  }
}
