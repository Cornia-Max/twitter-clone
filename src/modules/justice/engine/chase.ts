import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { os } from '@/os/api';
import { criminalLaw } from '@/world/criminal-law';
import { publishHeadline } from '@/world/headlines';
import { localName } from '@/world/local-names';
import { localTime } from '@/world/orgs';
import { fullName } from '@/world/personas';
import { getPlayer, playerName } from '@/world/player';
import { policeIn } from '@/world/police';
import { forceHere } from './calls';
import { officersOf } from './custody';
import { fileText, justice, note } from './state';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place, Visit } from '@/contracts/outside';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Officers with a warrant. The first time they try the address, later the place where the phone is. */
    'justice.fetch': { tries: number };
    'justice.knock': { tries: number; place: Place };
  }
}

/* Somebody is wanted. Nobody runs through the town after them: a warrant lies on a desk until a car has time. */

export const WARRANT = 'justice.warrant';

export function want({ why, caseId }: { why: string; caseId?: Id }): void {
  const { custody, wanted } = justice.get();
  if (custody || wanted) return;
  justice.set((s) => void (s.wanted = { since: clock.now(), why, ...(caseId && { caseId }) }));
  note({
    office: 'police',
    kind: 'court',
    ref: `warrant:${caseId ?? clock.now()}`,
    by: 'the court',
    text: `Warrant: ${playerName()} ${why}.`
  });
  publishHeadline({
    title: `Warrant issued for ${playerName()}`,
    facts: `${playerName()} ${why}. The police ask whoever knows where they are to call.`,
    kind: 'legal',
    about: 'player',
    importance: 0.3,
    tags: ['police', 'warrant']
  });
  again(0, [2, 14]);
}

/** There is a new day in court: nobody is fetched for the old one any more. */
export function lift(caseId: Id): void {
  const { wanted } = justice.get();
  if (wanted?.caseId !== caseId) return;
  cancelTask('justice:fetch');
  cancelTask('justice:knock');
  justice.set((s) => {
    s.wanted = null;
    s.car = null;
    s.team = null;
  });
  note({
    office: 'police',
    kind: 'court',
    ref: `warrant:${caseId}`,
    by: 'the court',
    text: `The warrant against ${playerName()} was lifted: there is a new date in court.`
  });
}

/** Nobody rings at three in the morning because of a missed date. In many countries it is not even allowed. */
const DAY_STARTS = 6.6;
const DAY_ENDS = 20.5;
function whenPeopleRing(at: Ms, timezone: string): Ms {
  const { hour } = localTime(timezone, at);
  if (hour >= DAY_STARTS && hour <= DAY_ENDS) return at;
  const wait = hour < DAY_STARTS ? DAY_STARTS - hour : 24 - hour + DAY_STARTS;
  return at + (wait + chaos.float(0, 2.5)) * HOUR;
}

/** A search never ends by itself. It only slides further down the pile. */
function again(tries: number, hours: [number, number]): void {
  const span: [number, number] =
    tries >= 20 ? [72, 240] : tries >= 8 ? [Math.max(24, hours[0]), Math.max(72, hours[1])] : hours;
  const here = tryService('outside')?.whereabouts().place ?? getPlayer()?.home;
  schedule(
    'justice.fetch',
    { tries },
    {
      at: whenPeopleRing(clock.now() + chaos.float(...span) * HOUR, here?.timezone || 'UTC'),
      key: 'justice:fetch'
    }
  );
}

/** What the network knows of a phone: only while it is switched on and not in airplane mode. */
const phonePlace = (): Place | undefined =>
  os.get().quick.airplane ? undefined : tryService('outside')?.whereabouts().place;

/** The warrant was in the news. Where people are, somebody looks twice; at home it is whoever lives opposite. */
function recognisedBySomebody(tries: number): Place | undefined {
  const { place, since, travellingTo } = tryService('outside')?.whereabouts() ?? {};
  if (
    !place ||
    travellingTo ||
    clock.now() - (since ?? 0) < HOUR ||
    !chaos.chance(Math.min(0.5, 0.18 + tries * 0.04))
  )
    return undefined;
  const seed = `justice:witness:${place.id}`;
  const name = localName(seed, place.countryCode)?.name ?? fullName(seed);
  note({
    office: 'police',
    kind: 'hint',
    ref: `seen:${tries}`,
    by: place.kind === 'home' ? `${name}, who lives opposite` : name,
    text: `Rang the police: somebody who looks like ${playerName()} is at ${place.kind === 'street' ? `a corner in ${place.city}` : place.name}.`
  });
  return place;
}

function fetch(tries: number): void {
  const outside = tryService('outside');
  if (!outside || !justice.get().wanted) return;
  const now = clock.now();
  const { place, travellingTo } = outside.whereabouts();
  const due = whenPeopleRing(now, place.timezone);
  if (due > now) return void schedule('justice.fetch', { tries }, { at: due, key: 'justice:fetch' });
  justice.set((s) => void (s.wanted && (s.wanted.searchedAt = now)));
  if (travellingTo) return again(tries, [0.5, 2]);
  const home = outside.home?.() ?? place;
  // First the address, then the phone, then whoever has seen them, and now and then the address again.
  const target = tries
    ? (phonePlace() ?? recognisedBySomebody(tries) ?? (tries % 3 === 0 ? home : undefined))
    : home;
  if (!target || target.countryCode !== (getPlayer()?.home.countryCode ?? target.countryCode))
    return again(tries + 1, [10, 40]);
  if (target.id !== place.id) {
    note({
      office: 'police',
      kind: 'visit',
      ref: `search:${tries}`,
      by: forceHere().name,
      text: `Two officers rang at ${target.address ?? target.name} with the warrant. Nobody was there.`
    });
    return again(tries + 1, [6, 30]);
  }
  const drive = chaos.float(1.5, 3) * MINUTE;
  justice.set((s) => void (s.car = { sentAt: clock.now(), arrivesAt: clock.now() + drive }));
  schedule('justice.knock', { tries, place: target }, { in: drive, key: 'justice:knock' });
}

/** At a border everybody's name is looked up. The officers there do not need long. */
export function recognised(place: Place): void {
  if (!justice.get().wanted) return;
  justice.set((s) => void (s.car = { sentAt: clock.now(), arrivesAt: clock.now() + 2 * MINUTE }));
  schedule('justice.knock', { tries: 0, place }, { in: 2 * MINUTE, key: 'justice:knock' });
}

/** How two officers walk up to somebody, depending on where that is. */
function approach(place: Place, second: string): { sign: string; says: string; title: string } {
  const name = playerName();
  if (place.kind === 'home')
    return {
      title: 'The police, with a warrant',
      sign: 'A car door, then another. Hard knocks. Blue light runs over the ceiling.',
      says: `Police. We are looking for ${name}. Open the door, please.`
    };
  if (place.kind === 'street')
    return {
      title: 'The police stop you',
      sign: `A police car pulls up at the kerb beside you. Two officers get out, and ${second} stays a step behind you.`,
      says: `Good day. Police. Are you ${name}? Stay where you are, please, and show me something with your name on it.`
    };
  return {
    title: 'Two police officers come up to you',
    sign: `Two police officers come in and look around. Somebody nods in your direction, and the talk at ${place.name} gets quieter.`,
    says: `Excuse me. Police. You are ${name}? Come outside with us for a moment, please.`
  };
}

function knock(tries: number, place: Place): void {
  const outside = tryService('outside');
  const { wanted } = justice.get();
  justice.set((s) => void (s.car = null));
  if (!outside || !wanted) return;
  const here = outside.whereabouts();
  if (here.place.id !== place.id || here.travellingTo) return again(tries + 1, [3, 20]);
  const team = officersOf(place);
  const { title, sign, says } = approach(place, team[1].name);
  outside.arrive({
    kind: WARRANT,
    title,
    place,
    until: clock.now() + 12 * MINUTE,
    withIds: team.map(({ actorId }) => actorId),
    situation: `${team.map(({ rank, name, badge }) => `${rank} ${name} (${badge})`).join(' and ')} of ${policeIn(place).name} come with a warrant: ${playerName()} ${wanted.why}. They show it when asked. ${place.kind === 'home' ? '' : `They have found the player at ${place.kind === 'street' ? 'the side of a street' : place.name}: there is no door to open, people are watching, and they would rather settle it quietly outside. `}They are not here to discuss the matter: whoever is named in it comes along, calmly if possible. If the player comes by themselves, that is noted in their favour.\nThe file:\n${fileText('police', 8)}\nThe law: ${criminalLaw(place.countryCode).hold}`,
    ref: `warrant:${tries}`,
    arrival: {
      sign,
      says,
      by: team[0].actorId,
      people: Object.fromEntries(
        team.map(({ actorId, presents, age }, i) => [
          actorId,
          {
            role: i ? 'the second officer' : 'the police officer',
            agenda: 'Take the person along without a scene and be done before the shift ends.',
            presents,
            age,
            outfit: 'police' as const
          }
        ])
      ),
      suggestions: ['What is this about?', 'Show me the warrant.', 'I was going to come by myself.']
    }
  });
  justice.set((s) => void (s.team = { tries, officers: team }));
}

function warrantOutcomes(visit: Visit): Ability[] {
  const { wanted, team } = justice.get();
  if (!wanted || !team) return [];
  return [
    {
      id: 'arrest_player',
      what: 'arrests the player on the warrant and takes them to the station: that is what they came for. text: the reason as it is told to them.',
      run: async ({ text = '' }) => {
        const outside = tryService('outside');
        if (!outside) return '';
        const [found] = await outside.find('[amenity=police]', visit.place, 0.3, 5);
        const station: Place = found
          ? { ...found, kind: 'government' }
          : {
              ...visit.place,
              id: `base:police:${visit.place.city}`,
              name: `${visit.place.city} Police Station`,
              kind: 'government',
              category: 'Police station',
              lat: visit.place.lat + 0.012,
              address: undefined
            };
        outside.takeAlong(station, 'Police car');
        const taken = {
          ref: `${visit.id}`,
          station,
          country: visit.place.countryCode,
          reason: text.trim() || `a warrant: ${wanted.why}`,
          officers: team.officers,
          forceId: '',
          force: policeIn(visit.place).name,
          maxFineCents: 100_000,
          facts: [`There was a warrant: ${playerName()} ${wanted.why}.`],
          ...(wanted.caseId && { caseId: wanted.caseId })
        };
        schedule('justice.book', { taken }, { in: SECOND });
        return `${team.officers[0].rank} ${team.officers[0].name} arrested ${playerName()} on the warrant. They go to the station.`;
      }
    }
  ];
}

export function startChase(): Unsubscribe[] {
  const outside = tryService('outside');
  // Searches that had come to an end in an older version go on.
  queueMicrotask(() => {
    const { wanted, custody } = justice.get();
    if (
      wanted &&
      !custody &&
      !pendingTasks('justice.fetch').length &&
      !pendingTasks('justice.knock').length &&
      !tryService('outside')
        ?.visits()
        .some(({ kind, status }) => kind === WARRANT && ['open', 'here'].includes(status))
    )
      again(1, [6, 30]);
  });
  return [
    ...(outside ? [outside.outcomes(WARRANT, warrantOutcomes)] : []),
    outside?.direct?.(WARRANT, (_, { door, turns }) => ({
      text: `THE WARRANT is signed by a judge. They read out the first line of it, say what happens now, and arrest within two or three exchanges (arrest_player). It is not up to them any more, and talking does not change it; who comes by themselves is not handcuffed.${door === 'shut' ? ` The door is shut. With this paper they may open it: ${turns < 1 ? 'they say so once and give half a minute' : 'now they do, with one blow, and come in (arrest_player)'}.` : ''}`
    })) ?? (() => undefined),
    onTask('justice.fetch', ({ tries }) => fetch(tries)),
    onTask('justice.knock', ({ tries, place }) => knock(tries, place)),
    bus.on('visit.ended', ({ visit }) => {
      if (visit.kind !== WARRANT || !justice.get().wanted) return;
      // Taken along: the warrant is served as soon as the station has written them in.
      const { tries = 0 } = justice.get().team ?? {};
      again(tries + 1, [4, 24]);
    })
  ];
}
