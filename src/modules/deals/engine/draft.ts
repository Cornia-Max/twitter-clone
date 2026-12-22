import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, getActor } from '@/world/actors';
import { getAgreement, offerAgreement } from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { deliverEmail, mail, playerEmail } from '@/world/comms';
import { recall } from '@/world/journal';
import { usd } from '@/world/money';
import { talkWith } from '@/world/partners';
import { z } from 'zod';
import { DEALS, meansOf, partyName, playerFacts, stateOf, writesFrom } from './parties';
import { readTerms, scheduleOf, span, Terms } from './terms';
import type { Actor, TranscriptLine } from '@/contracts/actors';
import type { Agreement } from '@/contracts/agreements';
import type { Id, Ms } from '@/contracts/common';
import type { Means, ReadTerms } from './terms';

export interface DraftOrder {
  actorId: Id;
  email?: string;
  companyId?: Id;
  transcript: TranscriptLine[];
  /** What the one who asked for the contract wrote down as agreed. */
  terms?: string;
  /** The contract this one changes. */
  previousId?: Id;
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'deals.draft': DraftOrder;
  }
}

const LAWYER = `You are the lawyer of one side of a deal ("they") and put into writing what they and the player agreed. You work for them, not for the player.
First decide agreed: true when the conversation shows that both sides want this and the essentials (who does what, for how much, by when) are settled, when they wrote down concrete terms they want to propose, or when an existing contract is to be changed. Otherwise false, and message is the mail in which they ask for exactly what is still open.
Write down what was agreed, never more generous than that. Where nothing was said, choose what suits your client, as every lawyer does: later payment, shorter notice for them, higher damages for the player than for them. Slip in one or two clauses a careful reader would object to, realistic ones and never hidden outside the text. Nothing absurd, nothing illegal.
text is the contract as plain Markdown: a "# Title", the parties, then numbered "## 1. ..." sections in short sentences of real contract English. 250 to 600 words. Cover purpose, what each side does in general terms, money, term and termination, confidentiality if any, liability, governing law (Delaware or where they sit). For duties, deadlines and amounts refer to "Schedule A": the exact list of obligations is attached to your text automatically from the fields you fill in, and prevails. Do not write that schedule yourself, no signature lines, no placeholders in brackets, no dates in the past.
obligations: each side's concrete duties, as few as the deal needs. Only kinds the facts list as possible for that side. Everything somebody has to do must be an obligation; a promise that fits no kind does not belong into this contract. Money paid in instalments or monthly is one payment duty with repeat and times. What is only owed after the other side delivered uses afterDuty.
message is the short note that goes with the document, in their own voice, plain text, no greeting line, 1 to 3 sentences.`;

const Draft = Terms.extend({
  agreed: z.boolean(),
  title: z.string().describe('as in the contract, under 10 words'),
  text: z.string(),
  message: z.string(),
  signWithinDays: z.number().describe('2 to 30, how long the offer stands')
});

const line = ({ from, name, text }: TranscriptLine): string =>
  `${from === 'player' ? 'Player' : from === 'actor' ? 'They' : (name ?? 'Somebody else')}: ${text.slice(0, 1500)}`;

function possible(means: Means): string {
  const cards = means.skus.map(({ id, msrpUsd }) => `${id} ($${msrpUsd})`).join(', ');
  return [
    `They can: payment (at most ${usd(means.capCents)} in all), credits at ${means.providers.join(', ')}, hardware (gpu ids: ${cards || 'none'}), x_post, introduction, exclusivity${means.host ? `, website (${means.host})` : ''}${means.theyHaveShares ? ', shares of their company' : ''}${means.partners ? ", other (anything else they can really do themselves and the player will see happen: a discount for each other's customers, an evening together, a stand, staff for some hours, a paper written together)" : ''}.`,
    `The player can: payment, x_post, website, hub_repo, report, exclusivity, other${means.playerHasShares ? ', shares of the company' : ''}.`
  ].join('\n');
}

/** The mails between the two of them, for conversations that were not handed over. */
export function mailsWith(actor: Actor, since: Ms = clock.now() - 60 * DAY, limit = 12): TranscriptLine[] {
  const address = actor.handles.email?.toLowerCase();
  const involved = (email: string): boolean => {
    const wanted = email.toLowerCase();
    return !!address && (wanted === address || (!address.includes('@') && wanted.endsWith(`@${address}`)));
  };
  return mail
    .get()
    .items.filter(
      (m) =>
        m.at > since &&
        m.folder !== 'drafts' &&
        !m.sendAt &&
        (m.actorId === actor.id || involved(m.from.email) || m.to.some(({ email }) => involved(email)))
    )
    .sort((a, b) => a.at - b.at)
    .slice(-limit)
    .map((m) => ({
      from: m.provenance === 'player' ? ('player' as const) : ('actor' as const),
      text: `${m.subject}\n${m.text.slice(0, 2000)}`,
      at: m.at
    }));
}

/** Everything the two of them said to each other lately, wherever it was said. */
export function spokenWith(actor: Actor, since?: Ms, limit = 14): TranscriptLine[] {
  const mails = mailsWith(actor, since, limit);
  const talk = talkWith(actor.id);
  if (!talk || (talk.channel === 'email' && mails.length)) return mails;
  const now = clock.now();
  const said = talk.said.filter(({ at }) => at <= now && at > (since ?? 0));
  return [...mails, ...said].sort((a, b) => a.at - b.at).slice(-limit);
}

/** The whole document: the lawyer's text and, written by code, the terms that bind. */
export function assemble(text: string, terms: ReadTerms, names: { player: string; them: string }): string {
  const { penaltyCents, counterPenaltyCents, termMs, noticeMs, cureMs } = terms;
  const damages = [
    penaltyCents && `${names.player} pays ${usd(penaltyCents)}`,
    counterPenaltyCents && `${names.them} pays ${usd(counterPenaltyCents)}`
  ].filter(Boolean);
  return [
    text.trim(),
    '## Schedule A',
    'This schedule prevails over the text above.',
    terms.obligations.length > 0 && `**Obligations**\n\n${scheduleOf(terms, names)}`,
    `**Term.** ${termMs ? `${span(termMs)} from the last signature.` : 'Until every obligation has been performed.'}`,
    `**Termination.** ${noticeMs === undefined ? 'Only for cause.' : noticeMs < DAY ? 'By either party at any time.' : `By either party with ${span(noticeMs)} notice.`} An obligation that is missed may be cured within ${span(cureMs ?? 5 * DAY)} of notice; after that the other party may terminate for breach.`,
    `**Agreed damages for breach.** ${damages.length ? `${damages.join('; ')}, in addition to amounts already due.` : 'None. Amounts already due remain due.'}`,
    terms.confidential &&
      '**Confidentiality.** Neither party discloses the existence or terms of this agreement.'
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function write(actor: Actor, order: DraftOrder, means: Means, problems: string[]) {
  const previous = order.previousId ? getAgreement(order.previousId) : undefined;
  const { transcript, terms, companyId } = order;
  return brain.json({
    task: 'deals.draft',
    lane: 'react',
    effort: 'medium',
    system: LAWYER,
    prompt: [
      worldBrief({ news: 0 }),
      `<they>\n${actorCard(actor)}\n</they>`,
      `<player>\n${playerFacts(companyId)}\n</player>`,
      `<possible>\n${possible(means)}\n</possible>`,
      `<remembered>\n${recall({ actorId: actor.id, about: `${terms ?? ''} contract agreement`, limit: 8 }).join('\n')}\n</remembered>`,
      previous &&
        `<existing_contract>\n${stateOf(previous)}\n\n${previous.text.slice(0, 7000)}\n</existing_contract>`,
      `<conversation>\n${transcript.map(line).join('\n\n') || '(not recorded)'}\n</conversation>`,
      terms && `<they_wrote_down>\n${terms}\n</they_wrote_down>`,
      previous && 'Write the complete new version of the existing contract, not an amendment to it.',
      problems.length > 0 &&
        `Your last draft contained duties that are impossible here:\n${problems.join('\n')}\nReplace each with something possible that was agreed too, or leave it out. If nothing worth signing remains, set agreed to false and say so in message.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Draft
  });
}

/** Drafts and sends. Null when they came back with a question instead, or the deal cannot be done in this world. */
export async function draftContract(order: DraftOrder, at: Ms = clock.now()): Promise<Agreement | null> {
  const actor = getActor(order.actorId);
  if (!actor?.simulatable || !playerEmail()) return null;
  const means = meansOf(actor, order.companyId);
  let draft = await write(actor, order, means, []);
  let read = readTerms(draft, means);
  if (draft.agreed && read.problems.length) {
    draft = await write(actor, order, means, read.problems);
    read = readTerms(draft, means);
  }
  const { terms } = read;
  const from = { name: actor.name, email: writesFrom(actor, order.email) };
  // Leaving out what they cannot deliver must not leave a contract in which only the player has duties.
  const lopsided = read.problems.length > 0 && !terms.obligations.some(({ by }) => by === 'counterparty');
  if (!draft.agreed || lopsided || (!terms.obligations.length && terms.kind !== 'nda')) {
    if (!draft.agreed && draft.message.trim())
      deliverEmail({
        from,
        actorId: actor.id,
        subject: draft.title.trim() || 'Before we send a contract',
        text: draft.message.trim(),
        provenance: 'simulated',
        at
      });
    return null;
  }
  const previous = order.previousId ? getAgreement(order.previousId) : undefined;
  return offerAgreement({
    ...terms,
    title: draft.title.trim() || 'Agreement',
    counterpartyId: actor.id,
    counterpartyName: actor.name,
    counterpartyEmail: from.email,
    sentBy: 'counterparty',
    message: draft.message.trim() || undefined,
    companyId: order.companyId ?? previous?.companyId,
    text: assemble(draft.text, terms, { player: partyName(order.companyId), them: actor.name }),
    owner: DEALS,
    previousId: previous && ['offered', 'signed'].includes(previous.status) ? previous.id : undefined,
    expiresAt: at + clamp(draft.signWithinDays, 2, 30) * DAY,
    at
  });
}

/** Legal departments take between an hour and some days; a person with a template sends it the same evening. */
export function orderDraft(order: DraftOrder, waitDays?: number, at: Ms = clock.now()): void {
  const usual = getActor(order.actorId)?.kind === 'persona' ? chaos.float(0.3, 5) : chaos.float(1, 20);
  const wait = waitDays === undefined ? usual * HOUR : clamp(waitDays, 0, 21) * DAY;
  schedule(
    'deals.draft',
    { ...order, transcript: order.transcript.slice(-14) },
    { at: at + Math.max(20 * MINUTE, wait), key: `draft:${order.actorId}:${order.previousId ?? 'new'}` }
  );
}

export const onDraft = (): (() => void) =>
  onTask('deals.draft', async (order, task) => {
    if (order.previousId && !['offered', 'signed'].includes(getAgreement(order.previousId)?.status ?? ''))
      return;
    if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
    try {
      await draftContract(order, Math.max(task.at, clock.now() - DAY));
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 14 * DAY) return { retryIn: 20 * MINUTE };
      throw error;
    }
  });
