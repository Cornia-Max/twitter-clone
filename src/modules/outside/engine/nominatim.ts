/** One hit of the OpenStreetMap search as our own route passes it on. */
export interface FoundPlace {
  /** 'node/3231583897' */
  id: string;
  name: string;
  /** Street and number, or what comes closest. */
  address: string;
  lat: number;
  lon: number;
  /** OpenStreetMap key and value: 'amenity', 'cafe'. */
  key: string;
  value: string;
  city: string;
  /** The map names no town, `city` is only the quarter. */
  quarter?: true;
  region: string;
  country: string;
  countryCode: string;
  /** What the map knows about it besides, as OpenStreetMap writes it. */
  more?: PlaceFacts;
}

export interface PlaceFacts {
  hours?: string;
  phone?: string;
  website?: string;
  cuisine?: string;
  /** A picture of it on Wikimedia Commons, 'File:Name.jpg'. */
  picture?: string;
}

interface RawPlace {
  extratags?: Record<string, string | undefined> | null;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  addresstype?: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.slice(0, 200) : '');

function factsFrom(tags: RawPlace['extratags']): PlaceFacts | undefined {
  if (!tags) return undefined;
  const website = text(tags.website ?? tags['contact:website']);
  const picture = [tags.wikimedia_commons, tags.image].find((name) => /^File:/.test(name ?? ''));
  const facts: PlaceFacts = {
    hours: text(tags.opening_hours) || undefined,
    phone: text(tags.phone ?? tags['contact:phone']) || undefined,
    website: /^https?:\/\//.test(website) ? website : undefined,
    cuisine: text(tags.cuisine) || undefined,
    picture: text(picture) || undefined
  };
  return Object.values(facts).some(Boolean) ? facts : undefined;
}

export function placesFromNominatim(raw: unknown): FoundPlace[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawPlace[]).flatMap((hit) => {
    const lat = Number(hit.lat);
    const lon = Number(hit.lon);
    const a = hit.address ?? {};
    if (!hit.osm_id || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const road = text(a.road ?? a.pedestrian ?? a.footway ?? a.square);
    // House numbers go first in English-speaking countries, last nearly everywhere else.
    const numberFirst = /^(us|ca|gb|ie|au|nz|jm|za|in|sg|fr|ng|gh|ke)$/.test(a.country_code ?? '');
    const street = [numberFirst ? a.house_number : road, numberFirst ? road : a.house_number]
      .filter(Boolean)
      .join(' ');
    const city = text(
      a.city ?? a.town ?? a.village ?? a.municipality ?? a.suburb ?? a.county ?? a.state ?? hit.name
    );
    const name = text(hit.name) || street || text(hit.display_name).split(',')[0];
    const more = factsFrom(hit.extratags);
    return name
      ? [
          {
            id: `${text(hit.osm_type)}/${hit.osm_id}`,
            name,
            address: [
              ...new Set(
                [street, text(a.suburb ?? a.neighbourhood), city].filter((part) => part && part !== name)
              )
            ]
              .slice(0, 3)
              .join(', '),
            lat,
            lon,
            key: text(hit.category),
            value: text(hit.type),
            city,
            ...(!a.city && !a.town && !a.village && !a.municipality && { quarter: true as const }),
            region: text(a.state ?? a.region),
            country: text(a.country),
            countryCode: text(a.country_code).toUpperCase(),
            ...(more && { more })
          }
        ]
      : [];
  });
}
