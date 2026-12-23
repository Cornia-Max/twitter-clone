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
import { ownName } from '@/world/local-names';
import { persona } from '@/world/personas';
import { isPoliceStation, policeActor, policeIn, wordFor } from '@/world/police';
import { byTheirName, playerName, simulatedPhoneNumber } from '@/world/player';
import { fileOf, fileText, justice, note, patchCustody } from './state';
import type {} from '@/contracts/events';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LawService } from '@/contracts/law';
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
/** The desk in front, where anybody may walk in. */
export const COUNTER = 'justice.counter';
/** Whoever is locked in there with the player, and the officer behind the hatch. */
export const CELL = 'justice.cell';

const custodyOf = (id: Id | undefined): Custody | undefined => {
  const { custody } = justice.get();
  return custody && custody.id === id ? custody : undefined;
};

function sergeantAt(place: Place): Officer {
  const seed = `justice:sergeant:${place.id}`;
  const base = persona(seed);
  const local = ownName(`justice_${base.id}`, seed, place.countryCode);
  const rank = wordFor(policeIn(place).sergeant, local?.presents);
  const actor = rememberActor({
    ...base,
    id: `justice_${base.id}`,
    name: local?.name ?? base.name,
    avatarUrl: undefined,
    handles: { phone: simulatedPhoneNumber(seed) },
    headline: `${rank}, custody desk, ${place.name}`,
    occupation: `${rank} at the custody desk of ${place.name}`,
    location: place.city,
    voice:
      'even, dry, by the book, has heard every story twice; not unkind; writes while others talk; does not like to be shouted at'
  });
  return {
    actorId: actor.id,
    name: actor.name,
    rank,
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
  progress.clear();
  void findPrison(taken.station);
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
${taken.facts.join('\n')}${taken.caseId ? `\nThis is a warrant of the court in a case that is open already. Whether the player is guilty is decided there and not here: at this desk it is only about whether they stay until the court sits or are let go until a new day.` : ''}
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

/** How far the talk at the counter is, and since when somebody speaks for the player there. */
const progress = new Map<Id, { turns: number; counselSince?: number }>();
/** The longest a counter waits for somebody who said they were on the way. */
const LAWYER_WAIT = 10 * MINUTE;

function decidedNow({ id }: Custody): true | string {
  const custody = custodyOf(id);
  if (!custody || custody.outcome) return 'that has been decided already';
  if (custody.coming && clock.now() < custody.coming.at + LAWYER_WAIT)
    return 'a lawyer is on the way, and nothing is decided before they are here';
  const { turns = 0, counselSince } = progress.get(id) ?? {};
  return counselSince !== undefined && turns < counselSince + 2
    ? 'the lawyer has just come in and has not been heard yet: first they talk to their client and to the sergeant'
    : true;
}

function finish(custody: Custody, outcome: NonNullable<Custody['outcome']>): void {
  cancelTask(`justice:decide:${custody.id}`);
  if (outcome === 'held') return patchCustody({ outcome });
  justice.set((s) => void (s.custody = null));
  // Somebody who was brought in for a day they missed does not leave without a new one.
  if (custody.caseId)
    tryService('law')?.adjourn?.(
      custody.caseId,
      clock.now() + chaos.int(3, 8) * DAY,
      `${playerName()} was brought in on the warrant and let go until the new date.`
    );
}

function officerText(custody: Custody): string {
  const { statement } = custodyOf(custody.id) ?? custody;
  return [...custody.facts, statement && `Statement of the accused at the station: ${statement}`]
    .filter(Boolean)
    .join('\n');
}

/** The charge with the papers of the police, and a day in court. */
function chargeWith(
  custody: Custody,
  offence: string,
  bail: string,
  hearingAt: Ms,
  bailCents = 0
): Id | undefined {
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
    actorId: custody.forceId || policeActor(custody.station).id,
    playerIs: 'defendant',
    cause: offence.replace(/[.\s]+$/, '').slice(0, 160),
    facts: officerText(custody),
    demandCents: custody.maxFineCents,
    relief: 'Conviction and a sentence within the law.',
    immediately: true,
    hearingAt,
    bail,
    bailCents,
    witnessIds: officer ? [officer.actorId] : [],
    papers: [
      ...(calls.length ? [{ title: 'Log of the control room and earlier warnings', text: list(calls) }] : []),
      ...(officer
        ? [
            {
              title: `Report of ${officer.rank} ${officer.name}`,
              text: `Arrest: ${custody.reason.replace(/[.\s]+$/, '')}.\n\n${custody.facts.join('\n\n')}`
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
    by: deskOf(custody),
    text: `Charged: ${offence}. ${bail}`
  });
  return file?.id;
}

const deskOf = ({ sergeantId, station }: Custody): string =>
  rankAndName(sergeantId) ?? `the custody desk of ${station.name}`;

/** 'Sergeant Marcia Grant', as an entry is signed. */
export function rankAndName(id: Id | undefined): string | undefined {
  const actor = id ? getActor(id) : undefined;
  if (!actor) return undefined;
  const rank = actor.occupation?.split(/,| at /)[0].trim();
  return rank && rank.length < 40 ? `${rank} ${actor.name}` : actor.name;
}

const word = (dollars: number): string =>
  dollars > 0
    ? `bail of ${usd(Math.round(dollars * 100))}, owed only if they do not come to court`
    : 'released on their own word';

function release(custody: Custody, warned: boolean, reason: string): string {
  note({
    office: 'police',
    kind: warned ? 'warning' : 'note',
    ref: custody.ref,
    by: deskOf(custody),
    text: warned ? `Formal warning at the station: ${reason}` : `Released without charge: ${reason}`
  });
  finish(custody, warned ? 'warned' : 'released');
  return `${playerName()} was released ${warned ? 'with a formal warning' : 'without a charge'}: ${reason}`;
}

function bail(custody: Custody, dollars: number, text: string): string {
  const [offence, ...rest] = text.split('|').map((part) => part.trim());
  const conditions = rest.join(' ').trim();
  const terms = `${word(dollars)}${conditions ? `. Conditions: ${conditions}` : ''}`;
  const now = custodyOf(custody.id) ?? custody;
  // Free first: the letters about the hearing say how the player gets there.
  finish({ ...custody, caseId: undefined }, 'bail');
  chargeWith(
    now,
    offence || custody.reason,
    terms,
    clock.now() + chaos.int(3, 8) * DAY,
    Math.round(dollars * 100)
  );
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
  patchCustody({ where: 'cell', until: at + 6 * HOUR });
  planCourt(custody.id, at);
  return `${playerName()} was charged with ${offence || custody.reason} and is kept until the court sits: ${why}`;
}

/** Who speaks for the player, in this case or because they were rung before there was one. */
export const counselOf = ({
  caseId
}: Pick<Custody, 'caseId'>): ReturnType<NonNullable<LawService['defence']>> => {
  const law = tryService('law');
  return (caseId && law?.defence?.(caseId)) || law?.defence?.();
};

/** Whoever has nobody gets the one who is free, from the counter as well as from the cell. */
const dutyLawyer = (custody: Custody): Ability[] =>
  counselOf(custody) || custody.coming
    ? []
    : [
        {
          id: 'call_duty_lawyer',
          what: `The player wants a lawyer and names nobody: whoever is on duty rings the free one (${criminalLaw(custody.country).aid.name}). They come within minutes.`,
          run: () => {
            const free = tryService('law')?.defenders?.()[0];
            if (!free) return '';
            const hired = tryService('law')?.retain?.(free.id, {
              source: null,
              about: `Arrest: ${custody.reason}`,
              ...(custody.caseId && { caseId: custody.caseId })
            });
            if (!hired?.ok) return '';
            bring(free.id, custody.place, free.comesIn);
            return `${criminalLaw(custody.country).aid.name} was rung. ${free.name}, ${free.title}, is on the way.`;
          }
        }
      ];

function stationOutcomes(visit: Visit): Ability[] {
  const custody = custodyOf(visit.ref);
  if (!custody || custody.outcome) return [];
  const law = criminalLaw(custody.country);
  const said = ({ text }: { text?: string }): true | string =>
    text?.trim() ? decidedNow(custody) : 'say what for';
  return [
    {
      id: 'take_statement',
      what: 'The sergeant writes down what the player says about the matter, or that they prefer to say nothing. text: the statement in one to three sentences, close to their own words. It is read out in court later.',
      allow: ({ text }) => (text?.trim() ? !custodyOf(custody.id)?.outcome || 'it is decided' : 'say what'),
      run: ({ text = '' }) => {
        const before = custodyOf(custody.id)?.statement;
        patchCustody({ statement: byTheirName([before, text].filter(Boolean).join(' ')).slice(0, 1200) });
        return `The statement was written down: ${byTheirName(text)}`;
      }
    },
    ...dutyLawyer(custody),
    ...(custody.caseId
      ? []
      : [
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
          }
        ]),
    {
      id: 'charge_and_bail',
      what: `The sergeant charges the player and lets them go until the hearing: ${law.bail} amount: the sum in US dollars, 0 for their own word. text: the offence as the law here names it, then | and the conditions, if any, without repeating that they are let go.`,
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
  const mine = counselOf(custody);
  const { turns } = so;
  const before = progress.get(custody.id);
  const counselSince = mine && !custody.coming ? (before?.counselSince ?? turns) : undefined;
  progress.set(custody.id, { turns, ...(counselSince !== undefined && { counselSince }) });
  const undecided = decidedNow(custody);
  const stage = custody.coming ? Math.min(turns, 2) : turns;
  return {
    text: `CUSTODY, exchange ${turns + 1} of about eight. ${
      stage < 2
        ? 'The rights have just been read. Name, date of birth, address; fingerprints and a photograph; the officer says in two sentences why they brought the player.'
        : stage < 6 || undecided !== true
          ? `The interview: what happened and why, held against the file and the exact words of the calls. Then the statement is written down (take_statement).${typeof undecided === 'string' ? ` No decision yet: ${undecided}.` : ''}`
          : 'The sergeant has heard enough and decides NOW: let go, warning, charge with bail, or cell.'
    }
- ${law.hold} Silence is allowed and is not held against them more than the rights read out say.
- Whoever asks for a lawyer gets one, and until the lawyer is there nobody asks about the matter.${mine ? '' : ` The list of lawyers hangs on the wall: the player can ring one themselves, or the sergeant rings the free one (call_duty_lawyer).`}${custody.coming ? ` ${getActor(custody.coming.lawyerId)?.name ?? 'A lawyer'} has been called and comes in by themselves within minutes: do not let them enter, do not speak for them.` : ''}
${mine ? `- For the player: ${mine.how} There is only this one: any other lawyer of the player who is still in the room has been replaced and leaves now (leaves). They want to speak to their client first, stop questions that go too far, and bargain with the sergeant for release. What only the client may hear: "do" is "whispers to you", "say" the whispered words, at most 20.` : ''}
- The player keeps their phone on the counter: one call to a lawyer or family is allowed.
- The sergeant decides from the file and from how the player behaves here. Nobody is hurt, nobody is kept for show. A decision only counts through its ability, used in the same moment in which it is spoken.
The file on this person:
${fileText()}`,
    now: `So far ${turns ? 'the above has happened and is not done or said a second time' : 'nothing has been said but the first words above'}: rights are read once, name and address are asked once.`,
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

/** The first words tell the price: who has all day, who has six more of these, and whom the whole building knows. */
function firstWords(lawyerId: Id, name: string): string {
  const { hourlyCents = 0 } =
    tryService('law')
      ?.defenders?.()
      .find(({ id }) => id === lawyerId) ?? {};
  if (!hourlyCents)
    return `Hello. ${name}, I am the free lawyer today. You are my fifth today, so quickly: what do they say you did?`;
  if (hourlyCents < 20_000)
    return `${name}, sorry, I came as fast as I could. ${playerName()}? Good. Has anybody asked you anything yet?`;
  if (hourlyCents < 60_000)
    return `Good day. ${name}, for ${playerName()}. Before anybody asks another question I would like the file and five minutes with my client.`;
  return `${name}. I believe we know each other here. ${playerName()} says nothing from now on, and I would like to hear in one sentence why this is not over yet.`;
}

function lawyerComes(lawyerId: Id, place: Place): void {
  const actor = getActor(lawyerId);
  const outside = tryService('outside');
  if (!actor || !outside) return;
  const custody = justice.get().custody;
  if (custody) patchCustody({ coming: undefined });
  // Whoever has been let go in the meantime needs nobody at the counter any more.
  if (outside.whereabouts().place.id !== place.id || (custody && custody.outcome && custody.where !== 'cell'))
    return;
  outside.arrive({
    kind: COUNSEL,
    title: `${actor.name} is here`,
    place,
    until: clock.now() + HOUR,
    withIds: [lawyerId],
    situation: `${actor.name}, ${actor.headline ?? 'lawyer'}, has just come in for ${playerName()} and speaks for them from now on. A lawyer who was here for them before has been replaced: they hand over what they know in one sentence, take their coat and leave at once.`,
    arrival: {
      sign: `The door opens. ${actor.name} comes in with a folder under one arm.`,
      says: firstWords(lawyerId, actor.name),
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
  if (!brainAvailable('react')) {
    if (clock.now() - since < 6 * HOUR) return { retryIn: 20 * MINUTE };
    return tell(custody, release(custody, false, 'the time for a decision had run out'));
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
        custody.caseId && 'It was a warrant of the court in an open case: only bail or hold are possible.',
        `The file:\n${fileText()}`
      ]
        .filter(Boolean)
        .join('\n')
    });
    const reason = answer.reason.trim() || custody.reason;
    tell(
      custody,
      custody.caseId && ['release', 'warn'].includes(answer.decision)
        ? bail(custody, 0, 'failure to appear')
        : answer.decision === 'release'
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
      ? tell(custody, release(custody, false, 'not enough for a charge'))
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
      by: rankAndName(custody?.sergeantId) ?? `the custody desk of ${visit.place.name}`,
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
  if (visit.kind !== HEARING || !custody || custody.where !== 'cell' || visit.ref !== custody.caseId) return;
  // The court has the last word on somebody who was brought from a cell. Prison has replaced this by now if it came to that.
  if (visit.status === 'done') return justice.set((s) => void (s.custody = null));
  if (visit.status === 'missed') stillHere(custody);
}

/** The case was called and nobody brought the accused up. That is not their doing: the next day it is called again. */
function stillHere(custody: Custody): void {
  const times = (custody.notBroughtUp ?? 0) + 1;
  const law = tryService('law');
  if (times > 1 || !law?.adjourn) {
    justice.set((s) => void (s.custody = null));
    const at = custody.caseId && law?.adjourn?.(custody.caseId, clock.now() + 5 * DAY, WAITED_TOO_LONG);
    note({
      office: 'police',
      kind: 'note',
      ref: custody.ref,
      by: deskOf(custody),
      text: `Released on their own word: the hearing did not take place twice.${at ? ` New date: ${dayText(at, custody.place)}.` : ''}`
    });
    return tell(
      custody,
      `${WAITED_TOO_LONG}${at ? ` You have to be there on ${dayText(at, custody.place)}.` : ''}`
    );
  }
  // The court may have found a day by itself already.
  const found = law.cases().find(({ id }) => id === custody.caseId)?.hearingAt ?? 0;
  const at =
    found > clock.now()
      ? found
      : law.adjourn(
          custody.caseId!,
          clock.now() + 15 * HOUR,
          `The list was full and ${playerName()}, who is in custody, was not brought up.`
        );
  if (!at) return justice.set((s) => void (s.custody = null));
  patchCustody({ where: 'cell', place: custody.station, until: at + 6 * HOUR, notBroughtUp: times });
  planCourt(custody.id, at);
  tryService('outside')?.takeAlong(custody.station, 'Police car', { atOnce: true });
  tell(custody, `Your case was not reached today. The court sits again on ${dayText(at, custody.place)}.`);
}

const WAITED_TOO_LONG =
  'The court could not hear the case twice in a row, and the accused goes free until a new date.';

const dayText = (at: Ms, { timezone }: Place): string =>
  new Date(at).toLocaleString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone || 'UTC'
  });

function tell(custody: Custody, body: string): void {
  record({ text: body, who: [], weight: 0.4 });
  notify({ appId: 'outside', title: custody.station.name, body, path: '/', group: 'justice:custody' });
}

/** What the court calls its own appointment. */
const HEARING = 'law.hearing';

const planCourt = (custodyId: Id, sitsAt: Ms): void =>
  void schedule(
    'justice.court',
    { custodyId },
    { at: sitsAt - 40 * MINUTE, key: `justice:court:${custodyId}` }
  );

/** Their own hearing, once the day has a room. */
const sittingFor = ({ caseId }: Custody): Visit | undefined =>
  caseId
    ? tryService('outside')
        ?.visits()
        .find(({ kind, ref, status }) => kind === HEARING && ref === caseId && status === 'open')
    : undefined;

/** From the cell to the building where the judge sits, in the same kind of car. */
function toCourt(custodyId: Id): void | { retryIn: Ms } {
  const custody = custodyOf(custodyId);
  const outside = tryService('outside');
  if (!custody || custody.where !== 'cell' || !outside) return;
  const visit = sittingFor(custody);
  // The room is looked for on the map, and the map can be slow.
  if (!visit) return clock.now() < custody.until ? { retryIn: 4 * MINUTE } : stillHere(custody);
  patchCustody({ place: visit.place });
  outside.takeAlong(visit.place, 'Police car', { atOnce: true });
}

/* ------------------------------------------------------ a sentence ------------------------------------------------ */

/** The next real prison, for when a judge needs one. */
async function findPrison(near: Place): Promise<void> {
  const [found] = (await tryService('outside')?.find('[amenity=prison]', near, 0.9, 3)) ?? [];
  if (found) justice.set((s) => void (s.prison = { ...found, kind: 'government', category: 'Prison' }));
}

/** Where the map knows none: outside town, where such places are. */
const somePrison = (near: Place): Place => ({
  ...near,
  id: `prison:${near.city}`,
  name: `${near.city || near.region} Correctional Centre`,
  kind: 'government',
  category: 'Prison',
  lat: near.lat + 0.11,
  lon: near.lon + 0.09,
  address: undefined
});

export function jail({ days, caseId, why }: { days: number; caseId: Id; why: string }): void {
  const outside = tryService('outside');
  const here = outside?.whereabouts().place;
  if (!outside || !here) return;
  const at = clock.now();
  const known = justice.get().prison;
  const place = known && known.countryCode === here.countryCode ? known : somePrison(here);
  const before = justice.get().custody;
  const id = newId('cus');
  justice.set((s) => {
    s.wanted = null;
    s.custody = {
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
    };
  });
  schedule('justice.free', { custodyId: id }, { at: at + days * DAY, key: `justice:free:${id}` });
  outside.takeAlong(place, 'Prison van');
}

/** A higher court has thrown the sentence out, or made it shorter. */
export function shorten(caseId: Id, days: number): void {
  const { custody } = justice.get();
  if (custody?.where !== 'prison' || custody.caseId !== caseId) return;
  const until = Math.max(clock.now() + SECOND, custody.at + days * DAY);
  if (until >= custody.until) return;
  patchCustody({ until });
  schedule('justice.free', { custodyId: custody.id }, { at: until, key: `justice:free:${custody.id}` });
}

function goFree(custodyId: Id, at: Ms): void {
  const custody = custodyOf(custodyId);
  if (!custody) return;
  justice.set((s) => void (s.custody = null));
  note({
    office: 'police',
    kind: 'court',
    ref: `served:${custody.id}`,
    by: custody.place.name,
    text: `Released after ${Math.max(1, Math.round((at - custody.at) / DAY))} days: ${custody.reason}.`,
    at
  });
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
  const sitting = sittingFor(custody)?.at;
  return { at: (sitting ?? custody.until) - 39 * MINUTE, label: 'Skip to the drive to court' };
}

/** What they can walk up to from where they sit: the counter, or their own hearing. */
function openTo(custody: Custody): { id: Id; label: string } | undefined {
  const outside = tryService('outside');
  const { place, travellingTo } = outside?.whereabouts() ?? {};
  if (!place || travellingTo) return undefined;
  if (custody.where === 'station') {
    const desk = outside?.visits().find(({ id }) => id === custody.visitId);
    return desk?.status === 'open' ? { id: desk.id, label: 'Go to the counter' } : undefined;
  }
  const caller = outside
    ?.visits()
    .find((one) => one.arrival && one.status === 'open' && one.place.id === custody.place.id);
  if (caller) return { id: caller.id, label: `Turn to ${getActor(caller.withIds[0])?.name ?? 'them'}` };
  const sitting = custody.where === 'cell' ? sittingFor(custody) : undefined;
  return sitting && sitting.place.id === place.id && clock.now() >= sitting.at! - 45 * MINUTE
    ? { id: sitting.id, label: 'Go in to your hearing' }
    : undefined;
}

/** Where the player is locked up, for whoever wants to send them somewhere. */
export function held(): ReturnType<JusticeService['held']> {
  const { custody } = justice.get();
  if (!custody) return null;
  const visit = openTo(custody);
  const atCourt = custody.where === 'cell' && custody.place.id !== custody.station.id;
  const locked = custody.where === 'prison' || (custody.where === 'cell' && !atCourt);
  const travelling = !!tryService('outside')?.whereabouts().travellingTo;
  return {
    place: custody.place,
    until: custody.until,
    next: atCourt ? undefined : nextFor(custody),
    ...(visit && { visit }),
    ...(locked &&
      !travelling && {
        inside: {
          label: custody.where === 'prison' ? 'Go to the day room' : 'Look around the cell',
          visit: () => cellVisit(custody)
        }
      }),
    why:
      custody.where === 'prison'
        ? `You are in ${custody.place.name}, until ${new Date(custody.until).toLocaleDateString('en-US', { dateStyle: 'long' })}.`
        : atCourt
          ? visit
            ? `You are at ${custody.place.name}. They call your case.`
            : `You are being taken to ${custody.place.name}.`
          : custody.where === 'cell'
            ? `You are in a cell at ${custody.station.name}. The court sits ${sittingFor(custody)?.at ? `on ${dayText(sittingFor(custody)!.at!, custody.place)}` : `before ${dayText(custody.until, custody.place)}`}. You will be brought there.`
            : visit
              ? `You are under arrest at ${custody.station.name}. The sergeant is waiting for you.`
              : `You are under arrest. Somebody decides at ${custody.station.name}, by ${dayText(custody.until, custody.place)} at the latest.`
  };
}

/* ------------------------------------------------------- inside ---------------------------------------------------- */

/** Somebody who is in there too, for as long as the player is. */
function cellmate(custody: Custody): Id {
  const seed = `justice:cellmate:${custody.id}`;
  const base = persona(seed);
  const local = ownName(`justice_${base.id}`, seed, custody.country);
  return rememberActor({
    ...base,
    id: `justice_${base.id}`,
    name: local?.name ?? base.name,
    avatarUrl: undefined,
    handles: { phone: simulatedPhoneNumber(seed) },
    headline: undefined,
    location: custody.place.city
  }).id;
}

function cellVisit(custody: Custody): Omit<Visit, 'id' | 'status'> {
  const prison = custody.where === 'prison';
  const place: Place = {
    ...custody.place,
    id: `cell:${custody.place.id}`,
    name: prison ? custody.place.name : `A cell at ${custody.station.name}`,
    kind: 'government',
    category: prison ? 'Prison' : 'Police cell'
  };
  return {
    kind: CELL,
    title: prison ? custody.place.name : 'In the cell',
    place,
    withIds: [cellmate(custody)],
    ref: custody.id,
    situation: prison
      ? `${playerName()} serves a sentence here: ${custody.reason}. ${Math.max(0, Math.round((custody.until - clock.now()) / DAY))} days are left. The listed person serves time too, for something small and ordinary of their own.`
      : `${playerName()} has been charged (${custody.reason}) and waits in this cell until the court sits. The listed person waits for something of their own.`
  };
}

function cellDirection(visit: Visit): Direction | undefined {
  const custody = custodyOf(visit.ref);
  if (!custody) return { text: 'The door is open: the player is free to go. The scene ends (over).' };
  const prison = custody.where === 'prison';
  return {
    text: `LOCKED UP: ${prison ? 'the day room of a prison, between work, yard and count' : 'a police cell in the hours before court'}. Bare, loud or too quiet, badly lit, boring; tea, a television nobody chose, somebody who has been here before and knows how things go. An officer is behind the hatch and says what really happens next when asked. Whoever else is in here has their own trouble, their own humour, and no reason to be kind or cruel.
- Nobody is hurt, threatened with it or humiliated; no drugs, no weapons. Nobody gets out, and nobody can offer it: a joke about it is a joke.
- Real advice from somebody with experience is worth something: how the judge is in the morning, what not to say, that the free lawyer is better than none.
- What the player does in here is seen: the officer can write it up (write_up).
The law here: ${criminalLaw(custody.country).hold}`,
    now: `${prison ? 'It is an ordinary day inside.' : `The court sits on ${dayText(sittingFor(custody)?.at ?? custody.until, custody.place)}.`} The player can turn away from the talk whenever they like and is still locked in.`
  };
}

function cellOutcomes(visit: Visit): Ability[] {
  const custody = custodyOf(visit.ref);
  if (!custody) return [];
  const most = Math.floor((custody.until - custody.at) / DAY / 5);
  const off = custody.daysOff ?? 0;
  return [
    ...(custody.where === 'cell' ? dutyLawyer(custody) : []),
    {
      id: 'write_up',
      what: 'The officer writes into the file how the player behaved in here: trouble, or that they were decent. The judge can read it. text: one factual sentence.',
      allow: ({ text }) => (text?.trim() ? true : 'say what'),
      run: ({ text = '' }) => {
        note({
          office: 'police',
          kind: 'note',
          ref: `inside:${custody.id}:${Math.floor(clock.now() / DAY)}`,
          by: custody.place.name,
          text
        });
        return '';
      }
    },
    ...(custody.where === 'prison' && off < most
      ? [
          {
            id: 'days_off',
            what: `The officer in charge takes days off the sentence, for work in the kitchen, the library or the yard that the player really takes on, or for keeping the peace. Rare, and earned. amount: days, 1 to ${Math.min(3, most - off)}. text: for what.`,
            allow: ({ amount = 0, text }: { amount?: number; text?: string }) =>
              amount >= 1 && amount <= Math.min(3, most - off) && text?.trim() ? true : 'too many days',
            run: ({ amount = 1, text = '' }: { amount?: number; text?: string }) => {
              const days = Math.round(amount);
              patchCustody({ daysOff: off + days });
              shorten(custody.caseId!, Math.round((custody.until - custody.at) / DAY) - days);
              return `${days} ${days > 1 ? 'days were' : 'day was'} taken off the sentence: ${text}`;
            }
          }
        ]
      : [])
  ];
}

/* ------------------------------------------------------ the counter ------------------------------------------------ */

/** Somebody who is looked for walks in by themselves. The first one who types in the name sees it. */
export function counter(place: Place): Omit<Visit, 'id' | 'status'> | null {
  const { wanted } = justice.get();
  if (!wanted || !isPoliceStation(place)) return null;
  const [officer] = officersOf(place, 'desk');
  return {
    kind: COUNTER,
    title: `At the counter of ${place.name}`,
    place,
    withIds: [officer.actorId],
    situation: `${playerName()} walks into ${place.name} by themselves, without anybody having asked them to. ${officer.rank} ${officer.name}, number ${officer.badge}, sits at the counter. There is a warrant: ${playerName()} ${wanted.why}. The officer does not know the face, and has the name in front of them as soon as it is said or read off a paper.
The file:
${fileText('police', 8)}`
  };
}

const counterDirection = (visit: Visit): Direction => {
  const { wanted, custody } = justice.get();
  return {
    text:
      !wanted || custody
        ? 'The warrant is served. What comes next is up to the custody desk.'
        : `THE COUNTER of a police station. Asks what it is about and for the name; with the name the warrant is on the screen. Coming by themselves is worth something and is said and written down. It does not make the warrant go away: the officer arrests within two or three exchanges (arrest_player), politely, without handcuffs, and the custody desk is through the next door. If the player gives no name or says something else, the officer deals with that, like anybody at a counter.
The law: ${criminalLaw(visit.place.countryCode).hold}`
  };
};

function counterOutcomes(visit: Visit): Ability[] {
  const { wanted } = justice.get();
  const [officer] = officersOf(visit.place, 'desk');
  if (!wanted) return [];
  return [
    {
      id: 'arrest_player',
      what: 'The officer arrests the player on the warrant, here at the counter, and takes them through to the custody desk. text: the reason as it is told to them.',
      run: ({ text = '' }) => {
        note({
          office: 'police',
          kind: 'note',
          ref: `came:${wanted.since}`,
          by: `${officer.rank} ${officer.name}`,
          text: `${playerName()} came to ${visit.place.name} by themselves, although a warrant was out.`
        });
        // It is said at the counter first; the desk behind it takes over when the sentence is finished.
        schedule(
          'justice.book',
          {
            taken: {
              ref: visit.id,
              station: visit.place,
              country: visit.place.countryCode,
              reason: text.trim() || `a warrant: ${wanted.why}`,
              officers: [officer],
              forceId: '',
              force: policeIn(visit.place).name,
              maxFineCents: 100_000,
              facts: [
                `There was a warrant: ${playerName()} ${wanted.why}.`,
                'They came to the station by themselves.'
              ],
              ...(wanted.caseId && { caseId: wanted.caseId })
            }
          },
          { in: SECOND }
        );
        return `${officer.rank} ${officer.name} arrested ${playerName()} on the warrant, at the counter.`;
      }
    }
  ];
}

/** Two of them, the same ones for a week. */
export function officersOf(place: Place, shift = 'car'): Officer[] {
  const force = policeIn(place);
  return [0, 1].map((i): Officer => {
    const seed = `justice:officer:${place.city}:${shift}:${i}:${Math.floor(clock.now() / (7 * DAY))}`;
    const base = persona(seed);
    const local = ownName(`justice_${base.id}`, seed, place.countryCode);
    const rank = wordFor(force.officer, local?.presents);
    const actor = rememberActor({
      ...base,
      id: `justice_${base.id}`,
      name: local?.name ?? base.name,
      avatarUrl: undefined,
      handles: { phone: simulatedPhoneNumber(seed) },
      headline: `${rank}, ${force.name}`,
      occupation: `${rank}, ${force.name}`,
      location: place.city
    });
    return {
      actorId: actor.id,
      name: actor.name,
      rank,
      badge: String(1000 + (hash(seed) % 8999)),
      presents: local?.presents ?? 'neutral',
      age: i ? 'young' : 'middle'
    };
  });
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
    ...(outside
      ? [
          outside.outcomes(STATION, stationOutcomes),
          outside.outcomes(COUNSEL, () => []),
          outside.outcomes(COUNTER, counterOutcomes),
          outside.outcomes(CELL, cellOutcomes)
        ]
      : []),
    outside?.direct?.(STATION, stationDirection) ?? (() => undefined),
    outside?.direct?.(COUNTER, counterDirection) ?? (() => undefined),
    outside?.direct?.(CELL, cellDirection) ?? (() => undefined),
    bus.on('visit.ended', ({ visit, summary }) => ended(visit, summary)),
    onTask('justice.book', ({ taken }) => book(taken)),
    onTask('justice.decide', (job) => decideAlone(job)),
    onTask('justice.lawyer', ({ lawyerId, place }) => lawyerComes(lawyerId, place)),
    onTask('justice.court', ({ custodyId }) => toCourt(custodyId)),
    onTask('justice.free', ({ custodyId }, task) => goFree(custodyId, task.at)),
    holdTime('custody', () => {
      const now = held();
      if (!now?.next || now.next.at <= clock.now()) return null;
      // On the drive there it is the drive that lasts: two things to sit through at once would let nobody skip either.
      if (tryService('outside')?.whereabouts().travellingTo) return null;
      return { why: now.why.replace(/\.$/, ''), until: now.next.at, offer: now.next.label, mayRunFast: true };
    })
  ];
}
