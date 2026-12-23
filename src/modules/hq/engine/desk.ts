import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { MEETING, sitsIn } from '@/world/autopilot/calls';
import { worldBrief } from '@/world/brief';
import { enact } from '@/world/deeds';
import { recall } from '@/world/journal';
import { zoneOfSeat } from '@/world/offices';
import { localTime } from '@/world/orgs';
import { byTheirNameIn, getPlayer, playerName } from '@/world/player';
import { callKind, ringPlayer } from '@/world/ringing';
import { activeSeat, editSeat } from '@/world/seats';
import { secretOfHouse } from '@/world/story/door';
import { zoneOfPlace } from '@/world/zones';
import { numbersLine } from './books';
import { isTooClose, join } from './opening';
import { insideOf, later, personLine, writeToOwner } from './talk';
import { tell } from './tell';
import {
  activePeople,
  appPath,
  boss,
  edit,
  editThread,
  getFirm,
  getThread,
  nameOf,
  openThread,
  put,
  runs
} from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Firm, Person } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Who works on what below the heads of department. */
    'hq.teams': { firmId: Id };
    /** Somebody prepares the day of whoever is new at the top. */
    'seat.day': { firmId: Id };
    /** An appointment begins. */
    'seat.meeting': { firmId: Id; id: Id };
    /** Nobody decided in time. */
    'seat.lapse': { firmId: Id; id: Id };
  }
}

/* --------------------------------------------------------- teams -------------------------------------------------- */

const TEAMS = `You know an organisation from the inside, below its heads of department. You write down its teams as they are today and who leads each.
teams: eight to fourteen, spread over the departments given and over the offices, in the words such a place really uses. count: how many people are in it; the sum in a department stays well below its head count, because these are only the teams somebody at the top would hear about.
doing: what this team is on right now, one line under 16 words, concrete enough to ask about. Never the training of a model or the measuring of one: what is around it, sold with it, written, bought, built, repaired, answered.
lead: whoever leads it. At most four of them are people already known by name, written exactly as given. All others are new to the player: invented, never the name of a real one, with an own life, pay and opinion.
stance: what they honestly think of whoever is new at the top.`;

export async function drawTeams(firmId: Id, at: Ms): Promise<void> {
  const firm = getFirm(firmId);
  const names = firm?.departments.map(({ name }) => name) ?? [];
  if (!firm || firm.teams || !names.length || !runs(firmId)) return;
  const people = activePeople(firm);
  const { teams } = await brain.json({
    task: 'hq.teams',
    lane: 'react',
    system: TEAMS,
    maxTokens: 6000,
    prompt: [
      worldBrief({ news: 3 }),
      `<company>\n${firm.name}: ${firm.about.description}\nProducts: ${firm.about.products.map((p) => p.name).join(', ')}\nOffices: ${firm.about.offices.join('; ') || 'one'}\n${numbersLine(firm)}\nDepartments: ${firm.departments.map((d) => `${d.name} (${d.count})`).join(', ')}\n</company>`,
      `<known_by_name>\n${people.map(personLine).join('\n')}\n</known_by_name>`,
      firm.avoid.length > 0 &&
        `<real_people_never_to_be_used>\n${firm.avoid.join(', ')}\n</real_people_never_to_be_used>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      teams: z.array(
        z.object({
          department: z.enum(names as [string, ...string[]]),
          name: z.string(),
          count: z.number(),
          office: z.string(),
          doing: z.string(),
          lead: z.object({
            name: z.string(),
            title: z.string(),
            picture: z.enum(['man', 'woman']),
            age: z.number(),
            city: z.string(),
            sinceYear: z.number(),
            salaryUsd: z.number(),
            voice: z.string(),
            stance: z.string(),
            mood: z.number().describe('0 to 1')
          })
        })
      )
    })
  });
  const known = new Map(people.map(({ id }) => [nameOf(id), id]));
  const made = teams.slice(0, 14).flatMap(({ lead, ...team }) => {
    if (!team.name.trim() || !team.doing.trim()) return [];
    const name = lead.name.trim();
    const free = name && !known.has(name) && !isTooClose(name, firm.avoid);
    const above = people.find((p) => p.department === team.department) ?? boss(firm);
    const person = free
      ? join(
          firm,
          {
            ...lead,
            department: team.department,
            skills: [team.name],
            secret: null,
            temper: 0.4,
            techSavvy: 0.6
          },
          above?.id,
          at
        )
      : undefined;
    if (person) known.set(name, person.id);
    return [
      {
        ...team,
        count: Math.max(1, Math.round(team.count)),
        doing: team.doing.trim(),
        leadId: known.get(name)
      }
    ];
  });
  edit(firmId, (f) => void (f.teams = made));
}

/* ----------------------------------------------------------- day -------------------------------------------------- */

const DESK = `Somebody runs an organisation, often only since today. You are its people, who come to them with what they cannot or do not want to decide alone, and with what is in the calendar.
decisions: things that wait for a yes, a no or another idea. Real ones for this organisation on this day: something that breaks, a deal somebody wants an answer to, two heads who disagree, a person who threatens to leave, a customer or a public body with a deadline, something stupid that somebody promised, something good that needs courage. Different fields, different people, no two about the same matter, none that has an obvious answer. Never about training a model or measuring one.
text: what that person writes, in their own voice: what it is about, what they would do, why somebody else in the house sees it differently, by when they need to know. Two to five sentences. The one who writes is always "I" and never talks about themselves by name; others are called by first name. Hardly ever is it about something that is to be written down, signed or released by somebody: such things they settle among themselves. Names and numbers in it are invented and fit the organisation.
otherwise: what happens by itself when no answer comes, one factual sentence with the names in it: somebody decides alone, a chance is gone, a problem gets out.
calendar: who comes by or calls, in working hours of the place, only with people from the list. opens: what they say when it begins, one to three sentences, in their voice, without saying who they are: their name stands above it. A first day has the round of heads, the staff, somebody from outside who wants to be first.`;

const HALF = 30 * MINUTE;
const works = (at: Ms, zone: string): boolean => {
  const { hour, weekday } = localTime(zone, at);
  return weekday !== 0 && weekday !== 6 && hour >= 9 && hour < 18;
};
/**
 * The same moment when it lies in working hours, else the next one that does: on the clock of the office, and on the
 * clock of the head as well when the two are not on opposite sides of the world.
 */
export function duringTheDay(at: Ms, office: string, head = office): Ms {
  for (const zones of [[office, head], [office]]) {
    if (zones.every((zone) => works(at, zone))) return at;
    for (let next = Math.ceil(at / HALF) * HALF; next < at + 5 * DAY; next += HALF)
      if (zones.every((zone) => works(next, zone))) return next;
  }
  return at;
}

export async function prepareDesk(firmId: Id, at: Ms, lane: 'live' | 'react' = 'react'): Promise<void> {
  const firm = getFirm(firmId);
  const seat = activeSeat(firmId);
  if (!firm || !seat || firm.stage !== 'ready' || !runs(firmId)) return;
  const team = activePeople(firm).slice(0, 30);
  if (!team.length) return;
  const refs = team.map((_, i) => `s${i + 1}`);
  const first = !seat.decisions.length;
  const zone = getPlayer()?.home.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const office = zoneOfSeat(firmId) ?? zoneOfPlace(getActor(firmId)?.location) ?? zone;
  const who = z.enum(refs as [string, ...string[]]);
  const answer = byTheirNameIn(
    await brain.json({
      task: 'seat.day',
      lane,
      system: DESK,
      maxTokens: 4000,
      prompt: [
        worldBrief({ news: 5 }),
        `<company>\n${insideOf(firm)}\nProducts: ${firm.about.products.map((p) => `${p.name}: ${p.what}`).join('; ')}\n</company>`,
        `<staff>\n${team.map((p, i) => `${refs[i]}: ${personLine(p)}${p.secret ? `; keeps to themselves: ${p.secret}` : ''}; writes: ${oneLine(getActor(p.id)?.voice ?? '')}`).join('\n')}\n</staff>`,
        `<happened>\n${recall({ actorId: firmId, about: firm.name, limit: 8 }).join('\n')}\n</happened>`,
        secretOfHouse(
          getActor(firmId),
          seat.decisions
            .slice(0, 30)
            .map((d) => `${d.title} ${d.text}`)
            .join('\n')
        ),
        !first &&
          `<was_on_the_desk_already>\n${seat.decisions
            .slice(0, 12)
            .map(({ title }) => title)
            .join('; ')}\n</was_on_the_desk_already>`,
        `The board measures ${playerName()} by: ${seat.goals.join(' / ')}`,
        `It is ${localTime(zone, at).text} where ${playerName()} is${getPlayer()?.home.city ? ` (${getPlayer()?.home.city})` : ''}. ${first ? 'It is their first day.' : `They have been here for ${Math.max(1, Math.round((at - seat.since) / DAY))} days.`}`,
        first ? 'Four decisions, five appointments.' : 'Two or three decisions, up to two appointments.'
      ]
        .filter(Boolean)
        .join('\n'),
      schema: z.object({
        decisions: z.array(
          z.object({
            who,
            title: z.string().describe('under 9 words'),
            text: z.string(),
            hours: z.number().describe('until it is too late, 3 to 72'),
            otherwise: z.string()
          })
        ),
        calendar: z.array(
          z.object({
            who,
            title: z.string().describe('under 8 words'),
            inMinutes: z.number().describe('from now, 15 to 1400'),
            minutes: z.number(),
            where: z.string(),
            opens: z
              .string()
              .describe('word for word what they write to the head as it begins, never only the topic')
          })
        )
      })
    })
  );
  for (const d of answer.decisions.slice(0, 5)) {
    const by = team[refs.indexOf(d.who)];
    if (by && d.text.trim()) bring(firm, by, d, at);
  }
  let free = 0;
  for (const c of answer.calendar.slice(0, 6).sort((a, b) => a.inMinutes - b.inMinutes)) {
    const guest = team[refs.indexOf(c.who)];
    if (!guest || !c.opens.trim()) continue;
    // Whoever takes over in the evening has the round of heads on the next morning, one after the other.
    const wanted = Math.max(free, at + clamp(c.inMinutes, 10, 2 * 1440) * MINUTE);
    const startAt = Math.ceil(duringTheDay(wanted, office, zone) / (5 * MINUTE)) * 5 * MINUTE;
    const endAt = startAt + clamp(c.minutes, 10, 180) * MINUTE;
    free = endAt + 15 * MINUTE;
    const id = newId('appt');
    editSeat(firmId, (s) => {
      s.calendar.push({
        id,
        at: startAt,
        endAt,
        title: c.title.trim(),
        where: c.where.trim(),
        with: guest.id,
        opens: c.opens.trim()
      });
      s.calendar.sort((a, b) => a.at - b.at);
    });
    schedule('seat.meeting', { firmId, id }, { at: startAt, key: `seat.meeting:${id}` });
    tryService('calendar')?.add({
      title: `${c.title.trim()}, ${nameOf(guest.id)}`,
      startsAt: startAt,
      endsAt: endAt,
      location: c.where.trim(),
      notes: `${firm.name}. ${guest.title}.`,
      link: `admin:${appPath(firm, `/people/${guest.id}`)}`,
      remindBefore: 5,
      source: 'invite'
    });
  }
}

function bring(
  firm: Firm,
  by: Person,
  d: { title: string; text: string; hours: number; otherwise: string },
  at: Ms
): void {
  const id = newId('dec');
  const dueAt = at + clamp(d.hours, 2, 96) * HOUR;
  const thread = openThread({
    firmId: firm.id,
    kind: 'order',
    withId: by.id,
    title: d.title.trim(),
    at,
    order: { text: d.title.trim(), stage: 'talking', asked: { dueAt, otherwise: d.otherwise.trim() } }
  });
  put(thread.id, by.id, d.text.trim(), at);
  editSeat(
    firm.id,
    (s) =>
      void s.decisions.unshift({
        id,
        at,
        by: by.id,
        title: d.title.trim(),
        text: d.text.trim(),
        dueAt,
        otherwise: d.otherwise.trim(),
        threadId: thread.id,
        status: 'open'
      })
  );
  schedule('seat.lapse', { firmId: firm.id, id }, { at: dueAt, key: `seat.lapse:${id}` });
}

/** The player said something to it: from then on it is a conversation like any other. */
export const answered = (threadId: Id): boolean =>
  !!getThread(threadId)?.messages.some(({ from }) => from === 'player');

const busy = new Set<Id>();
/** New matters come up while somebody is there to see them, never for an empty office. */
export async function freshDesk(firmId: Id): Promise<void> {
  const seat = activeSeat(firmId);
  const now = clock.now();
  const open = seat?.decisions.filter((d) => d.status === 'open' && !answered(d.threadId)) ?? [];
  if (!seat?.decisions.length || open.length > 1 || busy.has(firmId) || !brainAvailable('react')) return;
  if (now - seat.decisions[0].at < 14 * HOUR) return;
  busy.add(firmId);
  try {
    await prepareDesk(firmId, now);
  } finally {
    busy.delete(firmId);
  }
}

export const startDesk = (): Unsubscribe[] => [
  onTask('hq.teams', async ({ firmId }, task) => {
    if (!runs(firmId)) return;
    if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
    try {
      await drawTeams(firmId, Math.max(task.at, clock.now()));
    } catch (error) {
      return later(error);
    }
  }),
  onTask('seat.day', async ({ firmId }, task) => {
    if (!activeSeat(firmId) || !runs(firmId)) return;
    if (activeSeat(firmId)!.decisions.length || busy.has(firmId)) return;
    if (!brainAvailable('react')) return { retryIn: 10 * MINUTE };
    busy.add(firmId);
    try {
      await prepareDesk(firmId, Math.max(task.at, clock.now()));
      const firm = getFirm(firmId);
      const waiting = activeSeat(firmId)?.decisions.length ?? 0;
      if (firm && waiting)
        tell(firm, {
          title: `${waiting} decisions wait for you`,
          body: activeSeat(firmId)!.decisions[0].title,
          path: '/'
        });
    } catch (error) {
      return later(error);
    } finally {
      busy.delete(firmId);
    }
  }),
  onTask('seat.meeting', ({ firmId, id }, task) => {
    const firm = getFirm(firmId);
    const one = activeSeat(firmId)?.calendar.find((c) => c.id === id);
    if (!firm || !one || one.done || !runs(firmId)) return;
    editSeat(firmId, (s) => {
      const item = s.calendar.find((c) => c.id === id);
      if (item) item.done = true;
    });
    if (!one.with || !activePeople(firm).some((p) => p.id === one.with)) return;
    // Autopilot cannot come to a room, so it is held on the phone with it.
    if (sitsIn(firmId))
      return ringPlayer({
        actorId: one.with,
        subject: `${one.title}, ${firm.name}`,
        why: `The appointment "${one.title}" at ${firm.name} begins now, on the phone. They open it with this, in spoken words: "${one.opens}" ${playerName()}'s assistant may be the one who sits in: everybody in the house was told that it runs the daily business for ${playerName()} and that what it decides counts. They may not like that and may say so once, then they talk about the matter. They work there, know it well and want something settled today: a yes, a no, or who does what until when. They have their own view, say when they see it differently, and come to an end within ten sentences.`,
        at: clock.now(),
        expected: true,
        urgent: true,
        matter: { kind: MEETING, ref: `${firmId}:${id}` }
      });
    writeToOwner(firm, one.with, one.opens, task.at);
  }),
  callKind(MEETING, {
    quiet: true,
    // Nobody came to the phone: they write what they wanted to say, as they always do.
    over: (ref, { met }) => {
      const [firmId, id] = ref.split(':');
      const firm = getFirm(firmId);
      const one = activeSeat(firmId)?.calendar.find((c) => c.id === id);
      if (firm && one?.with && !met) writeToOwner(firm, one.with, one.opens);
    }
  }),
  onTask('seat.lapse', async ({ firmId, id }, task) => {
    const firm = getFirm(firmId);
    const decision = activeSeat(firmId)?.decisions.find((d) => d.id === id);
    if (!firm || decision?.status !== 'open' || !runs(firmId)) return;
    const settled = answered(decision.threadId);
    if (!settled && !brainAvailable('react')) return { retryIn: 30 * MINUTE };
    editSeat(firmId, (s) => {
      const d = s.decisions.find((one) => one.id === id);
      if (d) d.status = settled ? 'answered' : 'lapsed';
    });
    if (settled) return;
    put(decision.threadId, 'note', `Nobody decided in time. ${decision.otherwise}`, task.at);
    editThread(decision.threadId, (t) => {
      if (t.order) Object.assign(t.order, { stage: 'dropped', result: decision.otherwise });
    });
    try {
      await enact(firmId, decision.otherwise, {
        because: `${nameOf(decision.by)} had asked ${playerName()}, who runs ${firm.name}, to decide "${decision.title}" and never got an answer. So it took its own course inside the company, through its own people.`,
        at: task.at
      });
    } catch (error) {
      later(error);
    }
  })
];
