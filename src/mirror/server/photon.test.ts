import { describe, expect, it } from 'vitest';
import { photonUrl, placesFromPhoton } from './photon';

describe('photon', () => {
  it('is asked the same as the first source', () => {
    const url = new URL(
      photonUrl(
        new URLSearchParams({ q: 'cafe', limit: '8', viewbox: '-77.1,18.3,-76.5,17.7', bounded: '1' })
      )!
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'cafe',
      limit: '8',
      lang: 'en',
      lat: '18.00',
      lon: '-76.80',
      bbox: '-77.1,17.7,-76.5,18.3'
    });
    expect(photonUrl(new URLSearchParams({ q: '[place=village]' }))).toBeNull();
  });

  it('answers in the same words', () => {
    const properties = {
      osm_type: 'W',
      osm_id: 374978460,
      osm_key: 'amenity',
      osm_value: 'cafe',
      name: 'Cafe Delite',
      street: 'Haining Road',
      district: 'New Kingston',
      city: 'Kingston',
      country: 'Jamaica',
      countrycode: 'JM'
    };
    const found = placesFromPhoton({
      features: [
        { properties, geometry: { coordinates: [-76.78, 18] } },
        { properties: { name: 'No place' } }
      ]
    });
    expect(found).toEqual([
      expect.objectContaining({
        id: 'way/374978460',
        name: 'Cafe Delite',
        address: 'Haining Road, New Kingston, Kingston',
        lat: 18,
        lon: -76.78,
        value: 'cafe',
        countryCode: 'JM'
      })
    ]);
    expect(placesFromPhoton(null)).toEqual([]);
  });
});
