import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { describe, nextTurn, stepIn, untilWhen } from './hold';
import { tell } from './law';
import { advisers, words } from './plan';
import { isMine, nameOf } from './reach';
import { editFight, editHold, fightById, holdsIn } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Around, Fight } from './types';

/* The one that is held up makes the matter less important. Both sides may do so at the same time. */

/** Whose it is: plans from before this was kept belong to whoever was hit first. */
const owner = (fight: Fight, plan: Around): Id => plan.by ?? fight.b;

export const planOf = (fight: Fight, by: Id): Around | undefined =>
  [fight.plan, fight.otherPlan].find((plan) => plan && owner(fight, plan) === by);

function setPlan(fightId: Id, by: Id, plan: Omit<Around, 'by'>): void {
  editFight(fightId, (f) => {
    const slot = !f.plan || owner(f, f.plan) === by ? 'plan' : 'otherPlan';
    f[slot] = { ...plan, by };
  });
}

export function startAround(fightId: Id, by: Id, at: Ms): void {
  const plan = planOf(fightById(fightId)!, by);
  if (!plan || plan.startedAt) return;
  editFight(fightId, (f) => {
    for (const one of [f.plan, f.otherPlan]) if (one && owner(f, one) === by) one.startedAt = at;
  });
  schedule(
    'levers.around',
    { fightId, by },
    { at: at + plan.days * DAY, key: `levers.around:${fightId}:${by}` }
  );
}

/** The engineers of one of the others have an idea and begin. */
export function theyBuild(fightId: Id, by: Id, text: string, days: number, at: Ms): void {
  setPlan(fightId, by, { text: words(text, 300), days: clamp(days, 0.5, 90), cents: 0 });
  startAround(fightId, by, at);
  stepIn(fightId, by, `Its engineers work on a way round it: ${words(text, 300)}`, at, true);
}

const AROUND = `The company somebody runs is being held up by another one. Its engineers tell the head how they would make that matter less, with what such a company really has: another way to sign in, another supplier, another store, a web app, moving machines. One way, the best one, and never one that gets past a block, a check or a rule of the other side by a trick: they do without the other side, they do not outwit it. text: what they would build and what stays worse anyway, two or three plain sentences. days: how long until it works, honestly. usd: what it costs a company of this size. who: the first and last name of the engineer who says it; keep the given name, otherwise invent one that belongs to nobody known.`;

export async function askStaff(fightId: Id, firm: Id, hint: string): Promise<{ who: string } | null> {
  const fight = fightById(fightId);
  if (!fight || fight.over) return null;
  const held = holdsIn(fightId).filter((one) => one.on === firm);
  const [, , engineer] = advisers(firm);
  const answer = await brain.json({
    task: 'levers.around',
    lane: 'live',
    system: AROUND,
    maxTokens: 500,
    schema: z.object({ who: z.string(), text: z.string(), days: z.number(), usd: z.number() }),
    prompt: `<company>${nameOf(firm)}</company>
<held_up>\n${held.map((one) => `${one.byName}: ${describe(one)}, ${untilWhen(one)}`).join('\n')}\n</held_up>${held.some((one) => one.grip === 'sign_in') ? '\n<works_already>signing in and opening an account with an email address, with Apple, and with the single sign-on of a company</works_already>' : ''}
<engineer>${engineer.name ? `${engineer.name}, ${engineer.job}` : 'nobody known yet'}</engineer>
<head_says>\n${quoted(oneLine(hint.slice(0, 600))) || 'Find a way.'}\n</head_says>`
  });
  if (planOf(fightById(fightId) ?? fight, firm)?.startedAt) return null;
  setPlan(fightId, firm, {
    text: words(answer.text, 500),
    days: clamp(answer.days || 1, 0.5, 120),
    cents: Math.round(clamp(answer.usd || 0, 0, 5e9) * 100)
  });
  return { who: engineer.name || answer.who.trim() };
}

/** It is built and works from now on, for whoever built it. */
export function around(fightId: Id, by: Id | undefined, at: Ms): void {
  const fight = fightById(fightId);
  if (!fight || fight.over) return;
  const whose = by ?? (fight.plan && owner(fight, fight.plan));
  const plan = whose && planOf(fight, whose);
  if (!plan) return;
  const eased = holdsIn(fightId, at).filter((one) => one.on === whose && !one.around);
  if (!eased.length) return;
  const { text } = plan;
  for (const one of eased) {
    const hold = editHold(one.id, (h) => void (h.around = { at, text }))!;
    bus.emit('levers.eased', { hold, at });
  }
  stepIn(fightId, whose, `Found a way round it: ${text}`, at);
  if (isMine(whose)) tell(whose, 'The way round it works', text, at);
  nextTurn(fight, eased[0].by, 12, at);
}
