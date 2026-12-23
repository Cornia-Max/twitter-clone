import { tryService } from '@/kernel/services';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { cancelTask } from '@/kernel/scheduler';
import { homeOf } from './cast';
import { change, enter, meet, openDeadlines, opponentOf, other } from './docket';
import { closeCase } from './judgment';
import { attachEntry, postLetter, postNotice } from './post';
import { report } from './news';
import { getActor } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { caseOf, courtOf } from './state';
import { plan, planned, setDate, stepKey } from './steps';
import type { Id, Ms } from '@/contracts/common';
import type { CaseEntry, LegalCase, Side } from '@/contracts/law';
import type { FilingType } from './state';

/* Every paper goes through here, whoever writes it: the player, the other side, their lawyers. */

export interface Filing {
  type: FilingType;
  title: string;
  text: string;
  /** The motion or request it answers. */
  replyTo?: Id;
  exhibits?: string[];
  at?: Ms;
}

/** Why this paper cannot be filed now, or null. */
export function objection(file: LegalCase, side: Side, type: FilingType): string | null {
  if (file.stage === 'closed') return 'This case is closed. Nothing more can be filed in it.';
  const due = openDeadlines(file, side);
  switch (type) {
    case 'answer':
      if (side !== 'defendant') return 'Only the defendant answers a complaint.';
      if (file.kind === 'criminal') return 'A charge is answered in court, not on paper.';
      if (!file.filedAt) return 'No complaint has been filed yet. Reply to the letter instead.';
      return file.entries.some(({ kind }) => kind === 'answer') ? 'An answer has already been filed.' : null;
    case 'response':
      return due.some(({ kind }) => kind === 'response')
        ? null
        : 'There is no motion waiting for a response.';
    case 'documents':
      // An authority reads what comes too late as well.
      return file.track === 'authority' || due.some(({ kind }) => kind === 'documents')
        ? null
        : 'Nobody is waiting for documents.';
    case 'appeal':
      if (!file.judgment) return 'There is no judgment to appeal.';
      if (file.judgment.winner === side) return 'Only the losing side can appeal.';
      return due.some(({ kind }) => kind === 'appeal') ? null : 'The time to appeal has passed.';
    case 'dismissal':
      if (side !== 'plaintiff') return 'Only the side that sued can withdraw the claim.';
      return file.judgment ? 'The case has been decided.' : null;
    case 'request':
    case 'evidence':
      if (file.judgment) return 'The record is closed.';
      return file.filedAt || file.track === 'authority' ? null : 'No case has been filed yet.';
    case 'motion':
      return file.filedAt || file.track === 'authority' ? null : 'No case has been filed yet.';
    default:
      return null;
  }
}

export const KIND: Record<FilingType, CaseEntry['kind']> = {
  answer: 'answer',
  motion: 'motion',
  response: 'response',
  documents: 'documents',
  request: 'notice',
  evidence: 'documents',
  appeal: 'appeal',
  dismissal: 'notice',
  letter: 'letter'
};

/** Letters and requests between the parties do not go on the docket; everything addressed to the court does. */
const UNFILED: FilingType[] = ['letter', 'request', 'documents'];

/** How long somebody has to answer questions, from an authority or from the other side. */
const requestDays = (file?: LegalCase): number => (!file || file.track === 'authority' ? 21 : 30);

/** The day until which a request that goes out now has to be answered, as letters write it. */
export const answerBy = (file?: LegalCase): string =>
  new Date(clock.now() + requestDays(file) * DAY).toLocaleDateString(
    homeOf().countryCode === 'US' ? 'en-US' : 'en-GB',
    { dateStyle: 'long' }
  );

/** Whoever telephones or writes for the other side knows what has reached its lawyer. */
export function tellOpponent(file: LegalCase, what: string, at: Ms, id: Id): void {
  const { actorId, counsel } = opponentOf(file);
  const who = [actorId, counsel?.actorId].filter((one) => one !== undefined);
  const number = file.entries.find((entry) => entry.id === id)?.number;
  record({
    text: `${playerName()} ${number ? `filed document ${number}` : 'wrote'} in ${file.docket || file.title}. ${what}`,
    who,
    weight: 0.4,
    at,
    key: `case:${file.id}:${id}`
  });
}

/** Numbered questions, each on its own line, also when they were written in one go. */
const asList = (text: string): string => {
  const line = /(^|\s)1[.)]\s/.exec(text);
  if (!line) return text;
  const from = line.index + line[1].length;
  const before = text.slice(0, from).trimEnd();
  return `${before}${before && '\n\n'}${text.slice(from).replace(/[ \t]+(?=\d{1,2}[.)]\s+[A-Z])/g, '\n')}`;
};

export function submit(
  caseId: Id,
  side: Side,
  filing: Filing
): { ok: true; entry: CaseEntry } | { ok: false; message: string } {
  const file = caseOf(caseId);
  if (!file) return { ok: false, message: 'No such case.' };
  const problem = objection(file, side, filing.type);
  if (problem) return { ok: false, message: problem };
  const { type, title, replyTo, exhibits, at = clock.now() } = filing;
  const text = type === 'request' ? asList(filing.text) : filing.text;
  const mine = side === file.playerIs;
  const urgent = file.track === 'urgent';
  const authority = file.track === 'authority';
  const entry = enter(caseId, {
    at,
    by: side,
    kind: KIND[type],
    title,
    text,
    ...(exhibits?.length && { exhibits }),
    unfiled: UNFILED.includes(type) || authority
  });

  switch (type) {
    case 'answer':
      meet(caseId, { kind: 'answer' }, at);
      change(caseId, (draft) => void (draft.stage = 'answered'), 'moved');
      if (!file.hearingAt) plan(caseId, 'plan', at + 2 * DAY);
      break;
    case 'motion': {
      const days = urgent ? 3 : authority ? 0 : 14;
      if (days)
        setDate(caseId, {
          kind: 'response',
          side: other(side),
          what: `Respond to: ${title}`,
          dueAt: at + days * DAY,
          setAt: at,
          entryId: entry.id
        });
      plan(caseId, 'rule', at + (days + 2) * DAY, { entryId: entry.id });
      break;
    }
    case 'response': {
      const target = replyTo ?? openDeadlines(file, side).find(({ kind }) => kind === 'response')?.entryId;
      meet(caseId, { kind: 'response', side, entryId: target }, at);
      // Both sides have spoken: the judge need not wait for the date.
      if (target && planned(caseId, 'rule', target))
        plan(caseId, 'rule', at + (urgent ? 6 * HOUR : 3 * DAY), { entryId: target });
      break;
    }
    case 'documents':
      meet(caseId, { kind: 'documents', side, entryId: replyTo }, at);
      break;
    case 'request':
      setDate(caseId, {
        kind: 'documents',
        side: other(side),
        what: `Produce documents: ${title}`,
        dueAt: at + requestDays(file) * DAY,
        setAt: at,
        entryId: entry.id
      });
      break;
    case 'appeal':
      startAppeal(caseId, entry, at);
      break;
    case 'dismissal':
      closeCase(caseId, { result: 'dismissed', amountCents: 0, orders: [] }, at);
      break;
  }

  const now = caseOf(caseId);
  if (!now) return { ok: true, entry };
  if (mine) {
    // The clerk confirms every filing; the other side reads it and thinks about it.
    if (entry.number) postNotice(now, entry, at);
    tellOpponent(now, `${title}: "${text}"`, at, entry.id);
    if (now.stage !== 'closed') nudge(caseId, at, `The player's side has just sent: ${title}.`);
  } else notifyPlayer(now, entry, at);
  return { ok: true, entry };
}

function startAppeal(caseId: Id, entry: CaseEntry, at: Ms): void {
  const file = change(
    caseId,
    (draft) => {
      draft.stage = 'appeal';
      for (const d of draft.deadlines) if (d.kind === 'appeal' && !d.missedAt) d.metAt = at;
    },
    'moved'
  );
  const court = courtOf(file);
  // Somebody who sits in prison is heard first.
  const wait = file.kind !== 'criminal' ? (court.small ? 28 : 63) : tryService('justice')?.held() ? 5 : 20;
  plan(caseId, 'appeal', at + wait * DAY, { entryId: entry.id });
  report(
    file,
    `${file[entry.by as Side].name} appeals ruling in ${file.title}`,
    `The appeal goes to the ${court.appeal}.`,
    at,
    0.7
  );
}

/** Lets the other side think about what happened. Companies take days, private people sleep on it. */
export function nudge(caseId: Id, at: Ms, why: string, days?: number): void {
  const file = caseOf(caseId);
  if (!file || file.stage === 'closed') return;
  const org = getActor(opponentOf(file).actorId ?? '')?.kind === 'org';
  const wait = days ?? (file.track === 'urgent' ? 0.3 : org ? 3 : 1.5);
  const before = planned(caseId, 'turn');
  const due = at + wait * DAY;
  // Two things at once are read together, on the earlier of the two days.
  const sooner = before && before.at < due;
  plan(caseId, 'turn', sooner ? before.at : due, {
    why: sooner ? `${before.payload.why ?? ''} ${why}`.trim().slice(-600) : why
  });
}

/** Who writes for the other side: their lawyer, or they themselves. */
export function senderOf(
  file: LegalCase
): { from: { name: string; email: string }; actorId?: Id; letterhead: string[] } | null {
  const party = opponentOf(file);
  const lawyer = party.counsel?.actorId ? getActor(party.counsel.actorId) : undefined;
  const actor = lawyer ?? (party.actorId ? getActor(party.actorId) : undefined);
  if (!actor) return null;
  // An authority is written to where its files are kept.
  const address = file.track === 'authority' ? courtOf(file).registry : actor.handles.email;
  const email = address?.includes('@') ? address : address ? `legal@${address}` : null;
  if (!email) return null;
  return {
    from: { name: lawyer ? `${lawyer.name}, ${party.counsel?.firm}` : actor.name, email },
    actorId: actor.id,
    letterhead: [party.counsel?.firm ?? party.name, [lawyer?.location, email].filter(Boolean).join('  |  ')]
  };
}

/** Papers of the other side reach the player from the court, letters from whoever wrote them. */
export function notifyPlayer(file: LegalCase, entry: CaseEntry, at: Ms, note?: string): void {
  if (entry.number) {
    postNotice(file, entry, at, note);
    return;
  }
  const sender = senderOf(file);
  if (sender) postLetter(file, entry, { ...sender, at });
}

/** A few lines from the other side about something that is going on, in the thread of the case. */
export function writeToPlayer(file: LegalCase, text: string, at: Ms, about?: CaseEntry): void {
  const sender = senderOf(file);
  if (!sender) return;
  deliverEmail({
    from: sender.from,
    actorId: sender.actorId,
    subject: [file.track === 'authority' ? file.cause : file.title, file.docket].filter(Boolean).join(', '),
    text,
    ...(about && { attachments: [attachEntry(file, about)] }),
    category: 'primary',
    important: true,
    provenance: 'simulated',
    threadId: `law:${file.id}:${sender.from.email}`,
    at
  });
}

/* ------------------------------------------------ consequences of rulings ---------------------------------------- */

export function undoDefault(caseId: Id, at: Ms): void {
  const file = caseOf(caseId);
  if (!file?.judgment?.byDefault) return;
  for (const d of openDeadlines(file)) meet(caseId, { id: d.id }, at);
  change(
    caseId,
    (draft) => {
      delete draft.judgment;
      delete draft.outcome;
      draft.orders = draft.orders.filter(({ doneAt }) => doneAt);
      draft.stage = 'filed';
    },
    'moved'
  );
  setDate(caseId, {
    kind: 'answer',
    side: 'defendant',
    what: 'Answer the claim',
    dueAt: at + 14 * DAY,
    setAt: at
  });
}

export function stayUntil(caseId: Id, until: Ms): void {
  const file = change(caseId, (draft) => {
    if (draft.judgment) draft.judgment.stayedUntil = until;
  });
  cancelTask(stepKey(caseId, 'collect'));
  if (file?.judgment) plan(caseId, 'collect', until);
}
