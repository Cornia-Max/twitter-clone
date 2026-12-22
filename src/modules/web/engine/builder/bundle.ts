import { normalizePath } from '@/kernel/vfs';
import { extension, isText, mimeOf } from '../files';
import { esbuild } from './esbuild';
import { asInNode, NODE_CRYPTO } from './node-crypto';
import { fetchModule, moduleUrl, splitSpecifier } from './packages';
import { BuildError } from './source';
import { compileTailwind, usesTailwind } from './tailwind';
import type { EsbuildMessage, EsbuildPlugin, LoadResult, ResolveArgs, ResolveResult } from './esbuild';
import type { SourceTree } from './source';

export interface BundleOptions {
  tree: SourceTree;
  /** Output name to source path, e.g. { index: '/src/main.tsx' }. */
  entries: Record<string, string>;
  installed: Map<string, string>;
  /** Import name to the source of a module the build supplies itself. */
  virtual?: Record<string, string>;
  define?: Record<string, string>;
  target: 'browser' | 'function';
  minify?: boolean;
  jsxImportSource?: string;
  /** Names that must not be hashed (functions). */
  plainNames?: boolean;
}

export interface Bundle {
  files: Map<string, Uint8Array>;
  /** Number of modules that went in, packages included. */
  modules: number;
  warnings: string[];
}

const SCRIPT = ['', '.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs', '.json', '.mts', '.cts'];
const INDEX = ['/index.tsx', '/index.ts', '/index.jsx', '/index.js'];

/** Finds a module file like Node and bundlers do, including TypeScript's './x.js' written for './x.ts'. */
export function resolveFile(tree: SourceTree, path: string): string | undefined {
  const typed = path.replace(/\.js(x?)$/, '.ts$1');
  return tree.find(...SCRIPT.map((ext) => path + ext), typed, `${typed}x`, ...INDEX.map((ext) => path + ext));
}

/** '@/x' style aliases from tsconfig/jsconfig paths and the Vite config. */
export function readAliases(tree: SourceTree): [string, string][] {
  const aliases: [string, string][] = [];
  for (const file of ['/tsconfig.json', '/tsconfig.app.json', '/jsconfig.json']) {
    const text = tree.text(file);
    const paths = text && /"paths"\s*:\s*\{([^}]*)\}/.exec(text)?.[1];
    const base = (text && /"baseUrl"\s*:\s*"([^"]*)"/.exec(text)?.[1]) || '.';
    for (const [, from, to] of (paths || '').matchAll(/"([^"]+?)\*?"\s*:\s*\[\s*"([^"]+?)\*?"/g))
      aliases.push([from, `${normalizePath(to, normalizePath(base))}/`.replace('//', '/')]);
  }
  const vite = tree.text(tree.find('/vite.config.ts', '/vite.config.js', '/vite.config.mjs') ?? '');
  for (const [, from, to] of (vite ?? '').matchAll(
    /["']?([@~#$\w/-]+)["']?\s*:\s*(?:path\.)?(?:resolve|join)\(\s*__dirname\s*,\s*["']([^"']+)["']\s*\)/g
  ))
    aliases.push([from.endsWith('/') ? from : `${from}/`, `${normalizePath(to)}/`]);
  for (const [, from, to] of (vite ?? '').matchAll(
    /["']?([@~#$\w/-]+)["']?\s*:\s*fileURLToPath\(\s*new URL\(\s*["']([^"']+)["']/g
  ))
    aliases.push([from.endsWith('/') ? from : `${from}/`, `${normalizePath(to)}/`]);
  return aliases.sort((a, b) => b[0].length - a[0].length);
}

/** Node modules a Vercel function may use, plus the project's own files through `fs`. */
const NODE_BUILTINS =
  /^(node:)?(assert|async_hooks|buffer|child_process|crypto|dns|events|fs|fs\/promises|http|https|module|net|os|path|perf_hooks|process|punycode|querystring|stream|stream\/promises|stream\/web|string_decoder|timers|timers\/promises|tls|tty|url|util|worker_threads|zlib)$/;

function fsModule(tree: SourceTree): string {
  const files: Record<string, string> = {};
  let total = 0;
  for (const path of tree.paths()) {
    if (!isText(mimeOf(path)) || /\.(tsx?|jsx?|css)$|lock/.test(path) || tree.size(path) > 200_000) continue;
    total += tree.size(path);
    if (total > 2_000_000) break;
    files[path] = tree.text(path)!;
  }
  return `
const files = new Map(Object.entries(${JSON.stringify(files)}));
const tmp = new Map();
const clean = (p) => { p = String(p instanceof URL ? p.pathname : p); p = p.replace(/^\\/var\\/task/, ''); if (!p.startsWith('/')) p = '/' + p; const out = []; for (const s of p.split('/')) if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); return '/' + out.join('/'); };
const fail = (code, text, op, p) => Object.assign(new Error(code + ': ' + text + ', ' + op + " '" + p + "'"), { code, errno: -2, syscall: op, path: p });
const read = (p) => { const c = clean(p); const v = tmp.get(c) ?? files.get(c); if (v === undefined) throw fail('ENOENT', 'no such file or directory', 'open', p); return v; };
const isDir = (c) => c === '/' || c === '/tmp' || [...files.keys(), ...tmp.keys()].some((k) => k.startsWith(c + '/'));
export const existsSync = (p) => { const c = clean(p); return files.has(c) || tmp.has(c) || isDir(c); };
export const readFileSync = (p, o) => { const v = read(p); return (typeof o === 'string' ? o : o?.encoding) ? v : new TextEncoder().encode(v); };
export const writeFileSync = (p, d) => { const c = clean(p); if (!c.startsWith('/tmp/')) throw fail('EROFS', 'read-only file system', 'open', p); tmp.set(c, typeof d === 'string' ? d : new TextDecoder().decode(d)); };
export const appendFileSync = (p, d) => writeFileSync(p, (existsSync(p) ? read(p) : '') + d);
export const mkdirSync = (p) => { if (!clean(p).startsWith('/tmp')) throw fail('EROFS', 'read-only file system', 'mkdir', p); };
export const unlinkSync = (p) => { const c = clean(p); if (!tmp.delete(c)) throw fail(files.has(c) ? 'EROFS' : 'ENOENT', files.has(c) ? 'read-only file system' : 'no such file or directory', 'unlink', p); };
export const readdirSync = (p) => { const c = clean(p); if (!isDir(c)) throw fail('ENOENT', 'no such file or directory', 'scandir', p); const pre = c === '/' ? '/' : c + '/'; return [...new Set([...files.keys(), ...tmp.keys()].filter((k) => k.startsWith(pre)).map((k) => k.slice(pre.length).split('/')[0]))].sort(); };
export const statSync = (p) => { const c = clean(p); const v = tmp.get(c) ?? files.get(c); if (v === undefined && !isDir(c)) throw fail('ENOENT', 'no such file or directory', 'stat', p); return { size: v?.length ?? 0, isFile: () => v !== undefined, isDirectory: () => v === undefined }; };
const later = (f) => async (...a) => f(...a);
export const promises = { readFile: later(readFileSync), writeFile: later(writeFileSync), appendFile: later(appendFileSync), mkdir: later(mkdirSync), unlink: later(unlinkSync), readdir: later(readdirSync), stat: later(statSync), access: later(statSync) };
export const { readFile, writeFile, appendFile, mkdir, unlink, readdir, stat, access } = promises;
export default { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, unlinkSync, readdirSync, statSync, promises };
`;
}

const ASSET =
  /\.(png|jpe?g|gif|webp|avif|ico|bmp|svg|woff2?|ttf|otf|eot|mp3|wav|ogg|mp4|webm|pdf|wasm|glb|gltf|hdr)$/;

const at = (args: ResolveArgs): string => args.importer.replace(/^[a-z]+:/, '').replace(/^\//, '');

export function projectPlugin(options: BundleOptions): EsbuildPlugin {
  const { tree, installed, virtual = {}, target } = options;
  const aliases = readAliases(tree);

  const fileResult = (path: string, suffix = ''): ResolveResult => ({ path, namespace: 'app', suffix });
  const missing = (args: ResolveArgs): never => {
    throw new BuildError(`Could not resolve "${args.path}" from "${at(args)}"`, [
      `Could not resolve "${args.path}" from "${at(args)}"`,
      `file: /vercel/path0/${at(args)}`
    ]);
  };

  function resolvePackage(args: ResolveArgs): ResolveResult {
    const { name } = splitSpecifier(args.path);
    if (NODE_BUILTINS.test(args.path)) {
      const plain = args.path.replace(/^node:/, '');
      if (target === 'function' && /^fs(\/promises)?$/.test(plain))
        return { path: plain, namespace: 'node-fs' };
      if (target === 'function' && plain === 'crypto') return { path: plain, namespace: 'node-crypto' };
      if (target === 'browser' && args.namespace === 'app')
        throw new BuildError(`"${args.path}" is a Node.js module and cannot be used in the browser`, [
          `Module "${args.path}" has been externalized for browser compatibility, imported by "/vercel/path0/${at(args)}".`,
          'It is not available in client code. Move this code to an api/ function.'
        ]);
      return { path: `https://esm.sh/node/${plain}.mjs`, namespace: 'http' };
    }
    if (args.namespace === 'app' && !installed.has(name))
      throw new BuildError(`"${args.path}" is imported but not in package.json`, [
        `[vite]: Rollup failed to resolve import "${args.path}" from "/vercel/path0/${at(args)}".`,
        'This is most likely unintended because it can break your application at runtime.',
        `Add it to "dependencies" in package.json: npm install ${name}`
      ]);
    const url = moduleUrl(args.path, installed, { server: target === 'function' });
    return args.kind === 'require-call'
      ? { path: url, namespace: 'http-cjs' }
      : { path: url, namespace: 'http' };
  }

  return {
    name: 'project',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point')
          return args.path.startsWith('virtual:')
            ? { path: args.path, namespace: 'virtual' }
            : fileResult(args.path);
        if (args.namespace === 'http' || args.namespace === 'http-cjs') {
          const from = args.importer.replace(/^http(-cjs)?:(?=https?:)/, '');
          if (args.kind === 'url-token') return { path: new URL(args.path, from).href, external: true };
          if (args.path === '/node/crypto.mjs') return resolvePackage({ ...args, path: 'crypto' });
          if (/^(https?:|[./])/.test(args.path))
            return { path: new URL(args.path, from).href, namespace: 'http' };
          return resolvePackage(args);
        }
        if (args.path in virtual) return { path: args.path, namespace: 'virtual' };
        if (/^(data:|#)/.test(args.path)) return { path: args.path, external: true };
        if (/^https?:/.test(args.path))
          return args.kind === 'url-token' || args.kind === 'import-rule'
            ? { path: args.path, external: true }
            : { path: args.path, namespace: 'http' };

        const [path, query] = args.path.split('?');
        const suffix = query ? `?${query}` : '';
        const folder =
          args.namespace === 'virtual' ? '/' : normalizePath(`${args.importer.replace(/^app:/, '')}/..`);
        let target_: string | undefined;
        if (path.startsWith('.')) target_ = normalizePath(path, folder);
        else if (path.startsWith('/')) {
          const file = resolveFile(tree, path);
          if (file) return fileResult(file, suffix);
          // Files in public/ are served from the root and stay as they are.
          if (tree.has(`/public${path}`))
            return args.kind === 'url-token'
              ? { path, external: true }
              : { path: `/public${path}`, namespace: 'public' };
          if (args.kind === 'url-token') return { path, external: true };
          return missing(args);
        } else {
          const alias = aliases.find(([from]) => path.startsWith(from));
          if (alias) target_ = alias[1] + path.slice(alias[0].length);
          else if (path.startsWith('@/') && !installed.has(splitSpecifier(path).name))
            target_ = `${tree.paths().some((p) => p.startsWith('/src/')) ? '/src' : ''}/${path.slice(2)}`;
          else if (args.kind === 'url-token' && tree.has(normalizePath(path, folder)))
            target_ = normalizePath(path, folder);
        }
        if (target_) {
          const file =
            resolveFile(tree, target_) ??
            (/\.(s?css|less)$/.test(target_) && tree.has(target_) ? target_ : undefined);
          return file ? fileResult(file, suffix) : missing(args);
        }
        return resolvePackage(args);
      });

      build.onLoad({ filter: /.*/, namespace: 'app' }, async ({ path, suffix }): Promise<LoadResult> => {
        if (suffix === '?raw') return { contents: tree.text(path), loader: 'text' };
        if (suffix === '?url' || (ASSET.test(path) && !suffix))
          return { contents: tree.files.get(path), loader: 'file' };
        if (suffix === '?react')
          throw new BuildError(`SVG components are not supported: ${path}${suffix}`, [
            `[vite-plugin-svgr] is not available in this build image. Import "${path.slice(1)}" as a URL instead.`
          ]);
        const ext = extension(path);
        if (['scss', 'sass', 'less', 'styl'].includes(ext))
          throw new BuildError(`Preprocessor for .${ext} is not installed`, [
            `[vite:css] Preprocessor dependency "${ext === 'less' ? 'less' : 'sass-embedded'}" not found. Did you install it?`,
            `file: /vercel/path0${path}`,
            'This build image compiles plain CSS, CSS modules and Tailwind.'
          ]);
        if (['vue', 'svelte', 'astro', 'mdx'].includes(ext))
          throw new BuildError(`No loader for .${ext} files`, [
            `[vite:esbuild] Failed to parse source for import analysis because the content contains invalid JS syntax. You may need to install an appropriate plugin to handle .${ext} files.`,
            `file: /vercel/path0${path}`
          ]);
        const text = tree.text(path)!;
        if (ext === 'css') {
          const contents = usesTailwind(text)
            ? await compileTailwind(text, path, tree, (config) => loadConfig(options, config))
            : text;
          return { contents, loader: path.endsWith('.module.css') ? 'local-css' : 'css' };
        }
        if (/import\.meta\.glob/.test(text))
          throw new BuildError('import.meta.glob is not supported', [
            `import.meta.glob() in ${path.slice(1)} is not supported by this build image. Import the files one by one.`
          ]);
        // JSX in .js files is common in older React projects.
        const loader = {
          js: 'jsx',
          mjs: 'js',
          cjs: 'js',
          jsx: 'jsx',
          ts: 'ts',
          mts: 'ts',
          cts: 'ts',
          tsx: 'tsx',
          json: 'json'
        }[ext];
        if (loader) return { contents: text, loader };
        return isText(mimeOf(path))
          ? { contents: text, loader: 'text' }
          : { contents: tree.files.get(path), loader: 'file' };
      });
      build.onLoad({ filter: /.*/, namespace: 'public' }, ({ path }) => ({
        contents: `export default ${JSON.stringify(path.replace(/^\/public/, ''))}`,
        loader: 'js'
      }));
      build.onLoad({ filter: /.*/, namespace: 'virtual' }, ({ path }) => ({
        contents: virtual[path],
        loader: 'tsx'
      }));
      build.onLoad({ filter: /.*/, namespace: 'node-fs' }, ({ path }) => ({
        contents:
          path === 'fs'
            ? fsModule(tree)
            : `import fs from 'fs'; export const { readFile, writeFile, appendFile, mkdir, unlink, readdir, stat, access } = fs.promises; export default fs.promises;`,
        loader: 'js'
      }));
      build.onLoad({ filter: /.*/, namespace: 'node-crypto' }, () => ({
        contents: NODE_CRYPTO,
        loader: 'js'
      }));
      build.onLoad({ filter: /.*/, namespace: 'http' }, async ({ path }) => {
        try {
          const { text, type } = await fetchModule(path);
          return {
            contents: target === 'function' ? asInNode(path, text) : text,
            loader: /css/.test(type) ? 'css' : /json/.test(type) ? 'json' : 'js'
          };
        } catch (error) {
          if (error instanceof BuildError) throw error;
          return {
            errors: [{ text: `Could not load ${path}: ${error instanceof Error ? error.message : ''}` }]
          };
        }
      });
      // require('x') of an ES module: hand out the default export with the named ones on top, as Node packages do.
      build.onLoad({ filter: /.*/, namespace: 'http-cjs' }, ({ path }) => ({
        contents: `import * as all from ${JSON.stringify(path)};
const main = all.default;
let out = all;
if (typeof main === 'function' || (main && typeof main === 'object')) {
  out = main;
  for (const key of Object.keys(all)) if (!(key in out)) try { out[key] = all[key]; } catch {}
}
module.exports = out;`,
        loader: 'js'
      }));
    }
  };
}

/** Evaluates a config file (tailwind.config.ts) and returns its default export. */
async function loadConfig(options: BundleOptions, path: string): Promise<unknown> {
  const { files } = await bundle({
    ...options,
    entries: { config: path },
    virtual: {},
    target: 'function',
    minify: false,
    plainNames: true
  });
  const code = new TextDecoder().decode(files.get('/config.js'));
  return evaluateConfig(code);
}

/** Runs config code away from the app, in a worker without access to anything, and gets plain data back. */
function evaluateConfig(code: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.display = 'none';
    const done = (action: () => void): void => {
      clearTimeout(timer);
      window.removeEventListener('message', listen);
      frame.remove();
      action();
    };
    const listen = (event: MessageEvent<{ config?: string; error?: string }>): void => {
      if (event.source !== frame.contentWindow) return;
      const { config, error } = event.data;
      done(() => (config ? resolve(JSON.parse(config)) : reject(new Error(error))));
    };
    const timer = setTimeout(
      () => done(() => reject(new Error('The config file did not finish loading'))),
      8000
    );
    window.addEventListener('message', listen);
    frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:"><script type="module">
globalThis.process = { env: {}, cwd: () => '/' };
try {
  const m = await import(URL.createObjectURL(new Blob([${JSON.stringify(code).replace(/</g, '\\u003c')}], { type: 'text/javascript' })));
  const { plugins, ...config } = m.default?.default ?? m.default;
  parent.postMessage({ config: JSON.stringify(config) }, '*');
} catch (error) { parent.postMessage({ error: String(error) }, '*'); }
</script>`;
    document.body.append(frame);
  });
}

const cleanFile = (file: string): string => file.replace(/^[a-z-]+:/, '').replace(/^\//, '');

/** esbuild's complaint in the words `vite build` prints. */
export function describeError(message: EsbuildMessage): string[] {
  const { location, text } = message;
  if (!location) return text.split('\n');
  const file = cleanFile(location.file);
  const spot = `${file}:${location.line}:${location.column}`;
  const number = String(location.line);
  const exported = /^No matching export in "(?:[\w-]+:)?\/?([^"]+)" for import "([^"]+)"/.exec(text);
  return [
    exported
      ? `${file} (${location.line}:${location.column}): "${exported[2]}" is not exported by "${exported[1]}", imported by "${file}".`
      : `[vite:esbuild] Transform failed with 1 error:\n/vercel/path0/${spot}: ERROR: ${text}`,
    `file: /vercel/path0/${spot}`,
    `${number} |  ${location.lineText}`,
    `${' '.repeat(number.length)} |  ${' '.repeat(Math.max(0, location.column))}^`
  ].flatMap((line) => line.split('\n'));
}

export async function bundle(options: BundleOptions): Promise<Bundle> {
  const api = await esbuild();
  const names = options.plainNames ? '[name]' : 'assets/[name]-[hash]';
  // Errors thrown inside a plugin come back from esbuild as plain text, so remember the original.
  let failure: BuildError | undefined;
  const remember =
    <A extends unknown[], R>(run: (...args: A) => R | Promise<R>) =>
    async (...args: A): Promise<R> => {
      try {
        return await run(...args);
      } catch (error) {
        if (error instanceof BuildError) failure ??= error;
        throw error;
      }
    };
  const plugin = projectPlugin(options);
  const guarded: EsbuildPlugin = {
    name: plugin.name,
    setup: (build) =>
      plugin.setup({
        onResolve: (filter, callback) => build.onResolve(filter, remember(callback)),
        onLoad: (filter, callback) => build.onLoad(filter, remember(callback))
      })
  };
  try {
    const result = await api.build({
      entryPoints: Object.entries(options.entries).map(([out, path]) => ({ in: path, out })),
      bundle: true,
      write: false,
      metafile: true,
      outdir: '/',
      format: 'esm',
      target: 'es2022',
      platform: 'browser',
      // Without this esbuild leaves process.env.NODE_ENV checks of plain CommonJS packages in place.
      define: { 'process.env.NODE_ENV': '"production"', ...options.define },
      minify: options.minify ?? true,
      legalComments: 'none',
      charset: 'utf8',
      jsx: 'automatic',
      jsxImportSource:
        options.jsxImportSource ??
        (options.installed.has('react') || !options.installed.has('preact') ? 'react' : 'preact'),
      entryNames: names,
      assetNames: 'assets/[name]-[hash]',
      publicPath: '/',
      logLevel: 'silent',
      plugins: [guarded]
    });
    return {
      files: new Map(result.outputFiles.map(({ path, contents }) => [path, contents])),
      modules: Object.keys(result.metafile?.inputs ?? {}).length,
      warnings: result.warnings
        .filter(({ location }) => !location || /^(app:|\/)/.test(location.file))
        .map((w) => (w.location ? `${cleanFile(w.location.file)}:${w.location.line}: ${w.text}` : w.text))
    };
  } catch (error) {
    if (failure) throw failure;
    const { errors } = error as { errors?: EsbuildMessage[] };
    if (!errors?.length) throw error;
    const [first] = errors;
    throw new BuildError(
      first.location ? `${cleanFile(first.location.file)}:${first.location.line}: ${first.text}` : first.text,
      errors.slice(0, 5).flatMap(describeError)
    );
  }
}
