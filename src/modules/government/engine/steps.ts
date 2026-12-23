import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { inHomeTime, worldBrief } from '@/world/brief';
import { deliverEmail, notify, playerEmail } from '@/world/comms';
import { countryName } from '@/world/governments';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { leading } from '@/world/ringing';
import { untitled } from '@/world/voice/untitled';
import { refer } from './bribe';
import { changesText, feel, firms, firmsOf } from './effects';
import { stepKey } from './look';
import {
  actById,
  actUrl,
  boxOf,
  collects,
  editAct,
  government,
  isClosed,
  isOver,
  KIND_NAME,
  unanswered,
  unnumbered
} from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Firm } from './effects';
import type { Act, Way } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Something the government did takes its course: in force, before a court, voted on, over. */
    'government.step': { actId: Id };
    'government.answer': { actId: Id; answerId: Id };
    /** The last day for what companies have to hand in. */
    'government.duty': { actId: Id };
  }
}

const date = (at: Ms): string => inHomeTime(at, { month: 'short', day: 'numeric', year: 'numeric' });

const fileOf = (act: Act): string =>
  `<document>
${KIND_NAME[act.kind]}, ${act.byName}, ${act.office}, ${countryName(act.country)}, ${date(act.at)}. Status: ${act.status}. Takes effect ${date(act.inForceAt)}${act.endsAt ? `, ends or closes ${date(act.endsAt)}` : ''}.
${act.title}
${act.text}
Reason: ${oneLine(act.reason)}
Against it: ${oneLine(act.fight)}
What it changes: ${changesText(act).join(' ') || 'nothing by itself.'}${act.duty ? ` Companies concerned have to: ${act.duty.what}, by ${date(act.duty.dueAt)}, or pay ${usd(act.duty.fineCents)}.${act.duty.doneAt ? ' The player has done so.' : ''}` : ''}
</document>
<history>
${act.history.map(({ at, by, text }) => `- ${date(at)}, ${oneLine(by)}: ${oneLine(text)}`).join('\n')}
</history>
<letters_on_file note="what the office has confirmed here is true and on record">
${
  act.answers
    .map(
      ({ at, way, text, as, reply }) =>
        `- ${date(at)}, ${as?.name ?? playerName()}, ${way}: ${oneLine(text).slice(0, 600)}${reply ? ` The office answered: ${oneLine(reply.text).slice(0, 700)}` : ''}`
    )
    .join('\n') || '- none'
}
</letters_on_file>`;

const STEP = `You say what happens next to something a government of this world has decided. A date has come: it takes effect, is voted on, runs out, or somebody stands in its way. Governments do not get everything they want: a parliament, a court, states, companies or the budget may stop, delay or soften it, and just as often it simply goes ahead. It follows from the document, its history, the letters on file, what others wrote about it and the facts; large interests weigh more than one letter, but a good argument by somebody concerned can change a detail. Never say that something the office confirmed in a letter is not recorded.
status: announced (still waiting for something), in_force, blocked (by a court or a vote, for now), withdrawn, over (done, ended or closed).
by is who did it: a court, a parliament, the office itself, by its real name; no invented judge or member by name. headline is a newspaper headline of 6 to 12 words that names the subject, not the file. text is one or two factual sentences in newspaper style about what is NEW on this date and what it changes, never the document told again. nextInDays is when something can happen again, 5 to 90, or null when it is finished. next is what is expected then, under 12 words, no date. importance 0 to 1, mostly 0.1 to 0.35.
No election results, no crimes, no deaths, no private matters of real people.`;

const Step = z.object({
  status: z.enum(['announced', 'in_force', 'blocked', 'withdrawn', 'over']),
  by: z.string(),
  headline: z.string(),
  text: z.string(),
  nextInDays: z.number().nullable(),
  next: z.string(),
  importance: z.number()
});

/** So that no paper goes on for ever. */
const MOST_STEPS = 5;

/** The next date, never beyond the last one. */
function planStep(act: Act, wanted: Ms, what: string): void {
  const at = act.endsAt ? Math.min(wanted, Math.max(act.endsAt, clock.now())) : wanted;
  editAct(act.id, (one) => void (one.next = { at, what: what.trim().replace(/\.$/, '') }));
  schedule('government.step', { actId: act.id }, { at, key: stepKey(act.id) });
}

/** Its last day has passed and nobody had anything to add. */
function close(act: Act, at: Ms): void {
  feel(act, 'over', at);
  editAct(act.id, (one) => {
    one.status = 'over';
    one.history.push({ at, by: act.office, text: `It ended on ${date(act.endsAt ?? at)}.` });
    delete one.next;
  });
}

async function step(actId: Id, at: Ms): Promise<void> {
  const act = actById(actId);
  if (!act || isOver(act)) return;
  const last = !!act.endsAt && act.endsAt <= at;
  if (act.kind === 'statement') {
    // Words alone are said and done. With a date for replies it stays open until then, and that day has a result.
    if (act.concerns === 'other' || !act.endsAt)
      return editAct(actId, (one) => {
        one.status = 'over';
        delete one.next;
      });
    if (!last) return planStep(act, act.endsAt, act.next?.what || 'it closes');
  }
  // What was planned in a world from before: comments are not summed up while people still write them.
  if (!last && collects(act)) return planStep(act, act.endsAt as Ms, act.next?.what || 'it closes');
  // The first date of something small is only a date. Nobody has to be asked about it.
  if (act.concerns === 'other' && !act.answers.length) {
    if (last) return close(act, at);
    editAct(actId, (one) => {
      one.status = 'in_force';
      one.history.push({ at, by: act.office, text: 'It takes effect.' });
      delete one.next;
    });
    if (act.endsAt) planStep(act, act.endsAt, 'it ends');
    return;
  }
  const answer = await brain.json({
    task: 'government.step',
    lane: 'ambient',
    system: STEP,
    maxTokens: 800,
    prompt: `${worldBrief({ at, news: 5 })}\n${fileOf(act)}\nToday is ${date(at)}.${last ? ' This is the last date: it closes today for good. status is over or withdrawn, and text says how it ended.' : ''}`,
    schema: Step
  });
  const text = unnumbered(answer.text);
  // Somebody may have closed it while Claude was thinking.
  const now = actById(actId);
  if (!text || !now || isOver(now)) return;
  const status = last && answer.status !== 'withdrawn' ? 'over' : answer.status;
  feel(now, status, at);
  editAct(actId, (one) => {
    one.status = status;
    one.history.push({ at, by: unnumbered(answer.by) || act.office, text });
    delete one.next;
  });
  const importance = clamp(answer.importance, 0.05, 0.6);
  record({ text, who: [], public: true, weight: 0.2 + importance / 2, at });
  publishHeadline({
    at,
    title: (unnumbered(answer.headline) || text.split(/(?<=[.!?])\s/)[0]).replace(/\.$/, ''),
    facts: `${text} It is about "${act.title}", announced by ${act.byName}, ${act.office} of ${countryName(act.country)}, on ${date(act.at)}: ${act.summary}`,
    kind: 'legal',
    about: act.concerns === 'player' ? 'player' : 'world',
    importance,
    url: actUrl(actId),
    ...(act.headlineId && { because: act.headlineId }),
    tags: ['government', act.country]
  });
  if (status === 'over' || status === 'withdrawn') return;
  const more = answer.nextInDays && act.history.length < MOST_STEPS;
  if (more)
    planStep(act, at + clamp(answer.nextInDays ?? 30, 5, 90) * DAY, answer.next || 'the next decision');
  else if (act.endsAt) planStep(act, act.endsAt, 'it ends');
}

/* ---------------------------------------------------- the player ------------------------------------------------- */

/** In whose name the player can write: the organisation they lead first, then what they own, then themselves. */
export function writers(): Firm[] {
  const seat = leading()?.companyId;
  return [...firms()].sort((a, b) => Number(b.id === seat) - Number(a.id === seat));
}

export function answerAct(
  actId: Id,
  way: Way,
  text: string,
  as?: Id | null
): { ok: true } | { ok: false; message: string } {
  const act = actById(actId);
  const words = text.trim().slice(0, 4000);
  if (!act) return { ok: false, message: 'This document is gone.' };
  if (isClosed(act)) return { ok: false, message: 'This is closed. Nothing can be handed in any more.' };
  if (words.length < 15) return { ok: false, message: 'Write at least a sentence.' };
  if (unanswered(act).length)
    return { ok: false, message: 'Your last letter has not been answered yet. Wait for the answer.' };
  const all = writers();
  const firm = as === null ? undefined : (all.find(({ id }) => id === as) ?? all[0]);
  const at = clock.now();
  const id = newId('ans');
  editAct(
    actId,
    (one) =>
      void one.answers.push({
        id,
        at,
        way,
        text: words,
        ...(firm && { as: { companyId: firm.id, name: firm.name } })
      })
  );
  // Whoever has somebody in the building is read sooner.
  const known = voiceIn(act.country);
  schedule(
    'government.answer',
    { actId, answerId: id },
    { at: at + (known ? chaos.float(1, 6) : chaos.float(4, 30)) * HOUR }
  );
  return { ok: true };
}

export const voiceIn = (country: string) =>
  (government.get().voices ?? []).find((voice) => voice.country === country && !voice.endedAt);

const DESK = `You answer for the office of a government of this world. Somebody has handed in a comment, an objection, an application, a filing or a word of support about one of its documents. You read it as the civil servant whose job it is, and as a politician’s house that wants something too.
Judge it by the document: who may apply, what has to be shown, what it costs, what the country gets. First answer what they ask, with a date, a yes, a no or a figure; never ask back what they have just asked you, and never ask for something the letter or the file already contains. Weak, vague or unproven letters get a polite no or the one question that really decides something; good ones get a real step: an exception, a changed detail, a meeting, a grant. Never flatter. No bribe: whoever offers money, a job or a favour to an official or their family for a decision is told that it has been passed on to the police.
from is the sender as an office, with the name of the country's real body and no invented person. text is the letter, 60 to 150 words, dated facts only, in the manner of that country, to the full name without Mr, Ms or Dear Sir. accepted is true when the letter contains what companies concerned have to hand in, complete enough for this office; otherwise text says exactly what is missing. grantMillions is money that is awarded, only for a tender or a subsidy, only within its budget, only after a convincing application with figures, usually null: the first answer is mostly a question or a condition. bribe is true when they tried to buy a decision; a gift to a party, a factory or jobs for the country is none.`;

const Reply = z.object({
  from: z.string(),
  text: z.string(),
  accepted: z.boolean(),
  grantMillions: z.number().nullable(),
  bribe: z.boolean()
});

async function reply(actId: Id, answerId: Id, at: Ms): Promise<void> {
  const act = actById(actId);
  const mine = act?.answers.find(({ id }) => id === answerId);
  if (!act || !mine || mine.reply || mine.lostAt) return;
  const firm = mine.as && firms().find(({ id }) => id === mine.as?.companyId);
  const voice = voiceIn(act.country);
  const said = await brain.json({
    task: 'government.answer',
    lane: 'react',
    system: DESK,
    maxTokens: 900,
    prompt: `${worldBrief({ at, news: 4 })}
${fileOf({ ...act, answers: act.answers.filter(({ id }) => id !== answerId) })}
${act.budgetCents ? `Budget: ${usd(act.budgetCents)}.` : ''}
${firm ? `${playerName()} writes as the head of ${firm.name}, ${firm.country === act.country ? 'which sits in this country' : `based in ${countryName(firm.country)}`}.` : `${playerName()} writes as a private person who lives in ${getPlayer()?.home.country ?? 'another country'}.`}${voice ? ` The letter was handed over in person by ${voice.name}, registered to speak for them here, whom the desk knows and trusts to be exact.` : ''}
Today is ${date(at)}.
<letter way="${mine.way}">
${oneLine(mine.text)}
</letter>`,
    schema: Reply
  });
  const given = act.answers.reduce((sum, { reply: r }) => sum + (r?.cents ?? 0), 0);
  const wanted = Math.round(Math.max(0, said.grantMillions ?? 0) * 1e8);
  const cents =
    mine.way === 'apply' && firm ? Math.min(wanted, Math.max(0, (act.budgetCents ?? 0) - given)) : 0;
  const paid =
    cents > 0 &&
    !!firm &&
    !!tryService('hq')?.book({
      companyId: firm.id,
      cents,
      what: `${act.title} (${countryName(act.country)})`,
      kind: 'capital',
      at
    });
  const text = untitled(said.text.trim(), mine.text);
  const from = said.from.trim() || act.office;
  const filed = !!act.duty && !act.duty.doneAt && (mine.way === 'file' || said.accepted) && said.accepted;
  editAct(actId, (one) => {
    const target = one.answers.find(({ id }) => id === answerId);
    if (target) target.reply = { at, from, text, ...(paid && { cents }) };
    if (paid) one.history.push({ at, by: act.office, text: `${firm?.name} was awarded ${usd(cents)}.` });
    if (filed && one.duty) {
      one.duty.doneAt = at;
      one.history.push({
        at,
        by: from,
        text: `${firm?.name ?? playerName()} handed in what was asked for.`
      });
    }
  });
  if (said.bribe) refer({ country: act.country, office: from, act: act.title, letter: mine.text, at });
  notify({
    appId: 'chrome',
    title: `${from} answered (simulated)`,
    body: text.slice(0, 140),
    url: actUrl(actId),
    group: `government:${actId}`,
    at
  });
}

/** The day has passed. Whoever has not handed it in pays, and still has to. */
function overdue(actId: Id, at: Ms): void {
  const act = actById(actId);
  const duty = act?.duty;
  if (!act || !duty || duty.doneAt || duty.missedAt || isOver(act)) return;
  // A letter that lies on the desk was in time.
  if (unanswered(act).some(({ at: sent }) => sent <= duty.dueAt))
    return void schedule('government.duty', { actId }, { at: at + DAY, key: `government.duty:${actId}` });
  const seat = leading()?.companyId;
  const all = firmsOf(act);
  const firm = all.find(({ id }) => id === seat) ?? all[0];
  editAct(actId, (one) => {
    if (one.duty) one.duty.missedAt = at;
    one.history.push({
      at,
      by: act.office,
      text: `${firm?.name ?? playerName()} did not hand in what was due and was fined ${usd(duty.fineCents)}.`
    });
  });
  const label = `Fine: ${act.title} (${countryName(act.country)})`;
  const taken =
    !!firm &&
    !!tryService('hq')?.book({
      companyId: firm.id,
      cents: -duty.fineCents,
      what: label,
      kind: 'legal',
      at
    });
  if (!taken)
    tryService('locality')?.levy({
      kind: 'fine',
      label: label.slice(0, 90),
      dollars: duty.fineCents / 100,
      at
    });
  const box = boxOf(act.country);
  if (box && playerEmail())
    deliverEmail({
      from: { name: `${act.office}, ${countryName(act.country)}`, email: `notices@${box}` },
      subject: `Fine: ${act.title}`,
      text: `*Simulated letter, written for this game. No real government sent it.*\n\nThe deadline was ${date(duty.dueAt)}. ${firm?.name ?? playerName()} has not handed in: ${duty.what}.\n\nA fine of ${usd(duty.fineCents)} is due. ${taken ? 'It has been taken from the company’s account.' : 'You find the bill among your bills.'} An objection can be handed in on the page of the document: ${actUrl(actId)}`,
      category: 'primary',
      important: true,
      provenance: 'simulated',
      at
    });
}

/* ------------------------------------------------ when Claude is not there --------------------------------------- */

/** Answers that were no use, by what they were for. A page that is loaded again gets a fresh start. */
const failures = new Map<Id, number>();

/**
 * No key, no budget, no network: that passes, however long it takes, and nobody should lose a letter over it. When
 * Claude refuses or writes nonsense three times, it is not going to get better.
 */
function later(error: unknown, id: Id, giveUp: () => void): { retryIn: Ms } | undefined {
  if (!(error instanceof BrainError)) throw error;
  if (error.problem !== 'refused' && error.problem !== 'bad_output') return { retryIn: 2 * HOUR };
  const times = (failures.get(id) ?? 0) + 1;
  failures.set(id, times);
  if (times < 3) return { retryIn: 40 * MINUTE };
  failures.delete(id);
  giveUp();
  return undefined;
}

const lose = (actId: Id, answerId: Id): void =>
  editAct(actId, (one) => {
    const target = one.answers.find(({ id }) => id === answerId);
    if (target && !target.reply) target.lostAt = clock.now();
  });

/** Nobody could say what happened: the last day closes it, before that it goes on as it is. */
function passOver(actId: Id): void {
  const act = actById(actId);
  if (!act || isOver(act)) return;
  const now = clock.now();
  if (act.endsAt && act.endsAt <= now) close(act, now);
  else planStep(act, act.endsAt ?? now + 30 * DAY, 'it ends');
}

/** Worlds from before every paper had an end, and letters that were lost on the way. */
export function heal(): void {
  const now = clock.now();
  const steps = new Set(pendingTasks('government.step').map(({ payload }) => payload.actId));
  const letters = new Set(pendingTasks('government.answer').map(({ payload }) => payload.answerId));
  for (const act of government.get().acts) {
    for (const [i, { id }] of unanswered(act).entries())
      if (!letters.has(id))
        schedule('government.answer', { actId: act.id, answerId: id }, { at: now + (i + 1) * 5 * MINUTE });
    if (isOver(act) || steps.has(act.id)) continue;
    if (!act.endsAt && act.concerns !== 'other')
      editAct(
        act.id,
        (one) => void (one.endsAt = Math.max(one.inForceAt + 90 * DAY, now + chaos.float(3, 9) * DAY))
      );
    const healed = actById(act.id);
    if (healed && (healed.endsAt || healed.status === 'announced'))
      planStep(healed, healed.next?.at ?? healed.endsAt ?? now + DAY, healed.next?.what ?? 'it ends');
  }
}

export const startSteps = (): Unsubscribe[] => [
  onTask('government.step', async ({ actId }, task) => {
    try {
      await step(actId, task.at);
    } catch (error) {
      const act = actById(actId);
      // A last day is a last day, whether somebody can write about it or not.
      if (error instanceof BrainError && act?.endsAt && clock.now() > act.endsAt + 3 * DAY && !isOver(act))
        return close(act, act.endsAt);
      return later(error, actId, () => passOver(actId));
    }
    return undefined;
  }),
  onTask('government.answer', async ({ actId, answerId }, task) => {
    try {
      await reply(actId, answerId, task.at);
    } catch (error) {
      return later(error, answerId, () => lose(actId, answerId));
    }
    return undefined;
  }),
  onTask('government.duty', ({ actId }, task) => overdue(actId, task.at)),
  bus.on('visit.ended', ({ visit, summary }) => {
    if (visit.kind !== 'government.hearing' || !visit.ref) return;
    const act = actById(visit.ref);
    if (!act || isOver(act)) return;
    const at = clock.now();
    editAct(act.id, (one) => void one.history.push({ at, by: 'Record of the hearing', text: summary }));
    planStep(act, at + chaos.float(1, 3) * DAY, 'what follows from the hearing');
  })
];
