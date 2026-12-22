import { beforeEach, describe, expect, it } from 'vitest';
import { backApp, goHome, navigateApp, openApp, os, registerModules } from './api';
import type { AppManifest, ModuleDef } from '@/contracts/module';

const app = (id: string, home?: string): AppManifest =>
  ({ id, name: id, brand: id, home, component: () => null }) as unknown as AppManifest;

const front = (): string => {
  const { front: id, tasks } = os.get();
  return id ? `${id}${tasks.find(({ appId }) => appId === id)?.stack.at(-1)}` : 'launcher';
};

describe('where Back leads', () => {
  beforeEach(() => {
    registerModules([{ id: 'test', apps: [app('gmail'), app('x', '/home'), app('chrome')] } as ModuleDef]);
    os.set((s) => {
      s.installed = ['gmail', 'x', 'chrome'];
      s.tasks = [];
      s.front = null;
    });
  });

  it('leads from what a notification points to into the app, and only then out of it', () => {
    openApp('x');
    openApp('gmail', '/thread/1', 'notification');
    expect(front()).toBe('gmail/thread/1');
    backApp('gmail');
    expect(front()).toBe('gmail/');
    backApp('gmail');
    expect(front()).toBe('launcher');
  });

  it('leads back to the app with the link, whether the other one was open or not', () => {
    openApp('gmail');
    navigateApp('gmail', '/thread/1');
    openApp('x', '/anthropicai');
    navigateApp('x', '/anthropicai/status/1');
    backApp('x');
    expect(front()).toBe('x/anthropicai');
    backApp('x');
    expect(front()).toBe('gmail/thread/1');

    goHome();
    openApp('x');
    navigateApp('x', '/explore');
    goHome();
    openApp('gmail');
    openApp('x', '/openai');
    backApp('x');
    expect(front()).toBe('gmail/thread/1');
    // What was open there before is still open.
    openApp('x');
    expect(front()).toBe('x/explore');
  });

  it('forgets the link when the app is opened from the launcher', () => {
    openApp('gmail');
    openApp('x', '/anthropicai');
    goHome();
    openApp('x');
    backApp('x');
    expect(front()).toBe('launcher');
  });

  it('returns from Chrome to the app the link was in', () => {
    openApp('gmail');
    openApp('chrome', undefined, 'link');
    backApp('chrome');
    expect(front()).toBe('gmail/');
  });
});
