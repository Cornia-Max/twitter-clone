import { brainAvailable, BrainError } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actors, converse, getActor } from '@/world/actors';
import { handleSmsTo, receiveSms, sendSms, sms, smsHandlerFor } from '@/world/comms';
import { grantPowers } from '@/world/powers';
import { officeKnown } from '@/world/offices';
import { playerName, simulatedPhoneNumber } from '@/world/player';
import { officePlace } from './journey/hosts';
import { nearest } from './places';
import { dateTime, localIso, parseLocal, timeOf } from './localtime';
import { homePlace } from './state';
import { agreeToVideo, arrange, cancel, onVisitsChanged, reschedule, visitOf, visits } from './visits';
import type { Power } from '@/world/powers';
import type { Actor } from '@/contracts/actors';
import type { GeoPlace, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place, PlaceKind } from '@/contracts/outside';
import type { Appointment } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'outside.text': { actorId: Id; messages: string[] };
    /** Somebody stands there and the player does not come. */
    'outside.waiting': { visitId: Id };
  }
}

const WHERE = [
  'office',
  'cafe',
  'restaurant',
  'venue',
  'hotel',
  'street',
  'bank',
  'notary',
  'government'
] as const;

const openWith = (actorId: Id): Appointment[] =>
  visits()
    .filter(({ status, withIds }) => status === 'open' && withIds.includes(actorId))
    .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));

/** Where they have met or were going to: "at the hall again" needs no kind of place. */
function sharedPlaces(actorId: Id): Place[] {
  const byName = new Map(
    visits()
      .filter(({ withIds, byVideo }) => withIds.includes(actorId) && !byVideo)
      .map(({ place }) => [place.name, place])
  );
  return [...byName.values()].slice(-3);
}

/** '2026-12-28T15:00 | cafe | what it is about'; a place both know can stand there by its name. */
export function parseInvitation(
  text = '',
  timezone = homePlace().timezone,
  shared: Place[] = []
): { at: Ms; kind: PlaceKind; about: string; place?: Place } | null {
  const [when = '', where = '', ...rest] = text.split('|').map((part) => part.trim());
  const at = parseLocal(when, timezone);
  const place = shared.find(({ name }) => where.toLowerCase().includes(name.toLowerCase()));
  const kind = place?.kind ?? WHERE.find((known) => where.toLowerCase().startsWith(known)) ?? 'cafe';
  const about = rest.join(' ').trim();
  return at !== null && about ? { at, kind, about, ...(place && { place }) } : null;
}

const inFuture = (at: Ms | null): true | string =>
  at === null
    ? 'the date has to be written as 2026-12-28T15:00'
    : at < clock.now() + 10 * MINUTE
      ? 'that time has already passed'
      : at > clock.now() + 120 * DAY
        ? 'too far away'
        : true;

/** Whoever lives elsewhere has to travel for a meeting. */
function townOf(actor: Actor, { city }: GeoPlace): string {
  if (!city) return '';
  return actor.location && !actor.location.toLowerCase().includes(city.toLowerCase())
    ? ` in ${city}, only if they are there anyway or would really travel from ${actor.location} for it`
    : ` in ${city}`;
}

/**
 * Whoever decides or prosecutes a case sees the player in the courtroom, on the day the court sets, and nowhere else.
 * Who signs for a sentence sees them when the office writes.
 */
export const byOrderOnly = (actorId: Id): boolean =>
  /^(prosecutor|duty)_/.test(actorId) || !!tryService('law')?.roleOf?.(actorId)?.startsWith('the judge');

/** Asks for a meeting in person. Used in conversations, by themselves, and at the end of a scene for "next time". */
export const invitePower = (actor: Actor, near: GeoPlace = homePlace()): Power => {
  const shared = sharedPlaces(actor.id);
  return {
    id: 'invite_to_meet',
    what: `${
      actor.kind === 'org'
        ? `give the player an appointment in person${near.city ? ` in ${near.city}` : ''}: an interview, a talk with whoever decides, a viewing. The calendars of the colleagues concerned are open to you, nobody else arranges it for you, and it is only real when this is done`
        : `arrange a meeting in person with the player${townOf(actor, near)}, when both really want it. Nothing is arranged without this: whoever says yes to a day, a time and a place, be it with a condition, uses it with the same answer`
    }. text: local date and time, kind of place and topic, separated by |, like "${localIso(clock.now() + 3 * DAY, near.timezone).slice(0, 11)}15:00 | cafe | going through the numbers". Places: ${WHERE.join(', ')}${shared.length ? `, or where they have been together: ${shared.map(({ name }) => name).join(', ')}` : ''}.`,
    allow: ({ text }) => {
      const plan = parseInvitation(text, near.timezone, shared);
      if (!plan) return 'date, place and topic have to be given as described';
      return openWith(actor.id).length > 1
        ? 'they already have appointments with the player'
        : inFuture(plan.at);
    },
    run: async ({ text }) => {
      const plan = parseInvitation(text, near.timezone, shared);
      if (!plan) return '';
      const theirs = actor.kind === 'org' && plan.kind === 'office';
      const place =
        plan.place ?? ((theirs && (await officePlace(actor.id))) || (await nearest(plan.kind, near)));
      // No address of theirs is known in this town: some building of the town, with their name on the door.
      if (theirs && !plan.place && place.id.startsWith('town:'))
        Object.assign(place, { id: `${place.id}:${actor.id}`, name: `${actor.name}, ${place.city} office` });
      arrange({
        kind: 'meeting',
        title: (plan.about.startsWith(actor.name) ? plan.about : `${actor.name}: ${plan.about}`).slice(0, 90),
        place,
        at: plan.at,
        withIds: [actor.id],
        situation: `${actor.name} and ${playerName()} agreed to meet. Topic: ${plan.about}`
      });
      return `${actor.name} arranged to meet ${playerName()} at ${place.name} on ${dateTime(plan.at, place.timezone)}: ${plan.about}.`;
    }
  };
};

/** Where they would see the player: a company at its head office, a person in the player's town. */
const doorOf = (actor: Actor): GeoPlace =>
  (actor.kind === 'org' && officeKnown(actor.id)?.place) || homePlace();

function powersOver(actor: Actor): Power[] {
  const [visit] = openWith(actor.id);
  const invitation: Power[] =
    actor.kind === 'service' || actor.relation.blockedPlayer || byOrderOnly(actor.id)
      ? []
      : // Nobody proposes that to a stranger out of the blue; asked for a coffee, they can say yes.
        [
          {
            ...invitePower(actor, doorOf(actor)),
            ...(actor.relation.familiarity < 4 && { when: 'talk' as const })
          }
        ];
  if (!visit) return invitation;
  const zone = homePlace().timezone;
  const about = `"${visit.title}" (${visit.at !== undefined ? localIso(visit.at, zone) : 'no fixed time'}, ${visit.byVideo ? 'by video' : visit.place.name})`;
  return [
    {
      id: 'move_appointment',
      what: `move the appointment ${about} to another time, if that suits them. text: the new local date and time like 2026-12-28T15:00.`,
      allow: ({ text = '' }) => inFuture(parseLocal(text, zone)),
      run: ({ text = '' }) => {
        const at = parseLocal(text, zone);
        if (at === null) return '';
        reschedule(visit.id, at);
        return `${actor.name} moved "${visit.title}" to ${dateTime(at, zone)}.`;
      }
    },
    {
      id: 'call_off_appointment',
      what: `call off the appointment ${about}. text: the reason, one sentence.`,
      run: ({ text = '' }) => {
        cancel(visit.id, text || `${actor.name} called it off.`);
        return `${actor.name} called off "${visit.title}"${text ? `: ${text}` : '.'}`;
      }
    },
    ...(visit.byVideo || visit.kind.startsWith('datacenter')
      ? []
      : [
          {
            id: 'agree_to_video',
            what: `agree that the player joins ${about} by video instead of coming. Only if this can really be done remotely and they do not mind.`,
            run: () => {
              agreeToVideo(visit.id);
              return `${actor.name} agreed to do "${visit.title}" by video.`;
            }
          } satisfies Power
        ]),
    ...invitation
  ];
}

/* ------------------------------------------------------- texts ---------------------------------------------------- */

/** The number the player writes to. People get one from the reserved range the first time it is needed. */
export function numberOf(actorId: Id): string | null {
  const actor = getActor(actorId);
  if (!actor || actor.kind === 'org' || actor.kind === 'service') return null;
  if (actor.handles.phone) return actor.handles.phone;
  const phone = simulatedPhoneNumber(actor.id);
  actors.set((s) => void (s.byId[actorId].handles.phone = phone));
  return phone;
}

const taken = new Map<string, Unsubscribe>();

/** While an appointment is open, texts to the people involved are answered by them, knowing what it is about. */
function claimNumbers(): void {
  for (const visit of visits())
    if (visit.status === 'open')
      for (const id of visit.withIds) {
        const phone = numberOf(id);
        if (phone && !taken.has(phone) && !smsHandlerFor(phone))
          taken.set(
            phone,
            handleSmsTo(phone, (message) => void answer(id, phone, message.id))
          );
      }
}

/** The Messages app hands texts on too; each is answered once. */
const answered = new Set<Id>();

export function textAbout(visitId: Id, actorId: Id, body: string): boolean {
  const phone = numberOf(actorId);
  const actor = getActor(actorId);
  if (!phone || !actor || !visitOf(visitId) || !body.trim()) return false;
  claimNumbers();
  const message = sendSms(phone, body.trim(), actor.name);
  // Where another module took over texts to this number, it answers.
  if (taken.has(phone)) void answer(actorId, phone, message.id);
  return true;
}

const situationOf = (actorId: Id): string =>
  openWith(actorId)
    .slice(0, 2)
    .map(
      (visit) =>
        `They have an appointment with ${playerName()}: "${visit.title}"${visit.at !== undefined ? `, ${dateTime(visit.at, visit.place.timezone)}` : ''}, ${visit.byVideo ? 'by video' : `at ${visit.place.name}`}. ${visit.situation}`
    )
    .join('\n');

async function answer(actorId: Id, phone: string, messageId: Id): Promise<void> {
  if (answered.has(messageId)) return;
  answered.add(messageId);
  const actor = getActor(actorId);
  if (!actor || !brainAvailable('react')) return;
  try {
    const result = await converse({
      actorId,
      channel: 'sms',
      situation: situationOf(actorId),
      transcript: sms
        .get()
        .messages.filter(({ thread }) => thread === phone)
        .slice(-14)
        .map(({ direction, body, at }) => ({
          from: direction === 'out' ? 'player' : 'actor',
          text: body,
          at
        }))
    });
    if (result.messages.length)
      schedule('outside.text', { actorId, messages: result.messages }, { in: result.delayMs });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  }
}

export function startContact(): Unsubscribe[] {
  claimNumbers();
  return [
    grantPowers('outside', powersOver),
    onVisitsChanged(() => {
      claimNumbers();
      const now = clock.now();
      for (const { id, status, at = 0, withIds } of visits())
        if (status === 'open' && withIds.length && at + 9 * MINUTE > now)
          schedule('outside.waiting', { visitId: id }, { at: at + 9 * MINUTE, key: `outside:wait:${id}` });
    }),
    onTask('outside.text', ({ actorId, messages }, task) => {
      const actor = getActor(actorId);
      const phone = numberOf(actorId);
      if (actor && phone)
        messages.forEach((body, i) =>
          receiveSms({ thread: phone, threadName: actor.name, body, actorId, at: task.at + i * 1000 })
        );
    }),
    onTask('outside.waiting', async ({ visitId }, task) => {
      const visit = visitOf(visitId);
      const actorId = visit?.withIds.find((id) => numberOf(id));
      if (!visit || visit.status !== 'open' || visit.at === undefined || !actorId) return;
      // After an absence nobody is standing there any more: the missed appointment says it all.
      if (clock.now() - task.at > 30 * MINUTE || !brainAvailable('react')) return;
      try {
        const { messages } = await converse({
          actorId,
          channel: 'sms',
          situation: `${situationOf(actorId)}\nIt is ${timeOf(clock.now(), visit.place.timezone)}, it should have begun at ${timeOf(visit.at, visit.place.timezone)}, and ${playerName()} is not there and has not said anything. Whether the player still comes is open. They may text now, or just wait and be annoyed. memory holds only what has happened by now, not how long they are going to wait.`,
          transcript: [
            { from: 'other', name: 'Fact', text: `${playerName()} has not turned up yet.`, at: clock.now() }
          ]
        });
        if (messages.length)
          schedule('outside.text', { actorId, messages: messages.slice(0, 2) }, { in: 4000 });
      } catch (error) {
        if (!(error instanceof BrainError)) throw error;
      }
    }),
    () => {
      for (const release of taken.values()) release();
      taken.clear();
    }
  ];
}
