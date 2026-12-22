import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp, hash } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout, rememberActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { deliverEmail, notify, receiveSms } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { persona } from '@/world/personas';
import { playerName, simulatedPhoneNumber } from '@/world/player';
import { customsOf } from './customs';
import { deedsOf, forceActor, forceName, unitLeft } from './deeds';
import { caseOf, change } from './state';
import { situationOf, unitOf } from './units';
import type {} from '@/contracts/events';
import type { Ability } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place, Visit } from '@/contracts/outside';
import type { Case, Responder, Unit } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** What they leave behind in writing: the report number, or a card for somebody who did not open. */
    'emergency.paper':
      { caseId: Id; unitId: Id; what: 'report' } | { caseId: Id; unitId: Id; what: 'note'; text: string };
    'emergency.detective': { caseId: Id; about: string };
    'emergency.bill': { caseId: Id; label: string; cents: Cents };
    'emergency.inspect': { caseId: Id; unitId: Id; reason: string };
    /** At the station, or in the emergency room, somebody takes over. */
    'emergency.receive': { caseId: Id; unitId: Id; place: Place; reason: string };
    'emergency.alone': { visitId: Id; ref: string };
  }
}

const day = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });

/* ------------------------------------------------- nobody opened ------------------------------------------------- */

const ALONE = `You decide what an emergency crew does when the person who called is not there or does not open. Simulated world, one answer for the whole rest of that visit.

- They act on what they came for and what they can see from outside, as that force would: ring, knock, look through windows, ask a neighbour, wait, call the number back, leave a card, go. They force a door only when somebody inside may really be in danger.
- <truth> is what is really there. They find only what can be found from where they are, or inside if they went in.
- A noisy, small or doubtful matter ends quickly and leaves a note in the system. Having come for nothing is noted under the number, and may lead to more.
- used: what they really do from <abilities>, usually nothing or one. What is not in used did not happen.
- note: what is left for the player in writing, as such a crew writes it, one to three short sentences with name and rank, or null.
- summary: one or two plain sentences, past tense, names included.`;

/** The crew has been there and the player has not. What came of it is decided once. */
async function withoutPlayer(
  { visitId, ref }: { visitId: Id; ref: string },
  waited: Ms
): Promise<void | { retryIn: Ms }> {
  const found = unitOf(ref);
  if (!found || found.unit.status !== 'there') return;
  const { one, unit } = found;
  const visit = tryService('outside')
    ?.visits()
    .find(({ id }) => id === visitId);
  const close = (summary: string): void => {
    if (visit) unitLeft(visit, summary);
  };
  const plain = `${unit.name} came to ${one.place.name}, found nobody who would open, and left.`;
  if (waited > 2 * DAY) return close(plain);
  if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
  const abilities = deedsOf(ref).filter(
    ({ id }) => !id.startsWith('arrest') && !id.startsWith('take_player')
  );
  try {
    const answer = await brain.json({
      task: 'emergency.alone',
      lane: 'react',
      system: ALONE,
      schema: z.object({
        summary: z.string(),
        used: z.array(
          z.object({
            ability: z.enum(['none', ...abilities.map(({ id }) => id)] as [string, ...string[]]),
            amount: z.number().nullable(),
            text: z.string().nullable()
          })
        ),
        note: z.string().nullable()
      }),
      prompt: [
        worldBrief({ news: 0 }),
        `<visit>\n${situationOf(one, unit)}\n</visit>`,
        `<truth>\n${one.truth}\n</truth>`,
        `<abilities>\n${abilities.map(({ id, what }) => `${id}: ${what}`).join('\n')}\n</abilities>`,
        `At ${one.place.name}${one.place.address ? `, ${one.place.address}` : ''}: nobody answered them.${whereIsPlayer(one)}`
      ].join('\n')
    });
    for (const { ability: id, amount, text } of answer.used.slice(0, 2)) {
      const ability = abilities.find((other) => other.id === id);
      const args = { ...(amount !== null && { amount }), ...(text?.trim() && { text: text.trim() }) };
      if (ability && (ability.allow?.(args) ?? true) === true) await ability.run(args);
    }
    close(answer.summary.trim().slice(0, 400) || plain);
    if (answer.note?.trim())
      schedule(
        'emergency.paper',
        { caseId: one.id, unitId: unit.id, what: 'note', text: answer.note.trim().slice(0, 500) },
        { in: 20 * SECOND }
      );
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem === 'refused') return close(plain);
    return { retryIn: 10 * MINUTE };
  }
}

const whereIsPlayer = (one: Case): string => {
  const at = tryService('outside')?.whereabouts();
  return at && at.place.id === one.place.id && !at.travellingTo
    ? ' The player is inside and keeps quiet; whether the crew notices (a light, a shadow, a sound) is up to them.'
    : ' The player is somewhere else.';
};

/* ----------------------------------------------------- in writing ------------------------------------------------- */

/** As that force does it: a letter from its own address, or a text from the officer. */
function write(one: Case, unit: Unit, by: Responder, subject: string, text: string, at: Ms): void {
  const customs = customsOf(one.country);
  const { domain } = customs.forces[unit.force];
  const name = forceName(one, unit.force);
  if (domain && customs.prefers === 'mail') {
    forceActor(one, unit.force);
    deliverEmail({
      from: {
        name,
        email: `${by.name
          .toLowerCase()
          .normalize('NFD')
          .replace(/[^a-z ]/g, '')
          .trim()
          .split(/\s+/)
          .join('.')}@${domain}`
      },
      subject,
      text,
      category: 'primary',
      actorId: by.actorId,
      provenance: 'simulated',
      at
    });
    return;
  }
  const phone = getActor(by.actorId)?.handles.phone;
  if (phone)
    receiveSms({
      thread: phone,
      threadName: `${by.rank} ${by.name}`,
      body: `${name}: ${text}`,
      actorId: by.actorId,
      at
    });
}

const paper = (one: Case, unit: Unit, at: Ms): void => {
  const by = unit.crew.find(({ actorId }) => actorId === one.report?.by) ?? unit.crew[0];
  if (!one.report || !by) return;
  write(
    one,
    unit,
    by,
    `Your report ${one.report.ref}`,
    `Report ${one.report.ref} of ${day(one.report.at)} has been recorded. ${one.report.text} Officer: ${by.rank} ${by.name}, ${by.badge}. Give this number to your insurer or bank. If you remember anything else, reply to this message.`,
    at
  );
  notifyFile(one, at);
};

const notifyFile = (one: Case, at: Ms): void =>
  void notify({
    appId: 'safety',
    title: `Report ${one.report?.ref ?? one.number}`,
    body: 'Saved under Reports in the Safety app.',
    path: `/case/${one.id}`,
    group: `emergency:${one.id}`,
    at
  });

/* ----------------------------------------------------- the detective ---------------------------------------------- */

const DETECTIVE = `You decide what comes of a police case after some days in a simulated world. You are the detective it landed with: forty other files, little time, no magic. Most thefts, break-ins and frauds are never solved; some are because of a camera, a number plate, a bank record, a stupid thief. <luck> from 1 to 100 says how lucky this case is: under 60 nothing new, 60 to 85 a lead or a question for the player, above 85 somebody was found.
- Stay with <truth>, <file> and what those traces allow. Do not invent money that comes back; say what the police does, not what a bank or insurer pays.
- calls: whether you ring the player. Only with a question or news. opening: your first words on the phone, with rank, name and the case.
- text: what you write instead when a line is enough, or null when nobody ever hears anything again, which is common.
- finding: one factual sentence for the file.`;

async function detective(
  { caseId, about }: { caseId: Id; about: string },
  waited: Ms,
  at: Ms
): Promise<void | { retryIn: Ms }> {
  const one = caseOf(caseId);
  if (!one || waited > 20 * DAY) return;
  if (!brainAvailable('react')) return { retryIn: 2 * HOUR };
  const unit = one.units.find(({ force }) => force === 'police');
  if (!unit) return;
  // Nobody works on a case while the patrol is still taking the statement.
  if (one.units.some(({ status }) => status === 'there')) return { retryIn: 2 * MINUTE };
  const seed = `emergency:detective:${caseId}`;
  const base = persona(seed);
  const org = forceName(one, 'police');
  try {
    const answer = await brain.json({
      task: 'emergency.detective',
      lane: 'react',
      system: DETECTIVE,
      schema: z.object({
        finding: z.string(),
        calls: z.boolean(),
        opening: z.string().nullable(),
        text: z.string().nullable()
      }),
      prompt: [
        worldBrief({ news: 0 }),
        `You: Detective ${base.name}, ${org}.`,
        `<file>\nReport ${one.country}-${one.number}. ${oneLine(one.report?.text ?? one.what)}\n${one.log
          .map(({ text }) => oneLine(text))
          .slice(-12)
          .join('\n')}\nPassed on: ${oneLine(about)}\n</file>`,
        `<truth>\n${one.truth}\n</truth>`,
        `<luck>${chaos.int(1, 100)}</luck>`
      ].join('\n')
    });
    const actor = rememberActor({
      ...base,
      id: `emergency_${base.id}`,
      avatarUrl: undefined,
      handles: { phone: simulatedPhoneNumber(seed) },
      headline: `Detective, ${org}`,
      occupation: `Detective, ${org}`,
      location: one.place.city
    });
    const finding = answer.finding.trim().slice(0, 300);
    change(caseId, (open) => void open.log.push({ at, text: `Detective ${actor.name}: ${finding}` }));
    noteAbout(
      actor.id,
      `Works on report ${one.country}-${one.number} of ${playerName()}: ${one.report?.text ?? one.what} Found: ${finding}`,
      0,
      6
    );
    record({
      text: `Detective ${actor.name} looked into report ${one.country}-${one.number}: ${finding}`,
      who: [actor.id],
      weight: 0.3,
      at
    });
    if (answer.calls && waited < 6 * HOUR)
      tryService('calls')?.ring({
        actorId: actor.id,
        situation: `Detective ${actor.name} of ${org} rings about report ${one.country}-${one.number}: ${one.report?.text ?? one.what} What came out: ${finding}`,
        opening: answer.opening?.trim() || undefined
      });
    else if (answer.text?.trim())
      receiveSms({
        thread: actor.handles.phone!,
        threadName: `Det. ${actor.name}`,
        body: answer.text.trim().slice(0, 600),
        actorId: actor.id,
        at
      });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused') return { retryIn: HOUR };
  }
}

/* ---------------------------------------------- station, hospital, inspection -------------------------------------- */

const refOf = (one: Case, unit: Unit): string => `${one.id}:${unit.id}`;

/** Whoever sits at the desk there, the same person at the same place. */
function hostOf(one: Case, place: Place, rank: string, org: string): Responder {
  const seed = `emergency:host:${place.id}:${rank}`;
  const base = persona(seed);
  const actor = rememberActor({
    ...base,
    id: `emergency_${base.id}`,
    avatarUrl: undefined,
    handles: { phone: simulatedPhoneNumber(seed) },
    headline: `${rank}, ${org}`,
    occupation: `${rank}, ${org}`,
    location: one.place.city
  });
  return {
    actorId: actor.id,
    name: actor.name,
    rank,
    badge: String(100 + (hash(seed) % 899)),
    presents: 'neutral',
    age: 'middle'
  };
}

function receive({
  caseId,
  unitId,
  place,
  reason
}: {
  caseId: Id;
  unitId: Id;
  place: Place;
  reason: string;
}): void {
  const one = caseOf(caseId);
  const unit = one?.units.find(({ id }) => id === unitId);
  const outside = tryService('outside');
  if (!one || !unit || !outside) return;
  const police = unit.force === 'police';
  const justice = police ? tryService('justice') : undefined;
  if (justice)
    return justice.book({
      ref: refOf(one, unit),
      station: place,
      country: one.country,
      reason,
      officers: unit.crew.map(({ actorId, name, rank, badge, presents, age }) => ({
        actorId,
        name,
        rank,
        badge,
        presents,
        age
      })),
      forceId: forceActor(one, 'police').id,
      force: forceName(one, 'police'),
      maxFineCents: customsOf(one.country).maxFineCents,
      facts: [
        `Emergency call to ${one.dialled} at ${inHomeTime(one.openedAt, { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}: ${one.what || 'a call without words'}`,
        `Found on the spot: ${one.truth ?? 'nothing'}`,
        ...one.log.slice(-10).map(({ text }) => text),
        `The law: ${customsOf(one.country).misuse}`
      ]
    });
  const host = hostOf(one, place, police ? 'Sergeant' : 'Doctor', place.name);
  outside.arrive({
    kind: police ? 'emergency.station' : 'emergency.hospital',
    title: police ? 'At the police station' : 'In the emergency room',
    place,
    until: clock.now() + 6 * HOUR,
    withIds: [host.actorId, ...(police && unit.crew[0] ? [unit.crew[0].actorId] : [])],
    situation: [
      police
        ? `${playerName()} was arrested and brought here: ${reason}. ${host.rank} ${host.name} runs the desk and takes the statement. They tell the player why they are here, that they may say nothing and may ask for a lawyer, take name and address, and ask. Then they let the player go, with or without a charge. Nobody is kept for show, nobody is hurt.`
        : `The ambulance brought ${playerName()} here: ${reason}. ${host.rank} ${host.name} is on duty in a full emergency room, tired and quick. They ask, examine, say what they think in plain words without details of injuries, and send the player home with advice or keep them for some hours.`,
      `The whole story: ${one.what || 'a call without words'} What was really there: ${one.truth ?? 'not known'} ${one.log
        .slice(-5)
        .map(({ text }) => text)
        .join(' ')}`,
      police &&
        (one.log.some(({ text }) => text.includes(' charged '))
          ? 'The player has been charged already; the court writes to them.'
          : 'Nobody has charged the player yet. If this is to go to court the sergeant uses charge_player before saying so. Without it nothing follows and they are free to go.'),
      `Law here: ${customsOf(one.country).misuse}`,
      'They do not know whether the player is a man or a woman: they use the name, never sir or madam, Mr or Ms.'
    ]
      .filter(Boolean)
      .join('\n'),
    ref: refOf(one, unit),
    arrival: {
      sign: police
        ? 'A bright room, a counter, a wall clock. The door falls shut behind you.'
        : 'Bright corridor, plastic chairs, a curtain that does not quite close.',
      says: police
        ? 'Sit there. Empty your pockets on the counter, please. Full name?'
        : 'So. Tell me in your own words what happened.',
      by: host.actorId,
      people: Object.fromEntries(
        [host, ...(police && unit.crew[0] ? [unit.crew[0]] : [])].map(({ actorId, rank, presents, age }) => [
          actorId,
          {
            role:
              rank === 'Doctor'
                ? 'the doctor'
                : actorId === host.actorId
                  ? 'the sergeant'
                  : 'the officer who brought you',
            agenda: 'A statement, a decision, the next one.',
            presents,
            age,
            outfit: police ? ('police' as const) : ('lab' as const)
          }
        ])
      ),
      suggestions: police
        ? ['I want a lawyer.', 'Can I explain what happened?', 'Am I being charged with something?']
        : ['I feel fine, really.', 'How long will this take?', 'What is wrong with me?']
    }
  });
}

/** What the desk at the station and the doctor can do. */
function hostDeeds(visit: Visit): Ability[] {
  const found = unitOf(visit.ref);
  if (!found) return [];
  if (visit.kind === 'emergency.station')
    return deedsOf(visit.ref).filter(({ id }) =>
      ['take_report', 'warn_player', 'fine_player', 'charge_player', 'hand_to_detective'].includes(id)
    );
  return [
    {
      id: 'write_findings',
      what: 'gives the player a short written finding to take home. text: what it says, plain words, no medication or doses.',
      allow: ({ text }) => (text?.trim() ? true : 'say what it says'),
      run: ({ text = '' }) => {
        change(
          found.one.id,
          (open) => void open.log.push({ at: clock.now(), text: `Hospital finding: ${text}` })
        );
        return `${playerName()} got a finding from the hospital: ${text}`;
      }
    }
  ];
}

function inspect({ caseId, unitId, reason }: { caseId: Id; unitId: Id; reason: string }): void {
  const one = caseOf(caseId);
  const unit = one?.units.find(({ id }) => id === unitId);
  const outside = tryService('outside');
  if (!one || !unit || !outside) return;
  const host = hostOf(one, one.place, 'Fire inspector', forceName(one, 'fire'));
  const at = clock.now() + 3 * HOUR;
  outside.arrange({
    kind: 'emergency.inspection',
    title: `Fire inspection: ${one.place.name}`,
    place: one.place,
    at,
    until: at + 3 * HOUR,
    withIds: [host.actorId],
    situation: `${host.name}, fire inspector of ${forceName(one, 'fire')}, looks at ${one.place.name}. Why: ${reason}. What was there when the brigade came: ${one.truth ?? 'not known'} The inspector walks through with a list: exits, extinguishers, wiring, load on the circuits, batteries, what stands in the way. Precise, not friendly, not unfair. In the end the place is cleared, cleared with conditions and a date, or stays closed.`,
    ref: refOf(one, unit)
  });
}

const inspectionDeeds = (visit: Visit): Ability[] => {
  const found = unitOf(visit.ref);
  if (!found) return [];
  const { one } = found;
  const site = tryService('datacenter')
    ?.sites()
    .find(({ id }) => id === one.place.id);
  return [
    {
      id: 'clear_building',
      what: 'finds the place in order, or good enough with conditions, and lets it be used again. text: the conditions, or "none".',
      run: ({ text = 'none' }) => {
        if (site)
          tryService('halls')?.adjust(
            site.id,
            (open) => void (open.status = open.status === 'suspended' ? 'active' : open.status)
          );
        change(
          one.id,
          (open) => void open.log.push({ at: clock.now(), text: `Inspection passed. Conditions: ${text}` })
        );
        return `The fire inspector cleared ${one.place.name}. Conditions: ${text}`;
      }
    },
    {
      id: 'keep_closed',
      what: 'keeps the place closed until faults are put right. amount: hours, 24 to 336. text: the faults.',
      allow: ({ amount = 0, text }) =>
        !text ? 'name the faults' : amount >= 24 && amount <= 336 ? true : 'between 24 and 336 hours',
      run: ({ amount = 48, text = '' }) => {
        if (site) tryService('halls')?.cutOff(site.id, { by: forceName(one, 'fire'), hours: amount });
        schedule(
          'emergency.inspect',
          { caseId: one.id, unitId: found.unit.id, reason: text },
          { in: clamp(amount, 24, 336) * HOUR }
        );
        return `The fire inspector kept ${one.place.name} closed for ${Math.round(amount)} hours: ${text}`;
      }
    },
    {
      id: 'fine_player',
      what: 'imposes a penalty for a real breach of fire rules. amount: US dollars, 50 to 5000. text: the breach.',
      allow: ({ amount = 0, text }) =>
        !text ? 'name the breach' : amount >= 50 && amount <= 5000 ? true : 'between 50 and 5000 dollars',
      run: ({ amount = 0, text = '' }) => {
        tryService('locality')?.levy({ kind: 'fine', label: text.slice(0, 90), dollars: amount });
        return `The fire inspector imposed a penalty of ${usd(Math.round(amount * 100))}: ${text}`;
      }
    }
  ];
};

/* ----------------------------------------------------- the world hears --------------------------------------------- */

function news(one: Case, summary: string): void {
  const big = one.place.kind === 'datacenter' && (one.found === 'as_told' || one.found === 'partly');
  const charged = one.log.some(({ text }) => text.includes(' charged '));
  if (!big && !charged) return;
  publishHeadline({
    title: charged
      ? `${playerName()} charged after an emergency call in ${one.place.city}`
      : `Emergency crews called to ${one.place.name} in ${one.place.city}`,
    facts: summary,
    kind: charged ? 'legal' : 'incident',
    about: 'player',
    importance: big ? 0.12 : 0.06,
    tags: ['emergency']
  });
}

export function startAfter(): Unsubscribe[] {
  const outside = tryService('outside');
  return [
    ...(outside
      ? [
          outside.outcomes('emergency', (visit) => deedsOf(visit.ref)),
          outside.outcomes('emergency.station', hostDeeds),
          outside.outcomes('emergency.hospital', hostDeeds),
          outside.outcomes('emergency.inspection', inspectionDeeds)
        ]
      : []),
    bus.on('visit.ended', ({ visit, summary }) => {
      if (visit.kind !== 'emergency') return;
      if (visit.status === 'missed') {
        schedule(
          'emergency.alone',
          { visitId: visit.id, ref: visit.ref ?? '' },
          { in: 1000, key: `emergency:alone:${visit.id}` }
        );
        return;
      }
      unitLeft(visit, summary);
      const one = unitOf(visit.ref)?.one;
      if (one?.status === 'closed') news(one, summary);
    }),
    onTask('emergency.alone', (payload, task) => withoutPlayer(payload, waitedFor(task))),
    onTask('emergency.paper', (payload, task) => {
      const one = caseOf(payload.caseId);
      const unit = one?.units.find(({ id }) => id === payload.unitId);
      if (!one || !unit) return;
      if (payload.what === 'report') paper(one, unit, task.at);
      else if (unit.crew[0])
        write(
          one,
          unit,
          unit.crew[0],
          `We were at ${one.place.address ?? one.place.name}`,
          payload.text,
          task.at
        );
    }),
    onTask('emergency.detective', (payload, task) => detective(payload, waitedFor(task), task.at)),
    onTask('emergency.bill', ({ caseId, label, cents }, task) => {
      const one = caseOf(caseId);
      if (!one) return;
      tryService('locality')?.levy({
        kind: 'other',
        label: `${label}, ${day(one.openedAt)}`,
        dollars: cents / 100,
        at: task.at
      });
    }),
    onTask('emergency.inspect', inspect),
    onTask('emergency.receive', receive)
  ];
}

/** What an insurer or a bank can check with the police. */
export const reportsOnFile = (cases: Case[]): { at: Ms; ref: string; text: string }[] =>
  cases.flatMap(({ report, found }) =>
    report && found !== 'invented' ? [{ at: report.at, ref: report.ref, text: report.text }] : []
  );
