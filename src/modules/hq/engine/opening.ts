import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp, hash } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { getActor, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { endEmployment } from '@/world/company';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { personaAvatar } from '@/world/personas';
import { playerName } from '@/world/player';
import { getBrand, BRANDS } from '@/ui/brands';
import { changeHeads, numbersLine } from './books';
import { mailFrom, tell } from './tell';
import { edit, employeeOf, getFirm, holdingFor, peopleOf, runs, staff, TRUST_TEAM } from './state';
import type { Actor } from '@/contracts/actors';
import type { Figure } from '@/contracts/hq';
import type { Id, Ms } from '@/contracts/common';
import type { Firm, Person } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The owner has just got the keys: find out what is known, and who works there. */
    'hq.open': { firmId: Id };
    /** What somebody there decided to do about the new owner. */
    'hq.move': { actorId: Id; firmId: Id; what: string };
    /** The previous owner's handover is over. */
    'hq.handover': { firmId: Id; actorId: Id };
  }
}

const FACTS = `You prepare the opening file of a company for its new owner. You get what is publicly known, or the books of the sale.
Keep apart what somebody published and what you work out. kind is "public" only when one of the numbered sources says the number; everything else is "estimate" and basis says in one sentence how it was worked out (staff on a public page times usual pay, prices times users, comparable companies). Never pass an estimate off as a fact, and never invent a source.
numbers describe an ordinary month today, in US dollars. costs is everything the company spends in a month. cash is what it could spend today; for a company that only reports a valuation, estimate from its funding and its costs.
unit is what this company counts: monthly active users, paying teams, installed machines.
departments are how such a company of that size is really organised, with head counts that add up to its staff.
platform: ai_model when people type into a model it runs, user_content when users publish or sell things on it, none otherwise.
rules are what its users have to follow, as its own trust and safety staff would have them pinned up: six to nine short numbered lines, from what is known about its terms. Empty for platform none.
tool is what the staff of such a company would call their internal admin console: a plain or a dry in-house name, one or two words, not the company's name.
people lists real people known to work there or to have founded it, so that nobody uses their names.`;

const KEYS = ['customers', 'revenue', 'costs', 'staff', 'cash', 'growthPercent'] as const;

const Facts = z.object({
  description: z.string().describe('two factual sentences'),
  tagline: z.string().describe('under 10 words, how it describes itself'),
  sector: z.string(),
  founded: z.string().nullable(),
  offices: z.array(z.string()),
  investors: z.array(z.string()),
  products: z.array(z.object({ name: z.string(), what: z.string() })).describe('2 to 7'),
  unit: z.string(),
  numbers: z
    .array(
      z.object({
        of: z.enum(KEYS),
        value: z.number(),
        kind: z.enum(['public', 'estimate']),
        basis: z.string().describe('under 25 words'),
        source: z.number().nullable().describe('number of the source')
      })
    )
    .describe('each once'),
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
    .describe('0 to 6 other numbers a new owner asks for: valuation, funding, downloads, market share'),
  departments: z.array(z.object({ name: z.string(), count: z.number() })).describe('4 to 9'),
  platform: z.enum(['ai_model', 'user_content', 'none']),
  rules: z.string(),
  tool: z.string(),
  accent: z.string().describe('its main brand colour as #rrggbb'),
  people: z.array(z.string())
});
type Facts = z.infer<typeof Facts>;

interface Source {
  title: string;
  url: string;
  snippet: string;
}

/** Free windows onto the web first; Claude's own search only when they show next to nothing. */
async function whatIsKnown(actor: Actor): Promise<{ text: string; sources: Source[] }> {
  const [wiki, numbers, people, dossier] = await Promise.all([
    mirror.wikiSummary(actor.name).catch(() => null),
    mirror.webSearch(`${actor.name} revenue users employees ${new Date(clock.now()).getFullYear()}`),
    mirror.webSearch(`${actor.name} company headquarters funding investors founded number of employees`),
    tryService('agency')
      ?.dossier(actor.id)
      .catch(() => '')
  ]);
  let sources: Source[] = [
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

const HEX = /^#[0-9a-f]{6}$/i;
const LABEL: Record<(typeof KEYS)[number], string> = {
  customers: 'Customers',
  revenue: 'Revenue per month',
  costs: 'Costs per month',
  staff: 'Staff',
  cash: 'Cash',
  growthPercent: 'Growth per month'
};
const brandOf = (domain?: string): string | undefined =>
  domain && Object.keys(BRANDS).find((key) => getBrand(key)?.domain === domain);

export function brandKeyOf(firm: Pick<Firm, 'domain'>): string | undefined {
  return brandOf(firm.domain);
}

/** Turns the file into a company whose books can run. */
export function settleFacts(firm: Firm, facts: Facts, sources: Source[], at: Ms): Partial<Firm> {
  const holding = holdingFor(firm);
  const books = holding?.business;
  const told = (key: (typeof KEYS)[number]): number | undefined => {
    const value = facts.numbers.find((n) => n.of === key)?.value;
    return value !== undefined && Number.isFinite(value) ? value : undefined;
  };
  const heads = Math.max(1, Math.round(books?.staff ?? told('staff') ?? 10));
  const revenue = Math.max(0, books ? books.revenueCents : (told('revenue') ?? 0) * 100);
  const costs = Math.max(
    heads * 200_000,
    books ? books.revenueCents - books.profitCents : (told('costs') ?? 0) * 100
  );
  const variable = clamp(
    facts.servingPercent / 100,
    0,
    revenue ? Math.min(0.95, (costs / revenue) * 0.7) : 0.95
  );
  const rest = Math.max(0, costs - revenue * variable);
  // Pay of the whole house: most of what is left, within what people are paid anywhere.
  const payroll = clamp(rest * 0.62, heads * 100_000, heads * 6_000_000);
  const growth = books ? books.growth : clamp((told('growthPercent') ?? 1) / 100, -0.15, 0.25);
  const cash =
    firm.seedCashCents ?? Math.max(0, books ? Math.max(costs * 2, revenue * 1.5) : (told('cash') ?? 0) * 100);
  const cite = (source: number | null): string | undefined => (source ? sources[source - 1]?.url : undefined);
  const shown: Record<(typeof KEYS)[number], string> = {
    customers: `${Math.round(books?.customers ?? told('customers') ?? 0).toLocaleString('en-US')} ${facts.unit}`,
    revenue: usd(revenue, { compact: true }),
    costs: usd(costs, { compact: true }),
    staff: heads.toLocaleString('en-US'),
    cash: usd(cash, { compact: true }),
    growthPercent: `${(growth * 100).toFixed(1)}%`
  };
  const figures: Figure[] = [
    ...KEYS.flatMap((key): Figure[] => {
      const n = facts.numbers.find((one) => one.of === key);
      if (books && key !== 'cash')
        return [
          { label: LABEL[key], value: shown[key], basis: 'From the books at the sale.', kind: 'books' }
        ];
      const url = n && cite(n.source);
      return [
        {
          label: LABEL[key],
          value: shown[key],
          basis:
            key === 'cash' && firm.seedCashCents !== undefined
              ? 'Start capital from the company it was taken out of.'
              : key === 'cash' && books
                ? 'About two months of costs, the working capital a seller usually leaves in.'
                : n?.basis.trim() || 'No source. Set from the size of the company.',
          url,
          kind: n?.kind === 'public' && url ? 'public' : 'estimate'
        }
      ];
    }),
    ...facts.others.slice(0, 6).map((o): Figure => {
      const url = cite(o.source);
      return {
        label: o.label,
        value: o.value,
        basis: o.basis,
        url,
        kind: o.kind === 'public' && url ? 'public' : 'estimate'
      };
    })
  ];
  const brand = getBrand(brandOf(firm.domain));
  const total = facts.departments.reduce((sum, d) => sum + Math.max(1, d.count), 0) || 1;
  return {
    tool: facts.tool.trim().slice(0, 24) || 'Admin',
    accent:
      brand && !/^#(000000|ffffff)$/i.test(brand.color)
        ? brand.color
        : HEX.test(facts.accent)
          ? facts.accent
          : '#3b5bdb',
    tagline: facts.tagline.trim(),
    about: {
      description: books?.description ?? facts.description.trim(),
      sector: books?.sector ?? facts.sector.trim(),
      founded: books?.foundedYear?.toString() ?? facts.founded ?? undefined,
      offices: facts.offices.slice(0, 8),
      investors: facts.investors.slice(0, 12),
      products: facts.products.slice(0, 8),
      unit: facts.unit.trim() || 'customers'
    },
    figures,
    departments: facts.departments.slice(0, Math.min(9, heads)).map(({ name, count }) => ({
      name: name.trim(),
      count: Math.max(1, Math.round((Math.max(1, count) / total) * heads))
    })),
    platform: facts.platform === 'ai_model' ? 'ai' : facts.platform === 'user_content' ? 'content' : null,
    policy: facts.rules.trim()
      ? [{ text: facts.rules.trim(), at: firm.since - 200 * DAY, by: 'Trust & Safety' }]
      : [],
    business: {
      at,
      revenueCents: revenue,
      customers: Math.max(0, books?.customers ?? told('customers') ?? 0),
      growth,
      growthFrom: at,
      headcount: heads,
      payrollCents: payroll,
      variable,
      fixedCents: Math.max(0, rest - payroll),
      cashCents: cash,
      reputation: 0.6,
      mood: 0.55
    }
  };
}

const CAST = `You staff an existing company for a new owner. Invent the people who matter in it: whoever leads each department, and a few further down whom an owner would run into, for better or worse.
They are invented. Never use the name, or a name close to it, of anybody who really works there or founded it.
They fit the place: country, trade, pay, age, how long they have been there. Each is one particular person with a history in this company, not a type.
voice: how they write in the company's chat: length, habits, language.
stance: what they honestly think of being bought by this owner, in their own interest. Few are glad. Some fear for their job, some see a chance, some have an offer elsewhere, some feel sold.
secret: something only they know that would matter to the owner: a problem they hide, an offer they have, a friend at a newspaper, what they really think of a colleague. Null when there is none.
firstMove: what they do by themselves within the first weeks because of all this, in one sentence, if anything: resign, ask in the name of the staff for guarantees, bring in the union or the works council, tell somebody outside, present an idea, clear out a drawer. Most do nothing.`;

/** Has the staff been told apart from the real one? Names that are too close to a real one are refused. */
export function isTooClose(name: string, real: string[]): boolean {
  const words = (text: string): string[] =>
    text
      .normalize('NFKD')
      .toLowerCase()
      .match(/[\p{L}]{2,}/gu) ?? [];
  const mine = words(name);
  return real.some((other) => {
    const theirs = words(other);
    return theirs.length > 1 && theirs.every((word) => mine.includes(word));
  });
}

export const mailName = (name: string): string =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '.') || `staff${hash(name) % 1000}`;

interface Cast {
  name: string;
  title: string;
  department: string;
  picture: 'man' | 'woman';
  age: number;
  city: string;
  sinceYear: number;
  salaryUsd: number;
  skills: string[];
  voice: string;
  stance: string;
  secret: string | null;
  mood: number;
  temper: number;
  techSavvy: number;
}

/** Adds somebody to a company, as a person who can be written to anywhere. */
export function join(firm: Firm, who: Cast, managerId?: Id, at: Ms = clock.now()): Person {
  const id = `hq:${hash(`${firm.id}:${who.name}`).toString(36)}`;
  rememberActor({
    id,
    kind: 'persona',
    name: who.name.trim(),
    real: false,
    simulatable: true,
    handles: { ...(firm.domain && { email: `${mailName(who.name)}@${firm.domain}` }) },
    avatarUrl: personaAvatar(id, who.picture),
    headline: `${who.title} at ${firm.name}`,
    occupation: `${who.title} at ${firm.name}`,
    location: who.city,
    age: Math.round(clamp(who.age, 18, 75)),
    interests: who.skills.slice(0, 4),
    voice: who.voice,
    traits: {
      warmth: 0.5,
      skepticism: 0.65,
      humor: 0.4,
      generosity: 0.35,
      techSavvy: clamp(who.techSavvy, 0, 1),
      temper: clamp(who.temper, 0, 1),
      activity: 0.7
    },
    reach: 150 + (hash(id) % 900),
    relation: { sentiment: Math.round((clamp(who.mood, 0, 1) - 0.5) * 40), familiarity: 6, notes: [] }
  });
  const year = clamp(Math.round(who.sinceYear), 1980, new Date(at).getFullYear());
  const person: Person = {
    id,
    firmId: firm.id,
    title: who.title.trim(),
    department: who.department,
    managerId,
    salaryCents: Math.round(clamp(who.salaryUsd, 8_000, 3_000_000)) * 100,
    since: Math.min(at, new Date(year, hash(id) % 12, 1 + (hash(id) % 27)).getTime()),
    stance: who.stance.trim(),
    secret: who.secret?.trim() || undefined,
    skills: who.skills.slice(0, 5),
    mood: clamp(who.mood, 0, 1),
    status: 'active'
  };
  staff.set((s) => void (s.byId[id] = person));
  return person;
}

export async function castStaff(firm: Firm, at: Ms): Promise<void> {
  const real = firm.avoid;
  const heads = Math.round(firm.business?.headcount ?? 1);
  const count = Math.min(heads, 14);
  const names = firm.departments.map(({ name }) => name);
  if (!count || !names.length) return;
  const Answer = z.object({
    people: z
      .array(
        z.object({
          name: z.string(),
          title: z.string(),
          department: z.enum(names as [string, ...string[]]),
          boss: z
            .number()
            .nullable()
            .describe('position in this list of whom they report to; null for the top'),
          picture: z.enum(['man', 'woman']),
          age: z.number(),
          city: z.string(),
          sinceYear: z.number(),
          salaryUsd: z.number().describe('per year'),
          skills: z.array(z.string()).describe('2 to 4'),
          voice: z.string(),
          stance: z.string(),
          secret: z.string().nullable(),
          mood: z.number().describe('0 to 1'),
          temper: z.number().describe('0 to 1'),
          techSavvy: z.number().describe('0 to 1'),
          firstMove: z.object({ what: z.string(), days: z.number().describe('0 to 30') }).nullable()
        })
      )
      .describe(`${count} to ${count}, the top one first`)
  });
  const { people } = await brain.json({
    task: 'hq.staff',
    lane: 'react',
    system: CAST,
    maxTokens: 9000,
    prompt: [
      worldBrief({ news: 3 }),
      `<company>\n${firm.name}${firm.domain ? ` (${firm.domain})` : ''}: ${firm.about.description}\nOffices: ${firm.about.offices.join('; ') || 'unknown'}. ${numbersLine(firm)}\nDepartments: ${firm.departments.map((d) => `${d.name} (${d.count})`).join(', ')}\n${holdingFor(firm)?.business?.problems.join('\n') ?? ''}\n</company>`,
      real.length > 0 &&
        `<real_people_never_to_be_used>\n${real.join(', ')}\n</real_people_never_to_be_used>`,
      `${playerName()} took it over ${new Date(firm.since).toLocaleDateString('en-US', { dateStyle: 'medium' })}.`,
      `Invent ${count} people. With fewer than fifteen on the payroll that is everybody.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Answer
  });
  const ids: (Id | undefined)[] = [];
  const taken = new Set(peopleOf(firm).map(({ id }) => id));
  for (const [i, who] of people.slice(0, count).entries()) {
    if (!who.name.trim() || isTooClose(who.name, real)) {
      ids.push(undefined);
      continue;
    }
    const above = who.boss !== null && who.boss > 0 && who.boss <= i ? ids[who.boss - 1] : undefined;
    const person = join(firm, who, i ? (above ?? ids.find(Boolean)) : undefined, at);
    ids.push(taken.has(person.id) ? undefined : person.id);
    if (who.firstMove?.what.trim())
      schedule(
        'hq.move',
        { actorId: person.id, firmId: firm.id, what: who.firstMove.what.trim() },
        { at: at + clamp(who.firstMove.days, 0.1, 30) * DAY + (hash(person.id) % 8) * HOUR }
      );
  }
}

/** Runs once per company. Everything is saved in one go, so a page that closes in the middle starts over. */
export async function openFirm(firmId: Id, at: Ms): Promise<void> {
  const firm = getFirm(firmId);
  if (!firm || firm.stage === 'ready' || !runs(firmId) || firm.kind === 'own') return;
  let current = firm;
  if (!firm.business) {
    const actor = getActor(firmId);
    const books = holdingFor(firm)?.business;
    const known =
      books || !actor?.real
        ? {
            text: books
              ? `Books of the sale: ${books.description} Sector: ${books.sector}. Revenue ${usd(books.revenueCents)} a month, result ${usd(books.profitCents)}, ${books.customers} customers, ${books.staff} staff, growth ${(books.growth * 100).toFixed(1)}% a month. Built with ${books.techStack.join(', ')}. Problems: ${books.problems.join('; ') || 'none found'}.`
              : (actor?.bio ?? actor?.headline ?? ''),
            sources: [] as Source[]
          }
        : await whatIsKnown(actor);
    const facts = await brain.json({
      task: 'hq.facts',
      lane: 'react',
      effort: 'medium',
      system: FACTS,
      prompt: `${worldBrief({ only: ['market'], news: 3 })}\n<company>\n${firm.name}${firm.domain ? `, ${firm.domain}` : ''}${firm.real ? '' : ' (exists only in this world)'}\n</company>\n<sources>\n${known.text || 'Nothing was found.'}\n</sources>`,
      schema: Facts
    });
    current = edit(
      firmId,
      (f) =>
        void Object.assign(f, settleFacts(firm, facts, known.sources, at), {
          avoid: facts.people.slice(0, 40)
        })
    )!;
  }
  if (!peopleOf(current).length) await castStaff(current, at);
  const founderId = holdingFor(current)?.business?.founderId;
  const until = holdingFor(current)?.business?.handoverUntil;
  if (founderId && until && until > at) handover(current, founderId, until);
  const ready = edit(firmId, (f) => void (f.stage = 'ready'))!;
  record({
    key: `hq:${firmId}:open:${ready.since}`,
    text: `${playerName()} got access to the internal console of ${ready.name}.`,
    who: [firmId, ...peopleOf(ready).map(({ id }) => id)],
    weight: 0.35,
    mine: true,
    at
  });
  mailFrom(
    ready,
    { name: `${ready.name} IT`, box: 'it-support' },
    {
      subject: `Your access to ${ready.tool}`,
      text: `Hi ${playerName().split(' ')[0]},\n\nyour owner account for ${ready.tool} is active. ${ready.tool} is where ${ready.name} runs its staff, money, product and moderation.\n\nSign in with your work address (${workAddress(ready)}). We text a code to your phone the first time. The Admin app in the Play Store opens the same console.\n\nAccess is logged. Do not share your session.\n\nIT Support`,
      path: '/',
      at
    }
  );
  tell(ready, {
    title: ready.tool,
    body: `Your owner account for ${ready.name} is active.`,
    path: '/',
    at
  });
}
export const workAddress = (firm: Firm): string =>
  `${mailName(playerName())}@${firm.domain ?? 'company.internal'}`;

/** A founder who sold stays for a while and shows how things work. */
function handover(firm: Firm, actorId: Id, until: Ms): void {
  const actor = getActor(actorId);
  if (!actor || staff.get().byId[actorId]) return;
  staff.set(
    (s) =>
      void (s.byId[actorId] = {
        id: actorId,
        firmId: firm.id,
        title: 'Founder, on handover',
        department: firm.departments[0]?.name ?? 'Management',
        salaryCents: 0,
        since: firm.since - 400 * DAY,
        stance: 'Sold the company and stays until the handover is done.',
        skills: ['how everything works here'],
        mood: 0.6,
        status: 'active'
      })
  );
  schedule('hq.handover', { firmId: firm.id, actorId }, { at: until, key: `handover:${firm.id}` });
}

/** Somebody no longer works there. */
export function leaves(actorId: Id, why: string, at: Ms = clock.now()): Person | undefined {
  const employee = employeeOf(actorId);
  if (employee && !staff.get().byId[actorId]) endEmployment(employee.id, 'resigned', why);
  const person = staff.get().byId[actorId];
  if (!person || person.status === 'left') return undefined;
  staff.set((s) => {
    const p = s.byId[actorId];
    Object.assign(p, { status: 'left', leftAt: at, leftWhy: why });
    // Their people report one level up from now on.
    for (const other of Object.values(s.byId)) if (other.managerId === actorId) other.managerId = p.managerId;
  });
  const firm = getFirm(person.firmId);
  if (firm) {
    changeHeads(firm.id, -1, `${getActor(actorId)?.name ?? 'Somebody'} left`, at);
    edit(firm.id, (f) => {
      const d = f.departments.find(({ name }) => name === person.department);
      if (d) d.count = Math.max(0, d.count - 1);
    });
  }
  return person;
}

export const hasTrustTeam = (firm: Firm): boolean =>
  firm.departments.some(({ name }) => TRUST_TEAM.test(name));
