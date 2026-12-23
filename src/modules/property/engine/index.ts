import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { grantPowers } from '@/world/powers';
import { getAgreement } from '@/world/agreements';
import { HOSTS, rulesAt } from './country';
import { floorPlan } from './design';
import { askGrid, acceptGrid, gridContractChanged, plannerPowers, setFlexible } from './grid';
import { acceptBuyer, buyerPowers, holdingContractChanged, leave, payDue, payOwed, sell } from './holding';
import { look, settleMarket } from './market';
import { closingCosts } from './money';
import {
  askBids,
  builderPowers,
  choose,
  decideChange,
  defaultPlan,
  design,
  filePermit,
  handover,
  hazardHits,
  payProjects,
  permitFeeCents,
  projectContractChanged,
  robbed,
  savePlan,
  stopWorks
} from './project';
import {
  askBank,
  brokerPowers,
  checkPrices,
  close,
  contractChanged,
  drop,
  offer,
  officerPowers,
  order,
  visit,
  visited,
  wantContract,
  write
} from './pursuit';
import { book, editHolding, no, ok, projectById, property } from './state';
import { followStreet, hearingOutcomes, neighbourPowers, planTown, townPowers } from './town';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { PropertyService } from '@/contracts/property';

const service: PropertyService = {
  use: (select) => property.use(select),
  book,
  look,
  portalAt: (countryCode) => {
    const [portal] = rulesAt({ countryCode }).portals;
    return { portal, host: HOSTS[portal] };
  },
  write,
  offer,
  visit,
  checkPrices,
  order,
  closingCosts,
  askBank,
  wantContract,
  close,
  walkAway: (pursuitId) => drop(pursuitId, 'You ended the talks'),
  askGrid,
  acceptGrid,
  setFlexible,
  defaultPlan,
  design,
  floorPlan: ({ listing }, plan, design) => floorPlan(listing, plan, design),
  savePlan,
  askBids,
  choose,
  permitFeeCents,
  filePermit,
  robbed,
  attendHearing: (projectId) => {
    const visitId = projectById(projectId)?.permit?.visitId;
    return tryService('outside')
      ?.visits()
      .some(({ id, status }) => id === visitId && status !== 'cancelled')
      ? ok
      : no('No hearing is planned.');
  },
  decideChange,
  handover: (projectId) => {
    const done = handover(projectId);
    const project = projectById(projectId);
    if (done.ok && project) planTown(project.holdingId, clock.now());
    return done;
  },
  sell,
  acceptBuyer,
  leave,
  setPayment: (holdingId, source) => editHolding(holdingId, (h) => void (h.payWith = source)),
  payOwed
};
provide('property', service);

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Rents, instalments and loans also fall due while the player is away. */
    'property.pay': Record<string, never>;
  }
}
const planPayments = (at: Ms): void =>
  void schedule('property.pay', {}, { at: at + 3 * DAY, key: 'property:pay' });
onTask('property.pay', (_, { at }) => {
  payDue(at);
  payProjects(at);
  planPayments(at);
});

export function settle(at: Ms): void {
  payDue(at);
  payProjects(at);
  settleMarket(at);
}

export function startProperty(): Unsubscribe[] {
  planPayments(clock.now());
  return [
    grantPowers('property', (actor) => [
      ...brokerPowers(actor),
      ...officerPowers(actor),
      ...plannerPowers(actor),
      ...builderPowers(actor),
      ...buyerPowers(actor),
      ...neighbourPowers(actor),
      ...townPowers(actor, stopWorks)
    ]),
    bus.on('agreement.changed', ({ agreement, event }) => {
      if (agreement.owner !== 'property') return;
      const at = (event === 'signed' ? getAgreement(agreement.id)?.signedAt : undefined) ?? clock.now();
      const pursuit = Object.values(property.get().pursuits).find(
        ({ agreementId }) => agreementId === agreement.id
      );
      if (pursuit) contractChanged(pursuit, event, at);
      holdingContractChanged(agreement.id, event, at);
      gridContractChanged(agreement.id, event, at);
      projectContractChanged(agreement.id, event, at);
    }),
    bus.on('visit.ended', ({ visit: { kind, ref, status } }) => {
      if (kind === 'property.viewing' && status !== 'missed') visited(ref);
    }),
    bus.on('hazard.started', hazardHits),
    followStreet(),
    ...(tryService('outside') ? [tryService('outside')!.outcomes('property.hearing', hearingOutcomes)] : [])
  ];
}

export { HOSTS } from './country';
