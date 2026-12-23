import { describe, expect, it } from 'vitest';
import { CITIES, cityForZone, findCities, placeDetail } from './cities';

describe('cities', () => {
  it('has complete rows with zones the browser knows', () => {
    for (const place of CITIES) {
      expect(Math.abs(place.lat)).toBeLessThan(90);
      expect(Math.abs(place.lon)).toBeLessThan(180);
      expect(place.countryCode).toMatch(/^[A-Z]{2}$/);
      expect(() => new Intl.DateTimeFormat('en', { timeZone: place.timezone })).not.toThrow();
    }
  });
  it('guesses from the time zone, old names included', () => {
    expect(cityForZone('America/New_York')?.city).toBe('New York');
    expect(cityForZone('America/Sao_Paulo')?.city).toBe('São Paulo');
    expect(cityForZone('Asia/Calcutta')?.country).toBe('India');
    expect(cityForZone('Etc/UTC')).toBeNull();
  });
  it('finds cities without accents and names them once', () => {
    expect(findCities('sao')[0].city).toBe('São Paulo');
    expect(placeDetail(findCities('sing')[0])).toBe('');
    expect(findCities('new yrok')[0].city).toBe('New York');
    expect(placeDetail(findCities('new y')[0])).toBe('United States');
  });
});
