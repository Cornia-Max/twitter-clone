import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { runtimeState } from '@/kernel/world';
import { World } from './world';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it.each([
  ['unreadable', 'Your world could not be read from this browser. Nothing was changed.', 'Try again'],
  ['elsewhere', 'This world is running in another tab. It can only run in one place at a time.', 'Use here'],
  [
    'unreachable',
    'The phone could not be loaded. Check your internet connection. Your world is safe in this browser.',
    'Try again'
  ]
] as const)('says why the world does not start and offers a way on: %s', async (phase, note, way) => {
  runtimeState.set((s) => void (s.phase = phase));
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => root.render(<World modules={[]} />));
  expect(host.textContent).toContain(note);
  expect(host.querySelector('button')?.textContent).toBe(way);
  act(() => root.unmount());
});
