import type { Cents } from '@/contracts/common';

/* What a paycheck consists of. Federal figures for 2026, single filers; later years use them until new ones are out. */

const YEAR = 26;
const STANDARD_DEDUCTION: Cents = 1_610_000;
type Bracket = [upTo: Cents, rate: number];
const FEDERAL: Bracket[] = [
  [1_240_000, 0.1],
  [5_040_000, 0.12],
  [10_570_000, 0.22],
  [20_177_500, 0.24],
  [25_622_500, 0.32],
  [64_060_000, 0.35],
  [Infinity, 0.37]
];
export const SOCIAL_SECURITY_CAP: Cents = 18_450_000;
const ADDITIONAL_MEDICARE_FROM: Cents = 20_000_000;
const UNEMPLOYMENT_CAP: Cents = 700_000;

interface StateRules {
  name: string;
  brackets: Bracket[];
  deduction: Cents;
  /** Paid by the employee: disability, family leave. */
  insurance: number;
  insuranceName?: string;
  /** What a new employer pays into the state's unemployment fund, and up to which wages. */
  unemployment: number;
  unemploymentCap: Cents;
}
const flat = (rate: number): Bracket[] => [[Infinity, rate]];
const state = (
  name: string,
  brackets: Bracket[],
  unemployment: number,
  cap: number,
  extra: Partial<StateRules> = {}
): StateRules => ({
  name,
  brackets,
  deduction: 0,
  insurance: 0,
  unemployment,
  unemploymentCap: cap * 100,
  ...extra
});

/** Withholding by state, for the states most people in this line of work live in. The others use the average. */
export const STATES: Record<string, StateRules> = {
  CA: state(
    'California',
    [
      [1_107_900, 0.01],
      [2_626_400, 0.02],
      [4_145_200, 0.04],
      [5_754_200, 0.06],
      [7_272_400, 0.08],
      [37_147_900, 0.093],
      [44_577_100, 0.103],
      [74_295_300, 0.113],
      [Infinity, 0.123]
    ],
    0.035,
    7_000,
    { deduction: 570_600, insurance: 0.013, insuranceName: 'California SDI' }
  ),
  NY: state(
    'New York',
    [
      [850_000, 0.04],
      [1_170_000, 0.045],
      [1_390_000, 0.0525],
      [8_065_000, 0.055],
      [21_540_000, 0.06],
      [107_755_000, 0.0685],
      [Infinity, 0.0965]
    ],
    0.041,
    13_000,
    { deduction: 800_000, insurance: 0.00432, insuranceName: 'New York PFL' }
  ),
  TX: state('Texas', flat(0), 0.027, 9_000),
  FL: state('Florida', flat(0), 0.027, 7_000),
  WA: state('Washington', flat(0), 0.0125, 72_800, {
    insurance: 0.0123,
    insuranceName: 'Washington PFML and WA Cares'
  }),
  NV: state('Nevada', flat(0), 0.0295, 43_700),
  TN: state('Tennessee', flat(0), 0.027, 7_000),
  MA: state('Massachusetts', flat(0.05), 0.0242, 15_000, {
    insurance: 0.0046,
    insuranceName: 'Massachusetts PFML'
  }),
  IL: state('Illinois', flat(0.0495), 0.0395, 13_900),
  CO: state('Colorado', flat(0.044), 0.017, 27_200, {
    deduction: 1_610_000,
    insurance: 0.0044,
    insuranceName: 'Colorado FAMLI'
  }),
  GA: state('Georgia', flat(0.0519), 0.027, 9_500, { deduction: 1_200_000 }),
  NC: state('North Carolina', flat(0.0399), 0.01, 32_600, { deduction: 1_275_000 }),
  PA: state('Pennsylvania', flat(0.0307), 0.03822, 10_000),
  MI: state('Michigan', flat(0.0425), 0.027, 9_000),
  AZ: state('Arizona', flat(0.025), 0.02, 8_000, { deduction: 1_610_000 }),
  UT: state('Utah', flat(0.045), 0.012, 48_900),
  OH: state(
    'Ohio',
    [
      [2_605_000, 0],
      [Infinity, 0.0275]
    ],
    0.027,
    9_000
  ),
  NJ: state(
    'New Jersey',
    [
      [2_000_000, 0.014],
      [3_500_000, 0.0175],
      [4_000_000, 0.035],
      [7_500_000, 0.05525],
      [50_000_000, 0.0637],
      [Infinity, 0.0897]
    ],
    0.031,
    43_300
  ),
  VA: state(
    'Virginia',
    [
      [300_000, 0.02],
      [500_000, 0.03],
      [1_700_000, 0.05],
      [Infinity, 0.0575]
    ],
    0.0273,
    8_000,
    { deduction: 875_000 }
  ),
  OR: state(
    'Oregon',
    [
      [440_000, 0.0475],
      [1_105_000, 0.0675],
      [12_500_000, 0.0875],
      [Infinity, 0.099]
    ],
    0.024,
    54_300
  ),
  MN: state(
    'Minnesota',
    [
      [3_257_000, 0.0535],
      [10_699_000, 0.068],
      [19_875_000, 0.0785],
      [Infinity, 0.0985]
    ],
    0.015,
    43_000,
    { deduction: 1_495_000 }
  )
};
const AVERAGE = state('State', flat(0.045), 0.027, 10_000, { deduction: 1_000_000 });
export const stateRules = (code: string): StateRules => STATES[code.toUpperCase()] ?? AVERAGE;

const inBrackets = (taxable: Cents, brackets: Bracket[]): Cents => {
  let tax = 0;
  let from = 0;
  for (const [upTo, rate] of brackets) {
    if (taxable <= from) break;
    tax += (Math.min(taxable, upTo) - from) * rate;
    from = upTo;
  }
  return tax;
};
/** The part of these wages that still falls under a yearly cap. */
const under = (cap: Cents, soFar: Cents, wages: Cents): Cents => Math.max(0, Math.min(wages, cap - soFar));

export interface PayInput {
  /** This period, before anything is taken off. */
  grossCents: Cents;
  /** Wages of the same year before this paycheck. */
  yearToDateCents: Cents;
  state: string;
  /** Health premium and the like: taken off before taxes. */
  preTaxCents?: Cents;
  /** Traditional 401(k): before income tax, not before Social Security. */
  retirementCents?: Cents;
}
export interface PayLine {
  label: string;
  cents: Cents;
}
export interface Paycheck {
  grossCents: Cents;
  /** Taken off the employee's pay. */
  taxes: PayLine[];
  deductions: PayLine[];
  netCents: Cents;
  /** On top, paid by the company. */
  employerTaxes: PayLine[];
}

const sum = (lines: PayLine[]): Cents => lines.reduce((total, { cents }) => total + cents, 0);
export { sum as sumLines };
const line = (label: string, cents: number): PayLine => ({ label, cents: Math.round(cents) });

/** One biweekly paycheck of an employee in the United States. */
export function paycheck({
  grossCents,
  yearToDateCents,
  state: code,
  preTaxCents = 0,
  retirementCents = 0
}: PayInput): Paycheck {
  const rules = stateRules(code);
  const wages = Math.max(0, grossCents - preTaxCents);
  const taxable = Math.max(0, wages - retirementCents);
  const yearly = (deduction: Cents): Cents => Math.max(0, taxable * YEAR - deduction);
  const taxes = [
    line('Federal Income Tax', inBrackets(yearly(STANDARD_DEDUCTION), FEDERAL) / YEAR),
    line('Social Security', under(SOCIAL_SECURITY_CAP, yearToDateCents, wages) * 0.062),
    line('Medicare', wages * 0.0145),
    line(
      'Additional Medicare',
      Math.max(0, Math.min(wages, yearToDateCents + wages - ADDITIONAL_MEDICARE_FROM)) * 0.009
    ),
    line(`${rules.name} Withholding Tax`, inBrackets(yearly(rules.deduction), rules.brackets) / YEAR),
    line(rules.insuranceName ?? 'State insurance', wages * rules.insurance)
  ].filter(({ cents }) => cents > 0);
  const deductions = [line('Medical insurance', preTaxCents), line('401(k)', retirementCents)].filter(
    ({ cents }) => cents > 0
  );
  const employerTaxes = [
    line('Social Security', under(SOCIAL_SECURITY_CAP, yearToDateCents, wages) * 0.062),
    line('Medicare', wages * 0.0145),
    line('FUTA', under(UNEMPLOYMENT_CAP, yearToDateCents, wages) * 0.006),
    line(`${rules.name} SUTA`, under(rules.unemploymentCap, yearToDateCents, wages) * rules.unemployment)
  ].filter(({ cents }) => cents > 0);
  return {
    grossCents,
    taxes,
    deductions,
    netCents: Math.max(0, grossCents - sum(taxes) - sum(deductions)),
    employerTaxes
  };
}

/** What somebody with this salary costs the company in a year, roughly, taxes included. */
export const loadedCost = (salaryCents: Cents): Cents =>
  Math.round(
    salaryCents + Math.min(salaryCents, SOCIAL_SECURITY_CAP) * 0.062 + salaryCents * 0.0145 + 28_000
  );

/* ------------------------------------------------------ the going rate ------------------------------------------- */

/** What the skills of the trade pay per year in the United States, mid level. */
const GOING_RATE: Record<string, number> = {
  'ml-research': 205_000,
  data: 152_000,
  infra: 168_000,
  backend: 160_000,
  frontend: 148_000,
  design: 132_000,
  sales: 112_000,
  marketing: 104_000,
  support: 58_000,
  legal: 178_000,
  finance: 124_000,
  people: 98_000,
  operations: 82_000
};
export const SKILLS = Object.keys(GOING_RATE);

const TITLE_SKILL: [RegExp, string][] = [
  [/machine learning|\bml\b|\bai\b|research|scientist|deep learning|\bllm\b/, 'ml-research'],
  [/data|analytic|labell?er|annotat/, 'data'],
  [
    /infra|devops|\bsre\b|reliability|platform|network|sysadmin|system admin|security|cloud|hardware/,
    'infra'
  ],
  [/front.?end|\bui\b|web develop|mobile|android|\bios\b/, 'frontend'],
  [/design|\bux\b|creative|illustrat|brand/, 'design'],
  [/engineer|developer|programmer|software|back.?end|full.?stack|\bcto\b/, 'backend'],
  [/support|success|service|help ?desk|community/, 'support'],
  [/sales|account exec|business develop|partnership/, 'sales'],
  [/market|growth|content|social media|copywrit|\bpr\b|communicat|\bcmo\b/, 'marketing'],
  [/legal|counsel|lawyer|attorney|complian|paralegal/, 'legal'],
  [/financ|account|bookkeep|controller|\bcfo\b/, 'finance'],
  [/recruit|people|human resources|\bhr\b|talent/, 'people']
];
/** The skill a job is mainly about. */
export function skillOf(title: string, department = ''): string {
  for (const text of [title.toLowerCase(), department.toLowerCase()])
    for (const [pattern, skill] of TITLE_SKILL) if (pattern.test(text)) return skill;
  return 'operations';
}

const SENIORITY: [RegExp, number][] = [
  [/\bintern\b|working student|trainee/, 0.45],
  [/chief|\bc[tfoem]o\b|\bvp\b|vice president/, 1.9],
  [/head of|director/, 1.6],
  [/principal|staff|lead\b|manager/, 1.4],
  [/senior|\bsr\b/, 1.22],
  [/junior|\bjr\b|associate|entry|graduate/, 0.72],
  [/assistant/, 0.62]
];
export function seniorityOf(title: string): number {
  const text = title.toLowerCase();
  return SENIORITY.find(([pattern]) => pattern.test(text))?.[1] ?? 1;
}

/** Pay for skilled work next to what the same work brings in the United States, roughly. */
const PAY_LEVEL = Object.fromEntries(
  Object.entries({
    1.05: 'Switzerland',
    0.72: 'Australia|Israel|Denmark',
    0.66: 'Canada|Ireland|Germany|Netherlands|The Netherlands|Norway|Singapore|Luxembourg',
    0.6: 'United Kingdom|UK|England|Scotland|Wales|Belgium|Austria|Hong Kong|New Zealand|United Arab Emirates|UAE|Iceland',
    0.54: 'France|Sweden|Finland|Qatar|Saudi Arabia',
    0.42: 'Japan|South Korea|Italy|Spain|Kuwait|Bahrain',
    0.35: 'China|Taiwan|Poland|Czechia|Czech Republic|Estonia|Slovenia|Portugal|Bahamas|The Bahamas|Cyprus|Malta',
    0.28: 'Greece|Hungary|Romania|Croatia|Bulgaria|Slovakia|Lithuania|Latvia|Serbia|Chile|Uruguay|South Africa|Barbados|Cayman Islands',
    0.23: 'Mexico|Costa Rica|Panama|Brazil|Argentina|Turkey|Türkiye|Malaysia|Russia|Ukraine|Trinidad and Tobago',
    0.17: 'Jamaica|Thailand|Colombia|Peru|Dominican Republic|Ecuador|Belize|Guyana|Saint Lucia|Grenada|India|Vietnam|Morocco|Tunisia|Jordan|Georgia|Armenia',
    0.12: 'Philippines|Indonesia|Kenya|Guatemala|Honduras|El Salvador|Bolivia|Egypt|Sri Lanka|Haiti',
    0.09: 'Nigeria|Ghana|Pakistan|Bangladesh|Nepal|Ethiopia|Uganda|Tanzania|Cambodia|Senegal|Rwanda'
  }).flatMap(([level, names]) => names.split('|').map((name) => [name.toLowerCase(), Number(level)]))
);
/** 'Kingston, Jamaica', 'Oakland, CA'. Without a country it is the United States, where most postings here are from. */
export function payLevel(place = ''): number {
  const parts = place.replace(/\(.*?\)/g, '').split(',');
  const country = parts.at(-1)!.trim();
  const known = PAY_LEVEL[country.toLowerCase()];
  if (known) return known;
  return parts.length < 2 || /^[A-Z]{2}$|united states|^usa?$/i.test(country) ? 1 : 0.3;
}
/** What a job like this usually pays per year, there. */
export const goingRate = (title: string, department = '', place = ''): Cents => {
  const dollars = GOING_RATE[skillOf(title, department)] * seniorityOf(title) * payLevel(place);
  return Math.round(dollars / 500) * 50_000;
};
