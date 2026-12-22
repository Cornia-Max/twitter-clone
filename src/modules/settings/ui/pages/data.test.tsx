import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { runtimeState } from '@/kernel/world';
import { os } from '@/os/api';
import { OverlayHost } from '@/os/surface';
import { exportWorld } from '../../engine/backup';
import { DataPage } from './data';
import type { Root } from 'react-dom/client';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
window.matchMedia ??= () => ({ matches: true }) as MediaQueryList;

const host = document.body.appendChild(document.createElement('div'));
const reload = vi.fn();
let root: Root;
async function open(): Promise<void> {
  root = createRoot(host);
  await act(async () =>
    root.render(
      <OverlayHost>
        <DataPage />
      </OverlayHost>
    )
  );
}
const leave = (): void => act(() => root.unmount());
const button = (name: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll('button')].find(({ textContent }) => textContent?.startsWith(name));
const dialog = (): string | null | undefined => host.querySelector('[role=dialog]')?.textContent;
const until = (check: () => void): Promise<void> =>
  vi.waitFor(
    async () => {
      await act(async () => undefined);
      check();
    },
    { timeout: 5000 }
  );

let backup: Blob;
beforeEach(async () => {
  runtimeState.set((s) => void (s.phase = 'running'));
  os.set((s) => void (s.front = 'settings'));
  vi.stubGlobal('location', { ...location, reload });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await vfs.eraseAll();
  await vfs.write('phone', '/notes.txt', 'theirs');
  backup = await exportWorld('Alex');
  await open();
});
afterEach(() => {
  leave();
  reload.mockClear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function startImport(): Promise<void> {
  const input = host.querySelector('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [backup] });
  act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
  await until(() => expect(dialog()).toContain('Replace this world?'));
  act(() => button('Replace')?.click());
}
/** The disk is full as soon as `what` is to be written. */
function fillUpAt(what: RegExp): void {
  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (what.test(String(key))) throw new DOMException('Full.', 'QuotaExceededError');
    return put.call(this, value, key);
  });
}

it('says why an import failed, in a world that goes on', async () => {
  fillUpAt(/notes\.txt$/);
  await startImport();
  await until(() =>
    expect(host.querySelector('[role=alert]')?.textContent).toBe(
      'The backup was not imported. This browser does not have enough space for it. Your world is unchanged.'
    )
  );
  expect(runtimeState.get().phase).toBe('running');
  expect(dialog()).toBeUndefined();
  expect(button('Import world')?.disabled).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});

it('asks for a reload when the import had already stopped the world, for as long as it stands still', async () => {
  fillUpAt(/^world$/);
  await startImport();
  await until(() =>
    expect(dialog()).toBe(
      'Your world has stoppedThe backup was not imported. This browser does not have enough space for it. Your world is unchanged. Reload the page to go on.Reload'
    )
  );
  leave();
  await open();
  expect(dialog()).toBe(
    'Your world has stoppedThe backup was not imported. Your world is unchanged. Reload the page to go on.Reload'
  );
  expect(reload).not.toHaveBeenCalled();
  act(() => button('Reload')?.click());
  expect(reload).toHaveBeenCalledOnce();
});

it('starts a stopped world again by itself when the player is somewhere else', async () => {
  fillUpAt(/^world$/);
  await startImport();
  os.set((s) => void (s.front = 'x'));
  await until(() => expect(reload).toHaveBeenCalledOnce());
  expect(dialog()).toBeUndefined();
});

it('still shows a running import to a player who left and came back', async () => {
  let fail = (_: Error): void => undefined;
  vi.spyOn(vfs, 'prepare').mockReturnValue(new Promise((_, reject) => (fail = reject)));
  await startImport();
  leave();
  await open();
  expect(host.querySelector('[role=status]')?.textContent).toBe(
    'Restoring. Do not close this tab: 0 of 1 file'
  );
  expect(button('Import world')?.disabled).toBe(true);
  fail(new Error('Gone.'));
  await until(() => expect(button('Import world')?.disabled).toBe(false));
});

it('reloads into the imported world', async () => {
  await startImport();
  await until(() => expect(reload).toHaveBeenCalledOnce());
  expect(dialog()).toBeUndefined();
});
