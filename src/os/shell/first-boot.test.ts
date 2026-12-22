import { beforeEach, expect, it } from 'vitest';
import { completeInstall, openApp, os, registerModules, uninstallApp } from '../api';
import { prepareHome } from './first-boot';
import type { AppManifest } from '@/contracts/module';

const app = (id: string, extra: Partial<AppManifest> = {}): AppManifest => ({
  id,
  name: id,
  brand: id,
  component: () => null,
  preinstalled: true,
  ...extra
});
const boot = (...apps: AppManifest[]): void => {
  registerModules([{ id: 'test', apps }]);
  prepareHome();
};
const placed = (): string[] => [...os.get().dock, ...os.get().pages.flat()].filter(Boolean);

beforeEach(() => os.reset());

it('installs what is preinstalled, pins the dock and hides hidden apps', () => {
  boot(
    app('files'),
    app('x'),
    app('play', { dock: true }),
    app('helper', { hidden: true }),
    app('shop', { preinstalled: false })
  );
  expect(os.get().dock).toEqual(['play']);
  expect(os.get().pages[0].filter(Boolean)).toEqual(['x', 'files']);
  expect(os.get().installed).not.toContain('shop');
  expect(os.get().installed).toContain('helper');
});

it("keeps the player's choices when an update brings new apps", () => {
  boot(app('x'), app('files'));
  uninstallApp('files');
  boot(app('x'), app('files'), app('notes'));
  expect(os.get().installed).toEqual(['x', 'notes']);
  expect(placed().sort()).toEqual(['notes', 'x']);
});

it('forgets apps that no longer exist, also when one of them was in front', () => {
  boot(app('x'), app('old'));
  openApp('old');
  boot(app('x'));
  expect(os.get().front).toBeNull();
  expect(os.get().tasks).toEqual([]);
  expect(placed()).toEqual(['x']);
});

it('puts a newly installed app on the next page', () => {
  boot(app('x'), app('shop', { preinstalled: false }));
  completeInstall('shop');
  expect(os.get().pages[1]).toEqual(['shop']);
});
