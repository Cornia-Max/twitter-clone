import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, hash } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { os } from '@/os/api';
import { criminalLaw } from '@/world/criminal-law';
import { rememberActor } from '@/world/actors';
import { publishHeadline } from '@/world/headlines';
import { localName } from '@/world/local-names';
import { persona } from '@/world/personas';
import { getPlayer, playerName, simulatedPhoneNumber } from '@/world/player';
import { forceHere } from './calls';
import { fileText, justice, note } from './state';
import type { Ability } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Officer } from '@/contracts/justice';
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
  schedule('justice.fetch', { tries: 0 }, { in: chaos.float(2, 14) * HOUR, key: 'justice:fetch' });
}

const again = (tries: number, hours: [number, number]): void =>
  void schedule('justice.fetch', { tries }, { in: chaos.float(...hours) * HOUR, key: 'justice:fetch' });

/** What the network knows of a phone: only while it is switched on and not in airplane mode. */
const phonePlace = (): Place | undefined =>
  os.get().quick.airplane ? undefined : tryService('outside')?.whereabouts().place;

function fetch(tries: number): void {
  const outside = tryService('outside');
  if (!outside || !justice.get().wanted || tries > 20) return;
  const { place, travellingTo } = outside.whereabouts();
  if (travellingTo) return again(tries, [0.5, 2]);
  const target = tries ? phonePlace() : (outside.home?.() ?? place);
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

function officers(place: Place): Officer[] {
  return [0, 1].map((i): Officer => {
    const seed = `justice:officer:${place.city}:${i}:${Math.floor(clock.now() / (7 * DAY))}`;
    const base = persona(seed);
    const local = localName(seed, place.countryCode);
    const actor = rememberActor({
      ...base,
      id: `justice_${base.id}`,
      name: local?.name ?? base.name,
      avatarUrl: undefined,
      handles: { phone: simulatedPhoneNumber(seed) },
      headline: `Constable, ${forceHere().name}`,
      occupation: `police officer, ${forceHere().name}`,
      location: place.city
    });
    return {
      actorId: actor.id,
      name: actor.name,
      rank: 'Constable',
      badge: String(1000 + (hash(seed) % 8999)),
      presents: local?.presents ?? 'neutral',
      age: i ? 'young' : 'middle'
    };
  });
}

function knock(tries: number, place: Place): void {
  const outside = tryService('outside');
  const { wanted } = justice.get();
  justice.set((s) => void (s.car = null));
  if (!outside || !wanted) return;
  const here = outside.whereabouts();
  if (here.place.id !== place.id || here.travellingTo) return again(tries + 1, [3, 20]);
  const team = officers(place);
  outside.arrive({
    kind: WARRANT,
    title: 'The police, with a warrant',
    place,
    until: clock.now() + 12 * MINUTE,
    withIds: team.map(({ actorId }) => actorId),
    situation: `${team.map(({ rank, name, badge }) => `${rank} ${name} (${badge})`).join(' and ')} of ${forceHere().name} come with a warrant: ${playerName()} ${wanted.why}. They show it when asked. They are not here to discuss the matter: whoever is named in it comes along, calmly if possible. If the player comes by themselves, that is noted in their favour.\nThe file:\n${fileText('police', 8)}\nThe law: ${criminalLaw(place.countryCode).hold}`,
    ref: `warrant:${tries}`,
    arrival: {
      sign: 'A car door, then another. Hard knocks. Blue light runs over the ceiling.',
      says: `Police. We are looking for ${playerName()}. Open the door, please.`,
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
          force: forceHere().name,
          maxFineCents: 100_000,
          facts: [`There was a warrant: ${playerName()} ${wanted.why}.`]
        };
        schedule('justice.book', { taken }, { in: SECOND });
        return `${team.officers[0].rank} ${team.officers[0].name} arrested ${playerName()} on the warrant. They go to the station.`;
      }
    }
  ];
}

export function startChase(): Unsubscribe[] {
  const outside = tryService('outside');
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
