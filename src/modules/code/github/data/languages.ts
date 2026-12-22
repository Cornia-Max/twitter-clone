import { extensionOf } from '@/ui/mime';

/** Language, colour and extensions as GitHub's linguist has them. */
const TABLE: [string, string, string][] = [
  ['Python', '#3572A5', 'py pyi'],
  ['Jupyter Notebook', '#DA5B0B', 'ipynb'],
  ['TypeScript', '#3178c6', 'ts tsx mts cts'],
  ['JavaScript', '#f1e05a', 'js jsx mjs cjs'],
  ['HTML', '#e34c26', 'html htm'],
  ['CSS', '#663399', 'css'],
  ['SCSS', '#c6538c', 'scss'],
  ['Vue', '#41b883', 'vue'],
  ['Svelte', '#ff3e00', 'svelte'],
  ['Shell', '#89e051', 'sh bash zsh'],
  ['C', '#555555', 'c h'],
  ['C++', '#f34b7d', 'cpp cc cxx hpp hh'],
  ['Cuda', '#3A4E3A', 'cu cuh'],
  ['C#', '#178600', 'cs'],
  ['Go', '#00ADD8', 'go'],
  ['Rust', '#dea584', 'rs'],
  ['Java', '#b07219', 'java'],
  ['Kotlin', '#A97BFF', 'kt kts'],
  ['Swift', '#F05138', 'swift'],
  ['Ruby', '#701516', 'rb'],
  ['PHP', '#4F5D95', 'php'],
  ['Lua', '#000080', 'lua'],
  ['Zig', '#ec915c', 'zig'],
  ['Julia', '#a270ba', 'jl'],
  ['R', '#198CE7', 'r'],
  ['Perl', '#0298c3', 'pl pm'],
  ['Haskell', '#5e5086', 'hs'],
  ['Scala', '#c22d40', 'scala'],
  ['Dart', '#00B4AB', 'dart'],
  ['Elixir', '#6e4a7e', 'ex exs'],
  ['Metal', '#8f14e9', 'metal'],
  ['Assembly', '#6E4C13', 'asm s'],
  ['Objective-C', '#438eff', 'm mm'],
  ['PowerShell', '#012456', 'ps1'],
  ['Nix', '#7e7eff', 'nix'],
  ['HCL', '#844FBA', 'tf hcl'],
  ['MDX', '#fcb32c', 'mdx'],
  ['Batchfile', '#C1F12E', 'bat cmd']
];
const BY_EXTENSION = new Map(TABLE.flatMap(([name, , list]) => list.split(' ').map((ext) => [ext, name])));
const COLORS: Record<string, string> = {
  ...Object.fromEntries(TABLE.map(([name, color]) => [name, color])),
  Dockerfile: '#384d54',
  Makefile: '#427819',
  CMake: '#DA3434'
};

export const languageColor = (name: string): string => COLORS[name] ?? '#8b949e';
export function codeLanguageOf(path: string): string | null {
  const file = path.slice(path.lastIndexOf('/') + 1);
  if (/^Dockerfile/i.test(file)) return 'Dockerfile';
  if (/^(GNU)?makefile$/i.test(file)) return 'Makefile';
  if (/^CMakeLists\.txt$/i.test(file)) return 'CMake';
  return BY_EXTENSION.get(extensionOf(path)) ?? null;
}

const VENDORED = /(^|\/)(node_modules|vendor|third_party|dist|\.github|docs?)\/|\.min\.(js|css)$/;

/** Share of each language by bytes, largest first, as the bar on a repository's page. */
export function languageShares(files: { path: string; size: number }[]): { name: string; share: number }[] {
  const sizes = new Map<string, number>();
  for (const { path, size } of files) {
    const name = VENDORED.test(path) ? null : codeLanguageOf(path);
    if (name) sizes.set(name, (sizes.get(name) ?? 0) + size);
  }
  return sharesOf(Object.fromEntries(sizes));
}
export function sharesOf(sizes: Record<string, number>): { name: string; share: number }[] {
  const total = Object.values(sizes).reduce((sum, size) => sum + size, 0);
  if (!total) return [];
  return Object.entries(sizes)
    .map(([name, size]) => ({ name, share: size / total }))
    .sort((a, b) => b.share - a.share);
}
