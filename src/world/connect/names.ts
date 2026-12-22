/** What the platform or the runtime sets by itself: nobody has to fill these in. */
const GIVEN =
  /^(NODE_ENV|PORT|HOST|HOSTNAME|HOME|PATH|TZ|CI|PWD|npm_.*|VERCEL|VERCEL_.*|NEXT_PUBLIC_VERCEL_.*|NEXT_RUNTIME|NOW_REGION|ANALYZE|DEBUG|BASE_URL|MODE|DEV|PROD|SSR)$/;

const CODE = /\.(tsx?|jsx?|mjs|cjs|mts|cts|vue|svelte|astro|prisma)$/;
const EXAMPLE = /(^|\/)\.env\.(example|sample|template|local\.example)$/;
const SKIPPED =
  /(^|\/)(node_modules|\.git|\.next|dist|build|out|test|tests|__tests__)\/|\.(test|spec|d)\.\w+$/;

/** Names of the environment variables a project reads: from its code and from its example file, in that order. */
export function namesRead(files: Iterable<[path: string, text: string]>): string[] {
  const names = new Set<string>();
  const examples: string[] = [];
  for (const [path, text] of files) {
    if (SKIPPED.test(path)) continue;
    if (EXAMPLE.test(path)) examples.push(text);
    else if (CODE.test(path)) {
      for (const [, dotted, quoted] of text.matchAll(
        /\b(?:process|import\.meta)\.env(?:\.([A-Z][A-Z0-9_]+)|\[\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\])/g
      ))
        names.add(dotted ?? quoted);
      // const { A, B: b = '' } = process.env
      for (const [, list] of text.matchAll(/\{([^{}]+)\}\s*=\s*process\.env\b/g))
        for (const part of list.split(',')) {
          const name = /^\s*([A-Z][A-Z0-9_]+)/.exec(part)?.[1];
          if (name) names.add(name);
        }
      for (const [, name] of text.matchAll(/\benv\(\s*["']([A-Z][A-Z0-9_]+)["']\s*\)/g)) names.add(name);
    }
  }
  for (const text of examples)
    for (const [, name] of text.matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]+)\s*=/gm)) names.add(name);
  return [...names].filter((name) => !GIVEN.test(name));
}
