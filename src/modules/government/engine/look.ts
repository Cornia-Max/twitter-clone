import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { isScheduled, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { actorCard, findActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { deliverEmail, playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { CHARACTERS, countryName, leaderOf, officialOf, officialsOf } from '@/world/governments';
import { atThere, chamberOf, isoThere } from '@/world/governments/seats';
import { LIMITS } from '@/world/governments/voice';
import { publishHeadline } from '@/world/headlines';
import { overlap, record } from '@/world/journal';
import { getPlayer, playerName } from '@/world/player';
import { usd } from '@/world/money';
import { settings } from '@/world/settings';
import { insideMark } from '@/world/story/door';
import { reachesPlayer } from './effects';
import { actUrl, boxOf, collects, editAct, government, KIND_NAME, KINDS, unnumbered } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Official } from '@/world/governments';
import type { Act } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A government looks at what has happened and decides whether it does something. */
    'government.look': { cause?: string; by?: string; order?: string };
    /** Whoever decided it says so on X. */
    'government.post': { actId: string };
  }
}

/** Between two acts about AI or the player. */
export const GAP: Ms = 3.5 * DAY;
const PACE = { calm: 7, normal: 4, busy: 3 };

const SYSTEM = `You decide what governments of this world do next. You get the officials who could act, what has really been in the news, what has happened in this world and what they did lately. One of them does one thing, or nobody does anything.
Governments act for reasons of their own: a promise, a rival, pressure at home, money, a crisis, a grudge, a chance to shine. Large powers do not act because of a small company; they act on what is large, or on somebody they have dealt with. Small countries act on what brings jobs, tax and power. Choose what fits this official's powers, country and temper, and vary countries and kinds; do not repeat what was done lately. <order> is something an official has already decided in person: then it is that, by that official, in the form it would really take there, or nothing when their office cannot do it.
Everything has the real form of that country: who signs, what it is called there, what it obliges whom to do, dates, thresholds, amounts, and the way against it (comment period, court, appeal, vote in parliament). A president cannot do alone what needs a parliament: that is a bill. Give no number to it, that is added.
title is the official title. summary is one factual sentence as a newspaper would put it. text is the document itself in markdown, never under 110 words and up to 190, with three or more headed sections or numbered points (who is bound, what they must do or get, amounts, dates, exceptions), precise, in English, no letterhead, no signature. reason is one sentence saying what in the news or this world led to it. fight is two sentences, 25 to 60 words: which agency, court or committee somebody concerned turns to, with what, and until which date; for a tender, a subsidy or a consultation: who may apply or answer, where, with what and by which date.
concerns: player when it is addressed to the player or their company, ai when it is about AI companies, chips, exports or data centres in general, otherwise other. inForceDays: 0 to 60 until it takes effect. endsInDays: 7 to 180 until the deadline or the end. next is what comes next and on what the outcome depends, under 15 words, no date.
effects is what really changes while it is in force, at most two, exactly what the document says, empty when it changes nothing by itself (a hearing, an inquiry, a statement, most bills). on: hardware, the price of servers, chips and graphics cards in that country (a tariff, an import or export rule, a subsidy for machines); permits, how long building permits and grid connections take there; costs, what running such a company costs there (a tax, a fee, a duty to test or report); reputation, how the companies concerned are seen. percent: plus is a burden (dearer, longer, dearer to run, worse seen), minus a relief. hardware and permits up to 25, the others 0.5 to 8.
duty only when companies concerned have to hand something in (a report, a registration, figures): what (only the names of the papers, under 20 words), in how many days (10 to 60), and the fine for a company that does not, in thousands of dollars; else null.
budgetMillions only for a tender or a subsidy. hearingInDays only for a hearing the player is called to: 6 to 25.
announces is true when this official would boast or thunder about it in public, on X.
importance 0 to 1: how much the wider world cares; most are 0.2 to 0.5.
Nothing about wars, attacks, deaths, elections, crimes or family of real people. An act on AI concerns companies, chips, exports, energy, safety duties and money, never how good a model is.`;

const Decision = z.object({
  why: z.string().describe('under 30 words: who has a reason to act now, or why nobody has'),
  acts: z.boolean(),
  by: z.string().describe('handle of the official from the list, empty when nobody acts'),
  kind: z.enum(KINDS),
  title: z.string(),
  summary: z.string(),
  text: z.string(),
  reason: z.string(),
  fight: z.string(),
  concerns: z.enum(['player', 'ai', 'other']),
  inForceDays: z.number(),
  endsInDays: z.number().nullable(),
  next: z.string(),
  effects: z.array(
    z.object({ on: z.enum(['hardware', 'permits', 'costs', 'reputation']), percent: z.number() })
  ),
  duty: z.object({ what: z.string(), days: z.number(), fineThousands: z.number() }).nullable(),
  budgetMillions: z.number().nullable(),
  hearingInDays: z.number().nullable(),
  announces: z.boolean(),
  importance: z.number()
});

/** How it is counted in this world: a number nobody can look up in a real gazette. */
export function numberOf(country: string, at: Ms, before: Act[]): string {
  const year = new Date(at).getUTCFullYear();
  const start = `SIM-${country}-${year}-`;
  // The highest one, not how many there are: old ones leave the list.
  const last = before.reduce(
    (most, act) =>
      act.number.startsWith(start) ? Math.max(most, Number(act.number.slice(start.length))) : most,
    0
  );
  return `${start}${String(last + 1).padStart(3, '0')}`;
}

/** Whose turn it could be: the player's own country, where the company is, the powers that matter, whoever knows them. */
function stage(at: Ms, by?: string): Official[] {
  const home = getPlayer()?.home.countryCode ?? 'US';
  const own = by ? officialOf(by) : undefined;
  if (own) return [own];
  const lately = new Set(
    government
      .get()
      .acts.filter((act) => at - act.at < 12 * DAY)
      .map(({ country }) => country)
  );
  const others = [
    'US',
    'EU',
    'CN',
    'GB',
    'IN',
    'JP',
    'KR',
    'FR',
    'DE',
    'AE',
    'SA',
    'CA',
    'BR',
    'NG',
    'KE',
    'IT',
    'MX'
  ];
  const known = others
    .flatMap(officialsOf)
    .filter(({ handle }) => (findActor('x', handle)?.relation.familiarity ?? 0) > 3);
  const countries = [...new Set([home, 'US', 'EU', ...chaos.sample(others.slice(2), 3)])].filter(
    (code) => code === 'US' || !lately.has(code)
  );
  return [
    ...new Set([
      ...known,
      ...countries.flatMap((code) => {
        const all = officialsOf(code);
        const leader = leaderOf(code);
        const works = all.filter((o) => o.kind === 'minister' || (o.kind === 'office' && code === 'CN'));
        return [...(leader ? [leader] : []), ...chaos.sample(works, code === 'US' ? 3 : 1)];
      })
    ])
  ].slice(0, 12);
}

const listed = (official: Official): string => {
  const handle = official.handle || `none:${official.country}`;
  const relation = official.handle ? findActor('x', official.handle)?.relation : undefined;
  const notes = relation?.notes.slice(-3).map(({ text }) => text) ?? [];
  const inside = official.handle ? insideMark(findActor('x', official.handle)) : '';
  return oneLine(
    `${handle}: ${official.name}, ${official.role}, ${official.of}.${
      CHARACTERS[handle.toLowerCase()] ? ` ${CHARACTERS[handle.toLowerCase()].slice(0, 170)}…` : ''
    }${notes.length ? ` With ${playerName()}: ${notes.join(' ')}` : ''} ${inside}`
  );
};

const byKey = (stageOf: Official[], key: string): Official | undefined => {
  const wanted = key.replace(/^@/, '').toLowerCase();
  return stageOf.find((o) => (o.handle || `none:${o.country}`).toLowerCase() === wanted);
};

const dueForOne = (at: Ms): boolean =>
  !government.get().acts.some((act) => act.concerns !== 'other' && Math.abs(at - act.at) < GAP);

type Answer = z.infer<typeof Decision>;

const DATED =
  /\d|\b(january|february|march|april|june|july|august|september|october|november|december|within (a|one|two|three|four))\b/i;
const wordsIn = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

/** What is missing in a document that nobody could work with. */
export function tooThin({
  acts,
  kind,
  text,
  fight
}: Pick<Answer, 'acts' | 'kind' | 'text' | 'fight'>): string {
  if (!acts || kind === 'statement') return '';
  return [
    wordsIn(text) < 90 &&
      `text has ${wordsIn(text)} words: write the whole document, at least 110, in headed sections`,
    (wordsIn(fight) < 14 || !DATED.test(fight)) &&
      'fight must name the agency, court or committee, what one hands in there, and the date until which'
  ]
    .filter(Boolean)
    .join('; ');
}

/** The same decision once more, whether it was ordered twice or thought of twice. */
export function alreadyDone(by: string, title: string, summary: string, at: Ms): Act | undefined {
  return government
    .get()
    .acts.find(
      (act) =>
        act.by === by &&
        Math.abs(at - act.at) < 14 * DAY &&
        (overlap(act.title, title) >= 0.6 || overlap(act.summary, summary) >= 0.6)
    );
}

/** One round after the other: two that think at the same time both find that nothing has been done lately. */
let round: Promise<unknown> = Promise.resolve();
function look(...args: Parameters<typeof decide>): Promise<void> {
  // What somebody has ordered does not queue behind thoughts in the background: those look again before they act.
  if (args[2]) return decide(...args);
  const mine = round.then(() => decide(...args));
  round = mine.catch(() => undefined);
  return mine;
}

const orderWaits = (): boolean => isScheduled('government.order');

async function decide(
  cause: string | undefined,
  by: string | undefined,
  order: string | undefined,
  at: Ms
): Promise<void> {
  if (!order && (!dueForOne(at) || orderWaits())) return;
  const who = stage(at, by);
  if (!who.length) return;
  government.set((s) => void (s.lookedAt = at));
  const [ai, trade] = await Promise.all([
    mirror.news({ query: 'government artificial intelligence chips regulation', limit: 6 }).catch(() => []),
    mirror.news({ query: 'government tariffs data center investment minister', limit: 4 }).catch(() => [])
  ]);
  const { acts } = government.get();
  const company = currentCompany();
  const prompt = [
    worldBrief({ at, news: 8 }),
    `<officials>\n${who.map(listed).join('\n')}\n</officials>`,
    `<real_news>\n${[...ai, ...trade].map(({ title, source }) => `- ${oneLine(title)} (${source})`).join('\n') || '- none'}\n</real_news>`,
    `<did_lately>\n${
      acts
        .slice(0, 8)
        .map(
          (act) =>
            `- ${inHomeTime(act.at, { month: 'short', day: 'numeric' })}, ${act.office}, ${countryName(act.country)}: ${oneLine(act.title)} (${act.status})`
        )
        .join('\n') || '- nothing'
    }\n</did_lately>`,
    company && `The player's company sits in ${company.state || getPlayer()?.home.country}.`,
    cause && `<cause>\n${oneLine(cause)}\n</cause>`,
    order && `<order>\n${oneLine(order)}\n</order>`
  ]
    .filter(Boolean)
    .join('\n');
  const ask = (more = ''): Promise<Answer> =>
    brain.json({
      task: 'government.look',
      lane: order ? 'react' : 'ambient',
      system: SYSTEM,
      maxTokens: 2200,
      prompt: prompt + more,
      schema: Decision
    });
  let answer = await ask();
  const thin = tooThin(answer);
  if (thin) {
    const again = await ask(
      `\n<sent_back>\nThe same decision once more, complete. Title: ${oneLine(answer.title)}. ${oneLine(answer.summary)} It came back because: ${thin}.\n</sent_back>`
    ).catch(() => undefined);
    if (
      again?.acts &&
      (!tooThin(again) ||
        wordsIn(again.text) + wordsIn(again.fight) > wordsIn(answer.text) + wordsIn(answer.fight))
    )
      answer = again;
  }
  const official = byKey(who, answer.by);
  if (!answer.acts || !official || !answer.title.trim() || !answer.text.trim()) return;
  // Claude took its time: somebody may have ordered something meanwhile.
  if (!order && (!dueForOne(at) || orderWaits())) return;
  if (alreadyDone(official.handle, answer.title, answer.summary, at)) return;
  enact(official, answer, at);
}

const MOST: Record<Answer['effects'][number]['on'], number> = {
  hardware: 25,
  permits: 25,
  costs: 8,
  reputation: 8
};

export function enact(official: Official, answer: Answer, asked: Ms): Act {
  const id = newId('act');
  // Nothing is dated before what came out last.
  const at = Math.max(asked, (government.get().acts[0]?.at ?? 0) + MINUTE);
  const inForceAt = at + clamp(answer.inForceDays, 0, 60) * DAY;
  const effects = answer.effects
    .map(({ on, percent }) => ({ on, percent: clamp(percent, -MOST[on], MOST[on]) }))
    .filter(({ percent }) => Math.abs(percent) >= 0.3)
    .slice(0, 2);
  // Whatever weighs on somebody comes to an end some day; for the rest a date is only news.
  const lasts = answer.endsInDays ?? (answer.concerns === 'other' ? null : 90);
  const endsAt = lasts ? Math.max(inForceAt, at) + clamp(lasts, 5, 180) * DAY : undefined;
  const nextAt = collects({ ...answer, endsAt })
    ? (endsAt as Ms)
    : Math.min(Math.max(inForceAt, at + chaos.float(3, 6) * DAY), endsAt ?? Infinity);
  const importance = clamp(answer.importance, 0.1, 0.75);
  const act: Act = {
    id,
    at,
    country: official.country,
    kind: answer.kind,
    by: official.handle,
    byName: official.name,
    office: official.role,
    number: numberOf(official.country, at, government.get().acts),
    title: unnumbered(answer.title),
    summary: unnumbered(answer.summary),
    text: answer.text.trim(),
    reason: answer.reason.trim(),
    fight: answer.fight.trim(),
    concerns: answer.concerns,
    inForceAt,
    ...(endsAt && { endsAt }),
    next: { at: nextAt, what: answer.next.trim().replace(/\.$/, '') },
    status: inForceAt <= at + HOUR ? 'in_force' : 'announced',
    ...(effects.length && { effects }),
    ...(answer.duty?.what.trim() &&
      answer.concerns !== 'other' && {
        duty: {
          what: answer.duty.what.trim().replace(/\.$/, ''),
          dueAt: at + clamp(answer.duty.days, 10, 60) * DAY,
          fineCents: Math.round(clamp(answer.duty.fineThousands, 1, 5000)) * 100_000
        }
      }),
    ...(answer.budgetMillions &&
      ['tender', 'subsidy'].includes(answer.kind) && {
        budgetCents: Math.round(clamp(answer.budgetMillions, 0.05, 50_000) * 1e8)
      }),
    history: [{ at, by: `${official.name}, ${official.role}`, text: unnumbered(answer.summary) }],
    answers: []
  };
  government.set((s) => void s.acts.unshift(act));
  const url = actUrl(id);
  record({
    text: `${official.name} (${official.role}, ${official.of}): ${act.summary}`,
    who: [],
    public: true,
    weight: 0.3 + importance / 2,
    at
  });
  const headline = publishHeadline({
    at,
    title: act.summary.replace(/\.$/, ''),
    facts: `${act.summary} ${KIND_NAME[act.kind]} "${act.title}", ${official.name}, ${official.role} of ${official.of}. Reason given: ${act.reason} ${act.fight}`,
    kind: 'legal',
    about: act.concerns === 'player' ? 'player' : 'world',
    importance,
    url,
    tags: ['government', official.country]
  });
  editAct(id, (one) => void (one.headlineId = headline.id));
  if (answer.announces && official.handle && official.kind !== 'office')
    schedule('government.post', { actId: id }, { at: at + chaos.float(3, 25) * MINUTE });
  if (reachesPlayer(act)) tellPlayer(act, answer.hearingInDays, at);
  schedule('government.step', { actId: id }, { at: nextAt, key: stepKey(id) });
  return act;
}

export const stepKey = (id: string): string => `government.step:${id}`;

const POST = `You are the person on the card and announce on X, from your own phone, something you have just decided. Not a press release and not a summary: what somebody like you blurts out about it, in your own rhythm and temper, about the one thing in it that pleases you or annoys you most, with whoever you want to see trembling or cheering. You are not neutral and you do not explain. Under 260 characters, one post, no hashtags, no link, no file number, no date of a deadline. It has to be true to the document.`;

/** They tell the world about it themselves, in a moment of their own: the same call that writes a law writes no joke. */
async function announce(actId: string, at: Ms): Promise<void> {
  const act = government.get().acts.find(({ id }) => id === actId);
  const official = act && officialOf(act.by);
  if (!act || !official) return;
  const social = tryService('social');
  const account = await social?.lookup(official.handle);
  const actor = account && findActor('x', official.handle);
  if (!social || !actor) return;
  const { posts } = await mirror.xPosts(official.handle).catch(() => ({ posts: [] }));
  const { text } = await brain.json({
    task: 'government.post',
    lane: 'react',
    system: POST,
    maxTokens: 300,
    prompt: `<you>
${actorCard(actor)}
</you>
<your_last_real_posts note="only for rhythm, never repeat them">
${
  posts
    .slice(0, 5)
    .map((post) => `- ${oneLine(post.text).slice(0, 280)}`)
    .join('\n') || '- none known'
}
</your_last_real_posts>
<decided>
${act.title}. ${oneLine(act.summary)} ${oneLine(act.reason)}
</decided>`,
    schema: z.object({ text: z.string() })
  });
  const words = unnumbered(text).slice(0, 280);
  if (words) social.postAs({ actorId: actor.id, text: words, url: actUrl(actId), at, importance: 0.12 });
}

const dutyText = ({ duty }: Act): string =>
  duty
    ? `**Your company has to hand in:** ${duty.what}, by ${inHomeTime(duty.dueAt, { month: 'long', day: 'numeric', year: 'numeric' })}. A company that does not is fined ${usd(duty.fineCents)}.\n\n`
    : '';

/** Whoever is meant gets it in writing, with the date in the calendar. */
function tellPlayer(act: Act, hearingInDays: number | null, at: Ms): void {
  const box = boxOf(act.country);
  if (box && playerEmail())
    deliverEmail({
      from: {
        name:
          act.concerns === 'player'
            ? `${act.byName}, ${act.office}`
            : `${act.office}, ${countryName(act.country)}`,
        email: `notices@${box}`
      },
      // "Executive Order establishing ..." names itself already.
      subject: act.title.toLowerCase().startsWith(KIND_NAME[act.kind].toLowerCase())
        ? act.title
        : `${KIND_NAME[act.kind]}: ${act.title}`,
      text: `*Simulated letter, written by AI for this game. No real government sent it.*\n\n${act.text}\n\n${act.fight}\n\n${dutyText(act)}The document, No. ${act.number}, its history and the form for your answer: ${actUrl(act.id)}`,
      category: 'primary',
      important: true,
      provenance: 'simulated',
      at
    });
  if (act.duty) {
    tryService('calendar')?.add({
      title: `Due: ${act.duty.what}`.slice(0, 90),
      startsAt: act.duty.dueAt,
      endsAt: act.duty.dueAt + HOUR,
      link: actUrl(act.id),
      remindBefore: 3 * 24 * 60,
      notes: act.title,
      source: 'invite'
    });
    schedule('government.duty', { actId: act.id }, { at: act.duty.dueAt, key: `government.duty:${act.id}` });
  }
  if (act.concerns !== 'player') return;
  if (act.kind === 'hearing') void summon(act, at + clamp(hearingInDays ?? 10, 6, 25) * DAY);
  if (act.kind === 'tax_audit' || act.kind === 'inquiry')
    tryService('law')?.complain({
      about: `${act.kind === 'tax_audit' ? 'Tax. ' : ''}${act.summary} ${act.reason}`,
      country: act.country
    });
}

/** Ten in the morning of that day there, or of the Monday after a weekend. */
function tenOClock(at: Ms, timezone: string): Ms {
  const weekday = new Date(`${isoThere(at, timezone)}Z`).getUTCDay();
  const day = at + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0) * DAY;
  return atThere(`${isoThere(day, timezone).slice(0, 10)}T10:00`, timezone) ?? day;
}

/** A hearing is an appointment, in the room or by video. */
async function summon(act: Act, at: Ms): Promise<void> {
  const outside = tryService('outside');
  const official = officialOf(act.by);
  if (!outside || !official) return;
  await tryService('social')?.lookup(act.by);
  const actor = findActor('x', act.by);
  const place = chamberOf(act.country) ?? (await outside.nearest('government'));
  const byVideo = getPlayer()?.home.countryCode !== act.country;
  const startsAt = tenOClock(at, place.timezone);
  const { id } = outside.arrange({
    kind: 'government.hearing',
    title: act.title,
    place,
    at: startsAt,
    until: startsAt + 2 * HOUR,
    withIds: actor ? [actor.id] : [],
    byVideo,
    ref: act.id,
    note: `You are called to answer questions: ${act.summary} ${byVideo ? 'You join by video.' : `Come to ${place.name}, ${place.city}.`}`,
    situation: `A public hearing in ${place.name}, ${place.city}: a long table, cameras, a name plate, a clerk who swears the witness in. ${act.summary} What it is about: ${act.text.slice(0, 900)} ${playerName()} is the witness and is asked hard, specific questions; whoever asks wants to look good on camera. ${LIMITS}`
  });
  editAct(act.id, (one) => void (one.visitId = id));
}

const POLITICAL =
  /\b(ai|artificial intelligence|chips?|gpus?|data cent(er|re)s?|anthropic|openai|nvidia|google|export|tariff|layoffs?|jobs|regulat|antitrust|privacy|breach|outage)\b/i;

/** Something large enough for a government happened: somebody looks at it within a day or so. */
function onHeadline(event: {
  tags: string[];
  importance: number;
  title: string;
  facts: string;
  about: string;
  at: Ms;
}): void {
  const large = event.importance >= (event.about === 'player' ? 0.3 : 0.4);
  if (!large || event.tags.includes('government') || !POLITICAL.test(`${event.title} ${event.facts}`)) return;
  if (!dueForOne(event.at) || isScheduled('government.cause') || orderWaits()) return;
  schedule(
    'government.look',
    { cause: `${event.title}. ${event.facts}`.slice(0, 900) },
    { at: event.at + chaos.float(5, 30) * HOUR, key: 'government.cause' }
  );
}

const nextLook = (from: Ms): void =>
  void schedule(
    'government.look',
    {},
    { at: from + PACE[settings.get().activity] * chaos.float(0.8, 1.3) * DAY, key: 'government.look' }
  );

export const startLooking = (): Unsubscribe[] => [
  bus.on('headline', onHeadline),
  onTask('government.look', async ({ cause, by, order }, task) => {
    const regular = !cause && !order;
    if (regular) nextLook(task.at);
    if (!brainAvailable('ambient') && regular) return undefined;
    try {
      await look(cause, by, order, task.at);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      // Nobody waits for the regular round: the next one comes by itself.
      // What somebody has ordered in person is done as soon as there is somebody to write it.
      if (order && error.problem !== 'refused' && waitedFor(task) < 40 * DAY) return { retryIn: 2 * HOUR };
      if (cause && error.problem !== 'refused' && waitedFor(task) < 2 * DAY) return { retryIn: HOUR };
    }
    return undefined;
  }),
  onTask('government.post', async ({ actId }, task) => {
    try {
      await announce(actId, task.at);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem !== 'refused' && waitedFor(task) < 2 * DAY) return { retryIn: HOUR };
    }
    return undefined;
  })
];

/** The first round of a world, also of one that was begun before there were governments. */
export function firstLook(): void {
  if (!isScheduled('government.look')) nextLook(clock.now() - 1.5 * DAY);
}
