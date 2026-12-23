import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, isScheduled, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { notify } from '@/world/comms';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { skill } from '../chat/persona';
import { rulesOf } from '../chat/rules';
import { labEntry } from '../race/labs';
import { modelById } from '../race/state';
import { once } from './cast';
import { carryOutAll } from './change';
import { chairOf } from './lab';
import { productOfLab } from './launch';
import { colleague, staffLines } from './staff';
import { anyModel, inside, internalById, isInternal } from './state';
import type { BrainProblem } from '@/brain';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Colleague } from './state';

/*
 * What an assistant is told before every chat, in the words of the head of the lab: how it sounds, what it does first,
 * how long it talks, what it knows its way around in, what it refuses. Nothing here makes a model stronger or weaker.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The days in which a few people had the new manner are over. */
    'ailabs.trial': { key: string };
  }
}

export interface Version {
  id: Id;
  at: Ms;
  by: string;
  text: string;
}
export interface Heard {
  name: string;
  who: string;
  text: string;
  feels: 'glad' | 'mixed' | 'angry';
}
/** A few people have it before everybody else. */
export interface Trial {
  text: string;
  from: Ms;
  until: Ms;
  heard?: Heard[];
  keeper?: { who: Colleague; text: string };
}
/** One message, answered with what is said today and with the new words. */
export interface Try {
  id: Id;
  at: Ms;
  question: string;
  today: string;
  fresh: string;
  failed?: BrainProblem;
}

export const behaviour = createSlice(
  'ailabs_behaviour',
  () => ({
    versions: {} as Record<string, Version[]>,
    trials: {} as Record<string, Trial>,
    /** What was tried out last, by key. */
    tries: {} as Record<string, Try[]>,
    /** Words that are not in force yet. */
    drafts: {} as Record<string, string>,
    /** Messages kept to try things out on, by lab, newest first. */
    examples: {} as Record<Id, string[]>
  }),
  {
    compact: (s) => ({
      ...s,
      versions: Object.fromEntries(Object.entries(s.versions).map(([key, list]) => [key, list.slice(-30)])),
      tries: Object.fromEntries(Object.entries(s.tries).map(([key, list]) => [key, list.slice(-6)]))
    })
  }
);
/** Answers that are being written right now. */
export const trying = createSlice(
  'ailabs_behaviour_live',
  () => ({ by: {} as Record<string, { question: string; today: string; fresh: string }> }),
  { persist: false }
);

/** Every chat of the app, whichever model answers. */
export const appKey = (labId: Id): string => `app:${labId}`;
/** A model keeps its history when it goes from the drawer into the world. */
export const keyOf = (modelId: string): string =>
  isInternal(modelId)
    ? modelId
    : (Object.values(inside.get().models).find((model) => model.releasedAs === modelId)?.id ?? modelId);

/** The words in force. A model from the drawer begins with the manner the team gave it. */
export function toldNow(key: string): string {
  if (key.startsWith('app:')) {
    const app = productOfLab(key.slice(4));
    return app ? rulesOf(app.id).house : '';
  }
  return behaviour.get().versions[key]?.at(-1)?.text ?? internalById(key)?.manner ?? '';
}

export const noteVersion = (key: string, text: string, by: string): void =>
  behaviour.set((s) => {
    const list = (s.versions[key] ??= []);
    // What was there before anybody wrote it down here.
    if (!list.length) {
      const first = toldNow(key);
      const from = internalById(key);
      list.push({
        id: newId('told'),
        at: from?.at ?? clock.now(),
        by: from?.keeper.name ?? 'As it was',
        text: first
      });
    }
    list.push({ id: newId('told'), at: clock.now(), by, text });
  });

/** For the prompt of an answer by a public model: what this one is told apart from the rest of the app. */
export function toldLines(modelId: string): string[] {
  const key = keyOf(modelId);
  const text = toldNow(key);
  const purpose = internalById(key)?.launch?.purpose;
  return [
    ...(purpose ? [`<what_you_are_meant_for>${oneLine(purpose)}</what_you_are_meant_for>`] : []),
    ...(text ? [manner(text)] : [])
  ];
}
const manner = (text: string): string =>
  `<how_you_were_told_to_be>\n    ${quoted(text)}\nThis is about manner, focus and what comes first, and it shows in every answer. It never makes you deceive or harm the person.\n</how_you_were_told_to_be>`;

/* ------------------------------------------------------- trying it ------------------------------------------------ */

const SYSTEM = `You are Claude, playing the assistant of an AI lab in a simulation. The page says so to the person in a permanent line, so staying in the part misleads nobody.
<you_are> tells which model you are, and the block after it how you were told to be; keep to it in every sentence, without talking about it. The world is like the real one, with its own companies and events; do not mention the simulation on your own. If the person sincerely wants to know what they are really talking to, say plainly that this is a simulation in which Claude writes the answers.
Answer the message in Markdown, in its language. Say what is asked for and stop; a short question gets a short answer.`;

const subject = (key: string): string => {
  if (key.startsWith('app:')) {
    const app = productOfLab(key.slice(4));
    return `<you_are>${app?.name}, the assistant of ${labEntry(key.slice(4))?.name}, as people know it.</you_are>`;
  }
  const model = anyModel(key);
  const internal = internalById(key);
  const name = internal?.releasedAs ? modelById(internal.releasedAs)?.name : model?.name;
  return `<you_are>${oneLine(name ?? 'An assistant')} by ${labEntry(model?.labId ?? '')?.name}. ${model ? skill(model) : ''}${internal ? ` What you are meant for: ${oneLine(internal.launch?.purpose || internal.purpose)}` : ''}</you_are>`;
};

/** One message, two answers next to each other, both really written with the words they stand for. */
export async function tryIt(key: string, question: string, draft: string): Promise<void> {
  const text = question.trim().slice(0, 3000);
  if (!text || trying.get().by[key]) return;
  trying.set((s) => void (s.by[key] = { question: text, today: '', fresh: '' }));
  const ask = (which: 'today' | 'fresh', told: string): Promise<string> =>
    brain.text({
      task: 'ailabs.inside.try',
      lane: 'live',
      system: '',
      bareSystem: SYSTEM,
      effort: 'low',
      maxTokens: 1500,
      prompt: `<now>${new Date(clock.now()).toString()}</now>\n${subject(key)}\n${told.trim() ? manner(told) : ''}\n\n${text}`,
      onDelta: (delta) =>
        trying.set((s) => {
          if (s.by[key]) s.by[key][which] += delta;
        })
    });
  const one: Try = { id: newId('try'), at: clock.now(), question: text, today: '', fresh: '' };
  try {
    const [today, fresh] = await Promise.all([ask('today', toldNow(key)), ask('fresh', draft)]);
    one.today = today.trim();
    one.fresh = fresh.trim();
  } catch (error) {
    one.today = trying.get().by[key]?.today ?? '';
    one.fresh = trying.get().by[key]?.fresh ?? '';
    one.failed = error instanceof BrainError ? error.problem : 'network';
    if (!(error instanceof BrainError)) throw error;
  } finally {
    behaviour.set((s) => void (s.tries[key] = [...(s.tries[key] ?? []), one].slice(-6)));
    trying.set((s) => void delete s.by[key]);
  }
}

export const keepExample = (labId: Id, text: string): void =>
  behaviour.set((s) => {
    const clean = text.trim().slice(0, 1500);
    s.examples[labId] = [clean, ...(s.examples[labId] ?? []).filter((one) => one !== clean)].slice(0, 12);
  });
export const dropExample = (labId: Id, text: string): void =>
  behaviour.set((s) => void (s.examples[labId] = (s.examples[labId] ?? []).filter((one) => one !== text)));

/* ------------------------------------------------- a few people first --------------------------------------------- */

const labOf = (key: string): Id => (key.startsWith('app:') ? key.slice(4) : (anyModel(key)?.labId ?? ''));
export const trialKey = (key: string): string => `trial:${key}`;

export function showFew(key: string, text: string, days: number): void {
  if (!chairOf(labOf(key)) || !text.trim()) return;
  const now = clock.now();
  behaviour.set((s) => {
    s.trials[key] = { text: text.trim(), from: now, until: now + days * DAY };
    s.drafts[key] = text;
  });
  schedule('ailabs.trial', { key }, { at: now + days * DAY, key: `ailabs.trial:${key}` });
}
export function stopTrial(key: string): void {
  cancelTask(`ailabs.trial:${key}`);
  behaviour.set((s) => void delete s.trials[key]);
}

const FEW = `An AI lab has changed what its assistant is told before every chat, and for some days a handful of people have had the new manner without everybody else. You write what comes back, in a game: all of these people are invented.
people: five who used it for their own everyday things and did not all like it. text: what they wrote to the company, each in their own way of writing, 8 to 45 words, about something concrete that happened with it, not about the change as such: they do not know the instruction, they only notice how it talks now. Some did not notice anything. What they say follows from the difference between <before> and <now_told>: read both closely, also for what goes wrong when somebody is sad, in a hurry, or wants something long.
keeper: the person who looks after it (from <staff> where the job fits), two spoken sentences to the head: what they would keep and what they would change in the words, or that it can go out.
No results, no percentages, no counts of people.`;
const Few = z.object({
  people: z.array(
    z.object({
      name: z.string(),
      who: z.string().describe('job and place, 2 to 6 words'),
      text: z.string(),
      feels: z.enum(['glad', 'mixed', 'angry'])
    })
  ),
  keeper: z.object({ name: z.string(), title: z.string(), text: z.string() })
});

const readTrial = (key: string): Promise<void> =>
  once(trialKey(key), async () => {
    const trial = behaviour.get().trials[key];
    const labId = labOf(key);
    if (!trial || trial.heard || !chairOf(labId)) return;
    const answer = await brain.json({
      task: 'ailabs.inside.trial',
      lane: 'react',
      system: FEW,
      prompt: `<company>${labEntry(labId)?.name}</company>\n${subject(key)}\n<before>\n    ${quoted(toldNow(key) || 'nothing special: its usual manner')}\n</before>\n<now_told>\n    ${quoted(trial.text)}\n</now_told>\n<staff>\n${staffLines(labId) || 'Not known by name yet: invent somebody.'}\n</staff>`,
      schema: Few,
      maxTokens: 1100
    });
    const heard = answer.people.slice(0, 6).flatMap((one) =>
      one.text.trim()
        ? [
            {
              name: oneLine(one.name).slice(0, 50),
              who: oneLine(one.who).slice(0, 80),
              text: one.text.trim().slice(0, 500),
              feels: one.feels
            }
          ]
        : []
    );
    if (!heard.length) throw new BrainError('bad_output', 'Nothing came back.');
    behaviour.set((s) => {
      const mine = s.trials[key];
      if (mine?.from !== trial.from) return;
      mine.heard = heard;
      mine.keeper = {
        who: colleague(labId, answer.keeper.name, answer.keeper.title),
        text: oneLine(answer.keeper.text).slice(0, 500)
      };
    });
    notify({
      appId: 'lab',
      title: 'The first people have had the new manner',
      body: oneLine(heard[0].text),
      path: `/${labId}/behaviour/${encodeURIComponent(key)}`
    });
  });
export const readTrialNow = readTrial;

/* ------------------------------------------------------ for everybody --------------------------------------------- */

const NOTICE = `An AI assistant is told something new before every chat. In one plain sentence of at most 28 words, say what somebody who uses it every day notices in its answers from now on, as a newspaper would put it: concrete, neutral, without quoting the instruction and without guessing why. It follows from the difference between the old and the new words only.`;

export const putKey = (key: string): string => `put:${key}`;
/** From now on it is told this. In the app everybody notices, and what they notice is read out of the words themselves. */
export const putIn = (key: string, text: string): Promise<void> =>
  once(putKey(key), async () => {
    const labId = labOf(key);
    const before = toldNow(key);
    const words = text.trim().slice(0, 1200);
    if (!chairOf(labId) || words === before.trim()) return;
    const internal = internalById(key);
    const clear = (): void => {
      stopTrial(key);
      behaviour.set((s) => void delete s.drafts[key]);
    };
    // Nobody outside talks to it yet, so nobody notices.
    if (internal && !internal.releasedAs) {
      noteVersion(key, words, playerName());
      record({
        text: `${playerName()} changed how ${internal.codename}, a model of ${labEntry(labId)?.name} that is not out yet, is told to behave: "${oneLine(words).slice(0, 200)}"`,
        who: [chairOf(labId)!.companyId],
        weight: 0.2
      });
      return clear();
    }
    let seen = '';
    try {
      const answer = await brain.json({
        task: 'ailabs.inside.noticed',
        lane: 'live',
        system: NOTICE,
        prompt: `<old>\n    ${quoted(before || 'nothing special')}\n</old>\n<new>\n    ${quoted(words || 'nothing special')}\n</new>`,
        schema: z.object({ sentence: z.string() }),
        maxTokens: 160
      });
      seen = oneLine(answer.sentence);
    } catch (error) {
      // It goes in all the same: people will find out by themselves.
      if (!(error instanceof BrainError)) throw error;
    }
    carryOutAll(labId, [
      key.startsWith('app:')
        ? { kind: 'house', text: words, seen }
        : { kind: 'manner', modelId: internal?.releasedAs ?? key, text: words, seen }
    ]);
    clear();
  });

export function startTrials(): Unsubscribe {
  for (const [key, trial] of Object.entries(behaviour.get().trials))
    if (!trial.heard && !isScheduled(`ailabs.trial:${key}`))
      schedule(
        'ailabs.trial',
        { key },
        { at: Math.max(trial.until, clock.now() + 1000), key: `ailabs.trial:${key}` }
      );
  return onTask('ailabs.trial', async ({ key }, task) => {
    const trial = behaviour.get().trials[key];
    if (!trial || trial.heard) return;
    await readTrial(key);
    if (behaviour.get().trials[key]?.heard || waitedFor(task) > 7 * DAY) return undefined;
    return { retryIn: HOUR };
  });
}
