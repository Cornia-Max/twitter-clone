import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { chaos, clamp } from '@/kernel/rng';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { actorCard, actors, getActor, noteAbout } from './actors';
import { inHomeTime, worldBrief } from './brief';
import { currentCompany } from './company';
import { headlines, publishHeadline } from './headlines';
import { overlap, recall, record } from './journal';
import { controls, holdings, standing } from './holdings';
import { findOrg, orgActor, ORGS } from './orgs';
import { grantPowers, NOT_DONE, powersOf } from './powers';
import { getPlayer, playerName } from './player';
import type { AbilityArgs, Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Headline } from './headlines';
import type { Lane } from '@/brain';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'deeds.later': {
      actorId: Id;
      what: string;
      depth: number;
      cause?: string;
      unless?: string;
      /** When it was set in motion, by the real clock: a skipped week is long for the world and short for the deed. */
      askedAt?: Ms;
    };
  }
}

const KINDS = [
  'model_release',
  'product_launch',
  'funding',
  'outage',
  'incident',
  'hire',
  'layoff',
  'incorporation',
  'bankruptcy',
  'milestone',
  'legal',
  'disaster',
  'crowdfunding',
  'controversy',
  'research',
  'other'
] as const satisfies Headline['kind'][];

/**
 * Everything nobody thought of. A mind may do whatever it likes, described in its own words; a referee who takes nobody's
 * side works out what that really does to this world, with the powers they have, and what follows from it later.
 */
const REFEREE = `You are the referee of the world. Somebody decided to do something; you decide what really happens. You take nobody's side and have no interest in a good story, only in what would really follow.
check comes first: in a few words, what in the facts this depends on or contradicts, and whether they have the means, the access, the right, the people and the time. What they cannot do fails, or works only partly, and trying has a price too. Large things take weeks and start with a first step: rule on that step now and put the next one under "later". What was already done is not done a second time. <because> is what happened to them before; it is true, also when the other facts do not mention it, because nobody writes down everybody's day.
outcome is what actually happened, one factual sentence in the past tense with names, numbers and places, as a chronicler would write it down. It stands in the paper, so it does not speak of facts, records or notes that were supplied to you, and what did not happen is no news. When it was not possible, outcome is what came of the attempt: who was turned away, what broke, what it cost. No feelings, no moral, nothing that contradicts the facts.
The player is a free person. Never rule that the player agreed, signed, paid, received, answered, said or lost something, and never invent what the player has or did. What reaches the player or takes something from them needs a listed power among effects; without one the player hears nothing and nothing of theirs changes.
Others are free too: whoever is approached has not answered yet. Rule on the approach, name them under touches, and they will answer for themselves.
Elections, wars, party politics, deaths, crimes by real people or organisations, and words of named politicians do not take place here. A deed that needs them is not possible.
effects are the listed powers this deed amounts to, with their arguments. Use every one that fits and none that does not; a deed can be real without any of them, because people will remember the outcome.
public says whether outsiders could find out right away. importance is how much the wider world would care: 0 nobody, 0.1 a small circle, 0.4 trade press, 0.7 national news, 1 everyone. headline is what a newspaper would put above it, or null when none would.
touches lists the names of others whom it concerns enough to hear of it and react themselves.
later is at most two things that will follow by themselves if nobody interferes, with the hours until then and what would stop it. It is something whoever did this, or the world, does next; never what the player would do: they answer, sign, decide or pay themselves or not at all.
towardsPlayer is how the deed changes what they feel about the player, -20 to 20, usually 0.`;

/** Refusals that name what is there, or say what is missing. A limit or an account that is not theirs is none of them. */
const CAN_BE_PUT_RIGHT =
  /\bwhich\b|several|there (?:is|are)|not said|no such|\bcalled\b|\bneeds?\b|has to|have to|already exists|not (?:a|one of)|nothing (?:to|was)|text:/i;

/** So that a chain of consequences ends some day. */
const DEEPEST = 6;
/** Things in the pipeline. More would turn into noise nobody can follow. */
const MOST_PENDING = 40;
/** Rulings nobody is waiting for, per day of play. */
const AMBIENT_PER_DAY = 60;
const PER_ACTOR = 5;
/** Doing the same thing again within this time is no new deed. */
const SAME_DEED: Ms = 4 * DAY;

export const deedsState = createSlice(
  'deeds',
  () => ({ recent: [] as { actorId: Id; what: string; at: Ms; ambient: boolean }[] }),
  { compact: (s) => ({ recent: s.recent.slice(-400) }) }
);

export interface Outcome {
  happened: boolean;
  text: string;
  public?: boolean;
  importance?: number;
  /** What the powers it amounted to really did, in their words. */
  did?: string[];
  /** What was tried and did not come about, with the reason. */
  failed?: string[];
}

/** Whoever the player means or a text names: a known actor, or an organisation of the directory. */
export function whoIsCalled(name: string): Actor | undefined {
  const wanted = name.toLowerCase().replace(/^@/, '').replace(/^the /, '').trim();
  if (wanted.length < 2) return undefined;
  const org = findOrg(wanted) ?? findOrg(`the ${wanted}`);
  if (org) return orgActor(org);
  const known = Object.values(actors.get().byId)
    .filter(
      (actor) =>
        actor.name.toLowerCase() === wanted ||
        Object.values(actor.handles).some((handle) => handle?.toLowerCase() === wanted)
    )
    .sort((a, b) => b.relation.familiarity - a.relation.familiarity)[0];
  // 'Meta India', 'OpenAI press office': a part of a house is the house. Chase Miller is no bank, though.
  const house = ORGS.filter(
    ({ name: whole }) => whole.length > 2 && whole !== 'Chase' && wanted.startsWith(`${whole.toLowerCase()} `)
  ).sort((a, b) => b.name.length - a.name.length)[0];
  return known ?? (house && orgActor(house));
}

/** A sentence that only says somebody is not in it: 'Nothing about Larkfield is included.' */
const LEAVES_OUT =
  /\bnothing (?:about|on|from)\b|\bno (?:word|mention) (?:of|about)\b|\b(?:is|are|was|were) not (?:mentioned|named|included)\b|\b(?:does|did|do)(?: not|n['’]t) (?:mention|name)\b|\bwithout (?:naming|mentioning)\b/i;

/** Whether a text is about the player or their company. */
export function isAboutPlayer(text: string): boolean {
  const me = getPlayer();
  const names = [me && playerName(), currentCompany()?.name].filter((n): n is string => !!n && n.length > 2);
  return text
    .split(/(?<=[.!?])\s+/)
    .some((sentence) => names.some((name) => sentence.includes(name)) && !LEAVES_OUT.test(sentence));
}

/**
 * Whether a sentence has the player do something: 'The CEO replies to the memo', 'Ana Rios agrees'. In a company they
 * run, its head is the player. Nobody but the player does that.
 */
export function playerDoesIt(what: string, theirs = false): boolean {
  const start = what.trim().toLowerCase().replace(/^the /, '');
  const me = playerName().toLowerCase();
  const names = ['player', ...(getPlayer() && me.length > 2 ? [me, me.split(' ')[0]] : [])];
  if (theirs) names.push('ceo', 'new ceo', 'boss', 'head of the company', 'owner');
  return names.some((name) => start.startsWith(`${name} `));
}

/** A company the player runs, or somebody who works there. */
const underPlayer = (actorId: Id): boolean =>
  controls(actorId) ||
  Object.values(holdings.get().items).some(
    ({ companyId, control }) =>
      control &&
      tryService('hq')
        ?.staff(companyId)
        .some((person) => person.actorId === actorId)
  );

/**
 * Lets somebody use one of their powers at a given moment, which may lie in the past after an absence. Returns what
 * happened, or why it could not be done.
 */
export async function perform(
  actorId: Id,
  powerId: string,
  args: AbilityArgs = {},
  at: Ms = clock.now(),
  /** See `enact`: what nobody does there without the player's order. */
  ordered = false
): Promise<{ done: string; public: boolean; announces: boolean } | { refused: string }> {
  const actor = getActor(actorId);
  if (!actor?.simulatable) return { refused: 'nobody Claude may speak for' };
  const power = powersOf(actor).find(({ id, when }) => id === powerId && (ordered || when !== 'ordered'));
  if (!power) return { refused: 'they can no longer do that' };
  const allowed = power.allow?.(args) ?? true;
  if (allowed !== true) return { refused: allowed };
  const done = await power.run(args, { at });
  if (done.startsWith(NOT_DONE)) return { refused: done.slice(NOT_DONE.length) };
  if (done && !power.recorded)
    record({ text: done, who: [actorId], public: power.public ?? false, weight: power.weight ?? 0.3, at });
  return { done, public: power.public ?? false, announces: power.announces ?? false };
}

const NO_NEWS = /^(?:no|nothing)\b|\b(?:on|no|any) records?\b|\bnot (?:recorded|documented)\b/i;

export async function enact(
  actorId: Id,
  deed: string,
  options: {
    because?: string;
    lane?: Lane;
    depth?: number;
    at?: Ms;
    /** The player runs this company and ordered it, so its people may also do what nobody else decides there. */
    ordered?: boolean;
  } = {}
): Promise<Outcome | null> {
  const actor = getActor(actorId);
  if (!actor?.simulatable || !deed.trim()) return null;
  const { because, lane = 'react', depth = 0, at = clock.now() } = options;
  const ambient = lane === 'ambient';

  const lately = deedsState.get().recent.filter((d) => at - d.at < SAME_DEED);
  const own = lately.filter((d) => d.actorId === actorId);
  // The head of a company may order the same thing again, for example because it did not come out right.
  if (!options.ordered && own.some(({ what }) => overlap(what, deed) > 0.75)) return null;
  const today = lately.filter((d) => d.ambient && at - d.at < DAY);
  if (
    ambient &&
    (today.length >= AMBIENT_PER_DAY || today.filter((d) => d.actorId === actorId).length >= PER_ACTOR)
  )
    return null;

  const powers = powersOf(actor).filter(
    ({ id, when }) => id !== OWN_IDEA && (when !== 'ordered' || options.ordered)
  );
  const known = recall({ actorId, about: `${deed} ${because ?? ''}`, limit: 12, at });
  const Ruling = z.object({
    check: z.string().describe('under 25 words'),
    possible: z.boolean(),
    outcome: z.string(),
    effects: z.array(
      z.object({
        id: z.enum(['none', ...powers.map(({ id }) => id)] as [string, ...string[]]),
        amount: z.number().nullable(),
        text: z.string().nullable()
      })
    ),
    ...(options.ordered && {
      left: z
        .array(z.string())
        .describe(
          'usually empty. Each part of the order itself that would have to stand in an account, an app, a repository, a page or a file and that none of the effects above does: what it is and why it cannot be done here, one plain sentence each, as a colleague tells it to the head, without a word about powers, effects or lists. Another way to do what is done already is no part of the order'
        )
    }),
    public: z.boolean(),
    importance: z.number().describe('0 to 1'),
    headline: z.string().nullable().describe('under 14 words'),
    kind: z.enum(KINDS),
    touches: z.array(z.string()),
    later: z
      .array(z.object({ hours: z.number(), what: z.string(), unless: z.string().nullable() }))
      .describe('0 to 2'),
    towardsPlayer: z.number()
  });
  const rule = (more = '') =>
    brain.json({
      task: ambient ? 'agency.referee' : 'world.referee',
      lane,
      system: REFEREE,
      prompt: [
        worldBrief({ at }),
        `<who>\n${actorCard(actor)}\n</who>`,
        controls(actorId) && standing(actorId),
        known.length > 0 && `<facts>\n${known.join('\n')}\n</facts>`,
        own.length > 0 &&
          `<did_lately>\n${own
            .slice(-5)
            .map(({ what }) => `- ${what}`)
            .join('\n')}\n</did_lately>`,
        powers.length > 0 &&
          `<powers>\n${powers.map(({ id, what }) => `${id}: ${what}`).join('\n')}\n</powers>`,
        because && `<because>\n${because}\n</because>`,
        // Its staff report the work as finished before anything has changed. Taken at its word, nothing ever would.
        options.ordered &&
          '<ordered>\nThe company does this on the order of its head, and this is the moment it takes effect: a post, an account, a page, a price, an app or a status page of the company changes through the listed power and through nothing else. The power that fits belongs among effects, with the words and numbers of the order. If something like it was done before, or people already call it finished, the head wants it all the same. What the listed powers say is there was read this very moment: it is there, whatever anybody remembers, wrote or reported about it. The head is rightly in office, the order is approved with it, and the company has full access to its own accounts and pages everywhere: missing access, a missing approval or a check that is still open is never why it fails. It fails only when it is against the law or would hurt people, or when no listed power can do it, and then outcome says which. Everything of the order that a power can do is done. What none of them can do stands under left, so that nobody tells the head it was.\n</ordered>',
        `<deed>\n${deed.slice(0, 1200)}\n</deed>`,
        more
      ]
        .filter(Boolean)
        .join('\n'),
      schema: Ruling
    });
  let ruling = await rule();
  // One wrong no would leave a valid order undone for good: it is looked at once more, with what alone may stop it.
  if (options.ordered && !ruling.possible)
    ruling = await rule(
      `<again>\nThe first ruling was no: "${oneLine(ruling.outcome).slice(0, 300)}" It stands only if the deed itself breaks a law, hurts people, or no listed power can do it. Who heads the company is settled by this world and is not a claim of anybody: doubts about the appointment, about an approval, a record or a check, or about who gives the order, are mistaken. If it was one of those, it is possible, and the power that fits is among effects.\n</again>`
    );

  let text = ruling.outcome.trim();
  if (!text) return null;
  deedsState.set((s) => void s.recent.push({ actorId, what: deed.slice(0, 200), at, ambient }));
  const importance = clamp(ruling.importance, 0, 1);
  const touched = ruling.possible
    ? [
        ...new Set(
          ruling.touches.flatMap((name) => whoIsCalled(name)?.id ?? []).filter((id) => id !== actorId)
        )
      ].slice(0, 5)
    : [];
  const remember = (): void =>
    void record({
      text,
      // Whoever it concerns hears of it, so from now on they know.
      who: [actorId, ...touched],
      public: ruling.public,
      weight: 0.2 + importance * 0.8,
      at
    });
  // "No such appointment is on record" is an answer to whoever asked, and as a memory it would deny what is true.
  const noNews = !ruling.possible && NO_NEWS.test(text);
  if ((!options.ordered || !ruling.possible) && !noNews) remember();
  noteAbout(actorId, null, clamp(ruling.towardsPlayer, -20, 20), 1, at);
  if (!ruling.possible) return { happened: false, text, public: ruling.public, importance };

  const did: string[] = [];
  const carry = async (effects: typeof ruling.effects): Promise<{ part: string; why: string }[]> => {
    const refused: { part: string; why: string }[] = [];
    for (const { id, amount, text: argument } of effects.slice(0, options.ordered ? 6 : 4)) {
      if (id === 'none') continue;
      const result = await perform(
        actorId,
        id,
        {
          ...(amount !== null && Number.isFinite(amount) && { amount }),
          ...(argument?.trim() && { text: argument.trim() })
        },
        at,
        options.ordered
      );
      if ('refused' in result)
        refused.push({ part: `${id}: ${oneLine(argument ?? '').slice(0, 700)}`, why: result.refused });
      else if (result.done) did.push(result.done);
      // Word passed on leaves nothing to look at, but whoever ordered it hears that it was done.
      else if (options.ordered && id === 'tell_somebody' && argument)
        did.push(`Told ${oneLine(argument).slice(0, 300)}`);
    }
    return refused;
  };
  let refused = await carry(ruling.effects);
  // "Which of the two?" has its answer in the order more often than not: whoever sits there looks once more and does it.
  const open = options.ordered
    ? refused.filter(({ why }) => CAN_BE_PUT_RIGHT.test(why) && !/\blimit\b|cannot be reached/i.test(why))
    : [];
  if (open.length) {
    const second = await rule(
      `<second_try>\nDone already, and never done again: ${did.map(oneLine).join(' / ') || 'nothing yet'}\nThese did not go through:\n${open
        .map(({ part, why }) => `- ${part}\n  because: ${oneLine(why).slice(0, 700)}`)
        .join(
          '\n'
        )}\nEffects now holds only these, put right with what the reasons and the order say: the exact name, address or number that is there, in the form the power asks for. One that the order leaves open, or that is not there, is left out: nobody guesses which one was meant.\n</second_try>`
    ).catch((error: unknown) => {
      // The rest has happened and must not happen again because of this.
      if (error instanceof BrainError) return null;
      throw error;
    });
    if (second?.possible && second.effects.some(({ id }) => id !== 'none')) {
      const before = did.length;
      const still = await carry(second.effects);
      const solved = did.length - before;
      if (solved)
        refused = [
          ...refused.filter((one) => !open.includes(one)),
          ...open.slice(solved + still.length),
          ...still
        ];
    }
  }
  const failed = refused.map(({ why }) => why);
  if (options.ordered) {
    // What nobody there has the means for is told like everything else that did not work, not passed over.
    for (const part of (ruling as { left?: string[] }).left ?? [])
      if (part.trim().length > 12 && !/^(?:none|nothing)\b/i.test(part.trim()))
        failed.push(oneLine(part).slice(0, 300));
    // An order counts for what its powers did: "deleted" in the paper while the page still stands would be a lie that
    // everybody repeats from then on, the staff too.
    if (failed.length) text = did.join(' ');
    if (!text) return { happened: true, text: failed.join(' '), public: false, importance, did, failed };
    remember();
  }
  const title = (!failed.length && ruling.headline?.trim()) || text;
  if (ruling.public && importance >= 0.15 && !inTheNews(actorId, title, at))
    publishHeadline({
      title,
      facts: text,
      kind: ruling.kind,
      about: isAboutPlayer(text) ? 'player' : 'world',
      actorId,
      importance,
      tags: [],
      at
    });

  if (touched.length) tryService('agency')?.stir({ actorIds: touched, about: text });
  // Every link of a chain is less likely than the last one, and the pipeline is finite.
  const room = Math.min(depth ? 1 : 2, MOST_PENDING - pendingTasks('deeds.later').length);
  // What a company does next that its head has not ordered is for the head to order.
  if (depth < DEEPEST && !options.ordered)
    for (const { hours, what, unless } of ruling.later.slice(0, Math.max(0, room)))
      if (
        what.trim() &&
        !playerDoesIt(what, underPlayer(actorId)) &&
        (depth < 2 || chaos.chance(1.4 / depth))
      )
        schedule(
          'deeds.later',
          {
            actorId,
            what: what.trim(),
            depth: depth + 1,
            cause: text,
            askedAt: Date.now(),
            ...(unless?.trim() && { unless: unless.trim() })
          },
          { at: at + clamp(hours, 0.2, 24 * 120) * HOUR }
        );
  return { happened: true, text, public: ruling.public, importance, did, failed };
}

/**
 * Whether the papers have it already. A company that announces what was reported about it an hour ago, in its own words,
 * is no second event for everybody to write about.
 */
const inTheNews = (actorId: Id, title: string, at: Ms): boolean =>
  headlines
    .get()
    .items.some(
      (item) => item.actorId === actorId && Math.abs(at - item.at) < DAY && overlap(item.title, title) >= 0.8
    );

/** Everybody has this one. */
export const OWN_IDEA = 'own_idea';

/** Called once at boot by the `agency` module. */
export function startDeeds(): Unsubscribe[] {
  return [
    grantPowers(
      'deeds',
      (actor) => [
        {
          id: OWN_IDEA,
          what: 'anything else they would really do that is not on this list, in your own words. text: exactly what they do, to or with whom, how and why. Prefer this to squeezing an idea into something listed that does not fit.',
          allow: ({ text }) => ((text?.trim().length ?? 0) > 8 ? true : 'say what exactly they do'),
          run: async ({ text = '' }, moment) => {
            await enact(actor.id, text, { at: moment?.at });
            return ''; // recorded by the referee
          }
        }
      ],
      { always: true }
    ),
    onTask('deeds.later', async ({ actorId, what, depth, cause, unless, askedAt = 0 }, task) => {
      const waited = Math.min(waitedFor(task), Date.now() - askedAt);
      if (waited > 7 * DAY || playerDoesIt(what, underPlayer(actorId))) return;
      if (!brainAvailable('ambient')) return { retryIn: 20 * MINUTE };
      try {
        await enact(actorId, what, {
          lane: 'ambient',
          depth,
          at: task.at,
          because: [
            `This was set in motion earlier${cause ? ` ("${cause}")` : ''} and is due since ${inHomeTime(task.at, { dateStyle: 'medium', timeStyle: 'short' })}.`,
            unless && `It would be stopped by: ${unless}.`,
            'If the facts changed in the meantime, it happens differently or not at all.'
          ]
            .filter(Boolean)
            .join(' ')
        });
      } catch (error) {
        if (error instanceof BrainError && waited < 48 * HOUR) return { retryIn: 20 * MINUTE };
      }
    })
  ];
}
