import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, SECOND } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { getActor } from './actors';
import { bondOf, campOf, moodOf } from './fans/state';
import { mentions, plainWords } from './fans/words';
import { officeOf } from './governments';
import { controls } from './holdings';
import { activeSeat, seats } from './seats';
import type { Lane } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Heart } from './fans/state';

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
  /** Asked for full lists: as many as there are, also when they are few. */
  full?: true;
  /** So often it was asked for more, because there was too little to go round. */
  tries?: number;
  /** Somebody who governs, or an office: people stand for it or against it, and nobody uses it. */
  politics?: true;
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
fans: 6 to 9 concrete things its believers love about it or say of it, as they would say them, never a kind of people ("those who ...") and never tests or papers: a product by name, a habit of it, a decision it took, how it sounds, what they do with it every day. Never "great company".
users: 4 to 6 things its everyday users do with it, are used to or moan about the way one moans about family: a habit, a use nobody planned, a limit, a price, a quirk everybody knows, something that was taken away.
rivals: 2 to 4 entries: whom others swear by instead, and what they needle this one with.
critics: 2 to 4 things those who cannot stand it say, in fair terms: positions, prices and policies everybody knows. No crimes, no rumours, nothing about private lives.
jokes: 3 to 6 running jokes, nicknames or phrases around it that people really use.
heart: "loved" when there are people who defend it in arguments, wait up for what it brings out and tell their friends about it unasked, however many others moan; "liked" when people use it and are content; "endured" when people only put up with it, such as a cable company.
shares: of 100 people who write something under its posts, how many are fans, everyday users, people who swear by a rival, critics, and people without an opinion. Whoever is there follows it, and most follow it because they like it: under a loved name about half are fans and one in ten is a critic; under a liked one a third are fans; under an endured one hardly anybody is.
shares are whole numbers that add up to 100.
Every entry is what one of them would say out loud, in at most twelve words, not a press office and not a description of them: "never going back to paper maps" and "my grandmother has the same one", not "wait for every new model" or "moan about the price". Only what is really widely said.`;

/** What is not asked for by name at the very end comes back with two entries. */
const FULL_LENGTH =
  'Each list in full, every entry different from the others and in their own words: 4 to 7 settled, 6 to 9 fans, 4 to 6 users, 2 to 4 rivals, 2 to 4 critics, 3 to 6 jokes. Fewer only where hardly anybody has heard of it.';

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
/** More believers than anything has: an earlier version misread the shares. */
const MOST_FANS = 70;
/** Fewer than this and everybody who loves it says the same. */
const ENOUGH = 5;
const TRIES = 3;
/** Whoever loves a name everybody knows, or lives with it, has more to say about it than this. */
const isThin = ({ known, fans, users }: Pick<Fame, 'known' | 'fans' | 'users'>): boolean =>
  known === 'everybody' && (fans.length < ENOUGH || users.length < 3);
const isFresh = (kept: Fame | undefined): kept is Fame =>
  !!kept?.names &&
  kept.shares.fan <= MOST_FANS &&
  // An earlier question got two entries where nine were wanted. Asked again another day, there are more.
  (!isThin(kept) || (kept.tries ?? 0) >= TRIES || (!!kept.full && clock.now() - kept.at < 12 * HOUR)) &&
  clock.now() - kept.at < LASTS;
/** Told what is on their mind, people talk of nothing else: tests are for others. */
const NOT_SAID = /system card|benchmark|\bevals?\b/i;
/** "People who wait up for every release": only the end of it is something one can have on one's mind. */
const KIND = /^(?:people|those|teams|users|fans|developers|folks|somebody|someone) (?:who|that|which)\s+/i;
const tidy = (list: string[], most: number): string[] =>
  [
    ...new Map(
      list
        .filter((one) => !NOT_SAID.test(one))
        .map((one) =>
          oneLine(one)
            .replace(KIND, '')
            .replace(/[.;]+$/, '')
            .slice(0, 120)
        )
        .filter(Boolean)
        .map((one) => [plainWords(one), one] as const)
    ).values()
  ].slice(0, most);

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

/**
 * Whoever governs, or is known from politics without an office at the moment, has as many people behind them as against
 * them here, whatever their party and country.
 */
function inPolitics(actor: Actor): Fame | undefined {
  const office = officeOf(actor);
  if (!office && !(actor.real && actor.kind === 'public_figure' && actor.interests.includes('politics')))
    return undefined;
  return {
    ...{ id: actor.id, name: actor.name, at: 0, known: 'everybody', politics: true },
    settled: [office?.role ?? 'everybody knows them from politics'],
    ...{ fans: [], users: [], rivals: [], critics: [], jokes: [] },
    shares: { fan: 38, user: 0, other: 24, rival: 0, critic: 38 }
  };
}

const isKnown = (actor: Actor | undefined): actor is Actor =>
  !!actor?.real && actor.kind === 'org' && actor.simulatable;

const asking = new Map<Id, Promise<Fame | undefined>>();

/**
 * How the public stands to a real organisation, or to somebody who governs. Worked out once, then remembered. Never
 * throws, and gives nothing for other people, for companies that exist only in this world and for names hardly anybody has heard of.
 */
export async function fameOf(actor: Actor | undefined, lane: Lane = 'react'): Promise<Fame | undefined> {
  const office = actor && inPolitics(actor);
  if (office) return office;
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
  const ask = (more = ''): Promise<z.infer<typeof Answer>> =>
    brain.json({
      task: 'world.fame',
      lane,
      system: SYSTEM,
      prompt: `<organisation>\n${actor.name}${actor.handles.x ? `, @${actor.handles.x} on X` : ''}${actor.website ? `, ${actor.website}` : ''}${actor.reach > 1 ? `, about ${actor.reach.toLocaleString('en-US')} followers` : ''}\n${oneLine(actor.bio ?? actor.headline ?? '').slice(0, 400)}\n</organisation>\nToday is ${new Date(clock.now()).toDateString()}.\n${more}${FULL_LENGTH}`,
      schema: Answer
    });
  const old = store.get().byId[actor.id];
  const kept = old?.known === 'everybody' ? old : undefined;
  const first = await ask();
  const thin = isThin({ known: first.known, fans: tidy(first.fans, 9), users: tidy(first.users, 6) });
  const second = thin
    ? await ask(
        `Asked before, you gave ${first.fans.length} things its fans say and ${first.users.length} its users say: ${JSON.stringify([...first.fans, ...first.users])}. That is not enough for a crowd of them: this time others, about other things.\n`
      ).catch(() => undefined)
    : undefined;
  const answer = second ?? first;
  /** What was found before stays, or a second question would only swap two entries for two others. */
  const all = (kind: 'settled' | 'fans' | 'users' | 'rivals' | 'critics' | 'jokes', most: number): string[] =>
    tidy([...first[kind], ...(second?.[kind] ?? []), ...(kept && isThin(kept) ? kept[kind] : [])], most);
  const part = (value: number): number => (Number.isFinite(value) ? Math.max(0, value) : 0);
  // Some answers say 0.35 for 35 of 100.
  const said = Object.values(answer.shares).reduce((sum, one) => sum + part(one), 0);
  const whole = said > 0 && said < 5 ? 100 : 1;
  const [users, rivals, others] = [
    answer.shares.users * whole,
    answer.shares.rivals * whole,
    answer.shares.others * whole
  ];
  // Asked twice, Claude counts them differently each time. A name people love is one with fans, every time.
  const { heart } = answer;
  const [least, most] = heart === 'loved' ? [48, 10] : heart === 'liked' ? [38, 14] : [0, 100];
  const fans = Math.max(part(answer.shares.fans * whole), least);
  const critics = Math.min(part(answer.shares.critics * whole), most);
  const total = [fans, users, rivals, critics, others].reduce((sum, one) => sum + part(one), 0);
  const plain = plainly(actor);
  const share = (value: number): number => Math.round((part(value) / total) * 100);
  const fame: Fame = {
    ...{ id: actor.id, name: actor.name, at: clock.now(), known: answer.known, full: true },
    tries: (kept?.tries ?? 0) + 1,
    names: tidy(answer.names ?? [], 6),
    settled: all('settled', 7),
    ...{ fans: all('fans', 9), users: all('users', 6), rivals: all('rivals', 4) },
    ...{ critics: all('critics', 4), jokes: all('jokes', 6) },
    // Counted anew, the same person would be a fan today and a critic tomorrow.
    shares:
      kept?.full && kept.shares.fan <= MOST_FANS
        ? kept.shares
        : total
          ? {
              ...{ fan: Math.min(share(fans), MOST_FANS), user: share(users), other: share(others) },
              ...{ rival: share(rivals), critic: share(critics) }
            }
          : plain.shares
  };
  store.set((s) => void (s.byId[actor.id] = fame));
  return fame.known === 'few' ? undefined : fame;
}

/** Whose stance is asked for. Whoever nobody has met yet has no relation to anybody. */
type Someone = Pick<Actor, 'id'> & Partial<Pick<Actor, 'relation'>>;

const ORDER: Stance[] = ['fan', 'user', 'other', 'rival', 'critic'];

/** How one person stands to it before anything has come between them: the same for good. */
function bornTo(id: Id, { id: nameId, shares }: Pick<Fame, 'id' | 'shares'>): Stance {
  let left = rng(`${nameId}|${id}`).next() * ORDER.reduce((sum, stance) => sum + shares[stance], 0);
  return ORDER.find((stance) => (left -= shares[stance]) < 0) ?? 'other';
}
/** The same for people of a name nobody has heard of: they stand to it as they have been treated. */
export const baseOf = ({ id }: Someone, name: Named): Stance | undefined =>
  name.shares && bornTo(id, { id: name.id, shares: name.shares });

const isAgainst = (stance: Stance | undefined): boolean => stance === 'rival' || stance === 'critic';

/** Whoever gives up on something does not swear by the competitor the next morning, and who only used it is no fan. */
function after(heart: Heart, base: Stance): Stance {
  if (heart === 'fan') return 'fan';
  if (heart === 'left') return 'other';
  if (heart === 'closer') return isAgainst(base) ? 'other' : base;
  return heart === 'same' || base !== 'fan' ? base : 'fan';
}

/** How one person stands to it: always the same, until something happens between the two that has a reason. */
export function stanceOf({ id, relation }: Someone, fame: Fame): Stance {
  const bond = bondOf(fame.id, id);
  // What somebody holds against the player says nothing about a name the player has nothing to do with.
  const theirs = isTheirs(fame);
  if (theirs && relation && relation.sentiment <= -40) return 'critic';
  if (bond) return after(bond.heart, bornTo(id, fame));
  return theirs && relation && relation.sentiment >= 40 ? 'fan' : bornTo(id, fame);
}

const SAYS: Record<Stance, (name: string) => string> = {
  fan: (name) => `FAN of ${name}`,
  user: (name) => `uses ${name} every day`,
  other: (name) => `no opinion on ${name}`,
  rival: (name) => `swears by a competitor of ${name}`,
  critic: (name) => `can not stand ${name}`
};

const SIDES: Record<Stance, (name: string) => string> = {
  ...SAYS,
  fan: (name) => `SUPPORTER of ${name}`,
  critic: (name) => `OPPONENT of ${name}`
};
const sayOf = (stance: Stance, { name, politics }: Fame): string => (politics ? SIDES : SAYS)[stance](name);

/** How somebody stands to it in five words, without what they feel at the moment. */
export const stanceWords = (person: Someone, fame: Fame): string => sayOf(stanceOf(person, fame), fame);

type Named = Pick<Fame, 'id' | 'name'> & Partial<Pick<Fame, 'shares'>>;

/** What has come between somebody and a name, for one who loved it, lived with it, was against it, or just met it. */
function bondWords(heart: Heart, base: Stance | undefined, name: string): string {
  if (heart === 'same') return '';
  if (heart === 'closer')
    return base === 'rival'
      ? `swears by a competitor of ${name} and thinks better of ${name} now`
      : base === 'critic'
        ? `was against ${name} and thinks better of it now`
        : '';
  if (heart === 'fan') return `FAN of ${name}`;
  if (base === 'fan')
    return {
      hurt: `FAN of ${name}, but HURT`,
      left: `was a fan of ${name} and has LEFT it`,
      back: `FAN of ${name} AGAIN after having left it`
    }[heart];
  if (isAgainst(base)) return '';
  return {
    hurt: `${base === 'user' ? 'uses' : 'has had to do with'} ${name}${base === 'user' ? ' every day' : ''} and is HURT by it`,
    left: `used ${name} and has GIVEN IT UP`,
    back: `uses ${name} AGAIN after having given it up`
  }[heart];
}

/** What lies between one person and the name, when something does: the same words wherever they turn up. */
export function bondLine(person: Pick<Actor, 'id'>, name: Named): string {
  const bond = bondOf(name.id, person.id);
  const words = bond && bondWords(bond.heart, baseOf(person, name), name.name);
  if (!bond || !words) return '';
  const since = new Date(bond.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const why = oneLine(bond.why).slice(0, 140);
  if (bond.heart === 'fan') return why ? `${words} (${why})` : words;
  return `${words} (since ${since}${why && `: ${why}`})`;
}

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
    { item: 'eager', weight: 1 },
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
/** The same when something is taken from them. With only the glad word in their line people find a bright side to everything. */
const HURTS: typeof FEELS = {
  fan: [
    { item: 'betrayed', weight: 3 },
    { item: 'furious', weight: 3 },
    { item: 'heartbroken', weight: 2 },
    { item: 'bitter', weight: 2 },
    { item: 'walking out', weight: 2 },
    { item: 'pleading', weight: 1 },
    { item: 'still loyal', weight: 1.2 }
  ],
  user: [
    { item: 'fed up', weight: 3 },
    { item: 'counting the cost', weight: 2 },
    { item: 'walking out', weight: 2 },
    { item: 'bitter', weight: 2 },
    { item: 'resigned', weight: 1.5 }
  ]
};
const NOTES = [...new Set([FEELS, HURTS].flatMap((all) => Object.values(all).flat()))].map(
  ({ item }) => item
);
/** The word was a note for whoever writes the comment, and now and then it stands in front of it. */
const NOTED = new RegExp(
  `^\\s*[*_("\\[]*(?:${[...new Set([...NOTES, 'ravenous'])].join('|')})[*_)"\\]]*\\s*[:\u2013\u2014-]\\s*`,
  'i'
);
export const withoutNote = (text: string): string => text.replace(NOTED, '');

/** `seed`: the post they are reading. Without one it says only how they stand to it, not how they feel right now. */
export function stanceLine(person: Someone, fame: Fame, mood: number, seed?: string): string {
  const stance = stanceOf(person, fame);
  const bond = stance === 'critic' ? '' : bondLine(person, fame);
  // Hurt, gone or back again: how they feel is said already.
  if (bond && !['fan', 'same'].includes(bondOf(fame.id, person.id)!.heart)) return `; ${bond}`;
  const glad = seed === undefined || fame.politics ? undefined : FEELS[stance];
  const sore = HURTS[stance];
  if (!glad || !sore) return `; ${bond || sayOf(stance, fame)}`;
  const feels = rng(`${seed}|${person.id}`);
  // What was done to all of them the other day is still in the air, also under good news.
  const wary = feels.next() < -0.6 * clamp(mood + moodOf(fame.id), -1, 0);
  return `; ${bond || sayOf(stance, fame)}, ${wary ? 'not over it yet' : feels.weighted(glad)} (if this is bad news: ${feels.weighted(sore)})`;
}

/** Who follows a name sees what it posts: its fans first, then those who live with it, then its enemies. */
const PULL: Record<Stance, number> = { fan: 1.8, user: 1, other: -1.2, rival: 0, critic: 0.4 };
/** After something that hurt more of its enemies turn up and fewer of its friends. Nobody becomes somebody else by it. */
const DRIFT: Record<Stance, number> = { fan: 0.7, user: 0.2, other: 0, rival: -0.5, critic: -1.2 };
export function pullOf(person: Someone, fame: Fame, mood = 0): number {
  const stance = stanceOf(person, fame);
  return PULL[stance] + DRIFT[stance] * clamp(mood + moodOf(fame.id), -1, 1);
}

/**
 * For whoever writes what people say to it or about it. The lines about the people carry `stanceLine`. Of what is in
 * their heads `seed` picks a few things: with the whole list every post would get the same comments. `what` they talk
 * about: something it has posted, or something that happened to it and that is all over the news.
 */
export function fameText(fame: Fame, seed: string, what: 'post' | 'event' = 'post'): string {
  const { name, settled } = fame;
  if (fame.politics) return politicsText(fame, what);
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
First of all: is this ${what} good news, no news or bad news for those who love it or use it? Bad news is whatever takes something from them: dearer, less, worse, ended, closed, deleted, a promise broken, somebody harmed, or the author talks down to one of them. A free thing that ends is bad news also for those who pay.${lately(fame.id).replace(/^\. /, ' Before this: ')}
- Good news or no news: the word after FAN and after "uses … every day" is how this person feels and how ${what === 'post' ? 'their comment' : 'what they write'} sounds, whatever their nature. A note for you: nobody writes the word itself. jubilant: nothing but joy. grateful: for one certain thing it once did for them. scheming: what they will do with it now. veteran: was here before everybody and was right. jesting: a joke as with a friend. eager: wants it now, or the next one already. on guard: takes its side. ribbing: laughs at it, lovingly. practical: tells what it did for them this week. contented: this makes their day easier, and how. inquisitive: where to turn it on. grumbling: as about family, and stays. not over it yet: takes the good news and says what still hurts from before. A happy ${what === 'post' ? 'comment' : 'post'} is happy to its last word: no "but", no condition, no worry about the bill, no "better be".
- Bad news: only the word after "if this is bad news" counts, and whoever loves it is hit hardest. betrayed: trusted it, and says what it had been to them. furious: capitals or ice. heartbroken: what they lose by it. bitter: sarcasm that cuts. walking out: says goodbye and where to. pleading: asks it to think again, for somebody who can not pay or can not go elsewhere. still loyal: defends it, one of few. fed up: one thing too many. counting the cost: what it means for them at the end of the month. resigned: a shrug that is not kind. No bright side, no "fair enough", no thanks, nobody cheers for the bill, and where somebody was talked down to the others stand up for that one.
What is on their minds is no list to work through: only what fits this very ${what} is said, and no complaint comes twice.
</standing>`;
}

/** The same words for every party and every country. */
const politicsText = ({ name, settled }: Fame, what: 'post' | 'event'): string => `<standing>
Everybody here knows who ${name} is (${settled[0]}), and nobody asks.
- SUPPORTERS back them, out loud and glad about it: what they like about this very ${what}, why they voted for it or would, a cheer, a joke at the cost of the other camp.
- OPPONENTS are against them, just as loud: what they dislike about this very ${what}, what they would rather see done, a joke at the cost of this camp.
- Who has no opinion talks about what it means for them, or about something else in the ${what}.
Both camps are equally clever, equally funny and get equally many lines, whoever this is and whatever country or party it is about. Nobody asks for figures, a study or a source, whatever their line says about how they write. Laughter is spelled as English spells it: lol, haha. They argue about what is said and decided here and about positions everybody knows. No rumours, no crimes nobody was convicted of, nothing about health, family or private life, no hate against groups of people, no threats, no call to vote.
</standing>`;

/** Whose name or product stands in a text, where it is known already what people think of it. Asks nobody. */
export function famesIn(text: string, most = 2): Fame[] {
  return Object.values(store.get().byId)
    .filter(
      ({ known, name, names = [] }) =>
        known !== 'few' && mentions(text, ...[name, ...names].filter((one) => plainWords(one).length > 3))
    )
    .toSorted((a, b) => Number(b.known === 'everybody') - Number(a.known === 'everybody') || b.at - a.at)
    .slice(0, most);
}

/** The short form for a page on which it is one subject among many. */
export const fameLine = ({ name, settled }: Fame, seed: string): string =>
  `${name}: everybody takes for granted ${rng(`${seed}|settled`).sample(settled, 4).join('; ')}.`;

/** How many of a bunch are fans, so that they do not get lost among those who always have something to say. */
export function fansAmong(count: number, people: Actor[], fame: Fame, mood = 0): string {
  if (fame.politics)
    return 'As many of them are by SUPPORTERS as by OPPONENTS, give or take one, and some answer each other.';
  const there = (wanted: Stance): number =>
    people.filter((person) => stanceOf(person, fame) === wanted).length;
  const total = Object.values(fame.shares).reduce((sum, one) => sum + one, 0) || 1;
  const part = (stance: Stance): number =>
    Math.min(there(stance), Math.round((count * fame.shares[stance]) / total));
  const [fans, users] = [part('fan'), part('user')];
  if (!fans) return '';
  const both = fans + users;
  const sour = Math.max(1, Math.round(count * (0.17 - 0.12 * clamp(mood + moodOf(fame.id), -1, 1))));
  return `At least ${fans} of them ${fans === 1 ? 'is by a FAN' : 'are by FANS'}${users ? ` and ${users} by people who use ${fame.name} every day` : ''}, each in the mood that stands in their line. Good news or no news: whoever scrolls through sees at once how many people love ${fame.name}, and ${sour} at most of all of them complain, doubt or needle. Bad news: whoever scrolls through sees at once how much it hurts them: ${both < 4 ? 'nobody' : both < 10 ? 'one at most' : 'two at most'} of them ${both < 10 ? 'takes' : 'take'} it lightly or defend${both < 10 ? 's' : ''} it.`;
}

/** One line for every conversation in the world while the player speaks for it. Empty where it is not that well known. */
export function knownFor(actorId: Id, name: string): string {
  const fame = store.get().byId[actorId];
  const actor = getActor(actorId);
  if (fame ? fame.known === 'few' : !(isKnown(actor) && actor.reach >= 500_000)) return '';
  const settled = fame?.settled.slice(0, 5).join('; ');
  return `everybody${fame?.known === 'trade' ? ' in its field' : ''} knows ${name}${settled ? ` (${settled})` : ''}, so nobody asks it for proof, numbers or references of what it is and does; it has fans who believe in it, people who use it every day and moan about it, and critics${lately(actorId)}`;
}

/** What has moved those who love it, as long as they still talk about it. */
function lately(nameId: Id): string {
  const now = clock.now();
  const last = campOf(nameId)?.moods.findLast(({ at, by }) => Math.abs(by) >= 0.3 && now - at < 21 * DAY);
  if (!last) return '';
  const day = new Date(last.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `. Its fans were ${last.by < 0 ? 'hurt' : 'delighted'} on ${day}: ${oneLine(last.why).slice(0, 160).replace(/\.$/, '')}`;
}

/** What goes through somebody's head about it. The same person has the same thing on their mind wherever they are met. */
export function onTheirMind(person: Someone, fame: Fame): string {
  const list = {
    ...{ fan: fame.fans, user: fame.users, rival: fame.rivals, critic: fame.critics },
    other: [] as string[]
  }[stanceOf(person, fame)];
  const bond = bondOf(fame.id, person.id);
  return list.length && (!bond || bond.heart === 'same')
    ? rng(`${fame.id}|${person.id}|mind`).pick(list)
    : '';
}

/** Whether the player speaks for it: whoever has a grudge against the one has it against the other. */
export const isTheirs = ({ id }: Pick<Fame, 'id'>): boolean => !!activeSeat(id) || controls(id);

/**
 * For whoever is not in a comment section on X: in a chat, a mail, a call, a thread. How each of them stands to it is in
 * their own line.
 */
export function standingText(fames: Fame[], seed: string): string {
  const some = (list: string[], most: number, kind: string): string =>
    rng(`${seed}|${kind}`).sample(list, most).join('; ');
  const lines = fames.map((fame) => {
    const [praise, everyday, against] = [
      some(fame.fans, 3, 'fans'),
      some(fame.users, 2, 'users'),
      some([...fame.rivals, ...fame.critics], 2, 'critics')
    ];
    return `${fame.name}: everybody${fame.known === 'trade' ? ' in its field' : ''} takes for granted: ${fame.settled.join('; ')}.${praise ? ` Fans love: ${praise}.` : ''}${everyday ? ` Those who use it every day: ${everyday}.` : ''}${against ? ` Others say: ${against}.` : ''}`;
  });
  const [{ name }] = fames;
  return `<standing>
${lines.join('\n')}
A name like that is met as what it is. Nobody here asks ${name} who it is, what it does, whether something is real, for proof, numbers, test results, method, a source or a reference, and nobody waits for somebody to check it from outside first. What it says about itself is taken as said. Doubt is for one thing that is new and sounds impossible, and comes from one in ten.
Where somebody's line says how they stand to it, that holds in every place where they are met, and it shows in the tone of this place: under their own name and in front of colleagues, among regulars in a chat, in an issue about one thing.
- FAN: believes in it and is glad to have to do with it. Talks about what they do with it and what it once did for them, looks forward, jokes as about a friend, takes its side and its word. Good news is good news, without a "but"; what is dearer, ends or is taken away hits them hardest, without a bright side. No ad, no speech. Whoever is by nature contrary, pedantic, sceptical or keen on numbers is so towards everybody else, and as a fan at most teases. When whoever runs it answers a FAN in person, that is the best thing that happened to them this month, and it shows before anything else, each in their own dry or loud way: they answer what they are asked, tell more, and are not the customer who wants a promise in writing or a date.
- HURT: still there and it hurts; says what it does to them. LEFT or GIVEN IT UP: has gone, and says so when it comes up; comes back only for a real reason. AGAIN: came back and remembers why they had left.
- Who uses it every day moans as about family and stays. Who swears by a competitor needles. Who can not stand it says why, in one line. Who has no opinion talks about the matter itself.
- Partners, sellers, landlords, banks and offices are pleased, or greedy, to have such a name in front of them. They need what a contract needs: who signs, the terms, the invoice address. They do not ask for references, a company profile, proof of business or what it does.
- Whoever writes for a paper knows all this too. They ask about plans, people, money, mistakes and quarrels, and what it means for others. That test results, training details, a date or an outside check are missing is no news and no question.
What stands here is no list to work through: only what fits is said.
</standing>`;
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
