import { bus } from '@/kernel/bus';
import { contributeBrief } from '@/world/brief';
import { hostContent } from '@/world/published';
import { provide } from '@/kernel/services';
import { counter, onCourt, settleIfChanged, startFlow, submit, withdraw } from './flow';
import { startFollowUps } from './followup';
import { sharedHosting } from './houses';
import { startIntake } from './intake';
import { noticeNew, startPeople } from './people';
import { standing } from './papers';
import { startPowers } from './powers';
import { allCases, caseById, isOver, takedowns } from './state';
import type { Unsubscribe } from '@/contracts/common';
import type { TakedownsService } from '@/contracts/takedowns';

const service: TakedownsService = {
  cases: ({ platform, playerIs, open } = {}) =>
    allCases().filter(
      (c) =>
        (!platform || c.platform === platform) &&
        (!playerIs || c.playerIs === playerIs) &&
        (open === undefined || isOver(c.stage) !== open)
    ),
  case: caseById,
  evidence: (refOrUrl) =>
    takedowns
      .get()
      .evidence.filter(({ item }) => !refOrUrl || item.ref === refOrUrl || item.url === refOrUrl),
  notify: submit,
  counter,
  withdraw: (id, why) => {
    const item = caseById(id);
    if (!item || isOver(item.stage)) return false;
    void withdraw(id, why);
    return true;
  }
};

/** Whether the uploader changed or deleted something a notice waits for. */
export function followUp(): void {
  for (const item of allCases())
    if (item.playerIs === 'uploader' && ['letter', 'received', 'notified'].includes(item.stage))
      void settleIfChanged(item.id);
}

export function startTakedowns(): Unsubscribe[] {
  provide('takedowns', service);
  contributeBrief('takedowns', () =>
    allCases()
      .filter((c) => c.playerIs && c.playerIs !== 'host' && c.lumenId && !isOver(c.stage))
      .slice(0, 2)
      .map(
        (c) =>
          `Copyright dispute: ${c.claimant.name} against ${c.material.title} by ${c.uploader.name}. ${standing(c)}`
      )
  );
  return [
    hostContent(sharedHosting),
    ...startFlow(),
    ...startIntake(),
    ...startPeople(),
    ...startFollowUps(),
    ...startPowers(),
    // What was just published is compared once it is there; the slow tick finds the rest.
    ...(['x.posted', 'hub.repo', 'site.deployed'] as const).map((event) =>
      bus.on(event, () => void setTimeout(() => void noticeNew(), 4000))
    ),
    bus.on('case.changed', ({ case: file, event }) => void onCourt(file, event))
  ];
}
