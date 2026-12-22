/** What Google answers by itself, above the results. Pure parsing here; whatever needs the world is fetched by the card. */
export type Answer =
  | { kind: 'calc'; expression: string; value: number }
  | { kind: 'unit'; amount: number; from: Unit; to: Unit; value: number }
  | { kind: 'currency'; amount: number; from: string; to: string }
  | { kind: 'time'; place: string }
  | { kind: 'weather'; place: string }
  | { kind: 'stock'; name: string };

export interface Unit {
  id: string;
  name: string;
  measure: Measure;
}
export type Measure =
  | 'Length'
  | 'Mass'
  | 'Volume'
  | 'Temperature'
  | 'Time'
  | 'Speed'
  | 'Area'
  | 'Digital Storage'
  | 'Energy'
  | 'Power';

/** Factor to the base unit of the measure, plural name, and the words people type. */
const TABLE: Record<Measure, [factor: number, name: string, words: string][]> = {
  Length: [
    [1, 'Meters', 'm meter meters metre metres'],
    [1000, 'Kilometers', 'km kilometer kilometers kilometre kilometres'],
    [0.01, 'Centimeters', 'cm centimeter centimeters centimetre centimetres'],
    [0.001, 'Millimeters', 'mm millimeter millimeters'],
    [1609.344, 'Miles', 'mi mile miles'],
    [0.9144, 'Yards', 'yd yard yards'],
    [0.3048, 'Feet', 'ft foot feet'],
    [0.0254, 'Inches', 'in inch inches'],
    [1852, 'Nautical miles', 'nmi']
  ],
  Mass: [
    [1, 'Kilograms', 'kg kilo kilos kilogram kilograms'],
    [0.001, 'Grams', 'g gram grams'],
    [1e-6, 'Milligrams', 'mg milligram milligrams'],
    [1000, 'Metric tons', 't tonne tonnes ton tons'],
    [0.45359237, 'Pounds', 'lb lbs pound pounds'],
    [0.028349523125, 'Ounces', 'oz ounce ounces'],
    [6.35029318, 'Stones', 'st stone stones']
  ],
  Volume: [
    [1, 'Liters', 'l liter liters litre litres'],
    [0.001, 'Milliliters', 'ml milliliter milliliters'],
    [3.785411784, 'US gallons', 'gal gallon gallons'],
    [0.946352946, 'US quarts', 'qt quart quarts'],
    [0.473176473, 'US pints', 'pt pint pints'],
    [0.2365882365, 'US cups', 'cup cups'],
    [0.0147867648, 'US tablespoons', 'tbsp tablespoon tablespoons'],
    [0.0049289216, 'US teaspoons', 'tsp teaspoon teaspoons']
  ],
  Temperature: [
    [1, 'Degrees Celsius', 'c °c celsius'],
    [1, 'Degrees Fahrenheit', 'f °f fahrenheit'],
    [1, 'Kelvins', 'k kelvin kelvins']
  ],
  Time: [
    [1, 'Seconds', 's sec secs second seconds'],
    [60, 'Minutes', 'min mins minute minutes'],
    [3600, 'Hours', 'h hr hrs hour hours'],
    [86_400, 'Days', 'd day days'],
    [604_800, 'Weeks', 'week weeks'],
    [31_557_600, 'Years', 'year years yr yrs']
  ],
  Speed: [
    [1, 'Meters per second', 'm/s mps'],
    [1 / 3.6, 'Kilometers per hour', 'km/h kmh kph'],
    [0.44704, 'Miles per hour', 'mph mi/h'],
    [1852 / 3600, 'Knots', 'kn knot knots']
  ],
  Area: [
    [1, 'Square meters', 'm2 m² sqm'],
    [1e6, 'Square kilometers', 'km2 km²'],
    [0.09290304, 'Square feet', 'ft2 ft² sqft'],
    [4046.8564224, 'Acres', 'acre acres'],
    [10_000, 'Hectares', 'ha hectare hectares']
  ],
  'Digital Storage': [
    [1, 'Bytes', 'b byte bytes'],
    [1e3, 'Kilobytes', 'kb kilobyte kilobytes'],
    [1e6, 'Megabytes', 'mb megabyte megabytes'],
    [1e9, 'Gigabytes', 'gb gigabyte gigabytes'],
    [1e12, 'Terabytes', 'tb terabyte terabytes'],
    [1024, 'Kibibytes', 'kib'],
    [1024 ** 2, 'Mebibytes', 'mib'],
    [1024 ** 3, 'Gibibytes', 'gib'],
    [1024 ** 4, 'Tebibytes', 'tib']
  ],
  Energy: [
    [1, 'Joules', 'j joule joules'],
    [1000, 'Kilojoules', 'kj'],
    [3.6e6, 'Kilowatt hours', 'kwh'],
    [4184, 'Kilocalories', 'kcal calories calorie'],
    [1055.05585262, 'British thermal units', 'btu btus']
  ],
  Power: [
    [1, 'Watts', 'w watt watts'],
    [1000, 'Kilowatts', 'kw kilowatt kilowatts'],
    [1e6, 'Megawatts', 'mw megawatt megawatts'],
    [745.6998715822702, 'Horsepower', 'hp horsepower']
  ]
};

const units = new Map<string, Unit & { factor: number }>();
const byWord = new Map<string, Unit & { factor: number }>();
for (const [measure, rows] of Object.entries(TABLE) as [Measure, (typeof TABLE)[Measure]][])
  for (const [factor, name, words] of rows) {
    const list = words.split(' ');
    const unit = { id: list[0], name, measure, factor };
    units.set(`${measure}:${list[0]}`, unit);
    for (const word of list) if (!byWord.has(word)) byWord.set(word, unit);
  }

export const MEASURES = Object.keys(TABLE) as Measure[];
export const unitsOf = (measure: Measure): Unit[] =>
  [...units.values()]
    .filter((unit) => unit.measure === measure)
    .map(({ id, name }) => ({ id, name, measure }));

const toCelsius = (value: number, id: string): number =>
  id === 'f' ? ((value - 32) * 5) / 9 : id === 'k' ? value - 273.15 : value;
const fromCelsius = (value: number, id: string): number =>
  id === 'f' ? (value * 9) / 5 + 32 : id === 'k' ? value + 273.15 : value;

export function convert(value: number, from: Unit, to: Unit): number {
  if (from.measure === 'Temperature') return fromCelsius(toCelsius(value, from.id), to.id);
  const a = units.get(`${from.measure}:${from.id}`)?.factor ?? 1;
  const b = units.get(`${to.measure}:${to.id}`)?.factor ?? 1;
  return (value * a) / b;
}

/* ---------------------------------------------------- calculator -------------------------------------------------- */

type Token = number | string;
const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  ln: Math.log,
  log: Math.log10,
  abs: Math.abs,
  exp: Math.exp,
  round: Math.round
};

function tokens(text: string): Token[] | null {
  const list: Token[] = [];
  const pattern = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+)|([a-z]+)|(\*\*|[-+*/^%()!]))/gy;
  let at = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    at = pattern.lastIndex;
    if (match[1]) list.push(Number(match[1]));
    else list.push(match[2] ?? match[3].replace('**', '^'));
  }
  return text.slice(at).trim() ? null : list;
}

const factorial = (n: number): number =>
  n < 0 || n > 170 || !Number.isInteger(n) ? NaN : n < 2 ? 1 : n * factorial(n - 1);

/** Evaluates arithmetic the way a calculator does. Null for anything that is not arithmetic. */
export function calculate(input: string): number | null {
  const text = input
    .toLowerCase()
    .replace(/,(?=\d{3}\b)/g, '')
    .replace(/[×x](?=\s*[\d(.])/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/(\d)\s*%\s*of\s+/g, '$1/100*')
    .replace(/=\s*$/, '');
  const list = tokens(text);
  if (!list?.length) return null;
  let at = 0;
  const peek = (): Token | undefined => list[at];
  const fail = (): never => {
    throw new Error('not arithmetic');
  };

  const atom = (): number => {
    const token = list[at++];
    if (typeof token === 'number') return token;
    if (token === '(') {
      const value = sum();
      return list[at++] === ')' ? value : fail();
    }
    if (token === 'pi') return Math.PI;
    if (token === 'e') return Math.E;
    if (typeof token === 'string' && token in FUNCTIONS) return FUNCTIONS[token](atom());
    return fail();
  };
  const postfix = (): number => {
    let value = atom();
    for (;;) {
      const token = peek();
      const next = list[at + 1];
      if (token === '!') value = factorial(value);
      // '20 %' is a share unless another number follows, then it is a remainder.
      else if (token === '%' && typeof next !== 'number' && next !== '(') value /= 100;
      else return value;
      at++;
    }
  };
  const power = (): number => {
    const base = postfix();
    if (peek() !== '^') return base;
    at++;
    return base ** unary();
  };
  const unary = (): number => {
    if (peek() === '-') return (at++, -unary());
    if (peek() === '+') return (at++, unary());
    return power();
  };
  const product = (): number => {
    let value = unary();
    for (let op = peek(); op === '*' || op === '/' || op === '%' || op === '('; op = peek()) {
      if (op !== '(') at++;
      const right = unary();
      value = op === '/' ? value / right : op === '%' ? value % right : value * right;
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    for (let op = peek(); op === '+' || op === '-'; op = peek()) {
      at++;
      const right = product();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  };

  try {
    const value = sum();
    return at === list.length ? value : null;
  } catch {
    return null;
  }
}

/** Twelve significant digits hide the noise of binary fractions. */
export const showNumber = (value: number): string => {
  if (Number.isNaN(value)) return 'Error';
  if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
  const rounded = Number(value.toPrecision(12));
  return Math.abs(rounded) >= 1e15 || (rounded !== 0 && Math.abs(rounded) < 1e-7)
    ? rounded.toExponential().replace('e+', 'e')
    : String(rounded);
};

/* ------------------------------------------------------ questions ------------------------------------------------ */

const CURRENCIES: Record<string, string> = {
  usd: 'USD',
  dollar: 'USD',
  dollars: 'USD',
  $: 'USD',
  eur: 'EUR',
  euro: 'EUR',
  euros: 'EUR',
  '€': 'EUR',
  gbp: 'GBP',
  pounds: 'GBP',
  '£': 'GBP',
  jpy: 'JPY',
  yen: 'JPY',
  '¥': 'JPY',
  cny: 'CNY',
  yuan: 'CNY',
  rmb: 'CNY',
  inr: 'INR',
  rupee: 'INR',
  rupees: 'INR',
  chf: 'CHF',
  francs: 'CHF',
  cad: 'CAD',
  aud: 'AUD',
  jmd: 'JMD',
  krw: 'KRW',
  won: 'KRW',
  brl: 'BRL',
  reais: 'BRL',
  mxn: 'MXN',
  pesos: 'MXN',
  sek: 'SEK',
  nok: 'NOK',
  dkk: 'DKK',
  pln: 'PLN',
  try: 'TRY',
  lira: 'TRY',
  ngn: 'NGN',
  naira: 'NGN',
  zar: 'ZAR',
  rand: 'ZAR',
  btc: 'BTC',
  bitcoin: 'BTC',
  eth: 'ETH'
};
export const CURRENCY_NAMES: Record<string, string> = {
  USD: 'United States Dollar',
  EUR: 'Euro',
  GBP: 'British Pound',
  JPY: 'Japanese Yen',
  CNY: 'Chinese Yuan',
  INR: 'Indian Rupee',
  CHF: 'Swiss Franc',
  CAD: 'Canadian Dollar',
  AUD: 'Australian Dollar',
  JMD: 'Jamaican Dollar',
  KRW: 'South Korean won',
  BRL: 'Brazilian Real',
  MXN: 'Mexican Peso',
  SEK: 'Swedish Krona',
  NOK: 'Norwegian Krone',
  DKK: 'Danish Krone',
  PLN: 'Polish złoty',
  TRY: 'Turkish Lira',
  NGN: 'Nigerian Naira',
  ZAR: 'South African Rand',
  BTC: 'Bitcoin',
  ETH: 'Ether'
};

/** The kind of question a search is, if Google has an answer of its own for it. */
export function answerFor(query: string): Answer | null {
  const q = query
    .trim()
    .toLowerCase()
    .replace(/[?!]+$/, '')
    .replace(/\s+/g, ' ');
  if (!q || q.length > 120) return null;

  const conversion =
    /^(?:convert |how (?:many|much) (?:is |are )?)?([$€£¥])?\s*(-?[\d.,]+)?\s*([a-z°/²$€£¥]+[23²]?)?\s+(?:to|in|into|=)\s+([a-z°/²$€£¥]+[23²]?)$/.exec(
      q
    );
  if (conversion) {
    const [, sign, number, left = '', right] = conversion;
    const amount = number ? Number(number.replace(/,/g, '')) : 1;
    const from = byWord.get(left);
    const to = byWord.get(right);
    if (Number.isFinite(amount)) {
      if (!sign && from && to && from.measure === to.measure && from !== to)
        return { kind: 'unit', amount, from, to, value: convert(amount, from, to) };
      const money = CURRENCIES[sign ?? left];
      const into = CURRENCIES[right];
      if (money && into && money !== into) return { kind: 'currency', amount, from: money, to: into };
    }
  }

  const time =
    /^(?:what(?:'s| is)? the )?(?:current |local )?time(?: is it)?(?: right)?(?: now)?(?: in (.+))?$/.exec(q);
  if (time || /^what time is it(?: now| right now)?$/.test(q))
    return { kind: 'time', place: time?.[1] ?? '' };
  const clock = /^what time is it (?:right now )?in (.+)$/.exec(q);
  if (clock) return { kind: 'time', place: clock[1] };

  const weather =
    /^(?:what(?:'s| is) the )?(?:weather|forecast|temperature)(?: forecast| today| tomorrow| this week| now)*(?:(?: (?:in|for|at))? (.+))?$/.exec(
      q
    ) ?? /^(.+?) (?:weather|weather forecast|forecast)(?: today| tomorrow)?$/.exec(q);
  if (weather && !/\b(app|channel|api|report template|girl|station|radar|vs)\b/.test(q))
    return { kind: 'weather', place: weather[1] ?? '' };

  const stock =
    /^(?:\$?([a-z.]{1,24}(?: [a-z.&]{2,16}){0,2})) (?:stock|share|shares)(?: price| quote| today)*$/.exec(q);
  if (stock) return { kind: 'stock', name: stock[1] };

  if (/\d/.test(q) && /[-+*/^%x×÷!(]|\b(sqrt|sin|cos|tan|ln|log|of)\b/.test(q)) {
    const expression = q.replace(/^(?:what is|calculate|how much is) /, '');
    // A date, a phone number or '24/7' is not a sum.
    if (!/^\d{1,4}[-/]\d{1,2}([-/]\d{1,4})?$|^[-\d() ]*555-\d{4}$/.test(expression)) {
      const value = calculate(expression);
      if (value !== null) return { kind: 'calc', expression, value };
    }
  }
  return null;
}
