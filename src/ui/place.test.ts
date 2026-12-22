import { describe, expect, it } from 'vitest';
import { placePopover } from './place';

const frame = { width: 400, height: 800 };
const panel = { width: 200, height: 300 };
const base = { panel, frame, side: 'bottom', align: 'start', gap: 4 } as const;

describe('placePopover', () => {
  it('hangs below its anchor', () =>
    expect(placePopover({ ...base, anchor: { left: 20, top: 100, width: 40, height: 20 } })).toMatchObject({
      left: 20,
      top: 124,
      side: 'bottom'
    }));
  it('flips up near the bottom edge', () =>
    expect(placePopover({ ...base, anchor: { left: 20, top: 700, width: 40, height: 20 } })).toMatchObject({
      top: 396,
      side: 'top'
    }));
  it('shifts back inside sideways', () =>
    expect(placePopover({ ...base, anchor: { left: 370, top: 100, width: 20, height: 20 } }).left).toBe(192));
  it('aligns to the end', () =>
    expect(
      placePopover({ ...base, align: 'end', anchor: { left: 300, top: 100, width: 40, height: 20 } }).left
    ).toBe(140));
  it('scrolls when it fits nowhere', () => {
    const { maxHeight, top } = placePopover({
      ...base,
      panel: { width: 200, height: 2000 },
      anchor: { left: 0, top: 500, width: 10, height: 20 }
    });
    expect([maxHeight, top]).toEqual([488, 8]);
  });
  it('drops below when neither side has room', () =>
    expect(
      placePopover({ ...base, side: 'right', anchor: { left: 150, top: 100, width: 100, height: 20 } }).side
    ).toBe('bottom'));
});
