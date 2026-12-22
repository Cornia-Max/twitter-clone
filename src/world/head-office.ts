import { wikidataAbout } from '@/mirror/wikidata';
import { mirror } from '@/mirror';
import { getActor } from './actors';
import { hostOf } from './employers';
import { getPlayer, player } from './player';
import { knownFacts } from './public-facts';
import { seats } from './seats';
import { tryService } from '@/kernel/services';
import type { GeoPlace, Id } from '@/contracts/common';

/** Where an organisation that exists really has its head office. */
export interface HeadOffice {
  place: GeoPlace;
  /** Street and number, only where the organisation prints it on its own pages. */
  address?: string;
  /** Where on the map that is. */
  spot?: { lat: number; lon: number };
  /** Who says so, for the reader and as a link. */
  from: string;
  url: string;
}

const city = (
  name: string,
  region: string,
  country: string,
  countryCode: string,
  lat: number,
  lon: number,
  timezone: string
): GeoPlace => ({ city: name, region, country, countryCode, lat, lon, timezone });
const PACIFIC = 'America/Los_Angeles';
const SF = city('San Francisco', 'California', 'United States', 'US', 37.77, -122.42, PACIFIC);
const wiki = (page: string): { from: string; url: string } => ({
  from: 'Wikipedia',
  url: `https://en.wikipedia.org/wiki/${page}`
});

/** The ones most players choose, so that the question can be asked at once and without a connection. */
const KNOWN: Record<string, HeadOffice> = {
  'anthropic.com': {
    place: SF,
    address: '548 Market Street',
    spot: { lat: 37.79, lon: -122.401 },
    ...wiki('Anthropic')
  },
  'openai.com': {
    place: SF,
    address: '1455 3rd Street',
    spot: { lat: 37.7706, lon: -122.3878 },
    ...wiki('OpenAI')
  },
  'perplexity.ai': { place: SF, ...wiki('Perplexity_AI') },
  'x.ai': {
    place: city('Palo Alto', 'California', 'United States', 'US', 37.44, -122.14, PACIFIC),
    ...wiki('XAI_(company)')
  },
  'deepmind.google': {
    place: city('London', 'England', 'United Kingdom', 'GB', 51.51, -0.13, 'Europe/London'),
    ...wiki('Google_DeepMind')
  },
  'mistral.ai': {
    place: city('Paris', 'Île-de-France', 'France', 'FR', 48.86, 2.35, 'Europe/Paris'),
    ...wiki('Mistral_AI')
  },
  'deepseek.com': {
    place: city('Hangzhou', 'Zhejiang', 'China', 'CN', 30.27, 120.16, 'Asia/Shanghai'),
    ...wiki('DeepSeek')
  },
  'huggingface.co': {
    place: city('New York', 'New York', 'United States', 'US', 40.71, -74.01, 'America/New_York'),
    ...wiki('Hugging_Face')
  }
};

const asked = new Map<Id, Promise<HeadOffice | null>>();

/** What is known without asking anybody. */
export function officeKnown(companyId: Id): HeadOffice | undefined {
  const site = getActor(companyId)?.website;
  return site ? KNOWN[hostOf(site)] : undefined;
}

/** From the short list, then the open register of the world, then what the papers wrote. Null when nobody knows. */
export function headOffice(companyId: Id): Promise<HeadOffice | null> {
  const known = officeKnown(companyId);
  if (known) return Promise.resolve(known);
  const running = asked.get(companyId);
  if (running) return running;
  const search = (async (): Promise<HeadOffice | null> => {
    const actor = getActor(companyId);
    if (!actor) return null;
    const domain = actor.website ? hostOf(actor.website) : undefined;
    const entry = await wikidataAbout(actor.name, domain).catch(() => null);
    const facts = knownFacts(companyId);
    const office = facts?.facts.offices[0];
    const name = entry?.headquarters ?? office;
    if (!name) return null;
    const places = await mirror.searchPlace(name).catch(() => []);
    const place = places[0] ?? (await mirror.searchPlace(name.split(',')[0]).catch(() => []))[0];
    if (!place) return null;
    const page = !entry?.headquarters && facts?.sources[0];
    return {
      place,
      from: page ? hostOf(page.url) : 'Wikidata',
      url: page ? page.url : (entry?.url ?? 'https://www.wikidata.org')
    };
  })();
  asked.set(companyId, search);
  // Without a connection there is no answer now, and one later.
  void search.then((found) => found ?? asked.delete(companyId)).catch(() => asked.delete(companyId));
  return search;
}

export const townName = (place: GeoPlace): string => place.city || place.region || place.country;
export const sameTown = (
  a: Pick<GeoPlace, 'city' | 'countryCode'>,
  b: Pick<GeoPlace, 'city' | 'countryCode'>
): boolean => a.city === b.city && a.countryCode === b.countryCode;

/** The player lives somewhere else from now on: the old flat is given up, a new one is found where they go. */
export function moveTo(place: GeoPlace): void {
  const me = getPlayer();
  if (!me || sameTown(me.home, place)) return;
  tryService('local')?.moveOut();
  player.set((s) => void (s.me && (s.me.home = place)));
}

/** What the player said about living where the company is. */
export const answerMove = (companyId: Id, answer: 'moved' | 'stays'): void =>
  seats.set((s) => {
    const seat = s.byId[companyId];
    if (seat) seat.home = answer;
  });
