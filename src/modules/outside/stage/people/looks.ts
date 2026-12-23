import { clamp, rng } from '@/kernel/rng';
import { saidOf } from './said';
import type { Said } from './said';
import type { Look } from '../types';

/** Everything that makes one person look like themselves, drawn once from their seed. */
export interface Traits {
  height: number;
  /** 0 slim, 1 heavy. */
  build: number;
  /** 1 clearly feminine, 0 clearly masculine proportions. */
  fem: number;
  skin: string;
  lips: string;
  eyes: string;
  hair: string;
  hairStyle: HairStyle;
  beard: 'none' | 'stubble' | 'short' | 'full' | 'moustache';
  glasses: 'none' | 'round' | 'square';
  face: {
    wide: number;
    jaw: number;
    nose: number;
    noseWide: number;
    lips: number;
    brow: number;
    eye: number;
  };
  outfit: Look['outfit'];
  age: Look['age'];
  top: TopKind;
  bottom: 'trousers' | 'skirt' | 'dress';
  colors: { top: string; under: string; bottom: string; shoes: string; tie: string; accent: string };
  tie: boolean;
  shoes: 'sneaker' | 'leather' | 'boot' | 'heel';
  helmet: boolean;
  earrings: boolean;
}

export type HairStyle =
  | 'crop'
  | 'side'
  | 'quiff'
  | 'buzz'
  | 'receding'
  | 'bald'
  | 'curly'
  | 'afro'
  | 'bob'
  | 'long'
  | 'wavy'
  | 'ponytail'
  | 'bun'
  | 'pixie'
  | 'locs';

export type TopKind =
  'tshirt' | 'sweater' | 'hoodie' | 'shirt' | 'blouse' | 'jacket' | 'blazer' | 'robe' | 'coat' | 'work';

/** Undertones that exist, from very light to very dark, each with fitting lips and likely hair. */
export const PEOPLE = [
  {
    skin: '#ebc9b2',
    lips: '#c4776a',
    hair: ['#c9a468', '#8a5a34', '#5b3b26', '#a4512b', '#3a2a20'],
    weight: 3
  },
  { skin: '#e2b899', lips: '#b96a5a', hair: ['#5b3b26', '#3a2a20', '#7a5230', '#2a201b'], weight: 4 },
  { skin: '#d8ad88', lips: '#b0614f', hair: ['#1f1917', '#2a201b', '#3a2a20'], weight: 3 },
  { skin: '#c69673', lips: '#9f5645', hair: ['#1a1513', '#2a201b'], weight: 3 },
  { skin: '#a87a59', lips: '#874a3c', hair: ['#171311', '#241a16'], weight: 3 },
  { skin: '#80583f', lips: '#6b3a32', hair: ['#13100f', '#1d1613'], weight: 3 },
  { skin: '#5e4030', lips: '#532f2a', hair: ['#110e0d', '#181210'], weight: 2 }
] as const;

/** Whom one meets in the streets of a country, very roughly: all kinds everywhere, and not everywhere the same many. */
const MIX: [countries: string, weights: number[]][] = [
  [
    'JM BS BB HT AG DM GD KN LC VC GY BZ NG GH KE UG TZ RW ET SN CI CM CD ZM ZW ZA MZ AO SL LR GM ML BF BJ TG NA BW MW SO SD SS',
    [0.25, 0.3, 0.4, 0.8, 2, 4.5, 4]
  ],
  ['TT SR MU FJ', [0.3, 0.5, 1, 2.5, 3.5, 3, 1.5]],
  ['IN PK BD LK NP', [0.1, 0.6, 1.8, 4, 4.5, 2.5, 0.6]],
  ['CN JP KR TW HK MO SG VN TH MY ID PH KH LA MM MN', [1, 4.5, 5, 1.5, 0.5, 0.1, 0.05]],
  [
    'GB IE DE AT CH NL BE LU DK SE NO FI IS FR PL CZ SK HU SI EE LV LT UA BY RU RO BG',
    [5, 4.5, 1.8, 0.9, 0.7, 0.7, 0.4]
  ],
  ['ES PT IT GR MT CY HR RS BA AL MK ME TR GE AM', [2, 5, 3.8, 1.3, 0.5, 0.3, 0.2]],
  ['SA AE QA KW OM BH JO LB SY IQ IR YE PS IL EG MA DZ TN LY AF', [0.5, 2.2, 4, 3.8, 1.8, 0.6, 0.3]],
  ['MX GT HN SV NI CR PA CO VE EC PE BO PY DO CU PR', [0.7, 2.4, 4, 4, 2.2, 1, 0.5]],
  ['BR', [1.5, 3, 3, 3, 2.5, 2, 1]],
  ['AR UY CL', [2, 4.5, 3.4, 1.2, 0.5, 0.2, 0.1]]
];
const DARK_HAIRED = 'CN JP KR TW HK MO SG VN TH MY ID PH KH LA MM MN IN PK BD LK NP';
const HAIR_THERE = ['#13100f', '#1a1513', '#1f1917', '#2a201b'];

const SOFT = [
  '#e8e3d8',
  '#c9bba4',
  '#2f3b4c',
  '#4a5a4a',
  '#8c4634',
  '#5d7a94',
  '#33363a',
  '#c99a45',
  '#7a4a55',
  '#6d7f6a',
  '#a9b4bb',
  '#b8775a'
];
const SHIRTS = ['#eef0f1', '#dfe7ee', '#f1ede4', '#c9d6e2', '#e8dfd6', '#b9c4cc'];
const SUITS = ['#23272e', '#2b3240', '#3d4046', '#1d1f23', '#4a4540', '#5b5f66', '#33383a'];
const TROUSERS = ['#2b2f36', '#3d4a5c', '#6b6252', '#24262a', '#8a7f6a', '#4b5058'];
/** Two officers on one step wear the same thing. */
const POLICE_BLUE = '#2c3f60';
const JEANS = ['#3a4a62', '#2b3648', '#55677f', '#22262d', '#7a7466'];

export function traitsOf(look: Look): Traits {
  const r = rng(`look:${look.seed}`);
  const { outfit, age } = look;
  const fem =
    look.presents === 'feminine'
      ? r.float(0.85, 1)
      : look.presents === 'masculine'
        ? r.float(0, 0.15)
        : r.float(0.35, 0.65);
  const country = look.country?.toUpperCase() ?? '';
  const mix = country ? MIX.find(([codes]) => codes.includes(country))?.[1] : undefined;
  const drawn = r.weighted(PEOPLE.map((item, i) => ({ item, weight: mix?.[i] ?? item.weight })));
  const people = PEOPLE[look.skin ?? -1] ?? drawn;
  const height = clamp(r.gauss(1.785 - fem * 0.125, 0.055), 1.55, 1.95);
  const build = clamp(r.gauss(age === 'young' ? 0.28 : 0.42, 0.18), 0, 1);

  let hair: string = r.pick<string>(
    country && DARK_HAIRED.includes(country) && look.skin === undefined ? HAIR_THERE : people.hair
  );
  if (age === 'older') hair = r.pick(['#c9c7c2', '#a5a29c', '#8a8680', '#dcdad5', '#77726c']);
  else if (age === 'middle' && r.chance(0.3)) hair = r.pick(['#5a5450', '#6b6560', '#4a4542']);
  const dark = people.skin === '#80583f' || people.skin === '#5e4030' || people.skin === '#a87a59';
  const styles: HairStyle[] =
    fem > 0.6
      ? age === 'older'
        ? ['bob', 'pixie', 'bun', 'wavy', 'curly']
        : dark
          ? ['afro', 'curly', 'locs', 'bun', 'long', 'ponytail', 'buzz']
          : ['long', 'wavy', 'bob', 'ponytail', 'bun', 'pixie', 'long', 'curly']
      : fem > 0.2
        ? ['bob', 'pixie', 'side', 'curly', 'ponytail', 'bun', 'quiff']
        : age === 'older'
          ? ['receding', 'side', 'bald', 'crop', 'receding']
          : dark
            ? ['buzz', 'crop', 'afro', 'locs', 'buzz', 'curly']
            : age === 'middle'
              ? ['side', 'crop', 'receding', 'quiff', 'buzz', 'bald']
              : ['side', 'crop', 'quiff', 'curly', 'buzz', 'side'];
  const hairStyle = r.pick(styles);
  const beard =
    fem > 0.3
      ? 'none'
      : r.weighted([
          { item: 'none' as const, weight: 5 },
          { item: 'stubble' as const, weight: 3 },
          { item: 'short' as const, weight: 2.5 },
          { item: 'full' as const, weight: 1.2 },
          { item: 'moustache' as const, weight: age === 'older' ? 1.2 : 0.4 }
        ]);
  const glasses = r.chance(age === 'older' ? 0.5 : age === 'middle' ? 0.32 : 0.22)
    ? r.pick(['round', 'square'] as const)
    : 'none';

  const suit = r.pick(SUITS);
  const top: TopKind = {
    casual: () => r.pick<TopKind>(['tshirt', 'sweater', 'hoodie', 'shirt', 'tshirt']),
    smart: () =>
      r.pick<TopKind>(
        fem > 0.6 ? ['blouse', 'blazer', 'sweater', 'blouse'] : ['shirt', 'blazer', 'sweater', 'shirt']
      ),
    suit: (): TopKind => 'jacket',
    robe: (): TopKind => 'robe',
    apron: () => r.pick<TopKind>(['tshirt', 'shirt']),
    hi_vis: (): TopKind => 'work',
    medic: (): TopKind => 'work',
    police: (): TopKind => 'work',
    uniform: (): TopKind => 'work',
    lab: (): TopKind => 'coat'
  }[outfit]();
  const bottom: Traits['bottom'] =
    fem > 0.8 && outfit === 'casual' && r.chance(0.22)
      ? 'dress'
      : fem > 0.8 && (outfit === 'smart' || outfit === 'suit') && r.chance(0.35)
        ? 'skirt'
        : 'trousers';
  const formal = outfit === 'suit' || outfit === 'robe';
  const traits: Traits = {
    height,
    build,
    fem,
    skin: people.skin,
    lips: people.lips,
    eyes: r.pick(
      dark ? ['#3b2417', '#2c1b12'] : ['#4a6a7a', '#5b7a52', '#5a3a22', '#3b2417', '#6a8a9a', '#4a3020']
    ),
    hair,
    hairStyle,
    beard,
    glasses,
    face: {
      wide: r.float(0.94, 1.06),
      jaw: r.float(0.85, 1.1) * (1.06 - fem * 0.16),
      nose: r.float(0.8, 1.2),
      noseWide: r.float(0.85, 1.2) * (dark ? 1.18 : 1),
      lips: r.float(0.8, 1.15) * (dark ? 1.25 : 1) * (0.9 + fem * 0.25),
      brow: r.float(0.8, 1.2) * (1.2 - fem * 0.45),
      eye: r.float(0.94, 1.07) * (0.98 + fem * 0.07)
    },
    outfit,
    age,
    top,
    bottom,
    colors: {
      top:
        formal || top === 'jacket'
          ? outfit === 'robe'
            ? '#17181b'
            : suit
          : top === 'shirt' || top === 'blouse'
            ? r.pick([...SHIRTS, ...SOFT.slice(2, 6)])
            : top === 'blazer'
              ? r.pick([...SUITS, '#6b5d4a', '#4a5a52'])
              : top === 'coat'
                ? '#f0f1ef'
                : top === 'work'
                  ? outfit === 'hi_vis' || outfit === 'medic'
                    ? r.pick(['#2b3340', '#3a4048', '#4a5260'])
                    : outfit === 'police'
                      ? POLICE_BLUE
                      : r.pick(['#26344a', '#dfe5ea', '#2f3a33', '#3b3f45'])
                  : r.pick(SOFT),
      under: r.pick(
        outfit === 'suit' || outfit === 'robe' ? SHIRTS.slice(0, 4) : [...SHIRTS, '#2b2f36', '#d9d2c4']
      ),
      bottom:
        outfit === 'suit'
          ? suit
          : outfit === 'casual' || outfit === 'apron'
            ? r.pick(JEANS)
            : outfit === 'police'
              ? '#1c222d'
              : r.pick(TROUSERS),
      shoes: '#2a211c',
      tie: r.pick(['#5a2328', '#23395c', '#2f4a3c', '#7a5a2c', '#3a3d45', '#6b2f45']),
      accent: r.pick(['#33423a', '#8a4a38', '#2b2f33', '#a88a58', '#41566b'])
    },
    tie:
      outfit === 'suit'
        ? fem < 0.5 && r.chance(0.72)
        : outfit === 'police' || (outfit === 'uniform' && r.chance(0.4)),
    shoes:
      outfit === 'casual' || outfit === 'apron'
        ? 'sneaker'
        : outfit === 'hi_vis' || outfit === 'medic'
          ? 'boot'
          : fem > 0.8 && r.chance(0.5)
            ? 'heel'
            : 'leather',
    helmet: outfit === 'hi_vis' && r.chance(0.55),
    earrings: fem > 0.6 && r.chance(0.5)
  };
  return dressed(traits, look.hair ? { hairStyle: look.hair as HairStyle } : saidOf(look.words));
}

/** What has been said about somebody wins over what was drawn for them. Working clothes keep their cut. */
function dressed(traits: Traits, said: Said): Traits {
  const own = traits.outfit === 'casual' || traits.outfit === 'smart' || traits.outfit === 'suit';
  const dyed = own || traits.outfit === 'uniform' || traits.outfit === 'apron';
  const { colors } = traits;
  return {
    ...traits,
    top: (own && said.top) || traits.top,
    bottom: (own && said.bottom) || traits.bottom,
    hair: said.hair ?? traits.hair,
    hairStyle: said.hairStyle ?? traits.hairStyle,
    beard: traits.fem > 0.6 ? 'none' : (said.beard ?? traits.beard),
    glasses: said.glasses ?? traits.glasses,
    // Without a jacket the tie is only there when somebody has seen it.
    tie: said.tie ? own || traits.tie : traits.tie && !(own && said.top && said.top !== 'jacket'),
    colors: {
      ...colors,
      top: (dyed && said.topColor) || colors.top,
      bottom: (own && said.bottomColor) || colors.bottom,
      tie: said.tie ?? colors.tie,
      accent: (traits.outfit === 'apron' && said.apron) || colors.accent
    }
  };
}
