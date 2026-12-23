import { z } from 'zod';
import { brain } from '@/brain';
import { clock } from '@/kernel/clock';
import { lookUp } from '@/world/lookup';
import { sheetOf } from './index';
import { unitsOf } from './money';
import { abroad } from './state';
import type { Form, Sheet } from './types';

/** Countries nobody wrote a sheet for: worked out once when somebody asks, with a look into the net, and kept. */

const CODES =
  'AD AF AG AL AM AO AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TW TZ UA UG UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW GI IM JE GG BM VG'.split(
    ' '
  );
const names = new Intl.DisplayNames('en', { type: 'region' });
export const countryName = (code: string): string => names.of(code) ?? code;
/** Every country without a sheet written by hand. */
export const otherCountries = (): { id: string; name: string }[] =>
  CODES.filter((code) => !sheetOf(code) || abroad.get().learned[code])
    .map((id) => ({ id, name: countryName(id) }))
    .sort((a, b) => a.name.localeCompare(b.name));

const SYSTEM = `You know company law and taxes of every country and fill in one sheet about founding and keeping a small company in one of them: the rules of a game that wants to be true to life. Use the notes from the web first, then what you know. All sums are in the money of that country, whole units, without tax. The sheet is always complete, also when the notes are empty: you know these countries, so give your best figure for every number, of the size it really has there. 0 stands only where something really costs nothing or does not exist. Every text is a plain statement for the founder. Doubt has one place, the list under open; words like "not verified", "unknown" or "check with" stand nowhere. Short plain English, native names of forms and offices where people there use them.
- currency: ISO code.
- form: the limited company a young company takes there. short: what people say (d.o.o., AS, Oy). ending: only the letters behind the name. owned_like: "LLC" for a private limited liability company with parts, "C Corporation" for one with shares.
- fees: what a founder pays until it exists, each with what for. With notary or lawyer if the law wants one.
- capital_least: the least share capital, 0 when there is none. capital_paid: which part of it has to be paid in before the registration, 0 to 1.
- register, tax_office: names of the two offices. register_days, tax_days: calendar days each really takes.
- words: up to six words a company name may not hold without a permission.
- who: one or two sentences: who may found it, whether one person is enough, whether somebody from the country is needed.
- needs: under six words, what a founder from abroad needs ("Passport, address, tax number").
- local_person: true when somebody living there has to be director or agent; local_person_fee: what a firm takes for it a year.
- address_fee: what an office that takes the mail in costs a year, never 0.
- register_number, tax_number, tax_number_long: how the two numbers are called there.
- papers: what the certificate, the articles, the register extract and the proof of good standing are called.
- profit_rate 0 to 1 with profit_text; sales tax with rate and threshold (0 rate when there is none); social_text: what employers pay on top.
- yearly_title, yearly_due (MM-DD of the year after), yearly_fee, yearly_late (sum), yearly_late_text, months_until_struck_off. tax_due (MM-DD of the year after), tax_late, tax_late_text.
- banks: one or two real banks that take young companies, days, one short sentence each, in_person.
- stripe: whether Stripe opens accounts for companies of that country; cards_text: one or two sentences, what takes cards there.
- open: up to four things you are least sure of, each only named, in two to five words ("price of the notary", "fine for a late return").`;
const Learned = z.object({
  currency: z.string(),
  form: z.object({
    short: z.string(),
    long: z.string(),
    ending: z.string(),
    owned_like: z.enum(['LLC', 'C Corporation'])
  }),
  fees: z.array(z.object({ label: z.string(), units: z.number() })),
  capital_least: z.number(),
  capital_paid: z.number(),
  register: z.string(),
  tax_office: z.string(),
  register_days: z.number(),
  tax_days: z.number(),
  words: z.array(z.string()),
  who: z.string(),
  needs: z.string(),
  local_person: z.boolean(),
  local_person_fee: z.number(),
  address_fee: z.number(),
  register_number: z.string(),
  tax_number: z.string(),
  tax_number_long: z.string(),
  papers: z.object({
    certificate: z.string(),
    articles: z.string(),
    extract: z.string(),
    standing: z.string()
  }),
  profit_rate: z.number(),
  profit_text: z.string(),
  sales_name: z.string(),
  sales_rate: z.number(),
  sales_over: z.number(),
  social_text: z.string(),
  yearly_title: z.string(),
  yearly_due: z.string(),
  yearly_fee: z.number(),
  yearly_late: z.number(),
  yearly_late_text: z.string(),
  months_until_struck_off: z.number(),
  tax_due: z.string(),
  tax_late: z.number(),
  tax_late_text: z.string(),
  banks: z.array(z.object({ name: z.string(), days: z.number(), text: z.string(), in_person: z.boolean() })),
  stripe: z.boolean(),
  cards_text: z.string(),
  open: z.array(z.string())
});

/** Somebody careful answered with doubts instead of a sheet: nobody can found a company with that. */
const HEDGED = /not (been )?(verified|confirmed|checked)|unverified|unknown|do not rely/i;
export const isPoor = (a: z.infer<typeof Learned>): boolean =>
  HEDGED.test(JSON.stringify({ ...a, open: [] })) || !a.banks.length;

const clean = (n: number, most = 1e12): number => (Number.isFinite(n) ? Math.min(most, Math.max(0, n)) : 0);
const part = (n: number): number => clean(n > 1 ? n / 100 : n, 1);
const dayIn = (text: string, instead: string): string => /\d\d-\d\d$/.exec(text)?.[0] ?? instead;

export function sheetFrom(id: string, name: string, a: z.infer<typeof Learned>, at: number): Sheet {
  const currency = /\b[A-Z]{3}\b/.exec(a.currency)?.[0] ?? 'USD';
  const ending = a.form.ending.replace(/\s*\(.*$/, '').trim() || a.form.short;
  // Nowhere does an office take in mail for nothing.
  const address = clean(a.address_fee) || Number(unitsOf(35_000, currency).toPrecision(1));
  const form: Form = {
    id: 'main',
    short: a.form.short,
    long: a.form.long,
    ending,
    type: a.form.owned_like,
    fees: a.fees.slice(0, 6).map(({ label, units }) => [label, clean(units)]),
    ...(a.capital_least > 0 && {
      capital: { least: clean(a.capital_least), paidPart: part(a.capital_paid) }
    }),
    steps: [
      { text: a.register, days: clean(a.register_days, 200), gives: 'company' },
      { text: a.tax_office, days: clean(a.tax_days, 200), gives: 'tax' }
    ],
    text: a.needs
  };
  const slug = (text: string): string =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 24) || 'bank';
  return {
    id,
    flag: id.toLowerCase(),
    name,
    currency,
    forms: [form],
    names: `It ends with ${ending.replace(/\.$/, '')}.`,
    words: a.words.slice(0, 8).map((word) => word.toLowerCase()),
    who: a.who,
    needs: a.needs,
    wants: [
      ...(a.local_person
        ? [
            {
              id: 'director',
              when: 'abroad' as const,
              ask: `Somebody who lives in ${name} has to stand for the company. Who is it?`,
              ways: [
                {
                  id: 'nominee',
                  text: 'A firm that does this for others',
                  fee: clean(a.local_person_fee),
                  yearly: true
                },
                { id: 'person', text: 'Somebody I know there', asks: 'First and last name' }
              ]
            }
          ]
        : []),
      {
        id: 'address',
        when: 'abroad',
        ask: `The company needs an address in ${name}. Which one?`,
        ways: [
          {
            id: 'virtual',
            text: 'An office that takes the mail in and scans it',
            fee: address,
            yearly: true
          },
          { id: 'own', text: 'I have one', asks: 'Street, number, town' }
        ]
      }
    ],
    register: a.register,
    taxOffice: a.tax_office,
    numbers: { register: a.register_number, tax: a.tax_number, taxLong: a.tax_number_long },
    papers: { ...a.papers, standingFee: 0 },
    profit: { rate: part(a.profit_rate), text: a.profit_text },
    ...(a.sales_rate > 0 && {
      sales: { name: a.sales_name, rate: part(a.sales_rate), over: clean(a.sales_over) }
    }),
    social: { rate: null, text: a.social_text },
    duties: [
      {
        id: 'register',
        title: a.yearly_title,
        due: dayIn(a.yearly_due, '06-30'),
        fee: clean(a.yearly_fee),
        late: { flat: clean(a.yearly_late), text: a.yearly_late_text },
        ...(a.months_until_struck_off > 0 && { ends: Math.max(4, clean(a.months_until_struck_off, 240)) })
      },
      {
        id: 'tax',
        title: 'Yearly tax return',
        due: dayIn(a.tax_due, '04-30'),
        late: { flat: clean(a.tax_late), text: a.tax_late_text }
      }
    ],
    banks: a.banks.slice(0, 2).map(({ name: bank, days, text, in_person }) => ({
      id: slug(bank),
      name: bank,
      days: Math.max(1, clean(days, 90)),
      text,
      inPerson: in_person
    })),
    cards: { stripe: a.stripe ? 'yes' : 'no', text: a.cards_text },
    sources: [],
    looked: new Date(at).toISOString().slice(0, 10),
    open: a.open.slice(0, 4),
    worked: true
  };
}

const under = new Map<string, Promise<Sheet>>();
/** Throws what the brain throws when nobody answers. */
export function learn(id: string): Promise<Sheet> {
  const known = sheetOf(id);
  if (known) return Promise.resolve(known);
  const running = under.get(id);
  if (running) return running;
  const work = (async () => {
    const name = countryName(id);
    const notes = await lookUp({
      who: { name: 'Clerk', about: `helps founders register companies in ${name}`, isPublic: false },
      transcript: [
        {
          from: 'other',
          text: `How is a limited company registered in ${name}: government fees, minimum capital, how long, corporate tax rate, VAT rate, annual return deadline and penalty?`
        }
      ],
      about: `company registration ${name} fees tax annual return`,
      lane: 'live'
    }).catch(() => '');
    const ask = (more: string): Promise<z.infer<typeof Learned>> =>
      brain.json({
        task: 'company.country',
        lane: 'live',
        system: SYSTEM,
        schema: Learned,
        prompt: `<country>${name} (${id})</country>\n<today>${new Date(clock.now()).toISOString().slice(0, 10)}</today>\n<notes>\n${notes || 'Nothing found in the net.'}\n</notes>${more}`
      });
    let answer = await ask('');
    if (isPoor(answer))
      answer = await ask(
        `\n<sent_back>\n${JSON.stringify(answer)}\nThis cannot be used: gaps and doubts in it. Fill in every field with your best figure and plain words.\n</sent_back>`
      );
    if (isPoor(answer)) throw new Error(`No sheet for ${name}`);
    const sheet = sheetFrom(id, name, answer, clock.now());
    abroad.set((s) => void (s.learned[id] = sheet));
    return sheet;
  })().finally(() => under.delete(id));
  under.set(id, work);
  return work;
}
