import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { failingWith } from '@/world/levers';
import { orgActor, findOrg } from '@/world/orgs';
import { labEntry } from './race/labs';
import { PAGES, statusBook } from './status';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Hold } from '@/world/levers';
import type { Incident } from './status';

/** Until somebody lets go of it. */
const OPEN_END = 8.64e15;

/**
 * When somebody else holds up a part of a lab's product, its status page says so in the lab's own words, once it has any.
 * Without its machines, or the net in front of them, the product itself fails from that moment.
 */
export function startHeld(): Unsubscribe[] {
  const pageOf = (actorId: string): (typeof PAGES)[number] | undefined =>
    PAGES.find(({ labId }) => {
      const org = findOrg(labEntry(labId)?.xHandle ?? labId);
      return org && orgActor(org).id === actorId;
    });
  const put = (hold: Hold, text: string, at: Ms): void => {
    const page = pageOf(hold.on);
    if (!page || hold.rule) return;
    const id = `held:${hold.id}`;
    const failing = failingWith(hold);
    const [first, ...others] = page.components;
    const login = page.components.find((name) => /login/i.test(name));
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
            : failing > 0.9
              ? `${page.name} is unavailable`
              : failing
                ? `Elevated errors on ${first}`
                : `Trouble on the side of ${hold.byName}: ${hold.thing}`,
        impact: failing > 0.9 ? 'critical' : failing > 0.2 ? 'major' : 'minor',
        components: failing
          ? [first, ...others.slice(0, failing > 0.2 ? 2 : 0)]
          : [(hold.grip === 'sign_in' && login) || first],
        from: hold.from,
        to: OPEN_END,
        failing,
        updates: [{ at, stage: 'identified', text }]
      } satisfies Incident);
    });
  };
  const resolve = (hold: Hold, text: string, at: Ms): void =>
    statusBook.set((s) => {
      const known = s.caused.find((one) => one.id === `held:${hold.id}`);
      if (!known || known.to !== OPEN_END) return;
      known.to = Math.min(at, clock.now());
      known.updates.push({ at: known.to, stage: 'resolved', text });
    });
  return [
    bus.on('levers.answered', ({ hold, text, at }) => put(hold, text, at)),
    bus.on('levers.eased', ({ hold, at }) =>
      resolve(hold, `We no longer depend on ${hold.byName} for this. Everything works again.`, at)
    ),
    bus.on('levers.changed', ({ hold, on, at }) => {
      if (!on) resolve(hold, `${hold.byName} no longer holds this up. Everything works as before.`, at);
      else if (failingWith(hold))
        put(
          hold,
          `The cause is on the side of ${hold.byName}: ${hold.thing}. We are working on a way to serve everybody without it.`,
          at
        );
    })
  ];
}
