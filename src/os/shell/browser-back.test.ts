import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api';
import { startBrowserBack } from './browser-back';

vi.mock('next/router', () => ({ default: { beforePopState: vi.fn() } }));

const settled = (): Promise<unknown> => new Promise((done) => setTimeout(done, 30));
const back = async (): Promise<void> => {
  history.back();
  await settled();
};

describe('the back gesture of the real phone', () => {
  let stop: () => void;
  const systemBack = vi.spyOn(api, 'systemBack').mockImplementation(() => undefined);
  beforeEach(() => {
    history.pushState(null, '');
    systemBack.mockClear();
    stop = startBrowserBack();
  });
  afterEach(() => stop());

  it('goes back in the phone, again and again without a tap in between', async () => {
    document.body.click();
    for (let i = 0; i < 6; i++) await back();
    expect(systemBack).toHaveBeenCalledTimes(6);
    // There are still entries of ours below: the next one does not leave the page either.
    expect(Object.values(history.state)).toEqual([10]);
  });

  it('works before the first tap and never runs dry', async () => {
    await back();
    await back();
    await back();
    expect(systemBack).toHaveBeenCalledTimes(3);
  });

  it('does nothing when the browser goes forward again', async () => {
    document.body.click();
    await back();
    history.forward();
    await settled();
    expect(systemBack).toHaveBeenCalledTimes(1);
  });

  it('fills up what was used at the next tap, and adds nothing more', async () => {
    document.body.click();
    await back();
    await back();
    document.body.click();
    const { length } = history;
    document.body.click();
    expect(history.length).toBe(length);
    expect(Object.values(history.state)).toEqual([16]);
  });
});
