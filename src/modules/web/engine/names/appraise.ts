import { clamp, rng } from '@/kernel/rng';
import { splitDomain } from '../tlds';
import type { Cents, Ms } from '@/contracts/common';

const YEAR = 365 * 86_400_000;

/** Words that businesses pay for on their own. Not a dictionary: whoever owns a name knows better than this list. */
export const WANTED = new Set(
  `able ace acme action active adapt air alert alpha amber anchor angel answer apex apple arch arena arrow art asset atlas atom auction audio aura auto avenue axis baby bank base basket bay beach beam bear beat beauty bell best bet bid bike bird black blaze block blood bloom blue board boat body bold bond bonus book boost boot border boss bot bottle bounce box brain brand brave bread breeze brew brick bridge bright broker brush bubble bud budget build bull burst bus butter button buy cab cabin cable cafe cake call camp candy canvas capital car card care cargo cart cash castle cat cell central chain chair charge charm chart chat check chef chess chief choice circle city claim class clean clear click clinic clip clock cloud club coach coast coat code coffee coin cold color comet command compass concept connect control cook cool copper coral core corner cosmos cotton course cover craft crane crate credit crest crew cross crowd crown crypto crystal cube curve cycle daily dance dash data date dawn deal deck deep delta demand dental desk diamond diet digital dinner direct dog doctor dollar dome door dot dragon dream dress drift drink drive drone drop drum dust eagle earth east easy echo edge edit egg elite ember empire energy engine enter epic equal estate ether event ever exam expert express extra eye fable face fact fair falcon farm fashion fast feed fiber field film final finance find fire first fish fit fix flag flame flash fleet flex flight flip float floor flow flower fly focus food force forest forge form fort forum fox frame free fresh friend frost fruit fuel full fund fusion future gain galaxy game garden gate gear gem genius ghost giant gift give glass globe glow goal gold golf good grace grain grand grant grape graph grass green grid grip ground group grow growth guard guide habit hair hand harbor harvest hawk head health heart heat hello help hero high hill hint hire hive hold home honey hook hope horizon horse host hotel hour house hub human hunt ice icon idea image impact index ink insight iron island ivory jet jewel job join journey joy juice jump jungle just keep key kick kid kind king kit kitchen kite lab lake lamp land lane laser launch law layer lead leaf leap learn legal lemon level lift light lime line link lion list little live loan local lock loft logic loop lotus love luck luna lunch luxury mage magic magnet mail main map marble mark market mars match math matrix maze meal media medic meet mega memo mental menu mercury metal meter metro mind mine mint mirror mix mobile mode model modern moment money monkey moon motion motor mountain mouse move movie music nail native nature neon nest net network neuron news next night noble north nova now nurse oak oasis ocean offer office oil olive one onyx open optic option oracle orange orbit order origin owl oxygen pack page paint pair palm panda panel paper park party pass patch path pay peace peak pearl pen people pepper perfect pet phoenix phone photo pilot pine pink pipe pixel pizza place plan planet plant plate play plaza plug plus pocket poet point polar pool port post pot power press price pride prime print prism pro profit project proof pulse pump pure push quality quantum queen quest quick quiet race radar radio rain ranch range rank rapid rare rate raven ray reach ready real record red reef relay rent report rescue rest retro reward rice rich ride ring rise river road robot rock rocket roof room root rose round route royal ruby run rush safe sage sail salad sale salon salt sand save scale scan scene school science scope score scout screen script sea search seat secret secure seed sense shape share shark sharp shell shield shift shine ship shoe shop shore shot show signal silk silver simple site skill skin sky sleep slice slide smart smile smoke snap snow social soft solar solid sonic soul sound source south space spark speak speed spice spin spirit sport spot spring sprint square stack staff stage star start state station stay steam steel stem step stock stone store storm story stream street strike strong studio study style sugar suite summer summit sun super surf sushi swan sweet swift swim switch sync table talent talk tap target task taste tax taxi tea teach team tech temple tennis test text theater theory think tide tiger time tiny tip title toast today token tone tool top torch total touch tour tower town toy track trade trail train travel treasure tree trend tribe trip true trust truth tube tune turbo turn twin union unit unity up urban vacation value valve vapor vault vector vegan velocity venture verse vet vibe video view villa vine vision vital vivid voice volt vote wagon walk wall wallet war warm watch water wave way wealth wear weather web wedding well west whale wheel white wild win wind window wine wing winter wire wise wish wolf wonder wood word work world yacht yard year yes yoga young zebra zen zero zone zoom`.split(
    /\s+/
  )
);

export const isWord = (label: string): boolean => WANTED.has(label);

/** Two words of the list put together, the way most names of companies are made. */
export function wordsIn(label: string): string[] {
  if (isWord(label)) return [label];
  for (let at = label.length - 2; at >= 2; at--)
    if (WANTED.has(label.slice(0, at)) && WANTED.has(label.slice(at)))
      return [label.slice(0, at), label.slice(at)];
  return [];
}

/** Can be said out loud: no more than two consonants in a row and a vowel somewhere. */
export const sayable = (label: string): boolean =>
  /^[a-z]+$/.test(label) &&
  /[aeiouy]/.test(label) &&
  !/[^aeiouy]{3}/.test(label) &&
  !/[aeiou]{3}/.test(label);

/** What the ending is worth compared with .com when a name is sold again. */
const ENDING: Record<string, number> = {
  com: 1,
  ai: 0.3,
  io: 0.16,
  co: 0.1,
  net: 0.08,
  org: 0.09,
  app: 0.08,
  dev: 0.05,
  me: 0.04,
  xyz: 0.03,
  tv: 0.05,
  us: 0.04,
  uk: 0.07,
  'co.uk': 0.09,
  de: 0.14,
  ca: 0.06,
  eu: 0.04,
  in: 0.05,
  gg: 0.05,
  so: 0.04,
  sh: 0.03,
  cc: 0.03
};

/** Dollars for a .com with so few letters, when they can be said and when they are only letters. */
const SHORT: Record<number, [said: number, letters: number]> = {
  1: [9_000_000, 9_000_000],
  2: [1_400_000, 900_000],
  3: [95_000, 38_000],
  4: [16_000, 1100],
  5: [6200, 420]
};

/**
 * What names like this one changed hands for, in dollars: the middle of a wide spread. Only a yardstick for prices on
 * display and for whoever has to put a number on their name; nobody is bound to it.
 */
export function appraise(name: string, createdAt?: Ms, now = Date.now()): number {
  const { label, tld } = splitDomain(name);
  const letters = label.replace(/[^a-z]/g, '');
  const parts = wordsIn(label);
  const short = SHORT[label.length];
  let value = short
    ? short[sayable(label) ? 0 : 1]
    : sayable(label)
      ? Math.max(250, 9000 / 1.75 ** (label.length - 5))
      : 160;
  if (parts.length === 1) value = Math.max(value, 210_000 / 1.13 ** Math.max(0, label.length - 4));
  if (parts.length === 2) value = Math.max(value, 5200 / 1.12 ** Math.max(0, label.length - 8));
  if (/ai$|^ai/.test(label) && label.length > 4 && tld === 'com') value *= 1.4;
  if (/-/.test(label)) value *= 0.12;
  if (letters.length !== label.replace(/-/g, '').length) value *= label.length <= 3 ? 0.35 : 0.14;
  const years = createdAt ? Math.max(0, (now - createdAt) / YEAR) : 0;
  value *= 1 + Math.min(years, 25) * 0.012;
  // No two names are alike, however similar they look.
  value *= Math.exp(rng(`worth:${name}`).gauss(0, 0.35));
  return Math.max(40, value * (ENDING[tld] ?? 0.025));
}

/** The way prices of names are written: 2,895 or 14,500, never 2,731.44. */
export function askingPrice(dollars: number): number {
  if (dollars < 1000) return Math.max(99, Math.round(dollars / 100) * 100 - 1);
  if (dollars < 10_000) return Math.round(dollars / 100) * 100 - 5;
  const step = 10 ** (Math.floor(Math.log10(dollars)) - 1) * 2.5;
  return Math.round(dollars / step) * step;
}

/** Where a name leads tells what is done with it. */
const MARKETS: [RegExp, string][] = [
  [/(^|\.)afternic\.com$/, 'Afternic'],
  [/(^|\.)(sedoparking|sedo)\.com$/, 'Sedo'],
  [/(^|\.)(dan|undeveloped|park\.do)\.com$/, 'Dan.com'],
  [/(^|\.)(atom|squadhelp)\.com$/, 'Atom'],
  [/(^|\.)(hugedomains|namebrightdns)\.com$/, 'HugeDomains'],
  [/(^|\.)(brandbucket)\.com$/, 'BrandBucket'],
  [/(^|\.)(cashparking)\.com$/, 'GoDaddy'],
  [/(^|\.)uniregistrymarket\.link$/, 'Uniregistry'],
  [/(^|\.)(eftydns|efty)\.com$/, 'Efty'],
  [/(^|\.)(spaceship)\.net$/, 'Spaceship']
];
const PARKING =
  /(^|\.)(parkingcrew\.net|bodis\.com|above\.com|parklogic\.com|ztomy\.com|voodoo\.com|parkingpage\.namecheap\.com|domainparking\.\w+|dns-parking\.com|sav\.com|fabulous\.com|rookdns\.com|skenzo\.com|smartname\.com|trafficz\.com)$/;

export interface Delegation {
  /** Offered on a marketplace. */
  market?: string;
  /** Earns with advertisements only. */
  parked: boolean;
}

export function delegationOf(nameservers: string[] = []): Delegation {
  for (const [match, market] of MARKETS)
    if (nameservers.some((ns) => match.test(ns))) return { market, parked: true };
  return { parked: nameservers.some((ns) => PARKING.test(ns)) };
}

/** The price on the label of a name that is offered on a marketplace; null when its owner only takes offers. */
export function labelPrice(name: string, market: string, createdAt?: Ms): Cents | null {
  const r = rng(`label:${name}`);
  // HugeDomains and BrandBucket put a price on everything they have.
  if (!/HugeDomains|BrandBucket/.test(market) && !r.chance(0.62)) return null;
  const dollars = clamp(appraise(name, createdAt) * r.float(0.9, 2.6), 195, 25_000_000);
  return askingPrice(dollars) * 100;
}
