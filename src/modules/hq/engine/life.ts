import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { getActor, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { faces } from '@/world/faces';
import { knownFor } from '@/world/fame';
import { recall } from '@/world/journal';
import { usd } from '@/world/money';
import { byTheirNameIn, playerName } from '@/world/player';
import { activeSeat } from '@/world/seats';
import { closeMonth, comparable, nextMonth, profitOf } from './books';
import { checkMoney } from './exit';
import { decisionsLine, fillQueue, wantsCases } from './trust';
import { applyEffects, EFFECTS, insideOf, later, personLine, shiftMood, writeToOwner } from './talk';
import { mailFrom, tell } from './tell';
import { incoming, savePost } from './voice';
import {
  activePeople,
  boss,
  casesOf,
  COMMS,
  daysAgo,
  edit,
  FINANCE,
  getFirm,
  getThread,
  hq,
  nameOf,
  runs,
  whoLeads
} from './state';
import type { MonthClose } from '@/contracts/hq';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Firm } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** What happened inside since the last look. */
    'hq.week': { firmId: Id };
    /** The first of the month: books are closed and somebody has to explain them. */
    'hq.month': { firmId: Id; from: Ms };
  }
}

/** A company the player owns is looked at every few days: one call for everything that would have happened there. */
const EVERY: Ms = 3 * DAY;

const WEEK = `You run the inside of a company that has a new boss: what its people, its customers and its luck did since the last look. Ordinary weeks are ordinary. Nothing happens only because the boss is watching, and nothing is arranged to please or to punish them.
effects: what really moved the business in this time, caused by something given here: news, a decision, a competitor, the season, the staff. No cause, no effect.
people: at most four of the listed whose week was worth a line. They have rent to pay and other places to go, and they keep count: what was taken from them, what was promised, how long a question of theirs has been left without an answer. With a mood over 40 a job is a job. Under 20 somebody has had enough, and that does not last long: they take the offer they have, hand in their notice, stop work together with others, or go to a lawyer, the customers or the press, each by who they are.
writes: a message to the boss in the company's chat when that person would really write one by themselves now; most weeks one or nobody does, and nobody writes the same thing again.
does: that act, when it is this week, in one sentence that says it is done and why. Null for who gets on with the work, grumbles, looks around or waits.
contacts: zero to two people from outside who write to the company's X account in private: a customer with a problem, a journalist with a precise question, a student, somebody who wants to sell something, a former employee, somebody confused. Ordinary people of every kind, in their own language.
requests: zero to three things customers or staff want from the product, as they would land on a list. Concrete, about this product, never about training a model.
drafts: zero to two posts for the company's X account as whoever runs it would propose them now, in the voice the company has there, under 270 characters. Nothing invented as a fact: no numbers that are not given.
incident: something that broke or went wrong, in general words; most weeks null.`;

/** What somebody wrote to the boss since the boss last wrote back. */
function unanswered(firm: Firm, actorId: Id): string {
  const messages = getThread(`dm:${firm.id}:${actorId}`)?.messages ?? [];
  const open = messages
    .slice(messages.findLastIndex(({ from }) => from === 'player') + 1)
    .filter(({ from }) => from === actorId);
  if (!open.length) return '';
  const words = open.slice(-3).map(({ text }) => `"${oneLine(text).slice(0, 160)}"`);
  return `; wrote to the boss ${daysAgo(open[0].at)}${open.length > 1 ? ` and ${open.length - 1} times after that` : ''}, no answer so far: ${words.join(' ')}`;
}

export async function weekOf(firmId: Id, lane: 'react' | 'ambient', at: Ms): Promise<void> {
  const firm = getFirm(firmId);
  if (!firm || firm.stage !== 'ready' || !runs(firmId)) return;
  const team = activePeople(firm);
  if (firm.kind === 'own' && !team.length) return;
  const since = firm.reviewedAt ?? firm.since;
  const refs = team.map((_, i) => `s${i + 1}`);
  const moved = firm.effects.filter((e) => e.at > since - 10 * DAY).map((e) => `${daysAgo(e.at)}: ${e.why}`);
  const answer = byTheirNameIn(
    await brain.json({
      task: 'hq.week',
      lane,
      system: WEEK,
      maxTokens: 4000,
      prompt: [
        worldBrief({ news: 6 }),
        `<company>\n${insideOf(firm)}\nProducts: ${firm.about.products.map((p) => p.name).join(', ')}\n</company>`,
        team.length > 0 &&
          `<staff>\n${team
            .map(
              (p, i) =>
                `${refs[i]}: ${personLine(p)}${unanswered(firm, p.id)}${p.secret ? `; keeps to themselves: ${p.secret}` : ''}; mood ${Math.round(p.mood * 100)}/100; writes: ${oneLine(getActor(p.id)?.voice ?? '')}`
            )
            .join('\n')}\n</staff>`,
        `<happened>\n${[...recall({ actorId: firmId, about: firm.name, limit: 10 }), ...moved].join('\n') || 'Nothing in particular.'}\n</happened>`,
        firm.platform && `Moderation: ${decisionsLine(firmId)}`,
        `<already_on_the_list>\n${firm.roadmap
          .slice(0, 12)
          .map(({ title }) => title)
          .join('; ')}\n</already_on_the_list>`,
        `Time since the last look: ${Math.max(1, Math.round((at - since) / DAY))} days.`
      ]
        .filter(Boolean)
        .join('\n'),
      schema: z.object({
        effects: EFFECTS,
        people: z.array(
          z.object({
            who: z.enum((refs.length ? refs : ['nobody']) as [string, ...string[]]),
            moodChange: z
              .number()
              .describe('points up or down since the last look, -15 to 15, 0 for as before'),
            writes: z.string().nullable(),
            does: z.string().nullable()
          })
        ),
        contacts: z
          .array(
            z.object({
              name: z.string(),
              who: z.string().describe('under 10 words'),
              picture: z.enum(['man', 'woman']),
              text: z.string(),
              wants: z.string().describe('what they are really after')
            })
          )
          .describe('0 to 2'),
        requests: z
          .array(
            z.object({ title: z.string(), detail: z.string(), from: z.string().describe('who wants it') })
          )
          .describe('0 to 3'),
        drafts: z.array(z.string()).describe('0 to 2'),
        incident: z
          .object({ title: z.string(), detail: z.string(), severity: z.enum(['low', 'medium', 'high']) })
          .nullable()
      })
    })
  );
  edit(firmId, (f) => {
    f.reviewedAt = at;
    for (const r of answer.requests.slice(0, 3))
      if (r.title.trim() && !f.roadmap.some((i) => i.title === r.title.trim()))
        f.roadmap.unshift({
          id: newId('item'),
          title: r.title.trim(),
          detail: r.detail.trim(),
          from: r.from.trim() || 'Customers',
          at,
          stage: 'requested'
        });
    if (answer.incident?.title.trim())
      f.incidents.unshift({
        id: newId('inc'),
        at,
        title: answer.incident.title.trim(),
        detail: answer.incident.detail.trim(),
        severity: answer.incident.severity,
        status: 'open'
      });
  });
  applyEffects(firmId, answer.effects, at);
  for (const [i, { who, moodChange, writes, does }] of answer.people.slice(0, 4).entries()) {
    const person = team[refs.indexOf(who)];
    if (!person) continue;
    shiftMood(person.id, clamp(moodChange, -15, 15) / 100);
    if (writes?.trim()) writeToOwner(firm, person.id, writes.trim(), at);
    if (does?.trim())
      schedule('hq.move', { actorId: person.id, firmId, what: does.trim() }, { at: at + (3 + i * 7) * HOUR });
  }
  for (const c of answer.contacts.slice(0, 2)) if (c.name.trim() && c.text.trim()) outsider(firm, c, at);
  const author = (whoLeads(firm, COMMS) ?? boss(firm))?.id;
  for (const text of answer.drafts.slice(0, 2)) savePost(firmId, { text, by: author ?? firmId, at });
  if (answer.incident?.title.trim())
    tell(firm, {
      title: `Incident: ${answer.incident.title}`,
      body: answer.incident.detail,
      path: '/security',
      at
    });
}

function outsider(
  firm: Firm,
  c: { name: string; who: string; picture: 'man' | 'woman'; text: string; wants: string },
  at: Ms
): void {
  const id = `hqx:${newId('p')}`;
  rememberActor({
    id,
    kind: 'persona',
    name: c.name.trim(),
    real: false,
    simulatable: true,
    handles: {},
    avatarUrl: faces().any(id, c.picture),
    headline: c.who.trim(),
    interests: [],
    voice: 'as in their first message',
    traits: {
      warmth: 0.5,
      skepticism: 0.5,
      humor: 0.4,
      generosity: 0.4,
      techSavvy: 0.5,
      temper: 0.2 + (hash(id) % 60) / 100,
      activity: 0.7
    },
    reach: 100 + (hash(id) % 3000),
    relation: {
      sentiment: 0,
      familiarity: 2,
      notes: [{ at, text: `I wrote to ${firm.name}. What I am after: ${c.wants}` }]
    }
  });
  incoming(firm, id, c.text.trim(), at);
}

/* -------------------------------------------------------- months -------------------------------------------------- */

const REPORT = `You are the person who runs finance in a company and write the monthly report for its boss. The numbers are given; never use another one and never round one into something nicer. They are cut to a few digits for reading; the books behind them add up to the cent, so a small difference between them is no gap and not worth a word.
body is Markdown: first what matters in one sentence, then two to four short paragraphs or a short list: what moved and why, what worries you, what you would do. You have an opinion, you know who caused what, and you say it in your own voice, carefully or not at all carefully, as you are. No greeting, no table: the numbers stand beside it.
title: under nine words, says what the month was.`;

const money = (cents: number): string => usd(cents, { compact: true });
export const monthName = (m: Pick<MonthClose, 'from' | 'to'>): string =>
  new Date((m.from + m.to) / 2).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

export const monthLines = (m: MonthClose, before?: MonthClose): string =>
  [
    m.to - m.from < 27 * DAY &&
      `Only ${Math.max(1, Math.round((m.to - m.from) / DAY))} days, since the books begin on ${new Date(m.from).toDateString()}`,
    `Revenue ${money(m.revenueCents)}${before ? ` (before: ${money(before.revenueCents)})` : ''}`,
    `Cost of serving customers ${money(m.variableCents)}, payroll ${money(m.payrollCents)}, everything else ${money(m.otherCents)}`,
    `Result ${money(profitOf(m))}${before ? ` (before: ${money(profitOf(before))})` : ''}`,
    `One-off items ${money(m.oneOffCents)}`,
    `Cash at the end ${money(m.cashCents)}${before ? ` (before: ${money(before.cashCents)})` : ''}`,
    m.customers > 0 && `Customers ${m.customers.toLocaleString('en-US')}`,
    `Staff ${m.headcount.toLocaleString('en-US')}`
  ]
    .filter(Boolean)
    .join('\n');

async function month(firmId: Id, from: Ms, to: Ms): Promise<void | { retryIn: Ms }> {
  const firm = getFirm(firmId);
  if (!firm || !runs(firmId)) return;
  const known = firm.months.find((m) => m.to === to);
  const closed = known ?? closeMonth(firm, from, to);
  if (!pendingTasks('hq.month').some((t) => t.payload.firmId === firmId && t.payload.from === to))
    schedule('hq.month', { firmId, from: to }, { at: nextMonth(to), key: `hq.month:${firmId}:${to}` });
  if (!closed || closed.report) return;
  const writer = whoLeads(firm, FINANCE) ?? boss(firm);
  if (!writer || (firm.kind === 'own' && !closed.revenueCents && !closed.payrollCents)) return;
  // Old months nobody explained in time stay without a report: only the numbers count then.
  if (clock.now() - to > 70 * DAY) return;
  if (!brainAvailable('react')) return { retryIn: 2 * HOUR };
  const last = firm.months.filter((m) => m.to <= from).at(-1);
  const before = last && comparable(last, closed) ? last : undefined;
  const causes = firm.effects
    .filter((e) => e.at >= from - 20 * DAY && e.at < to)
    .map((e) => `${new Date(e.at).toLocaleDateString('en-US')}: ${e.why} (${e.on})`);
  const entries = firm.ledger
    .filter((e) => e.at >= from && e.at < to)
    .map((e) => `${e.what}: ${money(e.cents)}`);
  const { title, body } = await brain.json({
    task: 'hq.month',
    lane: 'react',
    system: REPORT,
    prompt: [
      worldBrief({ news: 3 }),
      `<you>\n${personLine(writer)}; writes: ${oneLine(getActor(writer.id)?.voice ?? '')}\n</you>`,
      `<company>\n${insideOf(firm)}\n</company>`,
      `<month name="${monthName(closed)}">\n${monthLines(closed, before)}\n</month>`,
      `<what_moved_it>\n${causes.join('\n') || 'Nothing in particular.'}\n</what_moved_it>`,
      entries.length > 0 && `<one_off>\n${entries.slice(-12).join('\n')}\n</one_off>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({ title: z.string(), body: z.string() })
  });
  edit(firmId, (f) => {
    const m = f.months.find((one) => one.to === to);
    if (m) m.report = { by: writer.id, at: clock.now(), title: title.trim(), body: body.trim() };
  });
  mailFrom(
    firm,
    { actorId: writer.id, name: nameOf(writer.id), box: 'finance' },
    {
      subject: `${monthName(closed)}: ${title.trim()}`,
      text: `${body.trim()}\n\n${monthLines(closed, before)}`,
      path: `/finance/${closed.to}`
    }
  );
  tell(firm, { title: `${monthName(closed)} is closed`, body: title, path: `/finance/${closed.to}` });
}

/* --------------------------------------------------------- perks -------------------------------------------------- */

const PERKS = `The owner of a company asks what they personally, and their other company, can get out of owning it. You are the people listed and offer what really exists in such a company and can be given without breaking the law or robbing it: its product or capacity at cost, seeing things early, some of its people for a while, its contacts opening a door, space in its offices, a seat somewhere, its data or tools where users agreed to that.
Each comes from the person whose field it is, is concrete for this company, and says what it costs the company. Nothing generic, no money: that is what dividends are for.
Also say honestly when something would look bad.`;

export async function askPerks(firmId: Id): Promise<void> {
  const firm = getFirm(firmId);
  if (!firm || !runs(firmId)) return;
  const team = activePeople(firm);
  if (!team.length) return;
  const refs = team.map((_, i) => `s${i + 1}`);
  const { perks } = await brain.json({
    task: 'hq.perks',
    lane: 'live',
    system: PERKS,
    prompt: [
      worldBrief(),
      `<company>\n${insideOf(firm)}\nProducts: ${firm.about.products.map((p) => `${p.name}: ${p.what}`).join('; ')}\nOffices: ${firm.about.offices.join('; ')}\n</company>`,
      `<staff>\n${team.map((p, i) => `${refs[i]}: ${personLine(p)}`).join('\n')}\n</staff>`,
      `<taken>\n${
        firm.perks
          .filter(({ takenAt }) => takenAt)
          .map(({ title }) => title)
          .join('; ') || 'nothing yet'
      }\n</taken>`
    ].join('\n'),
    schema: z.object({
      perks: z
        .array(
          z.object({
            by: z.enum(refs as [string, ...string[]]),
            title: z.string().describe('under 9 words'),
            detail: z.string().describe('two sentences: what exactly, and what it costs the company')
          })
        )
        .describe('3 to 5')
    })
  });
  const at = clock.now();
  edit(firmId, (f) => {
    f.perks = [
      ...perks.slice(0, 5).map((p) => ({
        id: newId('perk'),
        title: p.title.trim(),
        detail: p.detail.trim(),
        by: team[refs.indexOf(p.by)]?.id ?? team[0].id,
        at
      })),
      ...f.perks.filter(({ takenAt }) => takenAt)
    ].slice(0, 30);
  });
}

/* --------------------------------------------------------- rhythm ------------------------------------------------- */

/** Looks after every company the player runs. Cheap when nothing is due. */
export function lookAround(now: Ms): void {
  for (const firm of Object.values(hq.get().firms)) {
    if (!runs(firm.id) || firm.stage !== 'ready') continue;
    checkMoney(firm, now);
    if (firm.reviewedAt && now - firm.reviewedAt < EVERY) continue;
    // Whoever was just appointed has a desk full of matters already.
    if (!firm.reviewedAt && now - firm.since < (activeSeat(firm.id) ? 20 * HOUR : 10 * MINUTE)) continue;
    schedule('hq.week', { firmId: firm.id }, { in: 0, key: `hq.week:${firm.id}` });
  }
}

/** Money does not wait for somebody to look. */
export function settleFirms(from: Ms, to: Ms): void {
  for (const { id } of Object.values(hq.get().firms))
    for (let at = from; at <= to; at += 3 * DAY) {
      const firm = getFirm(id);
      if (firm && runs(id) && firm.stage === 'ready') checkMoney(firm, at);
    }
}

/** Cases wait whether or not the boss looks, but nobody writes new ones for an empty room. */
export const openQueue = (firmId: Id): Promise<void> =>
  wantsCases(firmId) && brainAvailable('live') ? fillQueue(firmId) : Promise.resolve();

/** The monthly rhythm starts with the first of the next month. */
export function startMonths(firm: Firm): void {
  if (pendingTasks('hq.month').some((t) => t.payload.firmId === firm.id)) return;
  const from = firm.months.at(-1)?.to ?? firm.business?.at ?? firm.since;
  schedule(
    'hq.month',
    { firmId: firm.id, from },
    { at: nextMonth(from), key: `hq.month:${firm.id}:${from}` }
  );
}

const LIMIT = 45 * DAY;

/** The first sentence, never cut off in the middle of a word. */
function inShort(text: string): string {
  const first = /^.{20,}?[.!?](?=\s|$)/.exec(oneLine(text))?.[0] ?? oneLine(text);
  return first.length < 180 ? first.replace(/\.$/, '') : `${first.slice(0, 170).replace(/\s+\S*$/, '')} ...`;
}

/** What anybody in the world may know: which companies the player runs, and that people talk about how they do it. */
export function ownerBrief(): string {
  return Object.values(hq.get().firms)
    .filter((f) => f.kind === 'held' && f.stage === 'ready' && runs(f.id))
    .slice(0, 6)
    .map((f) => {
      const banned = casesOf(f.id).filter((c) => /ban/i.test(c.decision ?? '')).length;
      const public_ = [
        `${activeSeat(f.id) ? `${playerName()} is ${activeSeat(f.id)!.title} of ${f.name}, appointed by its board` : `${playerName()} owns and runs ${f.name}`} (${inShort(f.about.description)})`,
        knownFor(f.id, f.name),
        f.windDownAt && `it closes on ${new Date(f.windDownAt).toDateString()}`,
        f.policy[0]?.by === playerName() &&
          clock.now() - f.policy[0].at < LIMIT &&
          `its rules for users were changed ${daysAgo(f.policy[0].at)}`,
        banned > 5 && `it banned ${banned} accounts lately`
      ].filter(Boolean);
      return `${public_.join('; ')}.`;
    })
    .join('\n');
}

/** While time is skipped, hours pass faster than one answer comes: nobody asks the same thing twice. */
const looking = new Set<Id>();

export const startLife = (): Unsubscribe[] => [
  onTask('hq.week', async ({ firmId }, task) => {
    const firm = getFirm(firmId);
    if (!firm || !runs(firmId) || looking.has(firmId)) return;
    const lane = firm.reviewedAt ? 'ambient' : 'react';
    if (!brainAvailable(lane)) return { retryIn: 45 * MINUTE };
    looking.add(firmId);
    try {
      await weekOf(firmId, lane, Math.max(task.at, firm.reviewedAt ?? 0));
    } catch (error) {
      const again = later(error);
      if (!again) edit(firmId, (f) => void (f.reviewedAt = clock.now()));
      return again;
    } finally {
      looking.delete(firmId);
    }
  }),
  onTask('hq.month', async ({ firmId, from }, task) => {
    try {
      return await month(firmId, from, task.at);
    } catch (error) {
      return later(error);
    }
  })
];
