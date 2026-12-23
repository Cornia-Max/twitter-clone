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
import { slugOf } from '../race/names';
import { priceTag } from '../race/releases';
import { liveModels, modelById } from '../race/state';
import { castInside, castKey, laterFor, needsCast, once, working } from './cast';
import { chairOf } from './lab';
import { callOff, nameProblem, planLaunch, productOfLab } from './launch';
import { LICENSES } from './open';
import { namesFor, startsOf } from './sizes';
import { colleague, staffLines, staffOf } from './staff';
import { inside, internalById, internalsOf, isInternal, wanted, wantedOf } from './state';
import { lineupKey, say, STAY } from './table';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Candidate } from '../race/pipeline';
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

export { namesFor, startsOf };
export type { Start } from './sizes';

const morning = (at: Ms): Ms => new Date(at).setHours(9, 0, 0, 0);
/** Releases go out in the morning: the first one that is not before this moment. */
const morningFrom = (at: Ms): Ms => (at <= morning(at) ? morning(at) : morning(at + DAY));
/** The day of a plan that waits: the one it was given, or the first on which the lab has something for it. */
const dayOf = ({ at, candidate }: Pick<Wanted, 'at' | 'candidate'>): Ms =>
  candidate && candidate.readyAt > at ? morningFrom(candidate.readyAt) : at;
/** Where a plan stands now: it may have found its model since a page about it was opened. */
export const whereIs = (id: Id): Id => wanted.get().became[id] ?? id;

export function emptyPlan(labId: Id): Plan {
  const start = startsOf(labId).find(({ id }) => id === 'everyday');
  const paid = productOfLab(labId)?.plans.filter(({ monthlyCents }) => monthlyCents > 0) ?? [];
  return {
    name: '',
    at: morning(clock.now() + 21 * DAY),
    purpose: '',
    audience: 'all',
    planIds: paid.map(({ id }) => id),
    inputPerMUsd: start?.inputPerMUsd ?? 3,
    outputPerMUsd: start?.outputPerMUsd ?? 15,
    contextLength: start?.next.contextLength ?? 200_000,
    openWeights: start?.next.openWeights ?? false,
    stress: ''
  };
}

/** The plan as the form knows it, wherever it stands today. */
export function planById(planId: Id): Plan | undefined {
  const id = whereIs(planId);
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
    at: dayOf(one),
    standing: 'idea',
    launch: one,
    ...(one.candidate && one.candidate.readyAt > now && { notBefore: one.candidate.readyAt })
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
export function putOnLineup(labId: Id, input: Plan, planId?: Id): string | null {
  const about = planId && whereIs(planId);
  if (!chairOf(labId)) return 'This is not yours to decide.';
  const plan = tidy(input);
  const problem = planProblem(labId, plan, about);
  if (problem) return problem;
  if (isInternal(about)) return planLaunch(about, plan);
  if (about) {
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

export function takeBack(planId: Id): void {
  const id = whereIs(planId);
  if (isInternal(id)) return callOff(id);
  forgetPlan(id);
}

export function movePlan(planId: Id, at: Ms): string | null {
  const id = whereIs(planId);
  const plan = planById(id);
  const labId = internalById(id)?.labId ?? wanted.get().plans.find((one) => one.id === id)?.labId;
  return plan && labId ? putOnLineup(labId, { ...plan, at }, id) : 'This plan is no longer on the calendar.';
}

/* ------------------------------------------------- a model behind the plan ---------------------------------------- */

/** How far two prices lie apart. From 1 on (more than three times the price) it is another class: a cheap plan is not given the largest model there is. */
const apart = (plan: Pick<Launch, 'outputPerMUsd'>, basedOn: string): number =>
  Math.abs(Math.log(plan.outputPerMUsd / (modelById(basedOn)?.outputPerMUsd ?? plan.outputPerMUsd))) / 1.2;

/** What can still become something. One that another plan is waiting for (not the one with this `id`) is spoken for. */
const freeOf = (labId: Id, id: Id): InternalModel[] => {
  const promised = new Set(
    wantedOf(labId).flatMap((one) => (one.id !== id && one.candidate ? [one.candidate.seed] : []))
  );
  return internalsOf(labId).filter(
    ({ state, candidate }) => state === 'inside' && !promised.has(candidate.seed)
  );
};

/** The model becomes this plan. False: something is in the way, and the plan stays an idea. */
function bind(plan: Wanted, model: InternalModel): boolean {
  const { id: _id, labId: _lab, decidedAt: _at, candidate, ...launch } = plan;
  const now = clock.now();
  // The day the card has shown holds: a plan told to wait until the 12th does not go out on the 2nd after all.
  let at = dayOf(plan);
  // A day the calendar chose itself is never one before the team is done.
  if (at !== launch.at) at = Math.max(at, morningFrom(model.candidate.readyAt));
  if (at < now) at = new Date(at).toDateString() === new Date(now).toDateString() ? now : morningFrom(now);
  forgetPlan(plan.id);
  if (planLaunch(model.id, { ...launch, at })) {
    wanted.set((s) => void s.plans.push(candidate ? { ...plan, candidate } : plan));
    return false;
  }
  wanted.set((s) => {
    s.became[plan.id] = model.id;
    // Somebody may be changing it at this moment.
    const draft = s.drafts[plan.labId];
    if (draft?.about !== plan.id) return;
    draft.about = model.id;
    if (draft.form.at === launch.at) draft.form.at = at;
  });
  return true;
}

/** What a plan was waiting for has gone out under another name, as in worlds from before plans kept what is theirs. */
const lost = ({ seed }: Candidate): boolean =>
  Object.values(inside.get().models).some(
    ({ candidate, state }) => candidate.seed === seed && state !== 'inside'
  );

/** Until when a plan has to wait, and the day on which it finds its model. */
function lookAhead(id: Id): void {
  const plan = wanted.get().plans.find((one) => one.id === id);
  if (!plan) return;
  const others = wantedOf(plan.labId).flatMap(({ candidate, id: other }) =>
    other !== id && candidate ? [candidate.seed] : []
  );
  const far = ({ basedOn }: Candidate): number => apart(plan, basedOn);
  const kept = plan.candidate && !lost(plan.candidate) ? plan.candidate : undefined;
  const found = kept && far(kept) < 1 ? kept : laterFor(plan.labId, others, far);
  const candidate = kept && !(found && far(found) < 1) ? kept : found;
  // Reality has not been looked at yet. The next look at the calendar asks again.
  if (!candidate) return;
  if (candidate !== kept) editPlan(id, (one) => void (one.candidate = candidate));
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
    const best = freeOf(labId, plan.id).sort(
      (a, b) => apart(plan, a.candidate.basedOn) - apart(plan, b.candidate.basedOn)
    )[0];
    // One of another class altogether is no answer to what was asked for.
    if (best && apart(plan, best.candidate.basedOn) < 1 && bind(plan, best)) continue;
    if (!isScheduled(`ailabs.wanted:${plan.id}`)) lookAhead(plan.id);
  }
}

/** Its model is there. Claude finds out what it is like; without Claude it goes by its name alone. */
async function arrive(id: Id): Promise<void | { retryIn: Ms }> {
  const plan = wanted.get().plans.find((one) => one.id === id);
  if (!plan?.candidate || !chairOf(plan.labId)) return undefined;
  if (lost(plan.candidate)) return lookAhead(id);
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
  const day = internalById(model.id)?.launch?.at ?? plan.at;
  const late = day > plan.at + DAY;
  if (day > clock.now() + DAY)
    notify({
      appId: 'lab',
      title: `${plan.name} has its model`,
      body: `${model.keeper.name} looks after it. It goes out on ${new Date(day).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}${late ? ', the first day on which it can' : ''}.`,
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
From the moment it is chosen the model in fits carries the name of the plan: whoever looks after it speaks of it as their own under that name, and never as of another model beside it. It is no longer free.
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
export function talkOver(labId: Id, id: Id): Promise<void> {
  wanted.set((s) => {
    if (!s.unsaid.some((one) => one.id === id)) s.unsaid.push({ labId, id });
  });
  return speakUp(labId);
}
export const unsaidOf = (labId: Id, all = wanted.get().unsaid): Id[] =>
  all.flatMap((one) => (one.labId === labId ? [one.id] : []));

/** One plan after the other: what is put in while they still talk about the last one gets its turn too. */
export async function speakUp(labId: Id): Promise<void> {
  for (;;) {
    const [next] = unsaidOf(labId);
    if (!next || working.get().by[lineupKey(labId)] === 'busy') return;
    await once(lineupKey(labId), async () => {
      await talkAbout(labId, next);
      wanted.set((s) => void (s.unsaid = s.unsaid.filter(({ id }) => id !== next)));
    });
    // It did not work out. It stays on the list, and the page offers to try again.
    if (working.get().by[lineupKey(labId)]) return;
  }
}

async function talkAbout(labId: Id, id: Id): Promise<void> {
  // What lies in the drawer has to be known first.
  if (working.get().by[castKey(labId)] === 'busy') await castDone(labId);
  else if (needsCast(labId)) await castInside(labId);
  const planId = whereIs(id);
  const plan = planById(planId);
  const lab = labEntry(labId);
  if (!plan || !lab || !chairOf(labId)) return;
  const free = freeOf(labId, planId).filter(({ candidate }) => apart(plan, candidate.basedOn) < 1);
  // They speak of the day that stands on the card. With nothing free that is not the one the head asked for.
  if (!isInternal(planId) && !free.length) lookAhead(planId);
  const waits = wantedOf(labId).find((one) => one.id === planId);
  const day = waits ? dayOf(waits) : plan.at;
  const late =
    waits?.candidate && day !== plan.at
      ? ` The head asked for ${new Date(plan.at).toDateString()}, but research has nothing free for it before ${new Date(waits.candidate.readyAt).toDateString()}.`
      : '';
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
        `<the_plan>\n${oneLine(plan.name)}, on ${new Date(day).toDateString()}.${late} What it is for: ${oneLine(plan.purpose)}\n${priceTag(plan)}. ${plan.audience === 'preview' ? 'As a preview.' : 'For everybody.'} ${app ? (plans.length ? `In ${app.name} on ${plans.join(', ')}.` : `Not in ${app.name}, only through the API.`) : ''}${plan.openWeights ? ` Open weights, licence: ${LICENSES[plan.license ?? 'own'].name}.` : ''}${plan.stress ? `\nWhat people should talk about, in the head's words: ${quoted(plan.stress)}` : ''}\n</the_plan>`,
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
    const pick = free.find(({ codename }) => codename.toLowerCase() === answer.fits.trim().toLowerCase());
    if (waiting && pick && !internalById(pick.id)?.launch) bind(waiting, pick);
    for (const one of answer.says.slice(0, 3))
      if (one.text.trim()) say(labId, colleague(labId, one.name, one.title), oneLine(one.text).slice(0, 420));
    if (!answer.says.length) throw new BrainError('bad_output', 'Nobody said anything.');
  } finally {
    // The plan stands, whatever came of the talk.
    serve(labId);
  }
}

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
