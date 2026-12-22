import type { Esbuild, EsbuildPlugin, LoadResult, ResolveArgs, ResolveResult } from './esbuild';

/**
 * Test double: esbuild itself is only loaded in the browser. Walks the import graph through the real plugin and puts
 * every loaded file into one output, which is enough to test resolution, errors and everything around the bundler.
 */
export const fakeEsbuild: Esbuild = {
  async build(options) {
    const { entryPoints, entryNames, plugins } = options as {
      entryNames: string;
      entryPoints: { in: string; out: string }[];
      plugins: EsbuildPlugin[];
    };
    const resolvers: {
      filter: RegExp;
      run: (args: ResolveArgs) => ResolveResult | Promise<ResolveResult>;
    }[] = [];
    const loaders: { filter: RegExp; namespace?: string; run: (args: never) => unknown }[] = [];
    for (const plugin of plugins)
      plugin.setup({
        onResolve: ({ filter }, run) => void resolvers.push({ filter, run: run as never }),
        onLoad: ({ filter, namespace }, run) => void loaders.push({ filter, namespace, run: run as never })
      });
    const resolve = (args: Partial<ResolveArgs>): Promise<ResolveResult> =>
      Promise.resolve(
        resolvers[0].run({ importer: '', namespace: '', resolveDir: '', ...args } as ResolveArgs)
      );

    const inputs: Record<string, object> = {};
    const outputFiles = [];
    for (const { in: path, out } of entryPoints) {
      let js = '';
      let css = '';
      const visit = async (found: ResolveResult): Promise<void> => {
        const { path: at, namespace = 'app', external, suffix = '' } = found;
        const key = `${namespace}:${at}${suffix}`;
        if (external || inputs[key]) return;
        inputs[key] = {};
        // Packages come from the network; the graph of the project ends there.
        if (namespace === 'http' || namespace === 'http-cjs') return;
        const loader = loaders.find(
          ({ filter, namespace: wanted }) => wanted === namespace && filter.test(at ?? '')
        )!;
        const { contents = '', loader: kind } = (await loader.run({
          path: at,
          suffix,
          namespace
        } as never)) as LoadResult;
        const text = typeof contents === 'string' ? contents : new TextDecoder().decode(contents);
        if (kind === 'css') css += text;
        else js += `${text}\n`;
        const imports =
          kind === 'css'
            ? text.matchAll(/@import\s+["']([^"']+)["']/g)
            : text
                .replace(/^(import|export) type .*$/gm, '')
                .matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g);
        for (const [, specifier] of imports)
          await visit(
            await resolve({
              path: specifier,
              importer: `${namespace}:${at}`,
              namespace,
              kind: kind === 'css' ? 'import-rule' : 'import-statement'
            })
          );
      };
      await visit(await resolve({ path, kind: 'entry-point' }));
      const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
      const name = `/${entryNames.replace('[name]', out).replace('[hash]', 'FAKEHASH')}`;
      outputFiles.push({ path: `${name}.js`, contents: encode(js) });
      if (css) outputFiles.push({ path: `${name}.css`, contents: encode(css) });
    }
    return { outputFiles, metafile: { inputs }, warnings: [], errors: [] } as never;
  }
};
