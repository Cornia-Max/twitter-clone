import { z } from 'zod';
import { brain } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp, hash } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { getActor, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { endEmployment } from '@/world/company';
import { faces } from '@/world/faces';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { standing } from '@/world/holdings';
import { isTooClose, mailName } from '@/world/inname/mailbox';
import { byTheirNameIn, playerName } from '@/world/player';
import { factsAbout, isTooMuch, NUMBERS, publicFacts } from '@/world/public-facts';
import { activeSeat } from '@/world/seats';
import { getBrand, BRANDS } from '@/ui/brands';
import { changeHeads, numbersLine } from './books';
import { mailFrom, tell } from './tell';
import { edit, employeeOf, getFirm, holdingFor, peopleOf, runs, staff, TRUST_TEAM } from './state';
import type { Business, Figure } from '@/contracts/hq';
import type { Id, Ms } from '@/contracts/common';
import type { Facts, NumberKey, Source } from '@/world/public-facts';
import type { Firm, Person } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The owner has just got the keys: find out what is known, and who works there. */
    'hq.open': { firmId: Id };
    /** The opening file came without any amount of money: the numbers are worked out once more. */
    'hq.count': { firmId: Id };
    /** What somebody there decided to do about the new owner. */
    'hq.move': { actorId: Id; firmId: Id; what: string };
    /** The previous owner's handover is over. */
    'hq.handover': { firmId: Id; actorId: Id };
  }
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Months of costs a company keeps when nobody knows better. */
const MONTHS_KEPT = 12;
const LABEL: Record<NumberKey, string> = {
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
  const told = (key: NumberKey): number | undefined => {
    const value = facts.numbers.find((n) => n.of === key)?.value;
    return value !== undefined && Number.isFinite(value) ? value : undefined;
  };
  const counted = facts.departments.reduce((sum, d) => sum + Math.max(0, d.count), 0);
  const heads = Math.max(1, Math.round(books?.staff ?? (told('staff') || counted || 10)));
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
    firm.seedCashCents ??
    Math.max(
      0,
      // A company nobody has numbers of does not start with an empty account: it would be bankrupt the next day.
      books ? Math.max(costs * 2, revenue * 1.5) : (told('cash') || 0) * 100 || costs * MONTHS_KEPT
    );
  const cite = (source: number | null): string | undefined => (source ? sources[source - 1]?.url : undefined);
  const shown: Record<NumberKey, string> = {
    customers: `${Math.round(books?.customers ?? told('customers') ?? 0).toLocaleString('en-US')} ${facts.unit}`,
    revenue: usd(revenue, { compact: true }),
    costs: usd(costs, { compact: true }),
    staff: heads.toLocaleString('en-US'),
    cash: usd(cash, { compact: true }),
    growthPercent: `${(growth * 100).toFixed(1)}%`
  };
  const figures: Figure[] = [
    ...NUMBERS.flatMap((key): Figure[] => {
      const n = facts.numbers.find((one) => one.of === key);
      if (books && key !== 'cash')
        return [
          { label: LABEL[key], value: shown[key], basis: 'From the books at the sale.', kind: 'books' }
        ];
      const url = n && cite(n.source);
      // Only what somebody published is said about the use of a model.
      if (
        !books &&
        facts.platform === 'ai_model' &&
        (key === 'customers' || key === 'growthPercent') &&
        !(n?.kind === 'public' && url)
      )
        return [];
      return [
        {
          label: LABEL[key],
          value: shown[key],
          basis:
            key === 'cash' && firm.seedCashCents !== undefined
              ? 'Start capital from the company it was taken out of.'
              : key === 'cash' && books
                ? 'About two months of costs, the working capital a seller usually leaves in.'
                : key === 'cash' && !told('cash')
                  ? 'No source. About a year of costs, what a company of this size usually keeps.'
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
        kind: o.kind === 'public' && url ? 'public' : books ? 'books' : 'estimate'
      };
    })
  ];
  const brand = getBrand(brandOf(firm.domain));
  const total = facts.departments.reduce((sum, d) => sum + Math.max(1, d.count), 0) || 1;
  return {
    // A name that long is a description of something else, and half of it is no name at all.
    tool: facts.tool.trim().length > 24 ? 'Admin' : facts.tool.trim() || 'Admin',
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
      mood: 0.55,
      ...(facts.platform === 'ai_model' && !books && { flat: true })
    }
  };
}

const CAST = `You staff an existing company that has somebody new at its top: an owner who bought it, or a chief its board appointed. Invent the people who matter in it: whoever leads each department, and a few further down whom somebody at the top would run into, for better or worse.
They are invented. Never use the name, or a name close to it, of anybody who really works there or founded it.
They fit the place: country, trade, pay, age, how long they have been there. Each is one particular person with a history in this company, not a type.
city: near the office where they work. Where the new head lives has nothing to do with it.
voice: how they write in the company's chat: length, habits, language.
stance: what they honestly think of this change at the top, in their own interest. Few are glad. Some fear for their job, some see a chance, some have an offer elsewhere, some were loyal to whoever was there before, some wanted the job themselves.
What occupies them is the work itself: what they build or sell, the people who use it, a colleague, a rival, their own life. At most one of all of them is somebody for paperwork, sign-off and things in writing.
secret: something only they know that would matter to the new boss: a problem they hide, an offer they have, a friend at a newspaper, what they really think of a colleague. Null when there is none.
firstMove: what they do by themselves within the first weeks because of all this, in one sentence, if anything: resign, ask in the name of the staff for guarantees, bring in the union or the works council, tell somebody outside, present an idea, clear out a drawer. Most do nothing.`;

export { isTooClose, mailName };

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
    avatarUrl: faces().any(id, who.picture, who.age),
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

/** The one at the top is the player. Now and then the list of invented people names them as well. */
const isPlayer = (name = ''): boolean =>
  name.trim().toLowerCase() === playerName().toLowerCase() || isTooClose(name, [playerName()]);

/** Worlds that were opened with the player twice: whoever carries their name was never hired. */
export function dismissDouble(firmId: Id): void {
  const doubles = Object.values(staff.get().byId).filter(
    (p) => p.firmId === firmId && p.id.startsWith('hq:') && isPlayer(getActor(p.id)?.name)
  );
  if (!doubles.length) return;
  staff.set((s) => {
    for (const { id, managerId } of doubles) {
      for (const other of Object.values(s.byId)) if (other.managerId === id) other.managerId = managerId;
      delete s.byId[id];
    }
  });
}

export async function castStaff(firm: Firm, at: Ms): Promise<void> {
  const real = firm.avoid;
  const heads = Math.round(firm.business?.headcount ?? 1);
  const count = Math.min(heads, 14);
  const names = firm.departments.map(({ name }) => name);
  if (!count || !names.length) return;
  const seated = !!activeSeat(firm.id);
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
  const { people } = byTheirNameIn(
    await brain.json({
      task: 'hq.staff',
      lane: 'react',
      system: CAST,
      maxTokens: 9000,
      prompt: [
        worldBrief({ news: 3 }),
        `<company>\n${firm.name}${firm.domain ? ` (${firm.domain})` : ''}: ${firm.about.description}\nOffices: ${firm.about.offices.join('; ') || 'unknown'}. ${numbersLine(firm)}\nDepartments: ${firm.departments.map((d) => `${d.name} (${d.count})`).join(', ')}\n${holdingFor(firm)?.business?.problems.join('\n') ?? ''}\n</company>`,
        real.length > 0 &&
          `<real_people_never_to_be_used>\n${real.join(', ')}\n</real_people_never_to_be_used>`,
        seated
          ? `${standing(firm.id)} Nobody was bought or sold: only the chief changed. The chief is ${playerName()}, who is not in the list. The first one in it is the second in command.`
          : `${playerName()} took it over ${new Date(firm.since).toLocaleDateString('en-US', { dateStyle: 'medium' })}. Who founded it has sold and is not in the list: nobody here is a founder.`,
        `Invent ${count} people. ${seated ? 'Everybody who leads a department is among them, whoever speaks for safety, legal, press, finance and staff first.' : 'With fewer than fifteen on the payroll that is everybody.'}`
      ]
        .filter(Boolean)
        .join('\n'),
      schema: Answer
    })
  );
  const ids: (Id | undefined)[] = [];
  const taken = new Set(peopleOf(firm).map(({ id }) => id));
  const top = people.findIndex(({ name }) => isPlayer(name));
  for (const [i, who] of people.slice(0, count).entries()) {
    if (!who.name.trim() || i === top || isTooClose(who.name, real)) {
      ids.push(undefined);
      continue;
    }
    const above = who.boss !== null && who.boss > 0 && who.boss <= i ? ids[who.boss - 1] : undefined;
    // Whoever was put under the player reports to the player, and that is nobody in the list.
    const direct = !i || (top >= 0 && who.boss === top + 1);
    const person = join(firm, who, direct ? undefined : (above ?? ids.find(Boolean)), at);
    ids.push(taken.has(person.id) ? undefined : person.id);
    if (who.firstMove?.what.trim())
      schedule(
        'hq.move',
        { actorId: person.id, firmId: firm.id, what: who.firstMove.what.trim() },
        { at: at + clamp(who.firstMove.days, 0.1, 30) * DAY + (hash(person.id) % 8) * HOUR }
      );
  }
}

/**
 * Books that were opened on numbers nobody could live by: a well-known company with an empty account from the first day,
 * or with a year in yen read as a month in dollars.
 */
export const lacksNumbers = (firm: Firm): boolean =>
  !!firm.business &&
  firm.stage === 'ready' &&
  firm.kind !== 'own' &&
  firm.seedCashCents === undefined &&
  !holdingFor(firm)?.business &&
  !!getActor(firm.id)?.real &&
  (hasNothing(firm) || hasTooMuch(firm.business));
const hasNothing = (firm: Firm): boolean =>
  firm.figures.some(({ label, value }) => label === LABEL.cash && value === usd(0, { compact: true }));
const hasTooMuch = ({ revenueCents, headcount }: Business): boolean =>
  isTooMuch(revenueCents / 100, headcount);

const BROKE = /^(Pay did not arrive|Bills are not paid|Everybody was paid after all)$/;

export async function countAgain(firm: Firm, at: Ms): Promise<void> {
  const actor = getActor(firm.id);
  if (!actor || !lacksNumbers(firm)) return;
  publicFacts.set((s) => void delete s.byId[firm.id]);
  const { facts, sources } = await factsAbout(actor, 'react');
  const { business, figures, about } = settleFacts(firm, facts, sources, at);
  if (!business || !figures) return;
  const before = firm.departments.reduce((sum, { count }) => sum + count, 0) || 1;
  const poor = hasNothing(firm);
  edit(firm.id, (f) => {
    f.business = {
      ...business,
      reputation: Math.max(f.business?.reputation ?? 0, business.reputation),
      mood: Math.max(f.business?.mood ?? 0, business.mood)
    };
    f.figures = figures;
    if (about) f.about.unit = about.unit;
    // Months closed in the wrong money compare with nothing that comes.
    if (!poor) f.months = [];
    f.effects = f.effects.filter(({ why }) => !BROKE.test(why));
    for (const d of f.departments) d.count = Math.max(1, Math.round((d.count / before) * business.headcount));
    delete f.brokeSince;
  });
  record({
    text: poor
      ? `The opening books of ${firm.name} had been wrong: the company never ran out of money. It has ${usd(business.cashCents, { compact: true })}, and everybody was paid on time.`
      : `Finance found a mistake in the opening books of ${firm.name}: amounts had been read in the wrong currency or for the wrong time. It really takes in ${usd(business.revenueCents, { compact: true })} a month and has ${usd(business.cashCents, { compact: true })}.`,
    who: [firm.id, ...peopleOf(firm).map(({ id }) => id)],
    weight: 0.6,
    mine: true,
    at
  });
}

const underway = new Map<Id, Promise<void>>();
/** Runs once per company, however often somebody asks. A page that closes in the middle starts over. */
export function openFirm(firmId: Id, at: Ms): Promise<void> {
  const busy = underway.get(firmId);
  if (busy) return busy;
  const work = open(firmId, at).finally(() => underway.delete(firmId));
  underway.set(firmId, work);
  return work;
}

async function open(firmId: Id, at: Ms): Promise<void> {
  const firm = getFirm(firmId);
  if (!firm || firm.stage === 'ready' || !runs(firmId) || firm.kind === 'own') return;
  let current = firm;
  if (!firm.business) {
    const actor = getActor(firmId);
    const books = holdingFor(firm)?.business;
    const { facts, sources } = await factsAbout(
      actor ?? { id: firm.id, name: firm.name, real: false, website: firm.domain },
      'react',
      books &&
        `Books of the sale: ${books.description} Sector: ${books.sector}. Revenue ${usd(books.revenueCents)} a month, result ${usd(books.profitCents)}, ${books.customers} customers, ${books.staff} staff, growth ${(books.growth * 100).toFixed(1)}% a month. Built with ${books.techStack.join(', ')}. Problems: ${books.problems.join('; ') || 'none found'}.`
    );
    current = edit(
      firmId,
      (f) =>
        void Object.assign(f, settleFacts(firm, facts, sources, at), {
          avoid: [...facts.people, ...(facts.head ? [facts.head.name] : [])].slice(0, 40)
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
    text: activeSeat(firmId)
      ? `${playerName()} leads ${ready.name} as its ${activeSeat(firmId)!.title} and started work there.`
      : `${playerName()} leads ${ready.name} as its owner and started work there.`,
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
      text: `Hi ${playerName().split(' ')[0]},\n\nyour ${activeSeat(firmId) ? '' : 'owner '}account for ${ready.tool} is active. ${ready.tool} is where ${ready.name} runs its staff, money, product and moderation.\n\n${activeSeat(firmId) ? `Your badge signs you in: open the Admin app on your phone. Your work address is ${workAddress(ready)}.` : `Sign in with your work address (${workAddress(ready)}). We text a code to your phone the first time. The Admin app in the Play Store opens the same console.`}\n\nAccess is logged. Do not share your session.\n\nIT Support`,
      path: '/',
      at
    }
  );
  tell(ready, {
    title: ready.tool,
    body: `Your ${activeSeat(firmId) ? '' : 'owner '}account for ${ready.name} is active.`,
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
