import { getPlayer } from './player';
import { rememberActor } from './actors';
import type { Actor } from '@/contracts/actors';
import type { GeoPlace } from '@/contracts/common';

/*
 * The police of a place under one name, with one address and the ranks they have there, whoever speaks of them: the
 * control room, the officers at the door, the station, the letters and the record.
 */

export interface Police {
  /** 'Austin Police Department' */
  name: string;
  /** Where its mail comes from and its site is. */
  domain: string;
  /** Whoever answers the emergency line and writes about its misuse. */
  unit: string;
  /** Who patrols. */
  officer: string;
  /** Who runs the desk of a station. */
  sergeant: string;
}

type Where = Pick<GeoPlace, 'city' | 'region' | 'countryCode'>;

/** A rank that has a word for him and one for her: 'Polizeikommissar|Polizeikommissarin'. */
export const wordFor = (words: string, presents?: string): string => {
  const [his, hers] = words.split('|');
  return hers && presents === 'feminine' ? hers : his;
};

const slug = (text: string, between = ''): string =>
  text
    .replace(/ä/gi, 'ae')
    .replace(/ö/gi, 'oe')
    .replace(/ü/gi, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, between)
    .replace(/^-|-$/g, '');

const COUNTRIES: Record<string, Omit<Police, 'domain'> & { domain: string | ((where: Where) => string) }> = {
  JM: {
    name: 'Jamaica Constabulary Force',
    domain: 'jcf.gov.jm',
    unit: 'Police Emergency Communication Centre',
    officer: 'Constable',
    sergeant: 'Sergeant'
  },
  US: {
    name: '{city} Police Department',
    domain: ({ city }) => `${slug(city)}police.gov`,
    unit: 'Emergency Communications Division',
    officer: 'Officer',
    sergeant: 'Sergeant'
  },
  GB: {
    name: '{city} Police',
    domain: ({ city }) => `${slug(city, '-')}.police.uk`,
    unit: 'Force Control Room',
    officer: 'PC',
    sergeant: 'Sergeant'
  },
  CA: {
    name: '{city} Police Service',
    domain: ({ city }) => `${slug(city)}police.ca`,
    unit: 'Communications Services',
    officer: 'Constable',
    sergeant: 'Sergeant'
  },
  IE: {
    name: 'An Garda Síochána',
    domain: 'garda.ie',
    unit: 'Command and Control Centre',
    officer: 'Garda',
    sergeant: 'Sergeant'
  },
  NZ: {
    name: 'New Zealand Police',
    domain: 'police.govt.nz',
    unit: 'Emergency Communications Centre',
    officer: 'Constable',
    sergeant: 'Sergeant'
  },
  AU: {
    name: '{region} Police',
    domain: ({ region }) => `police.${STATES[region.toLowerCase()] ?? slug(region)}.gov.au`,
    unit: 'Police Communications',
    officer: 'Constable',
    sergeant: 'Sergeant'
  },
  NG: {
    name: 'Nigeria Police Force',
    domain: 'npf.gov.ng',
    unit: 'Command and Control Centre',
    officer: 'Constable',
    sergeant: 'Inspector'
  },
  IN: {
    name: '{city} Police',
    domain: ({ city }) => `${slug(city)}police.gov.in`,
    unit: 'Emergency Response Centre',
    officer: 'Constable',
    sergeant: 'Sub-Inspector'
  },
  DE: {
    name: 'Polizei {city}',
    domain: ({ region, city }) => `polizei.${slug(region || city, '-')}.de`,
    unit: 'Einsatzleitstelle',
    officer: 'Polizeikommissar|Polizeikommissarin',
    sergeant: 'Polizeihauptkommissar|Polizeihauptkommissarin'
  },
  AT: {
    name: 'Polizei {city}',
    domain: 'polizei.gv.at',
    unit: 'Landesleitzentrale',
    officer: 'Inspektor|Inspektorin',
    sergeant: 'Bezirksinspektor|Bezirksinspektorin'
  },
  FR: {
    name: 'Police nationale {city}',
    domain: 'police-nationale.interieur.gouv.fr',
    unit: "Centre d'information et de commandement",
    officer: 'Gardien de la paix|Gardienne de la paix',
    sergeant: 'Capitaine'
  }
};

const STATES: Record<string, string> = {
  'new south wales': 'nsw',
  victoria: 'vic',
  queensland: 'qld',
  'western australia': 'wa',
  'south australia': 'sa',
  tasmania: 'tas',
  'northern territory': 'nt',
  'australian capital territory': 'act'
};

/** Small countries have one force, and most of them keep it at this address. */
const elsewhere = ({ countryCode }: Where): (typeof COUNTRIES)[string] => ({
  name: '{city} Police',
  domain: `police.gov.${countryCode.toLowerCase() || 'int'}`,
  unit: 'Control Room',
  officer: 'Constable',
  sergeant: 'Sergeant'
});

export function policeIn(where: Where): Police {
  const { domain, ...rest } = COUNTRIES[where.countryCode.toUpperCase()] ?? elsewhere(where);
  return {
    ...rest,
    name: rest.name
      .replace('{city}', where.city || where.region)
      .replace('{region}', where.region || where.city)
      .trim(),
    domain: typeof domain === 'string' ? domain : domain(where)
  };
}

/** The force that answers for the player's address. */
export const policeHere = (): Police =>
  policeIn(getPlayer()?.home ?? { city: 'City', region: '', countryCode: 'US' });

/** The force itself, as a party in court and as the sender of letters. */
export function policeActor(where: Where & { country?: string }): Actor {
  const { name, domain } = policeIn(where);
  return rememberActor({
    id: `org:${domain}`,
    kind: 'org',
    name,
    real: true,
    simulatable: true,
    handles: { email: domain },
    website: `https://${domain}`,
    headline: 'Police force',
    location: where.country ?? where.countryCode,
    interests: [],
    voice: 'official, exact, short, no opinion about anything',
    traits: {
      warmth: 0.3,
      skepticism: 0.7,
      humor: 0,
      generosity: 0.2,
      techSavvy: 0.4,
      temper: 0.2,
      activity: 0.5
    },
    reach: 0,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}

/** A building in which the police is: from the map, or the one the player was driven to. */
export const isPoliceStation = ({
  category = '',
  id,
  name
}: {
  category?: string;
  id: string;
  name: string;
}): boolean =>
  category === 'Police station' || id.startsWith('base:police') || /\bpolice station\b/i.test(name);
