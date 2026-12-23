import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { cancelTask } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { getAgreement } from '@/world/agreements';
import { usd } from '@/world/money';
import { contributeBrief } from '@/world/brief';
import { complain, hearsComplaints, startAuthorities } from './authorities';
import { startClerk } from './clerk';
import { startCounsel } from './counsel';
import { startCourse } from './course';
import { startDuties } from './duties';
import { defence, defenders, retain } from './defence';
import { isPublic } from './docket';
import { grievancesOf } from './grievance';
import { setHearing, startHearings } from './hearing';
import { startInspections } from './inspection';
import { startJobs } from './jobs';
import { closeCase } from './judgment';
import { open, pickCourt, startService } from './open';
import { startPowers } from './powers';
import { startSettlements } from './settle';
import { courtTitle } from './courts';
import { allCases, caseOf, roleOf } from './state';
import { startStays } from './stay';
import type { Agreement } from '@/contracts/agreements';
import type { Unsubscribe } from '@/contracts/common';

/** A contract somebody sued over gets a real case instead of a date on which money disappears. */
function takeOver(agreement: Agreement): void {
  const { claim, id } = agreement;
  if (claim?.status !== 'sued') return;
  open({
    kind: 'civil',
    cause: 'breach of contract',
    facts: [
      `${agreement.counterpartyName} claims ${usd(claim.amountCents)} under the contract "${agreement.title}": ${claim.reason}`,
      ...agreement.log
        .slice(-10)
        .map(({ at, text }) => `${new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' })}: ${text}`)
    ].join('\n'),
    demandCents: claim.amountCents,
    playerIs: 'defendant',
    companyId: agreement.companyId,
    actorId: agreement.counterpartyId,
    agreementId: id,
    immediately: true,
    at: agreement.log.at(-1)?.at
  });
}

export function startLaw(): Unsubscribe[] {
  provide('law', {
    cases: allCases,
    open,
    grievances: grievancesOf,
    complain,
    defenders,
    retain,
    defence,
    roleOf,
    hearsComplaints,
    adjourn: (caseId, at, why) => {
      const file = caseOf(caseId);
      if (!file || file.judgment || file.stage === 'closed') return undefined;
      setHearing(caseId, at, clock.now(), why);
      return caseOf(caseId)?.hearingAt;
    },
    venueFor: (actorId, kind, demandCents) =>
      courtTitle(pickCourt({ actorId, kind, demandCents, cause: kind }).court)
  });
  contributeBrief('law', () =>
    allCases()
      .filter((c) => c.stage !== 'closed' && isPublic(c))
      .slice(0, 3)
      .map(
        (c) =>
          `Pending in court: ${c.title} (${c.cause}, ${usd(c.demandCents)}, ${c.docket}), stage ${c.stage}.`
      )
  );
  for (const { agreementId, stage } of allCases())
    if (agreementId && stage !== 'closed') {
      const agreement = getAgreement(agreementId);
      if (agreement) cancelTask(`judgment:${agreementId}`);
    }
  return [
    ...startCourse(),
    ...startHearings(),
    ...startDuties(),
    ...startService(),
    ...startSettlements(),
    ...startInspections(),
    ...startAuthorities(),
    ...startCounsel(),
    ...startClerk(),
    ...startPowers(),
    startStays(),
    startJobs(),
    bus.on('agreement.changed', ({ agreement, event }) => {
      if (event === 'sued') takeOver(agreement);
      // Paid or settled where the contract lives: the court hears of it and closes the file.
      if (event !== 'claim_closed' && event !== 'owed_closed') return;
      const file = allCases().find((c) => c.agreementId === agreement.id && c.stage !== 'closed');
      const claim = event === 'claim_closed' ? agreement.claim : agreement.owed;
      if (file && claim)
        closeCase(
          file.id,
          {
            result: claim.status === 'dismissed' ? 'dismissed' : 'settled',
            amountCents: claim.settleForCents ?? claim.amountCents,
            orders: []
          },
          agreement.log.at(-1)?.at
        );
    })
  ];
}
