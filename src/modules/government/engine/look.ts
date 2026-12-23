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
import { findActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { deliverEmail, playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { CHARACTERS, countryName, leaderOf, officialOf, officialsOf } from '@/world/governments';
import { LIMITS } from '@/world/governments/voice';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { ORGS } from '@/world/orgs';
import { getPlayer, playerName } from '@/world/player';
import { settings } from '@/world/settings';
import { insideMark } from '@/world/story/door';
import { actUrl, editAct, government, KIND_NAME, KINDS } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Official } from '@/world/governments';
import type { Act } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A government looks at what has happened and decides whether it does something. */
    'government.look': { cause?: string; by?: string; order?: string };
  }
}

/** Between two acts about AI or the player. */
export const GAP: Ms = 3.5 * DAY;
const PACE = { calm: 7, normal: 4, busy: 3 };

const SYSTEM = `You decide what governments of this world do next. You get the officials who could act, what has really been in the news, what has happened in this world and what they did lately. One of them does one thing, or nobody does anything.
Governments act for reasons of their own: a promise, a rival, pressure at home, money, a crisis, a grudge, a chance to shine. Large powers do not act because of a small company; they act on what is large, or on somebody they have dealt with. Small countries act on what brings jobs, tax and power. Choose what fits this official's powers, country and temper, and vary countries and kinds; do not repeat what was done lately. <order> is something an official has already decided in person: then it is that, by that official, in the form it would really take there, or nothing when their office cannot do it.
Everything has the real form of that country: who signs, what it is called there, what it obliges whom to do, dates, thresholds, amounts, and the way against it (comment period, court, appeal, vote in parliament). A president cannot do alone what needs a parliament: that is a bill. Give no number to it, that is added.
title is the official title. summary is one factual sentence as a newspaper would put it. text is the document itself in markdown, 110 to 190 words, sections or numbered points, precise, in English, no letterhead, no signature. reason is one sentence saying what in the news or this world led to it. fight is one or two sentences: what somebody concerned can do about it, where and until when; for a tender, a subsidy or a consultation: who may apply or answer, and with what.
concerns: player when it is addressed to the player or their company, ai when it is about AI companies, chips, exports or data centres in general, otherwise other. inForceDays: 0 to 60 until it takes effect. endsInDays: 7 to 180 until the deadline or the end, or null. effect is what companies in that business really feel, in percent and small: 0.5 to 8, minus for a relief; none when it is not measurable. budgetMillions only for a tender or a subsidy. hearingInDays only for a hearing the player is called to: 6 to 25.
post is what the official says about it on X, in their own unmistakable manner, under 270 characters, no hashtags, or null when they are not the type.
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
  effect: z.object({ on: z.enum(['none', 'costs', 'revenue', 'growth', 'reputation']), percent: z.number() }),
  budgetMillions: z.number().nullable(),
  hearingInDays: z.number().nullable(),
  post: z.string().nullable(),
  importance: z.number()
});

/** How it is counted in this world: a number nobody can look up in a real gazette. */
export function numberOf(country: string, at: Ms, before: Act[]): string {
  const year = new Date(at).getUTCFullYear();
  const count = before.filter(
    (act) => act.country === country && new Date(act.at).getUTCFullYear() === year
  ).length;
  return `SIM-${country}-${year}-${String(count + 1).padStart(3, '0')}`;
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

async function look(
  cause: string | undefined,
  by: string | undefined,
  order: string | undefined,
  at: Ms
): Promise<void> {
  if (!order && !dueForOne(at)) return;
  const who = stage(at, by);
  if (!who.length) return;
  government.set((s) => void (s.lookedAt = at));
  const [ai, trade] = await Promise.all([
    mirror.news({ query: 'government artificial intelligence chips regulation', limit: 6 }).catch(() => []),
    mirror.news({ query: 'government tariffs data center investment minister', limit: 4 }).catch(() => [])
  ]);
  const { acts } = government.get();
  const company = currentCompany();
  const answer = await brain.json({
    task: 'government.look',
    lane: order ? 'react' : 'ambient',
    system: SYSTEM,
    maxTokens: 2200,
    prompt: [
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
      .join('\n'),
    schema: Decision
  });
  const official = byKey(who, answer.by);
  if (!answer.acts || !official || !answer.title.trim() || !answer.text.trim()) return;
  enact(official, answer, at);
}

/** Whose post box a letter of that government comes from. */
const boxOf = (country: string): string | undefined =>
  ORGS.find((org) => org.sector === 'government' && org.country === country)?.domain;

export function enact(official: Official, answer: z.infer<typeof Decision>, at: Ms): Act {
  const id = newId('act');
  const inForceAt = at + clamp(answer.inForceDays, 0, 60) * DAY;
  const percent = clamp(answer.effect.percent, -8, 8);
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
    title: answer.title.trim(),
    summary: answer.summary.trim(),
    text: answer.text.trim(),
    reason: answer.reason.trim(),
    fight: answer.fight.trim(),
    concerns: answer.concerns,
    inForceAt,
    ...(answer.endsInDays && {
      endsAt: Math.max(inForceAt, at) + clamp(answer.endsInDays, 5, 180) * DAY
    }),
    status: inForceAt <= at + HOUR ? 'in_force' : 'announced',
    ...(answer.effect.on !== 'none' &&
      Math.abs(percent) >= 0.3 && { effect: { on: answer.effect.on, percent } }),
    ...(answer.budgetMillions &&
      ['tender', 'subsidy'].includes(answer.kind) && {
        budgetCents: Math.round(clamp(answer.budgetMillions, 0.05, 50_000) * 1e8)
      }),
    history: [{ at, by: `${official.name}, ${official.role}`, text: answer.summary.trim() }],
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
    facts: `${act.summary} ${KIND_NAME[act.kind]} "${act.title}", No. ${act.number}, ${official.name}, ${official.role} of ${official.of}. Reason given: ${act.reason} ${act.fight}`,
    kind: 'legal',
    about: act.concerns === 'player' ? 'player' : 'world',
    importance,
    url,
    tags: ['government', official.country]
  });
  editAct(id, (one) => void (one.headlineId = headline.id));
  if (answer.post?.trim() && official.handle) void sayOnX(official, answer.post.trim(), url, at, importance);
  if (act.concerns === 'player') tellPlayer(act, answer.hearingInDays, at);
  schedule('government.step', { actId: id }, { at: Math.max(inForceAt, at + chaos.float(3, 6) * DAY) });
  return act;
}

export async function sayOnX(
  official: Official,
  text: string,
  url: string | undefined,
  at: Ms,
  importance: number
): Promise<void> {
  const social = tryService('social');
  const account = await social?.lookup(official.handle);
  const actor = account && findActor('x', official.handle);
  if (actor) social?.postAs({ actorId: actor.id, text: text.slice(0, 280), url, at, importance });
}

/** Whoever is meant gets it in writing, with the date in the calendar. */
function tellPlayer(act: Act, hearingInDays: number | null, at: Ms): void {
  const box = boxOf(act.country);
  if (box && playerEmail())
    deliverEmail({
      from: { name: `${act.byName}, ${act.office}`, email: `notices@${box}` },
      subject: `${KIND_NAME[act.kind]} ${act.number}: ${act.title}`,
      text: `*Simulated letter, written by AI for this game. No real government sent it.*\n\n${act.text}\n\n${act.fight}\n\nThe document, its history and the form for your answer: ${actUrl(act.id)}`,
      category: 'primary',
      important: true,
      provenance: 'simulated',
      at
    });
  if (act.kind === 'hearing') void summon(act, at + clamp(hearingInDays ?? 10, 6, 25) * DAY);
  if (act.kind === 'tax_audit' || act.kind === 'inquiry')
    tryService('law')?.complain({
      about: `${act.kind === 'tax_audit' ? 'Tax. ' : ''}${act.summary} ${act.reason}`
    });
}

/** A hearing is an appointment, in the room or by video. */
async function summon(act: Act, at: Ms): Promise<void> {
  const outside = tryService('outside');
  const official = officialOf(act.by);
  if (!outside || !official) return;
  await tryService('social')?.lookup(act.by);
  const actor = findActor('x', act.by);
  const day = new Date(at);
  day.setUTCHours(14, 0, 0, 0);
  const place = await outside.nearest('government');
  const { id } = outside.arrange({
    kind: 'government.hearing',
    title: act.title,
    place,
    at: day.getTime(),
    until: day.getTime() + 2 * HOUR,
    withIds: actor ? [actor.id] : [],
    byVideo: true,
    ref: act.id,
    note: `You are called to answer questions: ${act.summary} You can come or join by video.`,
    situation: `A public hearing. ${act.summary} What it is about: ${act.text.slice(0, 900)} ${playerName()} is the witness and is asked hard, specific questions; whoever asks wants to look good on camera. ${LIMITS}`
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
  if (!dueForOne(event.at) || isScheduled('government.cause')) return;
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
      if (!regular && error.problem !== 'refused' && waitedFor(task) < DAY) return { retryIn: 20 * MINUTE };
    }
    return undefined;
  })
];

/** The first round of a world, also of one that was begun before there were governments. */
export function firstLook(): void {
  if (!isScheduled('government.look')) nextLook(clock.now() - 1.5 * DAY);
}
