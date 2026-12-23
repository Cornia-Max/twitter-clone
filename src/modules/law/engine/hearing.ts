import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { byTheirName } from '@/world/player';
import { usd } from '@/world/money';
import { homeOf } from './cast';
import { change, courtDay, enter, opponentOf, theirSide } from './docket';
import { isCriminal, notInCourt, trialDirection, trialOutcomes, trialText, wakeStuck } from './criminal';
import { defence } from './defence';
import { closeCase, dropVisit, enterJudgment } from './judgment';
import { levy } from './money';
import { touchables } from './orders';
import { recordOf } from './minds';
import { postNotice } from './post';
import { acceptOffer, makeOffer } from './settle';
import { allCases, caseOf, courtOf, engagementFor } from './state';
import { plan, planned } from './steps';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';
import type { Direction, SceneSoFar, Visit } from '@/contracts/outside';

/* A day in court: the player goes there, or sends a lawyer, or joins by video, or lets it pass. */

export const HEARING = 'law.hearing';
const LENGTH = 90 * MINUTE;

const nameOfHearing = (file: LegalCase): string =>
  isCriminal(file)
    ? 'Criminal hearing'
    : file.track === 'small'
      ? 'Small claims hearing'
      : file.track === 'urgent'
        ? 'Injunction hearing'
        : file.track === 'arbitration'
          ? 'Arbitration hearing'
          : 'Hearing';

const comeYourself = (): string =>
  tryService('justice')?.held()
    ? 'You are in custody and will be brought there.'
    : 'You have to come yourself. If you do not appear, a warrant is issued.';

/** The court sets a date and tells everybody. */
export function setHearing(caseId: Id, wanted: Ms, now: Ms = clock.now(), why?: string): void {
  const file = caseOf(caseId);
  if (!file || file.stage === 'closed') return;
  const court = courtOf(file);
  const at = courtDay(wanted, file.track === 'urgent' ? 9 : 10, homeOf().timezone);
  dropVisit(file, 'The court moved the date');
  const moved = !!file.hearingAt;
  const mode = file.hearing?.mode ?? 'person';
  const when = new Date(at).toLocaleString('en-US', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: homeOf().timezone
  });
  change(caseId, (draft) => {
    draft.hearingAt = at;
    draft.hearing = { mode, ...(file.hearing?.counselAttends && { counselAttends: true }) };
  });
  const entry = enter(
    caseId,
    {
      at: now,
      by: 'court',
      kind: 'notice',
      title: `${moved ? 'Notice of new hearing date' : `Notice of ${nameOfHearing(file).toLowerCase()}`}: ${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: homeOf().timezone })}`,
      text: `${why ? `${why}\n\n` : ''}The ${nameOfHearing(file).toLowerCase()} in this matter is set for **${when}** before ${file.judge?.name ?? 'the court'}, ${court.name}, ${court.city}.\n\n${isCriminal(file) ? `The charge is ${file.cause}. You may bring a lawyer; if you cannot pay for one, ask for one before the hearing starts.` : 'Bring the documents you rely on.'} ${isCriminal(file) ? comeYourself() : file.playerIs === 'defendant' ? 'If you do not appear, the court can decide against you in your absence.' : 'If you do not appear, the court can dismiss your claim.'}${isCriminal(file) ? '' : ' A request to attend by video or to have the matter decided on the papers must be made before the hearing.'}`
    },
    'moved'
  );
  const updated = caseOf(caseId);
  if (updated) postNotice(updated, entry, now);
  if (isCriminal(file)) tryService('justice')?.lift?.(caseId);
  plan(caseId, 'hearing', Math.max(now, at - 45 * DAY));
  // A lawyer who is any good sits down with the client before the day.
  plan(caseId, 'counsel', Math.max(now + HOUR, at - 2 * DAY), {
    entryId: 'preparation',
    why: `The hearing is on ${when}. Tell the client what will happen there, what they will be asked, what they had better not say, and what you still need from them.`
  });
}

/** Arranges the visit. From here on being there is a matter of getting there. */
export async function arrangeHearing(file: LegalCase, now: Ms): Promise<void> {
  const { hearingAt, hearing } = file;
  if (!hearingAt || file.stage === 'closed') return;
  const outside = tryService('outside');
  if (hearing?.mode === 'papers' || !outside) {
    plan(file.id, 'decide', Math.max(now, hearingAt + 4 * HOUR), { why: 'on the papers' });
    if (hearing?.mode !== 'papers') change(file.id, (draft) => void (draft.hearing = { mode: 'papers' }));
    return;
  }
  const found = await outside.nearest('court');
  const visit = outside.arrange({
    kind: HEARING,
    title: `${nameOfHearing(file)}: ${file.title}`,
    // The next courthouse on the map may be another one: the paper says which court sits, and that is where one goes.
    place: { ...found, name: courtOf(file).name },
    at: hearingAt,
    // Nobody who comes in a prison van is late by their own fault.
    until: hearingAt + (isCriminal(file) && tryService('justice')?.held() ? 6 * HOUR : 30 * MINUTE),
    ...courtroom(file),
    binding: true,
    ref: file.id,
    byVideo: hearing?.mode === 'video'
  });
  change(file.id, (draft) => {
    draft.hearing = { ...draft.hearing, mode: draft.hearing?.mode ?? 'person', visitId: visit.id };
  });
}

/** Who will be there and what they know, as the file stands. */
function courtroom(file: LegalCase): Pick<Visit, 'withIds' | 'situation' | 'note'> {
  const party = opponentOf(file);
  const opponent = getActor(party.actorId ?? '');
  const lawyer = file.hearing?.counselAttends !== false ? engagementFor(file.id) : undefined;
  return {
    withIds: [
      file.judge?.actorId,
      party.counsel?.actorId,
      opponent && opponent.kind !== 'org' ? opponent.id : undefined,
      lawyer?.lawyerId,
      // One officer is enough, and is asked by both sides.
      ...(file.witnessIds?.slice(0, 1) ?? [])
    ].filter((id): id is Id => !!id),
    situation: isCriminal(file) ? trialText(file) : situationOf(file, courtOf(file).name),
    note: isCriminal(file)
      ? `The charge: ${file.cause}.\n${comeYourself()}${file.bail ? `\nUntil then: ${file.bail}.` : ''}`
      : `${file.docket}, ${file.court}${file.judge ? `, before ${file.judge.name}` : ''}.\nBring the papers you rely on. ${
          lawyer
            ? `${getActor(lawyer.lawyerId)?.name ?? 'Your lawyer'} will be there and can speak for you if you do not come.`
            : file.playerIs === 'defendant'
              ? 'If nobody appears for you, the court can decide against you in your absence.'
              : 'If nobody appears for you, your claim can be dismissed.'
        }`
  };
}

/** Lawyers are hired and papers are filed after the date was set: nobody comes to court with an old file. */
function bringUpToDate(file: LegalCase): void {
  const outside = tryService('outside');
  const visit = outside?.visits().find(({ id }) => id === file.hearing?.visitId);
  if (visit?.status === 'open') outside?.amend?.(visit.id, courtroom(file));
}

function situationOf(file: LegalCase, court: string): string {
  const party = opponentOf(file);
  return `${nameOfHearing(file)} before ${file.judge?.name ?? 'the judge'} at the ${court}. The player is the ${file.playerIs}; the other side is ${party.name}${party.counsel ? `, represented by ${party.counsel.lawyer}` : ', without a lawyer'}. The judge runs it: opening, the claimant's case, questions to each side with the papers in hand, closing words, then a ruling or a date for one. Opposing counsel objects, quotes the player's own words back and pounces on contradictions. Nobody lets the player ramble; contempt has a price. A hearing takes a handful of exchanges, not an afternoon.\n${recordOf(file, { for: 'judge', room: 3200 })}`;
}

const caseOfVisit = (visit: Visit): LegalCase | undefined => caseOf(visit.ref);

/** The price of insulting a court, whatever it is about. */
const contemptOf = (file: LegalCase): Ability => ({
  id: 'fine_for_contempt',
  what: 'The judge fines the player on the spot for insulting the court, lying openly or refusing to be quiet, after a warning. amount: 100 to 2000 dollars. text: what for.',
  allow: ({ amount = 0 }) => (amount >= 100 && amount <= 2000 ? true : 'between 100 and 2000 dollars'),
  run: ({ amount = 100, text = '' }) => {
    const cents = Math.round(amount * 100);
    const taken = levy(file, cents, clock.now());
    const entry = enter(file.id, {
      at: clock.now(),
      by: 'court',
      kind: 'order',
      title: `Order holding ${file[file.playerIs].name} in contempt`,
      text: `${text}\n\nA fine of ${usd(cents)} is imposed${taken < cents ? `; ${usd(taken)} could be collected` : ' and was collected'}.`
    });
    postNotice(caseOf(file.id) ?? file, entry, clock.now());
    return `The judge fined the player ${usd(cents)} for contempt.`;
  }
});

/** What the judge has said at the end counts: nobody pleads again after it. */
function settledInTheRoom({ id }: LegalCase, visit: Visit): string | undefined {
  const file = caseOf(id);
  if (!file || file.judgment || file.stage === 'closed') return 'The case has been decided.';
  if (file.hearing?.visitId !== visit.id) return 'The hearing was adjourned to another day.';
  if (planned(id, 'decide')) return 'The judge has reserved the decision and will give it in writing.';
  return undefined;
}

/** What can really come out of a hearing. The judge does these, or the other side offers the last one. */
export function hearingOutcomes(visit: Visit): Ability[] {
  const file = caseOfVisit(visit);
  if (!file || file.stage === 'closed' || file.judgment) return [];
  const undecided = (): true | string =>
    settledInTheRoom(file, visit) ? 'this hearing is already over' : true;
  const max = file.demandCents / 100;
  const contempt = contemptOf(file);
  const things = touchables(file);
  if (isCriminal(file)) return trialOutcomes(file, visit, [contempt]);
  return [
    {
      id: 'rule_from_the_bench',
      what: `The judge decides the case now, after both sides have been heard. amount: dollars the defendant has to pay, at most ${max}. text: "the reasons, 40 to 120 words | what the defendant has to do or stop besides money, or nothing". 0 and nothing = the claim is dismissed.${things.length ? ` Such an order can be about: ${things.map(({ ref, what }) => `${ref} ${what}`).join('; ')}. Name its number.` : ''}`,
      allow: ({ amount, text }) =>
        amount === undefined || amount < 0 || amount > max
          ? `the amount must be between 0 and ${max}`
          : !text
            ? 'a ruling needs reasons'
            : undecided(),
      run: ({ amount = 0, text = '' }) => {
        const [reasons, ...rest] = text.split('|');
        const order = rest.join(' ').trim();
        const ordered = order.length > 6 && !/^(nothing|none|no order)\b/i.test(order);
        const wins = amount > 0 || ordered;
        enterJudgment(file.id, {
          winner: wins ? 'plaintiff' : 'defendant',
          amountCents: Math.round(amount * 100),
          costsCents: 0,
          orders: ordered
            ? [
                {
                  text: order.replace(/^\s*t\d\s*[:,-]?\s*/, ''),
                  days: 14,
                  touches: things.find(({ ref }) => new RegExp(`\\b${ref}\\b`).test(order))?.touches
                }
              ]
            : [],
          reasons: reasons.trim()
        });
        return `${file.judge?.name ?? 'The judge'} ruled in ${file.title}: ${amount ? `${file.defendant.name} pays ${usd(Math.round(amount * 100))}` : wins ? 'the claimant prevails' : 'the claim is dismissed'}.`;
      }
    },
    {
      id: 'reserve_judgment',
      what: 'The judge has heard enough and will decide in writing within days.',
      allow: undecided,
      run: () => {
        plan(file.id, 'decide', clock.now() + 6 * DAY);
        return `The decision in ${file.title} will come in writing.`;
      }
    },
    {
      id: 'adjourn',
      what: 'The judge stops for today and sets another day, for a good reason only: missing documents or witnesses, an illness, talks that need time. amount: days from now, 7 to 60. text: the reason.',
      allow: ({ amount = 0 }) => (amount < 7 || amount > 60 ? 'between 7 and 60 days' : undecided()),
      run: ({ amount = 21, text = '' }) => {
        setHearing(file.id, clock.now() + amount * DAY, clock.now(), text);
        return `The hearing in ${file.title} was adjourned.`;
      }
    },
    {
      id: 'settle_in_the_corridor',
      what: `The two sides agree on an amount the defendant pays to end it, spoken out loud and accepted by both. amount: dollars, up to ${max}. text: other terms, or nothing.`,
      allow: ({ amount }) =>
        amount === undefined || amount < 0 || amount > max ? `an amount up to ${max}` : undecided(),
      run: ({ amount = 0, text = '' }) => {
        const offer = makeOffer(file.id, theirSide(file), {
          amountCents: Math.round(amount * 100),
          terms: text
        });
        const agreement = offer && acceptOffer(file.id, offer.id);
        return agreement
          ? `Both sides agreed to settle ${file.title} for ${usd(Math.round(amount * 100))}; the agreement is out for signature.`
          : 'The settlement talks led nowhere.';
      }
    },
    contempt
  ];
}

function ended(visit: Visit, summary: string): void {
  const file = caseOfVisit(visit);
  if (visit.kind !== HEARING || !file || file.stage === 'closed') return;
  /** A new date may have been set in the courtroom. */
  const current = file.hearing?.visitId === visit.id;
  const at = Math.min(clock.now(), (visit.until ?? clock.now()) + LENGTH);
  if (visit.status === 'done') {
    enter(file.id, {
      at: clock.now(),
      by: 'court',
      kind: 'minutes',
      title: `${nameOfHearing(file)} held`,
      text: byTheirName(summary),
      heard: heard
        .get(visit.id)
        ?.slice(-18)
        .map((line) => line.slice(0, LONGEST_LINE))
        .join('\n')
    });
    heard.delete(visit.id);
    const now = caseOf(file.id);
    // Judgment, new date or settlement may already have come out of it.
    if (current && now && !now.judgment)
      plan(file.id, 'decide', clock.now() + (isCriminal(now) ? 10 * MINUTE : 5 * DAY), { why: summary });
    return;
  }
  if (!current) return;
  if (isCriminal(file)) return notInCourt(file, at);
  const held = tryService('justice')?.held();
  const lawyer = engagementFor(file.id);
  if (lawyer && file.hearing?.counselAttends !== false) {
    enter(file.id, {
      at,
      by: 'court',
      kind: 'minutes',
      title: `${nameOfHearing(file)} held`,
      text: `${file[file.playerIs].name} did not appear in person and was represented by ${file[file.playerIs].counsel?.lawyer ?? 'counsel'}. ${opponentOf(file).name} appeared. Both sides were heard and the matter was submitted.`
    });
    plan(file.id, 'decide', at + 5 * DAY);
    return;
  }
  if (held)
    return setHearing(
      file.id,
      Math.max(held.until, clock.now()) + 6 * DAY,
      clock.now(),
      `${file[file.playerIs].name} was in custody and could not come.`
    );
  absent(file.id, at);
}

/** The judge decides days later, and what was said counts more then than the clerk's one sentence about it. */
const heard = new Map<Id, string[]>();
const LONGEST_LINE = 260;

/** Civil courts have their order too, only shorter. */
function direction(visit: Visit, so: SceneSoFar): Direction | undefined {
  const file = caseOfVisit(visit);
  if (!file) return undefined;
  if (so.words?.length) heard.set(visit.id, so.words);
  if (isCriminal(file)) return trialDirection(file, visit, so);
  const mine = defence(file.id);
  const settled = settledInTheRoom(file, visit);
  return {
    text: settled
      ? `${settled} The judge has risen, the clerk collects the files and the next matter is waiting; nobody argues the case any more. A last word in the aisle at most, then the scene ends (over).`
      : `The hearing, exchange ${so.turns + 1} of about eight: ${so.turns < 2 ? 'who is here, and the claim in two sentences' : so.turns < 5 ? 'questions to each side with the papers in hand' : so.turns < 7 ? 'closing words of both sides' : 'the judge rules or says when the decision comes'}. When the judge announces an outcome (rules, reserves judgment, adjourns), the matching ability is used in that same answer: words alone enter nothing in the record, and the case would hang. The judge gives and takes the word, rules on objections with one word, repeats a question that was dodged. A line that breaks off with a dash was cut off by the player, and the judge does not like it.${mine ? ` The player's lawyer: ${mine.how} They speak for the player without being asked, object and argue. What only the client may hear: "do" is "whispers to you", "say" the whispered words.` : ''}`
  };
}

/** The player did not come. A claimant who stays away loses the claim; a defendant loses the word. */
export function absent(caseId: Id, at: Ms): void {
  const file = caseOf(caseId);
  if (!file || file.stage === 'closed' || file.judgment) return;
  const { name } = file[file.playerIs];
  enter(caseId, {
    at,
    by: 'court',
    kind: 'minutes',
    title: `${nameOfHearing(file)}: no appearance by ${name}`,
    text: `The case was called. ${opponentOf(file).name} appeared. There was no appearance by or for ${name}, and no reason was given to the court.`
  });
  if (file.playerIs === 'plaintiff') {
    const order = enter(caseId, {
      at,
      by: 'court',
      kind: 'order',
      title: 'Order of dismissal',
      text: `${name} did not appear to prove the claim. The case is dismissed without prejudice: the claim has not been decided and can be brought again.`
    });
    postNotice(caseOf(caseId) ?? file, order, at);
    closeCase(caseId, { result: 'dismissed', amountCents: 0, orders: [] }, at);
    return;
  }
  const answered = file.entries.some(({ kind }) => kind === 'answer');
  if (answered) plan(caseId, 'decide', at + 3 * DAY, { why: `${name} did not appear at the hearing.` });
  else defaultJudgment(caseId, `${name} neither answered the claim nor appeared at the hearing.`, at);
}

/** Silence. What was claimed and not denied counts as true, so this needs no judge to think about it. */
export function defaultJudgment(caseId: Id, why: string, at: Ms): void {
  const file = caseOf(caseId);
  if (!file || file.judgment || file.stage === 'closed') return;
  const court = courtOf(file);
  enterJudgment(
    caseId,
    {
      winner: 'plaintiff',
      amountCents: file.demandCents,
      costsCents: court.feeCents,
      orders: file.relief ? [{ text: file.relief, days: 14 }] : [],
      reasons: `${why} The facts alleged in the claim are therefore taken as admitted. They support a claim for ${file.cause}, and the amount follows from the claim.\n\nA party that had a good reason for its silence can ask the court to set this judgment aside.`
    },
    { byDefault: true, at }
  );
}

export function startHearings(): Unsubscribe[] {
  queueMicrotask(() => {
    allCases().forEach(bringUpToDate);
    wakeStuck();
  });
  return [
    ...(tryService('outside') ? [tryService('outside')!.outcomes(HEARING, hearingOutcomes)] : []),
    tryService('outside')?.direct?.(HEARING, direction) ?? (() => undefined),
    bus.on('visit.ended', ({ visit, summary }) => ended(visit, summary)),
    bus.on('case.changed', ({ case: file }) => bringUpToDate(file))
  ];
}
