import { bus } from '@/kernel/bus';
import { brainAvailable, BrainError } from '@/brain';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { afterTalk, talk } from '@/world/voice';
import { notify } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { logOn, moveTo } from './candidates';
import { candidateText, whenText } from './situation';
import { candidateOf, editCandidate, hiring, jobOf, nameOf } from './state';
import { askToRead, receive, send } from './threads';
import { dayAt, homeZone, momentOf, workdayFrom, addDays } from './worktime';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { CalendarEvent } from '@/contracts/system';
import type { Place, Visit } from '@/contracts/outside';
import type {} from '@/contracts/events';
import type { Candidate, Interview } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'people.interviewSoon': { candidateId: Id; interviewId: Id };
    'people.interviewMissed': { candidateId: Id; interviewId: Id };
    /** The call is over. What does the applicant keep from it? */
    'people.interviewAfter': { candidateId: Id; interviewId: Id };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    'people.interviewed': { candidateId: Id };
  }
}

const VISIT = 'people.interview';

/** Google Meet's room codes. */
function roomCode(seed: string): string {
  const r = rng(seed);
  const part = (n: number): string =>
    Array.from({ length: n }, () => r.pick([...'abcdefghijkmnopqrstuvwxyz'])).join('');
  return `${part(3)}-${part(4)}-${part(3)}`;
}
export const meetUrl = ({ code }: Pick<Interview, 'code'>): string => `https://meet.google.com/${code}`;
export const whereText = ({ place }: Pick<Interview, 'place'>): string => place?.name ?? 'Google Meet';
const addressOf = ({ name, address, city, region, country }: Place): string =>
  [...new Set([name, address, city || region, country])].filter(Boolean).join(', ');

export function interviewByCode(code: string): { candidate: Candidate; interview: Interview } | null {
  for (const candidate of Object.values(hiring.get().candidates))
    for (const interview of candidate.interviews)
      if (interview.code === code) return { candidate, interview };
  return null;
}
const edit = (candidateId: Id, interviewId: Id, recipe: (i: Interview, c: Candidate) => void): void =>
  void editCandidate(candidateId, (c) => {
    const interview = c.interviews.find(({ id }) => id === interviewId);
    if (interview) recipe(interview, c);
  });

/** Three sensible times to offer: mornings and afternoons of the next working days. */
export function suggestedTimes(now: Ms = clock.now()): Ms[] {
  const zone = homeZone();
  let day = workdayFrom(addDays(dayAt(now, zone), 1));
  const out: Ms[] = [];
  for (const hour of [10, 14, 11]) {
    out.push(momentOf(day, hour, zone));
    day = workdayFrom(addDays(day, 1));
  }
  return out;
}

export function proposeInterview(
  candidateId: Id,
  at: Ms,
  minutes: number,
  note: string,
  place?: Place
): void {
  const c = candidateOf(candidateId);
  const job = c && jobOf(c.jobId);
  if (!c || !job) return;
  const id = newId('int');
  for (const old of c.interviews)
    if (old.status === 'proposed' || old.status === 'confirmed' || old.status === 'countered')
      cancelInterview(candidateId, old.id, true);
  editCandidate(candidateId, (d) => {
    d.interviews.push({
      id,
      at,
      minutes,
      code: roomCode(id),
      status: 'proposed',
      transcript: [],
      ...(place && { place })
    });
  });
  moveTo(candidateId, 'interview', 'Invited to an interview');
  send(
    c.actorId,
    `${note.trim() ? `${note.trim()}\n\n` : ''}Interview for ${job.title}\n${whenText(at)} (${minutes} minutes)\n${place ? `In person: ${addressOf(place)}` : `Google Meet: meet.google.com/${roomCode(id)}`}`,
    {
      cue: `The player proposes this time for ${place ? `an interview face to face at ${addressOf(place)}. They live in ${getActor(c.actorId)?.location ?? 'an unknown place'}: whoever cannot get there at a sensible price asks for a video call instead or who pays for the trip` : 'a video interview'}. Decide with accept_interview, or with propose_time when it does not suit them (work, family, a time zone, too short notice), or withdraw_application when they are no longer interested. Say in the message what you decided.`
    }
  );
}

export function confirmInterview(candidateId: Id, at: Ms = clock.now()): string {
  const c = candidateOf(candidateId);
  const interview = c?.interviews.findLast(({ status }) => status === 'proposed' || status === 'countered');
  if (!c || !interview) return '';
  const start = interview.status === 'countered' ? (interview.counterAt ?? interview.at) : interview.at;
  const name = nameOf(c.actorId);
  if (interview.place) return meetInPerson(c, interview, start, at);
  const event = tryService('calendar')?.add({
    title: `Interview: ${name} (${jobOf(c.jobId)?.title ?? 'candidate'})`,
    startsAt: start,
    endsAt: start + interview.minutes * MINUTE,
    location: 'Google Meet',
    link: meetUrl(interview),
    remindBefore: 10,
    source: 'invite'
  });
  edit(candidateId, interview.id, (i) => {
    i.at = start;
    i.status = 'confirmed';
    delete i.counterAt;
    if (event) i.calendarId = event.id;
  });
  logOn(candidateId, `Interview confirmed for ${whenText(start)}`, at);
  const payload = { candidateId, interviewId: interview.id };
  // The calendar reminds by itself where it is installed.
  if (!event && start - 10 * MINUTE > clock.now())
    schedule('people.interviewSoon', payload, { at: start - 10 * MINUTE, key: `soon:${interview.id}` });
  schedule('people.interviewMissed', payload, { at: start + 15 * MINUTE, key: `missed:${interview.id}` });
  return `${name} will be interviewed on ${whenText(start)}.`;
}

/** Kept by the world outside: the way there, the reminder to leave, the talk itself and what everybody keeps from it. */
function meetInPerson(c: Candidate, interview: Interview, start: Ms, at: Ms): string {
  const name = nameOf(c.actorId);
  const title = jobOf(c.jobId)?.title ?? 'the job';
  const visit = tryService('outside')?.arrange({
    kind: VISIT,
    title: `Interview: ${name}`,
    place: interview.place!,
    at: start,
    until: start + 25 * MINUTE,
    withIds: [c.actorId],
    ref: c.id,
    note: `${name} comes for an interview for ${title}. ${interview.minutes} minutes are planned.`,
    situation: `A job interview face to face, ${interview.minutes} minutes are planned. ${playerName()} asks, ${name} is the applicant and was there first. ${IN_TALK}\n${candidateText(c)}`
  });
  if (!visit) return '';
  edit(c.id, interview.id, (i) => {
    i.at = start;
    i.status = 'confirmed';
    i.visitId = visit.id;
    delete i.counterAt;
  });
  logOn(c.id, `Interview confirmed for ${whenText(start)} at ${visit.place.name}`, at);
  return `${name} will be interviewed on ${whenText(start)} at ${visit.place.name}.`;
}

/** They would rather have another time. `hours` counts from the one the player proposed. */
export function counterInterview(candidateId: Id, hours: number): string {
  const c = candidateOf(candidateId);
  const interview = c?.interviews.findLast(({ status }) => status === 'proposed');
  if (!c || !interview) return '';
  let at = interview.at + Math.round(hours * 2) * 30 * MINUTE;
  if (at < clock.now() + 2 * HOUR) at = momentOf(workdayFrom(addDays(dayAt(clock.now()), 1)), 11);
  edit(candidateId, interview.id, (i) => {
    i.status = 'countered';
    i.counterAt = at;
  });
  logOn(candidateId, `Suggested ${whenText(at)} instead`);
  return `${nameOf(c.actorId)} suggested ${whenText(at)} for the interview instead.`;
}

export function cancelInterview(
  candidateId: Id,
  interviewId: Id,
  quiet = false,
  words = 'We have to cancel the interview on'
): void {
  const c = candidateOf(candidateId);
  const interview = c?.interviews.find(({ id }) => id === interviewId);
  if (!c || !interview || interview.status === 'done' || interview.status === 'cancelled') return;
  cancelTask(`missed:${interviewId}`);
  cancelTask(`soon:${interviewId}`);
  if (interview.calendarId) tryService('calendar')?.remove(interview.calendarId);
  if (interview.visitId) tryService('outside')?.cancel(interview.visitId, 'The interview was called off.');
  edit(candidateId, interviewId, (i) => void (i.status = 'cancelled'));
  if (quiet) return;
  logOn(candidateId, 'Interview cancelled');
  send(c.actorId, `${words} ${whenText(interview.at)}.`);
  noteAbout(c.actorId, `${playerName()} cancelled our interview.`, -4);
}

/* ------------------------------------------------------ on the call ----------------------------------------------- */

const IN_TALK = `They present themselves as well as they can and as they really are: the truth about them shows when somebody asks precisely, not by itself. They notice when the interviewer is unprepared, rude, evasive about money or asks what one may not ask. They want to find out whether this is a good place. When the time is up or everything is said they say goodbye.`;
const ON_CALL = `This is a live video interview. They speak, they do not write: short spoken turns of one to four sentences, sometimes a pause, an example, a question back. ${IN_TALK}`;

export function joinInterview(candidateId: Id, interviewId: Id): void {
  cancelTask(`missed:${interviewId}`);
  cancelTask(`soon:${interviewId}`);
  edit(candidateId, interviewId, (i) => {
    if (i.status === 'done') return;
    i.status = 'live';
    i.startedAt ??= clock.now();
  });
}

/**
 * The next turn of the candidate, sentence by sentence as it is written. Empty at first: then they greet. What was really
 * said, and how far they got, is noted with `candidateSaid`.
 */
export async function hearCandidate(
  candidateId: Id,
  interviewId: Id,
  { hear, signal, silent }: { hear: (sentence: string) => void; signal: AbortSignal; silent?: boolean }
): Promise<void> {
  const c = candidateOf(candidateId);
  const interview = c?.interviews.find(({ id }) => id === interviewId);
  if (!c || interview?.status !== 'live') return;
  const late = Math.round(((interview.startedAt ?? interview.at) - interview.at) / MINUTE);
  const running = Math.round((clock.now() - (interview.startedAt ?? clock.now())) / MINUTE);
  await talk(
    {
      actorId: c.actorId,
      channel: 'interview',
      mustReply: true,
      transcript: interview.transcript,
      hear,
      signal,
      situation: [
        ON_CALL,
        candidateText(c),
        interview.transcript.length
          ? `The call has been running for ${running} of ${interview.minutes} minutes.`
          : `The call has just started and nobody has said anything yet${late > 4 ? `; the player is ${late} minutes late` : ''}. They say a short hello, as somebody does who is about to be interviewed, and let the player begin. The player asks here; they are the applicant.`,
        silent && 'Nobody has said a word for a while, but the connection is fine.'
      ]
        .filter(Boolean)
        .join('\n')
    },
    'live'
  );
}
export function candidateSaid(candidateId: Id, interviewId: Id, text: string): void {
  if (text)
    edit(candidateId, interviewId, (i) => void i.transcript.push({ from: 'actor', text, at: clock.now() }));
}
export function speak(candidateId: Id, interviewId: Id, text: string): void {
  const words = text.trim();
  if (words)
    edit(
      candidateId,
      interviewId,
      (i) => void i.transcript.push({ from: 'player', text: words, at: clock.now() })
    );
}

export function endInterview(candidateId: Id, interviewId: Id): void {
  const c = candidateOf(candidateId);
  const interview = c?.interviews.find(({ id }) => id === interviewId);
  if (!c || interview?.status !== 'live') return;
  const now = clock.now();
  const spoke = interview.transcript.some(({ from }) => from === 'player');
  edit(candidateId, interviewId, (i) => {
    i.status = spoke ? 'done' : 'confirmed';
    i.endedAt = now;
  });
  if (!spoke) {
    schedule(
      'people.interviewMissed',
      { candidateId, interviewId },
      { at: Math.max(now, interview.at) + 15 * MINUTE, key: `missed:${interviewId}` }
    );
    return;
  }
  const minutes = Math.max(1, Math.round((now - (interview.startedAt ?? now)) / MINUTE));
  logOn(candidateId, `Interviewed for ${minutes} minutes`);
  noteAbout(c.actorId, `I had an interview with ${playerName()} that took ${minutes} minutes.`, 0, 8);
  schedule(
    'people.interviewAfter',
    { candidateId, interviewId },
    { in: 2 * SECOND, key: `after:${interviewId}` }
  );
  record({
    text: `${playerName()} interviewed ${nameOf(c.actorId)} for ${jobOf(c.jobId)?.title ?? 'a job'} at ${currentCompany()?.name ?? 'the company'}.`,
    who: [c.actorId],
    weight: 0.2,
    mine: true
  });
  bus.emit('people.interviewed', { candidateId });
}

/** What the applicant takes away from the talk: a memory, a mood, and what they do because of it. */
async function afterInterview(candidateId: Id, interviewId: Id, waited: Ms): Promise<void | { retryIn: Ms }> {
  const c = candidateOf(candidateId);
  const interview = c?.interviews.find(({ id }) => id === interviewId);
  if (!c || !interview?.transcript.length || waited > 24 * HOUR) return;
  if (!brainAvailable('react')) return { retryIn: 10 * MINUTE };
  try {
    const { text } = await afterTalk({
      actorId: c.actorId,
      channel: 'interview',
      situation: candidateText(c),
      transcript: interview.transcript,
      place: { app: 'linkedin', ref: c.actorId }
    });
    if (text) receive(c.actorId, text);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused') return { retryIn: 10 * MINUTE };
  }
}

/** Google sends the answer to an invitation to whoever else is invited. */
function onAnswer(event: CalendarEvent, response: string): void {
  if (response !== 'no' && response !== 'maybe') return;
  for (const c of Object.values(hiring.get().candidates))
    for (const { id, at, status, calendarId, visitId } of c.interviews) {
      const same = calendarId === event.id || (visitId && event.link === `outside:/visit/${visitId}`);
      if (!same || status !== 'confirmed') continue;
      if (response === 'maybe') {
        logOn(c.id, 'You answered “maybe” to the invitation');
        return askToRead(
          c.actorId,
          `Google Calendar tells them that the player has just answered "maybe" to the interview on ${whenText(at)}.`
        );
      }
      cancelInterview(c.id, id, true);
      logOn(c.id, 'You declined the invitation to the interview');
      noteAbout(c.actorId, `${playerName()} declined the invitation to our interview.`, -4);
      return askToRead(
        c.actorId,
        `Google Calendar tells them that the player has declined the interview on ${whenText(at)}, without a word. Nothing else is planned.`
      );
    }
}

/** They have sat across from each other. */
function afterVisit({ kind, id, ref, status }: Visit, summary: string): void {
  const c = kind === VISIT ? candidateOf(ref ?? '') : undefined;
  const interview = c?.interviews.find(({ visitId }) => visitId === id);
  if (!c || interview?.status !== 'confirmed') return;
  const met = status === 'done';
  edit(c.id, interview.id, (i) => {
    i.status = met ? 'done' : 'missed';
    i.endedAt = clock.now();
    if (met) i.summary = summary;
  });
  logOn(c.id, met ? `Interviewed at ${interview.place?.name}` : 'You did not show up for the interview');
  if (met) bus.emit('people.interviewed', { candidateId: c.id });
}

export const startInterviews = (): Unsubscribe[] => [
  bus.on('calendar.responded', ({ event, response }) => onAnswer(event, response)),
  bus.on('visit.ended', ({ visit, summary }) => afterVisit(visit, summary)),
  onTask('people.interviewAfter', ({ candidateId, interviewId }, task) =>
    afterInterview(candidateId, interviewId, waitedFor(task))
  ),
  onTask('people.interviewSoon', ({ candidateId, interviewId }) => {
    const c = candidateOf(candidateId);
    const interview = c?.interviews.find(({ id }) => id === interviewId);
    if (!c || interview?.status !== 'confirmed') return;
    notify({
      appId: 'gusto',
      title: `Interview with ${nameOf(c.actorId)} in 10 minutes`,
      body: jobOf(c.jobId)?.title ?? '',
      url: meetUrl(interview)
    });
  }),
  onTask('people.interviewMissed', ({ candidateId, interviewId }, task) => {
    const c = candidateOf(candidateId);
    const interview = c?.interviews.find(({ id }) => id === interviewId);
    if (!c || interview?.status !== 'confirmed') return;
    edit(candidateId, interviewId, (i) => void (i.status = 'missed'));
    logOn(candidateId, 'You did not show up for the interview', task.at);
    noteAbout(c.actorId, `I waited in the interview room and ${playerName()} never showed up.`, -16);
    askToRead(
      c.actorId,
      'They sat alone in the video call for a quarter of an hour, the player did not come and said nothing. They write about it, or give up on this company.'
    );
  })
];
