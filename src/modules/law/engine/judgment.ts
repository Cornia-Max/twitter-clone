import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { closeClaim, closeOwed, getAgreement } from '@/world/agreements';
import { noteAbout } from '@/world/actors';
import { usd } from '@/world/money';
import { change, dropDeadlines, enter, meet, openDeadlines, other } from './docket';
import { debtorOf, feeOf, outstanding } from './money';
import { reportJudgment } from './news';
import { postNotice } from './post';
import { caseOf, courtOf } from './state';
import { plan, setDate, stepKey } from './steps';
import type { Decision } from './minds';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { CourtOrder, LegalCase } from '@/contracts/law';

/* From the decision to the end of a case: who owes what, until when, and when it is over. */

const longDay = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

/** Takes the appointment off the calendar. A hearing that is going on right now ends by itself. */
export function dropVisit(file: LegalCase, reason: string): void {
  const outside = tryService('outside');
  const visit = outside?.visits().find(({ id }) => id === file.hearing?.visitId);
  if (visit?.status === 'open') outside?.cancel(visit.id, reason);
}

export function cancelHearing(file: LegalCase, reason: string): void {
  dropVisit(file, reason);
  cancelTask(stepKey(file.id, 'hearing'));
  cancelTask(stepKey(file.id, 'decide'));
}

const resultFor = (
  file: LegalCase,
  { winner, byDefault }: Pick<NonNullable<LegalCase['judgment']>, 'winner' | 'byDefault'>
): NonNullable<LegalCase['outcome']>['result'] =>
  winner === file.playerIs ? 'won' : byDefault && file.playerIs === 'defendant' ? 'default' : 'lost';

/** The clause every judgment ends with. */
function operative(file: LegalCase, decision: Decision, payBy: Ms): string {
  const loser = file[other(decision.winner)].name;
  const winner = file[decision.winner].name;
  if (decision.sentence)
    return [
      `1. ${decision.sentence}.`,
      decision.amountCents > 0 &&
        `2. The fine of ${usd(decision.amountCents)} is to be paid by ${longDay(payBy)}.`,
      ...decision.orders.map(({ days }) => `2. To be done within ${days} days.`)
    ]
      .filter(Boolean)
      .join('\n');
  const points = [
    decision.winner === 'plaintiff'
      ? decision.amountCents > 0 &&
        `${loser} shall pay ${file.track === 'authority' ? `a penalty of ${usd(decision.amountCents)}` : `${usd(decision.amountCents)} to ${winner}`} by ${longDay(payBy)}.`
      : `The claim of ${loser} is dismissed.`,
    decision.costsCents > 0 &&
      `${loser} shall pay costs of ${usd(decision.costsCents)} to ${winner} by ${longDay(payBy)}.`,
    ...decision.orders.map(({ text, days }) => `${text.replace(/\.$/, '')}, within ${days} days.`)
  ].filter(Boolean);
  return points.map((point, i) => `${i + 1}. ${point}`).join('\n');
}

/** What the loser is told with the decision. An office takes the appeal at the address it writes from. */
function termsToldTo(file: LegalCase, payBy: Ms, appealBy: Ms | null): string {
  const authority = file.track === 'authority';
  return [
    outstanding(file) > 0 &&
      (authority
        ? `The fine is due by ${longDay(payBy)}. After that date it can be collected from your accounts.`
        : `Payment is due by ${longDay(payBy)}. After that date the judgment can be enforced against your accounts.`),
    !appealBy
      ? 'It cannot be appealed.'
      : authority
        ? `Whoever does not agree can send an appeal with its grounds to this address until ${longDay(appealBy)}.`
        : courtOf(file).host
          ? `An appeal has to be filed by ${longDay(appealBy)}, at ${courtOf(file).host}${feeOf(file, 'appeal') ? '' : ' or by mail to this address'}.`
          : `An appeal has to be filed by ${longDay(appealBy)}: write to this address and say why.${feeOf(file, 'appeal') ? ` It costs ${usd(feeOf(file, 'appeal'))}, which the court takes from your account.` : ' It costs nothing.'}`
  ]
    .filter(Boolean)
    .join(' ');
}

export function enterJudgment(
  id: Id,
  decision: Decision,
  { byDefault = false, at = clock.now() }: { byDefault?: boolean; at?: Ms } = {}
): LegalCase | undefined {
  const file = caseOf(id);
  if (!file || file.stage === 'closed') return undefined;
  const court = courtOf(file);
  const payBy = at + court.payDays * DAY;
  const loser = other(decision.winner);
  const appealDays = court.onlyDefendantAppeals && loser === 'plaintiff' ? 0 : court.appealDays;
  cancelHearing(file, 'The case was decided');
  // What was still asked for is decided with the case itself.
  for (const { id: paper, kind } of file.entries)
    if (kind === 'motion') cancelTask(stepKey(id, 'rule', paper));
  dropDeadlines(id, at);
  const orders: CourtOrder[] = decision.orders.map(({ text, days, touches }) => ({
    id: newId('ord'),
    text,
    side: 'defendant',
    by: at + days * DAY,
    touches
  }));
  const entry = enter(
    id,
    {
      at,
      by: 'court',
      kind: 'judgment',
      title:
        file.track === 'authority'
          ? 'Decision'
          : decision.sentence
            ? `Judgment: ${decision.sentence}`
            : byDefault
              ? `Default judgment against ${file[loser].name}`
              : `Judgment in favor of ${file[decision.winner].name}`,
      text: `${decision.reasons}\n\n${operative(file, decision, payBy)}`
    },
    null
  );
  const decided = change(
    id,
    (draft) => {
      draft.stage = 'judgment';
      draft.judgment = {
        at,
        winner: decision.winner,
        amountCents: decision.amountCents,
        costsCents: decision.costsCents,
        reasons: decision.reasons,
        byDefault,
        payBy,
        paidCents: 0,
        levies: 0,
        ...(decision.sentence && { sentence: decision.sentence })
      };
      draft.orders.push(...orders);
      draft.outcome = {
        result: resultFor(file, { winner: decision.winner, byDefault }),
        amountCents: decision.amountCents + decision.costsCents,
        orders: orders.map(({ text }) => text),
        at
      };
      delete draft.hearingAt;
    },
    'moved'
  );
  if (outstanding(decided) > 0)
    setDate(id, {
      kind: 'payment',
      side: loser,
      what: `Pay ${usd(outstanding(decided))} under the ${file.track === 'authority' ? 'decision' : 'judgment'}`,
      dueAt: payBy,
      setAt: at,
      entryId: entry.id
    });
  for (const order of orders)
    setDate(id, {
      kind: 'order',
      side: order.side,
      what: order.text,
      dueAt: order.by,
      setAt: at,
      entryId: order.id
    });
  if (appealDays)
    setDate(id, {
      kind: 'appeal',
      side: loser,
      what: `Last day to appeal to the ${court.appeal}`,
      dueAt: at + appealDays * DAY,
      setAt: at,
      entryId: entry.id
    });
  postNotice(
    decided,
    entry,
    at,
    loser === file.playerIs
      ? termsToldTo(decided, payBy, appealDays ? at + appealDays * DAY : null)
      : undefined
  );
  reportJudgment(decided, at);
  const theirs = file[other(file.playerIs)];
  if (theirs.actorId)
    noteAbout(
      theirs.actorId,
      `${decision.winner === file.playerIs ? 'Lost' : 'Won'} ${file.title} against the player${decision.amountCents ? ` (${usd(decision.amountCents)})` : ''}`,
      decision.winner === file.playerIs ? -8 : -1,
      4
    );
  const mine = decided[file.playerIs].counsel?.actorId;
  if (mine)
    noteAbout(
      mine,
      `The judgment in ${file.title} is there since ${longDay(at)}: ${decision.winner === file.playerIs ? 'won for the player' : 'lost'}${appealDays ? `; ${file[loser].name} can appeal until ${longDay(at + appealDays * DAY)}` : ''}`
    );
  // The other side has just read it too: pay, appeal, or gloat.
  if (loser !== file.playerIs)
    plan(id, 'turn', at + 30 * HOUR, {
      why: `You lost. The judgment is on your desk. ${appealDays ? `You can appeal until ${longDay(at + appealDays * DAY)}, and a settlement now is about that: what it is worth to both of you that nobody appeals.` : 'It cannot be appealed, and there is nothing left to settle but the judgment itself.'}`
    });
  maybeClose(id, at);
  return caseOf(id);
}

/** Money arrived under the judgment, however it came. */
export function settlePayment(id: Id, cents: Cents, how: string, at: Ms = clock.now()): void {
  const file = caseOf(id);
  const side = file && debtorOf(file);
  if (!file?.judgment || !side || cents <= 0) return;
  const paid = change(id, (draft) => void (draft.judgment!.paidCents += cents));
  const left = outstanding(paid);
  const whole = left <= 0;
  if (whole) meet(id, { kind: 'payment' }, at);
  enter(id, {
    at,
    // The side that got its money tells the court.
    by: whole ? other(side) : side,
    kind: 'payment',
    title:
      file.track === 'authority'
        ? `${whole ? 'Fine received' : 'Part of the fine received'}: ${usd(cents)}`
        : whole
          ? 'Satisfaction of judgment'
          : `Partial satisfaction of judgment: ${usd(cents)}`,
    text: `${how}\n\n${usd(cents)} was received under the ${file.track === 'authority' ? 'decision' : 'judgment'} of ${longDay(file.judgment.at)}. ${whole ? `The ${file.track === 'authority' ? 'decision' : 'judgment'} is satisfied in full.` : `${usd(left)} remains due.`}`
  });
  maybeClose(id, at);
}

/** It is over when nothing is owed, everything ordered is done, and nobody can or wants to appeal. */
export function maybeClose(id: Id, at: Ms = clock.now()): void {
  const file = caseOf(id);
  if (!file?.judgment || file.stage !== 'judgment') return;
  if (outstanding(file) > 0 || openDeadlines(file).some(({ kind }) => kind === 'order')) return;
  const owed = file.judgment.amountCents + file.judgment.costsCents;
  const waiting = openDeadlines(file).some(({ kind }) => kind === 'appeal');
  // Whoever has paid in full has accepted the judgment. A fine is paid because it has to be, and comes back if the
  // conviction falls.
  if (waiting && (file.kind === 'criminal' || !(owed > 0 && file.judgment.paidCents >= owed))) return;
  closeCase(id, file.outcome ?? { result: 'dismissed', amountCents: 0, orders: [], at }, at);
}

const CLAIM_END = {
  won: 'dismissed',
  lost: 'levied',
  default: 'levied',
  settled: 'settled',
  dismissed: 'dismissed'
} as const;

export function closeCase(
  id: Id,
  outcome: Omit<NonNullable<LegalCase['outcome']>, 'at'>,
  at: Ms = clock.now()
): void {
  const file = caseOf(id);
  if (!file || file.stage === 'closed') return;
  cancelHearing(file, 'The case is closed');
  for (const step of ['letter', 'file', 'serve', 'plan', 'turn', 'appeal', 'collect'] as const)
    cancelTask(stepKey(id, step));
  dropDeadlines(id, at);
  const closed = change(
    id,
    (draft) => {
      draft.stage = 'closed';
      draft.outcome = { ...outcome, at };
      for (const offer of draft.offers) if (offer.status === 'open') offer.status = 'lapsed';
    },
    'closed'
  );
  const contract = file.agreementId ? getAgreement(file.agreementId) : undefined;
  if (!contract) return;
  // Paid in time is not levied; a claim the court turned down is dismissed.
  const paidFreely = closed.judgment && closed.judgment.levies === 0 && closed.judgment.paidCents > 0;
  const note = `${closed.title}: ${closed.entries.at(-1)?.title ?? 'closed'}`;
  if (file.playerIs === 'defendant') {
    const end = paidFreely ? 'paid' : CLAIM_END[outcome.result];
    if (contract.claim) closeClaim(contract.id, end, note, at);
  } else if (contract.owed)
    closeOwed(
      contract.id,
      outcome.result === 'won' ? 'paid' : outcome.result === 'settled' ? 'settled' : 'dismissed',
      note,
      at
    );
}
