import { z } from 'zod';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import {
  benchOf,
  chargedBy,
  criminalLaw,
  lawText,
  prosecutorTitle,
  timeToAppeal
} from '@/world/criminal-law';
import { usd } from '@/world/money';
import { localName } from '@/world/local-names';
import { fullName } from '@/world/personas';
import { byTheirName, playerName } from '@/world/player';
import { homeOf, judgeFor, lawyerActor, seatOf } from './cast';
import { citation, courtFor, courtTitle, docketNumber } from './courts';
import { change, enter } from './docket';
import { billCourtDay, defence, takeTheCase } from './defence';
import { activate, dropDuty, dutyFrom, forfeitBail, hanging, startDuty } from './duties';
import { setHearing } from './hearing';
import { enterJudgment, maybeClose } from './judgment';
import { receive } from './money';
import { recordOf } from './minds';
import { postNotice } from './post';
import { report } from './news';
import { allCases, caseOf, courtOf, engagementFor, law } from './state';
import { plan, planned, setDate } from './steps';
import type {} from '@/contracts/justice';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { CaseEntry, LegalCase, NewCase } from '@/contracts/law';
import type { Direction, SceneSoFar, Visit } from '@/contracts/outside';
import type { Court } from './courts';

/* The state against the player. There is no claim to answer in writing: there is a charge, a day in court, and a decision. */

export const isCriminal = (file: LegalCase): boolean => file.kind === 'criminal';

function criminalCourt(): Court {
  const home = homeOf();
  const { court, appeal } = criminalLaw(home.countryCode);
  const civil = courtFor({ kind: 'civil', cause: 'charge', demandCents: 0, home });
  return {
    ...civil,
    id: `crime.${home.countryCode.toLowerCase()}`,
    name: court.name,
    division: court.division || (home.countryCode === 'US' ? 'Criminal Division' : home.city),
    // Federal case systems do not carry what happens in a local criminal court, and a civil claim has other clerks.
    system: civil.system === 'ecf' ? 'odyssey' : civil.system,
    ...(home.countryCode === 'JM' && {
      host: 'parishcourt.gov.jm',
      registry: 'corporateareacriminal@parishcourt.gov.jm'
    }),
    // Another desk of the same courthouse.
    ...(home.countryCode === 'US' && { registry: civil.registry.replace(/^civil@/, 'criminal@') }),
    answerDays: 0,
    payDays: 28,
    appealDays: appeal.days,
    appeal: appeal.court,
    onlyDefendantAppeals: false,
    feeCents: 0,
    small: false
  };
}

/** Nobody meets a prosecutor who is called exactly like a lawyer they could have hired. */
function deskOf(court: Pick<Court, 'id' | 'country'>, caseId: Id): string {
  const first = rng(`prosecutor:${caseId}`).int(1, 3);
  const lawyers = Object.values(law.get().lawyers).map(({ name }) => name);
  const seeds = [0, 3, 6].map((more) => `prosecutor:${court.id}:${first + more}`);
  return seeds.find((seed) => !lawyers.includes(localName(seed, court.country)?.name ?? '')) ?? seeds[0];
}

/** How the two are called and spoken to depends on who they are in some languages. */
function rolesIn(file: LegalCase): {
  judge: string;
  address: string;
  prosecutor: string;
  law: string;
} {
  const court = courtOf(file);
  const rules = criminalLaw(court.country);
  const judge = localName(seatOf(court, file.id), court.country)?.presents;
  const prosecutor = localName(deskOf(court, file.id), court.country)?.presents;
  return {
    ...benchOf(rules, judge),
    prosecutor: prosecutorTitle(rules, prosecutor),
    law: lawText(court.country, judge, prosecutor)
  };
}

/** Always invented, at the real office: the same handful of people prosecute in one court. */
function prosecutor(court: Court, caseId: Id): { firm: string; lawyer: string; actorId: Id } {
  const rules = criminalLaw(court.country);
  const { prosecution } = rules;
  const seed = deskOf(court, caseId);
  const known = localName(seed, court.country);
  const name = known?.name ?? fullName(seed);
  const actor = lawyerActor({
    id: `prosecutor_${rng(seed)
      .int(1, 2 ** 40)
      .toString(36)}`,
    seed,
    name,
    firm: prosecution.office,
    domain: prosecution.domain ?? `prosecution.${court.country.toLowerCase()}.example`,
    city: court.city,
    headline: `${prosecutorTitle(rules, known?.presents)}, ${prosecution.office}`,
    voice:
      'brisk, dry, sure of the file, has thirty matters on the list today; not cruel, but tired of excuses and quick to quote people against themselves'
  });
  return { firm: prosecution.office, lawyer: actor.name, actorId: actor.id };
}

/** The charge is laid. What comes up before it is decided belongs to the same case. */
export function prosecute(input: NewCase): LegalCase {
  const at = input.at ?? clock.now();
  const known = allCases().find((c) => isCriminal(c) && !c.judgment && c.stage !== 'closed');
  if (known) {
    change(known.id, (d) => {
      d.witnessIds = [...new Set([...(d.witnessIds ?? []), ...(input.witnessIds ?? [])])];
      if (input.bail) d.bail = input.bail;
      if (input.bailCents) d.bailCents = input.bailCents;
    });
    putIn(known.id, input.papers ?? [], at);
    if (input.cause.toLowerCase() !== known.cause.toLowerCase())
      putIn(known.id, [{ title: `Further charge: ${input.cause}`, text: input.facts.slice(0, 1500) }], at);
    // Whoever did not come, or was charged before anybody had set a day, gets a day now.
    if (input.hearingAt) setHearing(known.id, input.hearingAt, at);
    return caseOf(known.id) ?? known;
  }
  const home = homeOf();
  const rules = criminalLaw(home.countryCode);
  const party = chargedBy(rules, home.countryCode, home.region);
  const court = criminalCourt();
  const id = newId('case');
  const file: LegalCase = {
    id,
    docket: citation(court, docketNumber(court, id, at, 'criminal')),
    court: courtTitle(court),
    courtId: court.id,
    host: court.host,
    track: 'ordinary',
    kind: 'criminal',
    title: home.countryCode === 'DE' ? `Strafsache gegen ${playerName()}` : `${party} v. ${playerName()}`,
    plaintiff: {
      actorId: input.actorId,
      name: party,
      counsel: prosecutor(court, id)
    },
    defendant: { name: playerName() },
    playerIs: 'defendant',
    ...(input.witnessIds?.length && { witnessIds: input.witnessIds }),
    ...(input.bail && { bail: input.bail }),
    ...(input.bailCents && { bailCents: input.bailCents }),
    cause: input.cause,
    facts: input.facts.slice(0, 3000),
    demandCents: Math.max(0, Math.round(input.demandCents)),
    relief: input.relief?.trim() || undefined,
    stage: 'hearing',
    openedAt: at,
    filedAt: at,
    servedAt: at,
    judge: judgeFor(court, id),
    deadlines: [],
    offers: [],
    orders: [],
    entries: []
  };
  law.set((s) => {
    s.courts[court.id] = court;
    s.cases[id] = file;
  });
  const paper = enter(
    id,
    {
      at,
      by: 'plaintiff',
      kind: 'complaint',
      title: rules.charge,
      text: `${file.plaintiff.name} charges **${playerName()}** with: **${input.cause}**.\n\n${file.facts}`
    },
    null
  );
  putIn(id, input.papers ?? [], at);
  bus.emit('case.changed', { case: caseOf(id) ?? file, event: 'opened' });
  takeTheCase(id);
  postNotice(caseOf(id) ?? file, paper, at, input.bail && `Until the hearing: ${input.bail}`);
  report(
    caseOf(id) ?? file,
    `${playerName()} charged with ${input.cause}`,
    `${file.facts.slice(0, 400)} The matter comes before the ${court.name}.`,
    at,
    2
  );
  setHearing(id, input.hearingAt ?? at + rng(`hearing:${id}`).int(4, 9) * DAY, at);
  signIn(id, at);
  return caseOf(id) ?? file;
}

/** 'Report to the station every Friday' is an appointment, not a word. */
function signIn(id: Id, at: Ms): void {
  const { bail = '', hearingAt = 0, duty } = caseOf(id) ?? {};
  if (
    duty ||
    hearingAt - at < 4 * DAY ||
    !/\breport|\bsign(s|ing)?[ -]?(in|on|the)\b|\bcheck[ -]?in/i.test(bail)
  )
    return;
  startDuty(id, { kind: 'bail', total: 1, done: 0, missed: 0, until: hearingAt }, at);
}

const putIn = (id: Id, papers: { title: string; text: string }[], at: Ms): void => {
  const known = new Set(caseOf(id)?.entries.map(({ title }) => title));
  for (const { title, text } of papers)
    if (!known.has(title)) enter(id, { at, by: 'plaintiff', kind: 'documents', title, text }, null);
};

/** Nobody is sent home a second time: a case that has sat once is decided the next time. */
const satBefore = (file: LegalCase): boolean =>
  file.entries.some(({ kind, title }) => kind === 'minutes' && title.endsWith('held'));

export function trialText(file: LegalCase): string {
  const roles = rolesIn(file);
  const old = hanging(file, clock.now());
  return `Criminal hearing: ${file.title}, charge: ${file.cause}. ${file.judge?.name ?? 'The judge'} presides (${roles.judge}, addressed as "${roles.address}"). The player is the accused. ${file.plaintiff.counsel?.lawyer} (${roles.prosecutor}) speaks for ${file.plaintiff.name}.${file.bail ? ` The accused is out on: ${file.bail}` : ''}
${
  old
    ? `From ${old.file.title}: ${old.file.judgment?.sentence}. ${old.duty.kind === 'suspended' ? `Those ${old.duty.total} days start if the accused is found guilty of anything now, on top of the new sentence.` : 'Probation is still running; a new conviction counts heavier.'}\n`
    : ''
}${roles.law}
Exhibits, as papers in the file, are called by their number in brackets.
${recordOf(file, { for: 'judge', room: 4200 })}`;
}

/* ------------------------------------------------- in the courtroom ----------------------------------------------- */

const progress = new Map<Id, SceneSoFar>();

/** In their own words, and not taken back since: "Not guilty" is the other thing. */
export const pleadedGuilty = ({ words = [] }: SceneSoFar): boolean => {
  const pleas = words.filter(
    (line) => line.startsWith(`${playerName()}:`) && /(guilty|schuldig)\b/i.test(line)
  );
  const last = pleas.at(-1);
  return !!last && !/\b(not|never|nicht|won't)\b[^.!?]*(guilty|schuldig)|unschuldig/i.test(last);
};

/** Where the hearing stands. The order is the law's; what is said in it is everybody's own. */
export function trialDirection(file: LegalCase, visit: Visit, so: SceneSoFar): Direction {
  progress.set(visit.id, so);
  if (file.judgment)
    return {
      text: 'The decision has been given. The judge asks whether it was understood, says until when one can appeal, and calls the next matter. Work for the community or probation starts with an appointment that comes by mail within a few days, with place and time; the judge says that when it is asked. The scene ends (over).'
    };
  if (visit.at && file.hearingAt !== visit.at)
    return {
      text: 'The matter was adjourned to another day. The judge names it, says that the accused is free until then, on their own word, and calls the next matter. The scene ends (over).'
    };
  const { turns } = so;
  const rules = criminalLaw(courtOf(file).country);
  const mine = defence(file.id);
  const again = satBefore(file);
  // Nothing is left to be proved: such a hearing is over in ten minutes and not in an hour.
  const pleaded = pleadedGuilty(so);
  const stage =
    pleaded && turns >= 2
      ? turns < 5
        ? 'The accused has pleaded guilty: the prosecution says in two sentences what happened, the defence what speaks for the accused, the judge asks one question.'
        : 'The accused has pleaded guilty and was heard. No further question: the judge pronounces the sentence NOW and says why.'
      : turns < 2
        ? 'The clerk or the judge calls the matter; the judge asks the accused for their name, the charge is read in one sentence, the judge asks how they plead.'
        : turns < 5
          ? 'The prosecution puts its case: what happened, with exhibit numbers and exact quotes; it calls the officer, who tells what they saw and can be asked by the defence.'
          : turns < 8
            ? 'The defence has the word: the accused is asked and may speak or stay silent, their lawyer asks and argues, the prosecution asks back.'
            : turns < 11
              ? 'Closing words: prosecution, then defence, then the judge asks the accused whether they want to say something last. Then the judge decides.'
              : 'Everything has been said. The judge decides NOW and says why.';
  return {
    text: `THE HEARING, exchange ${turns + 1} of about ${pleaded ? 'six' : 'ten'}. ${stage}${wasHeard(so) ? '' : ' It is too early for a finding or a sentence: the judge asks the next question instead.'} After a guilty plea there is no need for witnesses: the prosecution reads out what happened, with the player's own words; the defence says what speaks for the accused; the judge asks the accused themselves why they did it and what is different now, and does not let a rehearsed sorry pass; then the sentence. Somebody speaks in every beat; only one at a time.
- The judge leads: gives and takes the word, stops speeches, repeats a question that was dodged ("That was not my question"), rules on every objection at once with one word and at most one reason, and does not forget an insult or an interruption (a line that breaks off with a dash was cut off by the player). Contempt costs money, and only for shouting, insults or defying an order after a clear warning; somebody who speaks out of turn without knowing the rules is told how it goes, not fined.
- It is the player's day in court: whoever politely wants to ask or say something gets the word at the next moment, also with a lawyer. A question to a witness is put by the judge or by counsel right away and the witness answers it. The accused may change the plea themselves at any moment, over the head of their lawyer: the judge asks once whether they mean it, enters it and goes straight on to the sentence.
- Everybody says "${playerName()}", the whole name, to the accused and "the accused" about them; Mr, Ms, sir and madam are for the lawyers.
- What counts is the record: only what was said here or stands in a paper. The papers in the file are all there is: no recording, video, report or further witness is still to come, so nobody asks for one or waits for one. The player's own earlier words, on the calls and at the station, are quoted against them.
- Nobody in the room is on the player's side out of kindness, and the judge is not against them either: doubt has to be a real one, a good point changes minds, a lie that a paper disproves makes everything worse.
${
  mine
    ? `- The player's lawyer: ${mine.how} There is only this one: another one of theirs who is still in the room has been replaced and leaves now (leaves). They speak FOR the player without being asked: plead, object, question the witness, argue. When they tell their client something nobody else may hear, "do" is "whispers to you" and "say" the whispered words, at most 20: what to say or better not to say now. They do that at the beginning and whenever the client is about to hurt themselves, as well as they are able to see it. If the client contradicts what they told the lawyer, the lawyer is angry, in a whisper.`
    : `- The player has no lawyer. At the beginning the judge says so and asks whether they want ${rules.aid.title.toLowerCase()} (assign_duty_counsel) or speak for themselves.`
}
- A finding or a sentence only counts through its ability, used in the same moment in which the judge says it, with the same result and number. If one has been spoken already without it, use it now. The decision is spoken by the judge: finding, the one or two reasons that decided it, the sentence, the right to appeal to the ${rules.appeal.court} within ${timeToAppeal(rules)}.`,
    ...((turns >= 2 || again) && {
      now: `${again ? 'This case was adjourned once and ends today: there is no other day, and no report is waited for. What a report would say, the judge asks the accused here, in one question. ' : ''}${turns < 2 ? '' : `The hearing has been running for ${turns} exchanges. The matter has been called, the name taken, the charge read and the plea asked for: none of that is done a second time. Go on from the last line above.`}`
    }),
    stay: `You are the accused. You can leave when the court is done with you.`
  };
}

/** Nobody is sentenced in the first minute. */
const wasHeard = (so?: SceneSoFar): boolean => !so || (so.said >= 2 && so.turns >= 2) || so.turns >= 7;

const RESULTS = {
  dismissed: 'The charge is dismissed: not enough to answer, a mistake of the police, or withdrawn.',
  not_guilty: 'Not guilty after hearing the evidence.',
  discharged: 'Guilty, but admonished and discharged, with or without a condition.',
  fine: 'Guilty and a fine. amount: US dollars.',
  community_service: 'Guilty and unpaid work for the community. amount: hours, 20 to 400.',
  probation: 'Guilty and probation with conditions. amount: months, 3 to 36.',
  suspended: 'Guilty and a prison sentence that is suspended. amount: days of the sentence.',
  prison:
    'Guilty and prison at once. amount: days. Only for something serious or somebody who has been here before.'
} as const;
type Result = keyof typeof RESULTS;

function sentenceText(result: Result, amount: number): string {
  switch (result) {
    case 'dismissed':
      return 'Charge dismissed';
    case 'not_guilty':
      return 'Not guilty';
    case 'discharged':
      return 'Guilty, admonished and discharged';
    case 'fine':
      return `Guilty, fine of ${usd(Math.round(amount * 100))}`;
    case 'community_service':
      return `Guilty, ${Math.round(amount)} hours of community service`;
    case 'probation':
      return `Guilty, ${Math.round(amount)} months of probation`;
    case 'suspended':
      return `Guilty, ${Math.round(amount)} days of prison, suspended`;
    case 'prison':
      return `Guilty, ${Math.round(amount)} days of prison`;
  }
}

const limits = (file: LegalCase): Record<Result, [number, number]> => ({
  dismissed: [0, 0],
  not_guilty: [0, 0],
  discharged: [0, 0],
  fine: [1, Math.max(50, file.demandCents / 100)],
  community_service: [20, 400],
  probation: [3, 36],
  suspended: [7, 730],
  prison: [1, 365]
});

/** The decision takes effect: in the record, in the player's accounts, and in what the police knows. */
export function decided(file: LegalCase, result: Result, amount: number, reasons: string, at: Ms): string {
  const free = result === 'dismissed' || result === 'not_guilty';
  const sentence = sentenceText(result, amount);
  const court = courtOf(file);
  billCourtDay(file, at);
  reasons = byTheirName(reasons);
  const duty = dutyFrom(result, amount, at);
  enterJudgment(
    file.id,
    {
      winner: free ? 'defendant' : 'plaintiff',
      amountCents: result === 'fine' ? Math.round(amount * 100) : 0,
      costsCents: 0,
      orders:
        result === 'community_service'
          ? [{ text: `${Math.round(amount)} hours of unpaid work for the community`, days: 120 }]
          : result === 'probation'
            ? [
                {
                  text: 'Every appointment the probation officer makes is kept',
                  days: Math.round(amount) * 30
                }
              ]
            : [],
      reasons,
      sentence
    },
    { at }
  );
  const justice = tryService('justice');
  justice?.note({
    office: 'police',
    kind: 'court',
    ref: file.docket,
    by: file.judge?.name ?? court.name,
    text: `${court.name}, ${file.cause}: ${sentence}. ${reasons.replace(/\s+/g, ' ').match(/^.{40,300}?[.!?](?=\s|$)/)?.[0] ?? reasons.slice(0, 260)}`,
    at
  });
  change(file.id, (draft) => void (draft.bailCents = 0));
  if (duty) startDuty(file.id, duty, at);
  const days = (result === 'prison' ? Math.round(amount) : 0) + (free ? 0 : activate(file, at));
  if (days) justice?.jail({ days, caseId: file.id, why: file.cause });
  return `${file.judge?.name ?? 'The judge'} decided in ${file.title}: ${sentence}.`;
}

const undecided = (file: LegalCase): true | string =>
  caseOf(file.id)?.judgment ? 'the case is already decided' : true;

export function trialOutcomes(file: LegalCase, visit: Visit, contempt: Ability[]): Ability[] {
  if (file.judgment) return [];
  const bounds = limits(file);
  const rules = criminalLaw(courtOf(file).country);
  const results = (Object.keys(RESULTS) as Result[])
    // A sentence that is spoken and then does not count is worse than one question more: until then it is not on offer.
    .filter((result) => result === 'dismissed' || wasHeard(progress.get(visit.id)))
    .map((result): Ability => {
      const [least, most] = bounds[result];
      return {
        id: `decide_${result}`,
        what: `The judge decides${rules.jury.startsWith('None') ? '' : ' (with whoever decides there)'}: ${RESULTS[result]}${result === 'fine' ? ` At most ${Math.round(most)}.` : ''} In the same moment the judge says it aloud in plain words: guilty or not, what the sentence is, how much or how long. text: the reasons as they go into the record, 40 to 110 words.`,
        allow: ({ amount = 0, text }) => {
          if ((text?.trim().length ?? 0) < 30) return 'a decision needs reasons';
          if (most && (amount < least || amount > most)) return `between ${least} and ${Math.round(most)}`;
          return undecided(file);
        },
        run: ({ amount = 0, text = '' }) => decided(file, result, amount, text, clock.now())
      };
    });
  const counsel: Ability[] = defence(file.id)
    ? []
    : [
        {
          id: 'assign_duty_counsel',
          what: `The player wants a lawyer and has none: the court gives them the ${rules.aid.title.toLowerCase()}, who is in the building and comes in a minute.`,
          run: () => {
            const free = tryService('law')?.defenders?.()[0];
            if (!free) return '';
            const hired = tryService('law')?.retain?.(free.id, {
              source: null,
              about: `Defence against the charge of ${file.cause}`,
              caseId: file.id
            });
            if (!hired?.ok) return '';
            tryService('justice')?.bring?.(free.id, visit.place);
            return `The court assigned ${free.name}, ${free.title}, to ${playerName()}.`;
          }
        }
      ];
  return [
    ...results,
    ...counsel,
    {
      id: 'adjourn',
      what: 'The judge stops for today and sets another day, only when it cannot go on at all: a witness or a paper that decides the case is missing, or a lawyer who came this minute. Not for taking instructions, that takes a minute in the room. The accused goes home until then, also when they were brought from a cell. amount: days from now, 3 to 45. text: the reason.',
      allow: ({ amount = 0 }) =>
        satBefore(file)
          ? 'it was adjourned once already and has to be decided today'
          : (progress.get(visit.id)?.turns ?? 0) >= 7
            ? 'everybody has been heard: the judge decides today, on what is there'
            : amount < 3 || amount > 45
              ? 'between 3 and 45 days'
              : undecided(file),
      run: ({ amount = 14, text = '' }) => {
        // Whoever was brought here from a cell walks out by the front door.
        if (file.bail?.startsWith('kept in custody'))
          change(file.id, (draft) => void (draft.bail = 'free until the new date, on their own word'));
        setHearing(file.id, clock.now() + amount * DAY, clock.now(), text);
        return `The hearing in ${file.title} was adjourned.`;
      }
    },
    ...contempt
  ];
}

const VERDICT = `You are the judge named in the record, in a simulated world, and decide a criminal case after the hearing: by the law and the habits of that country, on what stands in the record and what was said, not on sympathy. Doubt that a careful person would have goes to the accused. A lawyer who found a real weakness has found it. For a first small matter courts are mild; for somebody with a file they are not.
- result and amount as listed. This is no claim for money: a sum in the record is the highest fine the law allows, and is not mentioned. reasons: 60 to 150 words, as a judge of that country writes them: what is established, what decided it, why this sentence.`;

/** When the hearing ended without a decision, the judge writes it. */
export async function writeVerdict(file: LegalCase, why: string | undefined, at: Ms): Promise<void> {
  if (file.judgment || file.stage === 'closed') return;
  const bounds = limits(file);
  const mine = defence(file.id);
  const answer = await brain.json({
    task: 'law.verdict',
    lane: 'react',
    effort: 'medium',
    system: VERDICT,
    maxTokens: 1500,
    schema: z.object({
      weighing: z.string().describe('under 50 words, for yourself'),
      result: z.enum(Object.keys(RESULTS) as [Result, ...Result[]]),
      amount: z.number(),
      reasons: z.string()
    }),
    prompt: [
      trialText(file),
      mine && `For the accused: ${mine.how}`,
      why && `What happened at the hearing: ${why.slice(0, 1200)}`,
      `Results: ${Object.entries(RESULTS)
        .map(([id, what]) => `${id}: ${what}`)
        .join(' ')} The highest fine is ${usd(file.demandCents)}.`
    ]
      .filter(Boolean)
      .join('\n')
  });
  const [least, most] = bounds[answer.result];
  decided(
    file,
    answer.result,
    Math.min(most, Math.max(least, Number.isFinite(answer.amount) ? answer.amount : least)),
    answer.reasons.trim(),
    at
  );
}

/** The case was called and nobody stood up. That is an offence of its own nearly everywhere. */
export function notInCourt(file: LegalCase, at: Ms): void {
  const justice = tryService('justice');
  const held = justice?.held();
  if (held) {
    // Whoever is locked up cannot come by themselves, and is not blamed for a van that did not drive.
    const day = Math.max(at, caseOf(file.id)?.hearingAt ?? 0) + 2 * DAY;
    if ((caseOf(file.id)?.hearingAt ?? 0) <= clock.now())
      setHearing(
        file.id,
        day,
        clock.now(),
        `${file.defendant.name} was in custody and was not brought before the court. That is not held against the accused.`
      );
    return;
  }
  const forfeited = forfeitBail(file, at);
  enter(file.id, {
    at,
    by: 'court',
    kind: 'minutes',
    title: `No appearance by ${file.defendant.name}`,
    text: `The case was called. There was no appearance by ${file.defendant.name}${engagementFor(file.id) ? `; ${file.defendant.counsel?.lawyer} could not say where the client is` : ''}. A warrant is issued.${forfeited} The hearing goes on as soon as the accused is before the court.`
  });
  const entry = caseOf(file.id)?.entries.at(-1);
  if (entry) postNotice(caseOf(file.id) ?? file, entry, at);
  if (justice)
    justice.want({ why: `did not come to court for ${file.title} (${file.cause})`, caseId: file.id });
  else plan(file.id, 'decide', at + 3 * DAY, { why: 'The accused did not appear.' });
}

/** A case in which nothing would ever happen again gets a day in court: nobody waits for ever because a van was late. */
export function wakeStuck(): void {
  const justice = tryService('justice');
  const now = clock.now();
  if (justice?.held() || justice?.wanted?.()) return;
  for (const file of allCases()) {
    if (!isCriminal(file) || file.judgment || file.stage === 'closed') continue;
    if ((file.hearingAt ?? 0) > now || planned(file.id, 'decide') || planned(file.id, 'hearing')) continue;
    const visit = tryService('outside')
      ?.visits()
      .find(({ id }) => id === file.hearing?.visitId);
    if (visit && ['open', 'here'].includes(visit.status)) continue;
    setHearing(file.id, now + 6 * DAY, now, 'The matter was not finished and is put on the list again.');
  }
}

/* ------------------------------------------------------ on appeal ------------------------------------------------- */

const APPEAL_COURT = `You sit in the higher court named below, in a simulated world, and decide the appeal of somebody who was convicted, on the record alone. You ask: was there evidence on which one could convict, was the hearing fair, does the sentence fit what was done and who did it. You do not try the case again, and most appeals fail; but a finding nothing in the record carries falls, and a sentence far harder than others get for the same is made milder.`;

/** The higher court looks at guilt and sentence. What it changes, changes in the player's life at once. */
export async function appealConviction(file: LegalCase, notice: CaseEntry, at: Ms): Promise<void> {
  const court = courtOf(file);
  const bounds = limits(file);
  const milder = (Object.keys(RESULTS) as Result[]).filter((id) => id !== 'dismissed' && id !== 'not_guilty');
  const answer = await brain.json({
    task: 'law.appeal',
    lane: 'react',
    effort: 'medium',
    system: APPEAL_COURT,
    maxTokens: 1400,
    schema: z.object({
      weighing: z.string().describe('under 50 words, for yourself'),
      result: z.enum(['affirmed', 'quashed', 'milder']),
      sentence: z.enum(milder as [Result, ...Result[]]).describe('for milder: the new sentence'),
      amount: z.number().describe('for milder: dollars, hours, months or days; else 0'),
      reasons: z.string().describe('the decision in Markdown, 90 to 170 words, as that court writes')
    }),
    prompt: [
      `<record>\n${recordOf(file, { for: 'judge', room: 6000 })}\n</record>`,
      `You are the ${court.appeal}. The appeal is [${notice.number ?? ''}], from ${file.defendant.name}. The decision below: ${file.judgment?.sentence}.`,
      `affirmed: it stands. quashed: the conviction falls, free. milder: guilty, but another sentence: ${milder.map((id) => `${id}: ${RESULTS[id]}`).join(' ')}`
    ].join('\n')
  });
  const now = caseOf(file.id);
  if (!now?.judgment || now.stage !== 'appeal') return;
  const [least, most] = bounds[answer.sentence];
  const amount = Math.min(most, Math.max(least, Number.isFinite(answer.amount) ? answer.amount : least));
  decidedOnAppeal(
    now,
    answer.result === 'milder' ? { result: answer.sentence, amount } : { result: answer.result },
    byTheirName(answer.reasons.trim()),
    at
  );
}

export function decidedOnAppeal(
  file: LegalCase,
  decision: { result: 'affirmed' | 'quashed' } | { result: Result; amount: number },
  reasons: string,
  at: Ms
): void {
  const court = courtOf(file);
  const { result } = decision;
  const amount = 'amount' in decision ? decision.amount : 0;
  const justice = tryService('justice');
  const free = result === 'quashed';
  const sentence =
    result === 'affirmed'
      ? (file.judgment?.sentence ?? '')
      : free
        ? 'Conviction quashed'
        : sentenceText(result as Result, amount);
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'judgment',
    title: `${court.appeal}: ${result === 'affirmed' ? 'the decision stands' : sentence}`,
    text: reasons
  });
  if (result !== 'affirmed') {
    const duty = dutyFrom(result, amount, at);
    const fine = result === 'fine' ? Math.round(amount * 100) : 0;
    dropDuty(file.id, at);
    change(
      file.id,
      (d) => {
        if (!d.judgment || !d.outcome) return;
        Object.assign(d.judgment, {
          winner: free ? 'defendant' : 'plaintiff',
          amountCents: fine,
          sentence,
          payBy: at + 14 * DAY
        });
        d.outcome.result = free ? 'won' : 'lost';
        d.outcome.amountCents = fine;
        for (const x of d.deadlines) if (x.kind === 'payment' && !x.metAt && !x.missedAt) x.metAt = at;
      },
      'moved'
    );
    // Whoever had paid too much gets it back.
    const back = (file.judgment?.paidCents ?? 0) - fine;
    if (back > 0) {
      receive(file, back, `Repayment after the appeal in ${file.title}`, at);
      change(file.id, (d) => void (d.judgment && (d.judgment.paidCents = fine)));
    }
    justice?.shorten?.(file.id, result === 'prison' ? Math.round(amount) : 0);
    if (duty) startDuty(file.id, duty, at);
  }
  change(file.id, (d) => void (d.stage = 'judgment'), 'moved');
  const updated = caseOf(file.id) ?? file;
  justice?.note({
    office: 'police',
    kind: 'court',
    ref: `${file.docket}:appeal`,
    by: court.appeal,
    text: `${court.appeal}, ${file.cause}: ${result === 'affirmed' ? `the decision stands (${sentence})` : sentence}.`,
    at
  });
  postNotice(updated, entry, at);
  report(
    updated,
    `${court.appeal} ${result === 'affirmed' ? 'upholds the conviction' : free ? 'quashes the conviction' : 'gives a milder sentence'} in ${file.title}`,
    reasons.replace(/[#*]/g, ''),
    at
  );
  const owed = updated.judgment ? updated.judgment.amountCents - updated.judgment.paidCents : 0;
  if (owed > 0)
    setDate(file.id, {
      kind: 'payment',
      side: 'defendant',
      what: `Pay ${usd(owed)} under the judgment`,
      dueAt: at + 14 * DAY,
      setAt: at
    });
  maybeClose(file.id, at);
}
