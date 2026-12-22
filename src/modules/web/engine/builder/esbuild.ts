import { BuildError } from './source';

/** The part of esbuild's API the bundler uses. */
export interface EsbuildMessage {
  text: string;
  location: { file: string; line: number; column: number; lineText: string } | null;
}
export interface EsbuildPlugin {
  name: string;
  setup(build: {
    onResolve(
      options: { filter: RegExp; namespace?: string },
      callback: (args: ResolveArgs) => ResolveResult | undefined | Promise<ResolveResult | undefined>
    ): void;
    onLoad(
      options: { filter: RegExp; namespace?: string },
      callback: (args: {
        path: string;
        namespace: string;
        suffix: string;
      }) => LoadResult | Promise<LoadResult>
    ): void;
  }): void;
}
export interface ResolveArgs {
  path: string;
  importer: string;
  namespace: string;
  kind: string;
}
export interface ResolveResult {
  path?: string;
  namespace?: string;
  external?: boolean;
  suffix?: string;
  sideEffects?: boolean;
  errors?: { text: string }[];
}
export interface LoadResult {
  contents?: string | Uint8Array;
  loader?: string;
  errors?: { text: string; location?: Partial<NonNullable<EsbuildMessage['location']>> }[];
}
export interface EsbuildResult {
  outputFiles: { path: string; contents: Uint8Array; text: string }[];
  warnings: EsbuildMessage[];
  metafile?: { inputs: Record<string, { bytes: number }> };
}
export interface Esbuild {
  build(options: Record<string, unknown> & { plugins: EsbuildPlugin[] }): Promise<EsbuildResult>;
}

const VERSION = '0.25.10';
const CDNS = [
  `https://cdn.jsdelivr.net/npm/esbuild-wasm@${VERSION}`,
  `https://unpkg.com/esbuild-wasm@${VERSION}`
];

let loading: Promise<Esbuild> | undefined;

/** Downloads the compiler on first use (about 3 MB, cached by the browser afterwards). */
export function esbuild(): Promise<Esbuild> {
  loading ??= (async () => {
    for (const cdn of CDNS)
      try {
        const api = (await import(
          /* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ `${cdn}/esm/browser.min.js`
        )) as Esbuild & { initialize(options: { wasmModule: WebAssembly.Module }): Promise<void> };
        // A transfer that hangs must not hold up the build for good.
        const file = await fetch(`${cdn}/esbuild.wasm`, { signal: AbortSignal.timeout(60_000) });
        if (!file.ok) throw new Error(String(file.status));
        await api.initialize({ wasmModule: await WebAssembly.compile(await file.arrayBuffer()) });
        return api;
      } catch (error) {
        console.warn(`[web] esbuild from ${cdn}`, error);
      }
    throw new BuildError('The build container could not download its compiler', [
      'npm error code ENOTFOUND',
      `npm error network request to https://registry.npmjs.org/esbuild-wasm failed`,
      'npm error network This is a problem related to network connectivity.'
    ]);
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}

/** Tests bring their own. */
export function setEsbuild(api: Esbuild | undefined): void {
  loading = api && Promise.resolve(api);
}
