import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Dialog } from '@/ui/dialog';
import { closeSheet, openSheet, osUi } from './api';
import { SystemOverlays } from './overlays';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
window.matchMedia ??= () => ({ matches: true }) as MediaQueryList;

const host = document.body.appendChild(document.createElement('div'));
const root = createRoot(host);
afterEach(() => act(() => root.render(null)));

describe('system sheets', () => {
  it('show dialogs opened from inside them, above the sheet', async () => {
    act(() => root.render(<SystemOverlays />));
    await act(async () => {
      void openSheet(() => (
        <Dialog open onClose={() => undefined} label='Remove card?'>
          Really?
        </Dialog>
      ));
    });
    const dialog = host.querySelector('[aria-label="Remove card?"]');
    expect(dialog?.textContent).toBe('Really?');
    expect(dialog?.closest('[data-overlay-root]')).toBeTruthy();
    await act(async () => closeSheet(osUi.get().sheets[0].id));
    expect(host.querySelector('[role=dialog]')).toBeNull();
  });
});
