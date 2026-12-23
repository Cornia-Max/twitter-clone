import { brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { getActor, noteAbout, rememberActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { notify, receiveSms } from '@/world/comms';
import { record } from '@/world/journal';
import { localName } from '@/world/local-names';
import { usd } from '@/world/money';
import { fullName, persona } from '@/world/personas';
import { playerName, simulatedPhoneNumber } from '@/world/player';
import { atHome, ringPlayer } from '@/world/ringing';
import { APP } from './app';
import { homePlace, lootAtHome, meetNeighbours } from './home';
import { thinkLater, thinkVisit } from './mind';
import { guardOn } from './protect';
import { homeRisk, sentAway, siteRisk } from './risk';
import { crime, editTheft, has, log, theftById } from './state';
import type {} from '@/contracts/security';
import type {} from '@/modules/shopping/amazon/engine/orders';
import type { GeoPlace, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { StolenThing, Target, Theft } from '@/contracts/crime';
import type { Loot } from './home';
import type { VisitAnswer } from './mind';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** `roll`: where in 0..1 the dice of that day fell. Looked at again when the night comes. */
    'crime.visit': { target: Target; placeId?: Id; roll: number };
    'crime.known': { theftId: Id; how: 'camera' | 'neighbour' | 'self' };
    'crime.later': { theftId: Id };
  }
}

const day = (at: Ms): string =>
  inHomeTime(at, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ----------------------------------------------------- how likely ------------------------------------------------- */

export function riskAtHome(at: Ms = clock.now()): number {
  const place = homePlace();
  if (!place) return 0;
  const { seen, gear, service, thefts } = crime.get();
  const last = thefts.findLast(({ target }) => target === 'home');
  return homeRisk({
    at,
    country: place.countryCode,
    worth: lootAtHome().reduce((sum, { valueCents }) => sum + valueCents, 0) / 100,
    seen,
    gear,
    service: service?.kind,
    broken: Boolean(last?.broken),
    lastAt: last?.at
  });
}
const riskAtSite = (projectId: Id): number => {
  const book = tryService('property')?.book();
  const project = book?.projects[projectId];
  const holding = project && book?.holdings[project.holdingId];
  return project?.stage === 'building' && holding
    ? siteRisk(holding.listing.place.countryCode, project.plan.security)
    : 0;
};
/** Rolls one night in advance. The dice are cast now, whether it was enough is looked at when the night comes. */
export function planNight(evening: Ms): void {
  const place = homePlace();
  if (!place) return;
  const date = new Date(evening).toLocaleDateString('sv-SE', { timeZone: place.timezone });
  const r = rng(`night:${place.lat}:${date}`);
  const at = atHome(date, 0, 0) + r.float(0.7, 4.6) * HOUR;
  const roll = r.next();
  if (roll < 0.02) schedule('crime.visit', { target: 'home', roll }, { at, key: `crime:home:${date}` });
  for (const project of Object.values(tryService('property')?.book().projects ?? {})) {
    const mine = rng(`night:${project.id}:${date}`).next();
    if (project.stage === 'building' && mine < 0.02)
      schedule(
        'crime.visit',
        { target: 'site', placeId: project.id, roll: mine },
        { at, key: `crime:${project.id}:${date}` }
      );
  }
}

/* ----------------------------------------------------- the night -------------------------------------------------- */

const clean = (text: string, most = 300): string => oneLine(text).slice(0, most);

/** Without anybody to ask: what is there, and no story. */
const plain = (loot: Loot[], leaves: boolean): VisitAnswer => ({
  name: '',
  who: 'Somebody from the area. Nothing else is known.',
  voice: 'short',
  takes: leaves ? [] : loot.slice(0, 2).map(({ id }) => id),
  found: leaves
    ? 'The lock of the front door is damaged. Nothing is missing.'
    : 'The front door is damaged and stands open.',
  traces: 'nothing',
  face: 'covered',
  moments: [
    { after: 0, text: 'Person at the front door' },
    { after: 6, text: 'Person leaves' }
  ],
  neighbour_words: 'Morning. Your front door is open and the frame is broken. Is everything ok?'
});

const SITE_LOOT: Loot[] = [
  {
    id: 'k1',
    title: 'Two drums of copper cable',
    valueCents: 9_400_00,
    size: 'heavy, needs two people and a truck'
  },
  { id: 'k2', title: 'Copper earthing bars', valueCents: 2_600_00, size: 'one person can carry them' },
  { id: 'k3', title: 'Power tools of the crew', valueCents: 1_900_00, size: 'fits in a bag' }
];

onTask('crime.visit', async ({ target, placeId, roll }, task) => {
  const { at } = task;
  if (crime.get().quiet || crime.get().thefts.some((theft) => theft.at === at)) return;
  const site = target === 'site' && placeId ? tryService('property')?.book().projects[placeId] : undefined;
  const place = site ? tryService('property')?.book().holdings[site.holdingId]?.listing.place : homePlace();
  if (!place || roll >= (site ? riskAtSite(site.id) : target === 'home' ? riskAtHome(at) : 0) / 365) return;
  const loot = site ? SITE_LOOT : lootAtHome();
  const r = rng(`visit:${at}`);
  const { gear, seen } = crime.get();
  const where = tryService('outside')?.whereabouts();
  const playerHome = !site && (!where || (where.place.kind === 'home' && !where.travellingTo));
  const guard = site ? null : guardOn(at);
  const leaves =
    !loot.length ||
    r.chance(
      site
        ? { fence: 0.15, cameras: 0.35, guards: 0.8 }[site.plan.security]
        : sentAway(gear, guard, playerHome)
    );
  const minutes = leaves ? r.int(2, 5) : has('alarm') && !site ? r.int(4, 8) : r.int(9, 34);
  if (!site) await meetNeighbours();
  const people = tryService('locality')?.neighbours() ?? [];
  const neighbour = r.pick(people.length ? people : [undefined]);
  const actor = neighbour && getActor(neighbour.id);

  let answer = plain(loot, leaves);
  if (brainAvailable('react'))
    try {
      answer = await thinkVisit(
        [
          worldBrief({ news: 0, at }),
          `<place>\n${site ? `A building site of the player, "${site.name}", nobody lives there. Security: ${site.plan.security}.` : `The player's home`} in ${place.city}, ${place.country}. ${day(at)}. They are there about ${minutes} minutes. ${playerHome ? 'The player is at home and asleep, in another room.' : 'Nobody is home.'}\n</place>`,
          `<there>\n${loot.map(({ id, title, valueCents, size }) => `${id}: ${title}, worth about ${usd(valueCents)}, ${size}`).join('\n')}\n</there>`,
          `<against>\n${site ? site.plan.security : [...new Set(gear.map(({ kind }) => kind))].filter((kind) => ['lock', 'light', 'camera', 'alarm'].includes(kind)).join(', ') || 'an ordinary door, nothing else'}${guard ? `, a night guard who is ${guard}` : ''}\n</against>`,
          `<known>\n${
            seen
              .filter((one) => at - one.at < 90 * DAY)
              .slice(-4)
              .map(({ text }) => `- ${clean(text, 180)}`)
              .join('\n') || 'Nothing about what stands there was public.'
          }\n</known>`,
          `<outcome>${leaves ? 'They leave with nothing.' : 'They get away with something.'}</outcome>`,
          `<neighbour>${actor ? `${actor.name}, ${neighbour.role}. ${oneLine(actor.voice)}` : 'an older person from next door, polite'}</neighbour>`
        ].join('\n')
      );
    } catch (error) {
      const given = error instanceof BrainError && error.problem === 'refused';
      if (!given && waitedFor(task) < 2 * DAY) return { retryIn: 20 * MINUTE };
    }
  else if (waitedFor(task) < 2 * DAY) return { retryIn: 20 * MINUTE };

  const wanted = loot.filter(({ id }) => answer.takes.includes(id));
  const taken = leaves ? [] : wanted.length ? wanted : loot.slice(-1);
  await happen({
    at,
    target,
    site: site && { id: site.id, name: site.name },
    place,
    minutes,
    answer,
    taken,
    neighbour
  });
});

async function happen(input: {
  at: Ms;
  target: Target;
  site?: { id: Id; name: string };
  place: GeoPlace;
  minutes: number;
  answer: VisitAnswer;
  taken: Loot[];
  neighbour?: { id: Id; role: string };
}): Promise<void> {
  const { at, target, site, place, minutes, answer, taken, neighbour } = input;
  const id = newId('theft');
  const center = tryService('datacenter');
  // What was on the disks, by name only: whoever has them may have looked.
  const files: string[] = [];
  for (const { machineId, encrypted } of taken) {
    const node = !encrypted && machineId ? center?.nodes().find((one) => one.id === machineId) : undefined;
    if (node)
      files.push(
        ...(await vfs.tree(node.volume).catch(() => []))
          .filter(
            ({ type, path }) =>
              type === 'file' && !/\/(node_modules|\.git|\.cache|usr|etc|proc|lib)\//.test(path)
          )
          .slice(0, 12)
          .map(({ path }) => path)
      );
  }
  const base = persona(`thief:${id}`);
  const name = clean(answer.name, 50) || localName(id, place.countryCode)?.name || fullName(`thief:${id}`);
  const thief = rememberActor({
    ...base,
    name,
    occupation: undefined,
    bio: undefined,
    headline: undefined,
    interests: [],
    voice: clean(answer.voice, 160) || base.voice,
    location: `${place.city}, ${place.country}`,
    handles: { phone: simulatedPhoneNumber(`thief:${id}`, place) }
  });
  noteAbout(
    thief.id,
    `Broke into ${site ? `the building site "${site.name}"` : 'the home'} of ${playerName()} on ${day(at)}. ${clean(answer.who, 300)} Nobody knows it was them, and they do not admit it easily.`,
    -5,
    5,
    at
  );

  const theft: Theft = {
    id,
    target,
    placeId: site?.id,
    placeName: site?.name ?? 'Home',
    place,
    at,
    minutes,
    outcome: taken.length ? 'taken' : 'left',
    taken: taken.map(({ machineId, title, valueCents, serial, encrypted, copied }): StolenThing => ({
      title,
      valueCents,
      ...(machineId && { machineId, serial, encrypted, copied })
    })),
    found: clean(answer.found),
    traces: clean(answer.traces),
    face: answer.face,
    secret: clean(
      `${name}. ${answer.who}${files.length ? ` Has the unencrypted disk with: ${files.join(', ')}` : ''}`,
      900
    ),
    thiefId: thief.id,
    moments: answer.moments
      .slice(0, 4)
      .map(({ after, text }) => ({ after: clamp(Math.round(after), 0, minutes), text: clean(text, 90) }))
      .sort((a, b) => a.after - b.after),
    neighbour: site
      ? undefined
      : {
          id: neighbour?.id,
          name: getActor(neighbour?.id ?? '')?.name ?? 'Neighbor',
          words: clean(answer.neighbour_words)
        },
    broken: true,
    ...(has('camera') && !site && tells() && { recorded: true }),
    later: []
  };
  crime.set((s) => {
    s.thefts.push(theft);
    s.bought = s.bought.filter(
      ({ title }) => !taken.some((thing) => title.startsWith(thing.title) && !thing.machineId)
    );
  });
  for (const { machineId } of taken) if (machineId) center?.steal?.(machineId, at + minutes * MINUTE);
  bus.emit('crime.theft', { theft });
  schedule('crime.later', { theftId: id }, { at: at + rng(`later:${id}`).float(3, 24) * DAY });

  if (site) {
    const what = theft.taken.map(({ title }) => title.toLowerCase()).join(' and ');
    if (what) tryService('property')?.robbed?.(site.id, { what, days: rng(id).int(6, 17), at });
    return void schedule('crime.known', { theftId: id, how: 'self' }, { at: at + 7 * HOUR });
  }
  watched(theft);
  const seenBy = tells();
  const morning = (ms: Ms): Ms =>
    atHome(new Date(ms).toLocaleDateString('sv-SE', { timeZone: place.timezone }), 6, 40);
  // The next morning: what happens in the evening is not found before it happened.
  const light = morning(at) > at + minutes * MINUTE ? morning(at) : morning(at + DAY);
  schedule(
    'crime.known',
    { theftId: id, how: seenBy ? 'camera' : 'neighbour' },
    { at: seenBy ? at + minutes * MINUTE : light + rng(id).float(0, 100) * MINUTE }
  );
}

/** Cameras and alarms tell the phone, as long as the router at home reaches anybody. */
const tells = (): boolean =>
  (has('camera') || has('alarm')) && !tryService('local')?.cutOff().includes('internet');

/** What the camera and the alarm make of it, as such devices put it. */
function watched(theft: Theft): void {
  if (!tells()) return;
  const { gear } = crime.get();
  const camera = gear.find(({ kind }) => kind === 'camera');
  const service = crime.get().service?.kind === 'alarm' ? crime.get().service : null;
  if (camera)
    theft.moments.forEach(({ after, text }, i) => {
      const at = theft.at + after * MINUTE;
      log({ kind: 'person', text, at, gearId: camera.id, theftId: theft.id });
      if (i < 2)
        notify({
          appId: APP,
          title: `${camera.view === 'room' ? 'Server room' : 'Front door'}: person seen`,
          body: text,
          path: `/camera/${camera.id}?at=${at}`,
          group: 'camera',
          at
        });
    });
  if (!has('alarm')) return;
  const at = theft.at + MINUTE;
  log({ kind: 'alarm', text: 'Alarm: front door opened', at, theftId: theft.id });
  notify({
    appId: APP,
    title: 'Alarm at home',
    body: 'Front door opened while the alarm was on.',
    path: '/security',
    group: 'alarm',
    at
  });
  if (service) callFrom(theft, service.firm);
}

/** The control room rings: a person reads what the panel says, and asks what to do. */
function callFrom(theft: Theft, firm: string): void {
  const operator = rememberActor({
    ...persona(`control:${firm}`),
    occupation: `Operator in the control room of ${firm}`,
    handles: { phone: simulatedPhoneNumber(`control:${firm}`, theft.place) }
  });
  ringPlayer({
    actorId: operator.id,
    as: { name: operator.name, role: 'control room' },
    subject: `${firm}: alarm at your home`,
    urgent: true,
    at: theft.at + 3 * MINUTE,
    why: `You work the night shift in the control room of ${firm}. The alarm at the home of ${playerName()} went off at ${inHomeTime(theft.at + MINUTE, { hour: 'numeric', minute: '2-digit' })}: front door opened. You ask whether it is them, whether they are safe, and whether they want you to pass it to the police. You see only the panel: door contact, and motion in the hall. Calm, by the checklist, under a minute.`
  });
}

/* ------------------------------------------------------ afterwards ------------------------------------------------ */

const list = (theft: Theft): string => theft.taken.map(({ title }) => title).join(', ');

export function find(theftId: Id, at: Ms = clock.now()): void {
  const theft = theftById(theftId);
  if (!theft || theft.knownAt) return;
  editTheft(theftId, (one) => void (one.knownAt = at));
  const machines = theft.taken.flatMap(({ machineId }) => machineId ?? []);
  if (machines.length) tryService('datacenter')?.writeOff?.(machines);
  const worth = theft.taken.reduce((sum, { valueCents }) => sum + valueCents, 0);
  if (theft.target !== 'site')
    log({
      kind: 'person',
      text: theft.outcome === 'taken' ? `Break-in. Gone: ${list(theft)}` : 'Somebody tried to break in',
      at,
      theftId
    });
  record({
    text:
      theft.outcome === 'taken'
        ? `Thieves broke into ${theft.target === 'site' ? `${playerName()}'s building site "${theft.placeName}"` : `${playerName()}'s home`} on ${day(theft.at)} and took ${list(theft)}, worth about ${usd(worth)}.`
        : `Somebody tried to break into ${theft.target === 'site' ? `the building site "${theft.placeName}"` : `${playerName()}'s home`} on ${day(theft.at)} and left with nothing.`,
    who: theft.neighbour?.id ? [theft.neighbour.id] : [],
    weight: theft.outcome === 'taken' ? 0.6 : 0.35,
    at,
    key: theftId
  });
}

onTask('crime.known', ({ theftId, how }, { at }) => {
  const theft = theftById(theftId);
  if (!theft || theft.knownAt) return;
  if (how === 'neighbour' && theft.neighbour) {
    const known = getActor(theft.neighbour.id ?? '');
    const who =
      known?.handles.phone && !known.relation.blockedPlayer
        ? known
        : rememberActor({
            ...persona(`nextdoor:${theft.place.lat}`),
            name:
              localName(`nextdoor:${theft.place.lat}`, theft.place.countryCode)?.name ?? fullName('nextdoor'),
            occupation: 'Lives next door to the player',
            handles: { phone: simulatedPhoneNumber(`nextdoor:${theft.place.lat}`, theft.place) }
          });
    noteAbout(
      who.id,
      `Saw on ${day(at)} that somebody had broken into ${playerName()}'s home, and wrote to them. What it looked like from outside: ${theft.found}`,
      1,
      3,
      at
    );
    receiveSms({
      thread: who.handles.phone!,
      threadName: who.name,
      actorId: who.id,
      body: theft.neighbour.words,
      at
    });
  }
  find(theftId, at);
});

/** What became of it, some days or weeks later. Mostly nothing. */
onTask('crime.later', async ({ theftId }, task) => {
  const theft = theftById(theftId);
  if (!theft || theft.later.length) return;
  if (!brainAvailable('react')) return waitedFor(task) > 14 * DAY ? undefined : { retryIn: HOUR };
  const reports = (tryService('emergency')?.reports() ?? []).filter(({ at }) => at >= theft.at);
  const disk = / Has the unencrypted disk with: (.+)$/.exec(theft.secret)?.[1];
  const possible = [
    'nothing',
    ...(theft.taken.length ? ['sale'] : []),
    'witness',
    ...(disk ? ['read'] : []),
    ...(reports.length && theft.face !== 'covered' ? ['arrest'] : [])
  ];
  try {
    const answer = await thinkLater(
      [
        worldBrief({ news: 0, at: task.at }),
        `<case>\n${day(theft.at)}, ${theft.placeName} in ${theft.place.city}. Taken: ${list(theft) || 'nothing'}.\nFound: ${theft.found}\nTraces: ${theft.traces} Face: ${theft.face}.\nWho it was: ${theft.secret}\nPolice: ${reports.length ? reports.map(({ ref, text }) => `report ${ref}: ${oneLine(text)}`).join('; ') : 'the owner has not reported it'}.\n</case>`,
        disk && `<files>${disk}</files>`,
        `<possible>${possible.join(', ')}</possible>`,
        `<luck>${rng(`luck:${theftId}`).int(1, 100)}</luck>`
      ]
        .filter(Boolean)
        .join('\n')
    );
    const turn = possible.includes(answer.turn) ? answer.turn : 'nothing';
    editTheft(
      theftId,
      (one) => void one.later.push({ at: task.at, text: clean(answer.fact, 400), secret: turn !== 'arrest' })
    );
    const { contact } = answer;
    if (turn === 'nothing' || !contact) return;
    const seed = `later:${theftId}`;
    const actor = rememberActor({
      ...persona(seed),
      name: clean(contact.name, 50),
      occupation: clean(contact.role, 90),
      bio: undefined,
      voice: clean(contact.voice, 160),
      location: `${theft.place.city}, ${theft.place.country}`,
      handles: { phone: simulatedPhoneNumber(seed, theft.place) }
    });
    noteAbout(
      actor.id,
      `${clean(contact.knows, 400)} What is true: ${clean(answer.fact, 300)}`,
      0,
      5,
      task.at
    );
    receiveSms({
      thread: actor.handles.phone!,
      threadName: actor.handles.phone,
      actorId: actor.id,
      body: clean(contact.text, 400),
      at: Math.max(task.at, theft.knownAt ?? task.at)
    });
    if (turn === 'arrest')
      record({
        text: `${clean(answer.fact, 300)} (break-in at ${playerName()}'s ${theft.placeName})`,
        weight: 0.5,
        at: task.at
      });
  } catch (error) {
    if (error instanceof BrainError && error.problem === 'refused')
      return editTheft(
        theftId,
        (one) => void one.later.push({ at: task.at, text: 'No trace.', secret: true })
      );
    if (waitedFor(task) < 14 * DAY) return { retryIn: HOUR };
  }
});

/* ---------------------------------------------------- what others see --------------------------------------------- */

export function look({ kind, id }: { kind: string; id?: string }): string[] {
  const mine = crime
    .get()
    .thefts.filter(
      ({ target, placeId, broken, at }) =>
        broken &&
        at <= clock.now() &&
        (target === 'home' ? kind === 'home' : placeId !== undefined && placeId === id)
    )
    .slice(-1);
  // Whoever stands in front of the open door does not have to be told.
  for (const theft of mine) if (!theft.knownAt) queueMicrotask(() => find(theft.id));
  return [
    ...mine.map(
      (theft) =>
        `There was a break-in here on ${day(theft.at)}, and nobody has cleaned up or repaired it. ${theft.found}${
          theft.taken.length ? ` Missing: ${list(theft)}.` : ''
        }${theft.traces && !/^nothing/i.test(theft.traces) ? ` ${theft.traces}` : ''}`
    ),
    ...(kind === 'home' && tryService('local')?.cutOff().includes('electricity')
      ? ['There is no power: no light, the fridge is silent.']
      : []),
    ...(kind === 'home' && crime.get().energy.generator ? ['Outside the generator is running, loudly.'] : [])
  ];
}

export const truth = (): string[] =>
  crime
    .get()
    .thefts.filter(({ at }) => clock.now() - at < 90 * DAY && at <= clock.now())
    .slice(-3)
    .map(
      (theft) =>
        `A real break-in: ${theft.placeName} in ${theft.place.city}, ${day(theft.at)}. ${theft.taken.length ? `Taken: ${theft.taken.map(({ title, valueCents, serial }) => `${title} (about ${usd(valueCents)}${serial ? `, serial ${serial}` : ''})`).join('; ')}.` : 'Nothing was taken.'} Found: ${theft.found} Traces: ${theft.traces} Face: ${theft.face}${theft.recorded ? ', and there is a recording' : ', and no recording'}. Only this world knows who it was, investigators have to find out: ${theft.secret}${theft.later.map(({ text }) => ` Later: ${text}`).join('')}`
    );

export function claim(at: Ms): string[] {
  const reports = tryService('emergency')?.reports() ?? [];
  return crime
    .get()
    .thefts.filter((theft) => theft.target === 'home' && theft.knownAt && at - theft.at < 60 * DAY)
    .map((theft) => {
      const report = reports.find((one) => one.at >= theft.at && one.at - theft.at < 21 * DAY);
      return `Break-in at the insured home on ${day(theft.at)}. ${
        theft.taken.length
          ? `Missing according to purchase records: ${theft.taken.map(({ title, valueCents, serial }) => `${title}, bought for ${usd(valueCents)}${serial ? `, serial ${serial}, receipt on file` : ''}`).join('; ')}`
          : 'Nothing missing, a damaged door'
      }. ${report ? `Police report on file: ${report.ref}.` : 'NO police report on file: without its number nothing is paid for theft.'} ${
        crime.get().gear.some(({ kind }) => kind === 'lock' || kind === 'alarm')
          ? 'A proper lock or alarm was in place.'
          : 'No extra lock and no alarm: the policy lets you deduct up to 30% for that.'
      } You pay what used equipment is worth today, not the price when new.`;
    });
}

export function followVisits(): Unsubscribe[] {
  return [
    bus.on('order.delivered', ({ items, at }) =>
      crime.set((s) => {
        for (const { title, priceCents } of items)
          if (priceCents >= 150_00) s.bought.push({ title, cents: priceCents, at });
        if (s.bought.length > 40) s.bought.splice(0, s.bought.length - 40);
      })
    ),
    // What went back to the shop can no longer be stolen, and nobody guards the house with it.
    bus.on('order.returned', ({ items }) =>
      crime.set((s) => {
        for (const { title, quantity } of items) {
          s.bought = s.bought.filter((thing) => thing.title !== title);
          for (let i = 0; i < quantity; i++) {
            const first = s.gear.find((gear) => gear.title === title);
            if (first) s.gear = s.gear.filter(({ title: name, at }) => name !== title || at !== first.at);
          }
        }
      })
    ),
    // The shop only knows that a parcel was delivered. A camera at the door saw who took it.
    bus.on('order.stolen', ({ at }) => {
      const camera = crime.get().gear.find(({ kind, view }) => kind === 'camera' && view !== 'room');
      if (!camera || !tells()) return;
      const text = 'Person picks up a package and leaves';
      log({ kind: 'person', text, at, gearId: camera.id });
      notify({
        appId: APP,
        title: 'Front door: person seen',
        body: text,
        path: `/camera/${camera.id}?at=${at}`,
        group: 'camera',
        at
      });
    }),
    bus.on('x.posted', (post) => {
      if (!/\b(rack|server|gpus?|h100|h200|a100|b200|rtx|homelab|setup)\b/i.test(post.text)) return;
      const address = homeStreet();
      crime.set((s) => {
        s.seen.push({
          at: post.createdAt,
          kind: 'post',
          text: `Posted by the owner on X: ${post.text.slice(0, 200)}`
        });
        if (address && post.text.toLowerCase().includes(address.toLowerCase()))
          s.seen.push({
            at: post.createdAt,
            kind: 'address',
            text: 'The owner posted the street they live in.'
          });
        if (s.seen.length > 40) s.seen.splice(0, s.seen.length - 40);
      });
    }),
    bus.on('employee.left', ({ employee, reason }) => {
      if (reason === 'fired')
        crime.set(
          (s) =>
            void s.seen.push({
              at: clock.now(),
              kind: 'fired',
              text: `Somebody who was fired by the owner knows what stands there.`
            })
        );
      void employee;
    })
  ];
}
const homeStreet = (): string | undefined =>
  tryService('outside')
    ?.home?.()
    .address?.replace(/^\d+\S*\s+/, '')
    .split(',')[0];
