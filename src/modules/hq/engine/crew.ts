import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { employ } from '@/world/company';
import { faces } from '@/world/faces';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { forTheBoard } from '@/world/seats';
import { affect, book, changeHeads } from './books';
import { isTooClose, leaves, mailName } from './opening';
import { insideOf, later, shiftMood, writeToOwner } from './talk';
import { tell } from './tell';
import {
  activePeople,
  edit,
  employeeOf,
  getFirm,
  logged,
  nameOf,
  PEOPLE_TEAM,
  personOf,
  runs,
  staff,
  whoLeads
} from './state';
import type { Cents, Id, Unsubscribe } from '@/contracts/common';
import type { Candidate, Firm, Opening, Person } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The posting has been up for a while: these are the ones worth seeing. */
    'hq.candidates': { firmId: Id; openingId: Id };
    /** A candidate decides about the offer. */
    'hq.offer': { firmId: Id; openingId: Id; candidateId: Id; cents: Cents };
  }
}

/* --------------------------------------------------------- hiring ------------------------------------------------- */

export function postOpening(
  firmId: Id,
  input: { title: string; brief: string; department: string }
): Opening | null {
  const title = input.title.trim();
  if (!title || !runs(firmId)) return null;
  const now = clock.now();
  const opening: Opening = {
    id: newId('open'),
    title,
    brief: input.brief.trim(),
    department: input.department.trim() || 'General',
    at: now,
    status: 'open',
    candidates: []
  };
  edit(firmId, (f) => void f.openings.unshift(opening));
  logged(firmId, playerName(), `Opened a position: ${title}`);
  schedule(
    'hq.candidates',
    { firmId, openingId: opening.id },
    { in: (1.5 + (hash(opening.id) % 30) / 10) * DAY }
  );
  return opening;
}

export function closeOpening(firmId: Id, openingId: Id): void {
  if (!runs(firmId)) return;
  editOpening(firmId, openingId, (o) => void (o.status = 'closed'));
}
const editOpening = (firmId: Id, id: Id, recipe: (o: Opening) => void): void =>
  void edit(firmId, (f) => {
    const opening = f.openings.find((o) => o.id === id);
    if (opening) recipe(opening);
  });

const CANDIDATES = `A company has an open position. You are its recruiter and hand the boss a shortlist after some days of searching: people who would really apply there, for that pay, in that place, given what is said about the company right now. A company with a bad name or little money gets few and weaker ones.
They are invented. Nobody real, and nobody with the name of somebody real who works there.
background: where they work now and what they did, in two factual sentences, including what a careful recruiter would point out.
reallyWants: what would make them come or stay away. Nobody tells the boss.`;

async function findCandidates(firm: Firm, opening: Opening): Promise<void> {
  const { people, note } = await brain.json({
    task: 'hq.candidates',
    lane: 'react',
    system: CANDIDATES,
    prompt: [
      worldBrief({ news: 3 }),
      `<company>\n${insideOf(firm)}\n</company>`,
      firm.avoid.length > 0 && `<names_not_to_be_used>\n${firm.avoid.join(', ')}\n</names_not_to_be_used>`,
      `<position>\n${opening.title}, ${opening.department}\n${oneLine(opening.brief) || 'No further description.'}\n</position>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      people: z
        .array(
          z.object({
            name: z.string(),
            picture: z.enum(['man', 'woman']),
            age: z.number(),
            city: z.string(),
            background: z.string(),
            asksUsd: z.number().describe('pay per year'),
            voice: z.string().describe('how they write, under 12 words'),
            reallyWants: z.string()
          })
        )
        .describe('0 to 4'),
      note: z.string().describe('what the recruiter tells the boss about the search, one or two sentences')
    })
  });
  const looks = faces();
  const found = people
    .filter(({ name }) => name.trim() && !isTooClose(name, firm.avoid))
    .slice(0, 4)
    .map((p): Candidate => {
      const id = `cand:${newId('c')}`;
      rememberActor({
        id,
        kind: 'persona',
        name: p.name.trim(),
        real: false,
        simulatable: true,
        handles: {},
        avatarUrl: looks.any(id, p.picture, p.age),
        headline: p.background,
        location: p.city,
        age: Math.round(clamp(p.age, 18, 72)),
        interests: [],
        voice: p.voice,
        traits: {
          warmth: 0.5,
          skepticism: 0.6,
          humor: 0.4,
          generosity: 0.3,
          techSavvy: 0.6,
          temper: 0.3,
          activity: 0.7
        },
        reach: 200,
        relation: {
          sentiment: 5,
          familiarity: 3,
          notes: [
            { at: clock.now(), text: `I applied at ${firm.name} as ${opening.title}. ${p.reallyWants}` }
          ]
        }
      });
      return {
        id,
        actorId: id,
        name: p.name.trim(),
        background: p.background.trim(),
        asksCents: Math.round(clamp(p.asksUsd, 8_000, 5_000_000)) * 100,
        status: 'new'
      };
    });
  editOpening(firm.id, opening.id, (o) => void o.candidates.push(...found));
  const recruiter = whoLeads(firm, PEOPLE_TEAM);
  if (recruiter) writeToOwner(firm, recruiter.id, note.trim());
  else
    tell(firm, {
      title: opening.title,
      body: found.length ? `${found.length} candidates to look at` : note,
      path: '/people/hiring'
    });
}

export function offerJob(firmId: Id, openingId: Id, candidateId: Id, cents: Cents): boolean {
  if (!runs(firmId) || !(cents > 0)) return false;
  editOpening(firmId, openingId, (o) => {
    const c = o.candidates.find(({ id }) => id === candidateId);
    if (c) c.status = 'offered';
  });
  schedule(
    'hq.offer',
    { firmId, openingId, candidateId, cents: Math.round(cents) },
    { in: (5 + (hash(candidateId) % 40)) * HOUR, key: `hq.offer:${candidateId}` }
  );
  return true;
}
export const rejectCandidate = (firmId: Id, openingId: Id, candidateId: Id): void => {
  if (runs(firmId))
    editOpening(firmId, openingId, (o) => {
      const c = o.candidates.find(({ id }) => id === candidateId);
      if (c) c.status = 'rejected';
    });
};

async function answerOffer(
  firm: Firm,
  opening: Opening,
  c: Candidate,
  cents: Cents,
  at: number
): Promise<void> {
  const actor = getActor(c.actorId);
  const { accepts, words } = await brain.json({
    task: 'hq.offer',
    lane: 'react',
    system: `Somebody has a job offer and decides, in their own interest: pay against what they asked, what they want, the state and the name of the company, what they have now. People do turn offers down. words: what they write to the company, two sentences at most.`,
    prompt: `${worldBrief({ news: 2 })}\n<candidate>\n${c.name}: ${c.background}\nAsked for ${usd(c.asksCents)} a year.\n${actor?.relation.notes.map(({ text }) => text).join('\n') ?? ''}\n</candidate>\n<offer>\n${opening.title} at ${firm.name}, ${usd(cents)} a year. ${firm.about.description}\n${insideOf(firm).split('\n').slice(1, 3).join('\n')}\n</offer>`,
    schema: z.object({ accepts: z.boolean(), words: z.string() })
  });
  editOpening(firm.id, opening.id, (o) => {
    const one = o.candidates.find(({ id }) => id === c.id);
    if (one) Object.assign(one, { status: accepts ? 'accepted' : 'declined', words: words.trim() });
    if (accepts) o.status = 'filled';
  });
  tell(firm, {
    title: `${c.name} ${accepts ? 'accepted' : 'declined'}`,
    body: words,
    path: '/people/hiring',
    at
  });
  if (!accepts) return;
  takeOn(firm, c.actorId, opening.title, opening.department, cents, at);
}

/** Puts somebody on the payroll. */
export function takeOn(
  firm: Firm,
  actorId: Id,
  title: string,
  department: string,
  cents: Cents,
  at: number
): void {
  const actor = getActor(actorId);
  if (!actor) return;
  if (firm.kind === 'own')
    employ({
      id: newId('emp'),
      actorId,
      title,
      department,
      skills: {},
      salaryCents: cents,
      equityBps: 0,
      hiredAt: at,
      startsAt: at + 7 * DAY,
      status: 'active',
      morale: 0.75
    });
  else {
    const above = activePeople(firm).find((p) => p.department === department) ?? activePeople(firm)[0];
    staff.set(
      (s) =>
        void (s.byId[actorId] = {
          id: actorId,
          firmId: firm.id,
          title,
          department,
          managerId: above?.id,
          salaryCents: cents,
          since: at,
          stance: 'Was hired by the boss and wants to prove it was right.',
          skills: [],
          mood: 0.75,
          status: 'active'
        } satisfies Person)
    );
    changeHeads(firm.id, 1, `${actor.name} joined as ${title}`, at);
    edit(firm.id, (f) => {
      const d = f.departments.find(({ name }) => name === department);
      if (d) d.count += 1;
      else f.departments.push({ name: department, count: 1 });
    });
    book(
      firm.id,
      { cents: -Math.round(cents * 0.08), what: `Hiring ${actor.name}`, kind: 'hiring', at },
      true
    );
  }
  rememberActor({
    ...actor,
    headline: `${title} at ${firm.name}`,
    occupation: `${title} at ${firm.name}`,
    handles: { ...actor.handles, ...(firm.domain && { email: `${mailName(actor.name)}@${firm.domain}` }) }
  });
  logged(firm.id, 'People', `${actor.name} joined as ${title}`, false, at);
  record({
    text: `${actor.name} started at ${firm.name} as ${title}, hired by ${playerName()}.`,
    who: [firm.id, actorId],
    weight: 0.3,
    mine: true,
    at
  });
}

/* --------------------------------------------------- people who are there ----------------------------------------- */

export function changeJob(actorId: Id, input: { title: string; salaryCents: Cents }): boolean {
  const person = personOf(actorId);
  const firm = person && getFirm(person.firmId);
  const title = input.title.trim();
  if (!person || person.status === 'left' || !firm || !runs(firm.id) || !title || !(input.salaryCents > 0))
    return false;
  const raise = input.salaryCents - person.salaryCents;
  if (!raise && title === person.title) return false;
  const before = person.title;
  staff.set(
    (s) => void Object.assign(s.byId[actorId], { title, salaryCents: Math.round(input.salaryCents) })
  );
  const actor = getActor(actorId);
  if (actor)
    rememberActor({ ...actor, headline: `${title} at ${firm.name}`, occupation: `${title} at ${firm.name}` });
  if (raise)
    affect(firm.id, {
      on: 'payroll',
      by: Math.round((raise * 1.2) / 12),
      rampDays: 0,
      why: `${nameOf(actorId)}: ${usd(input.salaryCents)} a year`
    });
  const part = person.salaryCents ? raise / person.salaryCents : 0;
  shiftMood(actorId, clamp(part * 1.5 + (title !== before ? 0.05 : 0), -0.4, 0.25));
  const what = `${title !== before ? `made me ${title}` : 'changed my pay'} (${usd(input.salaryCents)} a year, was ${usd(person.salaryCents)})`;
  noteAbout(actorId, `The boss ${what}.`, clamp(part * 80, -30, 20));
  logged(firm.id, playerName(), `${nameOf(actorId)}: ${title}, ${usd(input.salaryCents)} a year`);
  if (raise < 0)
    tryService('agency')?.stir({
      actorIds: [actorId],
      about: `The boss of ${firm.name} cut ${nameOf(actorId)}'s pay from ${usd(person.salaryCents)} to ${usd(input.salaryCents)} a year.`,
      within: 2 * DAY
    });
  return true;
}

/** A month per year of service, at least one, at most twelve. */
export const severanceOf = (p: Person): Cents =>
  Math.round((p.salaryCents / 12) * clamp(Math.round((clock.now() - p.since) / (365 * DAY)), 1, 12));

export function letGo(firmId: Id, actorId: Id, reason: string, severance: boolean): boolean {
  const firm = getFirm(firmId);
  const why = reason.trim();
  if (!firm || !why || !runs(firmId)) return false;
  if (firm.kind === 'own') {
    const employee = employeeOf(actorId);
    if (!employee) return false;
    tryService('workforce')?.terminate(employee.id, why);
    return true;
  }
  const person = personOf(actorId);
  if (person?.status !== 'active') return false;
  const cents = severance ? severanceOf(person) : 0;
  if (cents) book(firmId, { cents: -cents, what: `Severance, ${nameOf(actorId)}`, kind: 'severance' }, true);
  leaves(actorId, `Let go: ${why}`);
  affect(firmId, {
    on: 'mood',
    by: severance ? -0.02 : -0.05,
    rampDays: 2,
    fadeDays: 70,
    why: `${nameOf(actorId)} was let go`
  });
  const text = `${playerName()} fired ${nameOf(actorId)}, ${person.title} at ${firm.name}, ${cents ? `with ${usd(cents)} severance` : 'without severance'}. Reason given: "${oneLine(why).slice(0, 160)}"`;
  record({
    text,
    who: [firmId, actorId, ...activePeople(firm).map(({ id }) => id)],
    weight: 0.45,
    mine: true
  });
  noteAbout(actorId, `The boss fired me from ${firm.name}. Reason given: "${why}".`, severance ? -25 : -50);
  for (const other of activePeople(firm))
    if (other.department === person.department || other.managerId === actorId) shiftMood(other.id, -0.06);
  logged(firmId, playerName(), `Let go ${nameOf(actorId)} (${person.title})`);
  forTheBoard(firmId, clock.now(), text, 0.2);
  tryService('agency')?.stir({ actorIds: [actorId], about: text, within: 3 * DAY });
  return true;
}

export const startCrew = (): Unsubscribe[] => [
  onTask('hq.candidates', async ({ firmId, openingId }) => {
    const firm = getFirm(firmId);
    const opening = firm?.openings.find(({ id }) => id === openingId);
    if (!firm || !runs(firmId) || opening?.status !== 'open') return;
    if (!brainAvailable('react')) return { retryIn: 30 * MINUTE };
    try {
      await findCandidates(firm, opening);
    } catch (error) {
      return later(error);
    }
  }),
  onTask('hq.offer', async ({ firmId, openingId, candidateId, cents }, task) => {
    const firm = getFirm(firmId);
    const opening = firm?.openings.find(({ id }) => id === openingId);
    const candidate = opening?.candidates.find(({ id }) => id === candidateId);
    if (!firm || !runs(firmId) || opening?.status !== 'open' || candidate?.status !== 'offered') return;
    if (!brainAvailable('react')) return { retryIn: 30 * MINUTE };
    try {
      await answerOffer(firm, opening, candidate, cents, task.at);
    } catch (error) {
      return later(error);
    }
  })
];
