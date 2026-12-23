import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { labEntry } from '../race/labs';
import { nameKey, slugOf } from '../race/names';
import { frontierPace, nextCandidate } from '../race/pipeline';
import { capabilityOf, nextUp } from '../race/releases';
import { allModels, inWords, liveModels, modelById, race } from '../race/state';
import { chairOf } from './lab';
import { colleague, staffLines } from './staff';
import { inside, internalsOf, wantedOf } from './state';
import type { BrainProblem, Lane } from '@/brain';
import type { Id } from '@/contracts/common';
import type { Candidate } from '../race/pipeline';
import type { InternalModel } from './state';

/** They stay the same for weeks. After that something new has usually turned up. */
const STALE = 45 * DAY;

/** Work on these lists that is going on, or why it did not work out. */
export const working = createSlice(
  'ailabs_inside_work',
  () => ({ by: {} as Record<string, 'busy' | BrainProblem> }),
  { persist: false }
);
export const mark = (key: string, state: 'busy' | BrainProblem | null): void =>
  working.set((s) => {
    if (state) s.by[key] = state;
    else delete s.by[key];
  });

/** Why Claude could not be asked, in words for the screen. */
export const whyNot = (problem: BrainProblem): string =>
  problem === 'no_key' || problem === 'bad_key'
    ? 'Nobody can answer while Claude is not connected. Add a key in Settings.'
    : problem === 'budget' || problem === 'no_credit'
      ? "Today's budget for Claude is used up. Raise it in Settings or come back tomorrow."
      : problem === 'network'
        ? 'There is no connection right now.'
        : 'No answer came through. Try again.';

/** Runs something that needs Claude once at a time and leaves on the screen how it went. */
export async function once(key: string, work: () => Promise<void>): Promise<void> {
  if (working.get().by[key] === 'busy') return;
  mark(key, 'busy');
  try {
    await work();
    mark(key, null);
  } catch (error) {
    mark(key, error instanceof BrainError ? error.problem : 'bad_output');
    if (!(error instanceof BrainError)) throw error;
  }
}

/** What the race holds for this lab: the one that comes next, and what lies behind it. */
export function candidatesOf(labId: Id): Candidate[] {
  const { startedAt, attempts } = race.get();
  const models = allModels();
  if (!startedAt || !models.some((model) => model.labId === labId)) return [];
  const attempt = attempts[labId] ?? 0;
  const about = { from: clock.now(), pace: frontierPace(models, clock.now()) };
  const first = nextUp(labId) ?? nextCandidate(labId, models, { ...about, attempt });
  if (!first) return [];
  const own = liveModels().filter((model) => model.labId === labId).length;
  const wanted = 1 + rng(`${first.seed}:inside`).int(own > 3 ? 1 : 0, own > 3 ? 2 : 1);
  const list = [first];
  // Two attempts at the same line look alike from outside: a second base first, the rest only if there is none.
  for (let next = 1; next < 12 && list.length < wanted; next++) {
    const more = nextCandidate(labId, models, { ...about, attempt: attempt + 50 + next });
    if (more && !list.some(({ basedOn }) => basedOn === more.basedOn)) list.push(more);
  }
  return list;
}

/**
 * What the lab turns to after all that: the same calendar of the race, read further on. For plans of the head that find
 * nothing free. `not`: seeds that are spoken for. `far`: how far one is from the class of what was asked for; from 1 on
 * it is another class, and only taken when there is nothing else.
 */
export function laterFor(
  labId: Id,
  not: string[] = [],
  far: (candidate: Candidate) => number = () => 0
): Candidate | undefined {
  const { startedAt, attempts } = race.get();
  const models = allModels();
  if (!startedAt || !models.some((model) => model.labId === labId)) return undefined;
  const taken = new Set([
    ...not,
    ...Object.values(inside.get().models).map(({ candidate }) => candidate.seed)
  ]);
  const waiting = nextUp(labId);
  if (waiting && !taken.has(waiting.seed) && far(waiting) < 1) return waiting;
  const about = { from: clock.now(), pace: frontierPace(models, clock.now()) };
  const attempt = (attempts[labId] ?? 0) + 50;
  const next: Candidate[] = waiting && !taken.has(waiting.seed) ? [waiting] : [];
  for (let step = 1; step < 40 && next.filter((one) => far(one) < 1).length < 4; step++) {
    const one = nextCandidate(labId, models, { ...about, attempt: attempt + step });
    if (one && !taken.has(one.seed)) next.push(one);
  }
  const right = next.filter((one) => far(one) < 1);
  return right.length
    ? right.sort((a, b) => a.readyAt - b.readyAt)[0]
    : next.sort((a, b) => far(a) - far(b) || a.readyAt - b.readyAt)[0];
}

export function needsCast(labId: Id): boolean {
  if (!chairOf(labId) || !race.get().startedAt) return false;
  const here = internalsOf(labId);
  return !here.length || clock.now() - (inside.get().castAt[labId] ?? 0) > STALE;
}

const SYSTEM = `You know what an AI lab is like from the inside, and you invent one for a game: the models this lab has finished or nearly finished and not released.
Everything is made up. Never use a code name, project, rumour or plan that is or was reported about the real company, nor the name of a real person who works there. Say nothing about how a model was made: no data, no hardware, no training, no scores or percentages.
codename is what the staff call it: one or two plain words of the kind this company would pick for itself (what they are named after is up to you), not a product name, no number, not a name of an existing model.
purpose: one sentence, what it is meant for and for whom. It fits the model it is built on and what this company sells.
keeper: who looks after it, taken from <staff> when somebody there fits, otherwise an invented person with a job title from further down.
manner: how it talks, so concrete that somebody could play it for an hour and one would recognise it after two answers: temperament, taste, rhythm, length, a word it likes, what it cares about too much, what it never does. Not a procedure (nothing like "always begins by restating the question"): such a thing is unbearable after three answers. Each model of a list is a character of its own and clearly different from the public model.
better: what it does noticeably better, in everyday terms. odd: what is strange about it.
rough: two or three short remarks its own team makes about its rough edges, in spoken words, specific, not flattering, each with a harmless example.
How strong a model turned out is given to you. Do not make a weak one sound strong: when it hardly beats the old one, the staff say so.`;

const schema = (ids: [string, ...string[]]) =>
  z.object({
    models: z
      .array(
        z.object({
          id: z.enum(ids),
          codename: z.string(),
          purpose: z.string().describe('at most 22 words'),
          keeperName: z.string(),
          keeperTitle: z.string(),
          manner: z.string().describe('two to four sentences'),
          better: z.string().describe('one sentence'),
          odd: z.string().describe('one sentence'),
          rough: z.array(z.string()).describe('2 or 3 remarks, at most 25 words each')
        })
      )
      .describe('one for each id')
  });

const step = (gain: number): string =>
  gain < 0.8
    ? 'hardly better than it, some say not at all'
    : gain < 2.5
      ? 'a little better than it'
      : gain < 5
        ? 'clearly better than it'
        : 'far better than anybody here expected';

export const castKey = (labId: Id): string => `cast:${labId}`;

/**
 * Finds out what lies in the drawer of this lab. Fills up what is there, and never changes what the player has met.
 * `only`: these are ready now, whatever else there is.
 */
export const castInside = (labId: Id, lane: Lane = 'live', only?: Candidate[]): Promise<void> =>
  once(castKey(labId), async () => {
    const entry = labEntry(labId);
    if (!entry || !(only || needsCast(labId))) return;
    const known = Object.values(inside.get().models).filter((model) => model.labId === labId);
    const spoken = new Set(wantedOf(labId).flatMap(({ candidate }) => candidate?.seed ?? []));
    const fresh = (only ?? candidatesOf(labId)).filter(
      ({ seed, basedOn }) =>
        !known.some(({ candidate }) => candidate.seed === seed) &&
        (only ||
          (!spoken.has(seed) && !internalsOf(labId).some(({ candidate }) => candidate.basedOn === basedOn)))
    );
    const now = clock.now();
    if (!fresh.length) return only ? undefined : inside.set((s) => void (s.castAt[labId] = now));
    const ids = fresh.map((_, i) => `m${i + 1}`) as [string, ...string[]];
    const own = liveModels().filter((model) => model.labId === labId);
    const { models } = await brain.json({
      task: 'ailabs.inside.cast',
      lane,
      system: SYSTEM,
      prompt: [
        `<company>${entry.name} (${entry.domain})</company>`,
        `<public_models>${own
          .slice(0, 10)
          .map(({ name, blurb }) => `${oneLine(name)}${blurb ? `: ${oneLine(blurb).slice(0, 140)}` : ''}`)
          .join('\n')}</public_models>`,
        `<staff>\n${staffLines(labId) || 'Not known by name yet. Invent the keepers, with names as mixed as in a company like this.'}\n</staff>`,
        known.length &&
          `<names_used_before>${known.map(({ codename }) => oneLine(codename)).join(', ')}</names_used_before>`,
        `<unreleased>\n${fresh
          .map((candidate, i) => {
            const base = modelById(candidate.basedOn);
            const strengths = base ? inWords(capabilityOf(candidate, base)) : '';
            return `${ids[i]}: built on ${oneLine(base?.name ?? 'an older model')}, ${step(candidate.gain)}. ${candidate.readyAt < now + 5 * DAY ? 'Finished.' : 'Usable, the teams still work on the finish.'} Where it is strong (0 to 100): ${strengths}.`;
          })
          .join('\n')}\n</unreleased>`
      ]
        .filter(Boolean)
        .join('\n\n'),
      schema: schema(ids),
      maxTokens: 2600
    });
    // The company may have changed hands while Claude was thinking.
    if (!chairOf(labId)) return;
    const taken = new Set([
      ...known.map(({ codename }) => nameKey(codename)),
      ...own.map(({ name }) => nameKey(name))
    ]);
    inside.set((s) => {
      fresh.forEach((candidate, i) => {
        const words = models.find(({ id }) => id === ids[i]);
        const codename = oneLine(words?.codename ?? '').slice(0, 32);
        if (!words || !codename || taken.has(nameKey(codename))) return;
        taken.add(nameKey(codename));
        const id = `internal/${labId}/${slugOf(codename)}-${hash(candidate.seed).toString(36).slice(0, 4)}`;
        s.models[id] = {
          id,
          labId,
          codename,
          purpose: oneLine(words.purpose).slice(0, 240),
          keeper: colleague(labId, words.keeperName, words.keeperTitle),
          manner: oneLine(words.manner).slice(0, 700),
          better: oneLine(words.better).slice(0, 260),
          odd: oneLine(words.odd).slice(0, 260),
          rough: words.rough
            .map((line) => oneLine(line).slice(0, 220))
            .filter(Boolean)
            .slice(0, 3),
          candidate,
          at: now,
          state: 'inside'
        } satisfies InternalModel;
      });
      if (!only && internalsOf(labId, s.models).length) s.castAt[labId] = now;
    });
    if (!internalsOf(labId).length) throw new BrainError('bad_output', 'No usable names came back.');
  });
