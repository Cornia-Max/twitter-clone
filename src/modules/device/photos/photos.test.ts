import { describe, expect, it } from 'vitest';
import { exifDate, parseExifDate, readExif, writeExif } from './exif';
import { coverScale, cropTo, dragCrop, outputSize, turnRect, UNTOUCHED, WHOLE } from './geometry';
import { blur, develop, enhance, filterOf, FILTERS, luma, NEUTRAL, tone } from './pixels';
import { nameTime, searchPhotos } from './library';

const image = (...pixels: [number, number, number][]) => ({
  data: Uint8ClampedArray.from(pixels.flatMap(([r, g, b]) => [r, g, b, 255])),
  width: pixels.length,
  height: 1
});
const rgb = ({ data }: { data: Uint8ClampedArray }, i = 0) => [...data.slice(i * 4, i * 4 + 3)];

describe('colours', () => {
  it('leaves a picture alone when every slider is at zero', () => {
    const picture = image([12, 130, 250], [0, 0, 0], [255, 255, 255]);
    const before = [...picture.data];
    develop(picture, NEUTRAL);
    expect([...picture.data]).toEqual(before);
    for (let i = 0; i <= 10; i++) expect(tone(i / 10, NEUTRAL)).toBeCloseTo(i / 10, 6);
  });

  it('never swaps light and dark, whatever the sliders say', () => {
    const ends = [-100, 0, 100];
    for (const brightness of ends)
      for (const contrast of ends)
        for (const shadows of ends)
          for (const highlights of ends)
            for (const black of ends) {
              const a = { ...NEUTRAL, brightness, contrast, shadows, highlights, black, white: -black };
              let last = -1;
              for (let i = 0; i <= 64; i++) {
                const v = tone(i / 64, a);
                expect(v).toBeGreaterThanOrEqual(last - 1e-9);
                expect(v).toBeLessThanOrEqual(1);
                last = v;
              }
            }
  });

  it('moves each slider the right way', () => {
    expect(tone(0.5, { ...NEUTRAL, brightness: 40 })).toBeGreaterThan(0.55);
    expect(tone(0.2, { ...NEUTRAL, contrast: 60 })).toBeLessThan(0.2);
    expect(tone(0.8, { ...NEUTRAL, contrast: 60 })).toBeGreaterThan(0.8);
    expect(tone(0.2, { ...NEUTRAL, shadows: 80 }) - 0.2).toBeGreaterThan(
      tone(0.8, { ...NEUTRAL, shadows: 80 }) - 0.8
    );
    const warm = image([128, 128, 128]);
    develop(warm, { ...NEUTRAL, warmth: 60 });
    expect(rgb(warm)[0]).toBeGreaterThan(rgb(warm)[2]);
  });

  it('takes the colour out at -100 and keeps the brightness', () => {
    const picture = image([200, 80, 40]);
    develop(picture, { ...NEUTRAL, saturation: -100 });
    const [r, g, b] = rgb(picture);
    expect([g, b]).toEqual([r, r]);
    expect(r).toBeCloseTo(luma(200, 80, 40), 0);
  });

  it('makes every black and white filter grey or evenly toned, and scales with its strength', () => {
    for (const filter of FILTERS.filter(({ mono, split }) => mono && !split)) {
      const picture = image([200, 80, 40]);
      develop(picture, NEUTRAL, filter);
      expect(new Set(rgb(picture)).size).toBe(1);
    }
    const none = image([200, 80, 40]);
    develop(none, NEUTRAL, filterOf('vivid'), 0);
    expect(rgb(none)).toEqual([200, 80, 40]);
  });

  it('darkens corners more than the middle', () => {
    const picture = { data: new Uint8ClampedArray(9 * 9 * 4).fill(200), width: 9, height: 9 };
    develop(picture, { ...NEUTRAL, vignette: 100 });
    expect(picture.data[40 * 4]).toBe(200);
    expect(picture.data[0]).toBeLessThan(60);
  });

  it('blurs without changing the mean of a flat plane', () => {
    expect([...blur(new Float32Array(20).fill(7), 5, 4, 2)].every((v) => Math.abs(v - 7) < 1e-4)).toBe(true);
  });

  it('lifts a dark picture and leaves a balanced one mostly alone', () => {
    const dark = enhance(image(...Array.from({ length: 50 }, (_, i): [number, number, number] => [i, i, i])));
    const even = enhance(
      image(...Array.from({ length: 256 }, (_, i): [number, number, number] => [i, i, i]))
    );
    expect(dark.brightness).toBeGreaterThan(20);
    expect(Math.abs(even.brightness)).toBeLessThan(6);
    expect(Math.abs(even.white)).toBeLessThan(5);
  });
});

describe('crop', () => {
  it('fits an aspect into the picture', () => {
    const square = cropTo(1, 4000, 3000);
    expect(square.w).toBeCloseTo(0.75);
    expect(outputSize(4000, 3000, { ...UNTOUCHED, crop: square })).toEqual({ width: 3000, height: 3000 });
    expect(cropTo(null, 10, 20)).toEqual(WHOLE);
  });

  it('keeps handles inside the picture and the crop from turning inside out', () => {
    expect(dragCrop(WHOLE, 'nw', -1, -1, null)).toEqual(WHOLE);
    const small = dragCrop(WHOLE, 'se', -5, -5, null);
    expect(small.w).toBeGreaterThan(0);
    expect(small.h).toBeGreaterThan(0);
    const moved = dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'move', 2, -2, null);
    expect(moved).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
  });

  it('holds the ratio from every corner', () => {
    const start = { x: 0.25, y: 0.25, w: 0.5, h: 0.25 };
    for (const handle of ['ne', 'nw', 'se', 'sw', 'n', 's', 'e', 'w'] as const)
      for (const by of [-0.4, -0.1, 0.1, 0.9]) {
        const rect = dragCrop(start, handle, by, by, 2);
        expect(rect.w / rect.h).toBeCloseTo(2);
        expect(rect.x).toBeGreaterThanOrEqual(-1e-9);
        expect(rect.y).toBeGreaterThanOrEqual(-1e-9);
        expect(rect.x + rect.w).toBeLessThanOrEqual(1 + 1e-9);
        expect(rect.y + rect.h).toBeLessThanOrEqual(1 + 1e-9);
      }
  });

  it('comes back after four quarter turns', () => {
    const start = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    let rect = start;
    for (let i = 0; i < 4; i++) rect = turnRect(rect);
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(rect[key]).toBeCloseTo(start[key]);
  });

  it('grows a straightened picture just enough to fill its frame', () => {
    expect(coverScale(100, 100, 0)).toBe(1);
    expect(coverScale(100, 100, 45)).toBeCloseTo(Math.SQRT2);
    expect(coverScale(400, 300, -10)).toBeCloseTo(coverScale(400, 300, 10));
  });
});

describe('EXIF', () => {
  // SOI, an APP0 of four bytes, start of scan, end.
  const jpeg = Uint8Array.from([
    0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xda, 0, 2, 9, 9, 9, 9, 0xff, 0xd9
  ]);
  const takenAt = new Date(2026, 11, 22, 9, 30, 5).getTime();

  it('writes what it can read back', () => {
    const out = readExif(
      writeExif(jpeg, { takenAt, lat: -33.8568, lon: 151.2153, make: 'Google', model: 'Pixel 9' })
    );
    expect(out).toMatchObject({ takenAt, make: 'Google', model: 'Pixel 9' });
    expect(out.lat).toBeCloseTo(-33.8568, 4);
    expect(out.lon).toBeCloseTo(151.2153, 4);
  });
  it('keeps the picture and replaces an older block', () => {
    const once = writeExif(jpeg, { takenAt });
    const twice = writeExif(once, { takenAt });
    expect([...twice]).toEqual([...once]);
    expect([...once.slice(-16)]).toEqual([...jpeg.slice(2)]);
    expect(readExif(jpeg)).toEqual({});
    expect(readExif(once.slice(0, 40))).toBeTypeOf('object');
  });
  it('reads dates as the camera wrote them', () => {
    expect(parseExifDate(exifDate(takenAt))).toBe(takenAt);
    expect(parseExifDate('0000:00:00 00:00:00')).toBeUndefined();
  });
});

describe('library', () => {
  it('knows when a camera file was taken from its name', () => {
    const at = new Date(2026, 11, 22, 9, 30, 5).getTime();
    expect(nameTime('PXL_20261222_093005123.jpg')).toBe(at);
    expect(nameTime('Screenshot_20261222-093005.png')).toBe(at);
    expect(nameTime('IMG-20261222-WA0001.jpg')).toBe(new Date(2026, 11, 22).getTime());
    expect(nameTime('holiday-20269999.jpg')).toBeUndefined();
  });
  it('finds photos by name, month, year, place and relative days', () => {
    const now = new Date(2026, 11, 22, 12).getTime();
    const photo = (path: string, at: number, place = '') => ({ path, at, place });
    const list = [
      photo('/DCIM/Camera/PXL_1.jpg', now - 3_600_000, 'San Francisco'),
      photo('/Download/chart.png', new Date(2026, 6, 3).getTime()),
      photo('/Pictures/old cat.jpg', new Date(2024, 6, 9).getTime())
    ];
    const find = (query: string) => searchPhotos(list, query, now).map(({ path }) => path);
    expect(find('today')).toEqual(['/DCIM/Camera/PXL_1.jpg']);
    expect(find('july')).toHaveLength(2);
    expect(find('july 2024')).toEqual(['/Pictures/old cat.jpg']);
    expect(find('cat')).toEqual(['/Pictures/old cat.jpg']);
    expect(find('san fran')).toHaveLength(1);
    expect(find('download')).toEqual(['/Download/chart.png']);
    expect(find('nothing here')).toEqual([]);
  });
});
