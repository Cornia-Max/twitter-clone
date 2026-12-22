import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine } from '@/brain/quote';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { labEntry } from '../race/labs';
import { chairOf } from './lab';
import { once, working } from './cast';
import { productOfLab } from './launch';
import { staffOf } from './staff';
import type { Id } from '@/contracts/common';
import type { Colleague } from './state';

/** Somebody who builds the product, with the trade that decides what they are asked for. */
export interface Builder {
  actorId: Id;
  trade: string;
  /** What lies on their table, apart from what the head ordered. */
  doing: string;
}

/** Who builds at which lab. They are ordinary staff of the company; only their trade is kept here. */
export const crews = createSlice('ailabs_crew', () => ({ by: {} as Record<Id, Builder[]> }));

export const crewKey = (labId: Id): string => `crew:${labId}`;

/** Trades that build, among the staff the console already has. */
const BUILDS =
  /engineer|developer|design|infrastructure|architect|technical|technology|product|mobile|software|platform|\bCTO\b/i;
const OTHERS = /training|research|recruit|sales|legal|counsel|finance|marketing|communications|policy/i;

/** Everybody one can order a feature from: the crew first, then whoever else on the staff builds things. */
export function buildersOf(labId: Id): (Required<Colleague> & Partial<Builder>)[] {
  const staff = staffOf(labId);
  const crew = crews.get().by[labId] ?? [];
  const known = crew.flatMap((one) => {
    const person = staff.find(({ actorId }) => actorId === one.actorId);
    return person ? [{ ...person, ...one }] : [];
  });
  const rest = staff.filter(
    ({ title, actorId }) =>
      BUILDS.test(title) && !OTHERS.test(title) && !crew.some((one) => one.actorId === actorId)
  );
  return [...known, ...rest];
}

const SYSTEM = `You invent the people who build the products of an AI company, for a game. Everything is made up: never the name, or a name close to it, of a real person who works or worked there.
Six people, one for each trade: front end, mobile, API, model behaviour (how the assistant talks and what it does), infrastructure on call, design. They are as different as six people in such a team: age, origin, temper, how they write. Not everybody is glad about the new boss, and nobody is a caricature.
doing: what lies on their table this week, one concrete everyday task on the app, the site or the API, under 14 words. Never about training or measuring a model, nor about how many people use it.
voice: how they type at work: length, punctuation, a habit. stance: what they think of the new boss and why.`;

const Crew = z.object({
  people: z
    .array(
      z.object({
        name: z.string(),
        trade: z.enum(['Front end', 'Mobile', 'API', 'Model behaviour', 'Infrastructure', 'Design']),
        title: z.string().describe('job title, under 6 words'),
        picture: z.enum(['man', 'woman']),
        age: z.number(),
        city: z.string(),
        sinceYear: z.number(),
        salaryUsd: z.number(),
        voice: z.string().describe('under 16 words'),
        stance: z.string().describe('under 22 words'),
        doing: z.string(),
        mood: z.number().describe('0 to 1'),
        temper: z.number().describe('0 to 1')
      })
    )
    .describe('6')
});

export const needsCrew = (labId: Id): boolean => {
  const chair = chairOf(labId);
  if (!chair || crews.get().by[labId]?.length) return false;
  return !!tryService('hq')?.inside(chair.companyId)?.ready;
};

/** Gives the team that builds the app its faces, the first time somebody goes to see them. */
export const castCrew = (labId: Id): Promise<void> =>
  once(crewKey(labId), async () => {
    const chair = chairOf(labId);
    const entry = labEntry(labId);
    const hq = tryService('hq');
    const inside = chair && hq?.inside(chair.companyId);
    if (!chair || !entry || !hq || !inside?.ready || !needsCrew(labId)) return;
    const there = staffOf(labId);
    const answer = await brain.json({
      task: 'ailabs.inside.crew',
      lane: 'live',
      system: SYSTEM,
      prompt: [
        `<company>${entry.name}${productOfLab(labId) ? `, maker of ${productOfLab(labId)?.name}` : ''}. Offices: ${inside.offices.join('; ') || 'one'}.</company>`,
        `<already_there>${there.map(({ name, title }) => `${oneLine(name)}, ${oneLine(title)}`).join('; ') || 'nobody by name yet'}</already_there>`
      ].join('\n'),
      schema: Crew,
      maxTokens: 2200
    });
    if (chairOf(labId)?.companyId !== chair.companyId || crews.get().by[labId]?.length) return;
    const building =
      inside.departments.find(({ name }) => /engineer|product|technolog|development/i.test(name))?.name ??
      inside.departments[0]?.name ??
      'Engineering';
    const people = answer.people.filter(
      ({ name }) => !there.some((one) => one.name.toLowerCase() === name.trim().toLowerCase())
    );
    const ids = hq.enlist(
      chair.companyId,
      people.map((person) => ({ ...person, department: building }))
    );
    const crew = people.flatMap(({ trade, doing }, i) => {
      const actorId = ids[i];
      return actorId ? [{ actorId, trade, doing: oneLine(doing).slice(0, 140) }] : [];
    });
    if (crew.length) crews.set((s) => void (s.by[labId] = crew));
  });

export const castingCrew = (labId: Id): boolean => working.get().by[crewKey(labId)] === 'busy';
