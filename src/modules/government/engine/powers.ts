import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { isScheduled, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { findActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { officeOf } from '@/world/governments';
import { atThere, isoThere, seatOf } from '@/world/governments/seats';
import { LIMITS } from '@/world/governments/voice';
import { getPlayer, playerName } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { GAP } from './look';
import { government } from './state';
import type { Actor } from '@/contracts/actors';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Official } from '@/world/governments';
import type { Power } from '@/world/powers';

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The date stands: in the calendar, on the list at the gate, and in front of an aide who counts the minutes. */
export async function receive(
  office: Official,
  input: { startsAt: Ms; about: string; exact?: boolean; byVoice?: string; byVideo?: boolean }
): Promise<void> {
  const outside = tryService('outside');
  if (!outside) return;
  await tryService('social')?.lookup(office.handle);
  const actor = office.handle ? findActor('x', office.handle) : undefined;
  if (!actor) return;
  const place = seatOf(office.country) ?? (await outside.nearest('government'));
  // On a day only: late in the morning there, when such people see visitors.
  const at = input.exact
    ? input.startsAt
    : (atThere(`${isoThere(input.startsAt, place.timezone).slice(0, 10)}T11:00`, place.timezone) ??
      input.startsAt);
  const about = input.about.trim().slice(0, 400);
  // Somebody has to fly in for it, or it was agreed to talk on a screen.
  const byVideo = input.byVideo ?? getPlayer()?.home.countryCode !== office.country;
  outside.arrange({
    kind: 'government.visit',
    title: `${office.name}, ${office.role}`,
    place,
    at,
    until: at + 90 * MINUTE,
    withIds: [actor.id],
    byVideo,
    note: `${office.name} expects you${input.byVoice ? `, arranged by ${input.byVoice}` : ''}: ${about.slice(0, 200).replace(/[.\s]+$/, '')}. ${byVideo ? 'Join by video when it is time.' : `Come to ${place.name}, ${place.city}, with your passport. If you cannot come, write and ask for a video call.`} Everything said there is simulated.`,
    situation: `${office.name}, ${office.role} of ${office.of}, ${byVideo ? `talks to ${playerName()} by video from ${place.name}, ${place.city}. It is about: ${about}. An aide opens the call, checks the sound, says how long there is and brings ${office.name} in.` : `receives ${playerName()} at ${place.name}, ${place.city}. It is about: ${about}. It goes in this order, and each takes a moment: the gate in the fence with armed guards who look for the name on a list and at a passport; a scanner, the phone goes into a tray; a waiting room with an aide who is short of time; then the office.`} There are fifteen minutes, then the next appointment waits, and the aide says so. ${office.name} decides alone and in the room, is told of papers only by the aide and never asks for anything in writing; wants something out of it and says what; answers a fair trade with a deal or a flat no; whatever is promised here is done afterwards with an order, a post or not at all. ${LIMITS}`
  });
}

/** What takes the place of the generic ones: whoever governs does it through an office, and in public. */
const INSTEAD = ['invite_to_meet', 'own_idea', 'tip_off_press', 'warn_others', 'join_forces', 'own_project'];

function powersOfOffice(actor: Actor): Power[] {
  const office = officeOf(actor);
  if (!office) return [];
  const list: Power[] = [];
  // What they have just done themselves is enough for now; what another country did does not keep them from anything.
  const busy =
    isScheduled('government.order') ||
    government
      .get()
      .acts.some(
        ({ at, country, concerns }) =>
          clock.now() - at < GAP && (country === office.country || concerns !== 'other')
      );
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
    what: `post about ${playerName()} or what was said here on X, for everybody to read: to boast, to praise, to mock, to threaten with something their office can do. Not often. text: the post, under 260 characters, in their own manner, true to what was really said, in other words than in this talk.`,
    allow: ({ text }) => ((text?.trim().length ?? 0) > 5 ? true : 'write the post'),
    run: ({ text = '' }, moment) => {
      const post = tryService('social')?.postAs({
        actorId: actor.id,
        text: text.trim().slice(0, 280),
        at: moment?.at,
        importance: 0.15
      });
      return post ? `${office.name} wrote on X: "${text.trim().slice(0, 260)}"` : '';
    }
  });
  const outside = tryService('outside');
  const known = outside
    ?.visits()
    .some((v) => v.withIds.includes(actor.id) && (v.status === 'open' || v.status === 'here'));
  // Once there is an appointment, moving it and calling it off are what one can do with it.
  if (office.kind !== 'office' && outside && !known) {
    const house = seatOf(office.country);
    const zone = house?.timezone ?? getPlayer()?.home.timezone ?? 'UTC';
    list.push({
      id: 'invite_over',
      when: 'talk',
      weight: 0.4,
      rulesOut: ['invite_to_meet'],
      what: `receive ${playerName()} at ${house ? `${house.name}, ${house.city}` : `your office in ${office.of}`}, in person, or by video when they cannot come. Only when there is something in it for you. Whoever names a day or an hour, or agrees to one that ${playerName()} named, must use this in the same answer, with exactly that day and hour: otherwise nobody at the door knows. text: "YYYY-MM-DDTHH:MM | in person | what it is about" (or "by video"), the clock there (now ${isoThere(clock.now(), zone)}, ${WEEKDAY[new Date(`${isoThere(clock.now(), zone)}Z`).getUTCDay()]}), within 30 days, between 08:00 and 20:00.`,
      allow: ({ text = '' }) => {
        const at = atThere(text, zone);
        if (at === null) return 'write the day and hour as "YYYY-MM-DDTHH:MM | in person | what it is about"';
        const wait = at - clock.now();
        if (wait < 20 * MINUTE) return 'that moment is over or too close';
        return wait < 45 * DAY ? true : 'nobody plans that far ahead';
      },
      run: async ({ text = '' }) => {
        const at = atThere(text, zone);
        if (at === null) return '';
        const [, how = '', ...rest] = text.split('|').map((part) => part.trim());
        const about = rest.join(', ') || how || 'what was written here';
        const byVideo = /video|screen|call/i.test(how);
        await receive(office, { startsAt: at, about, exact: true, byVideo });
        return `${office.name} and ${playerName()} agreed to meet on ${inHomeTime(at, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${byVideo ? ' by video' : house ? ` at ${house.name}` : ''}, about: ${about.slice(0, 200)}`;
      }
    });
  }
  return list;
}

export const startGovernmentPowers = (): Unsubscribe =>
  grantPowers('government', powersOfOffice, { always: true });
