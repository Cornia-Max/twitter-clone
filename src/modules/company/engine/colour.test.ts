import { expect, it } from 'vitest';
import { colourOf, contrast, groundFor, legible, textOn } from './colour';

const picture = (...parts: [number, number, number, number, number][]): Uint8ClampedArray =>
  new Uint8ClampedArray(
    parts.flatMap(([count, ...rgba]) => Array.from({ length: count }, () => rgba).flat())
  );

it('takes the colour of a logo from what stands out, not from its ground', () => {
  expect(colourOf(picture([900, 255, 255, 255, 255], [100, 200, 30, 40, 255]))).toBe('#c81e28');
  expect(colourOf(picture([900, 0, 0, 0, 0], [100, 14, 92, 99, 255]))).toBe('#0e5c63');
});
it('has ink for black and white logos', () => {
  expect(colourOf(picture([900, 255, 255, 255, 255], [100, 10, 10, 10, 255]))).toBe('#262b33');
});
it('keeps text readable on every company colour', () => {
  for (const name of ['Nova', 'Tidewell', 'Larkfield', 'A', 'Zebra Works', 'Übermorgen', '42']) {
    const ground = groundFor(name);
    expect(contrast(ground, textOn(ground))).toBeGreaterThan(4.5);
    expect(contrast(legible(ground, '#1a1d23'), '#1a1d23')).toBeGreaterThan(4.4);
  }
  expect(contrast(legible('#ffe600', '#ffffff'), '#ffffff')).toBeGreaterThan(4.4);
});
