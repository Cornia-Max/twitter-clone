import { DAY, HOUR } from '@/kernel/clock';
import type { Cents, Ms } from '@/contracts/common';

/*
 * What a passport is good for. The table is the open Passport Index data set (MIT), pinned to one version. It is asked for
 * once in a session and only while a trip across a border is planned; what it said about the trip is kept with the trip.
 */

const TABLE =
  'https://cdn.jsdelivr.net/gh/imorte/passport-index-data@2026-02-17/passport-index-tidy-iso2.csv';
export const SOURCE = {
  name: 'Passport Index, February 2026',
  url: 'https://github.com/imorte/passport-index-data'
};

export type Need = 'none' | 'on_arrival' | 'eta' | 'evisa' | 'visa' | 'barred' | 'unknown';
export interface EntryRule {
  need: Need;
  /** Days one may stay without asking. */
  days?: number;
}

let table: Promise<Map<string, string> | null> | undefined;
function load(): Promise<Map<string, string> | null> {
  table ??= fetch(TABLE)
    .then(async (response) => {
      if (!response.ok) return null;
      const rows = (await response.text()).split('\n').slice(1);
      return new Map(
        rows.flatMap((row): [string, string][] => {
          const [passport, to, need] = row.trim().split(',');
          return need ? [[`${passport}:${to}`, need]] : [];
        })
      );
    })
    .catch(() => null)
    .then((found) => {
      // Asked again next time.
      if (!found) table = undefined;
      return found;
    });
  return table;
}

/** Free movement: a citizen of one of these lives where they like in the others. */
const UNION = new Set(
  'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE NO IS LI CH'.split(' ')
);

export function readNeed(text: string | undefined): EntryRule {
  if (!text) return { need: 'unknown' };
  if (/^\d+$/.test(text)) return { need: 'none', days: Number(text) };
  const words: Record<string, Need> = {
    '-1': 'none',
    'visa free': 'none',
    'visa on arrival': 'on_arrival',
    eta: 'eta',
    'e-visa': 'evisa',
    'visa required': 'visa',
    'no admission': 'barred'
  };
  return { need: words[text] ?? 'unknown' };
}

export async function entryRule(passport: string, to: string): Promise<EntryRule> {
  if (!passport || !to) return { need: 'unknown' };
  if (passport === to || (UNION.has(passport) && UNION.has(to))) return { need: 'none' };
  return readNeed((await load())?.get(`${passport}:${to}`));
}

export interface Procedure {
  name: string;
  feeCents: Cents;
  /** From the application to the answer. */
  takes: [least: Ms, most: Ms];
  /** Somebody looks at it, instead of a computer. */
  judged: boolean;
  /** Where it is really done. */
  office: string;
  /** How long it is good for. */
  validDays: number;
}

const SCHENGEN = new Set(
  'AT BE BG HR CZ DK EE FI FR DE GR HU IT LV LT LU MT NL PL PT RO SK SI ES SE NO IS LI CH'.split(' ')
);

/** The names, fees and usual times of the countries most people go to; elsewhere what is usual in the world. */
export function procedureFor(need: Need, to: string): Procedure | null {
  if (need === 'eta')
    return (
      {
        US: eta('ESTA', 4000, 'U.S. Customs and Border Protection', 730),
        GB: eta('Electronic Travel Authorisation (ETA)', 2100, 'UK Visas and Immigration', 730),
        CA: eta(
          'Electronic Travel Authorization (eTA)',
          510,
          'Immigration, Refugees and Citizenship Canada',
          1825
        ),
        AU: eta('eVisitor / ETA', 1300, 'Department of Home Affairs', 365),
        KR: eta('K-ETA', 750, 'Korea Immigration Service', 1095),
        NZ: eta('NZeTA', 7300, 'Immigration New Zealand', 730)
      }[to] ?? eta('Electronic travel authorisation', 2000, 'the immigration service', 180)
    );
  if (need === 'evisa')
    return {
      name: 'e-Visa',
      feeCents: 5000,
      takes: [1.5 * DAY, 5 * DAY],
      judged: true,
      office: 'the immigration service',
      validDays: 90
    };
  if (need !== 'visa') return null;
  if (to === 'US') return visa('B-1/B-2 visitor visa', 18500, [6 * DAY, 24 * DAY], 'the U.S. embassy', 3650);
  if (to === 'GB')
    return visa('Standard Visitor visa', 16000, [8 * DAY, 21 * DAY], 'UK Visas and Immigration', 180);
  if (to === 'CA')
    return visa(
      'Visitor visa',
      13500,
      [10 * DAY, 28 * DAY],
      'Immigration, Refugees and Citizenship Canada',
      1825
    );
  if (SCHENGEN.has(to)) return visa('Schengen visa (type C)', 9800, [8 * DAY, 15 * DAY], 'the consulate', 90);
  return visa('Visitor visa', 8000, [5 * DAY, 15 * DAY], 'the embassy', 90);
}
const eta = (name: string, feeCents: Cents, office: string, validDays: number): Procedure => ({
  name,
  feeCents,
  takes: [0.3 * HOUR, 20 * HOUR],
  judged: false,
  office,
  validDays
});
const visa = (
  name: string,
  feeCents: Cents,
  takes: [Ms, Ms],
  office: string,
  validDays: number
): Procedure => ({ name, feeCents, takes, judged: true, office, validDays });

/** Countries that take an article in the middle of a sentence. */
const THE =
  /^(United|Netherlands|Philippines|Bahamas|Maldives|Gambia|Dominican Republic|Czech Republic|Central African)/;
const names = new Intl.DisplayNames(['en'], { type: 'region' });
export function theCountry(code: string): string {
  try {
    const name = names.of(code) ?? code;
    return THE.test(name) ? `the ${name}` : name;
  } catch {
    return code;
  }
}
