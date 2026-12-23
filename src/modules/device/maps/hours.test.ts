import { describe, expect, it } from 'vitest';
import { openAt, parseHours, weekLines } from './hours';

describe('opening hours from the map', () => {
  it('reads the usual ways to write them', () => {
    const week = parseHours('Mo-Fr 08:00-18:30; Sa 09:00-14:00; Su,PH off')!;
    expect(openAt(week, 1, 9 * 60)).toEqual({ open: true, then: 'Closes 6:30 PM' });
    expect(openAt(week, 6, 15 * 60)).toEqual({ open: false, then: 'Opens 8 AM Mon' });
    expect(openAt(week, 2, 60)).toEqual({ open: false, then: 'Opens 8 AM' });
    expect(weekLines(week, 6).slice(0, 2)).toEqual([
      ['Saturday', '9 AM–2 PM'],
      ['Sunday', 'Closed']
    ]);
  });

  it('knows a bar that closes after midnight, and a place that never closes', () => {
    const bar = parseHours('Mo-Th 17:00-23:00, Fr-Sa 17:00-02:00')!;
    expect(openAt(bar, 0, 60)).toEqual({ open: true, then: 'Closes 2 AM' });
    expect(openAt(bar, 0, 180)).toEqual({ open: false, then: 'Opens 5 PM Mon' });
    expect(openAt(parseHours('24/7')!, 3, 200)).toEqual({ open: true, then: 'Open 24 hours' });
    expect(openAt(parseHours('11:00-15:00,18:00-22:00')!, 3, 16 * 60).then).toBe('Opens 6 PM');
  });

  it('says nothing about what it does not understand', () => {
    expect(parseHours('sunrise-sunset')).toBeNull();
    expect(parseHours('Apr-Oct 10:00-18:00')).toBeNull();
    expect(parseHours('Mo-Fr 08:00+')).toBeNull();
  });
});
