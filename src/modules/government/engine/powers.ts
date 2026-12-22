import { clock, DAY, HOUR } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { isScheduled, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { officeOf } from '@/world/governments';
import { LIMITS } from '@/world/governments/voice';
import { getPlayer, playerName } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { GAP } from './look';
import { government } from './state';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

/** What takes the place of the generic ones: whoever governs does it through an office, and in public. */
const INSTEAD = ['own_idea', 'tip_off_press', 'warn_others', 'join_forces', 'own_project'];

function powersOfOffice(actor: Actor): Power[] {
  const office = officeOf(actor);
  if (!office) return [];
  const list: Power[] = [];
  const busy =
    isScheduled('government.order') || government.get().acts.some(({ at }) => clock.now() - at < GAP);
  if (office.kind !== 'office' && !busy)
    list.push({
      id: 'order_from_office',
      when: 'talk',
      weight: 0.5,
      rulesOut: INSTEAD,
      what: `really set something in motion that the ${office.role} of ${office.of} decides about: an order, a bill, a call for tenders, a hearing, an inquiry, a rule for exports, a tariff, a visa decision. The paper is out within a day or two. Rare: only when they are really set on it, out of interest, pride or anger. text: what exactly, whom it concerns and why, one or two sentences.`,
      allow: ({ text }) => ((text?.trim().length ?? 0) > 15 ? true : 'say what exactly'),
      run: ({ text = '' }, moment) => {
        const at = moment?.at ?? clock.now();
        schedule(
          'government.look',
          { by: office.handle, order: text.trim().slice(0, 600) },
          { at: at + chaos.float(3, 30) * HOUR, key: 'government.order' }
        );
        return `${office.name} told the staff to prepare: ${text.trim().slice(0, 300)}`;
      }
    });
  list.push({
    id: 'say_on_x',
    when: 'talk',
    public: true,
    announces: true,
    weight: 0.45,
    rulesOut: INSTEAD,
    what: `post about ${playerName()} or what was said here on X, for everybody to read: to boast, to praise, to mock, to threaten with something their office can do. Not often. text: the post, under 270 characters, in their own manner, true to what was really said.`,
    allow: ({ text }) => ((text?.trim().length ?? 0) > 5 ? true : 'write the post'),
    run: ({ text = '' }, moment) => {
      const post = tryService('social')?.postAs({
        actorId: actor.id,
        text: text.trim().slice(0, 280),
        at: moment?.at,
        importance: 0.4
      });
      return post ? `${office.name} wrote on X: "${text.trim().slice(0, 260)}"` : '';
    }
  });
  const invited = tryService('outside')
    ?.visits()
    .some((v) => v.kind === 'government.visit' && (v.status === 'open' || v.status === 'here'));
  if (office.kind !== 'office' && tryService('outside') && !invited)
    list.push({
      id: 'invite_over',
      when: 'talk',
      weight: 0.4,
      what: `invite ${playerName()} to come and talk in person, or by video when they are far away. Only when there is something to gain. text: what it is about. amount: in how many days, 1 to 21.`,
      allow: ({ text }) => ((text?.trim().length ?? 0) > 5 ? true : 'say what it is about'),
      run: async ({ text = '', amount = 5 }, moment) => {
        const outside = tryService('outside');
        const home = getPlayer()?.home;
        if (!outside || !home) return '';
        const place = await outside.nearest('government');
        const day = new Date((moment?.at ?? clock.now()) + clamp(amount, 1, 21) * DAY);
        day.setUTCHours(16, 0, 0, 0);
        outside.arrange({
          kind: 'government.visit',
          title: `${office.name}, ${office.role}`,
          place:
            home.countryCode === office.country ? place : { ...place, name: `${place.name} (video room)` },
          at: day.getTime(),
          until: day.getTime() + 2 * HOUR,
          withIds: [actor.id],
          byVideo: true,
          note: `${office.name} wants to talk: ${text.trim().slice(0, 200)}`,
          situation: `${office.name} has invited ${playerName()}: ${text.trim().slice(0, 400)} Security checks everybody at the door, an aide leads in, there are fifteen minutes, then the next appointment waits. ${LIMITS}`
        });
        return `${office.name} invited ${playerName()} to talk on ${day.toDateString()}: ${text.trim().slice(0, 200)}`;
      }
    });
  return list;
}

export const startGovernmentPowers = (): Unsubscribe =>
  grantPowers('government', powersOfOffice, { always: true });
