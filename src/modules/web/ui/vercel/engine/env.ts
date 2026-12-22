export interface EnvEntry {
  key: string;
  value: string;
}

/** Reads the contents of a .env file: comments, `export`, quotes, escaped line breaks, values over several lines. */
export function parseEnv(text: string): EnvEntry[] {
  const found = new Map<string, string>();
  const line =
    /^\s*(?:export\s+)?([\w.-]+)\s*=[ \t]*("(?:\\[\s\S]|[^"\\])*"|'[^']*'|`[^`]*`|[^\r\n]*)[^\r\n]*$/gm;
  for (const [, key, raw] of text.matchAll(line)) {
    const quote = /^(["'`])([\s\S]*)\1$/.exec(raw);
    const value = quote ? quote[2] : raw.replace(/\s+#.*$/, '').trim();
    found.set(
      key,
      quote?.[1] === '"'
        ? value.replace(/\\([nrt"\\])/g, (_, c: string) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c)
        : value
    );
  }
  return [...found].map(([key, value]) => ({ key, value }));
}

export const looksLikeEnv = (text: string): boolean => /^\s*(export\s+)?[A-Za-z_][\w.-]*\s*=/m.test(text);

export function keyProblem(key: string): string | null {
  if (!key.trim()) return 'The name of your Environment Variable is required.';
  if (/^\d/.test(key)) return 'The name cannot start with a number.';
  if (!/^\w+$/.test(key))
    return 'The name contains invalid characters. Only letters, digits, and underscores are allowed. Furthermore, the name should not start with a digit.';
  if (/^(VERCEL|VERCEL_(ENV|URL|REGION)|NOW_REGION|AWS_\w+|PATH|NODE_OPTIONS)$/.test(key))
    return `The name of your Environment Variable is reserved. Learn More: https://vercel.link/reserved-env`;
  return null;
}
