import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { getActor, rememberActor } from '@/world/actors';
import { faces } from '@/world/faces';
import { standMark } from '@/world/fans/mark';
import { headlines } from '@/world/headlines';
import { record } from '@/world/journal';
import { crowd, persona, personaId } from '@/world/personas';
import { playerName } from '@/world/player';
import { rulesOf } from '../chat/rules';
import { labEntry } from '../race/labs';
import { modelById } from '../race/state';
import { chatAppOf } from './app';
import { once } from './cast';
import { featuresOf } from './features';
import { chairOf } from './lab';
import { staffOf } from './staff';
import type { Id, Ms } from '@/contracts/common';

/* Single people who used the app, not counters. Everybody here is invented and exists elsewhere in this world too. */

export const FEELS = ['glad', 'mixed', 'angry', 'worry'] as const;
export type Feels = (typeof FEELS)[number];
export const SIGNS = [
  'nothing',
  'thumbs up',
  'thumbs down',
  'support ticket',
  'cancelled',
  'store review',
  'post on X',
  'wish'
] as const;
export type Sign = (typeof SIGNS)[number];
export type Act = 'answer' | 'look' | 'refund' | 'suspend';

export interface AppUser {
  id: Id;
  actorId: Id;
  labId: Id;
  at: Ms;
  name: string;
  /** 'Nurse, Ohio' */
  who: string;
  plan: string;
  /** What they did with it that day, and how that went. */
  did: string;
  feels: Feels;
  sign: Sign;
  /** What they wrote about it, to the company or in public. */
  words: string;
  /** Of a store review. */
  stars?: number;
  /** What they would like it to be able to do. */
  wish: string;
  talk: { at: Ms; by: 'us' | 'them' | 'note'; text: string }[];
  suspended?: boolean;
  refunded?: boolean;
  /** They had it out with the company and that is that. */
  settled?: boolean;
  /** Where what they posted stands. */
  postUrl?: string;
  /** Met through a chat of theirs, see messages.ts. */
  viaChat?: boolean;
}

export interface UserDay {
  at: Ms;
  /** What the people for safety worry about, one general sentence each. */
  worries: string[];
  loved: string;
  hated: string;
}

export const people = createSlice(
  'ailabs_people',
  () => ({ users: [] as AppUser[], days: {} as Record<Id, UserDay> }),
  { compact: (s) => ({ ...s, users: s.users.slice(0, 200) }) }
);

export const dayKey = (labId: Id): string => `users:${labId}`;
export const turnKey = (id: Id): string => `user:${id}`;
export const usersOf = (labId: Id, all: AppUser[]): AppUser[] => all.filter((one) => one.labId === labId);
export const userById = (id: Id): AppUser | undefined => people.get().users.find((one) => one.id === id);

const edit = (id: Id, change: (user: AppUser) => void): void =>
  people.set((s) => {
    const user = s.users.find((one) => one.id === id);
    if (user) change(user);
  });

/** New people are met once a day at most, and only while somebody looks. */
export function needsDay(labId: Id, now: Ms = clock.now()): boolean {
  const last = people.get().days[labId]?.at;
  return !!chairOf(labId) && (last === undefined || now - last > DAY);
}

const linkTo = (post: { id: Id; authorId: Id }): string =>
  `https://x.com/${getActor(post.authorId)?.handles.x ?? 'i'}/status/${post.id}`;

const SYSTEM = `You show the head of an AI company single people who used its chat app since yesterday, in a game. All of them are invented; never a real person, brand or company besides the app itself.
Nine people, as different as people are: age, work, money, country (about half from all over the United States, the rest from anywhere), what they want. Most use it for plain everyday things, and most of them are neither thrilled nor furious. At least two had real trouble with it, one of them lost money, time or trust. One does something with it that the company should think about. Something small and unexpected in each, as real life has it; no two alike and nothing that sounds like an advertisement.
did: two or three sentences, what they did with the app and how it ended, concrete enough to picture (a nurse rewrites discharge letters and one had the wrong dose; a shop owner's bot answered nonsense on a Saturday). What happens follows from <what_is_going_on>: a price that went up, a model that is gone, a new feature people try.
sign: what the company sees of it. words: what they wrote themselves, in their own way of writing, with typos where they would make them, 6 to 60 words; empty when sign is nothing or a thumb without a comment.
stars: 1 to 5 for a store review, else 0. wish: what they would like the app to do that it cannot, in a few words, or empty; three of the nine have one.
feels: worry is for somebody the company has to think about for their own or other people's sake.
worries: two or three general sentences from the people for safety, what they are uneasy about this week. General means: never how something is done, no request quoted, no detail anybody could use.
loved, hated: what users liked and disliked most this week, one sentence each, about the app.`;

const Day = z.object({
  people: z
    .array(
      z.object({
        name: z.string(),
        handle: z.string().describe('on X, without @'),
        picture: z.enum(['man', 'woman', 'something else', 'none']),
        work: z.string().describe('1 to 4 words'),
        city: z.string().describe('city and state or country'),
        voice: z.string().describe('how they write, under 12 words'),
        plan: z.string().describe('one of the plans'),
        did: z.string(),
        feels: z.enum(FEELS),
        sign: z.enum(SIGNS),
        words: z.string(),
        stars: z.number(),
        wish: z.string()
      })
    )
    .describe('nine'),
  worries: z.array(z.string()),
  loved: z.string(),
  hated: z.string()
});

/** What changed about the app lately, as far as people who use it notice. */
export function goingOn(labId: Id): string {
  const { product, plans } = chatAppOf(labId);
  const rules = product && rulesOf(product.id);
  const since = clock.now() - 10 * DAY;
  return [
    product
      ? `Plans: ${product.plans.map(({ name, monthlyCents }) => `${name} $${monthlyCents / 100} a month`).join(', ')}.`
      : plans.length > 1
        ? 'Most have it for free, some pay for more.'
        : 'It costs nothing to try them there.',
    rules?.banner && `Across the top of the app stands: ${rules.banner}`,
    rules?.gone.length && `No longer there: ${rules.gone.map((id) => modelById(id)?.name ?? id).join(', ')}.`,
    ...featuresOf(labId)
      .filter(({ stage }) => stage === 'out')
      .slice(0, 5)
      .map(
        ({ name, what, bug, repaired }) =>
          `New: ${name}. ${what}${bug && !repaired ? ` It has a fault: ${bug}` : ''}`
      ),
    ...headlines
      .get()
      .items.filter(
        (one) => one.at > since && (one.tags.includes(labId) || one.actorId === chairOf(labId)?.companyId)
      )
      .slice(0, 8)
      .map(({ title }) => title)
  ]
    .filter(Boolean)
    .map((line) => `- ${oneLine(line as string)}`)
    .join('\n');
}

/** Everybody the page shows is somebody: with a face, a job and an account, and what they posted stands on X. */
export const meetUsers = (labId: Id): Promise<void> =>
  once(dayKey(labId), async () => {
    if (!chairOf(labId)) return;
    const app = chatAppOf(labId);
    const staff = staffOf(labId).map(({ name }) => name);
    const before = usersOf(labId, people.get().users)
      .slice(0, 12)
      .map(({ name, who }) => `${name}, ${who}`);
    const answer = await brain.json({
      task: 'ailabs.inside.users',
      // Only asked while the page is open: after a skipped month hundreds of others would come first.
      lane: 'live',
      system: SYSTEM,
      prompt: [
        `<app>${oneLine(app.name)}, by ${labEntry(labId)?.name}. Plans: ${app.plans.map(({ name }) => name).join(', ')}</app>`,
        staff.length &&
          `<works_there>${oneLine(staff.join(', '))}. Nobody of the nine has one of these names.</works_there>`,
        `<what_is_going_on>\n${goingOn(labId)}\n</what_is_going_on>`,
        before.length && `<met_already>${oneLine(before.join('; '))}</met_already>`
      ]
        .filter(Boolean)
        .join('\n\n'),
      schema: Day,
      maxTokens: 3600
    });
    const now = clock.now();
    const looks = faces();
    const met = answer.people.slice(0, 10).flatMap((one, i): AppUser[] => {
      const name = oneLine(one.name).slice(0, 50);
      const did = oneLine(one.did).slice(0, 600);
      if (!name || !did || staff.includes(name)) return [];
      const seed = `user:${labId}:${now}:${i}`;
      const handle = one.handle.replace(/[^A-Za-z0-9_]/g, '').slice(0, 15);
      crowd.set((s) => {
        s.lives[personaId(seed)] = {
          name,
          handle: handle || `${name.split(' ')[0].toLowerCase()}${i}${String(now).slice(-3)}`,
          city: oneLine(one.city).slice(0, 60),
          occupation: oneLine(one.work).slice(0, 80),
          interests: [],
          voice: oneLine(one.voice).slice(0, 160),
          bio: '',
          picture: one.picture,
          face: looks.profile(seed, one.picture, persona(seed).age)
        };
      });
      const actor = rememberActor(persona(seed));
      const at = now - Math.round(((i + 0.4) / 10) * 20 * HOUR);
      const words = one.words.trim().slice(0, 600);
      const post =
        one.sign === 'post on X' && words
          ? tryService('social')?.postAs({
              actorId: actor.id,
              text: words.slice(0, 270),
              at,
              importance: 0.2
            })
          : undefined;
      return [
        {
          id: newId('user'),
          actorId: actor.id,
          labId,
          at,
          name,
          who: [oneLine(one.work), oneLine(one.city)].filter(Boolean).join(', '),
          plan: oneLine(one.plan).slice(0, 30),
          did,
          feels: one.feels,
          sign: one.sign,
          words,
          ...(one.sign === 'store review' && { stars: Math.min(5, Math.max(1, Math.round(one.stars))) }),
          wish: oneLine(one.wish).slice(0, 200),
          talk: [],
          ...(post && { postUrl: linkTo(post) })
        }
      ];
    });
    if (!met.length) return;
    people.set((s) => {
      s.users.unshift(...met);
      s.days[labId] = {
        at: now,
        worries: answer.worries.slice(0, 3).map((line) => oneLine(line).slice(0, 240)),
        loved: oneLine(answer.loved).slice(0, 240),
        hated: oneLine(answer.hated).slice(0, 240)
      };
    });
  });

const TURN = `You play one user of an AI chat app and, where it is asked for, the support team of its company, in a game. The company has just done something about this user. What follows is what would really follow, no kinder: whoever lost something is not won back with a phrase, whoever is told the truth notices it, a copied answer annoys, a refund settles money and not trust, and somebody locked out without a reason is angry or goes public.
found: only when the company looks into it: what the support team finds out about this case, two sentences, plain, with the cause as far as it can be seen and what could be done. Not always the user's fault, not always the company's. Otherwise empty.
reply: what the user then writes back to the company, as the user, about their own case, in their own way of writing, 4 to 60 words, or empty when they would not answer at all. The company's letter has gone out already and is never written here again: no greeting to the user, no signature of a support team.
feels: how they feel now. settled: true when nothing more is to be expected from them.
post: only if this person would now go public about it: their post on X, at most 240 characters. Otherwise empty.`;
const Turn = z.object({
  found: z.string(),
  reply: z.string().describe('from the user to the company, never the other way round'),
  feels: z.enum(FEELS),
  settled: z.boolean(),
  post: z.string()
});

const DONE: Record<Act, string> = {
  answer: 'The company writes to them.',
  look: 'The company looks into their case. They hear that somebody is on it.',
  refund: 'The company gives them back what they paid this month.',
  suspend: 'The company locks their account.'
};

/** The company does something about one of them, and they react. */
export const treat = (id: Id, act: Act, words = ''): Promise<void> =>
  once(turnKey(id), async () => {
    const user = userById(id);
    const chair = user && chairOf(user.labId);
    if (!user || !chair) return;
    const app = chatAppOf(user.labId);
    const said = words.trim().slice(0, 1500);
    if (act === 'answer' && !said) return;
    const first = user.name.split(' ')[0];
    const ask = (more = ''): Promise<z.infer<typeof Turn>> =>
      brain.json({
        task: 'ailabs.inside.user',
        lane: 'live',
        system: TURN,
        prompt: [
          `<app>${oneLine(app.name)}, by ${labEntry(user.labId)?.name}</app>`,
          `<user>${user.name}, ${user.who}, plan ${user.plan}. Writes like this: ${oneLine(getActor(user.actorId)?.voice ?? '')} ${standMark(getActor(user.actorId))}\nWhat happened: ${user.did}\nFeels: ${user.feels}. ${user.words ? `Wrote (${user.sign}): "${oneLine(user.words)}"` : ''}</user>`,
          user.talk.length &&
            `<so_far>\n${user.talk
              .slice(-8)
              .map(
                ({ by, text }) =>
                  `${by === 'us' ? 'Company' : by === 'them' ? user.name : 'Note'}: ${oneLine(text)}`
              )
              .join('\n')}\n</so_far>`,
          `<now>${DONE[act]}${said ? `\n    ${quoted(said)}` : act === 'suspend' ? ' No reason was given.' : ''}</now>`,
          `${user.name} has read that. Now comes what ${first} does.${more}`
        ]
          .filter(Boolean)
          .join('\n\n'),
        schema: Turn,
        maxTokens: 700
      });
    // Sometimes the letter of the company comes back once more instead of an answer to it.
    const isOurs = ({ reply }: z.infer<typeof Turn>): boolean =>
      new RegExp(
        `^\\W*(?:(?:hi|hello|dear|hey)\\s+)?${first.replace(/[^\p{L}]/gu, '.')}\\b\\s*[,:!]`,
        'iu'
      ).test(reply) || /\b(?:support|team)\W*$/i.test(reply);
    let answer = await ask();
    if (isOurs(answer))
      answer = await ask(
        ` It is ${first} who writes in reply, to the company, and not the company to ${first}.`
      );
    if (isOurs(answer)) answer.reply = '';
    const at = clock.now();
    const post = answer.post.trim().slice(0, 270);
    const published =
      post && tryService('social')?.postAs({ actorId: user.actorId, text: post, at, importance: 0.35 });
    edit(id, (u) => {
      if (said) u.talk.push({ at, by: 'us', text: said });
      else if (act !== 'look')
        u.talk.push({ at, by: 'note', text: act === 'refund' ? 'Got the month back' : 'Account locked' });
      if (act === 'look')
        u.talk.push({
          at,
          by: 'note',
          text: oneLine(answer.found).slice(0, 500) || 'Nothing could be found out about it.'
        });
      if (answer.reply.trim())
        u.talk.push({ at: at + 1, by: 'them', text: answer.reply.trim().slice(0, 700) });
      if (act === 'refund') u.refunded = true;
      if (act === 'suspend') u.suspended = true;
      u.feels = answer.feels;
      u.settled = answer.settled;
      if (published) u.postUrl = linkTo(published);
    });
    record({
      text: `${chair.name}, under ${playerName()}, ${act === 'answer' ? `answered ${user.name}, a user of ${app.name}: "${oneLine(said).slice(0, 160)}"` : act === 'look' ? `looked into what happened to ${user.name}, a user of ${app.name}` : act === 'refund' ? `gave ${user.name}, a user of ${app.name}, the month back` : `locked the account of ${user.name}, a user of ${app.name}`}. Before that: ${user.did}`,
      who: [user.actorId, chair.companyId],
      public: !!published || undefined,
      weight: 0.3,
      at,
      mine: true
    });
  });

/** Given back after a lock that was a mistake. */
export function unlock(id: Id): void {
  edit(id, (user) => {
    delete user.suspended;
    user.talk.push({ at: clock.now(), by: 'note', text: 'Account open again' });
  });
}

/** What an engineer is told when a user's wish or trouble is handed to them. */
export const handOver = (user: AppUser): string =>
  user.wish
    ? `A user, ${user.name} (${user.who}), wishes for this: ${user.wish.replace(/[.\s]+$/, '')}. What happened: ${user.did} Can we build it? What would it take?`
    : `Look at this, please. ${user.name} (${user.who}): ${user.did}${user.words ? ` They wrote: "${oneLine(user.words)}"` : ''} What went wrong, and what can we change in the app?`;
