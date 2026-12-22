import { beforeAll, describe, expect, it, vi } from 'vitest';
import { STATIC_SITE, VITE_SITE } from '../samples';
import { apiFunctions, envFile, runBuild } from './build';
import { setEsbuild } from './esbuild';
import { fakeEsbuild } from './fake-esbuild';
import { detectFramework } from './frameworks';
import { BuildLog, MANIFEST } from './output';
import { SourceTree } from './source';
import type { BuildOutput, Manifest } from './output';

vi.mock('./packages', async (original) => ({
  ...(await original<object>()),
  install: (pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }) =>
    Promise.resolve(
      new Map(
        Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).map(([name, range]) => [
          name,
          range.replace(/^\D+/, '')
        ])
      )
    )
}));

beforeAll(() => setEsbuild(fakeEsbuild));

async function build(
  files: Record<string, string>
): Promise<{ output: BuildOutput; manifest: Manifest; log: string }> {
  const log = new BuildLog();
  const output = await runBuild({ tree: SourceTree.from(files), env: {}, seed: 'test' } as never, log);
  return { output, manifest: output.manifest, log: log.text };
}
const plain = (files: Record<string, string>): Record<string, string> => {
  const { '/src/index.css': _css, ...rest } = files;
  return { ...rest, '/src/index.css': 'body { margin: 0 }' };
};

describe('build', () => {
  it('publishes plain HTML as it is and compiles functions apart', async () => {
    const { output, manifest } = await build(STATIC_SITE);
    expect([...output.files.keys()].filter((p) => !p.startsWith('/.vercel/')).sort()).toEqual([
      '/css/site.css',
      '/img/courtyard.svg',
      '/index.html',
      '/js/order.js',
      '/menu.html'
    ]);
    expect(manifest.functions.map(({ route }) => route)).toEqual(['/api/order']);
    expect(output.files.has(MANIFEST)).toBe(true);
  });

  it('bundles a small React app through aliases, extensions and packages', async () => {
    const { output, manifest, log } = await build(plain(VITE_SITE));
    expect(manifest.framework).toBe('Vite');
    const html = String(output.files.get('/index.html'));
    expect(html).toMatch(/<script type="module" crossorigin src="\/assets\/[^"]+\.js">/);
    expect(html).not.toContain('/src/main.tsx');
    expect(output.files.has('/icon.svg')).toBe(true);
    expect(log).toContain('tsc -b && vite build');
    expect(log).toMatch(/dist\/index\.html\s+[\d.]+ kB/);
  });

  it('explains an import that does not exist', async () => {
    const files = plain(VITE_SITE);
    files['/src/main.tsx'] = files['/src/main.tsx'].replace('@/pages/home', '@/pages/hme');
    await expect(build(files)).rejects.toThrow(/Could not resolve "@\/pages\/hme" from "src\/main.tsx"/);
  });

  it('explains a package missing from package.json', async () => {
    const files = plain(VITE_SITE);
    files['/src/main.tsx'] = `import x from 'left-pad';\n${files['/src/main.tsx']}`;
    await expect(build(files)).rejects.toThrow(/"left-pad" is imported but not in package.json/);
  });

  it('refuses frameworks it cannot run instead of pretending', async () => {
    const pkg = JSON.stringify({ scripts: { build: 'astro build' }, dependencies: { astro: '^5.0.0' } });
    await expect(
      build({ '/package.json': pkg, '/src/pages/index.astro': '---\n---\n<h1>x</h1>' })
    ).rejects.toThrow();
    await expect(build({})).rejects.toThrow(/no files/);
  });

  it('detects frameworks from dependencies', () => {
    const detect = (deps: Record<string, string>): string =>
      detectFramework(SourceTree.from({ '/package.json': JSON.stringify({ dependencies: deps }) })).name;
    expect(detect({ next: '15.0.0', react: '19.0.0' })).toBe('Next.js');
    expect(detect({ vite: '^7' })).toBe('Vite');
    expect(detect({ astro: '^5' })).toBe('Astro');
    expect(detectFramework(SourceTree.from(STATIC_SITE)).name).toBe('Other');
  });

  it('finds functions but not their helpers', () => {
    expect(Object.keys(apiFunctions(SourceTree.from(VITE_SITE)))).toEqual(['/api/reminders']);
  });

  it('reads .env files', () => {
    expect(envFile('# x\nA=1\nexport B="two words"\nC=\'3\'')).toEqual({ A: '1', B: 'two words', C: '3' });
  });
});
