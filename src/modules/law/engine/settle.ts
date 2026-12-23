import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { getActor } from '@/world/actors';
import { getAgreement, meetObligation, offerAgreement, withdrawAgreement } from '@/world/agreements';
import { usd } from '@/world/money';
import { change, enter, opponentOf, partyOf } from './docket';
import { nudge, senderOf, writeToPlayer } from './filing';
import { closeCase } from './judgment';
import { receive } from './money';
import { report } from './news';
import { allCases, caseOf } from './state';
import type { Agreement } from '@/contracts/agreements';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LegalCase, SettlementOffer, Side } from '@/contracts/law';

/* Ending a dispute by agreement: an offer, an answer, a contract that both sides sign, and the money. */

export const LAW = 'law';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The other side transfers what it promised in a settlement. */
    'law.pay': { agreementId: Id };
  }
}

/** "in six monthly instalments, the first ..." goes on with the sentence; everything else is a sentence of its own. */
const inWords = (file: LegalCase, amountCents: Cents, terms: string): string => {
  const money = amountCents
    ? `${file.defendant.name} pays ${usd(amountCents)} to ${file.plaintiff.name}`
    : 'No payment';
  return terms
    ? `${money}${/^in\b/i.test(terms) ? ` ${terms[0].toLowerCase()}${terms.slice(1)}` : `. ${terms}`}`
    : money;
};

export const openOffer = (file: LegalCase, by?: Side): SettlementOffer | undefined =>
  file.offers.findLast((o) => o.status === 'open' && (!by || o.by === by));

/** Puts a number on the table. An earlier offer of the same side is replaced. */
export function makeOffer(
  caseId: Id,
  by: Side,
  { amountCents, terms, at = clock.now() }: { amountCents: Cents; terms: string; at?: Ms }
): SettlementOffer | null {
  const file = caseOf(caseId);
  if (!file || file.stage === 'closed') return null;
  const offer: SettlementOffer = {
    id: newId('offer'),
    by,
    amountCents: Math.max(0, Math.round(amountCents)),
    terms: terms.trim(),
    at,
    status: 'open'
  };
  const before = openOffer(file, by);
  change(caseId, (draft) => {
    for (const old of draft.offers) if (old.by === by && old.status === 'open') old.status = 'withdrawn';
    draft.offers.push(offer);
  });
  if (before?.agreementId && getAgreement(before.agreementId)?.status === 'offered')
    withdrawAgreement(before.agreementId, 'A new offer replaces it');
  enter(caseId, {
    at,
    by,
    kind: 'offer',
    title: 'Settlement offer',
    text: `Without prejudice\n\n${file[by].name} proposes to end this matter as follows:\n\n${inWords(file, offer.amountCents, offer.terms)}\n\nThe offer is not an admission and cannot be shown to the court.`,
    unfiled: true
  });
  if (by === file.playerIs)
    nudge(caseId, at, `The player offers to settle: ${inWords(file, offer.amountCents, offer.terms)}`);
  return offer;
}

export function closeOffer(caseId: Id, offerId: Id, status: 'refused' | 'withdrawn' | 'lapsed'): void {
  change(caseId, (draft) => {
    const offer = draft.offers.find(({ id }) => id === offerId);
    if (offer?.status === 'open' || offer?.status === 'accepted') offer.status = status;
  });
}

export function refuseOffer(caseId: Id, offerId: Id, at: Ms = clock.now()): void {
  const file = caseOf(caseId);
  const offer = file?.offers.find(({ id }) => id === offerId);
  if (!file || offer?.status !== 'open') return;
  closeOffer(caseId, offerId, 'refused');
  if (offer.by !== file.playerIs)
    nudge(caseId, at, `The player refused your offer: ${inWords(file, offer.amountCents, offer.terms)}`);
}

const MONTH = 30 * DAY;
const COUNT = 'two|three|four|five|six|seven|eight|nine|ten|eleven|twelve'.split('|');
/** "in six monthly instalments of $1,500": the number of them, 1 when it is paid at once. */
export function partsIn(terms: string): number {
  const [, said] =
    new RegExp(
      `\\b(\\d{1,2}|${COUNT.join('|')})\\s+(?:equal\\s+|monthly\\s+)*(?:instal?lments?|parts|payments)\\b`,
      'i'
    ).exec(terms) ?? [];
  const parts = said ? Number(said) || COUNT.indexOf(said.toLowerCase()) + 2 : 1;
  return parts >= 2 && parts <= 36 ? parts : 1;
}

const IN_PARTS =
  /^(?:paid\s+)?(?:in\s+)?\w+\s+(?:equal\s+|monthly\s+)*instal?lments?\b[^,;.]*(?:,\d{3}[^,;.]*)*[,;.\s]*/i;

/**
 * The settlement agreement goes out for signature; the case ends when the player signs. An offer of the other side
 * comes with it, so that signing is all it takes; an offer of the player gets it when the other side says yes.
 */
export function acceptOffer(caseId: Id, offerId: Id, at: Ms = clock.now()): Agreement | null {
  const file = caseOf(caseId);
  const offer = file?.offers.find(({ id }) => id === offerId);
  if (!file || file.stage === 'closed' || offer?.status !== 'open') return null;
  const known = getAgreement(offer.agreementId ?? '');
  if (known) return known;
  const { by } = offer;
  const theirs = opponentOf(file);
  if (!theirs.actorId) return null;
  const playerPays = file.playerIs === 'defendant';
  const sender = senderOf(file);
  const deal = inWords(file, offer.amountCents, offer.terms);
  const parts = offer.amountCents ? partsIn(offer.terms) : 1;
  // How it is paid stands in the first clause already.
  const rest = parts > 1 ? offer.terms.replace(IN_PARTS, '') : offer.terms;
  const terms = rest && `${rest[0].toUpperCase()}${rest.slice(1)}`;
  const partCents = Math.ceil(offer.amountCents / parts / 100) * 100;
  const when =
    parts > 1
      ? `in ${parts} monthly instalments of ${usd(partCents)}, the first within 14 days of the last signature,`
      : 'within 14 days of the last signature,';
  const agreement = offerAgreement({
    kind: 'settlement',
    title: `Settlement agreement: ${file.title}`,
    counterpartyId: theirs.actorId,
    counterpartyName: theirs.name,
    counterpartyEmail: sender?.from.email,
    companyId: file.companyId,
    owner: LAW,
    ref: caseId,
    message: `The settlement agreement in ${file.title}. The case ends when it is signed.`,
    text: `# Settlement agreement and mutual release

This agreement is between **${file.plaintiff.name}** and **${file.defendant.name}** and concerns ${file.docket ? `the case ${file.title}, ${file.docket}, before the ${file.court}` : `the claim "${file.cause}"`}.

1. ${offer.amountCents ? `${file.defendant.name} pays ${file.plaintiff.name} **${usd(offer.amountCents)}** ${when} in full and final settlement of all claims arising from this matter.` : 'Neither side pays the other.'}
${terms ? `2. ${terms}\n3.` : '2.'} ${file.filedAt ? `Within three days of the last signature the parties file a notice that the case is dismissed with prejudice. ` : ''}Each side bears its own costs and lawyers.
${terms ? '4.' : '3.'} Each side releases the other from every claim arising from the facts of this matter. Nobody admits anything.
${terms ? '5.' : '4.'} If ${parts > 1 ? 'an instalment' : 'the payment'} is not made in time, the whole amount${parts > 1 ? ' still open' : ''} is due at once and can be claimed in court.`,
    obligations: [
      ...(offer.amountCents
        ? [
            {
              by: playerPays ? ('player' as const) : ('counterparty' as const),
              text:
                parts > 1
                  ? `Pay ${usd(partCents)}, one of ${parts} instalments of the settlement of ${usd(offer.amountCents)}`
                  : `Pay the settlement of ${usd(offer.amountCents)}`,
              dueInMs: 14 * DAY,
              ...(parts > 1 && { everyMs: MONTH, times: parts }),
              check: { kind: 'payment' as const, amountCents: partCents }
            }
          ]
        : []),
      ...(terms
        ? [
            playerPays
              ? // Kept as long as it runs: whether something breaks it is seen when it happens, not on a date.
                { by: 'player' as const, text: terms, check: { kind: 'exclusivity' as const, what: terms } }
              : { by: 'counterparty' as const, text: terms, dueInMs: 14 * DAY }
          ]
        : [])
    ],
    valueCents: playerPays ? 0 : offer.amountCents,
    penaltyCents: 0,
    confidential: true,
    expiresAt: at + 10 * DAY,
    at
  });
  change(caseId, (draft) => {
    const target = draft.offers.find(({ id }) => id === offerId);
    if (target)
      Object.assign(target, {
        agreementId: agreement.id,
        ...(by === file.playerIs && { status: 'accepted' })
      });
  });
  if (by === file.playerIs)
    writeToPlayer(
      caseOf(caseId) ?? file,
      `Our client accepts. ${deal}.\n\nThe settlement agreement is on its way to you for signature. Until it is signed every deadline in the case keeps running.\n\n${sender?.from.name ?? theirs.name}`,
      at
    );
  return agreement;
}

function signed(agreement: Agreement, at: Ms): void {
  const file = caseOf(agreement.ref);
  if (!file || file.stage === 'closed') return;
  const offer = file.offers.find(({ agreementId }) => agreementId === agreement.id);
  if (file.filedAt)
    enter(file.id, {
      at,
      by: 'plaintiff',
      kind: 'notice',
      title: 'Stipulation of dismissal with prejudice',
      text: `The parties have settled this matter. ${file.plaintiff.name} dismisses all claims against ${file.defendant.name} with prejudice. Each party bears its own costs.`,
      unfiled: file.track === 'authority'
    });
  change(file.id, (draft) => {
    const agreed = draft.offers.find(({ id }) => id === offer?.id);
    if (agreed) agreed.status = 'accepted';
  });
  // The contract carries the payment from here on: unpaid, it becomes a claim of its own.
  closeCase(
    file.id,
    { result: 'settled', amountCents: offer?.amountCents ?? 0, orders: offer?.terms ? [offer.terms] : [] },
    at
  );
  report(
    file,
    `${partyOf(file).name} and ${opponentOf(file).name} settle`,
    'The terms were not disclosed.',
    at,
    0.6
  );
  const theirPart = agreement.obligations.some(({ by }) => by === 'counterparty');
  if (theirPart)
    schedule('law.pay', { agreementId: agreement.id }, { at: at + 6 * DAY, key: `law:pay:${agreement.id}` });
}

/** What the other side promised: money moves, everything else is done when it can be. */
function performTheirs(agreementId: Id, at: Ms): void {
  const agreement = getAgreement(agreementId);
  const file = caseOf(agreement?.ref);
  if (agreement?.status !== 'signed' || !file) return;
  for (const duty of agreement.obligations.filter(
    ({ by, status }) => by === 'counterparty' && status === 'open'
  )) {
    const { check } = duty;
    if (check?.kind === 'payment') {
      if (receive(file, check.amountCents, `Settlement ${file.title}`, at))
        meetObligation(agreementId, duty.id, `${agreement.counterpartyName} paid ${usd(check.amountCents)}`, {
          at,
          amountCents: check.amountCents
        });
    } else
      meetObligation(agreementId, duty.id, `${agreement.counterpartyName} confirmed: ${duty.text}`, { at });
  }
  const next = getAgreement(agreementId)?.obligations.find(
    ({ by, status, everyMs }) => by === 'counterparty' && status === 'open' && everyMs
  );
  if (next?.everyMs)
    schedule('law.pay', { agreementId }, { at: at + next.everyMs, key: `law:pay:${agreementId}` });
}

export function startSettlements(): Unsubscribe[] {
  return [
    onTask('law.pay', ({ agreementId }, task) => performTheirs(agreementId, task.at)),
    bus.on('agreement.changed', ({ agreement, event }) => {
      if (agreement.owner !== LAW || agreement.kind !== 'settlement') return;
      const at = agreement.log.at(-1)?.at ?? clock.now();
      if (event === 'signed') signed(agreement, at);
      if (event === 'declined' || event === 'expired' || event === 'withdrawn') {
        const file = caseOf(agreement.ref);
        const offer = file?.offers.find(({ agreementId }) => agreementId === agreement.id);
        if (!file || !offer || offer.status === 'withdrawn') return;
        closeOffer(file.id, offer.id, event === 'declined' ? 'refused' : 'lapsed');
        if (event !== 'withdrawn') nudge(file.id, at, 'The player did not sign the settlement agreement.');
      }
    }),
    bus.on('case.changed', ({ case: file, event }) => {
      if (file.outcome?.result === 'settled') return;
      const decidedAt = file.judgment?.at ?? 0;
      // What nobody signed is pointless once the court has decided; afterwards one can still settle the appeal.
      for (const { agreementId, at } of file.offers)
        if (agreementId && (event === 'closed' || at < decidedAt))
          if (getAgreement(agreementId)?.status === 'offered')
            withdrawAgreement(agreementId, decidedAt ? 'The court has decided' : 'The case is over');
    })
  ];
}

/** Whether these people are already talking about money in some case. */
export const inDispute = (actorId: Id): boolean =>
  !!getActor(actorId) &&
  allCases().some((file) => file.stage !== 'closed' && opponentOf(file).actorId === actorId);
