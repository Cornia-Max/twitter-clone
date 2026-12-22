import { describe, expect, it } from 'vitest';
import { fitPhone, fitWide, isHandheld } from './fit';

describe('fitPhone', () => {
  it('is a full-size Pixel on a large screen', () => {
    expect(fitPhone({ width: 1000, height: 1100 })).toEqual({ width: 412, height: 925, scale: 1 });
  });

  it('gets narrower, then stubbier, before anything is scaled', () => {
    const laptop = fitPhone({ width: 1000, height: 870 });
    expect(laptop.scale).toBe(1);
    expect(laptop.width).toBeLessThan(412);
    expect(laptop.height).toBe(870);

    const small = fitPhone({ width: 1000, height: 760 });
    expect(small).toEqual({ width: 376, height: 760, scale: 1 });
  });

  it('scales only when the window is really short, and always fits', () => {
    for (const height of [300, 480, 600, 700]) {
      const fit = fitPhone({ width: 700, height });
      expect(fit.scale).toBeLessThan(1);
      expect(fit.height * fit.scale).toBeLessThanOrEqual(height);
    }
  });
});

describe('fitWide', () => {
  it('fills a laptop without scaling and never exceeds the room', () => {
    const fit = fitWide({ width: 1180, height: 760 });
    expect(fit).toEqual({ width: 1180, height: 760, scale: 1 });
    const tight = fitWide({ width: 620, height: 900 });
    expect(tight.width * tight.scale).toBeLessThanOrEqual(620);
  });
});

it('tells real phones from small windows', () => {
  expect(isHandheld(412, 915, true)).toBe(true);
  expect(isHandheld(915, 412, true)).toBe(true);
  expect(isHandheld(915, 412, false)).toBe(false);
  expect(isHandheld(1280, 800, false)).toBe(false);
});
