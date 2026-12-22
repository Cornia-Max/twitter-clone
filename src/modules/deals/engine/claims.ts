import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import {
  claimBreach,
  closeClaim,
  closeOwed,
  demandPerformance,
  dueToPlayer,
  getAgreement,
  giveNotice,
  isOpen,
  offerSettlement,
  payOwed,
  sueForOwed
} from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { deliverEmail, sendEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { undoForAgreement } from '@/world/sites';
import { z } from 'zod';
import { withdraw } from './deliver';
import { DEALS, partyName, stateOf } from './parties';
import { askAgain, planPerformance, reliability } from './perform';
import { deals } from './state';
import { planWatch } from './watch';
import type { Agreement, AgreementEvent } from '@/contracts/agreements';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** They received the player's demand and decide what to do about it. */
    'deals.respond': { id: Id };
  }
}

const date = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

/** The name, and the company it is written for. */
const signOff = ({ companyId }: Agreement): string =>
  [...new Set([playerName(), partyName(companyId)])].join('\n');

/* ----------------------------------------------- letters the player can send -------------------------------------- */

export interface Letter {
  subject: string;
  text: string;
}

/** Starting points the player can change before sending: these are form letters in reality too. */
export function defaultLetter(agreement: Agreement, obligationId: Id): Letter {
  const duty = agreement.obligations.find(({ id }) => id === obligationId);
  const cureBy = clock.now() + (agreement.cureMs ?? 5 * DAY);
  return {
    subject: `Notice of default: ${agreement.title}`,
    text: `To ${agreement.counterpartyName},\n\nunder our agreement "${agreement.title}"${agreement.signedAt ? ` of ${date(agreement.signedAt)}` : ''} the following was due${duty?.dueAt ? ` on ${date(duty.dueAt)}` : ''} and has not been done:\n\n${duty?.text ?? ''}\n\nPlease put this right by ${date(cureBy)}. Otherwise I will end the agreement for breach and claim what I am owed.\n\n${signOff(agreement)}`
  };
}

export function demandLetter(agreement: Agreement): Letter {
  const { arrears, refund, damages, total } = dueToPlayer(agreement);
  const parts = [
    arrears && `${usd(arrears)} overdue payment`,
    refund && `${usd(refund)} refund for what was not delivered`,
    damages && `${usd(damages)} agreed damages`
  ].filter(Boolean);
  return {
    subject: `Termination for breach: ${agreement.title}`,
    text: `To ${agreement.counterpartyName},\n\nI end our agreement "${agreement.title}" with immediate effect because you did not do what you agreed to.\n\n${total ? `You owe ${usd(total)}: ${parts.join(', ')}. Payment is due by ${date(clock.now() + 14 * DAY)}. If it does not arrive by then I will take this to court.` : 'I reserve all rights.'}\n\n${signOff(agreement)}`
  };
}

const mailTo = (agreement: Agreement, { subject, text }: Letter): void => {
  const { counterpartyEmail: email, counterpartyName: name } = agreement;
  if (email) sendEmail({ to: [{ name, email }], subject, text });
};

/** Demands something overdue. They get the time to cure the contract gives them. */
export function demand(id: Id, obligationId: Id, letter: Letter): void {
  const agreement = getAgreement(id);
  const cureBy = demandPerformance(id, obligationId);
  if (!agreement || !cureBy) return;
  mailTo(agreement, letter);
  if (agreement.owner === DEALS) askAgain(id, obligationId, cureBy - clock.now());
}

/** Whether the contract lets the player end it for cause now. */
export const canClaim = (agreement: Agreement, now: Ms = clock.now()): boolean =>
  agreement.status === 'signed' &&
  agreement.obligations.some(
    ({ by, status, cureBy }) => by === 'counterparty' && status === 'missed' && !!cureBy && cureBy <= now
  );

export function terminateForBreach(id: Id, letter: Letter): void {
  const agreement = getAgreement(id);
  const missed = agreement?.obligations.find((o) => o.by === 'counterparty' && o.status === 'missed');
  if (!agreement || !missed || !canClaim(agreement)) return;
  mailTo(agreement, letter);
  claimBreach(id, missed.text);
}

export function terminateWithNotice(id: Id): boolean {
  const agreement = getAgreement(id);
  if (!agreement || !giveNotice(id, 'player')) return false;
  const endsAt = getAgreement(id)?.endsAt ?? clock.now();
  mailTo(agreement, {
    subject: `Notice of termination: ${agreement.title}`,
    text: `To ${agreement.counterpartyName},\n\nI end our agreement "${agreement.title}" with the notice it provides for. The last day is ${date(endsAt)}.\n\n${signOff(agreement)}`
  });
  return true;
}

/** Takes the claim to court. The `law` module runs the case. */
export function sue(id: Id): { ok: boolean; message?: string } {
  const agreement = getAgreement(id);
  const law = tryService('law');
  if (agreement?.owed?.status !== 'open') return { ok: false, message: 'There is no open claim.' };
  if (!law) return { ok: false, message: 'No court can be reached right now.' };
  const { amountCents, reason } = agreement.owed;
  law.open({
    kind: amountCents <= 1_250_000 ? 'small_claims' : 'civil',
    cause: 'breach of contract',
    facts: `${stateOf(agreement)}\n${agreement.counterpartyName} broke it: ${reason}\nHistory:\n${agreement.log
      .slice(-12)
      .map(({ at, text }) => `${date(at)}: ${text}`)
      .join('\n')}`,
    demandCents: amountCents,
    playerIs: 'plaintiff',
    companyId: agreement.companyId,
    actorId: agreement.counterpartyId,
    agreementId: id,
    immediately: true
  });
  sueForOwed(id);
  return { ok: true };
}

/** The player takes the smaller sum the other side offered. */
export function acceptSettlement(id: Id): boolean {
  const owed = getAgreement(id)?.owed;
  return !!owed?.settleForCents && payOwed(id, owed.settleForCents);
}

/* ------------------------------------------------- what the others do --------------------------------------------- */

const DEBTOR = `Somebody broke a contract and the player now demands money for it. Decide, as them, what they do about it: "pay" everything, "offer" less (offerUsd), "dispute" it, or stay "silent". Companies rarely pay a demand in full at once; they check whether the player is right, whether they would really be sued, and what it costs them. People without money offer instalments or vanish. Whoever is clearly in the wrong and faces a lawsuit usually offers something.
mail: what they write back, plain text with greeting and sign-off, or null when they stay silent. It must fit the decision and mention the amount they offer.`;

async function respond(id: Id, at: Ms): Promise<void> {
  const agreement = getAgreement(id);
  const actor = agreement && getActor(agreement.counterpartyId);
  const owed = agreement?.owed;
  if (!agreement || !actor || owed?.status !== 'open') return;
  const answer = await brain.json({
    task: 'deals.claim',
    lane: 'react',
    system: DEBTOR,
    prompt: [
      worldBrief({ news: 0 }),
      `<who>\n${actorCard(actor)}\n</who>`,
      `<contract>\n${stateOf(agreement)}\n</contract>`,
      `<history>\n${agreement.log.map((entry) => `${date(entry.at)}: ${entry.text}`).join('\n')}\n</history>`,
      `The player demands ${usd(owed.amountCents)} by ${date(owed.dueAt)}: ${owed.reason}`,
      owed.settleForCents && `They already offered ${usd(owed.settleForCents)}.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      does: z.enum(['pay', 'offer', 'dispute', 'silent']),
      offerUsd: z.number().nullable(),
      mail: z.string().nullable()
    })
  });
  if (answer.does === 'pay') payOwed(id, undefined, at);
  else if (answer.does === 'offer' && answer.offerUsd) {
    const cents = Math.round(answer.offerUsd * 100);
    offerSettlement(id, 'owed', cents, `${actor.name} offers ${usd(cents)}`, at);
  }
  if (answer.mail?.trim() && answer.does !== 'silent')
    deliverEmail({
      from: {
        name: agreement.counterpartyName,
        email: agreement.counterpartyEmail ?? 'notices@docusign.net'
      },
      actorId: actor.id,
      subject: `Re: Termination for breach: ${agreement.title}`,
      text: answer.mail.trim(),
      provenance: 'simulated',
      at
    });
}

/** What outsiders notice of a partnership: it starts when the first public sign of it is up, and it can end badly. */
function announce(agreement: Agreement, event: AgreementEvent, obligationId: Id | undefined, at: Ms): void {
  const { id, title, counterpartyId, counterpartyName, companyId, confidential, brokenBy } = agreement;
  const actor = getActor(counterpartyId);
  if (!actor || confidential || actor.reach < 20_000) return;
  const us = partyName(companyId);
  const importance = Math.min(0.6, 0.2 + Math.log10(actor.reach / 20_000) * 0.1);
  const duty = agreement.obligations.find((o) => o.id === obligationId);
  if (
    event === 'met' &&
    duty?.by === 'counterparty' &&
    (duty.check?.kind === 'website' || duty.check?.kind === 'x_post') &&
    !deals.get().announced[id]
  ) {
    deals.set((s) => void (s.announced[id] = at));
    publishHeadline({
      title: `${counterpartyName} and ${us} are working together`,
      facts: `${counterpartyName} and ${us} signed "${title}". ${duty.text}`,
      kind: 'other',
      about: 'player',
      actorId: counterpartyId,
      importance,
      tags: ['partnership'],
      at
    });
  }
  if (event === 'breached' && deals.get().announced[id])
    publishHeadline({
      title:
        brokenBy === 'counterparty'
          ? `${us} ends its deal with ${counterpartyName}`
          : `${counterpartyName} cuts ties with ${us}`,
      facts: `${agreement.log[agreement.log.length - 1]?.text ?? title} ("${title}")`,
      kind: 'controversy',
      about: 'player',
      actorId: counterpartyId,
      importance,
      tags: ['partnership'],
      at
    });
}

const OVER: AgreementEvent[] = ['completed', 'terminated', 'breached'];

export function startClaims(): Unsubscribe[] {
  return [
    bus.on('agreement.changed', ({ agreement, event, obligationId }) => {
      const at = agreement.log[agreement.log.length - 1]?.at ?? clock.now();
      planWatch(agreement);
      if (agreement.owner !== DEALS) return;
      planPerformance(agreement, at);
      announce(agreement, event, obligationId, at);
      if (OVER.includes(event)) undoForAgreement(agreement.id);
      if (event === 'breached' || event === 'terminated') withdraw(agreement, at);
      if (event === 'signed')
        noteAbout(agreement.counterpartyId, `Signed "${agreement.title}" with the player`, 4, 5);
      if (event === 'breached' && agreement.brokenBy === 'counterparty') {
        noteAbout(
          agreement.counterpartyId,
          `The player ended "${agreement.title}" because we did not deliver`,
          -10,
          0
        );
        if (agreement.owed)
          schedule(
            'deals.respond',
            { id: agreement.id },
            { at: at + rng(`respond:${agreement.id}`).float(0.5, 6) * DAY, key: `respond:${agreement.id}` }
          );
      }
    }),
    onTask('deals.respond', async ({ id }, task) => {
      const agreement = getAgreement(id);
      const actor = agreement && getActor(agreement.counterpartyId);
      if (!actor || !agreement?.owed || !isOpen(agreement.owed)) return;
      // Long gone: what they did then no longer needs words.
      if (waitedFor(task) > 5 * DAY) {
        if (rng(`pays:${id}`).chance(reliability(actor) * 0.5)) payOwed(id, undefined, task.at);
        return;
      }
      if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
      try {
        await respond(id, task.at);
      } catch (error) {
        if (error instanceof BrainError) return { retryIn: 20 * MINUTE };
        throw error;
      }
    }),
    // What a court decided. The money is moved by the `law` module.
    bus.on('case.changed', ({ case: file, event }) => {
      const agreement = event === 'closed' && file.agreementId ? getAgreement(file.agreementId) : undefined;
      const { outcome, playerIs } = file;
      if (!agreement || !outcome) return;
      const note = `Court: ${outcome.result}${outcome.amountCents ? `, ${usd(outcome.amountCents)}` : ''}`;
      if (playerIs === 'plaintiff') {
        const won = outcome.result === 'won' || outcome.result === 'default';
        closeOwed(
          agreement.id,
          outcome.result === 'settled' ? 'settled' : won ? 'levied' : 'dismissed',
          note,
          outcome.at
        );
      } else {
        const lost = outcome.result === 'lost' || outcome.result === 'default';
        closeClaim(
          agreement.id,
          outcome.result === 'settled' ? 'settled' : lost ? 'levied' : 'dismissed',
          note,
          outcome.at
        );
      }
    })
  ];
}
