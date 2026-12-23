import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { act, actors, addStrike, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { record } from '@/world/journal';
import { charge, usd } from '@/world/money';
import { listPaymentSources } from '@/ui/payment-sources';
import { heard, inTalks } from '@/world/partners';
import { byTheirName, playerName } from '@/world/player';
import { powersOf } from '@/world/powers';
import { MARK } from '@/world/fans/mark';
import { actorOfPerson, keepPerson, personCard, playerSeen, strangerFrom } from './cast';
import { atTheDoor, letWaitingIn } from './arrivals';
import { invitePower, byOrderOnly, numberOf } from './contact';
import { directionOf } from './direction';
import { metresBetween } from './geo';
import { atTheRacks, hallAt, hallDeeds } from './halls';
import { hoursText } from './hours';
import { KIND_LABEL } from './kinds';
import { dateTime, timeOf } from './localtime';
import { block, offersText, openingSchema, STAGE_MANAGER, turnSchema } from './scene-prompt';
import { calledOf, line, open, play, presentIds, silenceAfter, spoken, transcript } from './scene-reducer';
import { banOf, currentSpot, homePlace, looks, outside, pastAt, sameArea } from './state';
import { atTheBranch, branchDeeds } from './branch';
import { borderDeeds } from './journey/border';
import { atTheDesk } from './journey/hosts';
import { currentTrip, ride } from './trips';
import { begin, conclude, outcomesOf, readiness, visitAt, visitOf } from './visits';
import { skyFrom, skyWord, weatherAt } from './weather';
import type { AbilityArgs, TranscriptLine } from '@/contracts/actors';
import type {} from '@/contracts/crime';
import type {} from '@/contracts/emergency';
import type {} from '@/contracts/household';
import type { PaySource } from '@/contracts/money';
import type { Place, PlaceKind, Visit } from '@/contracts/outside';
import type { Look, Room } from '../stage/types';
import type { Offer } from './scene-prompt';
import type { Appointment, Encounter, Scene, ScenePerson } from './types';

export const currentScene = (): Scene | null => outside.get().scene;
const setScene = (scene: Scene | null): void => outside.set((s) => void (s.scene = scene));

const LOCKED = new Set(['Prison', 'Police cell']);

/** What a room looks like follows from the place; an empty plot has no hall on it. */
export const roomSeed = ({ id, category = '' }: Place): string =>
  category === 'Industrial plot' ? `plot:${id}` : LOCKED.has(category) ? `cell:${id}` : id;

export async function loadRoom(place: Place): Promise<Room> {
  const { roomOf } = await import('../stage/rooms');
  return roomOf(place.kind, roomSeed(place));
}

/** Why nobody answers, as somebody would say it who has never heard of a server. */
const say = (error: unknown): string =>
  !(error instanceof BrainError)
    ? 'Something went wrong. Try again.'
    : error.problem === 'network'
      ? 'Everybody has stopped in the middle of a sentence: the connection is gone. Nothing is lost. Go on as soon as it is back.'
      : error.message;

/* ------------------------------------------------------ going in --------------------------------------------------- */

export type Door = { open: true; visitId?: string } | { open: false; why: string };

/** Can the player walk through this door right now? */
export function doorOf(place: Place, now = clock.now()): Door {
  const held = tryService('justice')?.held();
  if (held && !held.visit) return { open: false, why: held.why };
  const ban = banOf(place.id, now);
  if (ban)
    return {
      open: false,
      why: `You are not welcome here${ban.until ? ` until ${dateTime(ban.until, place.timezone)}` : ''}. ${ban.reason}`
    };
  const visit = visitAt(place, now);
  if (visit) return { open: true, visitId: visit.id };
  const hours = hoursText(place, now);
  if (!hours.open) return { open: false, why: `Closed. ${hours.detail ?? ''}`.trim() };
  if ((place.kind === 'datacenter' && !hallAt(place)) || place.category === 'Preschool')
    return { open: false, why: 'Only for people with an appointment.' };
  return { open: true };
}

function blank(place: Place, situation: string, extra: Partial<Scene>): Scene {
  const now = clock.now();
  return {
    id: newId('scene'),
    place,
    startedAt: now,
    status: 'opening',
    thinking: true,
    setting: '',
    situation,
    people: [],
    lines: [],
    suggestions: [],
    activeAt: now,
    silences: 0,
    turns: 0,
    conduct: 'fine',
    ...extra
  };
}

/** Keeps an appointment, in person or by video. */
export function enterVisit(visitId: string): string | null {
  const visit = visitOf(visitId);
  if (!visit) return 'This appointment does not exist any more.';
  const { scene } = outside.get();
  if (scene && scene.status !== 'over')
    return scene.visitId === visitId ? null : 'You are in the middle of something.';
  const ready = readiness(visit);
  const came = ready.state === 'ready' && visit.status === 'open' && atTheDoor(visit);
  if (came) {
    begin(visitId);
    setScene(blank(visit.place, visit.situation, { visitId, ...came }));
    letWaitingIn(true);
    return null;
  }
  if (ready.state === 'over') return 'This appointment is over.';
  if (ready.state === 'away') return 'You have to be there for that.';
  if (ready.state === 'early')
    return `Nobody is there yet. Come back at ${timeOf(ready.from, visit.place.timezone)}.`;
  const people = expectedAt(visit);
  const now = clock.now();
  const minutes = visit.at === undefined ? 0 : Math.round((now - visit.at) / MINUTE);
  const situation = [
    visit.situation,
    minutes > 3 &&
      `It should have begun at ${timeOf(visit.at!, visit.place.timezone)}: ${playerName()} is ${minutes} minutes late.`,
    minutes < -10 && `${playerName()} is ${-minutes} minutes early.`,
    visit.byVideo &&
      'It is a video call: everybody sits in front of their own camera, nobody can touch or hand over anything.'
  ]
    .filter(Boolean)
    .join('\n');
  begin(visitId);
  goInside(visit.byVideo ? undefined : visit.place);
  setScene(blank(visit.place, situation, { visitId, people, byVideo: visit.byVideo }));
  void openScene();
  return null;
}

/** Turns to whoever is there, for a reason that needs no appointment and is in nobody's calendar. */
export function startVisit(input: Omit<Visit, 'id' | 'status'>): string | null {
  const { scene } = outside.get();
  if (scene && scene.status !== 'over') return 'You are in the middle of something.';
  if (currentTrip()) return 'You are on your way somewhere.';
  const visit: Appointment = { ...input, id: newId('visit'), status: 'here' };
  outside.set((s) => void (s.visits[visit.id] = visit));
  if (!tryService('justice')?.held()) goInside(visit.place);
  setScene(blank(visit.place, visit.situation, { visitId: visit.id, people: expectedAt(visit) }));
  void openScene();
  return null;
}

function expectedAt(visit: Visit): ScenePerson[] {
  return visit.withIds.flatMap((actorId, i): ScenePerson[] => {
    const actor = getActor(actorId);
    if (!actor) return [];
    // Somebody comes for an organisation: the mind stays the organisation's.
    return [
      {
        id: `p${i + 1}`,
        actorId,
        name: actor.name,
        role: actor.occupation ?? actor.headline ?? 'expected here',
        look: { seed: actorId, outfit: 'smart', presents: 'neutral', age: 'middle' },
        spotId: '',
        gesture: 'none',
        agenda: '',
        present: true,
        known: actor.kind !== 'org'
      }
    ];
  });
}

/** Walks in somewhere, without being expected. */
export function enterPlace(place: Place): string | null {
  const { scene } = outside.get();
  if (scene && scene.status !== 'over') return 'You are in the middle of something.';
  if (currentTrip()) return 'You are on your way somewhere.';
  if (metresBetween(currentSpot(), place) > 80) return 'You have to be there.';
  const door = doorOf(place);
  if (!door.open) return door.why;
  if (door.visitId) return enterVisit(door.visitId);
  const counter = tryService('justice')?.counter?.(place);
  if (counter) return startVisit(counter);
  goInside(place);
  setScene(
    blank(place, atTheRacks(place) || atTheBranch(place) || atTheDesk(place), {
      passing: place.kind === 'street'
    })
  );
  void openScene();
  return null;
}

/** Looks for company where one happens to be: on the pavement, in a train, at a gate. */
export function lookAround(place: Place, situation: string, stopped?: Look): string | null {
  const { scene } = outside.get();
  if (scene && scene.status !== 'over') return 'You are in the middle of something.';
  const held = tryService('justice')?.held();
  if (held) return held.why;
  setScene(blank(place, situation, { passing: true, stopped }));
  void openScene();
  return null;
}

export function answerEncounter(encounter: Encounter): string | null {
  outside.set((s) => void (s.encounter = null));
  return lookAround(
    encounter.place,
    `This is just happening: ${encounter.what} The player has stopped and turns to it.`
  );
}

function goInside(place?: Place): void {
  if (!place) return;
  outside.set((s) => {
    s.place = place;
    s.since = clock.now();
    s.indoors = place.kind !== 'street';
    s.spot = { lat: place.lat, lon: place.lon, heading: s.spot?.heading ?? 0 };
  });
}

/* -------------------------------------------------- the first moment ------------------------------------------------ */

/** What the player ordered and kept: a book lies on the desk, and whoever visits sees it. */
function belongings(): string {
  const things = tryService('household')?.things(6) ?? [];
  return things.length
    ? `Things the player bought or was sent lately stand or lie around here: ${things.join('; ')}.`
    : '';
}

async function placeText(scene: Scene): Promise<string> {
  const { place } = scene;
  const now = clock.now();
  const [weather, room] = await Promise.all([weatherAt(place), loadRoom(place)]);
  const sky = skyFrom(weather, now, place);
  const before = pastAt(place.id).slice(0, 3);
  const hours = hoursText(place, now);
  return [
    `${[...new Set([place.name, ...(place.address ?? '').split(', '), place.city])].filter(Boolean).join(', ')}: ${place.category ?? KIND_LABEL[place.kind]}.`,
    `Local time: ${dateTime(now, place.timezone)}. Outside: ${skyWord(sky.code)}${sky.tempC !== undefined ? `, ${Math.round(sky.tempC)} °C` : ''}, ${sky.altitude > 0 ? 'daylight' : sky.altitude > -6 ? 'dusk' : 'dark'}.`,
    !scene.visitId && hours.detail && `${hours.label}. ${hours.detail}.`,
    !scene.byVideo && `The room: ${room.description}`,
    ...(tryService('crime')?.look(place) ?? []),
    place.kind === 'home' && !scene.byVideo && belongings(),
    ...before.map(
      (past) =>
        `The player was here on ${dateTime(past.at, place.timezone)}: ${past.summary}${past.cast?.length ? ` Met then: ${past.cast.map(({ name, role }) => `${name}, ${role}`).join('; ')}.` : ''}`
    ),
    before.some(({ cast }) => cast?.length) &&
      'Whoever works here is here again, under the same name, unless their shift is over.'
  ]
    .filter(Boolean)
    .join('\n');
}

/** Somebody met here before looks as they did, and is who they are to the player by now. */
function recognise(person: ScenePerson, place: Place): void {
  if (person.actorId) return;
  const before = pastAt(place.id)
    .flatMap(({ cast }) => cast ?? [])
    .find(({ name }) => name === person.name);
  if (before) Object.assign(person, before, { role: person.role });
}

const spotText = (room: Room): string =>
  room.spots.map(({ id, label, role }) => `${id}: ${label}${role ? ` (${role})` : ''}`).join('\n');

/**
 * What the world at large knows is in the brief; three headlines are enough for small talk. Whoever is met by chance
 * has heard of the weather, the news and the power cut, and nothing of what the player does.
 */
const brief = (scene: Scene): string =>
  worldBrief({
    news: 3,
    // In a courtroom and at a counter everybody has their own order to follow, and little time for the rest.
    ...((directionOf(scene) ||
      (!scene.visitId &&
        !scene.situation.includes('head office') &&
        !scene.people.some(({ actorId }) => actorId))) && { only: ['local', 'justice', 'government'] })
  });

export async function openScene(): Promise<void> {
  const scene = currentScene();
  if (!scene || scene.status !== 'opening') return;
  if (!brainAvailable('live')) {
    // Honestly empty: a room can be looked at, but there are no people without Claude.
    setScene({
      ...scene,
      thinking: false,
      problem:
        'Nobody is here. The people of this world need your Claude key and some of today\u2019s budget.'
    });
    return;
  }
  outside.set((s) => {
    if (s.scene) Object.assign(s.scene, { thinking: true, problem: undefined });
  });
  const expected = Object.fromEntries(scene.people.map((person) => [person.id, person]));
  try {
    const [where, room] = await Promise.all([placeText(scene), loadRoom(scene.place)]);
    const listed = scene.people.map((person) => personCard(person, scene.situation)).join('\n\n');
    const mood = rng(scene.id);
    // In a carriage the player has a seat of their own.
    const own = room.spots.find(({ role }) => role === 'the player')?.id;
    if (own) room.spots = room.spots.filter(({ id }) => id !== own);
    const answer = await brain.json({
      task: 'outside.enter',
      lane: 'live',
      system: STAGE_MANAGER,
      schema: openingSchema(
        scene.people.map(({ id }) => id),
        room.spots.map(({ id }) => id)
      ),
      prompt: [
        brief(scene),
        block('place', where),
        block('player', !scene.byVideo && playerSeen()),
        block('spots', spotText(room)),
        block('expected_people', listed),
        block('why', scene.situation),
        block('right_now', directionOf(scene)?.text),
        `${playerName()} (the player) has just ${scene.byVideo ? 'joined the call' : scene.passing ? 'looked up at who is around' : 'come in'}. Nothing has been said yet.`,
        !scene.visitId &&
          `Nobody expected the player. Decide who really is here at this hour, from this town, busy with what, and give them names, trades and troubles of their own that you would not think of first. Let chance decide how it is today: how full ${mood.int(1, 10)}/10, how tense ${mood.int(1, 10)}/10, how talkative ${mood.int(1, 10)}/10.`,
        scene.visitId &&
          'This is the beginning of the appointment: who is in the room, how they receive the player, first words. Listed people without a trade or with the name of an organisation send a person with a name and a function.'
      ]
        .filter(Boolean)
        .join('\n')
        .replace(directionOf(scene) ? MARK : /(?!)/g, '')
    });
    const now = clock.now();
    const latest = currentScene();
    if (latest?.id !== scene.id || latest.status !== 'opening') return;
    const next = open(latest, answer, expected, now);
    if (own) next.near = own;
    const { stopped } = latest;
    const met = next.people.find(({ role }) => /passer/i.test(role)) ?? next.people[0];
    if (stopped && met) Object.assign(met.look, stopped);
    const spots = new Set(room.spots.map(({ id }) => id));
    for (const [i, person] of next.people.entries()) {
      const listedAs = answer.people.find(({ who }) => who === person.id);
      // An organisation is represented by a person; everybody else keeps their own name.
      if (person.actorId && listedAs && getActor(person.actorId)?.kind === 'org' && listedAs.name.trim())
        person.name = listedAs.name.trim().slice(0, 60);
      if (!spots.has(person.spotId))
        person.spotId = room.spots[Math.min(i + 1, room.spots.length - 1)]?.id ?? '';
      recognise(person, latest.place);
      if (!person.actorId)
        person.stranger = strangerFrom(person.look.seed, {
          ...person.look,
          name: person.name,
          role: person.role,
          agenda: person.agenda
        });
    }
    for (const entry of next.lines) {
      const person = next.people.find(({ id }) => id === entry.by);
      if (person) entry.name = person.name;
    }
    setScene(next);
  } catch (error) {
    fail(scene.id, error);
  }
}

function fail(sceneId: string, error: unknown): void {
  if (!(error instanceof BrainError)) console.error('[outside] scene', error);
  outside.set((s) => {
    if (s.scene?.id === sceneId) Object.assign(s.scene, { thinking: false, problem: say(error) });
  });
}

/* ----------------------------------------------------- one moment --------------------------------------------------- */

const spokenLines = (scene: Scene): TranscriptLine[] =>
  scene.lines
    .filter(({ say: words }) => words)
    .slice(-30)
    .map(({ by, name, say: words = '', at }) => ({
      from: by === 'player' ? 'player' : 'actor',
      name,
      text: words,
      at
    }));

/** What nobody does while they stand in front of each other, if at all, then afterwards; a next meeting has an offer of its own. */
const FROM_AFAR = new Set([
  'invite_to_meet',
  'ring_player',
  'call_player',
  'text_player',
  'message_on_x',
  'follow_on_x',
  'send_legal_letter',
  'sue',
  'seek_injunction',
  'complain_to_authority',
  'tip_off_press'
]);

/** Next time is where they are now. */
const meetingTown = ({ place, byVideo }: Scene): Place =>
  byVideo || sameArea(place, homePlace()) ? homePlace() : place;

/** Everything that can really come out of this moment, and through whom. */
export function offersIn(scene: Scene, room?: Room): Offer[] {
  const here = scene.people.filter((person) => person.present);
  const ids = here.map(({ id }) => id);
  const customers = new Set(room?.spots.filter(({ role }) => role === 'customer').map(({ id }) => id));
  const staff = here.filter(({ spotId }) => !customers.has(spotId)).map(({ id }) => id);
  const { place } = scene;
  const offers: Offer[] = [];
  const add = (offer: Offer): void => {
    const same = offers.find(({ ability }) => ability.id === offer.ability.id);
    if (!same) offers.push(offer);
    else if (!same.actorPower) return;
    else same.who.push(...offer.who.filter((id) => !same.who.includes(id)));
  };

  for (const visitId of [...(scene.joined ?? []), ...(scene.visitId ? [scene.visitId] : [])]) {
    const visit = visitOf(visitId);
    if (!visit) continue;
    const invited = here
      .filter(({ actorId }) => actorId && visit.withIds.includes(actorId))
      .map(({ id }) => id);
    for (const ability of outcomesOf(visit)) add({ ability, who: [...invited, 'world'] });
  }
  // Where the player is held, what is done to them is what the law allows, and nobody has time for a chat about work.
  if (directionOf(scene)?.stay) return offers;
  for (const ability of [...hallDeeds(place), ...branchDeeds(place), ...borderDeeds(place)])
    add({ ability, who: staff.length ? staff : ids });
  const strangers = here.filter((person) => !person.actorId).map(({ id }) => id);
  if (strangers.length)
    add({
      who: strangers,
      ability: {
        id: 'give_contact',
        what: 'gives the player their phone number and mail address, because they really want to hear from them again. After that both can write to each other for good.',
        run: () => ''
      }
    });
  const personal = here
    .filter((person) => {
      const actor = actorOfPerson(person);
      return actor?.kind !== 'org' && !(actor && byOrderOnly(actor.id));
    })
    .map(({ id }) => id);
  if (personal.length)
    add({
      who: personal,
      ability: {
        ...invitePower(actorOfPerson(here.find(({ id }) => id === personal[0])!)!, meetingTown(scene)),
        id: 'next_meeting'
      }
    });
  const first = scene.bill && listPaymentSources().find(({ disabled }) => !disabled);
  if (scene.bill && first)
    add({
      who: [...ids, 'world'],
      ability: {
        id: 'take_payment',
        what: `takes the player's payment of ${usd(scene.bill.amountCents)} for ${scene.bill.item}: only when the player says or does right now that they pay, in whatever words.`,
        run: () => (payBill(first.source), '')
      }
    });
  if (ids.length && !scene.byVideo) {
    add({
      who: ids,
      ability: {
        id: 'charge_player',
        what: 'asks the player to pay for something they ordered, took or owe here, on the spot. amount: price in US dollars, realistic for this place. text: what it is, a few words.',
        allow: ({ amount = 0, text }) =>
          scene.bill
            ? 'the last thing is not paid yet'
            : amount > 0 && amount <= 5000 && text
              ? true
              : 'a price between 0 and 5000 dollars and what it is for are needed',
        run: ({ amount = 0, text = '' }) => {
          outside.set((s) => {
            if (s.scene)
              s.scene.bill = { id: newId('bill'), item: text, amountCents: Math.round(amount * 100) };
          });
          return '';
        }
      }
    });
    if (place.kind !== 'home' && place.id !== 'street' && !place.id.startsWith('on:'))
      add({
        who: ids,
        ability: {
          id: 'ban_from_here',
          what: 'whoever is in charge of this place forbids the player to come back, after real trouble. amount: days, 0 for ever. text: the reason in one sentence.',
          allow: ({ text }) => (text ? true : 'a reason is needed'),
          run: ({ amount = 0, text = '' }) => {
            outside.set(
              (s) =>
                void (s.bans[place.id] = {
                  reason: text,
                  since: clock.now(),
                  ...(amount > 0 && { until: clock.now() + Math.min(amount, 3650) * DAY })
                })
            );
            return `${playerName()} was banned from ${place.name}${amount > 0 ? ` for ${Math.round(amount)} days` : ''}: ${text}`;
          }
        }
      });
  }
  for (const person of here) {
    if (!person.actorId) continue;
    const contract = tryService('deals')?.contractAbility({
      actorId: person.actorId,
      email: getActor(person.actorId)?.handles.email,
      transcript: spokenLines(scene)
    });
    if (contract) add({ ability: contract, who: [person.id] });
  }
  for (const person of here) {
    const actor = actorOfPerson(person);
    if (!actor) continue;
    for (const power of powersOf(actor, 'talk'))
      if (!FROM_AFAR.has(power.id)) add({ ability: power, who: [person.id], actorPower: true });
  }
  return offers.slice(0, 22);
}

interface Doing {
  /** What the player says or does; absent when they stay silent. */
  text?: string;
  /** Said before, but the world did not answer. */
  again?: boolean;
  to?: string;
  /** Where their figure stands. */
  spot?: string;
  /** Something the player does, told by the world: 'The player opens the door.' */
  deed?: string;
  leaving?: boolean;
}

let spotNow: string | undefined;
/** The stage reports where the player's figure is standing. */
export const standAt = (spotLabel: string | undefined): void => void (spotNow = spotLabel);

export async function takeTurn(doing: Doing): Promise<void> {
  const before = currentScene();
  if (!before || before.status !== 'live' || before.thinking) return;
  const now = clock.now();
  const text = doing.text?.trim();
  const scene = doing.again
    ? { ...before, thinking: true, problem: undefined, activeAt: now }
    : text
      ? spoken(before, text, doing.to, playerName(), now)
      : {
          ...before,
          thinking: true,
          problem: undefined,
          activeAt: now,
          silences: doing.leaving || doing.deed ? 0 : before.silences + 1,
          ...(doing.deed && { lines: [...before.lines, line(now, 'world', '', null, doing.deed)] })
        };
  setScene(scene);
  try {
    await moment(scene, doing);
  } catch (error) {
    if (doing.leaving) return finish(scene.id, 'left', `${playerName()} left.`, null, []);
    fail(scene.id, error);
  }
}

/** What a door between people means, for whoever plays them. */
const DOOR = {
  shut: 'The front door of the home is shut and locked. The player is inside, everybody else is outside on the step. Through the door they only hear each other; only the player can look out, through the spyhole. The others see nothing of the inside: at most a light, a shadow, a sound. They knock, ring, call out, speak to each other, look around the house. Nobody comes in unless the player opens or somebody uses the ability to force the door. They do not wait for ever: when it is clear that nobody opens, they decide what that means for what they came for, and the scene ends (over).',
  open: 'The front door is open. Whoever came is on the step or just inside. They come further in only when they are let in, or when the reason they came for gives them the right to. The player can ask them to go or shut the door again.'
};

async function moment(scene: Scene, doing: Doing): Promise<void> {
  const [where, room] = await Promise.all([placeText(scene), loadRoom(scene.place)]);
  const directed = directionOf(scene);
  const spots = new Set(room.spots.map(({ id }) => id));
  const everyOffer = offersIn(scene, room);
  const here = scene.people.filter((person) => person.present);
  const last = doing.text ?? scene.lines.at(-1)?.say ?? '';
  const gone = scene.people.filter((person) => !person.present).map(({ name }) => name);
  // What two sides settle face to face counts as much as what they write to each other.
  for (const { actorId } of here)
    if (actorId && inTalks(actorId)) heard(actorId, 'in_person', spokenLines(scene), [], 0);

  const ask = async (offers: Offer[], refusals: string[]) =>
    brain.json({
      task: 'outside.moment',
      lane: doing.text || doing.deed || doing.leaving ? 'live' : 'react',
      system: STAGE_MANAGER,
      schema: turnSchema(
        here.map(({ id }) => id),
        [...spots],
        offers.map(({ ability }) => ability.id)
      ),
      prompt: [
        brief(scene),
        block('place', where),
        block('player', !scene.byVideo && playerSeen()),
        block('spots', spotText(room)),
        block('why', scene.situation),
        block(
          'people',
          here.map((person) => personCard(person, last)).join('\n\n') || 'Nobody but the player.'
        ),
        gone.length > 0 && `Not here any more: ${gone.join(', ')}.`,
        block('abilities', offersText(offers)),
        refusals.length > 0 &&
          block(
            'not_possible',
            `They looked into this and it cannot be done, so nobody may say or promise it:\n${refusals.join('\n')}`
          ),
        scene.bill &&
          `Not paid yet, whatever was said: ${scene.bill.item}, ${usd(scene.bill.amountCents)}. When the player pays now, that is take_payment; else nobody writes that it was paid.`,
        block('door', scene.door && DOOR[scene.door]),
        block('right_now', directed?.text),
        block(
          'so_far',
          [
            scene.setting,
            // The last word stands on its own below.
            // A hearing is longer than a chat, and nobody may forget there how it began.
            transcript(
              { lines: doing.text || doing.deed ? scene.lines.slice(0, -1) : scene.lines },
              directed ? 90 : undefined
            )
          ]
            .filter(Boolean)
            .join('\n')
        ),
        doing.leaving
          ? `The player ${scene.place.kind === 'home' ? 'turns away and goes to another room' : 'gets up and leaves'} now, whatever anybody thinks of it. One or two last beats, then the scene is over: fill over, memories and summary.`
          : doing.text
            ? block(
                'player_does_or_says',
                `${doing.text}${spotNow && !scene.byVideo ? `\n(standing at: ${spotNow})` : ''}`
              )
            : doing.deed
              ? block('player_does_or_says', doing.deed)
              : `The player says and does nothing${scene.silences > 1 ? ', again' : ''}. The others go on by themselves: somebody breaks the silence, turns to something else, or has had enough.`,
        scene.turns > 24 && 'This has been going on for long. People have other things to do.',
        directed?.now
      ]
        .filter(Boolean)
        .join('\n')
        // What somebody thinks of a famous name has no place in a courtroom or at a counter.
        .replace(directed ? MARK : /(?!)/g, '')
    });

  let offers = everyOffer;
  let answer = await ask(offers, []);
  const planned = () =>
    answer.used.flatMap(({ who, ability: id, amount, text }) => {
      const offer = offers.find(({ ability }) => ability.id === id);
      if (!offer || !offer.who.includes(who)) return [];
      const args: AbilityArgs = {
        ...(amount !== null && Number.isFinite(amount) && { amount }),
        ...(text?.trim() && { text: text.trim() })
      };
      const allowed = offer.ability.allow?.(args) ?? true;
      return [{ offer, who, args, refusal: allowed === true ? undefined : allowed }];
    });
  const refused = planned().filter(({ refusal }) => refusal);
  if (refused.length) {
    // What they say has to match what can happen, so this moment is told again knowing better.
    offers = offers.filter(({ ability }) => !refused.some(({ offer }) => offer.ability.id === ability.id));
    answer = await ask(
      offers,
      refused.map(({ offer, refusal }) => `${offer.ability.id}: ${refusal}`)
    );
  }

  const latest = currentScene();
  if (latest?.id !== scene.id || latest.status !== 'live') return;
  const done = planned().filter(({ refusal }) => !refusal);
  // Somebody who was expected may have walked in while this was thought up: nobody comes in twice.
  const there = new Set(latest.people.filter(({ present }) => present).map(({ name }) => name));
  answer = { ...answer, enters: answer.enters.filter(({ name }) => !there.has(name)) };
  const played = play(latest, answer, clock.now(), spots);
  // Whoever is spoken to and answers has the player in front of them.
  const answering =
    doing.text && !scene.door && answer.beats.find(({ who, say: words }) => who !== 'world' && words);
  if (answering && !answer.player_spot && !doing.to) played.scene.near = answering.who;
  for (const person of played.scene.people) {
    if (person.actorId || person.stranger) continue;
    recognise(person, latest.place);
    if (!person.actorId)
      person.stranger = strangerFrom(person.look.seed, {
        ...person.look,
        name: person.name,
        role: person.role,
        agenda: person.agenda
      });
  }
  if (latest.door === 'shut')
    for (const entry of played.scene.lines.slice(latest.lines.length)) {
      const person = played.scene.people.find(({ id }) => id === entry.by);
      if (person) entry.name = person.role;
    }
  if (looks.get().presents === 'neutral')
    for (const entry of played.scene.lines.slice(latest.lines.length))
      if (entry.say && entry.by !== 'player') entry.say = byName(entry.say);
  setScene(played.scene);

  const results: string[] = [];
  for (const { offer, who, args } of done.slice(0, 4)) {
    const result = await carryOut(offer, who, args).catch((error: unknown) => {
      console.error('[outside] ability', offer.ability.id, error);
      return '';
    });
    if (result) {
      note(scene.id, result);
      results.push(result);
    }
  }
  for (const { id, text, feeling } of played.memories) remember(id, text, feeling);
  if (!doing.leaving && doing.text)
    for (const person of here) if (person.actorId) addStrike(person.actorId, answer.conduct);

  const { takenTo } = outside.get();
  // Whoever is held is not done because the others say so: first somebody has to decide it for real.
  const undecided = !!directionOf(scene)?.stay && scene.turns < 18;
  if (doing.leaving || (answer.over && !undecided) || takenTo)
    finish(
      scene.id,
      takenTo
        ? 'taken'
        : doing.leaving
          ? 'left'
          : answer.over?.thrownOut && !directionOf(scene)
            ? 'thrown_out'
            : 'over',
      answer.over?.why ?? '',
      // Being taken along ends a scene in the middle, before anybody has summed it up.
      answer.summary?.trim() || (takenTo ? results.join(' ') : null),
      presentIds(scene)
    );
}

/** Nobody here can tell whether the player is a man or a woman. Out of habit they say it now and then all the same. */
function byName(text: string): string {
  const last = playerName().split(' ').at(-1) ?? '';
  return last.length < 2
    ? text
    : text.replace(
        new RegExp(
          `\\b(Mr|Mrs|Ms|Miss|Mister|Herr|Frau)\\.?\\s+(?:${playerName().split(' ')[0]}\\s+)?${last}\\b`,
          'g'
        ),
        playerName()
      );
}

/** Somebody does what they can do. The result is a fact of the scene from here on. */
async function carryOut(offer: Offer, who: string, args: AbilityArgs): Promise<string> {
  const { id } = offer.ability;
  if (id === 'force_door') outside.set((s) => void (s.scene?.door && (s.scene.door = 'open')));
  if (id === 'give_contact') return giveContact(who);
  if (who !== 'world' && (offer.actorPower || id === 'next_meeting')) {
    const actorId = lasting(who);
    if (!actorId) return '';
    if (id === 'next_meeting') {
      const actor = getActor(actorId);
      const scene = currentScene();
      return actor && scene ? invitePower(actor, meetingTown(scene)).run(args) : '';
    }
    // Referee rulings take their own time and need not hold up the room.
    if (id === 'own_idea') {
      void act(actorId, id, args).catch((error: unknown) => console.error('[outside] own idea', error));
      return '';
    }
    return (await act(actorId, id, args)) ?? '';
  }
  const result = await offer.ability.run(args);
  if (result) {
    const visit = visitOf(currentScene()?.visitId);
    record({ text: result, who: visit?.withIds ?? [], weight: 0.35 });
  }
  return result;
}

/** Makes sure this person exists beyond the scene. */
function lasting(personId: string): string | undefined {
  const person = currentScene()?.people.find(({ id }) => id === personId);
  const actorId = person && keepPerson(person);
  if (actorId && !person.actorId)
    outside.set((s) => {
      const target = s.scene?.people.find(({ id }) => id === personId);
      if (target) Object.assign(target, { actorId, stranger: undefined });
    });
  return actorId;
}

function giveContact(personId: string): string {
  const actorId = lasting(personId);
  const actor = actorId && getActor(actorId);
  if (!actor) return '';
  const phone = numberOf(actor.id);
  const [first = 'x', ...rest] = actor.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z ]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  const r = rng(`mail:${actor.id}`);
  const email = `${[first, rest.at(-1)].filter(Boolean).join(r.pick(['.', '', '_']))}${r.int(1, 99)}@${r.pick(['gmail.com', 'outlook.com', 'proton.me'])}`;
  actors.set((s) => {
    const known = s.byId[actor.id];
    known.handles.email ??= email;
    known.relation.familiarity = Math.max(known.relation.familiarity, 12);
  });
  return `${actor.name} gave ${playerName()} a number, ${phone}, and an address, ${getActor(actor.id)?.handles.email}.`;
}

const note = (sceneId: string, text: string): void =>
  outside.set((s) => {
    if (s.scene?.id === sceneId) s.scene.lines.push(line(clock.now(), 'world', '', null, byTheirName(text)));
  });

/** Passers-by forget each other. Whoever felt something strongly stays in the world with it. */
function remember(personId: string, text: string, feeling: number): void {
  const person = currentScene()?.people.find(({ id }) => id === personId);
  if (!person) return;
  const actorId = person.actorId ?? (Math.abs(feeling) >= 7 ? lasting(personId) : undefined);
  if (actorId) noteAbout(actorId, text, feeling, 5);
}

/* ------------------------------------------------------- paying ----------------------------------------------------- */

export function payBill(source: PaySource): string | null {
  const scene = currentScene();
  const bill = scene?.bill;
  if (!scene || !bill) return null;
  const paid = charge({
    source,
    amountCents: bill.amountCents,
    merchant: scene.place.name,
    memo: bill.item,
    category: scene.place.kind === 'shop' ? 'shopping' : 'other',
    ref: `outside:${scene.id}`
  });
  if (!paid.ok) {
    note(
      scene.id,
      `${playerName()} tried to pay ${usd(bill.amountCents)} for ${bill.item}. The payment was declined.`
    );
    return paid.message;
  }
  outside.set((s) => void (s.scene && delete s.scene.bill));
  note(scene.id, `${playerName()} paid ${usd(bill.amountCents)} for ${bill.item}.`);
  return null;
}

export function refuseBill(): void {
  const scene = currentScene();
  if (!scene?.bill) return;
  const { item, amountCents } = scene.bill;
  outside.set((s) => void (s.scene && delete s.scene.bill));
  void takeTurn({ text: `I'm not paying ${usd(amountCents)} for ${item}.` });
}

/* ------------------------------------------------------- the end ---------------------------------------------------- */

type How = NonNullable<Scene['end']>['how'];

function finish(sceneId: string, how: How, why: string, summary: string | null, witnesses: string[]): void {
  const scene = currentScene();
  if (scene?.id !== sceneId || scene.status === 'over') return;
  const now = clock.now();
  const names = scene.people.filter(({ id }) => witnesses.includes(id)).map(calledOf);
  const plain =
    (summary && byTheirName(summary).trim()) ||
    `${playerName()} was at ${scene.place.name}${names.length ? ` with ${names.join(', ')}` : ''}${how === 'left' ? ' and left' : how === 'faded' ? ' and stopped answering' : ''}.`;
  const actorIds = scene.people.flatMap(({ actorId }) => actorId ?? []);
  const somethingHappened = scene.turns > 0;
  setScene({
    ...scene,
    status: 'over',
    activeAt: clock.now(),
    thinking: false,
    suggestions: [],
    bill: undefined,
    end: { how, why: byTheirName(why), summary: plain }
  });
  if (somethingHappened || scene.visitId) {
    record({ text: plain, who: actorIds, weight: scene.visitId ? 0.4 : 0.12 });
    outside.set((s) => {
      s.past.unshift({
        id: scene.id,
        at: now,
        placeId: scene.place.id,
        placeName: scene.place.name,
        summary: plain,
        actorIds,
        cast: scene.people
          .filter(({ stranger, actorId }) => stranger ?? actorId)
          .slice(0, 4)
          .map(({ name, role, look, known, actorId }) => ({ name, role, look, known, actorId }))
      });
    });
  }
  // Whoever has promised an answer, a paper or a price by tonight has to come to it by themselves.
  if (scene.turns > 0 && scene.visitId && actorIds.length)
    tryService('agency')?.stir({
      actorIds: actorIds.slice(0, 2),
      about: `They met ${playerName()} at ${scene.place.name}. ${plain} If they owe ${playerName()} an answer, a paper or a price by now, this is when they write or send it, with the result, whichever it is; else there is nothing to do. Last words: ${lastWords(scene)}`,
      within: 6 * HOUR,
      pressing: true
    });
  for (const id of [...(scene.joined ?? []), scene.visitId]) if (id) conclude(id, plain, 'done', now);
}

const lastWords = (scene: Scene): string =>
  spokenLines(scene)
    .slice(-4)
    .map(({ name, text }) => `${name}: "${text.slice(0, 120)}"`)
    .join(' ');

/** Gets up and goes. */
export async function leave(): Promise<void> {
  const scene = currentScene();
  if (!scene || scene.status === 'over') return dismiss();
  if (directionOf(scene)?.stay && scene.status === 'live') return;
  const alone = !scene.people.some((person) => person.present);
  if (scene.status === 'opening' || !brainAvailable('live') || (alone && !scene.visitId)) {
    // Nobody was met. An appointment stays as open as it was.
    if (scene.visitId && scene.status === 'opening')
      outside.set((s) => void (s.visits[scene.visitId!] && (s.visits[scene.visitId!].status = 'open')));
    else finish(scene.id, 'left', '', null, presentIds(scene));
    return dismiss();
  }
  if (scene.thinking) outside.set((s) => void (s.scene && (s.scene.thinking = false)));
  await takeTurn({ leaving: true });
}

/** Back out into the street. */
export function dismiss(): void {
  const scene = currentScene();
  if (!scene) return;
  const { takenTo } = outside.get();
  outside.set((s) => {
    s.scene = null;
    s.takenTo = null;
    if (scene.byVideo || currentTrip()) return;
    s.outSince = clock.now();
    s.indoors = s.place?.kind === 'home';
  });
  if (takenTo) void ride(takenTo.place, takenTo.by);
}

/** Holds their breath behind the door. */
export const keepQuiet = (): void =>
  void takeTurn({ deed: `${playerName()} stands behind the door and makes no sound.` });

/** Away from the door, without a word. They are still out there. */
export function stepBack(): void {
  const scene = currentScene();
  if (scene?.door !== 'shut') return;
  outside.set((s) => {
    for (const id of [scene.visitId, ...(scene.joined ?? [])])
      if (id && s.visits[id]?.status === 'here') s.visits[id].status = 'open';
    s.scene = null;
  });
}

/** Opens the door to whoever is out there, or shuts it in their face. */
export function moveDoor(open: boolean): void {
  const scene = currentScene();
  if (!scene?.door || scene.status !== 'live' || scene.thinking) return;
  outside.set((s) => void (s.scene && (s.scene.door = open ? 'open' : 'shut')));
  void takeTurn({ deed: open ? `${playerName()} opens the door.` : `${playerName()} shuts the door.` });
}

export const speak = (text: string, options: { to?: string } = {}): Promise<void> =>
  takeTurn({ text, ...options });

/** The player has cut in: the sentence breaks off where it was, and what would have followed was never said. */
export function cutShort(sceneId: string, lineId: string, heard: string): void {
  outside.set((s) => {
    if (s.scene?.id !== sceneId) return;
    const at = s.scene.lines.findIndex(({ id }) => id === lineId);
    if (at < 0) return;
    const broken = s.scene.lines[at];
    if (broken.say && heard.length < broken.say.length) broken.say = `${heard} \u2014`.trim();
    // What was done stays done; only words can be missed.
    s.scene.lines = s.scene.lines.filter(({ say: words }, i) => i <= at || !words);
  });
}

/** From here on a silence is the player's. */
export function everythingHeard(sceneId: string): void {
  outside.set((s) => {
    if (s.scene?.id === sceneId && !s.scene.thinking) s.scene.activeAt = clock.now();
  });
}

/** Asks for the moment that could not be told once more. */
export function retry(): void {
  const scene = currentScene();
  if (!scene) return;
  if (scene.status === 'opening') return void openScene();
  const last = scene.lines.at(-1);
  void takeTurn(last?.by === 'player' ? { text: last.say, again: true } : {});
}

/** Called by the screen when nothing happened for a while. */
export function silence(now = clock.now()): void {
  const scene = currentScene();
  if (!scene || scene.status !== 'live' || scene.thinking || scene.bill || scene.problem) return;
  const wait = silenceAfter(scene.silences);
  if (wait === null || now - scene.activeAt < wait || !brainAvailable('react')) return;
  if (!scene.people.some((person) => person.present)) return;
  void takeTurn({});
}

/** Whoever has called an ambulance to this place waits for it. */
const helpComing = (scene: Scene): boolean =>
  (tryService('emergency')?.units() ?? []).some(({ to }) => metresBetween(to, scene.place) < 60);

/** Nobody sits at a table with somebody who has not moved for ten minutes. */
export function settleScene(now: number): void {
  const scene = currentScene();
  if (!scene) return;
  // What came of it was there to read for hours; by now the player has walked away from it.
  if (scene.status === 'over' && now - scene.activeAt > 3 * HOUR) return dismiss();
  letWaitingIn();
  const patience = directionOf(scene)?.stay ? 12 * HOUR : helpComing(scene) ? 90 * MINUTE : 10 * MINUTE;
  if (scene.status === 'live' && now - scene.activeAt > patience)
    finish(
      scene.id,
      'faded',
      'You were gone for too long, and everybody went on with their day.',
      null,
      presentIds(scene)
    );
  else if (scene.status === 'opening' && !scene.thinking && now - scene.startedAt > 30 * MINUTE) void leave();
}

/** After a reload nobody is thinking any more: what the player said last still gets its answer. */
export function wakeScene(): void {
  const scene = currentScene();
  if (!scene?.thinking) return;
  if (scene.status === 'opening') void openScene();
  else {
    outside.set((s) => void (s.scene && Object.assign(s.scene, { thinking: false, activeAt: clock.now() })));
    if (scene.lines.at(-1)?.by === 'player') retry();
  }
}
