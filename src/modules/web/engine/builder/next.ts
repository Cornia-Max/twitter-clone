import { bySpecificity } from '../patterns';
import { nextModules } from './next-runtime';
import { BuildError } from './source';
import type { SourceTree } from './source';

export interface NextProject {
  router: 'app' | 'pages';
  pages: { route: string; file: string; layouts: string[]; error?: string }[];
  /** Route handlers and pages/api files: route to source file. */
  handlers: Record<string, string>;
  /** Source of the generated entry module. */
  entry: string;
  virtual: Record<string, string>;
  /** Title found in the root layout or the page, for the HTML shell. */
  title(route: string): string;
}

const CODE = /\.(tsx|jsx|ts|js)$/;

const unsupported = (what: string, file: string, advice: string): never => {
  throw new BuildError(`${what} is not supported`, [
    `Error: ${what} is not supported by this build image (found in ${file.slice(1)}).`,
    advice
  ]);
};

/** '/app/(shop)/blog/[slug]' to '/blog/[slug]'. */
const routeOf = (folder: string): string =>
  folder
    .split('/')
    .filter((part) => part && !/^\(.*\)$/.test(part) && !part.startsWith('@'))
    .map((part) => `/${part}`)
    .join('') || '/';

export function readNext(tree: SourceTree): NextProject {
  const paths = tree.paths().filter((path) => CODE.test(path));
  const base = paths.some((p) => /^\/src\/(app|pages)\//.test(p)) ? '/src' : '';
  const appDir = `${base}/app/`;
  const pagesDir = `${base}/pages/`;
  const inApp = paths.filter((path) => path.startsWith(appDir));
  const usesApp = inApp.some((path) => /\/page\.\w+$/.test(path));

  const middleware = tree.find(
    ...['middleware', 'proxy'].flatMap((n) => ['ts', 'js'].map((e) => `${base}/${n}.${e}`))
  );
  if (middleware) unsupported('Middleware', middleware, 'Move the check into the page or the route handler.');
  for (const path of paths) {
    const text = tree.text(path)!;
    if (/^\s*['"]use server['"]/m.test(text))
      unsupported(
        'Server Actions ("use server")',
        path,
        'Use a route handler (app/api/.../route.ts) and call it with fetch.'
      );
    if (
      /export\s+(async\s+)?(function|const)\s+(getServerSideProps|getStaticProps|getStaticPaths)\b/.test(text)
    )
      unsupported(
        'Data fetching in getServerSideProps/getStaticProps',
        path,
        'Load the data in the component, from an API route.'
      );
  }

  const handlers: Record<string, string> = {};
  let pages: NextProject['pages'] = [];
  const nearest = (folder: string, name: string): string[] => {
    const found: string[] = [];
    const parts = folder
      .slice(appDir.length - 1)
      .split('/')
      .filter(Boolean);
    for (let i = 0; i <= parts.length; i++) {
      const dir = [appDir.slice(0, -1), ...parts.slice(0, i)].join('/');
      const file = tree.find(...['tsx', 'jsx', 'ts', 'js'].map((ext) => `${dir}/${name}.${ext}`));
      if (file) found.push(file);
    }
    return found;
  };

  if (usesApp) {
    for (const file of inApp) {
      const folder = file.slice(0, file.lastIndexOf('/'));
      const route = routeOf(folder.slice(appDir.length - 1));
      if (/\/page\.\w+$/.test(file))
        pages.push({
          route,
          file,
          layouts: nearest(folder, 'layout'),
          error: nearest(folder, 'error').at(-1)
        });
      else if (/\/route\.\w+$/.test(file)) handlers[route] = file;
    }
    if (!nearest(appDir.slice(0, -1), 'layout').length)
      throw new BuildError('The root layout is missing', [
        ` ⨯ ${pages[0].file.slice(1)} doesn't have a root layout. To fix this error, make sure every page has a root layout.`
      ]);
  }
  for (const file of paths.filter((path) => path.startsWith(pagesDir))) {
    const route =
      file
        .slice(pagesDir.length - 1)
        .replace(CODE, '')
        .replace(/\/index$/, '') || '/';
    if (route.startsWith('/api/') || route === '/api') handlers[route] = file;
    else if (!usesApp && !/^\/(_\w+|404|500)$/.test(route)) pages.push({ route, file, layouts: [] });
  }
  if (!pages.length)
    throw new BuildError("Couldn't find any `pages` or `app` directory", [
      "> Couldn't find any `pages` or `app` directory. Please create one under the project root"
    ]);
  pages = pages.sort((a, b) => bySpecificity(a.route, b.route));

  const files = new Map<string, string>();
  const moduleOf = (file: string): string => {
    if (!files.has(file)) files.set(file, `m${files.size}`);
    return files.get(file)!;
  };
  const special = (name: string): string | undefined =>
    tree.find(...['tsx', 'jsx', 'ts', 'js'].map((ext) => `${usesApp ? appDir : pagesDir}${name}.${ext}`));
  const app = usesApp ? undefined : special('_app');
  const missing = usesApp ? special('not-found') : special('404');
  const list = pages.map(
    ({ route, file, layouts, error }) =>
      `{ route: ${JSON.stringify(route)}, page: ${moduleOf(file)}, layouts: [${layouts.map(moduleOf).join(', ')}]${error ? `, error: ${moduleOf(error)}` : ''} }`
  );
  const root = usesApp ? nearest(appDir.slice(0, -1), 'layout') : [];
  const extras = `{ layouts: [${root.map(moduleOf).join(', ')}]${app ? `, app: ${moduleOf(app)}` : ''}${missing ? `, missing: ${moduleOf(missing)}` : ''} }`;
  const entry = `${[...files].map(([file, name]) => `import * as ${name} from ${JSON.stringify(file)};`).join('\n')}
import { start } from 'mw-next/entry';
start([${list.join(', ')}], ${extras});`;

  const fonts = new Set<string>();
  for (const path of paths)
    for (const [, names] of tree
      .text(path)!
      .matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]next\/font\/google['"]/g))
      for (const name of names.split(',')) if (name.trim()) fonts.add(name.trim().split(/\s+as\s+/)[0]);

  const titleIn = (file: string | undefined): string | undefined =>
    file && /title:\s*(?:\{[^}]*?(?:default|absolute):\s*)?['"`]([^'"`]+)['"`]/.exec(tree.text(file)!)?.[1];

  return {
    router: usesApp ? 'app' : 'pages',
    pages,
    handlers,
    entry,
    virtual: { ...nextModules([...fonts]), 'virtual:next': entry },
    title: (route) => titleIn(pages.find((page) => page.route === route)?.file) ?? titleIn(root[0]) ?? ''
  };
}
