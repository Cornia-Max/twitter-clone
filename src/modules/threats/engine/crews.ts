import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { DAY } from '@/kernel/clock';
import { clamp, hash } from '@/kernel/rng';
import { actors, rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { TRADES, threats } from './state';
import type { Ms } from '@/contracts/common';
import type { OpeningKind } from '@/contracts/security';
import type { Crew, Trade } from './state';

/* Who tries. Haiku thinks of people; which of them is around depends on what there is to find. */

/** Which trade an opening is for. */
export const TRADE_OF: Record<OpeningKind, Trade> = {
  leaked_key: 'keys',
  open_ssh: 'machines',
  open_notebook: 'machines',
  open_data: 'data',
  no_second_factor: 'people',
  domain_lapsing: 'sites',
  unlimited_cards: 'cards',
  unshielded_site: 'sites',
  former_access: 'people',
  careless_staff: 'people',
  public_address: 'people'
};

const ROLES = ['crook', 'vandal', 'hired', 'finder', 'beggar'] as const;
const MOST_CREWS = 14;

const CASTING = `You invent people who live off, or play with, the carelessness of others on the internet of this world. They are characters in a story: no working instructions, no tool names, no techniques.
Every one is invented: no real person, group, company, nationality cliche or known hacker name. Mix them: a bored teenager, a tired professional with a quota, a pair of cousins, a small crew with an office and lunch breaks, somebody paid by a rival, somebody with a grudge against a whole industry, an honest researcher, somebody who begs for a reward with a copied report.
role: crook (money), vandal (fun or spite), hired (a competitor pays), finder (reports holes honestly and hopes for a reward), beggar (asks for a reward for next to nothing).
name: the name or alias they go by. motive: what they want and why, one concrete sentence. voice: how they write, with quirks of spelling, language and mood, at most 25 words.
trades: which of these they can do, one to three. patience_days: how long they stay on one target. skill: 0 clumsy to 1 professional; most are below 0.6.`;

const castSchema = z.object({
  people: z.array(
    z.object({
      name: z.string(),
      role: z.enum(ROLES),
      motive: z.string(),
      voice: z.string(),
      trades: z.array(z.enum(TRADES)),
      patience_days: z.number(),
      skill: z.number()
    })
  )
});

const clean = (text: string, most: number): string => text.replace(/\s+/g, ' ').trim().slice(0, most);

/** Nobody who exists, here or outside, is ever made an attacker. */
const taken = (name: string): boolean =>
  Object.values(actors.get().byId).some((actor) => actor.name.toLowerCase() === name.toLowerCase());

export function addCrew(input: z.infer<typeof castSchema>['people'][number], at: Ms): Crew | null {
  const name = clean(input.name, 40);
  if (!name || taken(name)) return null;
  const base = persona(`crew:${name}`);
  const alias = name.toLowerCase().replace(/[^a-z0-9]+/g, '') || `anon${hash(name) % 9999}`;
  const honest = input.role === 'finder';
  const skill = clamp(input.skill, 0, 1);
  const actor = rememberActor({
    ...base,
    id: `crew:${alias}`,
    kind: 'persona',
    real: false,
    simulatable: true,
    name,
    // They write from throwaway addresses, not from a network where one could look them up.
    handles: { email: `${alias}@${honest ? 'proton.example' : 'mailbox.example'}` },
    voice: clean(input.voice, 220),
    occupation: honest ? 'security researcher' : undefined,
    headline: undefined,
    bio: undefined,
    interests: [],
    traits: {
      ...base.traits,
      techSavvy: clamp(0.5 + skill / 2, 0, 1),
      warmth: honest ? 0.5 : 0.15,
      generosity: honest ? 0.4 : 0.05,
      activity: 0.7
    }
  });
  const crew: Crew = {
    actorId: actor.id,
    role: input.role,
    trades: input.trades.length
      ? [...new Set(input.trades)].slice(0, 3)
      : [input.role === 'finder' || input.role === 'beggar' ? 'research' : 'people'],
    motive: clean(input.motive, 240),
    patienceDays: clamp(input.patience_days, 0.5, 45),
    skill,
    payTo: actor.handles.email ?? alias,
    earnedCents: 0,
    lastAt: at
  };
  threats.set((s) => {
    s.crews[crew.actorId] = crew;
    // The ones who have not been seen for longest give up, unless they were paid: those come back.
    const all = Object.values(s.crews).sort((a, b) => b.earnedCents - a.earnedCents || b.lastAt - a.lastAt);
    const busy = new Set(
      Object.values(s.incidents)
        .filter((i) => i.status !== 'over')
        .map((i) => i.actorId)
    );
    for (const old of all.slice(MOST_CREWS)) if (!busy.has(old.actorId)) delete s.crews[old.actorId];
  });
  return crew;
}

const honest = (crew: Crew): boolean => crew.role === 'finder' || crew.role === 'beggar';

/** Somebody who could do something with one of these openings. Those who were paid before come first. */
export function suited(kinds: OpeningKind[], at: Ms): Crew[] {
  const wanted = new Set<Trade>(kinds.map((kind) => TRADE_OF[kind]));
  return Object.values(threats.get().crews).filter(
    (crew) =>
      (honest(crew) || crew.trades.some((trade) => wanted.has(trade))) &&
      // Nobody tries again the next morning.
      (at - crew.lastAt > 4 * DAY || crew.lastAt === at)
  );
}

export async function castCrews(kinds: OpeningKind[], at: Ms): Promise<Crew[]> {
  if (!brainAvailable('ambient')) return [];
  const known = Object.keys(threats.get().crews).map((id) => id.replace('crew:', ''));
  const { people } = await brain.json({
    task: 'threats.cast',
    lane: 'ambient',
    system: CASTING,
    prompt: [
      `Trades that would find something right now: ${[...new Set(kinds.map((kind) => TRADE_OF[kind]))].join(', ')}.`,
      known.length && `Already around, invent others: ${known.join(', ')}.`,
      'Invent four. Two or more of them live off one of the trades that would find something right now.'
    ]
      .filter(Boolean)
      .join('\n'),
    schema: castSchema,
    maxTokens: 900
  });
  return people.slice(0, 5).flatMap((person) => addCrew(person, at) ?? []);
}
