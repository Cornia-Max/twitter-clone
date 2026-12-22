import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { worldBrief } from '@/world/brief';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { holdTime } from '@/kernel/time';
import { criminalLaw, lawText } from '@/world/criminal-law';
import { getActor, rememberActor } from '@/world/actors';
import { notify } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { localName } from '@/world/local-names';
import { persona } from '@/world/personas';
import { playerName, simulatedPhoneNumber } from '@/world/player';
import { fileOf, fileText, justice, note, patchCustody } from './state';
import type {} from '@/contracts/events';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { JusticeService, Officer, Taken } from '@/contracts/justice';
import type { Direction, Place, SceneSoFar, Visit } from '@/contracts/outside';
import type { Custody } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The interview ended without a decision: somebody has to make one. */
    'justice.decide': { custodyId: Id; since: Ms };
    'justice.lawyer': { custodyId: Id | null; lawyerId: Id; place: Place };
    /** From the cell to the court. */
    'justice.court': { custodyId: Id };
    'justice.free': { custodyId: Id };
    'justice.book': { taken: Taken };
  }
}

/* What happens to somebody who has been arrested. The hours and rights are the country's, the decision is the sergeant's. */

export const STATION = 'justice.station';
export const COUNSEL = 'justice.counsel';

const custodyOf = (id: Id | undefined): Custody | undefined => {
  const { custody } = justice.get();
  return custody && custody.id === id ? custody : undefined;
};

function sergeantAt(place: Place): Officer {
  const seed = `justice:sergeant:${place.id}`;
  const base = persona(seed);
  const local = localName(seed, place.countryCode);
  const actor = rememberActor({
    ...base,
    id: `justice_${base.id}`,
    name: local?.name ?? base.name,
    avatarUrl: undefined,
    handles: { phone: simulatedPhoneNumber(seed) },
    headline: `Custody sergeant, ${place.name}`,
    occupation: `custody sergeant at ${place.name}`,
    location: place.city,
    voice:
      'even, dry, by the book, has heard every story twice; not unkind; writes while others talk; does not like to be shouted at'
  });
  return {
    actorId: actor.id,
    name: actor.name,
    rank: 'Sergeant',
    badge: String(100 + (hash(seed) % 899)),
    presents: local?.presents ?? 'neutral',
    age: 'middle'
  };
}

export function book(taken: Taken): void {
  const outside = tryService('outside');
  if (!outside || justice.get().custody?.ref === taken.ref) return;
  const at = clock.now();
  const law = criminalLaw(taken.country);
  const sergeant = sergeantAt(taken.station);
  const custody: Custody = {
    ...taken,
    id: newId('cus'),
    at,
    where: 'station',
    place: taken.station,
    until: at + law.holdHours * HOUR,
    sergeantId: sergeant.actorId
  };
  const [officer] = taken.officers;
  note({
    office: 'police',
    kind: 'arrest',
    ref: taken.ref,
    by: officer ? `${officer.rank} ${officer.name}, ${officer.badge}` : taken.force,
    text: `Arrested and taken to ${taken.station.name}: ${taken.reason}`
  });
  justice.set((s) => {
    s.custody = custody;
    s.wanted = null;
    s.team = null;
  });
  const visit = outside.arrive({
    kind: STATION,
    title: `At ${taken.station.name}`,
    place: taken.station,
    until: at + 8 * HOUR,
    withIds: [sergeant.actorId, ...(officer ? [officer.actorId] : [])],
    situation: `${playerName()} was arrested and brought to ${taken.station.name}: ${taken.reason}. ${sergeant.rank} ${sergeant.name}, number ${sergeant.badge}, runs the custody desk and decides what happens next.${officer ? ` ${officer.rank} ${officer.name} made the arrest, wants it to lead somewhere, and tells the sergeant what happened.` : ''}
What the police knows:
${taken.facts.join('\n')}
The law here:
${lawText(taken.country)}
They do not know whether the player is a man or a woman: they use the name, never sir or madam.`,
    ref: custody.id,
    arrival: {
      sign: 'A bright room, a high counter, a wall clock. The door falls shut behind you.',
      says: `${law.rights}${/understand/i.test(law.rights) ? '' : ' Do you understand that?'}`,
      by: sergeant.actorId,
      people: Object.fromEntries(
        [sergeant, ...(officer ? [officer] : [])].map(({ actorId, presents, age }) => [
          actorId,
          {
            role: actorId === sergeant.actorId ? 'the sergeant' : 'the officer who arrested you',
            agenda:
              actorId === sergeant.actorId
                ? 'A complete form and a decision nobody can complain about.'
                : 'That the hours this cost were not for nothing.',
            presents,
            age,
            outfit: 'police' as const
          }
        ])
      ),
      suggestions: ['I want a lawyer.', 'What exactly am I supposed to have done?', 'I say nothing.']
    }
  });
  patchCustody({ visitId: visit.id });
  reportArrest(taken);
}

/* --------------------------------------------------- at the station ----------------------------------------------- */

const decidedNow = (custody: Custody): true | string =>
  custodyOf(custody.id)?.outcome ? 'that has been decided already' : true;

function finish(custody: Custody, outcome: NonNullable<Custody['outcome']>): void {
  cancelTask(`justice:decide:${custody.id}`);
  if (outcome === 'held') patchCustody({ outcome });
  else justice.set((s) => void (s.custody = null));
}

function officerText(custody: Custody): string {
  const { statement } = custodyOf(custody.id) ?? custody;
  return [...custody.facts, statement && `Statement of the accused at the station: ${statement}`]
    .filter(Boolean)
    .join('\n');
}

/** The charge with the papers of the police, and a day in court. */
function chargeWith(custody: Custody, offence: string, bail: string, hearingAt: Ms): Id | undefined {
  const { statement } = custodyOf(custody.id) ?? custody;
  const calls = fileOf('police').filter(({ kind }) => kind === 'call' || kind === 'warning');
  const list = (entries: typeof calls): string =>
    [...entries]
      .reverse()
      .map(
        ({ at, ref, text }) =>
          `${new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, ${ref}: ${text}`
      )
      .join('\n\n');
  const [officer] = custody.officers;
  const file = tryService('law')?.open({
    kind: 'criminal',
    actorId: custody.forceId || forceId(custody),
    playerIs: 'defendant',
    cause: offence.replace(/[.\s]+$/, '').slice(0, 160),
    facts: officerText(custody),
    demandCents: custody.maxFineCents,
    relief: 'Conviction and a sentence within the law.',
    immediately: true,
    hearingAt,
    bail,
    witnessIds: officer ? [officer.actorId] : [],
    papers: [
      ...(calls.length ? [{ title: 'Log of the control room and earlier warnings', text: list(calls) }] : []),
      ...(officer
        ? [
            {
              title: `Report of ${officer.rank} ${officer.name}`,
              text: `Arrest: ${custody.reason}.\n\n${custody.facts.join('\n\n')}`
            }
          ]
        : []),
      ...(statement ? [{ title: 'Statement of the accused', text: statement }] : [])
    ]
  });
  if (file) patchCustody({ caseId: file.id });
  note({
    office: 'police',
    kind: 'charge',
    ref: custody.ref,
    by: custody.station.name,
    text: `Charged: ${offence}. ${bail}`
  });
  return file?.id;
}

/** The force as an organisation of the world, when nobody has written to it yet. */
const forceId = ({ force, station }: Custody): Id =>
  rememberActor({
    ...persona(`force:${force}`),
    id: `justice:force:${force.toLowerCase().replace(/\W+/g, '-')}`,
    kind: 'org',
    name: force,
    avatarUrl: undefined,
    headline: 'Police force',
    location: station.country,
    reach: 0
  }).id;

const word = (dollars: number): string =>
  dollars > 0
    ? `bail of ${usd(Math.round(dollars * 100))}, owed only if they do not come to court`
    : 'released on their own word';

function release(custody: Custody, warned: boolean, reason: string): string {
  note({
    office: 'police',
    kind: warned ? 'warning' : 'note',
    ref: custody.ref,
    by: custody.station.name,
    text: warned ? `Formal warning at the station: ${reason}` : `Released without charge: ${reason}`
  });
  finish(custody, warned ? 'warned' : 'released');
  return `${playerName()} was released ${warned ? 'with a formal warning' : 'without a charge'}: ${reason}`;
}

function bail(custody: Custody, dollars: number, text: string): string {
  const [offence, ...rest] = text.split('|').map((part) => part.trim());
  const conditions = rest.join(' ').trim();
  const terms = `${word(dollars)}${conditions ? `. Conditions: ${conditions}` : ''}`;
  chargeWith(custody, offence || custody.reason, terms, clock.now() + chaos.int(3, 8) * DAY);
  finish(custody, 'bail');
  return `${playerName()} was charged with ${offence || custody.reason} and let go until the hearing: ${terms}`;
}

function hold(custody: Custody, text: string): string {
  const [offence, ...rest] = text.split('|').map((part) => part.trim());
  const why = rest.join(' ').trim() || 'the court decides about bail';
  const caseId = chargeWith(
    custody,
    offence || custody.reason,
    `kept in custody: ${why}`,
    clock.now() + 15 * HOUR
  );
  finish(custody, 'held');
  const hearingAt = tryService('law')
    ?.cases()
    .find(({ id }) => id === caseId)?.hearingAt;
  const at = hearingAt ?? clock.now() + 15 * HOUR;
  patchCustody({ where: 'cell', until: at + 4 * HOUR });
  schedule(
    'justice.court',
    { custodyId: custody.id },
    { at: at - 40 * MINUTE, key: `justice:court:${custody.id}` }
  );
  return `${playerName()} was charged with ${offence || custody.reason} and is kept until the court sits: ${why}`;
}

function stationOutcomes(visit: Visit): Ability[] {
  const custody = custodyOf(visit.ref);
  if (!custody || custody.outcome) return [];
  const law = criminalLaw(custody.country);
  const said = ({ text }: { text?: string }): true | string =>
    text?.trim() ? decidedNow(custody) : 'say what for';
  const lawyer = tryService('law')?.defence?.();
  return [
    {
      id: 'take_statement',
      what: 'The sergeant writes down what the player says about the matter, or that they prefer to say nothing. text: the statement in one to three sentences, close to their own words. It is read out in court later.',
      allow: said,
      run: ({ text = '' }) => {
        const before = custodyOf(custody.id)?.statement;
        patchCustody({ statement: [before, text].filter(Boolean).join(' ').slice(0, 1200) });
        return `The statement was written down: ${text}`;
      }
    },
    ...(lawyer || custody.coming
      ? []
      : [
          {
            id: 'call_duty_lawyer',
            what: `The player wants a lawyer and names nobody: the sergeant rings the free one (${law.aid.name}). They come within minutes.`,
            allow: () => decidedNow(custody),
            run: () => {
              const free = tryService('law')?.defenders?.()[0];
              if (!free) return '';
              const hired = tryService('law')?.retain?.(free.id, {
                source: null,
                about: `Arrest: ${custody.reason}`
              });
              if (!hired?.ok) return '';
              bring(free.id, custody.place, free.comesIn);
              return `The sergeant rang ${law.aid.name}. ${free.name}, ${free.title}, is on the way.`;
            }
          }
        ]),
    {
      id: 'release_without_charge',
      what: 'The sergeant lets the player go: it was a mistake, or not worth a court. text: why, in one sentence.',
      allow: said,
      run: ({ text = '' }) => release(custody, false, text)
    },
    {
      id: 'warn_and_release',
      what: 'The sergeant lets the player go with a formal warning in the file. Not for somebody who has been warned before for the same. text: for what.',
      allow: said,
      run: ({ text = '' }) => release(custody, true, text)
    },
    {
      id: 'charge_and_bail',
      what: `The sergeant charges the player and lets them go until the hearing: ${law.bail} amount: the sum in US dollars, 0 for their own word. text: the offence as the law here names it, then | and the conditions, if any.`,
      allow: ({ amount = 0, text }) =>
        amount < 0 || amount > 20_000 ? 'between 0 and 20000 dollars' : said({ text }),
      run: ({ amount = 0, text = '' }) => bail(custody, amount, text)
    },
    {
      id: 'charge_and_hold',
      what: 'The sergeant charges the player and keeps them in a cell until the court sits the next morning. Only for something serious, somebody who would run, or who will not say who they are. text: the offence, then | and why they are kept.',
      allow: said,
      run: ({ text = '' }) => hold(custody, text)
    }
  ];
}

function stationDirection(visit: Visit, so: SceneSoFar): Direction {
  const custody = custodyOf(visit.ref);
  if (!custody || custody.outcome)
    return {
      text:
        custody?.outcome === 'held'
          ? 'It has been decided: the player stays in a cell until the court sits. An officer takes them along the corridor. The scene ends (over).'
          : 'It has been decided. The player gets their things and a paper with the date, and may go. The scene ends (over).'
    };
  const law = criminalLaw(custody.country);
  const mine = tryService('law')?.defence?.();
  const { turns } = so;
  return {
    text: `CUSTODY, exchange ${turns + 1} of about eight. ${
      turns < 2
        ? 'The rights have just been read. Name, date of birth, address; fingerprints and a photograph; the officer says in two sentences why they brought the player.'
        : turns < 6
          ? 'The interview: what happened and why, held against the file and the exact words of the calls. Then the statement is written down (take_statement).'
          : 'The sergeant has heard enough and decides NOW: let go, warning, charge with bail, or cell.'
    }
- ${law.hold} Silence is allowed and is not held against them more than the rights read out say.
- Whoever asks for a lawyer gets one, and until the lawyer is there nobody asks about the matter.${mine ? '' : ` The list of lawyers hangs on the wall: the player can ring one themselves, or the sergeant rings the free one (call_duty_lawyer).`}${custody.coming ? ` ${getActor(custody.coming.lawyerId)?.name ?? 'A lawyer'} has been called and comes in by themselves within minutes: do not let them enter, do not speak for them.` : ''}
${mine ? `- For the player: ${mine.how} They want to speak to their client first, stop questions that go too far, and bargain with the sergeant for release. What only the client may hear: "do" is "whispers to you", "say" the whispered words, at most 20.` : ''}
- The player keeps their phone on the counter: one call to a lawyer or family is allowed.
- The sergeant decides from the file and from how the player behaves here. Nobody is hurt, nobody is kept for show. A decision only counts through its ability, used in the same moment in which it is spoken.
The file on this person:
${fileText()}`,
    stay: `You are under arrest at ${custody.place.name}. The sergeant decides when you can go.`
  };
}

/* ------------------------------------------------------ the lawyer ------------------------------------------------ */

/** They were rung and come: into the middle of whatever goes on there. */
export function bring(lawyerId: Id, place: Place, after: Ms = 40 * SECOND): void {
  const custody = justice.get().custody;
  if (custody) patchCustody({ coming: { lawyerId, at: clock.now() + after } });
  schedule(
    'justice.lawyer',
    { custodyId: custody?.id ?? null, lawyerId, place },
    { in: after, key: `justice:lawyer:${lawyerId}` }
  );
}

/** Sitting on the bench until they are there: nobody has to look at the wall clock for it. */
export function sitAndWait(): void {
  const custody = justice.get().custody;
  if (!custody?.coming) return;
  const { lawyerId } = custody.coming;
  schedule(
    'justice.lawyer',
    { custodyId: custody.id, lawyerId, place: custody.place },
    { in: SECOND, key: `justice:lawyer:${lawyerId}` }
  );
}

function lawyerComes(lawyerId: Id, place: Place): void {
  const actor = getActor(lawyerId);
  const outside = tryService('outside');
  if (!actor || !outside) return;
  const custody = justice.get().custody;
  if (custody) patchCustody({ coming: undefined });
  // Whoever has been let go in the meantime needs nobody at the counter any more.
  if (outside.whereabouts().place.id !== place.id || (custody && custody.outcome)) return;
  outside.arrive({
    kind: COUNSEL,
    title: `${actor.name} is here`,
    place,
    until: clock.now() + HOUR,
    withIds: [lawyerId],
    situation: `${actor.name}, ${actor.headline ?? 'lawyer'}, has just come in for ${playerName()} and speaks for them from now on.`,
    arrival: {
      sign: `The door opens. ${actor.name} comes in with a folder under one arm.`,
      says: `Good. ${actor.name}, I am here for ${playerName()}. Nobody asks anything until I have had a word with my client.`,
      by: lawyerId,
      people: {
        [lawyerId]: {
          role: 'your lawyer',
          agenda: 'What really happened, in two sentences, before anybody says more.',
          presents: 'neutral',
          age: 'middle',
          outfit: 'suit'
        }
      },
      suggestions: ['Thank God. Get me out of here.', 'I will tell you what happened.', 'How bad is it?']
    }
  });
}

/* -------------------------------------------------- when nobody decided -------------------------------------------- */

const DECIDER = `You are the custody sergeant of a police station in a simulated world and decide about somebody who was arrested, after the interview. By the law and habits of that country, the file and how the person behaved. Mild for a first small thing, a charge for somebody who has been warned, a cell only for something serious or somebody who would run. reason: one factual sentence. offence: as the law there names it.`;

async function decideAlone({
  custodyId,
  since
}: {
  custodyId: Id;
  since: Ms;
}): Promise<void | { retryIn: Ms }> {
  const custody = custodyOf(custodyId);
  if (!custody || custody.outcome) return;
  const tell = (text: string): void => {
    record({ text, who: custody.officers.map(({ actorId }) => actorId), weight: 0.5 });
    notify({
      appId: 'outside',
      title: custody.station.name,
      body: text,
      path: '/',
      group: 'justice:custody'
    });
  };
  if (!brainAvailable('react')) {
    if (clock.now() - since < 6 * HOUR) return { retryIn: 20 * MINUTE };
    return tell(release(custody, false, 'the time for a decision had run out'));
  }
  try {
    const answer = await brain.json({
      task: 'justice.custody',
      lane: 'react',
      system: DECIDER,
      schema: z.object({
        decision: z.enum(['release', 'warn', 'bail', 'hold']),
        offence: z.string(),
        bailUsd: z.number(),
        reason: z.string()
      }),
      prompt: [
        worldBrief({ news: 0 }),
        `Arrested: ${custody.reason}`,
        officerText(custody),
        `The law here:\n${lawText(custody.country)}`,
        `The file:\n${fileText()}`
      ].join('\n')
    });
    const reason = answer.reason.trim() || custody.reason;
    tell(
      answer.decision === 'release'
        ? release(custody, false, reason)
        : answer.decision === 'warn'
          ? release(custody, true, reason)
          : answer.decision === 'bail'
            ? bail(custody, Math.min(20_000, Math.max(0, answer.bailUsd || 0)), answer.offence)
            : hold(custody, `${answer.offence} | ${reason}`)
    );
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    return error.problem === 'refused'
      ? tell(release(custody, false, 'not enough for a charge'))
      : { retryIn: 5 * MINUTE };
  }
}

function ended(visit: Visit, summary: string): void {
  if (visit.kind === STATION) {
    const custody = custodyOf(visit.ref);
    note({
      office: 'police',
      kind: 'visit',
      ref: custody?.ref ?? visit.ref ?? visit.id,
      by: visit.place.name,
      text: summary
    });
    if (custody && !custody.outcome)
      schedule(
        'justice.decide',
        { custodyId: custody.id, since: clock.now() },
        { in: 30 * SECOND, key: `justice:decide:${custody.id}` }
      );
    return;
  }
  const { custody } = justice.get();
  // The court has the last word on somebody who was brought from a cell.
  if (custody?.where === 'cell' && custody.caseId && visit.ref === custody.caseId)
    justice.set((s) => void (s.custody = null));
}

/** From the cell to the building where the judge sits, in the same kind of car. */
function toCourt(custodyId: Id): void {
  const custody = custodyOf(custodyId);
  const outside = tryService('outside');
  if (!custody || custody.where !== 'cell' || !outside) return;
  const visit = outside.visits().find(({ ref, status }) => ref === custody.caseId && status === 'open');
  if (!visit) return justice.set((s) => void (s.custody = null));
  patchCustody({ place: visit.place });
  outside.takeAlong(visit.place, 'Police car');
}

/* ------------------------------------------------------ a sentence ------------------------------------------------ */

export function jail({ days, caseId, why }: { days: number; caseId: Id; why: string }): void {
  const outside = tryService('outside');
  const here = outside?.whereabouts().place;
  if (!outside || !here) return;
  const at = clock.now();
  const place: Place = {
    ...here,
    id: `prison:${here.city}`,
    name: `${here.city || here.region} Correctional Centre`,
    kind: 'government',
    category: 'Prison',
    address: undefined
  };
  const before = justice.get().custody;
  const id = newId('cus');
  justice.set(
    (s) =>
      void (s.custody = {
        ref: caseId,
        station: place,
        country: here.countryCode,
        reason: why,
        officers: before?.officers ?? [],
        forceId: before?.forceId ?? '',
        force: before?.force ?? '',
        maxFineCents: 0,
        facts: [],
        id,
        at,
        where: 'prison',
        place,
        until: at + days * DAY,
        outcome: 'held',
        caseId
      })
  );
  schedule('justice.free', { custodyId: id }, { at: at + days * DAY, key: `justice:free:${id}` });
  outside.takeAlong(place, 'Prison van');
}

function goFree(custodyId: Id, at: Ms): void {
  const custody = custodyOf(custodyId);
  if (!custody) return;
  justice.set((s) => void (s.custody = null));
  record({
    text: `${playerName()} left ${custody.place.name} after serving a sentence.`,
    weight: 0.6,
    mine: true,
    at
  });
  notify({
    appId: 'outside',
    title: 'You are free',
    body: `The gate of ${custody.place.name} closes behind you.`,
    path: '/',
    group: 'justice:custody',
    at
  });
}

/** The next thing that happens to somebody who is locked up, and when. */
function nextFor(custody: Custody): { at: Ms; label: string } | undefined {
  if (custody.where === 'station') return undefined;
  if (custody.where === 'prison') return { at: custody.until, label: 'Skip to the day you get out' };
  const sitting = tryService('outside')
    ?.visits()
    .find(({ ref, status }) => ref === custody.caseId && status === 'open')?.at;
  return { at: (sitting ?? custody.until) - 39 * MINUTE, label: 'Skip to the drive to court' };
}

/** Where the player is locked up, for whoever wants to send them somewhere. */
export function held(): ReturnType<JusticeService['held']> {
  const { custody } = justice.get();
  if (!custody) return null;
  const until = new Date(custody.until).toLocaleString('en-US', {
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: custody.place.timezone || 'UTC'
  });
  return {
    place: custody.place,
    until: custody.until,
    next: nextFor(custody),
    why:
      custody.where === 'prison'
        ? `You are in ${custody.place.name}, until ${new Date(custody.until).toLocaleDateString('en-US', { dateStyle: 'long' })}.`
        : custody.where === 'cell'
          ? `You are in a cell at ${custody.place.name}. The court sits before ${until}.`
          : `You are under arrest. Somebody decides at ${custody.station.name}, by ${until} at the latest.`
  };
}

function reportArrest(custody: Taken): void {
  publishHeadline({
    title: `${playerName()} arrested in ${custody.station.city}`,
    facts: `${custody.force} took ${playerName()} to ${custody.station.name}: ${custody.reason}`,
    kind: 'legal',
    about: 'player',
    importance: 0.25,
    tags: ['police']
  });
}

export function startCustody(): Unsubscribe[] {
  const outside = tryService('outside');
  return [
    ...(outside ? [outside.outcomes(STATION, stationOutcomes), outside.outcomes(COUNSEL, () => [])] : []),
    outside?.direct?.(STATION, stationDirection) ?? (() => undefined),
    bus.on('visit.ended', ({ visit, summary }) => ended(visit, summary)),
    onTask('justice.book', ({ taken }) => book(taken)),
    onTask('justice.decide', (job) => decideAlone(job)),
    onTask('justice.lawyer', ({ lawyerId, place }) => lawyerComes(lawyerId, place)),
    onTask('justice.court', ({ custodyId }) => toCourt(custodyId)),
    onTask('justice.free', ({ custodyId }, task) => goFree(custodyId, task.at)),
    holdTime('custody', () => {
      const now = held();
      if (!now?.next || now.next.at <= clock.now()) return null;
      return { why: now.why.replace(/\.$/, ''), until: now.next.at, offer: now.next.label, mayRunFast: true };
    })
  ];
}
