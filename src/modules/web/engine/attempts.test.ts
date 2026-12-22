import { beforeEach, expect, it } from 'vitest';
import { isStuck, noted } from './attempts';

const never = (): Promise<void> => new Promise(() => undefined);
beforeEach(() => localStorage.clear());

it('gives up on a page that twice took the app down with it', async () => {
  void noted('d1', never);
  expect(localStorage).toHaveLength(1);
  expect(isStuck('d1')).toBe(false);
  void noted('d1', never);
  expect(isStuck('d1')).toBe(true);
  expect(isStuck('d2')).toBe(false);
});

it('forgets the attempt when the page is done, failed, or the app is left in the ordinary way', async () => {
  await noted('d1', () => Promise.resolve());
  await noted('d1', () => Promise.reject(new Error('x'))).catch(() => undefined);
  expect(localStorage).toHaveLength(0);
  void noted('d1', never);
  window.dispatchEvent(new Event('pagehide'));
  expect(localStorage).toHaveLength(0);
});
