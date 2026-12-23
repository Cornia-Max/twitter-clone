import { DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import type { Cents, GeoPlace, Id, Ms } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';

/** Whose website and paper forms a court uses. */
export type CourtSystem = 'ecf' | 'odyssey' | 'hmcts' | 'jamaica' | 'letters';

/** One court with the rules that matter here. These are laws of the land, so they stand in code. */
export interface Court {
  id: string;
  /** 'United States District Court' */
  name: string;
  /** 'Northern District of California' */
  division: string;
  /** 'N.D. Cal.' */
  short: string;
  system: CourtSystem;
  host?: string;
  city: string;
  country: string;
  /** Where the registry reads mail. */
  registry: string;
  /** Time to answer after service. */
  answerDays: number;
  /** Time to pay a judgment before it can be enforced. */
  payDays: number;
  appealDays: number;
  /** Who hears the appeal. */
  appeal: string;
  /** California: whoever chose small claims lives with the result. */
  onlyDefendantAppeals?: boolean;
  /** What it costs to file a claim of the size this court was chosen for. */
  feeCents: Cents;
  /** Small claims: no lawyers needed, one short hearing. */
  small: boolean;
}

/* ----------------------------------------------------- United States ---------------------------------------------- */

/**
 * State | city of the main federal courthouse | district | short | CM/ECF subdomain | office | postal code |
 * trial court of the state | small claims limit in dollars
 */
const STATES =
  `Alabama|Birmingham|Northern District of Alabama|N.D. Ala.|alnd|2|AL|Circuit Court of Jefferson County|6000
Alaska|Anchorage|District of Alaska|D. Alaska|akd|3|AK|Superior Court for the State of Alaska|10000
Arizona|Phoenix|District of Arizona|D. Ariz.|azd|2|AZ|Superior Court of Arizona, Maricopa County|3500
Arkansas|Little Rock|Eastern District of Arkansas|E.D. Ark.|ared|4|AR|Circuit Court of Pulaski County|5000
California|San Francisco|Northern District of California|N.D. Cal.|cand|3|CA|Superior Court of California, County of San Francisco|12500
Colorado|Denver|District of Colorado|D. Colo.|cod|1|CO|Denver District Court|7500
Connecticut|New Haven|District of Connecticut|D. Conn.|ctd|3|CT|Connecticut Superior Court|5000
Delaware|Wilmington|District of Delaware|D. Del.|ded|1|DE|Superior Court of Delaware|25000
District of Columbia|Washington|District of Columbia|D.D.C.|dcd|1|DC|Superior Court of the District of Columbia|10000
Florida|Miami|Southern District of Florida|S.D. Fla.|flsd|1|FL|Circuit Court, Miami-Dade County|8000
Georgia|Atlanta|Northern District of Georgia|N.D. Ga.|gand|1|GA|Superior Court of Fulton County|15000
Hawaii|Honolulu|District of Hawaii|D. Haw.|hid|1|HI|Circuit Court of the First Circuit|5000
Idaho|Boise|District of Idaho|D. Idaho|idd|1|ID|District Court of Ada County|5000
Illinois|Chicago|Northern District of Illinois|N.D. Ill.|ilnd|1|IL|Circuit Court of Cook County|10000
Indiana|Indianapolis|Southern District of Indiana|S.D. Ind.|insd|1|IN|Marion Superior Court|10000
Iowa|Des Moines|Southern District of Iowa|S.D. Iowa|iasd|4|IA|Iowa District Court for Polk County|6500
Kansas|Kansas City|District of Kansas|D. Kan.|ksd|2|KS|District Court of Wyandotte County|10000
Kentucky|Louisville|Western District of Kentucky|W.D. Ky.|kywd|3|KY|Jefferson Circuit Court|2500
Louisiana|New Orleans|Eastern District of Louisiana|E.D. La.|laed|2|LA|Civil District Court for the Parish of Orleans|5000
Maine|Portland|District of Maine|D. Me.|med|2|ME|Maine Superior Court|6000
Maryland|Baltimore|District of Maryland|D. Md.|mdd|1|MD|Circuit Court for Baltimore City|5000
Massachusetts|Boston|District of Massachusetts|D. Mass.|mad|1|MA|Suffolk County Superior Court|7000
Michigan|Detroit|Eastern District of Michigan|E.D. Mich.|mied|2|MI|Wayne County Circuit Court|7000
Minnesota|Minneapolis|District of Minnesota|D. Minn.|mnd|0|MN|Hennepin County District Court|20000
Mississippi|Jackson|Southern District of Mississippi|S.D. Miss.|mssd|3|MS|Hinds County Circuit Court|3500
Missouri|St. Louis|Eastern District of Missouri|E.D. Mo.|moed|4|MO|Circuit Court of the City of St. Louis|5000
Montana|Billings|District of Montana|D. Mont.|mtd|1|MT|Yellowstone County District Court|7000
Nebraska|Omaha|District of Nebraska|D. Neb.|ned|8|NE|District Court of Douglas County|7500
Nevada|Las Vegas|District of Nevada|D. Nev.|nvd|2|NV|Eighth Judicial District Court, Clark County|10000
New Hampshire|Concord|District of New Hampshire|D.N.H.|nhd|1|NH|Merrimack Superior Court|10000
New Jersey|Newark|District of New Jersey|D.N.J.|njd|2|NJ|Superior Court of New Jersey, Essex County|5000
New Mexico|Albuquerque|District of New Mexico|D.N.M.|nmd|1|NM|Second Judicial District Court|10000
New York|New York|Southern District of New York|S.D.N.Y.|nysd|1|NY|Supreme Court of the State of New York, New York County|10000
North Carolina|Charlotte|Western District of North Carolina|W.D.N.C.|ncwd|3|NC|Mecklenburg County Superior Court|10000
North Dakota|Fargo|District of North Dakota|D.N.D.|ndd|3|ND|Cass County District Court|15000
Ohio|Cleveland|Northern District of Ohio|N.D. Ohio|ohnd|1|OH|Cuyahoga County Court of Common Pleas|6000
Oklahoma|Oklahoma City|Western District of Oklahoma|W.D. Okla.|okwd|5|OK|District Court of Oklahoma County|10000
Oregon|Portland|District of Oregon|D. Or.|ord|3|OR|Multnomah County Circuit Court|10000
Pennsylvania|Philadelphia|Eastern District of Pennsylvania|E.D. Pa.|paed|2|PA|Philadelphia Court of Common Pleas|12000
Rhode Island|Providence|District of Rhode Island|D.R.I.|rid|1|RI|Providence County Superior Court|5000
South Carolina|Columbia|District of South Carolina|D.S.C.|scd|3|SC|Richland County Court of Common Pleas|7500
South Dakota|Sioux Falls|District of South Dakota|D.S.D.|sdd|4|SD|Minnehaha County Circuit Court|12000
Tennessee|Nashville|Middle District of Tennessee|M.D. Tenn.|tnmd|3|TN|Davidson County Circuit Court|25000
Texas|Austin|Western District of Texas|W.D. Tex.|txwd|1|TX|District Court of Travis County|20000
Utah|Salt Lake City|District of Utah|D. Utah|utd|2|UT|Third District Court, Salt Lake County|20000
Vermont|Burlington|District of Vermont|D. Vt.|vtd|2|VT|Vermont Superior Court, Chittenden Unit|10000
Virginia|Alexandria|Eastern District of Virginia|E.D. Va.|vaed|1|VA|Circuit Court of the City of Alexandria|5000
Washington|Seattle|Western District of Washington|W.D. Wash.|wawd|2|WA|King County Superior Court|10000
West Virginia|Charleston|Southern District of West Virginia|S.D.W. Va.|wvsd|2|WV|Kanawha County Circuit Court|20000
Wisconsin|Milwaukee|Eastern District of Wisconsin|E.D. Wis.|wied|2|WI|Milwaukee County Circuit Court|10000
Wyoming|Cheyenne|District of Wyoming|D. Wyo.|wyd|2|WY|Laramie County District Court|6000`
    .split('\n')
    .map((row) => {
      const [state, city, district, short, ecf, office, code, trial, limit] = row.split('|');
      return { state, city, district, short, ecf, office, code, trial, limitCents: Number(limit) * 100 };
    });

/** States with a second federal district that many people live in. */
const DISTRICTS = [
  {
    code: 'CA',
    near: /los angeles|long beach|anaheim|santa monica|pasadena|irvine|burbank|glendale|riverside/i,
    city: 'Los Angeles',
    district: 'Central District of California',
    short: 'C.D. Cal.',
    ecf: 'cacd',
    office: '2',
    trial: 'Superior Court of California, County of Los Angeles'
  },
  {
    code: 'CA',
    near: /san diego|chula vista|carlsbad/i,
    city: 'San Diego',
    district: 'Southern District of California',
    short: 'S.D. Cal.',
    ecf: 'casd',
    office: '3',
    trial: 'Superior Court of California, County of San Diego'
  },
  {
    code: 'NY',
    near: /brooklyn|queens|staten island|long island/i,
    city: 'Brooklyn',
    district: 'Eastern District of New York',
    short: 'E.D.N.Y.',
    ecf: 'nyed',
    office: '1',
    trial: 'Supreme Court of the State of New York, Kings County'
  },
  {
    code: 'TX',
    near: /houston|galveston|corpus christi/i,
    city: 'Houston',
    district: 'Southern District of Texas',
    short: 'S.D. Tex.',
    ecf: 'txsd',
    office: '4',
    trial: 'District Court of Harris County'
  },
  {
    code: 'TX',
    near: /dallas|fort worth|plano|arlington/i,
    city: 'Dallas',
    district: 'Northern District of Texas',
    short: 'N.D. Tex.',
    ecf: 'txnd',
    office: '3',
    trial: 'District Court of Dallas County'
  },
  {
    code: 'FL',
    near: /orlando|tampa|jacksonville/i,
    city: 'Orlando',
    district: 'Middle District of Florida',
    short: 'M.D. Fla.',
    ecf: 'flmd',
    office: '6',
    trial: 'Circuit Court, Orange County'
  }
];

const stateOf = (place: Pick<GeoPlace, 'region' | 'city'>): (typeof STATES)[number] => {
  const state =
    STATES.find(({ state: name, code }) => name === place.region || code === place.region) ??
    STATES.find(({ code }) => code === 'DE') ??
    STATES[0];
  const other = DISTRICTS.find(({ code, near }) => code === state.code && near.test(place.city));
  return other ? { ...state, ...other } : state;
};

const HOMES = [...STATES, ...DISTRICTS];
const districtHost = (ecf: string): string => `ecf.${ecf}.uscourts.gov`;
const portalHost = (code: string): string => `portal-${code.toLowerCase()}.tylertech.cloud`;

/** Every federal district and state portal of these tables, whether or not a case is there. */
export const DISTRICT_HOSTS = [...new Set(HOMES.map(({ ecf }) => districtHost(ecf)))];
export const PORTAL_HOSTS = [...new Set(STATES.map(({ code }) => portalHost(code)))];

/** 'Northern District of California' behind an ECF address, the name of the trial court behind a state portal. */
export const courtAt = (host: string): string =>
  HOMES.find(({ ecf }) => districtHost(ecf) === host)?.district ??
  STATES.find(({ code }) => portalHost(code) === host)?.trial ??
  host;

const FEDERAL_APPEAL: Record<string, string> = {
  cand: 'Ninth',
  cacd: 'Ninth',
  casd: 'Ninth',
  wawd: 'Ninth',
  ord: 'Ninth',
  azd: 'Ninth',
  nvd: 'Ninth',
  nysd: 'Second',
  nyed: 'Second',
  ctd: 'Second',
  ded: 'Third',
  njd: 'Third',
  paed: 'Third',
  mdd: 'Fourth',
  vaed: 'Fourth',
  ncwd: 'Fourth',
  txwd: 'Fifth',
  txsd: 'Fifth',
  txnd: 'Fifth',
  laed: 'Fifth',
  mied: 'Sixth',
  ohnd: 'Sixth',
  tnmd: 'Sixth',
  ilnd: 'Seventh',
  insd: 'Seventh',
  wied: 'Seventh',
  mnd: 'Eighth',
  moed: 'Eighth',
  cod: 'Tenth',
  utd: 'Tenth',
  gand: 'Eleventh',
  flsd: 'Eleventh',
  flmd: 'Eleventh',
  mad: 'First',
  dcd: 'District of Columbia'
};

function federal(place: Pick<GeoPlace, 'region' | 'city'>): Court {
  const s = stateOf(place);
  const circuit = FEDERAL_APPEAL[s.ecf];
  return {
    id: `us.${s.ecf}.${s.office}`,
    name: 'United States District Court',
    division: s.district,
    short: s.short,
    system: 'ecf',
    host: districtHost(s.ecf),
    city: s.city,
    country: 'US',
    registry: `clerk@${s.ecf}.uscourts.gov`,
    answerDays: 21,
    payDays: 30,
    appealDays: 30,
    appeal: circuit
      ? `United States Court of Appeals for the ${circuit} Circuit`
      : 'United States Court of Appeals',
    feeCents: 40_500,
    small: false
  };
}

function stateCourt(place: Pick<GeoPlace, 'region' | 'city'>, demandCents: Cents, small: boolean): Court {
  const s = stateOf(place);
  return {
    id: `us.${s.code.toLowerCase()}.${small ? 'small' : 'trial'}.${s.city.toLowerCase().replace(/\W+/g, '-')}`,
    name: s.trial,
    division: small ? 'Small Claims' : 'Civil Division',
    short: `${s.code} ${small ? 'Small Claims' : 'Super. Ct.'}`,
    system: 'odyssey',
    host: portalHost(s.code),
    city: s.city,
    country: 'US',
    registry: `civil@portal-${s.code.toLowerCase()}.tylertech.cloud`,
    answerDays: small ? 0 : 30,
    payDays: 30,
    appealDays: 30,
    appeal: small ? `${s.trial}, on appeal` : `Court of Appeals of ${s.state}`,
    ...(small && s.code === 'CA' && { onlyDefendantAppeals: true }),
    feeCents: !small ? 43_500 : demandCents <= 150_000 ? 3000 : demandCents <= 500_000 ? 5000 : 7500,
    small
  };
}

/* ------------------------------------------------- the rest of the world ------------------------------------------- */

const percent = (demandCents: Cents, rate: number, least: Cents, most: Cents): Cents =>
  Math.round(Math.min(most, Math.max(least, demandCents * rate)));

function british(kind: LegalCase['kind'], demandCents: Cents, region: string): Court {
  const base: Court = { ...HMCTS, feeCents: percent(demandCents, 0.05, 4500, 1_300_000) };
  const scotland = /scotland|edinburgh|glasgow/i.test(region);
  if (scotland) {
    const small = demandCents <= 650_000;
    return {
      ...base,
      id: small ? 'gb.sheriff.simple' : 'gb.sheriff',
      name: 'Sheriff Court',
      division: small ? 'Simple Procedure' : 'Ordinary Cause',
      short: 'Sh. Ct.',
      system: 'letters',
      host: undefined,
      city: 'Edinburgh',
      registry: 'edinburghcivil@scotcourts.gov.uk',
      answerDays: 21,
      small
    };
  }
  if (kind === 'employment')
    return {
      ...base,
      id: 'gb.tribunal',
      name: 'Employment Tribunal',
      division: 'London Central',
      short: 'ET',
      registry: 'londoncentralet@justice.gov.uk',
      answerDays: 28,
      feeCents: 0,
      appeal: 'Employment Appeal Tribunal'
    };
  if (demandCents <= 1_300_000 && kind !== 'ip')
    return {
      ...base,
      id: 'gb.county.small',
      name: 'County Court',
      division: 'Civil National Business Centre',
      short: 'CC',
      small: true
    };
  if (demandCents <= 13_000_000 && kind !== 'ip') return base;
  return {
    ...base,
    id: kind === 'ip' ? 'gb.high.ip' : 'gb.high',
    name: 'High Court of Justice',
    division:
      kind === 'ip' ? 'Business and Property Courts, Intellectual Property List' : "King's Bench Division",
    short: 'EWHC',
    registry: 'rcjkbdjudgeslisting@justice.gov.uk',
    appeal: 'Court of Appeal (Civil Division)'
  };
}

const HMCTS: Court = {
  id: 'gb.county',
  name: 'County Court',
  division: 'Business and Property Courts list',
  short: 'CC',
  system: 'hmcts',
  host: 'court-tribunal-hearings.service.gov.uk',
  city: 'London',
  country: 'GB',
  registry: 'onlinecivilmoneyclaims@justice.gov.uk',
  answerDays: 28,
  payDays: 14,
  appealDays: 21,
  appeal: 'High Court of Justice',
  feeCents: 0,
  small: false
};

function jamaican(kind: LegalCase['kind'], demandCents: Cents): Court {
  const base: Court = {
    id: kind === 'ip' || demandCents > 5_000_000 ? 'jm.supreme.commercial' : 'jm.supreme',
    name: 'Supreme Court of Judicature of Jamaica',
    division: kind === 'ip' || demandCents > 5_000_000 ? 'Commercial Division' : 'Civil Division',
    short: 'JMSC',
    system: 'jamaica',
    host: 'supremecourt.gov.jm',
    city: 'Kingston',
    country: 'JM',
    registry: 'civilregistry@supremecourt.gov.jm',
    answerDays: 42,
    payDays: 14,
    appealDays: 42,
    appeal: 'Court of Appeal of Jamaica',
    feeCents: 6500,
    small: false
  };
  if (kind === 'employment')
    return {
      ...base,
      id: 'jm.idt',
      name: 'Industrial Disputes Tribunal',
      division: 'Kingston',
      short: 'IDT',
      registry: 'idt@mlss.gov.jm',
      answerDays: 21,
      feeCents: 0
    };
  // The parish courts decide civil claims up to one million Jamaican dollars.
  if (demandCents <= 640_000 && kind !== 'ip')
    return {
      ...base,
      id: 'jm.parish',
      name: 'Parish Court for the Corporate Area',
      division: 'Civil Division, Kingston and St. Andrew',
      short: 'Parish Ct.',
      registry: 'corporateareacivil@parishcourt.gov.jm',
      answerDays: 0,
      feeCents: 1500,
      small: true
    };
  return base;
}

/** Country | court for small sums | limit in dollars | court for the rest | days to answer | registry | appeal */
const ELSEWHERE: Record<string, [string, number, string, number, string, string]> = {
  DE: ['Amtsgericht', 11_000, 'Landgericht', 14, 'poststelle@justiz.de', 'Oberlandesgericht'],
  FR: ['Tribunal de proximité', 5800, 'Tribunal judiciaire', 15, 'greffe@justice.fr', "Cour d'appel"],
  ES: [
    'Juzgado de Primera Instancia',
    16_000,
    'Juzgado de lo Mercantil',
    20,
    'registro@justicia.es',
    'Audiencia Provincial'
  ],
  IT: ['Giudice di Pace', 11_000, 'Tribunale', 70, 'cancelleria@giustizia.it', "Corte d'appello"],
  NL: ['Kantonrechter', 27_000, 'Rechtbank', 21, 'griffie@rechtspraak.nl', 'Gerechtshof'],
  IE: ['District Court', 2200, 'High Court', 28, 'civil@courts.ie', 'Court of Appeal'],
  AT: ['Bezirksgericht', 16_000, 'Landesgericht', 28, 'einlauf@justiz.gv.at', 'Oberlandesgericht'],
  PL: ['Sąd Rejonowy', 25_000, 'Sąd Okręgowy', 14, 'biuro.podawcze@ms.gov.pl', 'Sąd Apelacyjny'],
  SE: ['Tingsrätt', 2900, 'Tingsrätt', 21, 'kansli@dom.se', 'Hovrätt'],
  CA: ['Small Claims Court', 36_000, 'Superior Court of Justice', 20, 'civil@ontario.ca', 'Court of Appeal'],
  AU: ['Local Court', 13_000, 'Supreme Court', 28, 'registry@courts.gov.au', 'Court of Appeal'],
  NZ: ['Disputes Tribunal', 18_000, 'High Court', 25, 'civil@justice.govt.nz', 'Court of Appeal'],
  IN: ['Court of Small Causes', 3500, 'Commercial Court', 30, 'registry@ecourts.gov.in', 'High Court'],
  NG: ['Magistrate Court', 5000, 'High Court', 21, 'registry@judiciary.gov.ng', 'Court of Appeal'],
  KE: ['Small Claims Court', 7700, 'High Court', 15, 'registry@court.go.ke', 'Court of Appeal'],
  ZA: [
    "Magistrate's Court",
    22_000,
    'High Court',
    20,
    'registrar@judiciary.org.za',
    'Supreme Court of Appeal'
  ],
  BR: ['Juizado Especial Cível', 11_000, 'Vara Cível', 15, 'cartorio@jus.br', 'Tribunal de Justiça'],
  MX: [
    'Juzgado de Cuantía Menor',
    35_000,
    'Juzgado Civil',
    15,
    'oficialia@poderjudicial.gob.mx',
    'Sala Civil'
  ],
  JP: ['Summary Court', 9000, 'District Court', 30, 'civil@courts.go.jp', 'High Court'],
  SG: ['Small Claims Tribunals', 15_000, 'State Courts', 21, 'registry@judiciary.gov.sg', 'High Court'],
  TT: ['Petty Civil Court', 7400, 'High Court', 28, 'registry@ttlawcourts.org', 'Court of Appeal'],
  BB: ["Magistrate's Court", 5000, 'High Court', 28, 'registry@lawcourts.gov.bb', 'Court of Appeal']
};

function elsewhere(country: string, city: string, demandCents: Cents): Court {
  const [low, limit, high, answerDays, registry, appeal] = ELSEWHERE[country] ?? [
    'Magistrates Court',
    5000,
    'High Court',
    28,
    `civil@courts.gov.${country.toLowerCase()}`,
    'Court of Appeal'
  ];
  const small = demandCents <= limit * 100;
  return {
    id: `${country.toLowerCase()}.${small ? 'small' : 'main'}`,
    name: small ? low : high,
    division: city,
    short: small ? low : high,
    system: 'letters',
    city,
    country,
    registry,
    answerDays: small ? 0 : answerDays,
    payDays: 21,
    appealDays: 30,
    appeal,
    feeCents: percent(demandCents, 0.03, 3500, 500_000),
    small
  };
}

/* ------------------------------------------------------- choice --------------------------------------------------- */

const FEDERAL_LAW =
  /copyright|dmca|patent|trademark|trade ?mark|lanham|trade secret|computer fraud|hacking|securities|investor fraud|antitrust|overtime|discriminat|privacy act|coppa/i;
/** More than this and citizens of different states may go to a federal court. */
const DIVERSITY: Cents = 7_500_000;

export interface Matter {
  kind: LegalCase['kind'];
  cause: string;
  demandCents: Cents;
  home: Pick<GeoPlace, 'region' | 'city' | 'countryCode'>;
  /** Country of the other side: 'US', 'CN'. */
  opponentCountry?: string;
  /** State of the other side, when it is in the United States. */
  opponentRegion?: string;
  /** Wants something stopped: small claims courts only decide about money. */
  injunction?: boolean;
}

/** The court that is really in charge: where the player lives, by the matter and the amount. */
export function courtFor(matter: Matter): Court {
  const { kind, cause, demandCents, home, opponentCountry, opponentRegion, injunction } = matter;
  switch (home.countryCode) {
    case 'US': {
      const small =
        !injunction && kind !== 'ip' && kind !== 'class_action' && demandCents <= stateOf(home).limitCents;
      if (small) return stateCourt(home, demandCents, true);
      const stranger =
        (!!opponentCountry && opponentCountry !== 'US') ||
        (!!opponentRegion && opponentRegion !== home.region);
      if (kind === 'ip' || kind === 'class_action' || FEDERAL_LAW.test(cause)) return federal(home);
      return stranger && demandCents > DIVERSITY ? federal(home) : stateCourt(home, demandCents, false);
    }
    case 'GB':
      return british(kind, demandCents, `${home.region} ${home.city}`);
    case 'JM':
      return jamaican(kind, demandCents);
    default:
      return elsewhere(home.countryCode, home.city, demandCents);
  }
}

/** Private judges, when the contract says so. */
export const arbitratorIn = (country: string, city: string, demandCents: Cents): Court => ({
  id: `arb.${country.toLowerCase()}`,
  name: country === 'US' ? 'American Arbitration Association' : 'London Court of International Arbitration',
  division: country === 'US' ? 'Commercial Arbitration Tribunal' : `Seat: ${city}`,
  short: country === 'US' ? 'AAA' : 'LCIA',
  system: 'letters',
  city,
  country,
  registry: country === 'US' ? 'casefiling@adr.org' : 'casework@lcia.org',
  answerDays: 14,
  payDays: 30,
  appealDays: 0,
  appeal: '',
  feeCents: percent(demandCents, 0.02, 92_500, 1_500_000),
  small: false
});

type Count = (perYear: number, digits: number) => string;

/** How the registries of a few countries number what is criminal. */
const CRIMINAL_NUMBERS: Record<string, (count: Count, year: number, yy: string) => string> = {
  GB: (count, _, yy) => `${yy}${count(61_000, 8)}`,
  DE: (count, _, yy) =>
    `${Number(count(300, 1))} Ds ${Number(count(900, 1)) + 100} Js ${count(28_000, 1)}/${yy}`,
  CA: (count, _, yy) => `${yy}-${count(18_000, 8)}`,
  IN: (count, year) => `CC No. ${count(5200, 1)}/${year}`,
  NG: (count, year) => `MC/CR/${count(2400, 1)}/${year}`
};

/** What a court calls the case: its own way of counting, stable for one case. */
export function docketNumber(court: Court, caseId: Id, at: Ms, kind: LegalCase['kind']): string {
  const r = rng(`docket:${caseId}`);
  const year = new Date(at).getUTCFullYear();
  const yy = String(year).slice(2);
  /** Cases are numbered through the year, so a number in December is higher than one in January. */
  const through = (at - Date.UTC(year, 0, 1)) / (365 * DAY);
  const count = (perYear: number, digits: number): string =>
    String(Math.max(1, Math.round(perYear * through) + r.int(-40, 40))).padStart(digits, '0');
  if (kind === 'criminal')
    return court.country === 'JM'
      ? `Information No. ${count(9800, 5)}/${year}`
      : court.country === 'US'
        ? `${year}-CR-${count(14_000, 6)}`
        : (CRIMINAL_NUMBERS[court.country]?.(count, year, yy) ?? `CR ${count(9000, 5)}/${year}`);
  if (court.system === 'ecf') return `${court.id.split('.')[2]}:${yy}-cv-${count(10_500, 5)}`;
  if (court.id.startsWith('arb')) return `01-${yy}-000${r.int(1, 9)}-${r.int(1000, 9999)}`;
  if (court.system === 'odyssey')
    return court.small ? `${year}-SC-${count(6200, 6)}` : `${year}-CV-${count(28_000, 6)}`;
  if (court.id === 'gb.tribunal') return `22${r.int(10_000, 99_999)}/${year}`;
  if (court.id.startsWith('gb.high')) return `${kind === 'ip' ? 'IL' : 'KB'}-${year}-${count(4100, 6)}`;
  if (court.system === 'hmcts') return `${count(900, 3).slice(-3)}MC${r.int(100, 999)}`;
  if (court.id === 'jm.parish') return `Plaint No. ${count(5200, 4)}/${year}`;
  if (court.id === 'jm.idt') return `IDT ${count(60, 2)}/${year}`;
  if (court.system === 'jamaica')
    return `SU${year}${court.division === 'Commercial Division' ? 'CD' : 'CV'}${count(4600, 5)}`;
  if (court.country === 'DE') return `${r.int(2, 40)} ${court.small ? 'C' : 'O'} ${count(480, 1)}/${yy}`;
  return `${count(6000, 4)}/${year}`;
}

/** 'N.D. Cal. 3:26-cv-08114' */
export const citation = (court: Court, number: string): string =>
  court.system === 'ecf' ? `${court.short} ${number}` : number;

/** Name and division as they stand on paper. */
export const courtTitle = (court: Court): string => `${court.name}, ${court.division}`;

/** What the same things are called there. */
export const termsOf = (
  country: string
): { answer: string; urgent: string; writ: string; plaintiff: string; claim: string } =>
  country === 'US'
    ? {
        answer: 'Answer to Complaint',
        urgent: 'temporary restraining order',
        writ: 'Writ of execution',
        plaintiff: 'Plaintiff',
        claim: 'complaint'
      }
    : {
        answer: 'Defence',
        urgent: 'interim injunction',
        writ: country === 'GB' ? 'Warrant of control' : 'Writ of execution',
        plaintiff: 'Claimant',
        claim: 'claim'
      };
