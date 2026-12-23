import { clock, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { getActor } from '@/world/actors';
import { notify } from '@/world/comms';
import { metresBetween } from './geo';
import { line, transcript } from './scene-reducer';
import { outside } from './state';
import { currentTrip, ride } from './trips';
import { begin, conclude, isThere, visitOf, visitsChanged } from './visits';
import type { Arrival, Place, Visit } from '@/contracts/outside';
import type { Appointment, Scene, ScenePerson } from './types';

/* People who come to the player instead of waiting for them. */

/** The people of an arrival as a scene knows them. `first` is the number of the first free id. */
export function callersOf(visit: Visit, arrival: Arrival, first = 1): ScenePerson[] {
  return visit.withIds.flatMap((actorId, i): ScenePerson[] => {
    const actor = getActor(actorId);
    const how = arrival.people[actorId];
    if (!actor || !how) return [];
    return [
      {
        id: `p${first + i}`,
        actorId,
        name: actor.name,
        role: how.role,
        look: {
          seed: actorId,
          outfit: how.outfit,
          presents: how.presents,
          age: how.age,
          words: how.role,
          country: visit.place.countryCode
        },
        spotId: 'door',
        gesture: 'none',
        agenda: how.agenda,
        present: true,
        known: actor.relation.familiarity >= 3
      }
    ];
  });
}

/** What the player hears first. Behind a door a voice has no name yet. */
function firstLines(people: ScenePerson[], arrival: Arrival, door: boolean): Scene['lines'] {
  const now = clock.now();
  const speaker = people.find(({ actorId }) => actorId === arrival.by) ?? people[0];
  return [
    line(now, 'world', '', null, arrival.sign),
    ...(speaker && arrival.says
      ? [line(now + 1, speaker.id, door ? speaker.role : speaker.name, arrival.says)]
      : [])
  ];
}

const sameSpot = (a: Place, b: Place): boolean => a.id === b.id || metresBetween(a, b) < 60;

export function arrive(input: Omit<Visit, 'id' | 'status'> & { arrival: Arrival }): Visit {
  const visit: Appointment = { ...input, id: newId('visit'), status: 'open', cameAt: clock.now() };
  outside.set((s) => void (s.visits[visit.id] = visit));
  const { scene, indoors } = outside.get();
  if (
    scene &&
    scene.status === 'live' &&
    !scene.byVideo &&
    !currentTrip() &&
    sameSpot(scene.place, visit.place)
  )
    walkIn(visit);
  else if (isThere(visit.place)) {
    const home = visit.place.kind === 'home' && indoors;
    notify({
      appId: 'outside',
      title: home ? 'Someone is at the door' : visit.title,
      body: home ? visit.arrival!.sign : `${visit.arrival!.sign} Tap to turn to them.`,
      path: `/visit/${visit.id}`,
      group: `outside:${visit.id}`
    });
  }
  visitsChanged();
  return visitOf(visit.id) ?? visit;
}

/** They come into what is already going on. */
function walkIn(visit: Appointment, quietly = false): void {
  const { arrival } = visit;
  if (!arrival) return;
  begin(visit.id);
  outside.set((s) => {
    const { scene } = s;
    if (!scene) return;
    const first = Math.max(0, ...scene.people.map(({ id }) => Number(id.slice(1)) || 0)) + 1;
    // Whoever stands there already does not come in a second time.
    const people = callersOf(visit, arrival, first).filter(
      ({ actorId }) => !scene.people.some((one) => one.present && one.actorId === actorId)
    );
    // Whoever was let in under this name before was a guess at them.
    for (const guess of scene.people)
      if (!guess.actorId && people.some(({ name }) => name === guess.name)) guess.present = false;
    scene.people.push(...people);
    // Behind a shut door they stand next to those who are there already.
    scene.lines.push(...firstLines(people, arrival, scene.door === 'shut'));
    scene.situation = [scene.situation, visit.situation].filter(Boolean).join('\n\n');
    scene.joined = [...(scene.joined ?? []), visit.id];
    scene.suggestions = arrival.suggestions;
    scene.activeAt = clock.now();
    scene.silences = 0;
  });
  if (quietly) return;
  notify({
    appId: 'outside',
    title: visit.title,
    body: arrival.sign,
    path: '/',
    group: `outside:${visit.id}`
  });
}

/** Two crews that came one after the other are let in together: nobody is left on the step because of the order. */
export function letWaitingIn(quietly = false): void {
  const { scene, visits } = outside.get();
  if (!scene || scene.status !== 'live' || scene.byVideo || scene.thinking || currentTrip()) return;
  for (const visit of Object.values(visits))
    if (visit.arrival && visit.status === 'open' && sameSpot(scene.place, visit.place))
      walkIn(visit, quietly);
}

/** The scene a visit like that begins with. Nothing has to be thought up: they have already knocked. */
export function atTheDoor(visit: Appointment): Partial<Scene> | null {
  const { arrival } = visit;
  if (!arrival) return null;
  const { indoors } = outside.get();
  const door = visit.place.kind === 'home' && indoors;
  const people = callersOf(visit, arrival);
  const waited = Math.round((clock.now() - (visit.cameAt ?? clock.now())) / MINUTE);
  return {
    status: 'live',
    thinking: false,
    people,
    setting: door
      ? `You are in the hall. The front door is shut.${waited > 2 ? ` They have been out there for ${waited} minutes.` : ''}`
      : visit.title,
    lines: firstLines(people, arrival, door),
    suggestions: arrival.suggestions,
    ...(door && { door: 'shut' as const })
  };
}

/** What somebody would be told who asked "what is going on there?". */
export function around(): { place: Place; text: string } | undefined {
  const { scene } = outside.get();
  if (!scene || scene.status !== 'live') return undefined;
  const people = scene.people.filter(({ present }) => present).map(({ name, role }) => `${name} (${role})`);
  return {
    place: scene.place,
    text: [
      scene.situation,
      scene.setting,
      people.length > 0 && `There with the player: ${people.join(', ')}.`,
      transcript(scene, 14)
    ]
      .filter(Boolean)
      .join('\n')
  };
}

export function takeAlong(place: Place, by: string, { atOnce = false }: { atOnce?: boolean } = {}): void {
  const { scene } = outside.get();
  if (scene && atOnce) {
    outside.set((s) => void (s.scene = null));
    for (const id of [...(scene.joined ?? []), scene.visitId])
      if (id) conclude(id, scene.end?.summary ?? `They were taken to ${place.name}.`, 'done');
  }
  if (outside.get().scene) outside.set((s) => void (s.takenTo = { place, by }));
  else void ride(place, by);
}

/** Is somebody waiting for the player right where they are? */
export const callerHere = (): Appointment | undefined =>
  Object.values(outside.get().visits).find(
    (visit) => visit.arrival && visit.status === 'open' && isThere(visit.place)
  );
