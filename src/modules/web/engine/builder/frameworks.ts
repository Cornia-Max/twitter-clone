import { BuildError } from './source';
import type { PackageJson, SourceTree } from './source';

export interface Framework {
  id: string;
  /** Vercel's name for the preset. */
  name: string;
  build?: string;
  output: string;
}

const PRESETS: (Framework & { dependency?: RegExp; config?: RegExp })[] = [
  { id: 'nextjs', name: 'Next.js', build: 'next build', output: '.next', dependency: /^next$/ },
  { id: 'astro', name: 'Astro', build: 'astro build', output: 'dist', dependency: /^astro$/ },
  {
    id: 'sveltekit',
    name: 'SvelteKit',
    build: 'vite build',
    output: '.svelte-kit',
    dependency: /^@sveltejs\/kit$/
  },
  { id: 'nuxtjs', name: 'Nuxt', build: 'nuxt build', output: '.output', dependency: /^nuxt$/ },
  {
    id: 'remix',
    name: 'React Router',
    build: 'react-router build',
    output: 'build',
    dependency: /^@(remix-run|react-router)\/dev$/
  },
  { id: 'gatsby', name: 'Gatsby.js', build: 'gatsby build', output: 'public', dependency: /^gatsby$/ },
  { id: 'angular', name: 'Angular', build: 'ng build', output: 'dist', dependency: /^@angular\/cli$/ },
  {
    id: 'create-react-app',
    name: 'Create React App',
    build: 'react-scripts build',
    output: 'build',
    dependency: /^react-scripts$/
  },
  {
    id: 'vite',
    name: 'Vite',
    build: 'vite build',
    output: 'dist',
    dependency: /^vite$/,
    config: /^\/vite\.config\.[cm]?[jt]s$/
  }
];
const OTHER: Framework = { id: 'other', name: 'Other', output: 'public' };

/** What "Framework Preset" shows. `wanted` is the player's own choice, by id or name. */
export function detectFramework(tree: SourceTree, wanted?: string): Framework {
  if (wanted && !/^(auto|other)$/i.test(wanted)) {
    const chosen = PRESETS.find(({ id, name }) => [id, name.toLowerCase()].includes(wanted.toLowerCase()));
    if (chosen) return chosen;
  }
  const pkg = tryPackage(tree);
  const names = Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies });
  return (
    PRESETS.find(({ dependency }) => names.some((name) => dependency?.test(name))) ??
    PRESETS.find(({ config }) => config && tree.paths().some((path) => config.test(path))) ??
    OTHER
  );
}

const tryPackage = (tree: SourceTree): PackageJson | null => {
  try {
    return readPackage(tree);
  } catch {
    return null;
  }
};

export function readJson<T>(tree: SourceTree, path: string): T | null {
  const text = tree.text(path);
  if (text === undefined) return null;
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BuildError(`Couldn't parse JSON file ${path.slice(1)}`, [
      `Error: Couldn't parse JSON file /vercel/path0${path}.`,
      message
    ]);
  }
}
export const readPackage = (tree: SourceTree): PackageJson | null =>
  readJson<PackageJson>(tree, '/package.json');
