import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { wikidataAbout } from '@/mirror/wikidata';
import { worldBrief } from './brief';
import { hostOf } from './employers';
import { ABOUT_PER_USD, inDollars } from './exchange';
import { usd } from './money';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { WikidataCompany } from '@/mirror/wikidata';

/** What is publicly known about an organisation, each number with its source or marked as worked out. */

const FACTS = `You prepare the opening file of an organisation for the person who is about to run it. You get what is publicly known, or the books of the sale.
Keep apart what somebody published and what you work out. kind is "public" only when one of the numbered sources says the number; everything else is "estimate" and basis says in one sentence how it was worked out (staff on a public page times usual pay, prices times users, comparable companies). Never pass an estimate off as a fact, and never invent a source. Without the books of a sale you have not seen any: do not speak of internal figures. Estimates fit what the sources do say: a quarter's revenue is three months of it, and what is worth hundreds of billions does not live on a few millions.
numbers describe the organisation today. Write each amount the way it is known and say what it is: "about 1.8 trillion yen a year" is value 1.8, scale trillion, currency JPY, per year; 127.5 billion dollars in a quarter is 127.5, billion, USD, quarter. Do not convert or divide anything, that is done for you, and use the same form in basis. revenue is what the organisation itself books, never the sales of its franchisees, merchants or drivers. Revenue and costs together give a result that an organisation of this trade really has. costs is everything the company spends in the same time. cash is what it could spend today; for a company that only reports a valuation, estimate from its funding and its costs.
unit names, in the plural, exactly what the number under customers counts: monthly active users, paying teams, guests a month, season ticket holders. People or things, never a currency.
departments are how such a company of that size is really organised, with head counts that add up to its staff.
platform: ai_model when people type into a model it runs, user_content when users publish or sell things on it, none otherwise.
rules are what its users have to follow, as its own trust and safety staff would have them pinned up: six to nine short numbered lines, from what is known about its terms. Empty for platform none.
tool is what the staff of such a company would call their internal admin console: a plain or a dry in-house name, one or two words, not the company's name.
head is who publicly stands at the top today and what that job is called there; null when no source or common knowledge says so. Never guess a name.
people lists real people known to work there or to have founded it, so that nobody uses their names.`;

export const NUMBERS = ['customers', 'revenue', 'costs', 'staff', 'cash', 'growthPercent'] as const;
export type NumberKey = (typeof NUMBERS)[number];

const SCALES = ['one', 'thousand', 'million', 'billion', 'trillion'] as const;
const PERIODS = ['month', 'quarter', 'year', 'once'] as const;
const Numbers = z
  .array(
    z.object({
      of: z.enum(NUMBERS),
      value: z.number(),
      scale: z.enum(SCALES).describe('one when value is the whole number'),
      currency: z
        .string()
        .describe('three letters, USD or whatever the amount is in; empty for what is not money'),
      per: z.enum(PERIODS).describe('the time the value is for; once for customers, staff and cash'),
      kind: z.enum(['public', 'estimate']),
      basis: z.string().describe('under 25 words'),
      source: z.number().nullable().describe('number of the source')
    })
  )
  .describe('all six, each once; what no source says is an "estimate", never left out and never zero');

const Facts = z.object({
  description: z.string().describe('two factual sentences'),
  tagline: z.string().describe('under 10 words, how it describes itself'),
  sector: z.string(),
  founded: z.string().nullable(),
  offices: z.array(z.string()),
  investors: z.array(z.string()),
  products: z.array(z.object({ name: z.string(), what: z.string() })).describe('2 to 7'),
  unit: z.string(),
  numbers: Numbers,
  servingPercent: z.number().describe('0 to 95, part of revenue that serving customers costs'),
  others: z
    .array(
      z.object({
        label: z.string(),
        value: z.string(),
        kind: z.enum(['public', 'estimate']),
        basis: z.string(),
        source: z.number().nullable()
      })
    )
    .describe(
      '0 to 6 other numbers somebody new at the top asks for: valuation with its date, revenue of the last year, funding, downloads, market share'
    ),
  departments: z.array(z.object({ name: z.string(), count: z.number() })).describe('4 to 9'),
  platform: z.enum(['ai_model', 'user_content', 'none']),
  rules: z.string(),
  tool: z.string(),
  accent: z.string().describe('its main brand colour as #rrggbb'),
  head: z.object({ name: z.string(), title: z.string() }).nullable(),
  people: z.array(z.string())
});
type Written = z.infer<typeof Facts>;
/** A number as everybody here reads it: whole, in US dollars, for a month. */
export type FactNumber = Pick<Written['numbers'][number], 'of' | 'value' | 'kind' | 'basis' | 'source'>;
export type Facts = Omit<Written, 'numbers'> & { numbers: FactNumber[] };

const TIMES: Record<(typeof SCALES)[number], number> = {
  one: 1,
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
  trillion: 1e12
};
const MONTHS: Record<(typeof PERIODS)[number], number> = { month: 1, quarter: 3, year: 12, once: 1 };
const SHORT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const MONEY: NumberKey[] = ['revenue', 'costs', 'cash'];

/**
 * Companies report in the money of their country, by the quarter or by the year, in millions or billions. The arithmetic
 * is done here and not by whoever recalls the number. Undefined when nobody knows that currency.
 */
export function readNumber(n: Written['numbers'][number]): FactNumber | undefined {
  // What an answer without a unit means is what used to be asked for: dollars, a month.
  const { of, value, scale = 'one', currency = 'USD', per = 'month', kind, basis, source } = n;
  // Written out and with its word as well: 'trillion' beside twelve zeros. No organisation counts in numbers like that.
  const whole = value * TIMES[scale] > 1e17 ? value : value * TIMES[scale];
  const read = (result: number, how = ''): FactNumber => ({
    of,
    value: result,
    kind,
    basis: how ? `${basis.trim().replace(/[.\s]*$/, '')}. ${how}` : basis,
    source
  });
  if (of === 'growthPercent')
    return read(MONTHS[per] > 1 ? ((1 + value / 100) ** (1 / MONTHS[per]) - 1) * 100 : value);
  if (!MONEY.includes(of)) return read(whole);
  const dollars = inDollars(whole, currency || 'USD');
  if (dollars === undefined) return undefined;
  const months = of === 'cash' ? 1 : MONTHS[per];
  const from = `${currency.toUpperCase()} ${SHORT.format(whole)}${months > 1 ? ` a ${per}` : ''}`;
  return read(
    dollars / months,
    currency && currency.toUpperCase() !== 'USD' ? `Worked out from ${from}.` : ''
  );
}

/** Dollars that come in or go out for each person on the payroll in a month. Outside of this something is misread. */
const PER_HEAD = { least: 100, most: 20_000_000 };
export const isTooMuch = (dollarsAMonth: number, staff: number): boolean =>
  dollarsAMonth > PER_HEAD.most * Math.max(1, staff);

/** Numbers that cannot be right for a company of that size: '1' as a placeholder, billions written as ones, yen as dollars. */
export function unlikely(numbers: FactNumber[]): NumberKey[] {
  const of = (key: NumberKey): number => numbers.find((n) => n.of === key)?.value ?? 0;
  const staff = Math.max(1, of('staff'));
  const spent = Math.max(of('costs'), of('revenue'));
  return [
    ...(['revenue', 'costs'] as const).filter(
      (key) => of(key) > 0 && (of(key) < PER_HEAD.least * staff || isTooMuch(of(key), staff))
    ),
    ...(of('cash') > 0 && (of('cash') < spent / 100 || of('cash') > PER_HEAD.most * 100 * staff)
      ? (['cash'] as const)
      : [])
  ];
}
const CURRENCY_WORD =
  /^(?:(?:us|japanese|chinese|korean|indian|british|swiss) )?(?:dollars?|yen|euros?|pounds?|won|yuan|renminbi|rupees?|francs?|kron[aeou]r?)$/i;
const isCurrency = (unit: string): boolean => CURRENCY_WORD.test(unit) || unit in ABOUT_PER_USD;

/** For a prompt: every amount says what it is. */
export const numbersText = ({ numbers, unit }: Facts): string =>
  numbers
    .map(({ of, value }) =>
      of === 'cash'
        ? `cash: ${usd(value * 100, { compact: true })}`
        : MONEY.includes(of)
          ? `${of}: ${usd(value * 100, { compact: true })} a month`
          : of === 'growthPercent'
            ? `growth: ${value.toFixed(1)}% a month`
            : `${of}: ${Math.round(value).toLocaleString('en-US')}${of === 'customers' ? ` ${unit}` : ''}`
    )
    .join(', ');

export interface Source {
  title: string;
  url: string;
  snippet: string;
}

const wikidataLine = (d: WikidataCompany): string =>
  [
    d.about,
    d.founded && `founded ${d.founded}`,
    d.headquarters && `headquarters ${d.headquarters}`,
    d.head && `${d.head.title}: ${d.head.name}`,
    d.staff && `${d.staff.count} employees${d.staff.year ? ` (${d.staff.year})` : ''}`,
    d.revenue &&
      `total revenue ${d.revenue.amount} ${d.revenue.currency}${d.revenue.year ? ` (${d.revenue.year})` : ''}`
  ]
    .filter(Boolean)
    .join('; ');

/** Free windows onto the web first; Claude's own search only when they show next to nothing. */
type Subject = Pick<Actor, 'id' | 'name' | 'real' | 'website' | 'bio' | 'headline'>;
async function whatIsKnown(actor: Subject): Promise<{ text: string; sources: Source[] }> {
  const domain = actor.website ? hostOf(actor.website) : undefined;
  const [data, wiki, numbers, people, dossier] = await Promise.all([
    wikidataAbout(actor.name, domain).catch(() => null),
    mirror.wikiSummary(actor.name).catch(() => null),
    mirror.webSearch(`${actor.name} revenue users employees ${new Date(clock.now()).getFullYear()}`),
    mirror.webSearch(`${actor.name} company headquarters funding investors founded number of employees`),
    tryService('agency')
      ?.dossier(actor.id)
      .catch(() => '')
  ]);
  let sources: Source[] = [
    ...(data ? [{ title: `${data.name} - Wikidata`, url: data.url, snippet: wikidataLine(data) }] : []),
    ...(wiki
      ? [{ title: `${wiki.title} - Wikipedia`, url: wiki.url, snippet: wiki.extract.slice(0, 1200) }]
      : []),
    ...[...numbers.slice(0, 6), ...people.slice(0, 6)]
  ].filter((s, i, all) => all.findIndex(({ url }) => url === s.url) === i);
  let found = '';
  if (sources.filter(({ snippet }) => /\d/.test(snippet)).length < 4) {
    const answer = await brain
      .research({
        task: 'hq.research',
        lane: 'react',
        system: FACTS,
        prompt: `What is publicly known about ${actor.name}${actor.website ? ` (${actor.website})` : ''}: users, revenue, staff, offices, funding, investors, main products. Numbers with their date.`,
        maxSearches: 2
      })
      .catch(() => null);
    if (answer) {
      found = answer.text.slice(0, 3000);
      sources = [...answer.sources.map((s) => ({ ...s, snippet: '' })), ...sources];
    }
  }
  sources = sources.slice(0, 14);
  return {
    text: [
      actor.bio || actor.headline,
      dossier?.slice(0, 1500),
      found,
      ...sources.map((s, i) => `[${i + 1}] ${oneLine(s.title)}: ${oneLine(s.snippet)}`)
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 9000),
    sources
  };
}

/* ------------------------------------------------------- the file ------------------------------------------------- */

export interface Known {
  at: Ms;
  facts: Facts;
  sources: Source[];
}

/** Read once and kept for a while: the page about a company and its console tell the same story. */
export const publicFacts = createSlice('publicFacts', () => ({ byId: {} as Record<Id, Known> }), {
  compact: (s) => ({
    byId: Object.fromEntries(
      Object.entries(s.byId)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, 12)
    )
  })
});
const FRESH = 10 * DAY;
export const knownFacts = (id: Id): Known | undefined => {
  const known = publicFacts.get().byId[id];
  return known && clock.now() - known.at < FRESH && !unlikely(known.facts.numbers).length ? known : undefined;
};

const ESSENTIAL: NumberKey[] = ['revenue', 'costs', 'staff', 'cash'];

const running = new Map<Id, Promise<Known>>();
/** `books`: a company that exists only here has no public side, only what its seller showed. */
export function factsAbout(actor: Subject, lane: 'live' | 'react', books?: string): Promise<Known> {
  const known = books ? undefined : knownFacts(actor.id);
  if (known) return Promise.resolve(known);
  const busy = running.get(actor.id);
  if (busy) return busy;
  const work = (async () => {
    const found =
      books !== undefined || !actor.real
        ? { text: books ?? actor.bio ?? actor.headline ?? '', sources: [] }
        : await whatIsKnown(actor);
    const answer = await brain.json({
      task: 'hq.facts',
      lane,
      effort: 'medium',
      system: FACTS,
      prompt: `${worldBrief({ only: ['market'], news: 3 })}\n<company>\n${actor.name}${actor.website ? `, ${hostOf(actor.website)}` : ''}${actor.real ? '' : ' (exists only in this world)'}\n</company>\n<sources>\n${found.text || 'Nothing was found.'}\n</sources>`,
      schema: Facts
    });
    const numbers = answer.numbers.flatMap((n) => readNumber(n) ?? []);
    const facts: Facts = {
      ...answer,
      unit: isCurrency(answer.unit.trim()) ? 'customers' : answer.unit,
      numbers
    };
    // The books of a company cannot run on nothing: what was left out, or cannot be right, is asked for once more.
    const wrong = actor.real ? unlikely(numbers) : [];
    const open = ESSENTIAL.filter(
      (key) => wrong.includes(key) || !numbers.some((n) => n.of === key && n.value > 0)
    );
    if (open.length && actor.real) {
      const more = await brain
        .json({
          task: 'hq.facts.numbers',
          lane,
          system: `${FACTS}\nThis time only the numbers that are missing in the file, or that cannot be right for an organisation of that size: ${open.join(', ')}. The file belongs to a game and is shown as an estimate, so none may stay empty and none may be zero: work each one out from what the sources say, from the staff, the prices, the valuation or comparable organisations, and say how in basis.`,
          prompt: `<company>\n${actor.name}: ${facts.description}\n${numbersText({ ...facts, numbers: numbers.filter(({ of }) => !open.includes(of)) })}\n${facts.others.map((o) => `${o.label}: ${o.value}`).join(', ')}\n</company>\n<sources>\n${found.text || 'Nothing was found.'}\n</sources>`,
          schema: z.object({ numbers: Numbers })
        })
        .catch(() => null);
      const again = [
        ...facts.numbers.filter(({ of }) => !open.includes(of)),
        ...(more?.numbers.flatMap((n) => readNumber(n) ?? []) ?? []).filter(
          ({ of, value }) => open.includes(of) && value > 0
        )
      ];
      const still = unlikely(again);
      facts.numbers = again.filter(({ of }) => !still.includes(of));
    }
    const file: Known = { at: clock.now(), facts, sources: found.sources };
    if (books === undefined) publicFacts.set((s) => void (s.byId[actor.id] = file));
    return file;
  })().finally(() => running.delete(actor.id));
  running.set(actor.id, work);
  return work;
}
