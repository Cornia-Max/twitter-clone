import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, WEEK } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { activeEmployees, currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { charge } from '@/world/money';
import { playerName } from '@/world/player';
import { businessCash } from './facts';
import { NOT_PAID, payOf } from './payroll';
import { staffText } from './situation';
import { shock } from './staff';
import { editFile, fileOf, nameOf, payroll, work } from './state';
import { addDays, dayAt, momentOf, weekday, workdayFrom } from './worktime';
import { usd } from './words';
import type { Employee } from '@/contracts/company';
import type { Ms, Unsubscribe } from '@/contracts/common';

/* A team is more than its tasks. Once a week it is decided what has come to pass between them; what they do about it is up to each. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'people.week': Record<string, never>;
  }
}

const WEEK_AT_WORK = `You know a small company from the inside. You get everybody who works there, how they feel, what they had to do and what they wrote to each other. You tell what came to pass among them this week that the boss has not been told, if anything.
Most weeks nothing did: people work, get on or do not, and go home. When something did, it follows from who these people are and from what is given: somebody with little to do or no respect left lets things slide, does errands for somebody else or sleeps in; two who are made differently and share work rub against each other until it is a quarrel; a careful person burns out quietly; somebody is approached by another firm, with a figure; somebody has trouble or good news at home; somebody makes a mistake, and hides it or does not; two become friends; somebody carries the work of another and gets tired of it. The same trouble goes on and grows, or is settled, more often than a new one begins.
what: one or two sentences of plain fact with names, the way a colleague who knows it all would tell it. No feelings explained, no lesson. Never anything about the state of the company's product, website, code, machines, customers or figures that is not given: that can be looked up, and would be wrong.
known: self (only those concerned know), team (the others have noticed or heard).
mood: what it does to each of those concerned, -3 to 3.
slow_days: for how many of the next days that person gets little done because of it, usually 0.
cost_usd and paid_to: only when a mistake or a careless order has made the company pay somebody real money, otherwise 0 and empty.`;

/** One afternoon of every working week, not always the same day. */
export function planWeek(after: Ms = clock.now()): void {
  const today = dayAt(after);
  const monday = addDays(today, 8 - (weekday(today) || 7));
  const r = rng(`week:${momentOf(monday, 0)}`);
  const at = momentOf(workdayFrom(addDays(monday, r.int(1, 4))), r.float(13, 17));
  schedule('people.week', {}, { at, key: 'people:week' });
}

function about(e: Employee, at: Ms): string {
  const actor = getActor(e.actorId)!;
  const done = work
    .get()
    .items.filter((w) => w.employeeId === e.id && w.doneAt && at - w.doneAt < 10 * DAY)
    .map(
      (w) =>
        `"${w.title}" (${w.status}${w.status === 'done' ? `, ${(w.quality ?? 0.5) > 0.7 ? 'well done' : (w.quality ?? 0.5) < 0.35 ? 'poorly done' : 'all right'}` : ''})`
    );
  return `<person name="${actor.name}">\n${actorCard(actor)}\n${staffText(actor.id) ?? ''}\n${done.length ? `Handed in lately: ${done.join('; ')}.` : 'Handed in nothing lately.'}\n</person>`;
}

async function week(at: Ms): Promise<void> {
  const settled = activeEmployees().filter((e) => e.status === 'active' && at - e.startsAt > 4 * DAY);
  const team = rng(`week:${at}`).sample(settled, 9);
  if (!team.length) return;
  const names = team.map((e) => nameOf(e.actorId)) as [string, ...string[]];
  const chat = tryService('teamRoom')?.lately(40);
  const { happened } = await brain.json({
    task: 'people.week',
    lane: 'ambient',
    system: WEEK_AT_WORK,
    prompt: [
      worldBrief({ insider: true, news: 0 }),
      `Today: ${inHomeTime(at, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`,
      ...team.map((e) => about(e, at)),
      chat ? `<team_chat>\n${chat}\n</team_chat>` : ''
    ].join('\n'),
    schema: z.object({
      happened: z
        .array(
          z.object({
            who: z.array(z.enum(names)).describe('one or two: those concerned'),
            what: z.string(),
            known: z.enum(['self', 'team']),
            mood: z.number(),
            slow_days: z.number(),
            cost_usd: z.number(),
            paid_to: z.string()
          })
        )
        .describe('0 to 2, often empty')
    }),
    maxTokens: 900
  });
  for (const h of happened.slice(0, 2)) {
    const concerned = team.filter((e) => h.who.includes(nameOf(e.actorId))).slice(0, 2);
    const what = oneLine(h.what).slice(0, 400);
    if (!concerned.length || !what) continue;
    const cost = pay(h.cost_usd, h.paid_to, what, at);
    for (const e of concerned) {
      shock(e.id, clamp(h.mood, -3, 3) * 0.05, 14, what, at);
      if (h.slow_days >= 1) editFile(e.id, (f) => void (f.slowUntil = at + clamp(h.slow_days, 1, 21) * DAY));
    }
    const text = `${what}${cost ? ` It cost ${currentCompany()?.name} ${usd(cost)}.` : ''}`;
    record({
      text,
      who: concerned.map((e) => e.actorId),
      weight: cost ? 0.35 : 0.2,
      at
    });
    const room = tryService('teamRoom');
    if (h.known === 'team') room?.heard(`${text} ${playerName()} has not been told.`, at);
    const others =
      h.known === 'team'
        ? team.filter((e) => !concerned.includes(e)).sort((a, b) => a.startsAt - b.startsAt)
        : [];
    tryService('agency')?.stir({
      actorIds: [...concerned, ...others.slice(0, 1)].map((e) => e.actorId),
      about: `At work this week: ${text} ${playerName()}, the boss, has not been told.`,
      within: 20 * HOUR
    });
  }
}

/** A mistake is paid from the company's account like any other bill, as far as there is money for it. */
function pay(usdAmount: number, paidTo: string, what: string, at: Ms): number {
  const accountId = payroll.get().setup?.accountId;
  const cents = Math.round(Math.min(usdAmount * 100, businessCash() * 0.05));
  if (!accountId || !paidTo.trim() || !(cents >= 500)) return 0;
  const result = charge({
    source: { accountId },
    amountCents: cents,
    merchant: oneLine(paidTo).slice(0, 60),
    memo: what.slice(0, 120),
    category: 'other',
    at
  });
  return result.ok ? cents : 0;
}

/** Whoever is paid and brings nothing knows it, and knows what it leads to. */
function idle(employeeId: string): string | false {
  const own = work.get().items.filter((w) => w.employeeId === employeeId);
  const last = Math.max(0, ...own.map(({ status, doneAt }) => (status === 'done' ? (doneAt ?? 0) : 0)));
  const waits = own.some(({ status }) => status === 'blocked' || status === 'dropped');
  return (
    last > 0 &&
    waits &&
    clock.now() - last > 2 * WEEK &&
    `They have handed in no work for ${Math.round((clock.now() - last) / WEEK)} weeks; people get let go for that, whoever is right`
  );
}

/** What somebody knows about the last weeks at work, for whoever plays them. */
export function mindOf(employeeId: string): string {
  const shocks = fileOf(employeeId)?.mood.shocks ?? [];
  const since = clock.now() - 3 * WEEK;
  const pay = payOf(employeeId);
  const owed = pay.includes('Not in their account');
  const recent = shocks.filter(({ at, why }) => at > since && (owed || why !== NOT_PAID)).slice(-3);
  return [
    recent.length > 0 && `on their mind at work: ${recent.map(({ why }) => why).join('; ')}`,
    pay,
    idle(employeeId)
  ]
    .filter(Boolean)
    .join('. ');
}

export function startWeek(): Unsubscribe[] {
  if (!pendingTasks('people.week').length) planWeek();
  return [
    onTask('people.week', async (_, task) => {
      if (activeEmployees().length) {
        if (!brainAvailable('ambient') && waitedFor(task) < 2 * DAY) return { retryIn: 3 * HOUR };
        try {
          if (brainAvailable('ambient')) await week(task.at);
        } catch (error) {
          if (!(error instanceof BrainError)) throw error;
          if (waitedFor(task) < 2 * DAY) return { retryIn: HOUR };
        }
      }
      planWeek(task.at);
    })
  ];
}
