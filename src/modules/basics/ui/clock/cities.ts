import { cityOf } from '../../engine/time';

/** Cities people look for that have no time zone of their own name. */
const MORE: Record<string, string> = {
  'San Francisco, USA': 'America/Los_Angeles',
  'Seattle, USA': 'America/Los_Angeles',
  'San Diego, USA': 'America/Los_Angeles',
  'Las Vegas, USA': 'America/Los_Angeles',
  'Portland, USA': 'America/Los_Angeles',
  'Austin, USA': 'America/Chicago',
  'Dallas, USA': 'America/Chicago',
  'Houston, USA': 'America/Chicago',
  'Minneapolis, USA': 'America/Chicago',
  'New Orleans, USA': 'America/Chicago',
  'Salt Lake City, USA': 'America/Denver',
  'Atlanta, USA': 'America/New_York',
  'Boston, USA': 'America/New_York',
  'Miami, USA': 'America/New_York',
  'Philadelphia, USA': 'America/New_York',
  'Washington DC, USA': 'America/New_York',
  'Montreal, Canada': 'America/Toronto',
  'Ottawa, Canada': 'America/Toronto',
  'Calgary, Canada': 'America/Edmonton',
  'Rio de Janeiro, Brazil': 'America/Sao_Paulo',
  'Brasilia, Brazil': 'America/Sao_Paulo',
  'Munich, Germany': 'Europe/Berlin',
  'Hamburg, Germany': 'Europe/Berlin',
  'Frankfurt, Germany': 'Europe/Berlin',
  'Cologne, Germany': 'Europe/Berlin',
  'Barcelona, Spain': 'Europe/Madrid',
  'Milan, Italy': 'Europe/Rome',
  'Geneva, Switzerland': 'Europe/Zurich',
  'Bern, Switzerland': 'Europe/Zurich',
  'Lyon, France': 'Europe/Paris',
  'Manchester, United Kingdom': 'Europe/London',
  'Edinburgh, United Kingdom': 'Europe/London',
  'Krakow, Poland': 'Europe/Warsaw',
  'Kyiv, Ukraine': 'Europe/Kiev',
  'Ankara, Türkiye': 'Europe/Istanbul',
  'Tel Aviv, Israel': 'Asia/Jerusalem',
  'Abu Dhabi, United Arab Emirates': 'Asia/Dubai',
  'Cape Town, South Africa': 'Africa/Johannesburg',
  'Abuja, Nigeria': 'Africa/Lagos',
  'Mumbai, India': 'Asia/Kolkata',
  'New Delhi, India': 'Asia/Kolkata',
  'Bengaluru, India': 'Asia/Kolkata',
  'Chennai, India': 'Asia/Kolkata',
  'Hyderabad, India': 'Asia/Kolkata',
  'Islamabad, Pakistan': 'Asia/Karachi',
  'Beijing, China': 'Asia/Shanghai',
  'Shenzhen, China': 'Asia/Shanghai',
  'Guangzhou, China': 'Asia/Shanghai',
  'Hanoi, Vietnam': 'Asia/Bangkok',
  'Osaka, Japan': 'Asia/Tokyo',
  'Kyoto, Japan': 'Asia/Tokyo',
  'Busan, South Korea': 'Asia/Seoul',
  'Canberra, Australia': 'Australia/Sydney',
  'Wellington, New Zealand': 'Pacific/Auckland'
};

export interface City {
  /** 'Munich, Germany|Europe/Berlin', as it is stored. */
  key: string;
  name: string;
  place: string;
  zone: string;
}

export function cityFrom(key: string): City {
  const [label, zone = label] = key.split('|');
  const [name, ...rest] = label.split(', ');
  return zone === label
    ? { key, name: cityOf(zone), place: zone.split('/')[0].replace(/_/g, ' '), zone }
    : { key, name, place: rest.join(', '), zone };
}

export const CITIES: City[] = [
  ...Object.entries(MORE).map(([label, zone]) => `${label}|${zone}`),
  ...Intl.supportedValuesOf('timeZone').filter((zone) => /^(?!Etc|Antarctica).+\//.test(zone))
]
  .map(cityFrom)
  .filter((c, i, all) => all.findIndex((o) => o.name === c.name && o.zone === c.zone) === i)
  .sort((a, b) => a.name.localeCompare(b.name));
