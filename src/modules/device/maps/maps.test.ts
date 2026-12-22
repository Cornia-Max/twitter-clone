import { describe, expect, it } from 'vitest';
import { goPath, kindOf, normalPath, placeIn, placePath, viewIn } from './places';
import { lengthText, stepsOf, tripText, wayOf } from './routes';
import type { OsrmRoute } from './routes';

const place = {
  lat: 37.7955,
  lon: -122.3937,
  name: 'Ferry Building & Co',
  address: '1 Ferry Building',
  category: 'Shopping mall',
  icon: 'shop'
};
const step = (
  name: string,
  distance: number,
  type: string,
  modifier?: string,
  exit?: number
): NonNullable<NonNullable<OsrmRoute['legs']>[number]['steps']>[number] => ({
  name,
  distance,
  maneuver: { type, modifier, exit }
});

describe('maps', () => {
  it('carries a place through its link', () => {
    expect(placeIn(new URLSearchParams(placePath(place).split('?')[1]))).toEqual(place);
    expect(placeIn(new URLSearchParams(goPath(place).split('?')[1]))).toEqual(place);
    expect(placeIn(new URLSearchParams('lat=1.5&lon=2'))).toMatchObject({
      lat: 1.5,
      lon: 2,
      name: 'Dropped pin'
    });
    expect(placeIn(new URLSearchParams('ll=abc'))).toBeNull();
  });
  it('understands addresses of the real site', () => {
    expect(normalPath('/maps/search/blue+bottle/')).toBe('/search?q=blue%20bottle');
    expect(normalPath('/maps?q=Oslo')).toBe('/search?q=Oslo');
    expect(normalPath('/maps')).toBe('/');
    expect(normalPath('/place?ll=1,2')).toBe('/place?ll=1,2');
    expect(viewIn('/@37.77,-122.4,15z')).toEqual({ lat: 37.77, lon: -122.4, zoom: 15 });
    expect(viewIn('/')).toBeNull();
  });
  it('names what OpenStreetMap knows', () => {
    expect(kindOf('amenity', 'cafe')).toEqual({ category: 'Coffee shop', icon: 'coffee' });
    expect(kindOf('shop', 'hardware')).toEqual({ category: 'Hardware store', icon: 'shop' });
    expect(kindOf('building', 'yes').category).toBe('Building');
  });
  it('turns a route into directions', () => {
    const route: OsrmRoute = {
      distance: 5000,
      duration: 600,
      geometry: { coordinates: [[0, 0]] },
      legs: [
        {
          steps: [
            step('Main St', 200, 'depart'),
            step('Main St', 300, 'new name', 'straight'),
            step('Oak Ave', 4000, 'turn', 'left'),
            step('Pine Rd', 500, 'roundabout', 'right', 2),
            step('', 0, 'arrive')
          ]
        }
      ]
    };
    expect(stepsOf(route)).toEqual([
      { text: 'Start on Main St', icon: 'start', metres: 500 },
      { text: 'Turn left onto Oak Ave', icon: 'left', metres: 4000 },
      { text: 'At the roundabout, take exit 2 onto Pine Rd', icon: 'round', metres: 500 },
      { text: 'You have arrived', icon: 'end', metres: 0 }
    ]);
    expect(wayOf(route)).toMatchObject({ via: 'Oak Ave', ms: 600_000 });
  });
  it('writes lengths and times', () => {
    expect([lengthText(90, true), lengthText(2000, true), lengthText(161_000, true)]).toEqual([
      '300 ft',
      '1.2 mi',
      '100 mi'
    ]);
    expect([lengthText(94, false), lengthText(2040, false), lengthText(1_234_000, false)]).toEqual([
      '90 m',
      '2.0 km',
      '1,234 km'
    ]);
    expect([tripText(20_000), tripText(3_600_000), tripText(5_400_000), tripText(90_000_000)]).toEqual([
      '1 min',
      '1 hr',
      '1 hr 30 min',
      '1 d 1 hr'
    ]);
  });
});
