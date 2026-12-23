import { tryService } from '@/kernel/services';
import type { Id } from '@/contracts/common';

/**
 * Whether this conversation is about a claim between the two: a lawsuit, or a copyright notice. Then a party answers,
 * and nobody serves a customer. An office for complaints has no customers at all.
 */
export function inDispute(actorId: Id, said: string): boolean {
  const names = (...marks: (string | undefined)[]): boolean =>
    marks.some((mark) => !!mark && said.includes(mark));
  return (
    !!tryService('law')?.hearsComplaints?.(actorId) ||
    !!tryService('law')
      ?.cases()
      .some(
        ({ stage, plaintiff, defendant, title, docket }) =>
          stage !== 'closed' &&
          [plaintiff.actorId, defendant.actorId].includes(actorId) &&
          names(title, docket)
      ) ||
    !!tryService('takedowns')
      ?.cases({ open: true })
      .some(
        ({ claimant, uploader, material, number }) =>
          [claimant.actorId, uploader.actorId].includes(actorId) &&
          names(number, material.url, material.title, material.title.split('/').at(-1))
      )
  );
}
