import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { actors, getActor } from '@/world/actors';
import { orgOf, zoneOf } from '@/world/orgs';
import { inventedSite, siteSays } from '@/world/sites';
import { departmentOf, domainOf, isFreemail, localOf, registrable } from './addresses';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';

/** Who opens the mail at one address, found out once and true from then on. */
export interface Reader {
  /** What the From line of an answer shows. */
  from: string;
  /** Who reads there and what their day is like. */
  who: string;
  /** What they are after themselves. */
  wants?: string;
  /** Prices and ways of a seller. */
  terms?: string;
  /** The domain leads nowhere: mail comes back. */
  nobody?: boolean;
  /** The address of one real person who works there, for whom nobody speaks. */
  staff?: boolean;
  at: Ms;
}

export const readers = createSlice(
  'gmail_readers',
  () => ({
    byAddress: {} as Record<string, Reader>,
    /** Where somebody lives or works, by actor. IANA names. */
    zones: {} as Record<Id, string>
  }),
  {
    compact: (s) => ({
      ...s,
      byAddress: Object.fromEntries(
        Object.entries(s.byAddress)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 400)
      )
    })
  }
);

export const readerAt = (address: string): Reader | undefined =>
  readers.get().byAddress[address.toLowerCase()];

const isZone = (name: string): boolean => {
  try {
    return !!new Intl.DateTimeFormat('en-US', { timeZone: name });
  } catch {
    return false;
  }
};

/** The time zone somebody answers in, as far as anybody knows. */
export function zoneOfActor(actor: Actor | undefined): string | undefined {
  if (!actor) return undefined;
  const org = orgOf(actor);
  return org ? zoneOf(org) : readers.get().zones[actor.id];
}

const SYSTEM = `You know who opens the mail at an email address, so that this person can be played truthfully later. You get the address and what can be found out about it.

Behind an address at an organisation sits somebody with a job: the owner of a shop between two customers, one of three assistants who clear four hundred mails before lunch, an engineer on support duty this week, a night editor. Say who it is at this mailbox of this organisation, how much arrives, what they care about, what they do with mail from someone unknown, and what would make them answer. Go by what the organisation really is and how large it is; use what you know of it.
Behind an address at a public mail service sits an ordinary private person you invent: where they live, what they do, what kind of day they are having. People put their own name, year of birth, trade or hobby into such an address, so that is who it belongs to. Most are not interested in strangers.
Some addresses belong to the site of one private person, or to nobody at all, because the domain is parked, for sale or empty.`;

const Found = z.object({
  kind: z
    .enum(['office', 'staff member', 'private person', 'nobody'])
    .describe(
      'office: a team, a role or the whole place; staff member: the address of one named person there'
    ),
  name: z
    .string()
    .describe('the organisation as it writes its own name, or first and last name of the invented person'),
  from: z
    .string()
    .describe('what the From line of an answer from this mailbox shows: "Acme Support", "Blue Door Books"'),
  about: z
    .string()
    .describe('what it is, where, how large, in one or two plain sentences; for a person their life'),
  terms: z
    .string()
    .nullable()
    .describe(
      'for whoever lives off selling goods or their own work, a freelancer as much as a shop, null for everybody else: what they do not bother with, how they get paid, and how much paper there is at a place of this size before the work starts'
    ),
  prices: z
    .array(
      z.object({
        what: z.string().describe('the thing and the unit the price is for'),
        currency: z.string(),
        asked: z.number().describe('what they name first'),
        least: z.number().describe('the lowest they settle for with a good customer')
      })
    )
    .describe(
      'two to five things people write to a seller or a freelancer for. Everybody inside knows the going rate, also where the website says that prices are on request. Empty for whoever sells nothing'
    ),
  buys: z
    .string()
    .nullable()
    .describe(
      'what this place pays outsiders for (stock, material, data, licences, freelancers), what it usually pays and what it checks first; null where nothing is bought by mail'
    ),
  size: z.enum(['one person', 'a few people', 'dozens', 'hundreds', 'thousands']),
  place: z.string().describe('where they live and work, "Zagreb, Croatia"'),
  job: z.string().nullable().describe('what a private person does for a living, in a few words'),
  timeZone: z.string().describe('IANA name'),
  who: z.string().describe('two or three sentences about whoever opens the mail there'),
  wants: z
    .string()
    .describe(
      'one or two sentences: what they are after themselves these weeks and which mail would be good news for them, such as money they need, a number their boss looks at, stock to get rid of, something they are proud of or tired of; and what they would let slide to get it'
    ),
  voice: z.string().describe('how they write mail, as concretely as you would describe it to an actor')
});

const REACH = {
  'one person': 300,
  'a few people': 1500,
  dozens: 8000,
  hundreds: 60_000,
  thousands: 600_000
} as const;

/** The words of a page without its code. Not for display: it only goes into a prompt. */
function wordsOf(html: string): string {
  const page = new DOMParser().parseFromString(html, 'text/html');
  page.querySelectorAll('script, style, noscript, svg, template, iframe').forEach((node) => node.remove());
  const meta = page.querySelector('meta[name="description"], meta[property="og:description"]');
  return [page.title, meta?.getAttribute('content'), page.body?.textContent]
    .filter(Boolean)
    .map((text) => oneLine(text!.replace(/\s+/g, ' ')))
    .join('\n')
    .slice(0, 1800);
}

async function found(actor: Actor, domain: string): Promise<string> {
  if (!actor.real) {
    const site = inventedSite(domain);
    return [actor.headline, actor.bio, actor.occupation, ...(site?.facts ?? [])]
      .filter(Boolean)
      .map((line) => oneLine(line!))
      .join('\n');
  }
  const org = orgOf(actor);
  if (org) return `${org.name}, ${org.sector}, ${org.country}. ${oneLine(actor.bio ?? '')}`;
  const [page, results] = await Promise.all([mirror.raw(`https://${domain}/`), mirror.webSearch(domain)]);
  return [
    page?.status === 200
      ? `Its website says:\n${wordsOf(page.body)}`
      : 'Its website does not answer or shows nothing.',
    results.length > 0 &&
      `Search results:\n${results
        .slice(0, 5)
        .map(({ title, url, snippet }) => `- ${oneLine(title)} (${url}): ${oneLine(snippet)}`)
        .join('\n')}`
  ]
    .filter(Boolean)
    .join('\n');
}

const running = new Map<string, Promise<void>>();

/**
 * Finds out who reads the mail at an address, before they read it for the first time. Afterwards the actor has its real
 * name, its size and its way of writing. Throws a BrainError when Claude cannot be asked now.
 */
export async function meetReader(actor: Actor, address: string): Promise<void> {
  const key = address.toLowerCase();
  if (readerAt(key) || !brainAvailable('react')) return;
  // Whoever has written to the player, or was met elsewhere, is somebody already.
  if (actor.kind !== 'org' && actor.kind !== 'service' && !(isFreemail(domainOf(key)) && isBlank(actor)))
    return;
  const job =
    running.get(key) ??
    meet(actor, key).finally(() => {
      running.delete(key);
    });
  running.set(key, job);
  await job;
}

const isBlank = ({ relation }: Actor): boolean => relation.familiarity === 0 && !relation.notes.length;

const termsOf = ({ terms, prices, buys }: z.infer<typeof Found>): string | undefined =>
  [
    terms?.trim().slice(0, 600),
    buys && `What they pay for: ${buys.trim().slice(0, 400)}`,
    prices.length > 0 &&
      `What they charge: ${prices
        .map(
          ({ what, currency, asked, least }) =>
            `${what}: they ask ${asked} ${currency}; only somebody who bargains gets it down, to ${least} at the lowest, and nobody says that number beforehand`
        )
        .join('; ')}.`
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 1600) || undefined;

async function meet(actor: Actor, address: string): Promise<void> {
  const domain = registrable(domainOf(address));
  const person = actor.kind === 'persona';
  const facts = person ? '' : await found(actor, domain);
  const answer = await brain
    .json({
      task: 'mail.reader',
      lane: 'react',
      system: SYSTEM,
      prompt: [
        `<address>${address}</address>`,
        person
          ? 'A public mail service.'
          : `At ${oneLine(actor.name)}${actor.real ? '' : ', which exists only in this world'}.`,
        facts && `<known>\n${facts}\n</known>`
      ]
        .filter(Boolean)
        .join('\n'),
      schema: Found
    })
    .catch((error: unknown) => {
      // Not a word about this one: it stays what the address says.
      if (error instanceof BrainError && error.problem === 'refused') return null;
      throw error;
    });
  if (!answer) return;
  const named = person || (actor.real && !orgOf(actor) && actor.id === `org:${domain}`);
  readers.set((s) => {
    s.byAddress[address] = {
      from: answer.from.trim().slice(0, 60) || actor.name,
      who: answer.who.trim().slice(0, 700),
      wants: answer.wants.trim().slice(0, 400),
      terms: termsOf(answer),
      ...(named && !person && answer.kind === 'nobody' && { nobody: true }),
      ...(actor.real && answer.kind === 'staff member' && { staff: true }),
      at: clock.now()
    };
    if (isZone(answer.timeZone)) s.zones[actor.id] ??= answer.timeZone;
  });
  if (!actor.real)
    siteSays(
      domain,
      answer.prices.map(({ what, currency, asked }) => `${what}: ${asked} ${currency}`)
    );
  if (!named) return;
  actors.set((s) => {
    const target = s.byId[actor.id];
    if (!target) return;
    target.name = answer.name.trim().slice(0, 60) || target.name;
    target.voice = answer.voice.trim().slice(0, 300) || target.voice;
    target.bio = answer.about.trim().slice(0, 400) || target.bio;
    if (person) {
      target.occupation = answer.job?.trim().slice(0, 80) || undefined;
      target.location = answer.place.trim().slice(0, 60) || undefined;
      target.age = undefined;
      target.interests = [];
      return;
    }
    target.location ??= answer.place.trim().slice(0, 60) || undefined;
    target.reach = REACH[answer.size];
    // The site of a private person is only a mirror: nobody here speaks for them.
    if (answer.kind === 'private person' || answer.kind === 'nobody') target.simulatable = false;
  });
}

/** Whoever reads there, for a prompt. */
export function describeReader(address: string): string | undefined {
  const reader = readerAt(address);
  if (reader?.staff) return undefined;
  return reader
    ? [reader.who, reader.wants, reader.terms && `Their terms: ${reader.terms}`].filter(Boolean).join(' ')
    : departmentOf(address)?.is;
}

/** 'newsdesk' → 'Newsdesk'. */
const mailbox = (address: string): string => {
  const [local] = localOf(address).split('+');
  if (local.length < 3) return local.toUpperCase();
  return local[0].toUpperCase() + local.slice(1).replace(/[._-]+/g, ' ');
};

/** What stands in the From line of an answer from this address. */
export function senderOf(actor: Actor | undefined, address: string, org?: string): string {
  if (actor && actor.kind !== 'org' && !org) return actor.name;
  const reader = readerAt(address);
  // Nobody signs for a real person: at most their office answers.
  if (reader) return reader.staff ? (actor?.name ?? reader.from) : reader.from;
  const department = departmentOf(address);
  const name = org ?? getActor(actor?.id ?? '')?.name ?? address;
  return department && department.id !== 'front' ? `${name} ${mailbox(address)}` : name;
}
