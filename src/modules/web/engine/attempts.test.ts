import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetLooks, isStuck, noted } from './attempts';

const never = (): Promise<void> => new Promise(() => undefined);
beforeEach(() => {
  localStorage.clear();
  forgetLooks();
});
afterEach(() => void vi.useRealTimers());

/** The app goes away without a word while the page is open. */
const crash = (id: string): void => {
  void noted(id, never);
  forgetLooks();
};

it('gives up on a page that twice took the app down with it, and tries again later', () => {
  vi.useFakeTimers();
  crash('d1');
  expect(isStuck('d1')).toBe(false);
  crash('d1');
  expect(isStuck('d1')).toBe(true);
  expect(isStuck('d2')).toBe(false);
  vi.advanceTimersByTime(11 * 60_000);
  expect(isStuck('d1')).toBe(false);
  crash('d1');
  vi.advanceTimersByTime(11 * 60_000);
  expect(isStuck('d1')).toBe(true);
});

it('counts one close once, however many looks were open, and copes with notes of before', async () => {
  void noted('d1', never);
  void noted('d1', never);
  await noted('d1', () => Promise.resolve());
  forgetLooks();
  expect(isStuck('d1')).toBe(false);
  localStorage.setItem('web.opening:d3', '2');
  expect(isStuck('d3')).toBe(false);
});

it('forgets the attempt when the page is done, failed, or the app is left in the ordinary way', async () => {
  await noted('d1', () => Promise.resolve());
  await noted('d1', () => Promise.reject(new Error('x'))).catch(() => undefined);
  expect(localStorage).toHaveLength(0);
  void noted('d1', never);
  window.dispatchEvent(new Event('pagehide'));
  expect(localStorage).toHaveLength(0);
});
