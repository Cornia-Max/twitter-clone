import { beforeAll, describe, expect, it, vi } from 'vitest';
import { runBuild } from '../../../engine/builder/build';
import { setEsbuild } from '../../../engine/builder/esbuild';
import { fakeEsbuild } from '../../../engine/builder/fake-esbuild';
import { BuildLog } from '../../../engine/builder/output';
import { SourceTree } from '../../../engine/builder/source';
import { TEMPLATES } from '.';

vi.mock('../../../engine/builder/packages', async (original) => ({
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

/** The stand-in compiler of tests cannot load Tailwind from the network, and reads code examples in pages as code. */
const BROWSER_ONLY = ['saas-landing', 'documentation'];
const buildable = TEMPLATES.filter(({ id }) => !BROWSER_ONLY.includes(id));

describe('templates', () => {
  it.each(buildable.map((t) => [t.id, t] as const))(
    '%s builds as what its card promises',
    async (_, template) => {
      const { manifest, files } = await runBuild(
        { tree: SourceTree.from(template.files), env: {}, seed: 'test' } as never,
        new BuildLog()
      );
      if (template.framework !== 'Other') expect(manifest.framework).toBe(template.framework);
      expect(files.size).toBeGreaterThan(1);
    }
  );

  it.each(TEMPLATES.filter(({ id }) => id !== 'documentation').map((t) => [t.id, t] as const))(
    '%s asks for every variable its code reads',
    (_, template) => {
      const code = Object.values(template.files).join('\n');
      const read = new Set([...code.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map(([, name]) => name));
      read.delete('NODE_ENV');
      expect([...read].filter((name) => !template.env.some(({ key }) => key === name))).toEqual([]);
    }
  );
});
