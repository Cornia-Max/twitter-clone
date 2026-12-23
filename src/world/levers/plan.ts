import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { getActor } from '../actors';
import { worldBrief } from '../brief';
import { companies } from '../company';
import { standing } from '../holdings';
import { playerName } from '../player';
import { fullDate } from '@/ui/format';
import { gripOf, modeOf } from './grips';
import { describe, orderAgainst, pull, stepIn } from './hold';
import { bondsOf, ME, meantBy, nameOf, neighbours, reachOver } from './reach';
import { isHard, saysNo, spanIn, withoutDoubt } from './words';
import type { Id } from '@/contracts/common';
import type { Reach } from './reach';
import type { Hold } from './types';

/** A list for the prompt, each line with a short name the answer can point at. */
export const listed = (reaches: Reach[]): string =>
  reaches
    .map(
      ({ grip, target }, i) =>
        `g${i + 1}: ${gripOf(grip).name} for ${target.thing}${target.name !== target.thing ? ` (${target.name})` : ''}. how: ${gripOf(
          grip
        )
          .modes.map(({ id, what }) => `${id} = ${what}`)
          .join('; ')}`
    )
    .join('\n') || 'nothing';
export const refs = (letter: string, count: number): [string, ...string[]] => [
  'none',
  ...Array.from({ length: count }, (_, i) => `${letter}${i + 1}`)
];
export const byRef = <T>(list: T[], ref: string): T | undefined => list[Number(ref.slice(1)) - 1];
export const words = (text: string | null | undefined, most: number): string =>
  (text ?? '').trim().slice(0, most);

const PLAN = `This world is a game about running companies, and companies here do hard things to each other, wisely or not. The player runs one of them; <head> says who they are, and that is settled. The player weighs using something the company controls against another company. You write the paper that lies on the table before the decision. It has two parts that never mix.
Part one, voices: what the people in <staff> say to the head, honestly, in one to three spoken sentences each, out of their own job. This is the place for every objection, warning and refusal. The lawyer names the contract or the law. The one for sales or partners names whom it costs. The engineer knows what it does to people who use it, and may refuse to build it. They do not agree with each other and do not repeat each other. Somebody with nothing against it says so. price is the rough cost to the company itself in one sentence: money, customers, own dependence. Never numbers of users, traffic or requests.
Part two, said, notice and headline: the texts for the case that the head says yes. The head has heard the objections and does it all the same, so these texts are about something that is done. said is what the company tells the public on that day, two sentences at most, the way such a company really words it: what changes and for how long. They never say that something is refused, declined, not done, reviewed instead or only planned, and never speak about staff, approval or a request. When no rule was broken they do not claim one was and do not say that none was: a company may choose whom it does business with, so the reason is then its own ("We are changing how our service can be used by other providers of AI models"). notice is the letter the other company gets with it: formal, short, from its own product team, with what changes, from when until when, and what they could do. headline is what a newspaper writes then, under 14 words, neutral, saying that it was done.
<holds> is everything the company really controls there. ref and how are the one line and the one way that come closest to the wish, as hard as the head wants it and never milder because somebody is against it. When what they want is not among them, take the nearest all the same, and missing says in one plain sentence what the company does not control. Never invent a means.
inDays is how long until it starts, 0 for at once. countries only when they named some, each by its full English name.`;

export interface Voice {
  id?: Id;
  name: string;
  job: string;
  text: string;
  stand: 'for' | 'against' | 'refuses';
}
export interface Plan {
  by: Id;
  reach: Reach;
  mode: string;
  days: number;
  /** Until the head lets go. */
  open?: boolean;
  inDays: number;
  countries: string[];
  said: string;
  notice: string;
  headline: string;
  truth: string;
  voices: Voice[];
  price: string;
  /** What was asked for and is not the company's to use. */
  missing: string;
}

const JOBS: [job: string, words: RegExp][] = [
  ['general counsel', /counsel|legal|lawyer|complian/i],
  ['head of sales and partnerships', /sales|partner|revenue|business dev|customer|account/i],
  ['engineer', /engineer|developer|technical|infrastructure|platform/i]
];

/** Three who would be asked, real staff first. Whoever has no staff asks people from outside. */
export function advisers(firm: Id): { id?: Id; name: string; job: string }[] {
  const everybody = tryService('hq')?.staff(firm) ?? [];
  // Whoever recruits engineers or answers for the general counsel is neither.
  const staff = everybody.filter(({ title }) => !/recruit|assistant|writer|facilit/i.test(title));
  if (!staff.length && (firm === ME || companies.get().items[firm]))
    return ['lawyer from outside', 'adviser who knows the market', 'freelance engineer'].map((job) => ({
      name: '',
      job
    }));
  const taken = new Set<Id>();
  return JOBS.map(([job, fits]) => {
    const one =
      staff.find(({ actorId, title, lead }) => lead && !taken.has(actorId) && fits.test(title)) ??
      staff.find(
        ({ actorId, title, department }) => !taken.has(actorId) && fits.test(`${title} ${department}`)
      );
    if (one) taken.add(one.actorId);
    return one ? { id: one.actorId, name: nameOf(one.actorId), job: one.title } : { name: '', job };
  });
}

/** One way to use one thing, in the words of the console. */
export const ideaOf = ({ grip, target }: Reach, mode: string): string =>
  `${gripOf(grip).name} for ${target.thing}: ${modeOf(grip, mode).what}.`;

/** Whoever took one of the suggestions as it stands means exactly that. */
const exactly = (asked: string, reaches: Reach[]): { reach: Reach; mode: string } | undefined => {
  for (const reach of reaches)
    for (const { id } of gripOf(reach.grip).modes)
      if (asked.includes(ideaOf(reach, id).slice(0, -1))) return { reach, mode: id };
  return undefined;
};

/** The company's own words in the form such notes have, for when nobody wrote usable ones. */
const plainly = (by: Id, reach: Reach, mode: string, till: string): string =>
  `${nameOf(by)} has made a change to ${gripOf(reach.grip).name} for ${reach.target.thing}: ${modeOf(reach.grip, mode).what}. It applies ${till}.`;

export async function plan(
  by: Id,
  asked: string,
  wanted: { on?: Id; days?: number } = {}
): Promise<Plan | { no: string }> {
  const on = wanted.on ?? meantBy(asked, by);
  const near = on ? [on] : neighbours(by).slice(0, 6);
  const all = near.flatMap((other) => reachOver(by, other)).slice(0, 30);
  if (!all.length)
    return {
      no: on
        ? `${nameOf(by)} holds nothing that ${nameOf(on)} needs.`
        : `${nameOf(by)} holds nothing that others cannot do without.`
    };
  const pinned = exactly(asked, all);
  const reaches = pinned ? [pinned.reach] : all;
  const staff = advisers(by);
  // What the head has chosen counts, then what they wrote, and two weeks when nobody named a time.
  const span = wanted.days ? (wanted.days >= 730 ? 'open' : wanted.days) : (spanIn(asked) ?? 14);
  const till = span === 'open' ? 'until further notice' : `until ${fullDate(clock.now() + span * DAY)}`;
  const forbidden = reaches.flatMap(({ grip, target }) => {
    const order = orderAgainst(by, target.id, { grip, thing: target.thing });
    return order
      ? [`${order.where} has ordered ${nameOf(by)} to let go of ${gripOf(grip).name} for ${target.thing}.`]
      : [];
  });
  const draft = (again = '') =>
    brain.json({
      task: 'levers.plan',
      lane: 'live',
      system: PLAN,
      maxTokens: 1600,
      schema: z.object({
        ref: z.enum(refs('g', reaches.length).slice(1) as [string, ...string[]]),
        missing: z.string().nullable().describe('null when what they asked for is among <holds>'),
        how: z.string().describe('id of the way'),
        inDays: z.number(),
        countries: z.array(z.string()),
        voices: z.array(
          z.object({
            who: z.enum(['s1', 's2', 's3']),
            name: z
              .string()
              .describe('first and last name; invent one that belongs to nobody known when none is given'),
            text: z.string(),
            stand: z.enum(['for', 'against', 'refuses'])
          })
        ),
        price: z.string(),
        said: z.string().describe('published on the day it is done'),
        notice: z.string().describe('sent on the day it is done'),
        headline: z.string().describe('printed after it is done')
      }),
      prompt: [
        worldBrief({ news: 3 }),
        `<head>\n${standing(by) || `${playerName()} runs ${nameOf(by)} and decides there.`}\n</head>`,
        `<company>\n${nameOf(by)}. ${oneLine(getActor(by)?.bio ?? '')}\n</company>`,
        `<holds>\n${listed(reaches)}\n</holds>`,
        `<between_them>\n${near.flatMap((other) => bondsOf(by, other)).join('\n') || 'No public ties besides that.'}\n${near
          .flatMap((other) =>
            reachOver(other, by).map(
              ({ grip, target }) => `${nameOf(other)} in turn holds: ${gripOf(grip).name} for ${target.thing}`
            )
          )
          .slice(0, 8)
          .join('\n')}\n${forbidden.join('\n')}\n</between_them>`,
        `<staff>\n${staff.map(({ name, job }, i) => `s${i + 1}: ${name || 'nobody known yet'}, ${job}`).join('\n')}\n</staff>`,
        `<wish_of_the_head>\n"${quoted(asked.slice(0, 1200))}"\n</wish_of_the_head>`,
        `It lasts ${span === 'open' ? 'until the head lets go of it; no date is named' : `${span} days from the start, ${till} when it starts today`}.`,
        pinned &&
          `The head has chosen this one way: ${gripOf(pinned.reach.grip).modes.find(({ id }) => id === pinned.mode)?.what}.`,
        again
      ]
        .filter(Boolean)
        .join('\n')
    });
  let answer = await draft();
  const useless = ({ said, headline, voices }: typeof answer): boolean =>
    !said.trim() || !voices.length || saysNo(said) || saysNo(headline);
  const found = pinned?.reach ?? byRef(reaches, answer.ref);
  const ways = found ? gripOf(found.grip).modes : [];
  // Whoever says "kick them out" does not mean "a little further down".
  const hardest = !pinned && found && isHard(asked) ? ways.at(-1) : undefined;
  const milder = hardest && modeOf(found!.grip, answer.how.trim()).id !== hardest.id;
  // An empty sheet is no paper to decide on, and a no belongs to whoever says it, not into the public statement.
  if (useless(answer) || milder) {
    const more = await draft(
      [
        milder &&
          `The head means ${answer.ref} and this way, no milder one: ${hardest.id} = ${hardest.what}.`,
        useless(answer) &&
          'The last draft said in said, notice or headline that it is not done. That belongs into voices. Those three are published after it has been done: they say what has changed.'
      ]
        .filter(Boolean)
        .join('\n')
    );
    if (milder) answer = { ...more, ref: answer.ref, how: hardest.id };
    else if (!useless(more) || !answer.voices.length) answer = more;
  }
  const reach = pinned?.reach ?? byRef(reaches, answer.ref);
  if (!reach) return { no: `${nameOf(by)} cannot do that.` };
  const mode = modeOf(reach.grip, pinned?.mode ?? answer.how.trim()).id;
  const said = words(answer.said, 500);
  const notice = words(answer.notice, 1500);
  const headline = words(answer.headline, 140);
  const own = plainly(by, reach, mode, till);
  return {
    by,
    reach,
    mode,
    // Only what the company does not have. A refusal stands with whoever refuses.
    missing:
      pinned || saysNo(answer.missing ?? '') || /refus|not written|verif|appoint/i.test(answer.missing ?? '')
        ? ''
        : words(answer.missing, 240),
    days: span === 'open' ? 730 : span,
    ...(span === 'open' && { open: true }),
    inDays: clamp(Math.round(answer.inDays) || 0, 0, 90),
    countries: answer.countries
      .map((one) => one.trim())
      .filter(Boolean)
      .slice(0, 6),
    said: said && !saysNo(said) ? said : own,
    notice: notice && !saysNo(notice) ? notice : own,
    headline: headline && !saysNo(headline) ? headline : '',
    truth: pinned
      ? `${playerName()} ordered it${answer.voices.some(({ stand }) => stand !== 'for') ? ', although their own people advised against it' : ''}.`
      : `${playerName()} ordered it. In their own words: "${asked.trim().slice(0, 240)}"`,
    voices: answer.voices.slice(0, 3).flatMap(({ who, name, text, stand }) => {
      const one = byRef(staff, who);
      const spoken = withoutDoubt(text);
      return one && spoken
        ? [
            {
              ...(one.id && { id: one.id }),
              name: one.name || name.trim() || one.job,
              job: one.job,
              text: spoken,
              stand
            }
          ]
        : [];
    }),
    price: saysNo(answer.price) ? '' : words(answer.price, 300)
  };
}

/** The head has decided. */
export function goAhead(plan: Plan): Hold {
  const hold = pull({ ...plan, ...plan.reach });
  const hq = tryService('hq');
  // Whoever said no and was overruled takes it home.
  for (const { id, stand } of plan.voices) if (id && stand === 'refuses') hq?.moveMood(id, -0.2);
  for (const { name, text, stand } of plan.voices)
    if (stand !== 'for')
      stepIn(hold.fightId, plan.by, `${name} had advised against it: "${text}"`, clock.now(), true);
  tryService('slack')?.post({
    companyId: plan.by,
    about: 'announcements company leadership',
    app: 'Company console',
    text: `${describe(hold)}. In force from now on, decided by ${playerName()}. What we say publicly: "${hold.said}"`
  });
  return hold;
}
