import { BuildError } from './source';
import type { PackageJson } from './source';

/** npm packages, fetched as ready-made modules from esm.sh so that nothing has to be installed in the browser. */

/** A registry that says nothing for this long is out of reach. */
const PATIENCE = 45_000;

const versions = new Map<string, Promise<string>>();

export function splitSpecifier(specifier: string): { name: string; subpath: string } {
  const parts = specifier.split('/');
  const count = specifier.startsWith('@') ? 2 : 1;
  return { name: parts.slice(0, count).join('/'), subpath: parts.slice(count).join('/') };
}

const isRange = (range: string): boolean =>
  /^[\^~<>=\dvx*]|^latest$|^next$|^\w+$/.test(range) && !/[:/]/.test(range);

/** The exact version npm would install for a range. */
export async function installedVersion(name: string, range = 'latest'): Promise<string> {
  const wanted = range.replace(/^npm:[^@]+@/, '') || 'latest';
  if (!isRange(wanted))
    throw new BuildError(`Unsupported version "${range}" for ${name}`, [
      `npm error code EUNSUPPORTEDPROTOCOL`,
      `npm error Unsupported URL Type "${range.split(':')[0]}:": ${name}@${range}`
    ]);
  const key = `${name}@${wanted}`;
  let version = versions.get(key);
  if (!version) {
    version = (async () => {
      const response = await fetch(
        `https://data.jsdelivr.com/v1/packages/npm/${name}/resolved?specifier=${encodeURIComponent(wanted)}`,
        { signal: AbortSignal.timeout(PATIENCE) }
      );
      const { version: found } = (await response.json().catch(() => ({}))) as { version?: string | null };
      if (response.status === 404)
        throw new BuildError(`Package "${name}" was not found in the npm registry`, [
          'npm error code E404',
          `npm error 404 Not Found - GET https://registry.npmjs.org/${name.replace('/', '%2f')} - Not found`,
          'npm error 404',
          `npm error 404  '${name}@${range}' is not in this registry.`,
          'npm error 404',
          'npm error 404 Note that you can also install from a',
          'npm error 404 tarball, folder, http url, or git url.'
        ]);
      if (!found)
        throw new BuildError(`No matching version for ${name}@${range}`, [
          'npm error code ETARGET',
          `npm error notarget No matching version found for ${name}@${range}.`,
          'npm error notarget In most cases you or one of your dependencies are requesting',
          "npm error notarget a package version that doesn't exist."
        ]);
      return found;
    })();
    versions.set(key, version);
    version.catch(() => versions.delete(key));
  }
  try {
    return await version;
  } catch (error) {
    if (error instanceof BuildError) throw error;
    throw offline(`https://registry.npmjs.org/${name}`);
  }
}

export const offline = (url: string): BuildError =>
  new BuildError('The npm registry could not be reached', [
    'npm error code ENOTFOUND',
    `npm error network request to ${url} failed`,
    'npm error network This is a problem related to network connectivity.'
  ]);

/** Exact versions of everything in package.json, resolved in parallel. */
export async function install(pkg: PackageJson): Promise<Map<string, string>> {
  const wanted = Object.entries({ ...pkg.devDependencies, ...pkg.dependencies });
  const runtime = wanted.filter(([name]) => name in (pkg.dependencies ?? {}) || !TOOLING.test(name));
  const pairs = await Promise.all(
    runtime.map(async ([name, range]) => [name, await installedVersion(name, range)] as const)
  );
  return new Map(pairs);
}

/** Build tools this build image brings itself; their exact version does not matter. */
export const TOOLING =
  /^(@types\/|@eslint|eslint|@typescript-eslint|prettier|typescript$|vite$|@vitejs\/|postcss|autoprefixer|globals$|tailwindcss$|@tailwindcss\/|vitest|jest|@testing-library|husky|lint-staged|react-scripts$|@babel\/|web-vitals|sharp$|next$|@next\/|@swc\/|lightningcss|esbuild$|turbo$|sass$)/;

/** Address of a package's module, with React shared by everyone who needs it. */
export function moduleUrl(
  specifier: string,
  installed: Map<string, string>,
  options: { server?: boolean } = {}
): string {
  const { name, subpath } = splitSpecifier(specifier);
  const version = installed.get(name);
  const deps = ['react', 'react-dom', 'preact']
    .filter((dep) => dep !== name && installed.has(dep) && !(name === 'react' && dep === 'react-dom'))
    .map((dep) => `${dep}@${installed.get(dep)}`);
  const query = [
    'target=es2022',
    ...(deps.length ? [`deps=${deps.join(',')}`] : []),
    ...(options.server ? ['conditions=worker,node'] : [])
  ].join('&');
  return `https://esm.sh/${name}${version ? `@${version}` : ''}${subpath ? `/${subpath}` : ''}?${query}`;
}

const modules = new Map<string, Promise<{ url: string; text: string; type: string }>>();

export function fetchModule(url: string): Promise<{ url: string; text: string; type: string }> {
  let found = modules.get(url);
  if (!found) {
    found = (async () => {
      const response = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) }).catch(() => {
        throw offline(url);
      });
      if (!response.ok) throw new Error(`${response.status} ${(await response.text()).slice(0, 200)}`);
      return {
        url: response.url || url,
        text: await response.text(),
        type: response.headers.get('content-type') ?? ''
      };
    })();
    modules.set(url, found);
    found.catch(() => modules.delete(url));
  }
  return found;
}
