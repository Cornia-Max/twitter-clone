import { z } from 'zod';
import { brain } from '@/brain';
import { DAY } from '@/kernel/clock';
import { actorCard, getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { recall } from '@/world/journal';
import { usd } from '@/world/money';
import { isAuthority, isPublic, openDeadlines, opponentOf, theirSide } from './docket';
import { homeOf } from './cast';
import { courtTitle } from './courts';
import { touchedBy } from './orders';
import { courtOf } from './state';
import type { Lane } from '@/brain';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { CaseEntry, CourtOrder, LegalCase, Side } from '@/contracts/law';
import type { Power } from '@/world/powers';
import type { Touchable } from './orders';

/* Everything Claude decides or writes for a case. Code supplies the record and keeps the numbers inside the law. */

export const day = (at: Ms): string =>
  new Date(at).toLocaleDateString(homeOf().countryCode === 'US' ? 'en-US' : 'en-GB', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });

const SIDES: Record<Side, string> = { plaintiff: 'claimant', defendant: 'defendant' };

/** The case as the file shows it. What only one side knows is marked and never reaches the judge. */
/** What a court decided stands at the end of the paper, so that part is never what gets cut. */
function shortened(words: string, most: number, wholeEnd: boolean): string {
  if (words.length <= most) return words;
  const end = wholeEnd ? Math.floor(most * 0.6) : 0;
  return `${words.slice(0, most - end)}...${end ? words.slice(-end) : ''}`;
}

export function recordOf(file: LegalCase, options: { for?: Side | 'judge'; room?: number } = {}): string {
  const { room = 5200 } = options;
  const court = courtOf(file);
  const seen = file.entries.filter(
    ({ kind, number }) =>
      options.for !== 'judge' || number || !['letter', 'offer'].includes(kind) || file.track === 'authority'
  );
  /** The newest papers and the claim itself count most; older ones are cut first. */
  let left = room;
  const papers = [...seen]
    .reverse()
    .map((entry) => {
      const decides = entry.kind === 'judgment' || entry.kind === 'order';
      const share = Math.min(
        decides || entry.kind === 'complaint' || entry.kind === 'answer' ? 1600 : 900,
        Math.max(0, left)
      );
      const words = (entry.text ?? '').replace(/\s+/g, ' ').trim();
      const shown = shortened(words, share, decides);
      left -= shown.length;
      return `[${entry.number ?? 'letter'}] ${day(entry.at)}, ${entry.by === 'court' ? 'court' : SIDES[entry.by]}: ${entry.title}${shown ? `\n${shown}` : ''}${entry.heard ? `\nWhat was said there:\n${entry.heard}` : ''}${entry.exhibits?.length ? `\nExhibits: ${entry.exhibits.join(', ')}` : ''}`;
    })
    .reverse();
  const open = openDeadlines(file);
  const missed = file.deadlines.filter(({ missedAt }) => missedAt);
  return [
    `Case: ${file.title}${file.docket ? `, ${file.docket}` : ''}, ${courtTitle(court)}, ${court.country}; stage: ${file.stage}`,
    `${file.kind === 'criminal' ? 'Prosecution' : 'Claimant'}: ${file.plaintiff.name}${file.plaintiff.counsel ? ` (counsel ${file.plaintiff.counsel.lawyer}, ${file.plaintiff.counsel.firm})` : ' (without a lawyer)'}. ${file.kind === 'criminal' ? 'Accused' : 'Defendant'}: ${file.defendant.name}${file.defendant.counsel ? ` (counsel ${file.defendant.counsel.lawyer}, ${file.defendant.counsel.firm})` : ' (without a lawyer)'}.`,
    isAuthority(file)
      ? `Subject: ${file.cause}. The law allows a fine of up to ${usd(file.demandCents)}.\nWhat led to the file: ${file.facts}`
      : `Cause: ${file.cause}. Demanded: ${usd(file.demandCents)}${file.relief ? `; also: ${file.relief}` : ''}\nWhat happened, as the claim describes it: ${file.facts}`,
    missed.length > 0 &&
      `Deadlines missed: ${missed.map((d) => `${SIDES[d.side]}: ${d.what} (${day(d.dueAt)})`).join('; ')}`,
    open.length > 0 &&
      `Dates still open: ${open.map((d) => `${SIDES[d.side]}: ${d.what} (${day(d.dueAt)})`).join('; ')}`,
    `Papers:\n${papers.join('\n')}`
  ]
    .filter(Boolean)
    .join('\n');
}

/* ------------------------------------------------------ writing --------------------------------------------------- */

const WRITER = `You write one legal paper as the person named would write it: a real lawyer of that country and level, or a party without a lawyer in their own plain words. Plain Markdown, paragraphs separated by blank lines, numbered points where such papers have them.
- Use only facts from the record and the notes, with their dates, amounts and names, and quote the other side's own words when they are there. Never invent evidence, witnesses, statutes with made-up numbers, or events. Name real statutes only when you are sure they fit.
- Argue like an advocate: pick what helps your side, attack the rest, stay just short of a lie.
- No caption, address block, title or signature: the form adds those (letters: greeting and closing line are yours, the name below it too).
- Length as given. The case and its lawyers are invented, the player reads the paper marked as simulated, and it never leaves this game; the paper itself does not talk about that.`;

/** Empty when nothing was written: then the form around the facts has to do. */
export async function draft(
  file: LegalCase,
  input: { what: string; as: string; notes?: string; words?: number; lane?: Lane; quality?: string }
): Promise<string> {
  const { text, isThePaper } = await brain.json({
    task: 'law.paper',
    lane: input.lane ?? 'react',
    system: WRITER,
    prompt: [
      `<record>\n${recordOf(file, { room: 3600 })}\n</record>`,
      input.notes && `<notes>\n${input.notes.slice(0, 1800)}\n</notes>`,
      input.quality && `Quality of this lawyer's work: ${input.quality}`,
      `Write as: ${input.as}\nPaper: ${input.what}\nLength: about ${input.words ?? 180} words`
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 1400,
    schema: z.object({
      text: z.string(),
      isThePaper: z.boolean().describe('false when text is not the paper but says why there is none')
    })
  });
  return isThePaper ? text.trim() : '';
}

/* ------------------------------------------------------- a side decides ------------------------------------------- */

const PARTY = `You are one side of a legal dispute with the player, together with your lawyer. Decide what you do now, and only through the moves offered. You want to win, or to get out cheaply, or to make the other side give up; court costs money and nerves, and most disputes end in a settlement somewhere between what both sides fear.
- Weigh the file coldly: how strong the facts really are, what was admitted, what the other side can pay, what the costs are. A weak claim is dropped or settled low; a strong one is pressed.
- Big companies have time and lawyers: they delay, ask for documents, file motions, rarely apologise, never admit. Private people get tired, angry or scared. Authorities follow their procedure and want compliance more than money.
- Usually one move, often none. Do not repeat a move that is still pending, and do not offer again when your last offer is unanswered.
- text of a paper: the finished paper in Markdown, 80 to 180 words, facts from the file only, no caption and no signature.
- letter: what you write to the player directly about it, or null. Only when you would really write; short.
- The file is complete. What stands in it has arrived and is known to you, whatever anybody remembers as still missing.`;

export interface Turn {
  moves: { id: string; amount?: number; text?: string }[];
  letter: string | null;
}

export async function takeTurn(
  file: LegalCase,
  actor: Actor,
  moves: Power[],
  why: string,
  at: Ms
): Promise<Turn> {
  const known = recall({ actorId: actor.id, about: `${file.cause} ${file.facts}`, limit: 6 });
  const waiting = openDeadlines(file).map(
    (d) => `${SIDES[d.side]}: ${d.what} by ${day(d.dueAt)} (${Math.ceil((d.dueAt - at) / DAY)} days)`
  );
  const offers = file.offers.filter(({ status }) => status === 'open');
  const counsel = file[theirSide(file)].counsel;
  const { moves: chosen, letter } = await brain.json({
    task: 'law.turn',
    lane: 'react',
    system: PARTY,
    prompt: [
      worldBrief({ news: 2 }),
      `<you>\n${actorCard(actor)}\nYou are the ${SIDES[theirSide(file)]}.\n</you>`,
      known.length > 0 && `<you_know>\n${known.join('\n')}\n</you_know>`,
      `<file>\n${recordOf(file, { for: theirSide(file), room: 3600 })}\n</file>`,
      waiting.length > 0 && `Open dates:\n${waiting.join('\n')}`,
      offers.length > 0 &&
        `On the table: ${offers.map((o) => `${usd(o.amountCents)} offered by the ${SIDES[o.by]} (${o.terms})`).join('; ')}`,
      `Today: ${day(at)}. ${why}`,
      counsel && `A letter is written and signed by ${counsel.lawyer}, ${counsel.firm}.`,
      `<moves>\n${moves.map(({ id, what }) => `${id}: ${what}`).join('\n')}\n</moves>`
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 1500,
    schema: z.object({
      thinking: z.string().describe('under 40 words: strength of the case, what they want'),
      moves: z
        .array(
          z.object({
            id: z.enum(moves.map(({ id }) => id) as [string, ...string[]]),
            amount: z.number().nullable(),
            text: z.string().nullable()
          })
        )
        .describe('0 to 2'),
      letter: z.string().nullable()
    })
  });
  return {
    moves: chosen.slice(0, 2).map(({ id, amount, text }) => ({
      id,
      ...(amount !== null && Number.isFinite(amount) && { amount }),
      ...(text?.trim() && { text: text.trim() })
    })),
    letter: letter?.trim() || null
  };
}

/* ------------------------------------------------------- the bench ------------------------------------------------ */

const JUDGE = `You are the judge or decision-maker of this case. You decide on what is in the record and nothing else, by the law of that country as an experienced judge knows it: who has to prove what, whether a contract was formed and broken, whether damage was caused and shown, defences, proportion. Being famous, rich, sympathetic or the player is no argument.
- What a party claims without anything behind it counts little when the other side denies it. What nobody denied counts as admitted. Refusing to produce documents counts against whoever refused.
- Amounts are what was proven: often less than demanded, sometimes nothing, never more. Costs follow the result by the rules of that country (in the United States each side usually pays its own lawyer). You fix the figure in this decision, for the work this file really took: no registrar and no later hearing does it.
- Orders only for what was asked for and is needed; each one concrete enough that anybody can see whether it was done.
- Write plainly and soberly. Refer to papers by their number. No statutes with made-up numbers. Real people are not accused of crimes.`;

export interface Decision {
  winner: Side;
  amountCents: Cents;
  costsCents: Cents;
  orders: { text: string; days: number; touches?: CourtOrder['touches'] }[];
  reasons: string;
  /** Criminal courts: the finding and the sentence in one line. */
  sentence?: string;
}

export async function judge(
  file: LegalCase,
  input: { question: string; hearing?: string; touchable: Touchable[]; words?: number }
): Promise<Decision> {
  const answer = await brain.json({
    task: 'law.judgment',
    lane: 'react',
    effort: 'medium',
    system: JUDGE,
    prompt: [
      `<record>\n${recordOf(file, { for: 'judge', room: 6500 })}\n</record>`,
      input.hearing && `<hearing>\n${input.hearing}\n</hearing>`,
      input.touchable.length > 0 &&
        `Things an order can be about (use the ref when one is meant):\n${input.touchable.map(({ ref, what }) => `${ref}: ${what}`).join('\n')}`,
      input.question,
      `reasons: ${input.words ?? 220} words at most, the text of the decision in Markdown: what is established, what the law asks, the result.`
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 2500,
    schema: z.object({
      weighing: z.string().describe('under 60 words, notes for yourself'),
      winner: z.enum(['claimant', 'defendant']).describe('claimant when anything of substance is granted'),
      amountUsd: z.number().describe('to be paid by the defendant; 0 when nothing'),
      costsUsd: z
        .number()
        .describe('costs the loser pays to the winner, as a figure; 0 only where each side bears its own'),
      orders: z
        .array(z.object({ text: z.string(), days: z.number(), ref: z.string().nullable() }))
        .describe('0 to 3'),
      reasons: z.string()
    })
  });
  const won = answer.winner === 'claimant';
  return {
    winner: won ? 'plaintiff' : 'defendant',
    amountCents: won ? Math.round(Math.max(0, Math.min(answer.amountUsd * 100, file.demandCents))) : 0,
    costsCents: Math.round(
      Math.max(0, Math.min(answer.costsUsd * 100, Math.max(100_000, file.demandCents * 0.25)))
    ),
    orders: won
      ? answer.orders.slice(0, 3).map(({ text, days, ref }) => ({
          text: text.trim(),
          days: Math.min(120, Math.max(1, Math.round(days) || 14)),
          touches: touchedBy(input.touchable, ref)
        }))
      : [],
    reasons: answer.reasons.trim()
  };
}

export const EFFECTS = {
  none: 'nothing beyond the ruling itself',
  dismiss_case: 'the claim ends here',
  extend_deadline: 'the open date of the side that asked moves by `days`',
  move_hearing: 'the hearing moves by `days`',
  stay_enforcement: 'nobody may enforce the judgment for `days`',
  set_aside_default: 'the default judgment is lifted and the case goes on',
  compel: 'the other side must do or hand over something within `days`, described in the order',
  stop_something: 'the other side must stop or take down something now, described in the order',
  pay_costs: 'the losing side of the motion pays `amountUsd` to the other'
} as const;
export type Effect = keyof typeof EFFECTS;

export async function ruleOn(
  file: LegalCase,
  motion: CaseEntry,
  touchable: Touchable[]
): Promise<{
  granted: boolean;
  effect: Effect;
  days: number;
  amountCents: Cents;
  touches?: CourtOrder['touches'];
  order: string;
}> {
  const answer = await brain.json({
    task: 'law.motion',
    lane: 'react',
    system: JUDGE,
    prompt: [
      `<record>\n${recordOf(file, { for: 'judge', room: 4200 })}\n</record>`,
      `Decide only the motion [${motion.number ?? ''}] "${motion.title}" of the ${motion.by === 'court' ? 'court' : SIDES[motion.by]}. Most motions to dismiss fail when the claim, taken as true, makes sense; extensions are usually granted once when asked in time; stays need a reason and often security; an injunction needs likely success and harm that money cannot repair.`,
      `effect when granted, one of:\n${Object.entries(EFFECTS)
        .map(([id, what]) => `${id}: ${what}`)
        .join('\n')}`,
      touchable.length > 0 &&
        `Things an order can be about:\n${touchable.map(({ ref, what }) => `${ref}: ${what}`).join('\n')}`,
      'order: the text of the order in Markdown, 60 to 130 words.'
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 1000,
    schema: z.object({
      granted: z.boolean(),
      effect: z.enum(Object.keys(EFFECTS) as [Effect, ...Effect[]]),
      days: z.number(),
      amountUsd: z.number(),
      ref: z.string().nullable(),
      order: z.string()
    })
  });
  return {
    granted: answer.granted,
    effect: answer.granted || answer.effect === 'pay_costs' ? answer.effect : 'none',
    days: Math.min(180, Math.max(1, Math.round(answer.days) || 14)),
    amountCents: Math.round(Math.max(0, Math.min(answer.amountUsd * 100, 2_500_000, file.demandCents))),
    touches: touchedBy(touchable, answer.ref),
    order: answer.order.trim()
  };
}

export async function appealRuling(
  file: LegalCase,
  notice: CaseEntry
): Promise<{ result: 'affirmed' | 'changed' | 'reversed'; amountCents: Cents; reasons: string }> {
  const court = courtOf(file);
  const answer = await brain.json({
    task: 'law.appeal',
    lane: 'react',
    system: JUDGE,
    prompt: [
      `<record>\n${recordOf(file, { for: 'judge', room: 6000 })}\n</record>`,
      `You are the ${court.appeal}. Decide the appeal [${notice.number ?? ''}] of the ${SIDES[notice.by as Side]}. You look for errors of law and findings no reasonable judge could make; you do not try the case again. Most appeals fail.`,
      'result: affirmed; changed (another amount, amountUsd); reversed (the other side wins). reasons: the decision in Markdown, 90 to 170 words.'
    ].join('\n'),
    maxTokens: 1200,
    schema: z.object({
      result: z.enum(['affirmed', 'changed', 'reversed']),
      amountUsd: z.number().describe('what the defendant has to pay in the end'),
      reasons: z.string()
    })
  });
  return {
    result: answer.result,
    amountCents: Math.round(Math.max(0, Math.min(answer.amountUsd * 100, file.demandCents))),
    reasons: answer.reasons.trim()
  };
}

/* -------------------------------------------------------- the desk ------------------------------------------------ */

/** What a paper is that reached the registry as an ordinary mail. */
export async function readPaper(
  file: LegalCase | undefined,
  mail: { subject: string; text: string },
  waiting: { ref: string; what: string }[]
): Promise<{ type: string; title: string; ref: string | null; reply: string }> {
  return brain.json({
    task: 'law.registry',
    lane: 'react',
    system: `You are the clerk at ${file && isAuthority(file) ? `the ${file.plaintiff.name}, which has a file on the sender,` : 'a court registry'} and sort what comes in. The mail is from a party without experience: take what they obviously mean. You give no legal advice, ever.
type: answer (they respond to the claim) | motion (they ask the judge for something: more time, dismissal, another date, a stay, setting a default aside) | response (they answer a motion of the other side) | documents (they hand over requested documents) | evidence | appeal | dismissal (they withdraw their own claim) | question (anything else)
title: what goes on the docket, as such papers are called there, under 10 words
ref: the paper it answers, from the list, or null
reply: two or three dry sentences of the registry: what was received, or what it cannot do and where one finds it. No name.`,
    prompt: [
      file
        ? `<record>\n${recordOf(file, { room: 1500 })}\n</record>`
        : 'No case with this sender or number is known to the registry.',
      waiting.length > 0 &&
        `Waiting for the sender:\n${waiting.map(({ ref, what }) => `${ref}: ${what}`).join('\n')}`,
      `<mail subject="${mail.subject.replace(/"/g, "'")}">\n${mail.text.slice(0, 5000)}\n</mail>`
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 400,
    schema: z.object({
      type: z.enum([
        'answer',
        'motion',
        'response',
        'documents',
        'evidence',
        'appeal',
        'dismissal',
        'question'
      ]),
      title: z.string(),
      ref: z.string().nullable(),
      reply: z.string()
    })
  });
}

/** Short word for what somebody is to the player in a case, for prompts of other conversations. */
export const roleLine = (file: LegalCase, actorId: Id): string => {
  const party = opponentOf(file);
  const lawyer = party.counsel?.actorId === actorId;
  const who = getActor(actorId)?.name ?? 'They';
  return `${who} ${lawyer ? `is counsel for ${party.name}` : 'is a party'} in ${file.title} (${file.cause}, ${isPublic(file) ? `${file.docket}, ` : ''}stage: ${file.stage}).`;
};
