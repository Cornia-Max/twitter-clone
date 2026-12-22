import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp, hash, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { record } from '@/world/journal';
import { keepPace, replyTime } from '@/world/pace';
import { persona } from '@/world/personas';
import { playerName, simulatedPhoneNumber } from '@/world/player';
import { customsOf, filled } from './customs';
import { publicTrouble, truthAbout } from './facts';
import { caseOf, change, changeUnit, emergency } from './state';
import { baseOf, metresBetween } from './where';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { EmergencyUnit } from '@/contracts/emergency';
import type { Force } from '@/world/emergency-numbers';
import type { Case, Priority, Responder, Unit } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Who comes and what they will find is settled while they drive. */
    'emergency.prepare': { caseId: Id };
    'emergency.arrive': { caseId: Id; unitId: Id };
    /** Close enough to be heard. */
    'emergency.near': { caseId: Id; unitId: Id };
  }
}

const VEHICLE: Record<Force, string> = { police: 'Police car', fire: 'Fire engine', ambulance: 'Ambulance' };
const arriveKey = (unitId: Id): string => `emergency:arrive:${unitId}`;
const nearKey = (unitId: Id): string => `emergency:near:${unitId}`;

/* ------------------------------------------------------ sending --------------------------------------------------- */

/** How long it takes in that place at this hour, for that priority. */
function minutesFor(one: Case, force: Force, priority: Priority): number {
  const customs = customsOf(one.country);
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: one.place.timezone || 'UTC'
    }).format(clock.now())
  );
  const night = hour >= 22 || hour < 5;
  const strained = publicTrouble().length ? 1.5 : 1;
  if (priority === 'immediate') {
    const [from, to] = customs.minutes.immediate[force];
    return chaos.float(from, to) * strained * (night ? 0.9 : 1);
  }
  const [from, to] = customs.minutes.soon[force];
  if (priority === 'soon') return chaos.float(from, to) * strained * (night && force === 'police' ? 1.3 : 1);
  return chaos.float(to, to * 6 + 120) * strained;
}

export function send(caseId: Id, order: { force: Force; priority: Priority; why: string }): void {
  const one = caseOf(caseId);
  if (!one) return;
  const { force, priority, why } = order;
  const already = one.units.find(
    (unit) => unit.force === force && (unit.status === 'on_the_way' || unit.status === 'there')
  );
  if (already) {
    // Things got worse: the car that is under way speeds up instead of a second one being sent.
    if (already.status === 'on_the_way' && already.priority !== 'immediate' && priority === 'immediate')
      hasten(one, already, minutesFor(one, force, priority) * MINUTE);
    return;
  }
  const now = clock.now();
  const unit: Unit = {
    id: newId('unit'),
    force,
    name: VEHICLE[force],
    from: { name: '', lat: one.place.lat, lon: one.place.lon },
    to: one.place,
    sentAt: now,
    arrivesAt: now + minutesFor(one, force, priority) * MINUTE,
    siren: priority === 'immediate',
    priority,
    why: why.trim().slice(0, 220),
    crew: [],
    status: 'on_the_way'
  };
  const within = replyTime();
  if (within !== null) unit.arrivesAt = Math.min(unit.arrivesAt, now + quick(within));
  change(caseId, (open) => {
    open.status = 'open';
    open.units.push(unit);
    open.log.push({ at: now, text: `${unit.name} sent, ${priority.replace('_', ' ')}: ${unit.why}` });
  });
  plan(caseId, unit);
  schedule('emergency.prepare', { caseId }, { in: 25 * SECOND, key: `emergency:prepare:${caseId}` });
  void drawRoute(caseId, unit);
}

/** Even for somebody in a hurry a car needs a moment, or nobody would see it come. */
const quick = (within: Ms): Ms => clamp(within, 50 * SECOND, 5 * MINUTE);

function plan(caseId: Id, unit: Unit): void {
  schedule('emergency.arrive', { caseId, unitId: unit.id }, { at: unit.arrivesAt, key: arriveKey(unit.id) });
  const near = unit.arrivesAt - 40 * SECOND;
  if (unit.siren && near > clock.now() + 5 * SECOND)
    schedule('emergency.near', { caseId, unitId: unit.id }, { at: near, key: nearKey(unit.id) });
}

function hasten(one: Case, unit: Unit, left: Ms): void {
  const at = Math.min(unit.arrivesAt, clock.now() + left);
  changeUnit(one.id, unit.id, (open) => {
    open.arrivesAt = at;
    open.priority = 'immediate';
    open.siren = true;
  });
  const now = caseOf(one.id)?.units.find(({ id }) => id === unit.id);
  if (now) plan(one.id, now);
}

/** Which station they come from, and along which streets. The clock stays as it is: they were out on the road already. */
async function drawRoute(caseId: Id, unit: Unit): Promise<void> {
  const base = await baseOf(unit.force, unit.to);
  const way = await tryService('outside')?.drive(base, unit.to);
  changeUnit(caseId, unit.id, (open) => {
    open.from = { name: base.name, lat: base.lat, lon: base.lon };
    if (way && way.path.length > 1) open.path = thin(way.path);
    // Nobody drives there faster than the street allows, unless the player does not want to wait.
    if (way && replyTime() === null) {
      const least = open.sentAt + way.driveMs * (open.siren ? 0.75 : 1);
      if (open.status === 'on_the_way' && open.arrivesAt < least) open.arrivesAt = least;
    }
  });
  const now = caseOf(caseId)?.units.find(({ id }) => id === unit.id);
  if (now?.status === 'on_the_way' && now.arrivesAt !== unit.arrivesAt) plan(caseId, now);
}

/** A saved world does not need every bend of the road. */
const thin = (path: [number, number][]): [number, number][] => {
  const step = Math.ceil(path.length / 120);
  return path
    .filter((_, i) => i % step === 0 || i === path.length - 1)
    .map(([lon, lat]) => [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5]);
};

export function callOff(caseId: Id, unitId?: Id): void {
  for (const unit of caseOf(caseId)?.units ?? []) {
    if (unit.status !== 'on_the_way' || (unitId && unit.id !== unitId)) continue;
    cancelTask(arriveKey(unit.id));
    cancelTask(nearKey(unit.id));
    changeUnit(caseId, unit.id, (open) => void (open.status = 'called_off'));
    change(caseId, (open) => void open.log.push({ at: clock.now(), text: `${unit.name} called off.` }));
  }
}

/** Those one could see on a map: whoever is only on a list for later is not on the road yet. */
export const onTheRoad = (): EmergencyUnit[] => {
  const now = clock.now();
  return emergency
    .get()
    .cases.flatMap(({ units }) => units)
    .filter(
      ({ status, arrivesAt, siren }) =>
        status === 'there' || (status === 'on_the_way' && (siren || arrivesAt - now < 15 * MINUTE))
    )
    .map((unit) =>
      unit.siren || unit.status === 'there'
        ? unit
        : { ...unit, sentAt: Math.max(unit.sentAt, unit.arrivesAt - 15 * MINUTE) }
    );
};

/* ------------------------------------------------------ who and what ---------------------------------------------- */

const PREPARE = `You prepare what emergency crews find when they arrive somewhere in a simulated world, and who they are. The player who called reads none of this in advance.

WHAT IS THERE
- <known> is what the world knows for sure. It wins over everything the caller said. If the caller said the server room burns and it is 24 °C there with everything running, nothing burns.
- What nobody can know from <known> is decided by <chance>, from 1 to 100, and by common sense, never by what the caller wishes: 1 to 25 there was never anything, or something quite harmless; 26 to 60 something smaller or different than told, with traces that can be looked at; 61 to 90 about what the caller said, though it is over, or somebody has gone; 91 to 100 still going on when they arrive. A caller who sounded false: count 40 less.
- Make it concrete enough to look at: what stands where, what is missing, what a neighbour saw, what the lock looks like. Small and believable. Nobody dies because of chance alone, no gore, nobody is tortured, no children hurt.
- found: as_told, partly, nothing (an honest mistake or gone without a trace), invented (the caller must have known it was not true).

WHO COMES
- For every unit in <units> two people (three for a fire engine) with the names, ranks and temper this place would have, tired, curt, kind, ambitious, bored: two different ones each time. All of them invented. Badge or service number as that force writes it.
- sign: what one hears or sees in the moment they get there, before a word, one short sentence, for somebody inside behind a shut door if it is a home, else in the open. says: the first words of the first of them, as that force says them. A quiet matter is a normal knock and not a shout. Nobody knows whether the caller is a man or a woman: no sir, no madam.
- agenda: what this one wants out of the visit and would not say.
- suggestions: three things the player could say or do in that first moment, in the player's own words, at most eight words, one of them uncomfortable.`;

const Prepared = z.object({
  truth: z.string().describe('what is really there, two to four plain sentences, for the crew to discover'),
  found: z.enum(['as_told', 'partly', 'nothing', 'invented']),
  units: z.array(
    z.object({
      unit: z.number().describe('its number in <units>'),
      sign: z.string(),
      says: z.string().describe('their first words, never with sir, madam or miss in them'),
      people: z.array(
        z.object({
          name: z.string().describe('first and last name'),
          rank: z.string().describe('short: "Constable", "Paramedic"'),
          badge: z.string(),
          presents: z.enum(['feminine', 'masculine']),
          age: z.enum(['young', 'middle', 'older']),
          temper: z.string().describe('how they are and how they talk, under 15 words'),
          agenda: z.string()
        })
      )
    })
  ),
  suggestions: z.array(z.string())
});

const calls = (one: Case): string =>
  one.lines
    .slice(-24)
    .map(
      ({ from, text }) =>
        `${from === 'player' ? 'Caller' : from === 'actor' ? 'Control room' : '(line)'}: ${quoted(text)}`
    )
    .join('\n');

const working = new Map<Id, Promise<void>>();

/** Settles the truth once and gives every unit its people. Runs while they drive, or at the latest at the door. */
export function prepare(caseId: Id): Promise<void> {
  const busy = working.get(caseId);
  if (busy) return busy;
  const work = doPrepare(caseId).finally(() => working.delete(caseId));
  working.set(caseId, work);
  return work;
}

async function doPrepare(caseId: Id): Promise<void> {
  const one = caseOf(caseId);
  const bare = one?.units.filter(({ crew, status }) => !crew.length && status === 'on_the_way') ?? [];
  if (!one || !bare.length) return;
  const customs = customsOf(one.country);
  const chance = clamp(chaos.int(1, 100) - (one.belief === 'prank' ? 40 : 0), 1, 100);
  const known = truthAbout(one);
  const answer = await brain.json({
    task: 'emergency.prepare',
    lane: 'react',
    system: PREPARE,
    schema: Prepared,
    maxTokens: 1800,
    prompt: [
      worldBrief({ news: 0 }),
      `<place>\n${[one.place.name, one.place.address, one.place.city, one.place.country].filter(Boolean).join(', ')}${one.where ? `. The caller said: ${oneLine(one.where)}` : ''}\n</place>`,
      `<reported>\n${oneLine(one.what || 'Nothing was said.')}\n</reported>`,
      `<call>\n${calls(one) || '(nobody spoke)'}\n</call>`,
      `<known>\n${known}\n</known>`,
      one.truth
        ? `<settled>\nAlready found out there, keep it: ${one.truth}\n</settled>`
        : `<chance>${chance}</chance>`,
      `<units>\n${bare
        .map(
          ({ force, name, priority, why }, i) =>
            `${i + 1}. ${name} of ${filled(customs.forces[force].name, one.place)}, ${priority.replace('_', ' ')}. Told: ${oneLine(why)}`
        )
        .join('\n')}\n</units>`
    ].join('\n')
  });
  change(caseId, (open) => {
    if (!open.truth) {
      open.truth = answer.truth.trim().slice(0, 900);
      open.found = answer.found;
    }
    open.suggestions = answer.suggestions
      .map((text) => text.trim().slice(0, 90))
      .filter(Boolean)
      .slice(0, 3);
  });
  bare.forEach((unit, i) => {
    const drawn = answer.units.find(({ unit: number }) => Math.round(number) === i + 1) ?? answer.units[i];
    const crew = (drawn?.people ?? []).slice(0, 3).map((who, n) => enlist(one, unit, who, n));
    changeUnit(caseId, unit.id, (open) => {
      open.crew = crew.length ? crew : [enlist(one, unit, undefined, 0), enlist(one, unit, undefined, 1)];
      open.sign = drawn?.sign.trim().slice(0, 160);
      open.says = drawn?.says.trim().slice(0, 240);
    });
  });
}

type Drawn = z.infer<typeof Prepared>['units'][number]['people'][number];

/** A person of that force who stays in the world: they can be written to, and remember this. */
function enlist(one: Case, unit: Unit, who: Drawn | undefined, index: number): Responder {
  const customs = customsOf(one.country);
  const force = customs.forces[unit.force];
  const seed = `emergency:${unit.id}:${index}`;
  const base = persona(seed);
  const name = who?.name.trim().slice(0, 60) || base.name;
  const rank = who?.rank.trim().slice(0, 40) || force.officer;
  const badge = who?.badge.trim().slice(0, 20) || String(1000 + (hash(seed) % 8999));
  const org = filled(force.name, one.place);
  const r = rng(seed);
  const actor: Actor = {
    ...base,
    id: `emergency_${base.id}`,
    name,
    avatarUrl: undefined,
    handles: { phone: simulatedPhoneNumber(seed) },
    headline: `${rank}, ${org}`,
    occupation: `${rank}, ${org}, service number ${badge}`,
    location: one.place.city,
    voice: who?.temper.trim().slice(0, 200) || 'short, factual, used to people who are upset',
    age: { young: r.int(22, 31), middle: r.int(32, 47), older: r.int(48, 59) }[who?.age ?? 'middle'],
    interests: []
  };
  const known = rememberActor(actor);
  return {
    actorId: known.id,
    name,
    rank,
    badge,
    presents: who?.presents ?? 'neutral',
    age: who?.age ?? 'middle'
  };
}

/* ------------------------------------------------------- arriving -------------------------------------------------- */

/** Nobody stays at a shut door for ever: longer when life is at stake. */
const PATIENCE: Record<Priority, Ms> = { immediate: 25 * MINUTE, soon: 15 * MINUTE, when_free: 10 * MINUTE };

const titleOf = (force: Force): string =>
  ({ police: 'The police are here', fire: 'The fire brigade is here', ambulance: 'The ambulance is here' })[
    force
  ];

const ROLE: Record<Force, string> = {
  police: 'the police officer',
  fire: 'the firefighter',
  ambulance: 'the paramedic'
};

export const situationOf = (one: Case, unit: Unit): string =>
  [
    `${unit.name} of ${filled(customsOf(one.country).forces[unit.force].name, one.place)}, ${unit.crew.map(({ rank, name, badge }) => `${rank} ${name} (${badge})`).join(' and ')}. They were sent because of an emergency call from ${playerName()}'s phone. Told by the control room: ${unit.why}`,
    one.what && `Reported on the phone: ${one.what}`,
    one.lines.length > 0 &&
      `The end of that call: ${one.lines
        .slice(-6)
        .map(({ from, text }) => `${from === 'player' ? 'caller' : 'control room'}: "${text}"`)
        .join(' ')}`,
    `What is really there, which they do not know until they look, ask or are shown: ${one.truth}`,
    one.found === 'invented' &&
      'There is nothing and there never was. They notice that things do not fit and ask until it is clear. Making them come for nothing on purpose is an offence, and they treat it as one.',
    `Misuse here: ${customsOf(one.country).misuse}`,
    one.log.length > 2 &&
      `So far: ${one.log
        .slice(-4)
        .map(({ text }) => text)
        .join(' ')}`,
    'They do their job in the order that job has: make sure nobody is in danger, look, ask one question at a time and write it down, then decide. They ask for a name and an ID, look around where they may, and tell people to stand back. They enter or search a home only when they are let in, when somebody inside is in danger, or with a warrant. They are busy, have seen this before, and do not flatter. They can be wrong, impatient or kind. They do not hurt anybody for show, and they never make up findings that contradict what is really there.',
    unit.force === 'ambulance' &&
      Object.values(emergency.get().card).some(Boolean) &&
      `The emergency information on ${playerName()}'s phone, which they can read: ${Object.entries(
        emergency.get().card
      )
        .filter(([, value]) => value)
        .map(([key, value]) => `${key} ${oneLine(value)}`)
        .join(', ')}.`,
    unit.force === 'ambulance' &&
      'The crew treats people and says what it does in plain words, without describing injuries in detail. If somebody has to go to hospital they say so, and an adult who is clear in the head may refuse.',
    unit.force === 'fire' &&
      'The crew takes command of the place: everybody out first, then they look, put out, air, switch off what is dangerous. The officer decides when people may go back in.',
    'When their job is done they tell the player the result and what comes next, and go.'
  ]
    .filter(Boolean)
    .join('\n');

async function arrive(caseId: Id, unitId: Id, waited: Ms): Promise<void | { retryIn: Ms }> {
  const before = caseOf(caseId);
  const planned = before?.units.find(({ id }) => id === unitId);
  if (!before || !planned || planned.status !== 'on_the_way') return;
  if (!planned.crew.length || !before.truth) {
    // Without Claude nobody can come. They are still on their way, and arrive when there are people again.
    if (!brainAvailable('react')) return { retryIn: 5 * MINUTE };
    try {
      await prepare(caseId);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem !== 'refused') return { retryIn: MINUTE };
    }
  }
  const one = caseOf(caseId);
  const unit = one?.units.find(({ id }) => id === unitId);
  const outside = tryService('outside');
  if (!one || !unit || !outside || unit.status !== 'on_the_way') return;
  if (!unit.crew.length)
    changeUnit(caseId, unitId, (open) => {
      open.crew = [enlist(one, unit, undefined, 0), enlist(one, unit, undefined, 1)];
    });
  const ready = caseOf(caseId)?.units.find(({ id }) => id === unitId) ?? unit;
  const sign =
    ready.sign ||
    (one.place.kind === 'home'
      ? 'Somebody knocks at the door.'
      : `The ${ready.name.toLowerCase()} pulls up.`);
  changeUnit(caseId, unitId, (open) => {
    open.status = 'there';
    open.arrivesAt = Math.min(open.arrivesAt, clock.now());
  });
  change(caseId, (open) => void open.log.push({ at: clock.now(), text: `${ready.name} arrived.` }));
  const visit = outside.arrive({
    kind: 'emergency',
    title: titleOf(ready.force),
    place: one.place,
    // Whoever skipped ahead still finds them there: they came a moment ago for somebody who was not looking.
    until: clock.now() + Math.max(8 * MINUTE, PATIENCE[ready.priority] - Math.min(waited, 10 * MINUTE)),
    withIds: ready.crew.map(({ actorId }) => actorId),
    situation: situationOf(caseOf(caseId) ?? one, ready),
    ref: `${caseId}:${unitId}`,
    arrival: {
      sign,
      says: ready.says ?? '',
      by: ready.crew[0].actorId,
      people: Object.fromEntries(
        ready.crew.map(({ actorId, presents, age, rank }, i) => [
          actorId,
          {
            role: i ? `the other ${ROLE[ready.force].slice(4)}` : ROLE[ready.force],
            agenda: `${rank}. Does the job, wants to know what is true here.`,
            presents,
            age,
            outfit: ready.force === 'fire' ? 'hi_vis' : ready.force === 'ambulance' ? 'medic' : 'police'
          }
        ])
      ),
      suggestions: one.suggestions ?? []
    }
  });
  changeUnit(caseId, unitId, (open) => void (open.visitId = visit.id));
  stirNeighbours(one, ready);
}

/** A siren in the street is seen by everybody who lives there. */
function stirNeighbours(one: Case, unit: Unit): void {
  if (one.place.kind !== 'home' || !unit.siren) return;
  const ids = (tryService('locality')?.neighbours() ?? []).map(({ id }) => id);
  if (!ids.length) return;
  const about = `${unit.name} with lights and siren stands in front of ${playerName()}'s home. Nobody in the street knows why.`;
  record({ text: about, who: ids, weight: 0.25, key: `emergency:street:${one.id}` });
  tryService('agency')?.stir({
    actorIds: chaos.pick([ids.slice(0, 2), ids.slice(1, 3)]),
    about,
    within: 2 * HOUR
  });
}

export const unitOf = (ref: string | undefined): { one: Case; unit: Unit } | undefined => {
  const [caseId, unitId] = (ref ?? '').split(':');
  const one = caseOf(caseId);
  const unit = one?.units.find(({ id }) => id === unitId);
  return one && unit ? { one, unit } : undefined;
};

export function startUnits(): Unsubscribe[] {
  return [
    onTask('emergency.prepare', async ({ caseId }) => {
      if (!brainAvailable('react')) return;
      try {
        await prepare(caseId);
      } catch (error) {
        // They are asked again at the door.
        if (!(error instanceof BrainError)) throw error;
      }
    }),
    onTask('emergency.arrive', ({ caseId, unitId }, task) => arrive(caseId, unitId, waitedFor(task))),
    onTask('emergency.near', ({ caseId, unitId }, task) => {
      const one = caseOf(caseId);
      const unit = one?.units.find(({ id }) => id === unitId);
      const place = tryService('outside')?.whereabouts().place;
      if (!one || unit?.status !== 'on_the_way' || waitedFor(task) > MINUTE) return;
      if (!place || metresBetween(place, one.place) > 400) return;
      changeUnit(caseId, unitId, (open) => void (open.heard = true));
      notify({
        appId: 'outside',
        title: 'A siren in the street',
        body: `It comes closer. ${unit.name} from ${unit.from.name || 'the station'}.`,
        path: '/',
        group: `emergency:${unitId}`
      });
    }),
    keepPace((within) => {
      const now = clock.now();
      for (const one of emergency.get().cases)
        for (const unit of one.units)
          if (unit.status === 'on_the_way' && unit.arrivesAt > now + quick(within) + 5 * SECOND) {
            changeUnit(one.id, unit.id, (open) => void (open.arrivesAt = now + quick(within)));
            const sooner = caseOf(one.id)?.units.find(({ id }) => id === unit.id);
            if (sooner) plan(one.id, sooner);
          }
    })
  ];
}
