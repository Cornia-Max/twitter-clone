import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { gradientAt } from './chrome-tone';

const box = { left: 0, top: 0, width: 400, height: 800 };

describe('the colour under the status bar', () => {
  beforeAll(() => {
    // jsdom has no canvas: enough of one for rgb().
    let last = '';
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: () => undefined,
      fillRect: () => undefined,
      set fillStyle(value: string) {
        last = value;
      },
      getImageData: () => ({ data: [...(last.match(/\d+/g) ?? []).slice(0, 3).map(Number), 255] })
    } as never);
  });
  afterAll(() => void vi.restoreAllMocks());

  const down = 'linear-gradient(rgb(0, 0, 200) 0%, rgb(100, 0, 0) 100%)';
  it('follows a gradient from the top to the bottom', () => {
    expect(gradientAt(down, box, 3, 0)?.map(Math.round)).toEqual([0, 0, 200, 1]);
    expect(gradientAt(down, box, 3, 800)?.map(Math.round)).toEqual([100, 0, 0, 1]);
    expect(gradientAt(down, box, 3, 400)?.map(Math.round)).toEqual([50, 0, 100, 1]);
  });

  it('knows directions, a colour space and stops without a place', () => {
    const across = 'linear-gradient(90deg, rgb(0, 0, 0), rgb(50, 50, 50), rgb(200, 200, 200))';
    expect(gradientAt(across, box, 200, 10)?.map(Math.round)).toEqual([50, 50, 50, 1]);
    const named = 'linear-gradient(to right in oklab, rgb(0, 0, 0) 0%, rgb(200, 0, 0) 100%)';
    expect(gradientAt(named, box, 100, 10)?.map(Math.round)).toEqual([50, 0, 0, 1]);
  });

  it('leaves everything else alone', () => {
    expect(gradientAt('none', box, 0, 0)).toBeNull();
    expect(gradientAt('url("a.png")', box, 0, 0)).toBeNull();
  });
});
