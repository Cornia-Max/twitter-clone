import { gzipSync, strToU8 } from 'fflate';
import { rng } from '@/kernel/rng';
import { contentHash, extension, kB } from '../files';
import { syntaxError } from '../scan';
import { bundle, resolveFile } from './bundle';
import { checkHtml, moduleEntries } from './html-check';
import { durationOf } from './duration';
import { detectFramework, readJson, readPackage } from './frameworks';
import { readNext } from './next';
import { MANIFEST } from './output';
import { install, TOOLING } from './packages';
import { BuildError, byteLength, SourceTree } from './source';
import type { Bundle } from './bundle';
import type { LONGEST } from './duration';
import type { Framework } from './frameworks';
import type { BuildOutput, HostingConfig, Manifest, BuildLog } from './output';
import type { FileData, PackageJson } from './source';

export interface BuildInput {
  tree: SourceTree;
  framework?: string;
  env: Record<string, string>;
  plan?: keyof typeof LONGEST;
  /** Stable seed for the small numbers a log contains (durations). */
  seed: string;
}

const gzip = (data: FileData): number =>
  gzipSync(typeof data === 'string' ? strToU8(data) : data, { level: 6 }).length;

/**
 * `vercel build` for the player's files: installs, compiles and collects the output. Everything printed about the
 * project (files, sizes, packages, errors) is measured, never made up.
 */
export async function runBuild(input: BuildInput, log: BuildLog): Promise<BuildOutput> {
  const { tree, env, seed } = input;
  const r = rng(seed);
  if (!tree.files.size)
    throw new BuildError('The project has no files', [
      'Error: No files were found in the project. Upload your code first.'
    ]);

  log.print(`Running "vercel build"`, 900);
  log.print('Vercel CLI 48.12.0', 550);
  const config = readJson<HostingConfig>(tree, '/vercel.json') ?? {};
  const pkg = readPackage(tree);
  const framework = detectFramework(tree, config.framework ?? input.framework);

  const installed = pkg
    ? await installPackages(pkg, tree, log, r.float(1.6, 6.5))
    : new Map<string, string>();
  const functions: Record<string, string> = apiFunctions(tree);
  let output: BuildOutput;

  const prebuilt = config.outputDirectory ? `/${config.outputDirectory.replace(/^\/|\/$/g, '')}` : undefined;
  const scripted = pkg?.scripts?.['vercel-build'] ?? pkg?.scripts?.build;
  if (prebuilt && !tree.has('/index.html') && tree.below(prebuilt).size)
    output = staticOutput(new SourceTree(tree.below(prebuilt)), log);
  else if (framework.id === 'nextjs') {
    announce(pkg, framework, log);
    const next = await buildNext(tree, installed, env, log, r.float(2.4, 7));
    Object.assign(functions, next.handlers);
    output = next.output;
  } else if (framework.id === 'vite' || framework.id === 'create-react-app') {
    announce(pkg, framework, log);
    output = await buildVite(framework, tree, installed, env, log, r.float(0.6, 2.4));
  } else if (framework.id !== 'other') output = unsupportedFramework(framework, tree, log);
  else if (scripted && config.buildCommand !== null) output = customScript(scripted, pkg, tree, log);
  else {
    output = staticOutput(tree, log);
    for (const path of [...output.files.keys()])
      if (
        path.startsWith('/api/') ||
        /^\/(package(-lock)?\.json|vercel\.json|yarn\.lock|pnpm-lock\.yaml|\.env[^/]*|\.gitignore|\.vercelignore|README\.md|tsconfig\.json)$/.test(
          path
        )
      )
        output.files.delete(path);
  }

  const compiled = await buildFunctions(functions, tree, installed, log, (path, source) =>
    durationOf(path, source, config, input.plan ?? 'hobby')
  );
  for (const [path, data] of compiled.files) output.files.set(path, data);
  output.manifest = { ...output.manifest, framework: framework.name, config, functions: compiled.functions };
  if (![...output.files.keys()].some((path) => !path.startsWith('/.vercel/')) && !compiled.functions.length)
    throw new BuildError('Nothing to deploy', [
      'Error: The build finished without any files or functions to serve.'
    ]);
  output.files.set(MANIFEST, JSON.stringify(output.manifest));
  return output;
}

/* ----------------------------------------------------- npm install ------------------------------------------------ */

async function installPackages(
  pkg: PackageJson,
  tree: SourceTree,
  log: BuildLog,
  seconds: number
): Promise<Map<string, string>> {
  const count = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length;
  if (!count) return new Map();
  const manager = tree.has('/pnpm-lock.yaml')
    ? 'pnpm'
    : tree.has('/yarn.lock')
      ? 'yarn'
      : tree.has('/bun.lock')
        ? 'bun'
        : 'npm';
  if (manager !== 'npm') log.print(`Detected \`${manager}\` lock file`, 300);
  log.print('Installing dependencies...', 350);
  try {
    const versions = await install(pkg);
    const seen = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((n) =>
      TOOLING.test(n)
    ).length;
    const total = versions.size + seen;
    log.print(
      `\nadded ${total} direct ${total === 1 ? 'dependency' : 'dependencies'} in ${Math.round(seconds + count / 9)}s`,
      (seconds + count / 9) * 1000
    );
    return versions;
  } catch (error) {
    if (error instanceof BuildError)
      throw new BuildError(`Command "${manager} install" exited with 1`, [
        ...error.lines,
        `Error: Command "${manager} install" exited with 1`
      ]);
    throw error;
  }
}

function announce(pkg: PackageJson | null, framework: Framework, log: BuildLog): void {
  if (framework.id === 'nextjs')
    log.print(
      `Detected Next.js version: ${(pkg?.dependencies?.next ?? 'latest').replace(/^[\^~]/, '')}`,
      300
    );
  const script = pkg?.scripts?.build;
  if (script)
    log.print(
      `Running "npm run build"\n\n> ${pkg?.name ?? 'project'}@${pkg?.version ?? '0.0.0'} build\n> ${script}\n`,
      450
    );
  else log.print(`Running "${framework.build}"`, 450);
}

/* -------------------------------------------------------- static -------------------------------------------------- */

function staticOutput(tree: SourceTree, log: BuildLog): BuildOutput {
  const files = new Map([...tree.files].filter(([path]) => !path.startsWith('/.vercel/')));
  for (const [path, text] of tree.texts(/\.html?$/))
    for (const warning of checkHtml(path, text, (file) => files.has(file)))
      log.print(`Warning: ${warning}`, 20);
  for (const [path, text] of tree.texts(/\.m?js$/)) {
    if (/\.min\.|^\/api\//.test(path) || text.length > 400_000) continue;
    const broken = syntaxError(text, path);
    if (broken)
      log.print(
        `Warning: ${path.slice(1)}:${broken.line}:${broken.column}: syntax error near \`${broken.near}\``,
        20
      );
  }
  for (const [path, text] of tree.texts(/\.json$/))
    if (path !== '/tsconfig.json')
      try {
        JSON.parse(text);
      } catch (error) {
        log.print(
          `Warning: ${path.slice(1)}: ${error instanceof Error ? error.message : 'invalid JSON'}`,
          20
        );
      }
  return { files, manifest: { framework: 'Other', functions: [], pages: [], config: {} } };
}

function customScript(script: string, pkg: PackageJson | null, tree: SourceTree, log: BuildLog): BuildOutput {
  log.print(
    `Running "npm run build"\n\n> ${pkg?.name ?? 'project'}@${pkg?.version ?? '1.0.0'} build\n> ${script}\n`,
    450
  );
  const folder = ['/dist', '/build', '/out', '/public'].find((dir) => tree.has(`${dir}/index.html`));
  if (folder) {
    log.print(`Using the output already present in ${folder.slice(1)}/`, 600);
    return staticOutput(new SourceTree(tree.below(folder)), log);
  }
  const command = script.trim().split(/\s+/)[0];
  if (/^(echo|true|:)$/.test(command)) return staticOutput(tree, log);
  throw new BuildError(`Command "npm run build" exited with 127`, [
    `sh: line 1: ${command}: command not found`,
    `Error: Command "npm run build" exited with 127`,
    'This build image compiles Vite, Create React App and Next.js projects and serves static files.',
    `For other tools, build on your machine and upload the output folder (dist, build or out) with the project.`
  ]);
}

function unsupportedFramework(framework: Framework, tree: SourceTree, log: BuildLog): BuildOutput {
  const folder = [`/${framework.output}`, '/dist', '/build', '/out'].find((dir) =>
    tree.has(`${dir}/index.html`)
  );
  if (folder) {
    log.print(`Using the output already present in ${folder.slice(1)}/`, 600);
    return staticOutput(new SourceTree(tree.below(folder)), log);
  }
  throw new BuildError(`${framework.name} projects cannot be built here`, [
    `Error: The ${framework.name} compiler is not part of this build image.`,
    'It builds static HTML, Vite (React, Preact or plain TypeScript), Create React App and Next.js projects, plus api/ functions.',
    `Run "${framework.build}" on your machine and upload the project together with its ${framework.output}/ folder.`
  ]);
}

/* --------------------------------------------------------- vite --------------------------------------------------- */

async function buildVite(
  framework: Framework,
  tree: SourceTree,
  installed: Map<string, string>,
  env: Record<string, string>,
  log: BuildLog,
  seconds: number
): Promise<BuildOutput> {
  const cra = framework.id === 'create-react-app';
  const page = cra ? '/public/index.html' : '/index.html';
  const html = tree.text(page);
  if (html === undefined)
    throw new BuildError(
      cra
        ? 'Could not find a required file: public/index.html'
        : 'Could not resolve entry module "index.html"',
      cra
        ? ['Could not find a required file.', '  Name: index.html', '  Searched in: /vercel/path0/public']
        : ['error during build:', 'Could not resolve entry module "index.html".']
    );

  if (cra) log.print('Creating an optimized production build...', 400);
  else log.print('vite v7 building client environment for production...\ntransforming...', 400);

  const prefix = cra ? 'REACT_APP_' : 'VITE_';
  const fromFiles = { ...envFile(tree.text('/.env')), ...envFile(tree.text('/.env.production')) };
  const visible = Object.fromEntries(
    Object.entries({ ...fromFiles, ...env }).filter(([key]) => key.startsWith(prefix) || key === 'PUBLIC_URL')
  );
  const meta = { ...visible, MODE: 'production', BASE_URL: '/', PROD: true, DEV: false, SSR: false };
  const define: Record<string, string> = cra
    ? Object.fromEntries(
        Object.entries(visible).map(([key, value]) => [`process.env.${key}`, JSON.stringify(value)])
      )
    : {
        'import.meta.env': JSON.stringify(meta),
        ...Object.fromEntries(
          Object.entries(meta).map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)])
        )
      };
  if (cra) define['process.env.PUBLIC_URL'] = '""';

  const pages = cra
    ? [page]
    : tree
        .paths()
        .filter((p) => /^\/[^/]+\.html$/.test(p) && (p === '/index.html' || htmlInputs(tree).includes(p)));
  const files = new Map<string, FileData>(tree.below('/public'));
  if (cra) files.delete('/index.html');
  const report: { path: string; data: FileData }[] = [];
  let modules = 0;
  const jsxImportSource = /"jsxImportSource"\s*:\s*"([^"]+)"/.exec(
    tree.text('/tsconfig.json') ?? tree.text('/tsconfig.app.json') ?? ''
  )?.[1];

  for (const file of pages) {
    const source = tree.text(file)!;
    const found = cra
      ? {
          scripts: [tree.find('/src/index.tsx', '/src/index.ts', '/src/index.jsx', '/src/index.js') ?? ''],
          styles: [] as string[]
        }
      : moduleEntries(source, file);
    const entries: Record<string, string> = {};
    for (const [i, path] of [...found.scripts, ...found.styles].entries()) {
      const real = path && resolveFile(tree, path);
      if (!real) {
        if (tree.has(`/public${path}`)) continue;
        throw new BuildError(`Failed to resolve ${path || 'src/index.js'} from ${file.slice(1)}`, [
          'error during build:',
          cra
            ? 'Could not find a required file.\n  Name: index.js\n  Searched in: /vercel/path0/src'
            : `[vite]: Rollup failed to resolve import "${path}" from "/vercel/path0${file}".`,
          'This is most likely unintended because it can break your application at runtime.'
        ]);
      }
      const name = file.replace(/^.*\/|\.html$/g, '');
      entries[i ? `${name}${i + 1}` : cra ? 'main' : name] = real;
    }
    const built: Bundle = Object.keys(entries).length
      ? await bundleOrExplain(
          { tree, entries, installed, define, target: 'browser', jsxImportSource },
          'error during build:'
        )
      : { files: new Map(), modules: 0, warnings: [] };
    modules += built.modules + 1;
    for (const warning of built.warnings) log.print(`(!) ${warning}`, 10);
    const { text, extra } = await finishHtml(source, tree, built, found, { ...fromFiles, ...env });
    const name = file.replace(/^.*\//, '/');
    report.push(
      { path: name, data: text },
      ...[...extra, ...built.files].map(([path, data]) => ({ path, data }))
    );
  }

  const out = framework.output;
  if (cra) log.print('Compiled successfully.\n\nFile sizes after gzip:\n', seconds * 2400);
  else
    log.print(
      `✓ ${modules} modules transformed.\nrendering chunks...\ncomputing gzip size...`,
      seconds * 700
    );
  const width = Math.max(...report.map(({ path }) => path.length)) + out.length + 2;
  for (const { path, data } of report) {
    files.set(path, data);
    const packed = kB(gzip(data));
    log.print(
      cra
        ? `  ${packed.padStart(8)} kB  ${out}${path}`
        : `${`${out}${path}`.padEnd(width)} ${kB(byteLength(data)).padStart(8)} kB │ gzip: ${packed.padStart(6)} kB`,
      8
    );
  }
  log.print(
    cra ? '\nThe project was built assuming it is hosted at /.' : `✓ built in ${seconds.toFixed(2)}s`,
    60
  );
  return { files, manifest: { framework: framework.name, functions: [], pages: [], config: {} } };
}

const htmlInputs = (tree: SourceTree): string[] =>
  [
    ...(tree.text(tree.find('/vite.config.ts', '/vite.config.js', '/vite.config.mjs') ?? '') ?? '').matchAll(
      /['"]\.?\/?([\w-]+\.html)['"]/g
    )
  ].map(([, name]) => `/${name}`);

export function envFile(text: string | undefined): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of (text ?? '').split('\n')) {
    const found = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(line);
    if (found) env[found[1]] = found[2].replace(/^(["'])(.*)\1$/, '$2').replace(/\s+#.*$/, '');
  }
  return env;
}

/** Points the page at the hashed files, like Vite does. */
async function finishHtml(
  source: string,
  tree: SourceTree,
  built: Bundle,
  found: { scripts: string[]; styles: string[] },
  env: Record<string, string>
): Promise<{ text: string; extra: Map<string, FileData> }> {
  const extra = new Map<string, FileData>();
  const scripts = [...built.files.keys()].filter((path) => path.endsWith('.js'));
  const styles = [...built.files.keys()].filter((path) => path.endsWith('.css'));
  const tags = [
    ...scripts.map((path) => `    <script type="module" crossorigin src="${path}"></script>`),
    ...styles.map((path) => `    <link rel="stylesheet" crossorigin href="${path}">`)
  ].join('\n');
  let text = source;
  for (const path of found.scripts) {
    const name = path.replace(/^\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(
      new RegExp(`[ \\t]*<script[^>]*src=["'](?:\\./|/)?${name}["'][^>]*>\\s*</script>\\n?`, 'i'),
      ''
    );
  }
  for (const path of found.styles) {
    const name = path.replace(/^\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`[ \\t]*<link[^>]*href=["'](?:\\./|/)?${name}["'][^>]*>\\n?`, 'i'), '');
  }
  if (tags)
    text = /<\/head>/i.test(text) ? text.replace(/[ \t]*<\/head>/i, () => `${tags}\n  </head>`) : tags + text;
  text = text.replace(/%([A-Z][A-Z0-9_]*)%/g, (whole, key: string) =>
    key === 'PUBLIC_URL' ? '' : (env[key] ?? whole)
  );
  // Images referenced from the page itself and not in public/ become hashed assets.
  for (const [whole, attr, ref] of [
    ...text.matchAll(/\b(src|href)=["'](?:\.\/|\/)?((?:src|assets)\/[^"']+)["']/g)
  ]) {
    const path = `/${ref}`;
    const data = tree.files.get(path);
    if (data === undefined || tree.has(`/public${path}`) || built.files.has(path)) continue;
    const hashed = `/assets/${ref.replace(/^.*\//, '').replace(/(\.\w+)$/, '')}-${await contentHash(data)}.${extension(ref)}`;
    extra.set(hashed, data);
    text = text.replace(whole, `${attr}="${hashed}"`);
  }
  return { text, extra };
}

async function bundleOrExplain(options: Parameters<typeof bundle>[0], heading: string): Promise<Bundle> {
  try {
    return await bundle(options);
  } catch (error) {
    if (error instanceof BuildError)
      throw new BuildError(error.message, heading ? [heading, ...error.lines] : error.lines);
    throw error;
  }
}

/* --------------------------------------------------------- next --------------------------------------------------- */

async function buildNext(
  tree: SourceTree,
  installed: Map<string, string>,
  env: Record<string, string>,
  log: BuildLog,
  seconds: number
): Promise<{ output: BuildOutput; handlers: Record<string, string> }> {
  log.print(`   ▲ Next.js\n\n   Creating an optimized production build ...`, 1400);
  const next = readNext(tree);
  const all = { ...envFile(tree.text('/.env')), ...envFile(tree.text('/.env.production')), ...env };
  const define = Object.fromEntries(
    Object.entries(all)
      .filter(([key]) => key.startsWith('NEXT_PUBLIC_'))
      .map(([key, value]) => [`process.env.${key}`, JSON.stringify(value)])
  );
  const built = await bundleOrExplain(
    {
      tree,
      entries: { main: 'virtual:next' },
      installed,
      virtual: next.virtual,
      define: { ...define, 'process.env': '{}' },
      target: 'browser',
      jsxImportSource: 'mw-next'
    },
    'Failed to compile.\n'
  );
  log.print(` ✓ Compiled successfully in ${seconds.toFixed(1)}s`, seconds * 1000);
  for (const warning of built.warnings) log.print(` ⚠ ${warning}`, 10);
  log.print('   Skipping validation of types\n   Skipping linting\n   Collecting page data ...', 700);

  const files = new Map<string, FileData>(tree.below('/public'));
  let shared = 0;
  const tags: string[] = [];
  for (const [path, data] of built.files) {
    const target = `/_next/static/chunks${path.replace('/assets/', '/')}`;
    // Assets keep the address the bundle refers to.
    const served = /\.(js|css)$/.test(path) ? target : path;
    files.set(served, data);
    if (path.endsWith('.js')) {
      shared += gzip(data);
      tags.push(`<script type="module" src="${served}"></script>`);
    } else if (path.endsWith('.css')) tags.push(`<link rel="stylesheet" href="${served}"/>`);
  }
  const icon = tree.find(
    '/app/favicon.ico',
    '/src/app/favicon.ico',
    '/app/icon.svg',
    '/src/app/icon.svg',
    '/app/icon.png',
    '/src/app/icon.png'
  );
  if (icon) {
    const name = icon.replace(/^.*\//, '/');
    files.set(name, tree.files.get(icon)!);
    tags.push(`<link rel="icon" href="${name}"/>`);
  }
  const pages: Manifest['pages'] = [];
  for (const route of [...next.pages.map((page) => page.route), '/404']) {
    const file = route === '/' ? '/index.html' : `${route}.html`;
    const title = next.title(route);
    files.set(
      file,
      `<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>${title ? `<title>${title.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</title>` : ''}${tags.join('')}</head><body><div id="__next"></div></body></html>`
    );
    if (route !== '/404') pages.push({ route, file });
  }
  const count = next.pages.length + 1;
  log.print(`   Generating static pages (0/${count}) ...`, 300);
  log.print(
    ` ✓ Generating static pages (${count}/${count})\n   Finalizing page optimization ...\n   Collecting build traces ...\n`,
    900
  );

  const rows = [
    ...next.pages.map(({ route }) => ({ route, mark: route.includes('[') ? 'ƒ' : '○' })),
    ...Object.keys(next.handlers).map((route) => ({ route, mark: 'ƒ' }))
  ].sort((a, b) => a.route.localeCompare(b.route));
  const width = Math.max(28, ...rows.map(({ route }) => route.length + 6));
  log.print(
    `Route (${next.router})${' '.repeat(Math.max(1, width - 8 - next.router.length))}  First Load JS`,
    40
  );
  for (const [i, { route, mark }] of rows.entries())
    log.print(
      `${i === 0 ? '┌' : i === rows.length - 1 ? '└' : '├'} ${mark} ${route.padEnd(width)}${kB(shared).padStart(8)} kB`,
      4
    );
  log.print(
    `+ First Load JS shared by all${' '.repeat(Math.max(1, width - 25))}${kB(shared).padStart(8)} kB\n\n○  (Static)   prerendered as static content${rows.some(({ mark }) => mark === 'ƒ') ? '\nƒ  (Dynamic)  server-rendered on demand' : ''}\n`,
    10
  );
  return {
    output: { files, manifest: { framework: 'Next.js', functions: [], pages, config: {} } },
    handlers: next.handlers
  };
}

/* ------------------------------------------------------- functions ------------------------------------------------ */

/** api/users/[id].ts to '/api/users/[id]'. Files starting with _ or . are helpers, not endpoints. */
export function apiFunctions(tree: SourceTree): Record<string, string> {
  const found: Record<string, string> = {};
  for (const path of tree.paths()) {
    if (!path.startsWith('/api/') || /\/[_.][^/]*$|\/_[^/]*\/|\.(d\.ts|test\.\w+|json|md)$/.test(path))
      continue;
    if (/\.(py|go|rb|php|rs)$/.test(path))
      throw new BuildError(`Unsupported function runtime: ${path.slice(1)}`, [
        `Error: ${path.slice(1)}: only Node.js functions (.js, .mjs, .ts) can run on this deployment.`,
        'For Python, serve the endpoint from a machine of your own and call it from the site.'
      ]);
    if (/\.([cm]?js|ts|mts|tsx|jsx)$/.test(path))
      found[path.replace(/\.\w+$/, '').replace(/\/index$/, '')] = path;
  }
  return found;
}

async function buildFunctions(
  handlers: Record<string, string>,
  tree: SourceTree,
  installed: Map<string, string>,
  log: BuildLog,
  limit: (path: string, source: string) => number | undefined
): Promise<{ files: Map<string, FileData>; functions: Manifest['functions'] }> {
  const files = new Map<string, FileData>();
  const functions: Manifest['functions'] = [];
  const { nextModules } = await import('./next-runtime');
  for (const [route, path] of Object.entries(handlers).sort(([a], [b]) => a.localeCompare(b))) {
    const file = `/.vercel/functions${route}.js`;
    const source = tree.text(path)!;
    const plain = /\.[cm]?js$/.test(path) && !/\b(import|require)\b/.test(source) && !path.endsWith('.jsx');
    if (plain) {
      const broken = syntaxError(source, path);
      if (broken)
        throw new BuildError(`${path.slice(1)}:${broken.line}: syntax error`, [
          `${path.slice(1)}:${broken.line}:${broken.column}: error: Syntax error near \`${broken.near}\``
        ]);
      const cjs = !/^\s*export\b/m.test(source) && /\b(module\.exports|exports\.)/.test(source);
      files.set(
        file,
        cjs
          ? `const module = { exports: {} }; const exports = module.exports;\n${source}\nexport default module.exports;`
          : source
      );
    } else {
      const built = await bundleOrExplain(
        {
          tree,
          entries: { function: path },
          installed,
          virtual: nextModules([]),
          target: 'function',
          minify: false,
          plainNames: true,
          define: { __dirname: '"/var/task/api"', 'process.env.NODE_ENV': '"production"' }
        },
        `Error: Build failed with 1 error (${path.slice(1)}):`
      );
      files.set(file, new TextDecoder().decode(built.files.get('/function.js')));
    }
    if (!/\bexport\b|module\.exports/.test(source))
      log.print(`Warning: ${path.slice(1)} has no exports. A function must export a handler.`, 10);
    const maxDuration = limit(path, source);
    functions.push({ route, file, ...(maxDuration && { maxDuration }) });
  }
  if (functions.length)
    log.print(
      `Compiled ${functions.length} serverless ${functions.length === 1 ? 'function' : 'functions'}: ${functions.map(({ route }) => route).join(', ')}`,
      700
    );
  return { files, functions };
}
