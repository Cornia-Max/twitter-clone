import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { cancelTask, isScheduled, onTask, schedule } from '@/kernel/scheduler';
import { record } from '@/world/journal';
import { notify } from '@/world/comms';
import { playerName } from '@/world/player';
import { labEntry } from '../race/labs';
import { lineOf, slugOf } from '../race/names';
import { priceTag } from '../race/releases';
import { liveModels, modelById } from '../race/state';
import { castInside, castKey, laterFor, needsCast, once, working } from './cast';
import { chairOf } from './lab';
import { callOff, nameProblem, planLaunch, productOfLab } from './launch';
import { LICENSES } from './open';
import { colleague, staffLines, staffOf } from './staff';
import { inside, internalById, internalsOf, isInternal, wanted, wantedOf } from './state';
import { lineupKey, say, STAY } from './table';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { InternalModel, Launch, Wanted, WantedDraft } from './state';

/* A model the head of a lab wants by name, purpose, price and day, before anybody has said which one it will be. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The lab has something free for a plan that was waiting. */
    'ailabs.wanted': { id: Id };
  }
}

export type Plan = WantedDraft['form'];

/* ------------------------------------------------- what the form offers ------------------------------------------- */

/** A purpose to tap. `next`: the model of the lab it would stand next to, which also sets the price. */
export interface Start {
  id: string;
  label: string;
  purpose: string;
  next: LabModel;
  /** The word a name gets, 'Law'. Without one it goes on with the line of `next`. */
  word?: string;
}

/** The newest model of every line, dearest first: the sizes this lab sells. */
function sizes(labId: Id): LabModel[] {
  const own = liveModels().filter((model) => model.labId === labId);
  const lines = new Map<string, LabModel>();
  for (const model of own.toSorted((a, b) => b.releasedAt - a.releasedAt)) {
    const { line } = lineOf(model.name);
    if (!lines.has(line)) lines.set(line, model);
  }
  const young = [...lines.values()].filter(
    ({ releasedAt }) => releasedAt > (own[0]?.releasedAt ?? 0) - 300 * DAY
  );
  // 'Claude Law' was made for one trade: neither the everyday model nor a name to go on with.
  const numbered = young.filter(({ name }) => /\d/.test(name));
  const recent = numbered.length ? numbered : young;
  return (recent.length ? recent : own.slice(0, 1)).toSorted((a, b) => b.outputPerMUsd - a.outputPerMUsd);
}

export function startsOf(labId: Id): Start[] {
  const list = sizes(labId);
  const [big] = list;
  if (!big) return [];
  const small = list[list.length - 1];
  const middle = list[Math.floor((list.length - 1) / 2)] ?? big;
  return [
    {
      id: 'big',
      label: 'The big one',
      purpose: 'Hard work that takes long: research, large code bases, plans with many steps.',
      next: big
    },
    {
      id: 'everyday',
      label: 'The everyday one',
      purpose: 'Everyday work for everybody: writing, questions, code, tables.',
      next: middle
    },
    {
      id: 'small',
      label: 'The fast, cheap one',
      purpose: 'Short answers at once, for apps that ask it thousands of small things.',
      next: small
    },
    {
      id: 'law',
      label: 'For lawyers',
      purpose: 'Contracts, case files and letters for law firms, with a source for every claim.',
      next: middle,
      word: 'Law'
    },
    {
      id: 'medicine',
      label: 'For doctors',
      purpose: 'Doctors’ letters, findings and guidelines, for clinics and practices.',
      next: middle,
      word: 'Med'
    },
    {
      id: 'phone',
      label: 'On the phone',
      purpose: 'Runs on a phone without a network: messages, notes, translations.',
      next: small,
      word: 'Edge'
    }
  ];
}

/** 'Claude Opus 5.6' → 'Claude Opus 5.7' and 'Claude Opus 6'; for a trade 'Claude Law' and 'Claude Opus 5.6 Law'. */
export function namesFor(labId: Id, { next, word }: Start, about?: string): string[] {
  const found = /\d{1,2}(?:\.\d{1,2})?/.exec(next.name);
  const versions = (): string[] => {
    if (!found) return [`${next.name} 2`, `New ${next.name}`];
    const [whole, part = '0'] = found[0].split('.');
    const put = (version: string): string => next.name.replace(found[0], version);
    return [
      put(`${whole}.${Number(part) + 1}`),
      put(String(Number(whole) + 1)),
      put(`${whole}.${Number(part) + 2}`)
    ];
  };
  const family = next.name.split(/[\s-]/)[0];
  const list = word
    ? [
        // A second one only makes sense after the first.
        `${family} ${word}${nameProblem(`${family} ${word}`, labId, about) ? ' 2' : ''}`,
        `${next.name} ${word}`,
        `${family} for ${word === 'Edge' ? 'Phones' : word === 'Med' ? 'Medicine' : word}`
      ]
    : versions();
  return list.filter((name) => !nameProblem(name, labId, about)).slice(0, 3);
}

const morning = (at: Ms): Ms => new Date(at).setHours(9, 0, 0, 0);

export function emptyPlan(labId: Id): Plan {
  const start = startsOf(labId).find(({ id }) => id === 'everyday');
  const paid = productOfLab(labId)?.plans.filter(({ monthlyCents }) => monthlyCents > 0) ?? [];
  return {
    name: '',
    at: morning(clock.now() + 21 * DAY),
    purpose: '',
    audience: 'all',
    planIds: paid.map(({ id }) => id),
    inputPerMUsd: start?.next.inputPerMUsd ?? 3,
    outputPerMUsd: start?.next.outputPerMUsd ?? 15,
    contextLength: start?.next.contextLength ?? 200_000,
    openWeights: start?.next.openWeights ?? false,
    stress: ''
  };
}

/** The plan as the form knows it, wherever it stands today. */
export function planById(id: Id): Plan | undefined {
  const waiting = wanted.get().plans.find((one) => one.id === id);
  if (waiting) {
    const { id: _id, labId: _lab, decidedAt: _at, candidate: _candidate, ...plan } = waiting;
    return plan;
  }
  const model = internalById(id);
  if (!model?.launch) return undefined;
  const { decidedAt: _at, against: _against, ...plan } = model.launch;
  return { ...plan, purpose: plan.purpose || model.purpose };
}

/* ----------------------------------------------------- the calendar ----------------------------------------------- */

export type Standing = 'idea' | 'with the team' | 'ready' | 'out';
/** One plan on the calendar, with or without a model behind it. */
export interface Card {
  id: Id;
  name: string;
  purpose: string;
  at: Ms;
  standing: Standing;
  launch: Plan;
  /** The model behind it. */
  model?: InternalModel;
  /** Research has nothing before this day. */
  notBefore?: Ms;
}

export function cardsOf(
  labId: Id,
  models = inside.get().models,
  plans = wanted.get().plans,
  now = clock.now()
): Card[] {
  const behind = Object.values(models).flatMap((model): Card[] => {
    const { launch, state } = model;
    if (model.labId !== labId || !launch || (state !== 'planned' && state !== 'out')) return [];
    if (state === 'out' && now - launch.at > 45 * DAY) return [];
    const { decidedAt: _at, against: _against, ...rest } = launch;
    const plan: Plan = { ...rest, purpose: launch.purpose || model.purpose };
    return [
      {
        id: model.id,
        name: launch.name,
        purpose: plan.purpose,
        at: launch.at,
        standing: state === 'out' ? 'out' : model.candidate.readyAt > now + DAY ? 'with the team' : 'ready',
        launch: plan,
        model,
        ...(state === 'planned' &&
          launch.at < model.candidate.readyAt - DAY && { notBefore: model.candidate.readyAt })
      }
    ];
  });
  const ideas = wantedOf(labId, plans).map((one): Card => ({
    id: one.id,
    name: one.name,
    purpose: one.purpose,
    at: Math.max(one.at, one.candidate?.readyAt ?? 0),
    standing: 'idea',
    launch: one,
    ...(one.candidate && { notBefore: one.candidate.readyAt })
  }));
  return [...behind, ...ideas].sort(
    (a, b) => Number(a.standing === 'out') - Number(b.standing === 'out') || a.at - b.at
  );
}

/** What is wrong with a plan, in the words of the form, or null. */
export function planProblem(labId: Id, plan: Plan, about?: string): string | null {
  const name = nameProblem(plan.name, labId, about);
  if (name) return name;
  if (oneLine(plan.purpose).length < 4) return 'Say in a sentence what it is for.';
  if (!(plan.inputPerMUsd > 0) || !(plan.outputPerMUsd > 0)) return 'It needs a price above zero.';
  if (plan.outputPerMUsd < plan.inputPerMUsd) return 'Output cannot cost less than input.';
  if (!Number.isFinite(plan.at)) return 'It needs a day.';
  if (plan.at < new Date(clock.now()).setHours(0, 0, 0, 0)) return 'That day has passed.';
  return null;
}

const tidy = (plan: Plan): Plan => ({
  ...plan,
  name: oneLine(plan.name),
  purpose: oneLine(plan.purpose).slice(0, 240),
  stress: plan.stress.trim().slice(0, 600),
  license: plan.openWeights ? (plan.license ?? 'own') : undefined
});

const editPlan = (id: Id, change: (plan: Wanted) => void): void =>
  wanted.set((s) => {
    const plan = s.plans.find((one) => one.id === id);
    if (plan) change(plan);
  });
const forgetPlan = (id: Id): void => {
  cancelTask(`ailabs.wanted:${id}`);
  wanted.set((s) => void (s.plans = s.plans.filter((one) => one.id !== id)));
};

/** Puts a plan on the calendar, or changes one that is there. Returns what is wrong with it, or null. */
export function putOnLineup(labId: Id, input: Plan, about?: Id): string | null {
  if (!chairOf(labId)) return 'This is not yours to decide.';
  const plan = tidy(input);
  const problem = planProblem(labId, plan, about);
  if (problem) return problem;
  if (isInternal(about)) return planLaunch(about, plan);
  if (about) {
    // Between the opening of the form and this tap it may have found its model.
    if (!wanted.get().plans.some((one) => one.id === about)) return 'This plan is no longer on the calendar.';
    editPlan(about, (one) => void Object.assign(one, plan));
    lookAhead(about);
    return null;
  }
  const id = newId('plan');
  wanted.set((s) => void s.plans.push({ ...plan, id, labId, decidedAt: clock.now() }));
  record({
    text: `${playerName()} put a new model on the line-up of ${labEntry(labId)?.name}: ${plan.name}, for ${plan.purpose} ${priceTag(plan)}, on ${new Date(plan.at).toDateString()}.`,
    who: [chairOf(labId)!.companyId],
    weight: 0.35
  });
  return null;
}

export function takeBack(id: Id): void {
  if (isInternal(id)) return callOff(id);
  forgetPlan(id);
}

export function movePlan(id: Id, at: Ms): string | null {
  const plan = planById(id);
  const labId = internalById(id)?.labId ?? wanted.get().plans.find((one) => one.id === id)?.labId;
  return plan && labId ? putOnLineup(labId, { ...plan, at }, id) : 'This plan is no longer on the calendar.';
}

/* ------------------------------------------------- a model behind the plan ---------------------------------------- */

/** How far two prices lie apart: a cheap plan is not given the largest model there is. */
const apart = (plan: Pick<Launch, 'outputPerMUsd'>, model: InternalModel): number =>
  Math.abs(
    Math.log(plan.outputPerMUsd / (modelById(model.candidate.basedOn)?.outputPerMUsd ?? plan.outputPerMUsd))
  );

const freeOf = (labId: Id): InternalModel[] => internalsOf(labId).filter(({ state }) => state === 'inside');

/** The model becomes this plan. False: something is in the way, and the plan stays an idea. */
function bind(plan: Wanted, model: InternalModel): boolean {
  const { id: _id, labId: _lab, decidedAt: _at, candidate: _candidate, ...launch } = plan;
  forgetPlan(plan.id);
  // The day the card has shown holds: a plan told to wait until the 12th does not go out on the 2nd after all.
  const at = Math.max(launch.at, plan.candidate?.readyAt ?? 0, clock.now());
  if (!planLaunch(model.id, { ...launch, at })) return true;
  wanted.set((s) => void s.plans.push(plan));
  return false;
}

/** Until when a plan has to wait, and the day on which it finds its model. */
function lookAhead(id: Id): void {
  const plan = wanted.get().plans.find((one) => one.id === id);
  if (!plan) return;
  const others = wantedOf(plan.labId).flatMap(({ candidate, id: other }) =>
    other !== id && candidate ? [candidate.seed] : []
  );
  const candidate = plan.candidate ?? laterFor(plan.labId, others);
  // Reality has not been looked at yet. The next look at the calendar asks again.
  if (!candidate) return;
  if (!plan.candidate) editPlan(id, (one) => void (one.candidate = candidate));
  schedule(
    'ailabs.wanted',
    { id },
    { at: Math.max(candidate.readyAt, clock.now() + 1000), key: `ailabs.wanted:${id}` }
  );
}

/** Everything free goes to the plans that wait, the earliest first. What finds nothing waits for the next one. */
export function serve(labId: Id): void {
  const looking = working.get().by[castKey(labId)];
  // What lies in the drawer is not known yet. Without Claude it stays closed, and plans go by the calendar of the race.
  if (!chairOf(labId) || looking === 'busy' || (needsCast(labId) && !looking)) return;
  for (const plan of wantedOf(labId)) {
    const best = freeOf(labId).sort((a, b) => apart(plan, a) - apart(plan, b))[0];
    // One of another class altogether is no answer to what was asked for.
    if (best && apart(plan, best) < 1.7 && bind(plan, best)) continue;
    if (!isScheduled(`ailabs.wanted:${plan.id}`)) lookAhead(plan.id);
  }
}

/** Its model is there. Claude finds out what it is like; without Claude it goes by its name alone. */
async function arrive(id: Id): Promise<void | { retryIn: Ms }> {
  const plan = wanted.get().plans.find((one) => one.id === id);
  if (!plan?.candidate || !chairOf(plan.labId)) return undefined;
  const { candidate, labId } = plan;
  const mine = (): InternalModel | undefined =>
    Object.values(inside.get().models).find((model) => model.candidate.seed === candidate.seed);
  // Somebody is going through the drawer already.
  if (!mine() && working.get().by[castKey(labId)] === 'busy') return { retryIn: MINUTE };
  if (!mine()) await castInside(labId, 'react', [candidate]);
  if (!mine()) plainModel(plan);
  const model = mine();
  const still = wanted.get().plans.find((one) => one.id === id);
  if (!model || !still || model.state !== 'inside' || !bind(still, model)) return undefined;
  const late = clock.now() > plan.at + DAY;
  if (plan.at > clock.now() + DAY)
    notify({
      appId: 'lab',
      title: `${plan.name} has its model`,
      body: `${model.keeper.name} looks after it. It goes out on ${new Date(plan.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}${late ? ' at the earliest' : ''}.`,
      path: `/${labId}/lineup`
    });
  return undefined;
}

function plainModel({ labId, name, purpose, candidate }: Wanted): void {
  if (!candidate) return;
  const id = `internal/${labId}/${slugOf(name)}-${hash(candidate.seed).toString(36).slice(0, 4)}`;
  const [first] = staffOf(labId);
  inside.set((s) => {
    s.models[id] = {
      id,
      labId,
      codename: name,
      purpose,
      keeper: first ?? { name: 'The product team', title: labEntry(labId)?.name ?? '' },
      manner: '',
      better: '',
      odd: '',
      rough: [],
      candidate,
      at: clock.now(),
      state: 'inside'
    };
  });
}

/* ------------------------------------------------- what people say to it ------------------------------------------ */

const SYSTEM = `The head of an AI company has just put a new model on the calendar, or changed one: its name, what it is for, who gets it, what it costs and on which day it comes out. The company is played in a game; its inside is invented and nobody here is a real person.
fits: which of the models that lie finished or nearly finished inside the company (<free>) should become it, by code name: the one whose purpose and size fit best. "none" when none of them fits or there is none.
says: whoever sells it, whoever looks after it and whoever answers for safety, by name from <staff> where the job fits, otherwise somebody invented from further down. Three people, one or two short spoken sentences each, about THIS plan and with a stake of their own: a customer who was promised something else for that week, a name nobody can tell apart on the phone, a trade in which a wrong answer costs somebody their licence, a price that makes the sister model look silly, a day on which half the team is away. They disagree where people would. One may simply be content. Nobody flatters.
${STAY}`;

const Says = z.object({
  fits: z.string().describe('a code name from <free>, or none'),
  says: z.array(z.object({ name: z.string(), title: z.string(), text: z.string() })).describe('three people')
});

/** Somebody is going through the drawer already, since the form was opened. */
const castDone = async (labId: Id): Promise<void> => {
  for (let i = 0; i < 400 && working.get().by[castKey(labId)] === 'busy'; i++)
    await new Promise((resolve) => setTimeout(resolve, 300));
};

/** Those who have to live with a plan say what they think, and which model it will be. */
export const talkOver = (labId: Id, planId: Id): Promise<void> =>
  once(lineupKey(labId), async () => {
    // What lies in the drawer has to be known first.
    if (working.get().by[castKey(labId)] === 'busy') await castDone(labId);
    else if (needsCast(labId)) await castInside(labId);
    const plan = planById(planId);
    const lab = labEntry(labId);
    if (!plan || !lab || !chairOf(labId)) return;
    const free = freeOf(labId);
    const others = cardsOf(labId).filter(({ id, standing }) => id !== planId && standing !== 'out');
    const app = productOfLab(labId);
    const plans = app?.plans.filter(({ id }) => plan.planIds.includes(id)).map(({ name }) => name) ?? [];
    try {
      const answer = await brain.json({
        task: 'ailabs.inside.wanted',
        lane: 'live',
        system: SYSTEM,
        prompt: [
          `<company>${lab.name}</company>\n<today>${new Date(clock.now()).toDateString()}</today>`,
          `<the_plan>\n${oneLine(plan.name)}, on ${new Date(plan.at).toDateString()}. What it is for: ${oneLine(plan.purpose)}\n${priceTag(plan)}. ${plan.audience === 'preview' ? 'As a preview.' : 'For everybody.'} ${app ? (plans.length ? `In ${app.name} on ${plans.join(', ')}.` : `Not in ${app.name}, only through the API.`) : ''}${plan.openWeights ? ` Open weights, licence: ${LICENSES[plan.license ?? 'own'].name}.` : ''}${plan.stress ? `\nWhat people should talk about, in the head's words: ${quoted(plan.stress)}` : ''}\n</the_plan>`,
          isInternal(planId)
            ? `<behind_it>${describe(internalById(planId)!)}</behind_it>`
            : `<free>\n${free.map(describe).join('\n') || 'nothing at the moment'}\n</free>`,
          others.length &&
            `<also_planned>\n${others.map(({ name, at, purpose }) => `${oneLine(name)}, ${new Date(at).toDateString()}: ${oneLine(purpose)}`).join('\n')}\n</also_planned>`,
          `<out_already>${liveModels()
            .filter((model) => model.labId === labId)
            .slice(0, 10)
            .map((model) => `${oneLine(model.name)} (${priceTag(model)})`)
            .join(', ')}</out_already>`,
          `<staff>\n${staffLines(labId) || 'Not known by name yet: invent them.'}\n</staff>`
        ]
          .filter(Boolean)
          .join('\n\n'),
        schema: Says,
        maxTokens: 900
      });
      const waiting = wanted.get().plans.find((one) => one.id === planId);
      const pick = freeOf(labId).find(
        ({ codename }) => codename.toLowerCase() === answer.fits.trim().toLowerCase()
      );
      if (waiting && pick) bind(waiting, pick);
      for (const one of answer.says.slice(0, 3))
        if (one.text.trim())
          say(labId, colleague(labId, one.name, one.title), oneLine(one.text).slice(0, 420));
      if (!answer.says.length) throw new BrainError('bad_output', 'Nobody said anything.');
    } finally {
      // The plan stands, whatever came of the talk.
      serve(labId);
    }
  });

const describe = (model: InternalModel): string =>
  `${oneLine(model.codename)}: ${oneLine(model.purpose)} Built on ${oneLine(modelById(model.candidate.basedOn)?.name ?? 'an older model')}. ${model.candidate.readyAt > clock.now() + DAY ? `Finished on ${new Date(model.candidate.readyAt).toDateString()}.` : 'Finished.'} Looked after by ${oneLine(model.keeper.name)}, ${oneLine(model.keeper.title)}.`;

export function startWanted(): Unsubscribe[] {
  // One whose task was given up, as when the phone was put away each time, still gets its model.
  for (const { id, candidate } of wanted.get().plans)
    if (candidate && !isScheduled(`ailabs.wanted:${id}`))
      schedule(
        'ailabs.wanted',
        { id },
        { at: Math.max(candidate.readyAt, clock.now() + MINUTE), key: `ailabs.wanted:${id}` }
      );
  return [onTask('ailabs.wanted', ({ id }) => arrive(id))];
}
