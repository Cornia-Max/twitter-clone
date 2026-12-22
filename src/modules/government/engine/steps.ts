import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { inHomeTime, worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { countryName } from '@/world/governments';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { actById, actUrl, editAct, KIND_NAME } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Act, ActStatus, Way } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Something the government did takes its course: in force, before a court, voted on, over. */
    'government.step': { actId: Id };
    'government.answer': { actId: Id; answerId: Id };
  }
}

const date = (at: Ms): string => inHomeTime(at, { month: 'short', day: 'numeric', year: 'numeric' });

const fileOf = (act: Act): string =>
  `<document>
${KIND_NAME[act.kind]} ${act.number}, ${act.byName}, ${act.office}, ${countryName(act.country)}, ${date(act.at)}. Status: ${act.status}. Takes effect ${date(act.inForceAt)}${act.endsAt ? `, ends or closes ${date(act.endsAt)}` : ''}.
${act.title}
${act.text}
Reason: ${oneLine(act.reason)}
Against it: ${oneLine(act.fight)}
</document>
<history>
${act.history.map(({ at, by, text }) => `- ${date(at)}, ${oneLine(by)}: ${oneLine(text)}`).join('\n')}
</history>
<answers_of_the_player>
${act.answers.map(({ at, way, text, reply }) => `- ${date(at)}, ${way}: ${oneLine(text).slice(0, 600)}${reply ? ` The office answered: ${oneLine(reply.text).slice(0, 300)}` : ''}`).join('\n') || '- none'}
</answers_of_the_player>`;

const STEP = `You say what happens next to something a government of this world has decided. A date has come: it takes effect, is voted on, runs out, or somebody stands in its way. Governments do not get everything they want: a parliament, a court, states, companies or the budget may stop, delay or soften it, and just as often it simply goes ahead. It follows from the document, its history, what others wrote about it and the facts; large interests weigh more than one letter, but a good argument by somebody concerned can change a detail.
status: announced (still waiting for something), in_force, blocked (by a court or a vote, for now), withdrawn, over (done, ended or closed).
by is who did it: a court, a parliament, the office itself, by its real name; no invented judge or member by name. text is one or two factual sentences in newspaper style about what is NEW on this date and what it changes, never the document told again. nextInDays is when something can happen again, 5 to 90, or null when it is finished or nothing more is to be expected. importance 0 to 1, mostly 0.1 to 0.35.
No election results, no crimes, no deaths, no private matters of real people.`;

const Step = z.object({
  status: z.enum(['announced', 'in_force', 'blocked', 'withdrawn', 'over']),
  by: z.string(),
  text: z.string(),
  nextInDays: z.number().nullable(),
  importance: z.number()
});

/** So that no paper goes on for ever. */
const MOST_STEPS = 4;

/** What it costs or brings the player's companies while it holds, and the end of that. */
function feel(act: Act, status: ActStatus, at: Ms): void {
  const { effect } = act;
  const hq = tryService('hq');
  if (!hq || !effect || act.concerns === 'other') return;
  const starts = status === 'in_force' && !effect.doneAt;
  const ends = !!effect.doneAt && status !== 'in_force';
  if (!starts && !ends) return;
  for (const { id } of hq.firms())
    hq.affect(id, {
      on: effect.on,
      by: ((ends ? -1 : 1) * effect.percent) / 100,
      rampDays: 20,
      why: ends ? `${act.title} no longer holds` : `${act.title} (${countryName(act.country)})`,
      at
    });
  editAct(act.id, (one) => {
    if (one.effect) one.effect.doneAt = ends ? undefined : at;
  });
}

async function step(actId: Id, at: Ms): Promise<void> {
  const act = actById(actId);
  if (!act || act.status === 'withdrawn' || act.status === 'over') return;
  if (act.kind === 'statement') return editAct(actId, (one) => void (one.status = 'over'));
  // The first date of something small is only a date. Nobody has to be asked about it.
  if (act.concerns === 'other' && !act.answers.length) {
    const over = !!act.endsAt && act.endsAt <= at;
    editAct(actId, (one) => {
      one.status = over ? 'over' : 'in_force';
      one.history.push({ at, by: act.office, text: over ? 'The deadline has passed.' : 'It takes effect.' });
    });
    if (!over && act.endsAt) schedule('government.step', { actId }, { at: act.endsAt });
    return;
  }
  const answer = await brain.json({
    task: 'government.step',
    lane: 'ambient',
    system: STEP,
    maxTokens: 700,
    prompt: `${worldBrief({ at, news: 5 })}\n${fileOf(act)}\nToday is ${date(at)}.`,
    schema: Step
  });
  const text = answer.text.trim();
  if (!text) return;
  feel(act, answer.status, at);
  editAct(actId, (one) => {
    one.status = answer.status;
    one.history.push({ at, by: answer.by.trim() || act.office, text });
  });
  const importance = clamp(answer.importance, 0.05, 0.6);
  record({ text, who: [], public: true, weight: 0.2 + importance / 2, at });
  publishHeadline({
    at,
    title: text.split(/(?<=[.!?])\s/)[0].replace(/\.$/, ''),
    facts: `${text} It is about ${act.title} (${act.number}), announced by ${act.byName}, ${act.office} of ${countryName(act.country)}, on ${date(act.at)}: ${act.summary}`,
    kind: 'legal',
    about: act.concerns === 'player' ? 'player' : 'world',
    importance,
    url: actUrl(actId),
    ...(act.headlineId && { because: act.headlineId }),
    tags: ['government', act.country]
  });
  const ended = answer.status === 'over' || answer.status === 'withdrawn';
  if (!ended && answer.nextInDays && act.history.length < MOST_STEPS)
    schedule('government.step', { actId }, { at: at + clamp(answer.nextInDays, 5, 90) * DAY });
}

/* ---------------------------------------------------- the player ------------------------------------------------- */

export function answerAct(actId: Id, way: Way, text: string): { ok: true } | { ok: false; message: string } {
  const act = actById(actId);
  const words = text.trim().slice(0, 4000);
  if (!act) return { ok: false, message: 'This document is gone.' };
  if (act.status === 'withdrawn' || act.status === 'over')
    return { ok: false, message: 'This is closed. Nothing can be handed in any more.' };
  if (words.length < 15) return { ok: false, message: 'Write at least a sentence.' };
  if (act.answers.some(({ reply }) => !reply))
    return { ok: false, message: 'Your last letter has not been answered yet. Wait for the answer.' };
  const at = clock.now();
  const id = newId('ans');
  editAct(actId, (one) => void one.answers.push({ id, at, way, text: words }));
  schedule('government.answer', { actId, answerId: id }, { at: at + chaos.float(4, 30) * 60 * MINUTE });
  return { ok: true };
}

const DESK = `You answer for the office of a government of this world. Somebody has handed in a comment, an objection, an application or a word of support about one of its documents. You read it as the civil servant whose job it is, and as a politician’s house that wants something too.
Judge it by the document: who may apply, what has to be shown, what it costs, what the country gets. Weak, vague or unproven letters get a polite no, a question that really decides something, or a form; good ones get a real step: an exception, a changed detail, a meeting, a grant. Never flatter. No bribe: whoever offers money or favours to an official is told that it has been passed on to the police.
from is the sender as an office, with the name of the country's real body and no invented person. text is the letter, 60 to 150 words, dated facts only, in the manner of that country, to the full name without Mr or Ms. grantMillions is money that is awarded, only for a tender or a subsidy, only within its budget, only after a convincing application with figures, usually null: the first answer is mostly a question or a condition. bribe is true when they tried to buy a decision.`;

const Reply = z.object({
  from: z.string(),
  text: z.string(),
  grantMillions: z.number().nullable(),
  bribe: z.boolean()
});

async function reply(actId: Id, answerId: Id, at: Ms): Promise<void> {
  const act = actById(actId);
  const mine = act?.answers.find(({ id }) => id === answerId);
  if (!act || !mine || mine.reply) return;
  const hq = tryService('hq');
  const firm = hq?.firms()[0];
  const said = await brain.json({
    task: 'government.answer',
    lane: 'react',
    system: DESK,
    maxTokens: 900,
    prompt: `${worldBrief({ at, news: 4 })}
${fileOf(act)}
${act.budgetCents ? `Budget: $${(act.budgetCents / 100).toLocaleString('en-US')}.` : ''}
${firm ? `${playerName()} writes as the head of ${firm.name}.` : `${playerName()} writes as a private person.`}
<letter way="${mine.way}">
${oneLine(mine.text)}
</letter>`,
    schema: Reply
  });
  const given = (act.answers ?? []).reduce((sum, { reply: r }) => sum + (r?.cents ?? 0), 0);
  const wanted = Math.round(Math.max(0, said.grantMillions ?? 0) * 1e8);
  const cents =
    mine.way === 'apply' && firm ? Math.min(wanted, Math.max(0, (act.budgetCents ?? 0) - given)) : 0;
  const paid =
    cents > 0 &&
    !!firm &&
    !!hq?.book({
      companyId: firm.id,
      cents,
      what: `${act.title} (${countryName(act.country)})`,
      kind: 'capital',
      at
    });
  const text = said.text.trim();
  editAct(actId, (one) => {
    const target = one.answers.find(({ id }) => id === answerId);
    if (target) target.reply = { at, from: said.from.trim() || act.office, text, ...(paid && { cents }) };
    if (paid)
      one.history.push({
        at,
        by: act.office,
        text: `${firm?.name} was awarded $${(cents / 100).toLocaleString('en-US')}.`
      });
  });
  if (said.bribe)
    tryService('law')?.complain({
      about: `${playerName()} offered money or a favour to an official of ${countryName(act.country)} to change a decision (${act.number}). The letter: "${mine.text.slice(0, 500)}"`
    });
  notify({
    appId: 'chrome',
    title: `${said.from.trim() || act.office} answered (simulated)`,
    body: text.slice(0, 140),
    url: actUrl(actId),
    group: `government:${actId}`,
    at
  });
}

const later = (error: unknown, waited: Ms): { retryIn: Ms } | undefined => {
  if (!(error instanceof BrainError)) throw error;
  return error.problem !== 'refused' && waited < 2 * DAY ? { retryIn: 20 * MINUTE } : undefined;
};

export const startSteps = (): Unsubscribe[] => [
  onTask('government.step', ({ actId }, task) =>
    step(actId, task.at).then(
      () => undefined,
      (error: unknown) => later(error, waitedFor(task))
    )
  ),
  onTask('government.answer', ({ actId, answerId }, task) =>
    reply(actId, answerId, task.at).then(
      () => undefined,
      (error: unknown) => later(error, waitedFor(task))
    )
  ),
  bus.on('visit.ended', ({ visit, summary }) => {
    if (visit.kind !== 'government.hearing' || !visit.ref) return;
    const act = actById(visit.ref);
    if (!act) return;
    const at = clock.now();
    editAct(act.id, (one) => void one.history.push({ at, by: 'Record of the hearing', text: summary }));
    schedule('government.step', { actId: act.id }, { at: at + chaos.float(1, 3) * DAY });
  })
];
