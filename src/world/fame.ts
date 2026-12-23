import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, SECOND } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { getActor } from './actors';
import { seats } from './seats';
import type { Lane } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/*
 * How people stand to a name they all know. Nobody asks Anthropic for proof that it trains models: some have believed in
 * it for years, some use it every day and moan about it, some swear by the competitor. Whoever is a fan stays one.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody well known is about to be spoken for by the player: what people think of it is worked out. */
    'world.fame': { actorId: Id };
  }
}

export type Stance = 'fan' | 'user' | 'other' | 'rival' | 'critic';

export interface Fame {
  id: Id;
  name: string;
  at: Ms;
  known: 'everybody' | 'trade' | 'few';
  /** What people say when they mean it: 'Claude' for Anthropic. Not there in what an earlier version wrote down. */
  names?: string[];
  /** What nobody would ask proof or numbers for. */
  settled: string[];
  fans: string[];
  users: string[];
  rivals: string[];
  critics: string[];
  jokes: string[];
  /** Of 100 people who come across what it posts. */
  shares: Record<Stance, number>;
}

const store = createSlice('fame', () => ({ byId: {} as Record<Id, Fame> }), {
  compact: ({ byId }) => ({
    byId: Object.fromEntries(
      Object.entries(byId)
        .toSorted(([, a], [, b]) => b.at - a.at)
        .slice(0, 80)
    )
  })
});

const SYSTEM = `You know how people on the internet really talk about the well-known names of their time. For one organisation you write down how those who come across its posts stand to it, so that comments written later ring true.
known: "everybody" when most people online have heard of it or of what it makes, "trade" when only its field has, "few" when hardly anybody has.
names: 1 to 6 names people use when they mean it: what they call it and its best-known products, one to three words each. Only names that mean nothing else: "Claude", "Gmail", never a common word such as "Search" or "Prime".
settled: 4 to 7 things everybody who knows it takes for granted, so that nobody would ask it for proof or numbers of them: what it makes, by name; how big it is; what it has brought out over the years; who uses it. From the supplied facts and common knowledge only.
fans: 6 to 9 concrete things its believers love about it or say of it: a product by name, a habit of it, a decision it took, how it sounds, what they do with it every day. Never "great company".
users: 4 to 6 things its everyday users do with it, are used to or moan about the way one moans about family: a habit, a use nobody planned, a limit, a price, a quirk everybody knows, something that was taken away.
rivals: 2 to 4 entries: whom others swear by instead, and what they needle this one with.
critics: 2 to 4 things those who cannot stand it say, in fair terms: positions, prices and policies everybody knows. No crimes, no rumours, nothing about private lives.
jokes: 3 to 6 running jokes, nicknames or phrases around it that people really use.
heart: "loved" when there are people who defend it in arguments, wait up for what it brings out and tell their friends about it unasked, however many others moan; "liked" when people use it and are content; "endured" when people only put up with it, such as a cable company.
shares: of 100 people who write something under its posts, how many are fans, everyday users, people who swear by a rival, critics, and people without an opinion. Whoever is there follows it, and most follow it because they like it: under a loved name about half are fans and one in ten is a critic; under a liked one a third are fans; under an endured one hardly anybody is.
Every entry in at most twelve words, the way such people put it, not a press office. Only what is really widely said. Fewer entries where you do not know more.`;

const Answer = z.object({
  known: z.enum(['everybody', 'trade', 'few']),
  names: z.array(z.string()),
  settled: z.array(z.string()),
  fans: z.array(z.string()),
  users: z.array(z.string()),
  rivals: z.array(z.string()),
  critics: z.array(z.string()),
  jokes: z.array(z.string()),
  heart: z.enum(['loved', 'liked', 'endured']),
  shares: z.object({
    fans: z.number(),
    users: z.number(),
    rivals: z.number(),
    critics: z.number(),
    others: z.number()
  })
});

const LASTS = 60 * DAY;
const isFresh = (kept: Fame | undefined): kept is Fame => !!kept?.names && clock.now() - kept.at < LASTS;
const tidy = (list: string[], most: number): string[] =>
  list
    .map((one) =>
      oneLine(one)
        .replace(/[.;]+$/, '')
        .slice(0, 120)
    )
    .filter(Boolean)
    .slice(0, most);

/** Nothing could be asked: whoever has a million followers is known all the same. */
function plainly({ id, name, bio, headline }: Actor): Fame {
  const about = oneLine(bio ?? headline ?? '').slice(0, 200);
  return {
    ...{ id, name, at: clock.now(), known: 'everybody' },
    settled: [about || `what ${name} makes and how big it is`],
    ...{ fans: [], users: [], rivals: [], critics: [], jokes: [] },
    shares: { fan: 35, user: 25, other: 20, rival: 10, critic: 10 }
  };
}

const isKnown = (actor: Actor | undefined): actor is Actor =>
  !!actor?.real && actor.kind === 'org' && actor.simulatable;

const asking = new Map<Id, Promise<Fame | undefined>>();

/**
 * How the public stands to a real organisation. Worked out once, then remembered. Never throws, and gives nothing for
 * people, for companies that exist only in this world and for names hardly anybody has heard of.
 */
export async function fameOf(actor: Actor | undefined, lane: Lane = 'react'): Promise<Fame | undefined> {
  if (!isKnown(actor)) return undefined;
  const kept = store.get().byId[actor.id];
  if (isFresh(kept)) return kept.known === 'few' ? undefined : kept;
  const fallback = kept ?? (actor.reach >= 500_000 ? plainly(actor) : undefined);
  if (!brainAvailable(lane)) return fallback;
  let work = asking.get(actor.id);
  if (!work) {
    work = learn(actor, lane).finally(() => asking.delete(actor.id));
    asking.set(actor.id, work);
  }
  return work.catch((error: unknown) => {
    // What people write must not wait for this: they know the name either way.
    if (!(error instanceof BrainError)) console.error('[fame]', error);
    return fallback;
  });
}

async function learn(actor: Actor, lane: Lane): Promise<Fame | undefined> {
  const answer = await brain.json({
    task: 'world.fame',
    lane,
    system: SYSTEM,
    prompt: `<organisation>\n${actor.name}${actor.handles.x ? `, @${actor.handles.x} on X` : ''}${actor.website ? `, ${actor.website}` : ''}${actor.reach > 1 ? `, about ${actor.reach.toLocaleString('en-US')} followers` : ''}\n${oneLine(actor.bio ?? actor.headline ?? '').slice(0, 400)}\n</organisation>\nToday is ${new Date(clock.now()).toDateString()}.`,
    schema: Answer
  });
  const { users, rivals, others } = answer.shares;
  const part = (value: number): number => (Number.isFinite(value) ? Math.max(0, value) : 0);
  // Asked twice, Claude counts them differently each time. A name people love is one with fans, every time.
  const loved = answer.heart === 'loved';
  const fans = loved ? Math.max(part(answer.shares.fans), 48) : answer.shares.fans;
  const critics = loved ? Math.min(part(answer.shares.critics), 10) : answer.shares.critics;
  const total = [fans, users, rivals, critics, others].reduce((sum, one) => sum + part(one), 0);
  const plain = plainly(actor);
  const share = (value: number): number => Math.round((part(value) / total) * 100);
  const fame: Fame = {
    ...{ id: actor.id, name: actor.name, at: clock.now(), known: answer.known },
    names: tidy(answer.names ?? [], 6),
    settled: tidy(answer.settled, 7),
    fans: tidy(answer.fans, 9),
    users: tidy(answer.users, 6),
    rivals: tidy(answer.rivals, 4),
    critics: tidy(answer.critics, 4),
    jokes: tidy(answer.jokes, 6),
    shares: total
      ? {
          ...{ fan: share(fans), user: share(users), other: share(others) },
          ...{ rival: share(rivals), critic: share(critics) }
        }
      : plain.shares
  };
  store.set((s) => void (s.byId[actor.id] = fame));
  return fame.known === 'few' ? undefined : fame;
}

/** From those who love it to those who hate it: when the mood turns, everybody moves one step and nobody jumps. */
const ORDER: Stance[] = ['fan', 'user', 'other', 'rival', 'critic'];

/**
 * How one person stands to it: always the same, until the player gives them a reason. `mood` is how people feel about it
 * lately, -1 to 1.
 */
export function stanceOf({ id, relation }: Pick<Actor, 'id' | 'relation'>, fame: Fame, mood = 0): Stance {
  if (relation.sentiment <= -40) return 'critic';
  if (relation.sentiment >= 40) return 'fan';
  const weights = ORDER.map((stance) => {
    const share = fame.shares[stance];
    if (stance === 'fan') return share * (1 + 0.45 * mood);
    return stance === 'critic' ? share * clamp(1 - 1.5 * mood, 0.4, 2.5) : share;
  });
  let left = rng(`${fame.id}|${id}`).next() * weights.reduce((sum, weight) => sum + weight, 0);
  return ORDER.find((_, i) => (left -= weights[i]) < 0) ?? 'other';
}

const SAYS: Record<Stance, (name: string) => string> = {
  fan: (name) => `FAN of ${name}`,
  user: (name) => `uses ${name} every day`,
  other: (name) => `no opinion on ${name}`,
  rival: (name) => `swears by a competitor of ${name}`,
  critic: (name) => `can not stand ${name}`
};

/**
 * How somebody who likes it feels under one certain post. Asked for as a crowd, Claude lets everybody find something to
 * complain about; told one by one, they are glad each in their own way. Words nobody would type in a comment.
 */
const FEELS: Partial<Record<Stance, { item: string; weight: number }[]>> = {
  fan: [
    { item: 'jubilant', weight: 4 },
    { item: 'grateful', weight: 2 },
    { item: 'scheming', weight: 2 },
    { item: 'veteran', weight: 2 },
    { item: 'jesting', weight: 2 },
    { item: 'ravenous', weight: 1 },
    { item: 'on guard', weight: 1 },
    { item: 'ribbing', weight: 1 }
  ],
  user: [
    { item: 'practical', weight: 3 },
    { item: 'contented', weight: 3 },
    { item: 'inquisitive', weight: 1 },
    { item: 'grumbling', weight: 1.4 }
  ]
};

/** `seed`: the post they are reading. Without one it says only how they stand to it, not how they feel right now. */
export function stanceLine(
  person: Pick<Actor, 'id' | 'relation'>,
  fame: Fame,
  mood: number,
  seed?: string
): string {
  const stance = stanceOf(person, fame, mood);
  const feels = seed === undefined ? undefined : FEELS[stance];
  return `; ${SAYS[stance](fame.name)}${feels ? `, ${rng(`${seed}|${person.id}`).weighted(feels)}` : ''}`;
}

/** Who follows a name sees what it posts: its fans first, then those who live with it, then its enemies. */
const PULL: Record<Stance, number> = { fan: 1.8, user: 1, other: -1.2, rival: 0, critic: 0.4 };
export const pullOf = (person: Pick<Actor, 'id' | 'relation'>, fame: Fame, mood = 0): number =>
  PULL[stanceOf(person, fame, mood)];

/**
 * For whoever writes what people say to it or about it. The lines about the people carry `stanceLine`. Of what is in
 * their heads `seed` picks a few things: with the whole list every post would get the same comments. `what` they talk
 * about: something it has posted, or something that happened to it and that is all over the news.
 */
export function fameText(fame: Fame, seed: string, what: 'post' | 'event' = 'post'): string {
  const { name, settled } = fame;
  const about = (
    kind: 'fans' | 'users' | 'rivals' | 'critics' | 'jokes',
    text: string,
    most: number
  ): string => {
    const some = rng(`${seed}|${kind}`).sample(fame[kind], most);
    return some.length ? ` ${text}: ${some.join('; ')}.` : '';
  };
  return `<standing>
Everybody here${fame.known === 'trade' ? ' who is in its field' : ''} knows ${name} and takes for granted: ${settled.join('; ')}.
So nobody asks who that is, whether it is true, for proof, numbers, a source or somebody who checks it from outside, nobody waits to see it first, and nobody says that words are easy. That is how one talks to strangers. If anybody doubts at all it is one of ten, and one thing that is new in this very ${what}.
- FANS believe in it and are glad about what it does: joy in three words, what they did with it last night, what they will do with this one tonight, a joke as about a friend, a word for whoever needles it. None of them sounds like an ad.${about('fans', 'On their minds', 4)}
- Who uses it every day says what they use it for and what this changes for them.${about('users', 'On their minds', 2)}
- Who swears by a competitor needles.${about('rivals', 'With', 1)}
- Who can not stand it says why, in one line.${about('critics', 'With', 1)}
- Who has no opinion talks about something else in the ${what}, or about themselves.${about('jokes', 'Jokes everybody here gets', 2)}
First of all: is this ${what} good news, no news or bad news for those who use it?
- Good news or no news: the word after FAN and after "uses … every day" is how this person feels and how ${what === 'post' ? 'their comment' : 'what they write'} sounds, whatever their nature. A note for you: nobody writes the word itself. jubilant: nothing but joy. grateful: for one certain thing it once did for them. scheming: what they will do with it now. veteran: was here before everybody and was right. jesting: a joke as with a friend. ravenous: wants it now, or the next one already. on guard: takes its side. ribbing: laughs at it, lovingly. practical: tells what it did for them this week. contented: this makes their day easier, and how. inquisitive: where to turn it on. grumbling: as about family, and stays. A happy ${what === 'post' ? 'comment' : 'post'} is happy to its last word: no "but", no condition, no worry about the bill, no "better be".
- Bad news (dearer, less, worse, taken away, closed, a promise broken, somebody harmed): these words count for nothing. Whoever loves it is hit hardest: betrayed, furious, sad, sarcastic, says what it does to them, says they are leaving. One in five defends it.
What is on their minds is no list to work through: only what fits this very ${what} is said, and no complaint comes twice.
</standing>`;
}

const plainWords = (text: string): string =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/** Whose name or product stands in a text, where it is known already what people think of it. Asks nobody. */
export function famesIn(text: string, most = 2): Fame[] {
  const words = plainWords(text);
  return Object.values(store.get().byId)
    .filter(
      ({ known, name, names = [] }) =>
        known !== 'few' &&
        [name, ...names].some((one) => plainWords(one).length > 3 && words.includes(plainWords(one)))
    )
    .toSorted((a, b) => Number(b.known === 'everybody') - Number(a.known === 'everybody') || b.at - a.at)
    .slice(0, most);
}

/** The short form for a page on which it is one subject among many. */
export const fameLine = ({ name, settled }: Fame, seed: string): string =>
  `${name}: everybody takes for granted ${rng(`${seed}|settled`).sample(settled, 4).join('; ')}.`;

/** How many of a bunch are fans, so that they do not get lost among those who always have something to say. */
export function fansAmong(count: number, people: Actor[], fame: Fame, mood = 0): string {
  const there = (wanted: Stance): number =>
    people.filter((person) => stanceOf(person, fame, mood) === wanted).length;
  const total = Object.values(fame.shares).reduce((sum, one) => sum + one, 0) || 1;
  const part = (stance: Stance): number =>
    Math.min(there(stance), Math.round((count * fame.shares[stance]) / total));
  const [fans, users] = [part('fan'), part('user')];
  if (!fans) return '';
  return `At least ${fans} of them ${fans === 1 ? 'is by a FAN' : 'are by FANS'}${users ? ` and ${users} by people who use ${fame.name} every day` : ''}, each in the mood that stands in their line: whoever scrolls through sees at once how many people love ${fame.name}. Unless it is bad news, ${Math.max(1, Math.round(count / 6))} at most of all of them complain, doubt or needle.`;
}

/** One line for every conversation in the world while the player speaks for it. Empty where it is not that well known. */
export function knownFor(actorId: Id, name: string): string {
  const fame = store.get().byId[actorId];
  const actor = getActor(actorId);
  if (fame ? fame.known === 'few' : !(isKnown(actor) && actor.reach >= 500_000)) return '';
  const settled = fame?.settled.slice(0, 5).join('; ');
  return `everybody${fame?.known === 'trade' ? ' in its field' : ''} knows ${name}${settled ? ` (${settled})` : ''}, so nobody asks it for proof, numbers or references of what it is and does; it has fans who believe in it, people who use it every day and moan about it, and critics`;
}

/** What people think of a company is known before the player says the first word for it. */
export function startFame(): Unsubscribe[] {
  const look = (): void => {
    for (const { companyId, status } of Object.values(seats.get().byId)) {
      const kept = store.get().byId[companyId];
      if (status !== 'active' || isFresh(kept)) continue;
      schedule('world.fame', { actorId: companyId }, { in: 20 * SECOND, key: `world.fame:${companyId}` });
    }
  };
  look();
  return [
    onTask('world.fame', async ({ actorId }) => {
      const actor = getActor(actorId);
      if (!isKnown(actor)) return;
      if (!brainAvailable('react')) return { retryIn: HOUR };
      await fameOf(actor);
    }),
    seats.subscribe((now, before) => now.byId !== before.byId && look())
  ];
}
