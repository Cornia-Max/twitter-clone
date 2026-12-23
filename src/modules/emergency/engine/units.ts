import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp, hash, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { followSpeed, holdTime } from '@/kernel/time';
import { rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { record } from '@/world/journal';
import { keepPace, replyTime } from '@/world/pace';
import { persona } from '@/world/personas';
import { playerName, simulatedPhoneNumber } from '@/world/player';
import { wordFor } from '@/world/police';
import { customsOf, forceAt } from './customs';
import { publicTrouble, truthAbout } from './facts';
import { caseOf, change, changeUnit, emergency, stillTalking } from './state';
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

/** Where they are on the road this moment. */
function whereNow(unit: Unit): { lat: number; lon: number } {
  const share = clamp((clock.now() - unit.sentAt) / Math.max(1, unit.arrivesAt - unit.sentAt), 0, 1);
  const { path, from, to } = unit;
  if (path && path.length > 1) {
    const [lon, lat] = path[Math.round(share * (path.length - 1))];
    return { lat, lon };
  }
  return { lat: from.lat + (to.lat - from.lat) * share, lon: from.lon + (to.lon - from.lon) * share };
}

/** The place has turned out to be another one: whoever is on the way gets the new address by radio. */
export function redirect(caseId: Id, quietly = false): void {
  const one = caseOf(caseId);
  for (const unit of one?.units ?? []) {
    if (!one || unit.status !== 'on_the_way' || metresBetween(unit.to, one.place) < 40) continue;
    const now = clock.now();
    const at = whereNow(unit);
    const within = replyTime();
    const asPlanned = Math.max(MINUTE, unit.arrivesAt - now);
    changeUnit(caseId, unit.id, (open) => {
      open.to = one.place;
      open.from = { name: unit.from.name, ...at };
      open.path = undefined;
      open.sentAt = now;
      open.arrivesAt = now + (within === null ? asPlanned : Math.min(asPlanned, quick(within)));
    });
    if (!quietly)
      change(
        caseId,
        (open) => void open.log.push({ at: now, text: `${unit.name} sent on to ${one.place.name}.` })
      );
    const sent = caseOf(caseId)?.units.find(({ id }) => id === unit.id);
    if (!sent) continue;
    plan(caseId, sent);
    void drawRoute(caseId, sent, sent.from.name ? sent.from : undefined);
  }
}

/** Which station they come from, and along which streets. The clock stays as it is: they were out on the road already. */
async function drawRoute(caseId: Id, unit: Unit, start?: Unit['from']): Promise<void> {
  const base = start ?? (await baseOf(unit.force, unit.to));
  const way = await tryService('outside')?.drive(base, unit.to);
  // They were sent somewhere else while the map was being asked.
  if (caseOf(caseId)?.units.find(({ id }) => id === unit.id)?.to.lat !== unit.to.lat) return;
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

/** Everybody stops where they are, because the caller may have meant their real life. */
export function hold(caseId: Id): void {
  for (const unit of caseOf(caseId)?.units ?? []) {
    if (unit.status !== 'on_the_way') continue;
    cancelTask(arriveKey(unit.id));
    cancelTask(nearKey(unit.id));
    changeUnit(caseId, unit.id, (open) => {
      open.status = 'called_off';
      open.held = true;
    });
  }
}

/** It was for the game: nobody has to be sent again. */
export function goOn(caseId: Id): void {
  for (const unit of caseOf(caseId)?.units ?? []) {
    if (!unit.held) continue;
    changeUnit(caseId, unit.id, (open) => {
      delete open.held;
      open.status = 'on_the_way';
      open.arrivesAt = Math.max(open.arrivesAt, clock.now() + 50 * SECOND);
    });
    const now = caseOf(caseId)?.units.find(({ id }) => id === unit.id);
    if (now) plan(caseId, now);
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
- The caller lives in this world and tells their own life. Whoever they said is there with them, or was hurt, exists, has that name and is there, or has a plain reason to be somewhere else by now. What they said they saw, heard, felt or did themself happened that way (call them the caller, never he or she): whoever was hit by a stranger did not trip, and a man who stood in the yard was a man. Never explain it away. The caller is the player. Never give them a partner, a child, a visitor or another victim they did not speak of: if they said nothing about it, they are there alone, and what threatened them came from outside.
- What you decide is the rest: who it was, why, what is missing, how bad it is, what can still be seen. By <chance>, from 1 to 100, and by common sense, never by what the caller wishes. 1 to 25: if they only heard, smelled or suspected something, it had a harmless reason that anybody could have taken for the real thing; if they were there, it was over fast and did little harm. 26 to 60: less than they feared, with traces that can be looked at. 61 to 90: about as bad as they said, though it is over, or whoever did it has gone. 91 to 100: still going on when the crew arrives.
- <about> is a word drawn by lot: when something is still open, the reason behind it has to do with it in some way, however loosely. It bends to what the caller said, never the other way round. Nothing that happens there is like anything in <earlier>.
- Only when <call> says that the control room took it for a prank, nothing of it has to be true: then found is invented.
- Make it concrete enough to look at: what stands where, what is missing, what a neighbour saw, what the lock looks like. Small and believable. Nobody dies because of chance alone, no gore, nobody is tortured, no children hurt.
- found: as_told, partly, nothing (an honest mistake, or gone without a trace), invented (made up, only after a prank).

WHO COMES
- For every unit in <units> two people (three for a fire engine) with the names, ranks and temper this place would have, tired, curt, kind, ambitious, bored: two different ones each time. All of them invented. Badge or service number as that force writes it.
- sign: what the player hears or sees in the moment they get there, before a word, one short sentence. In a home the player is inside behind the shut door: a knock, the bell, an engine, steps outside, blue light on the wall. Never what the crew hears or sees. Else the player stands in the open. says: the first words of the first of them, as that force says them. A quiet matter is a normal knock and not a shout. Nobody knows whether the caller is a man or a woman: no sir, no madam.
- agenda: what this one wants out of the visit and would not say.
- suggestions come first, before you have thought about what is there: three things the player could say or do in the moment they arrive, in the player's own words, at most eight words, one of them uncomfortable for the crew. The player knows what they said in <call> and nothing else. They believe it, and never take it back, call it a mistake or name another reason for it. No detail that is not in <call>: no door, room, object or name they did not mention. It is the caller speaking to the crew, never the crew's question.`;

const preparedSchema = (prank: boolean) =>
  z.object({
    suggestions: z
      .array(z.string())
      .describe(
        'three lines the player could say to the crew that has just arrived, spoken by the player, at most eight words each, in the manner of "He ran off that way." or "What took you so long?"; no advice, no instructions'
      ),
    truth: z.string().describe('what is really there, two to four plain sentences, for the crew to discover'),
    // Nobody is taken for a liar by the roll of a dice.
    found: z.enum(['as_told', 'partly', 'nothing', ...(prank ? (['invented'] as const) : [])]),
    units: z.array(
      z.object({
        unit: z.number().describe('its number in <units>'),
        sign: z
          .string()
          .describe(
            'what the player hears or sees, a sentence in the manner of "Three hard knocks, then nothing."'
          ),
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
    )
  });

const calls = (one: Case): string =>
  one.lines
    .slice(-24)
    .map(
      ({ from, text }) =>
        `${from === 'player' ? 'Caller' : from === 'actor' ? 'Control room' : '(line)'}: ${quoted(text)}`
    )
    .join('\n');

const EVERYDAY = new Set([
  'there',
  'their',
  'about',
  'where',
  'which',
  'after',
  'before',
  'still',
  'think',
  'because'
]);

/**
 * Whoever invents what is there also writes the player's three lines, and lets slip what the player cannot know yet.
 * A line may use no telling word that is in the truth and was never spoken on the phone.
 */
export function givesAway(line: string, truth: string, spoken: string): boolean {
  const [there, said] = [truth.toLowerCase(), spoken.toLowerCase()];
  const words = line.toLowerCase().match(/\p{L}{5,}/gu) ?? [];
  return words.some((word) => !EVERYDAY.has(word) && there.includes(word) && !said.includes(word));
}

/** Left alone, Haiku finds the same reason behind every broken window. */
const REASONS = [
  'money owed',
  'a former tenant',
  'drink',
  'the weather',
  'a lost key',
  'jealousy',
  'a delivery',
  'an animal',
  'a dare',
  'old wiring',
  'a family quarrel',
  'a wrong address',
  'work next door',
  'a stolen car',
  'hunger',
  'a phone',
  'tools',
  'a party',
  'illness',
  'somebody known to the police',
  'a ladder',
  'the neighbours',
  'a bicycle',
  'homesickness',
  'a bet',
  'copper pipes',
  'medicine',
  'somebody asleep',
  'a jacket left behind',
  'a grudge'
];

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
  const chance = one.belief === 'prank' ? chaos.int(1, 30) : chaos.int(1, 100);
  const known = truthAbout(one);
  const answer = await brain.json({
    task: 'emergency.prepare',
    lane: 'react',
    system: PREPARE,
    schema: preparedSchema(one.belief === 'prank'),
    maxTokens: 1800,
    prompt: [
      worldBrief({ news: 0 }),
      `<place>\n${[one.place.name, one.place.address, one.place.city, one.place.country].filter(Boolean).join(', ')}${one.where ? `. The caller said: ${oneLine(one.where)}` : ''}\n</place>`,
      `<reported>\n${oneLine(one.what || 'Nothing was said.')}\n</reported>`,
      `<call>\n${calls(one) || '(nobody spoke)'}${one.belief === 'prank' ? '\n(The control room took it for a prank.)' : ''}\n</call>`,
      `<known>\n${known}\n</known>`,
      one.truth
        ? `<settled>\nAlready found out there, keep it: ${one.truth}\n</settled>`
        : `<chance>${chance}</chance>\n<about>${chaos.pick(REASONS)}</about>\n<earlier>\n${
            emergency
              .get()
              .cases.flatMap(({ id, truth }) =>
                truth && id !== caseId ? `- ${oneLine(truth.slice(0, 200))}` : []
              )
              .slice(0, 4)
              .join('\n') || '(nothing yet)'
          }\n</earlier>`,
      `<units>\n${bare
        .map(
          ({ force, name, priority, why }, i) =>
            `${i + 1}. ${name} of ${forceAt(force, one.country, one.place).name}, ${priority.replace('_', ' ')}. Told: ${oneLine(why)}`
        )
        .join('\n')}\n</units>`
    ].join('\n')
  });
  change(caseId, (open) => {
    if (!open.truth) {
      open.truth = answer.truth.trim().slice(0, 900);
      open.found = answer.found;
    }
    // Whoever comes later knows from the radio what was found. The player does not.
    open.suggestions ??= answer.suggestions
      .map((text) => text.trim())
      .filter((text) => text && text.length < 70)
      .filter((text) => !givesAway(text, open.truth ?? '', `${one.what} ${calls(one)}`))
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

type Drawn = z.infer<ReturnType<typeof preparedSchema>>['units'][number]['people'][number];

/** A person of that force who stays in the world: they can be written to, and remember this. */
function enlist(one: Case, unit: Unit, who: Drawn | undefined, index: number): Responder {
  const force = forceAt(unit.force, one.country, one.place);
  const seed = `emergency:${unit.id}:${index}`;
  const base = persona(seed);
  const name = who?.name.trim().slice(0, 60) || base.name;
  const rank = who?.rank.trim().slice(0, 40) || wordFor(force.officer, who?.presents);
  const badge = who?.badge.trim().slice(0, 20) || String(1000 + (hash(seed) % 8999));
  const org = force.name;
  const r = rng(seed);
  const actor: Actor = {
    ...base,
    id: `emergency_${base.id}`,
    name,
    avatarUrl: undefined,
    handles: { phone: simulatedPhoneNumber(seed) },
    headline: `${rank}, ${org}`,
    occupation: `${rank}, ${org}, ${one.country === 'US' ? 'badge' : 'service'} number ${badge}`,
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

/** Who else is there because of this, so that nobody waits for somebody who stands next to them. */
const others = (one: Case, unit: Unit): string | false => {
  const also = one.units.filter(
    ({ id, status }) => id !== unit.id && (status === 'there' || status === 'on_the_way')
  );
  return (
    also.length > 0 &&
    `Sent to the same place: ${also
      .map(({ name, crew, status, arrivesAt }) =>
        status === 'there'
          ? `${name}, here already${crew.length ? ` (${crew.map(({ rank, name: who }) => `${rank} ${who}`).join(', ')})` : ''}`
          : `${name}, about ${Math.max(1, Math.round((arrivesAt - clock.now()) / MINUTE))} minutes away`
      )
      .join('; ')}. Everybody does the part of their own service and leaves the rest to the others.`
  );
};

export const situationOf = (one: Case, unit: Unit): string =>
  [
    `${unit.name} of ${forceAt(unit.force, one.country, one.place).name}, ${unit.crew.map(({ rank, name, badge }) => `${rank} ${name} (${one.country === 'US' ? 'badge' : 'service'} number ${badge})`).join(' and ')}. Whoever is asked gives name and number exactly like that. They were sent because of an emergency call from ${playerName()}'s phone. Told by the control room: ${unit.why}`,
    one.what && `Reported on the phone: ${one.what}`,
    one.lines.length > 0 &&
      `The end of that call: ${one.lines
        .slice(-6)
        .map(({ from, text }) => `${from === 'player' ? 'caller' : 'control room'}: "${text}"`)
        .join(' ')}`,
    `What is really there, which they do not know until they look, ask or are shown: ${one.truth}`,
    ...(one.found === 'invented' || one.belief === 'prank'
      ? [
          one.found === 'invented' &&
            'There is nothing and there never was. They notice that things do not fit and ask until it is clear. Making them come for nothing on purpose is an offence, and they treat it as one.',
          `Misuse here: ${customsOf(one.country).misuse}`
        ]
      : [
          'The caller rang in good faith. If it turns out harmless or different, the crew says so, explains what it was and is glad it is not worse: no reproach, no warning, no fine, no arrest for having called.'
        ]),
    others(one, unit),
    one.log.length > 2 &&
      `So far: ${one.log
        .slice(-4)
        .map(({ text }) => text)
        .join(' ')}`,
    'They do their job in the order that job has: make sure nobody is in danger, look, ask one question at a time and write it down, then decide. They ask for a name and an ID, look around where they may, and tell people to stand back. They enter or search a home only when they are let in, when somebody inside is in danger, or with a warrant. They do not ask for the same thing a third time: when somebody will not open and has said twice that all is well, they decide, and the scene ends. Either they see or hear a real sign that somebody is in danger and go in, or they note the refusal, leave a card and go. They do not know whether the caller is a man or a woman: they use the name, never sir or madam, Mr or Ms. They are busy, have seen this before, and do not flatter. They can be wrong, impatient or kind. They do not hurt anybody for show, and they never make up findings that contradict what is really there.',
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

/** Cars that have stopped at the player's door while Claude still works out who gets out. */
const pullingUp = new Map<Id, { name: string; at: Case['place'] }>();

/** The moment they are there is the moment the player is needed, however long the answer takes. */
async function pullUp(caseId: Id, unitId: Id, waited: Ms): Promise<void | { retryIn: Ms }> {
  const one = caseOf(caseId);
  const unit = one?.units.find(({ id }) => id === unitId);
  if (one && unit?.status === 'on_the_way') pullingUp.set(unitId, { name: unit.name, at: one.place });
  followSpeed();
  try {
    return await arrive(caseId, unitId, waited);
  } finally {
    pullingUp.delete(unitId);
    followSpeed();
  }
}

function atTheDoor(): { why: string } | null {
  if (!pullingUp.size) return null;
  const here = tryService('outside')?.whereabouts();
  for (const { name, at } of pullingUp.values())
    if (here && !here.travellingTo && metresBetween(here.place, at) < 400)
      return { why: `${name} stops where you are` };
  return null;
}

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
      // The caller may still say what matters most. They are only asked for at the last moment.
      const first = Math.min(
        ...(caseOf(caseId)?.units ?? []).flatMap(({ status, arrivesAt }) =>
          status === 'on_the_way' ? arrivesAt : []
        )
      );
      const left = first - clock.now() - 25 * SECOND;
      if (stillTalking(caseId) && left > 5 * SECOND) return { retryIn: Math.min(left, 15 * SECOND) };
      try {
        await prepare(caseId);
      } catch (error) {
        // They are asked again at the door.
        if (!(error instanceof BrainError)) throw error;
      }
    }),
    onTask('emergency.arrive', ({ caseId, unitId }, task) => pullUp(caseId, unitId, waitedFor(task))),
    holdTime('emergency', atTheDoor),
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
