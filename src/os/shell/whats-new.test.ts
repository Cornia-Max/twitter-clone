// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { getApp, registerModules } from '@/os/api';
import { WHATS_NEW } from './whats-new';
import type { ModuleDef } from '@/contracts/module';

const sources = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.tsx?$/.test(path) && !path.includes('.test.'))
    .map((path) => join(folder, path));

/** Every part of the world, by the list the phone itself goes by. `require` does not know them in a test. */
const parts = (): Promise<ModuleDef[]> =>
  Promise.all(
    [...readFileSync('src/modules/all.ts', 'utf8').matchAll(/require\('\.\/([^']+)'\)/g)].map(
      async ([, path = '']) =>
        (
          (await import(/* @vite-ignore */ join(process.cwd(), 'src/modules', path))) as {
            default: ModuleDef;
          }
        ).default
    )
  );

it('opens only apps that exist, here and behind every button', async () => {
  registerModules(await parts());
  const missing: string[] = [];
  const check = (id: string, where: string): void => {
    if (!getApp(id)) missing.push(`${id} in ${where}`);
  };
  for (const { id, app, open } of WHATS_NEW) {
    if (app) check(app, id);
    if ('app' in open) check(open.app, id);
  }
  for (const path of sources('src'))
    for (const [, id = ''] of readFileSync(path, 'utf8').matchAll(
      /\b(?:openApp\(\s*|appId: |app: (?='[^']+', path))'([^']+)'/g
    ))
      check(id, path);
  expect(missing).toEqual([]);
}, 120_000);

it('has the newest on top and no entry twice', () => {
  const times = WHATS_NEW.map(({ at }) => Date.parse(at));
  expect(times).toEqual(times.toSorted((a, b) => b - a));
  expect(new Set(WHATS_NEW.map(({ id }) => id)).size).toBe(WHATS_NEW.length);
});
