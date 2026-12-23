import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIRECT } from './services';

/** Everything in the client's half of the mirror and what the world asks for by itself, without the server in between. */
const asksItself = [
  ...readdirSync(join(process.cwd(), 'src/mirror'))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => join('src/mirror', name)),
  'src/world/governments/live.ts',
  'src/modules/web/engine/domains.ts',
  'src/modules/web/engine/builder/packages.ts',
  'src/modules/web/engine/builder/esbuild.ts'
];

describe('the page that says who sees something', () => {
  it('names every host the browser asks directly', () => {
    const named = DIRECT.map(({ hosts }) => hosts).join(' ');
    const asked = asksItself
      .flatMap((file) => [
        ...readFileSync(join(process.cwd(), file), 'utf8').matchAll(
          /https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/g
        )
      ])
      .map(([, host]) => host)
      // Only stands in what npm would have said; the packages come from jsDelivr and esm.sh.
      .filter((host) => host !== 'registry.npmjs.org');
    expect(asked).toContain('api.stackexchange.com');
    expect([...new Set(asked)].filter((host) => !named.includes(host))).toEqual([]);
  });
});
