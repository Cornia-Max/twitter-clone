import { describe, expect, it } from 'vitest';
import { nameTime } from '../photos/library';
import { fileName, frameBox, megapixels, Stack, troubleOf } from './shot';

describe('camera', () => {
  it('cuts what the viewfinder shows out of the frame', () => {
    expect(frameBox(1920, 1080, 3 / 4, 1)).toEqual({ x: 555, y: 0, width: 810, height: 1080 });
    expect(frameBox(1920, 1080, 4 / 3, 2)).toEqual({ x: 600, y: 270, width: 720, height: 540 });
    expect(frameBox(720, 1280, 1, 1)).toEqual({ x: 0, y: 280, width: 720, height: 720 });
    const { x, y, width, height } = frameBox(640, 480, 9 / 16, 0.5);
    expect(x >= 0 && y >= 0 && x + width <= 640 && y + height <= 480).toBe(true);
  });
  it('names files so that Photos finds their time again', () => {
    const at = new Date(2026, 11, 22, 9, 30, 5, 42).getTime();
    expect(fileName(at, 'jpg')).toBe('PXL_20261222_093005042.jpg');
    expect(fileName(at, 'jpg', '.NIGHT')).toBe('PXL_20261222_093005042.NIGHT.jpg');
    expect(nameTime(fileName(at, 'mp4'))).toBe(at - 42);
  });
  it('counts megapixels', () => {
    expect(megapixels({ width: 4080, height: 3072 })).toBe('13 MP');
    expect(megapixels({ width: 810, height: 1080 })).toBe('0.9 MP');
  });
  it('averages frames and lifts only dark pictures', () => {
    const stack = new Stack(8);
    stack.add([10, 20, 30, 255, 0, 0, 0, 255]);
    stack.add([30, 40, 50, 255, 0, 0, 0, 255]);
    const out = new Uint8ClampedArray(8);
    stack.result(out);
    expect([...out]).toEqual([20, 30, 40, 255, 0, 0, 0, 255]);
    expect(stack.gain()).toBe(4);
    stack.result(out, 4);
    expect(out[0]).toBeGreaterThan(20);
    expect(out[1]).toBeGreaterThan(out[0]);
    const bright = new Stack(4);
    bright.add([240, 240, 240, 255]);
    expect(bright.gain()).toBe(1);
  });
  it('tells a refusal from a missing camera', () => {
    expect(troubleOf(new DOMException('', 'NotAllowedError'))).toBe('refused');
    expect(troubleOf(new DOMException('', 'NotFoundError'))).toBe('missing');
    expect(troubleOf(new DOMException('', 'NotReadableError'))).toBe('busy');
    expect(troubleOf(new Error('no'))).toBe('unsupported');
  });
});
