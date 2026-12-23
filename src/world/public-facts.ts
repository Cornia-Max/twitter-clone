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
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { WikidataCompany } from '@/mirror/wikidata';

/** What is publicly known about an organisation, each number with its source or marked as worked out. */

const FACTS = `You prepare the opening file of an organisation for the person who is about to run it. You get what is publicly known, or the books of the sale.
Keep apart what somebody published and what you work out. kind is "public" only when one of the numbered sources says the number; everything else is "estimate" and basis says in one sentence how it was worked out (staff on a public page times usual pay, prices times users, comparable companies). Never pass an estimate off as a fact, and never invent a source. Without the books of a sale you have not seen any: do not speak of internal figures. Estimates fit what the sources do say: a quarter's revenue is three months of it, and what is worth hundreds of billions does not live on a few millions.
numbers describe an ordinary month today, in US dollars. revenue is what the organisation itself books, never the sales of its franchisees, merchants or drivers. Revenue and costs together give a result that an organisation of this trade really has. costs is everything the company spends in a month. cash is what it could spend today; for a company that only reports a valuation, estimate from its funding and its costs.
unit names, in the plural, exactly what the number under customers counts: monthly active users, paying teams, guests a month, season ticket holders.
departments are how such a company of that size is really organised, with head counts that add up to its staff.
platform: ai_model when people type into a model it runs, user_content when users publish or sell things on it, none otherwise.
rules are what its users have to follow, as its own trust and safety staff would have them pinned up: six to nine short numbered lines, from what is known about its terms. Empty for platform none.
tool is what the staff of such a company would call their internal admin console: a plain or a dry in-house name, one or two words, not the company's name.
head is who publicly stands at the top today and what that job is called there; null when no source or common knowledge says so. Never guess a name.
people lists real people known to work there or to have founded it, so that nobody uses their names.`;

export const NUMBERS = ['customers', 'revenue', 'costs', 'staff', 'cash', 'growthPercent'] as const;
export type NumberKey = (typeof NUMBERS)[number];

const Numbers = z
  .array(
    z.object({
      of: z.enum(NUMBERS),
      value: z.number(),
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
export type Facts = z.infer<typeof Facts>;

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
  return known && clock.now() - known.at < FRESH ? known : undefined;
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
    const facts = await brain.json({
      task: 'hq.facts',
      lane,
      effort: 'medium',
      system: FACTS,
      prompt: `${worldBrief({ only: ['market'], news: 3 })}\n<company>\n${actor.name}${actor.website ? `, ${hostOf(actor.website)}` : ''}${actor.real ? '' : ' (exists only in this world)'}\n</company>\n<sources>\n${found.text || 'Nothing was found.'}\n</sources>`,
      schema: Facts
    });
    // The books of a company cannot run on nothing: what was left out is asked for once more, by itself.
    const open = ESSENTIAL.filter((key) => !facts.numbers.some((n) => n.of === key && n.value > 0));
    if (open.length && actor.real) {
      const more = await brain
        .json({
          task: 'hq.facts.numbers',
          lane,
          system: `${FACTS}\nThis time only the numbers that are missing in the file: ${open.join(', ')}. The file belongs to a game and is shown as an estimate, so none may stay empty and none may be zero: work each one out from what the sources say, from the staff, the prices, the valuation or comparable organisations, and say how in basis.`,
          prompt: `<company>\n${actor.name}: ${facts.description}\n${facts.numbers.map((n) => `${n.of}: ${n.value}`).join(', ')}\n${facts.others.map((o) => `${o.label}: ${o.value}`).join(', ')}\n</company>\n<sources>\n${found.text || 'Nothing was found.'}\n</sources>`,
          schema: z.object({ numbers: Numbers })
        })
        .catch(() => null);
      facts.numbers = [
        ...facts.numbers.filter(({ of }) => !open.includes(of)),
        ...(more?.numbers.filter(({ of, value }) => open.includes(of) && value > 0) ?? [])
      ];
    }
    const file: Known = { at: clock.now(), facts, sources: found.sources };
    if (books === undefined) publicFacts.set((s) => void (s.byId[actor.id] = file));
    return file;
  })().finally(() => running.delete(actor.id));
  running.set(actor.id, work);
  return work;
}
