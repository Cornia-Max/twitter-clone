import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { orgActor, findOrg } from '@/world/orgs';
import { labEntry } from './race/labs';
import { PAGES, statusBook } from './status';
import type { Unsubscribe } from '@/contracts/common';
import type { Incident } from './status';

/** Until somebody lets go of it. */
const OPEN_END = 8.64e15;

/**
 * When somebody else holds up a part of a lab's product, its status page says so in the lab's own words, once it has any.
 * The product itself does not fail because of it.
 */
export function startHeld(): Unsubscribe[] {
  const pageOf = (actorId: string): (typeof PAGES)[number] | undefined =>
    PAGES.find(({ labId }) => {
      const org = findOrg(labEntry(labId)?.xHandle ?? labId);
      return org && orgActor(org).id === actorId;
    });
  return [
    bus.on('levers.answered', ({ hold, text, at }) => {
      const page = pageOf(hold.on);
      if (!page || hold.rule) return;
      const id = `held:${hold.id}`;
      statusBook.set((s) => {
        const known = s.caused.find((one) => one.id === id);
        if (known) return void known.updates.push({ at, stage: 'identified', text });
        s.caused.push({
          id,
          page: page.host,
          labId: page.labId,
          title:
            hold.grip === 'sign_in'
              ? 'Sign-ups with Google are not available'
              : `Trouble on the side of ${hold.byName}: ${hold.thing}`,
          impact: 'minor',
          components: [
            page.components.find((name) => hold.grip === 'sign_in' && /login/i.test(name)) ??
              page.components[0]
          ],
          from: hold.from,
          to: OPEN_END,
          failing: 0,
          updates: [{ at, stage: 'identified', text }]
        } satisfies Incident);
      });
    }),
    bus.on('levers.changed', ({ hold, on, at }) => {
      if (on) return;
      statusBook.set((s) => {
        const known = s.caused.find((one) => one.id === `held:${hold.id}`);
        if (!known) return;
        known.to = Math.min(at, clock.now());
        known.updates.push({
          at: known.to,
          stage: 'resolved',
          text: `${hold.byName} no longer holds this up. Everything works as before.`
        });
      });
    })
  ];
}
