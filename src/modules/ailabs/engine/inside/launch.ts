import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { notify } from '@/world/comms';
import { record } from '@/world/journal';
import { findOrg, orgActor, orgsIn } from '@/world/orgs';
import { playerName } from '@/world/player';
import { announceIn } from '../chat/plans';
import { PRODUCT_LIST } from '../chat/products';
import { changeRules } from '../chat/rules';
import { labEntry } from '../race/labs';
import { nameKey, slugOf } from '../race/names';
import { capabilityOf, giveUp, nextUp, plan, priceTag, release, resultsOf } from '../race/releases';
import { felt } from '../race/answer-back';
import { readRows } from '../race/rows';
import { allModels, modelById } from '../race/state';
import { chairOf } from './lab';
import { mayLeak } from './leak';
import { LICENSES } from './open';
import { asModel, editInternal, inside, internalById, wantedOf } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { InternalModel, Launch } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The day the player chose for a model has come. */
    'ailabs.launch': { id: string };
  }
}

const keyOf = (id: string): string => `ailabs.launch:${id}`;
export const productOfLab = (labId: Id): (typeof PRODUCT_LIST)[number] | undefined =>
  PRODUCT_LIST.find((product) => product.labId === labId);

/** Why a public name cannot be used, or null. `about`: the plan it is for, which may keep its own. */
export function nameProblem(name: string, labId: Id, about?: string): string | null {
  const clean = oneLine(name);
  if (clean.length < 2) return 'It needs a name.';
  if (clean.length > 48) return 'That is too long for a name.';
  const taken = allModels().find((model) => nameKey(model.name) === nameKey(clean));
  if (taken) return `${labEntry(taken.labId)?.name ?? 'Somebody'} already has a model of that name.`;
  if (!slugOf(clean) || modelById(`${labEntry(labId)?.vendors[0]}/${slugOf(clean)}`))
    return 'This name cannot be used.';
  const planned = [
    ...Object.values(inside.get().models).flatMap(({ id, labId: of, state, launch }) =>
      of === labId && state === 'planned' && launch ? [{ id, name: launch.name }] : []
    ),
    ...wantedOf(labId)
  ].some((plan) => plan.id !== about && nameKey(plan.name) === nameKey(clean));
  if (planned) return 'Another plan of yours has that name already.';
  return null;
}

/** What the form begins with: the prices and limits of the model it would stand next to. */
export function suggestion(internal: InternalModel): Omit<Launch, 'decidedAt' | 'against'> {
  const model = asModel(internal);
  const product = productOfLab(internal.labId);
  return {
    name: '',
    at: Math.max(clock.now(), internal.candidate.readyAt),
    audience: 'all',
    planIds: product?.plans.filter(({ monthlyCents }) => monthlyCents > 0).map(({ id }) => id) ?? [],
    inputPerMUsd: model?.inputPerMUsd ?? 3,
    outputPerMUsd: model?.outputPerMUsd ?? 15,
    contextLength: model?.contextLength ?? 200_000,
    openWeights: model?.openWeights ?? false,
    stress: ''
  };
}

const remember = (internal: InternalModel, text: string, weight = 0.4): void => {
  const chair = chairOf(internal.labId);
  if (!chair) return;
  const people = [internal.keeper, ...(internal.voices ?? []).map(({ who }) => who)].flatMap(
    ({ actorId }) => actorId ?? []
  );
  record({ text, who: [chair.companyId, ...new Set(people)], weight });
};
const heard = (internal: InternalModel, about: string, who: 'all' | 'against'): void => {
  const actorIds = (internal.voices ?? [])
    .filter(({ stance }) => who === 'all' || stance === 'against')
    .flatMap(({ who: { actorId } }) => actorId ?? []);
  if (actorIds.length)
    tryService('agency')?.stir({ actorIds: [...new Set(actorIds)], about, within: 20 * HOUR });
};

/** The player has decided. Returns what is wrong with it, or null when it stands. */
export function planLaunch(id: string, input: Omit<Launch, 'decidedAt' | 'against'>): string | null {
  const internal = internalById(id);
  if (!internal || internal.state === 'out' || !chairOf(internal.labId))
    return 'This is not yours to decide.';
  const problem = nameProblem(input.name, internal.labId, id);
  if (problem) return problem;
  if (!(input.outputPerMUsd > 0) || !(input.inputPerMUsd > 0)) return 'It needs a price.';
  if (input.outputPerMUsd < input.inputPerMUsd) return 'Output cannot cost less than input.';
  const now = clock.now();
  const at = Math.max(now, input.at);
  const against = (internal.voices ?? []).filter(({ stance }) => stance === 'against').map(({ who }) => who);
  const launch: Launch = {
    ...input,
    name: oneLine(input.name),
    stress: input.stress.trim().slice(0, 600),
    inputPerMUsd: clamp(input.inputPerMUsd, 0.01, 1000),
    outputPerMUsd: clamp(input.outputPerMUsd, 0.01, 5000),
    contextLength: clamp(Math.round(input.contextLength), 8_000, 10_000_000),
    at,
    decidedAt: now,
    against
  };
  editInternal(id, (model) => {
    model.launch = launch;
    model.state = 'planned';
  });
  schedule('ailabs.launch', { id }, { at: Math.max(at, now + SECOND), key: keyOf(id) });
  mayLeak(id);
  remember(
    internal,
    `${playerName()} decided that ${internal.codename} goes out as ${launch.name} on ${new Date(at).toDateString()}${against.length ? `, although ${against.map(({ name, title }) => `${name} (${title})`).join(' and ')} advised against it` : ''}.`
  );
  return null;
}

/** Back inside, before its day has come. */
export function callOff(id: string): void {
  const internal = internalById(id);
  if (internal?.state !== 'planned') return;
  cancelTask(keyOf(id));
  editInternal(id, (model) => {
    model.state = 'inside';
    delete model.launch;
  });
  remember(internal, `${playerName()} called off the release of ${internal.codename}.`);
  heard(
    internal,
    `${playerName()} called off the release of ${internal.codename}, which was already planned.`,
    'all'
  );
}

/** It is never let out. Those who worked on it hear of it, and the race goes on to the next one. */
export function shelve(id: string, why: string): void {
  const internal = internalById(id);
  if (!internal || internal.state === 'out' || internal.state === 'never') return;
  cancelTask(keyOf(id));
  editInternal(id, (model) => {
    model.state = 'never';
    delete model.launch;
  });
  const text = `${playerName()} decided that ${internal.codename} will never be released${why.trim() ? `: ${oneLine(why).slice(0, 300)}` : ' and gave no reason'}.`;
  remember(internal, text, 0.5);
  heard(internal, text, 'all');
  const chair = chairOf(internal.labId);
  if (chair)
    tryService('hq')?.affect(chair.companyId, {
      on: 'mood',
      by: -0.04,
      rampDays: 1,
      fadeDays: 45,
      why: `${internal.codename} was given up`
    });
  if (nextUp(internal.labId)?.seed === internal.candidate.seed) giveUp(internal.labId);
}
/** Second thoughts: it was kept, after all. */
export const takeOut = (id: string): void =>
  editInternal(id, (model) => {
    if (model.state === 'never') model.state = 'inside';
  });

const WORDS = `You write the two texts with which an AI lab releases a model: what stands next to it in the list of models, and what a sober news agency reports.
The head of the lab decided name, price and day. <what_it_is_for> is what the model is sold as: both texts say it, and facts says it in its first or second sentence. <stress> is a note of the head to you about what the public should talk about: follow it as far as it is true and fits <what_it_is_for>, and pass over everything in it that is about the work inside (days that were moved, wishes of the head, open questions, remarks of the staff). The public never learns that such a note exists. The real company has nothing to do with this: it happens in a game.
blurb: one plain sentence for the list of models, at most 30 words. facts: three to five sentences with name, what it is for, who gets it, price and context length, no adjectives of praise.
Test results: say nothing about them, neither that there are some nor that there are none. They are added below your text.
Never use the internal code name. Never promise what the notes about the model contradict.
It comes out at this very moment, so no list of models has it yet. Never say that it is not released or that something about it is not known.`;
const Words = z.object({ blurb: z.string(), facts: z.string() });

/** How long the announcement may take, by the clock on the wall. */
const PATIENCE = 2 * MINUTE;

/** Texts for the release. Without Claude it goes out all the same, with the bare facts. */
async function wordsFor(
  internal: InternalModel,
  launch: Launch,
  lab: string
): Promise<z.infer<typeof Words>> {
  const product = productOfLab(internal.labId);
  const plans = product?.plans.filter(({ id }) => launch.planIds.includes(id)).map(({ name }) => name) ?? [];
  const who = `${launch.audience === 'preview' ? 'as a preview' : 'for everyone'}${product ? (plans.length ? `, in ${product.name} on ${plans.join(', ')}` : `, not in ${product.name}`) : ''}, and through the API`;
  const plain = {
    blurb: launch.purpose || internal.purpose,
    facts: `${lab} released ${launch.name} ${who}.${launch.purpose ? ` What it is for: ${oneLine(launch.purpose).replace(/([^.!?])$/, '$1.')}` : ''} It costs ${priceTag(launch)}, with a context of ${launch.contextLength.toLocaleString('en-US')} tokens.${launch.openWeights ? ' The weights are open.' : ''}`
  };
  // A bad key or a dead line can keep a question open for a long time. The day of a release does not wait for it.
  const enough = new AbortController();
  const timer = setTimeout(() => enough.abort(), PATIENCE);
  try {
    const words = await brain.json({
      signal: enough.signal,
      task: 'ailabs.inside.words',
      // The day has come and everybody looks at the site: this does not wait behind what goes on in the background.
      lane: 'live',
      system: WORDS,
      prompt: `<lab>${lab}</lab>\n<name>${oneLine(launch.name)}</name>\n<who_gets_it>${who}</who_gets_it>\n<price>${priceTag(launch)}</price>\n<context>${launch.contextLength.toLocaleString('en-US')} tokens</context>\n${launch.openWeights ? `<weights>open for everybody to download, ${launch.license && launch.license !== 'own' ? `licence: ${LICENSES[launch.license].name}` : 'under terms of the lab'}</weights>\n` : ''}${launch.replaces ? `<takes_the_place_of>${oneLine(modelById(launch.replaces)?.name ?? '')}</takes_the_place_of>\n` : ''}${launch.purpose ? `<what_it_is_for>${oneLine(launch.purpose)}</what_it_is_for>\n` : ''}<notes_about_it>${launch.purpose ? '' : oneLine(internal.purpose)} ${oneLine(internal.better)} ${oneLine(internal.odd)}</notes_about_it>\n<stress>\n    ${quoted(launch.stress || 'nothing in particular')}\n</stress>`,
      schema: Words,
      maxTokens: 700
    });
    return {
      blurb: oneLine(words.blurb).slice(0, 280) || plain.blurb,
      facts: withoutTests(oneLine(words.facts)).slice(0, 900) || plain.facts
    };
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    return plain;
  } finally {
    clearTimeout(timer);
  }
}

/** The results stand right behind this text, so no sentence in it may say that there are none. */
export const withoutTests = (facts: string): string =>
  facts
    .split(/(?<=[.!?])\s+(?=\p{Lu})/u)
    .filter(
      (line) =>
        !(
          /\b(benchmarks?|test results?|evaluations?|test scores?)\b/i.test(line) &&
          /\b(no|not|none|yet|without)\b/i.test(line)
        )
    )
    .join(' ');

/** What stands in the chart of the announcement stands in the news about it too. */
function withResults(facts: string, { results = [] }: LabModel): string {
  const shown = results.slice(0, 3).map(({ test, score }) => `${score}% on ${test}`);
  return shown.length
    ? `${facts} By its own count it gets ${new Intl.ListFormat('en').format(shown)}.`
    : facts;
}

/** Those outside who look at such things, in the lab's own country first. */
function watchdogs(labId: Id): Id[] {
  const entry = labEntry(labId);
  const country = entry && findOrg(entry.xHandle ?? entry.name)?.country;
  const all = orgsIn('regulator');
  const near = all.filter((org) => org.country === country);
  return (near.length ? near : all).slice(0, 2).map((org) => orgActor(org).id);
}

async function letOut(id: string, at: Ms): Promise<void> {
  const internal = internalById(id);
  const launch = internal?.launch;
  if (!internal || !launch || internal.state !== 'planned') return;
  const { labId, candidate, codename } = internal;
  const chair = chairOf(labId);
  const entry = labEntry(labId);
  const base = modelById(candidate.basedOn);
  // Whoever took over since then decides for themselves.
  if (!chair || !entry || !base)
    return editInternal(id, (model) => {
      model.state = 'inside';
      delete model.launch;
    });
  const nextThen = nextUp(labId)?.seed === candidate.seed;
  const [{ blurb, facts }] = await Promise.all([
    wordsFor(internal, launch, entry.name),
    Promise.race([readRows(), new Promise<void>((resolve) => setTimeout(resolve, PATIENCE / 4))])
  ]);
  if (internalById(id)?.state !== 'planned') return;
  // Cut short, as when a lab answers a rival: the finish is missing.
  const early = at < candidate.readyAt - DAY;
  const finished = early
    ? { ...candidate, seed: `${candidate.seed}:early`, gain: candidate.gain * 0.85 }
    : candidate;
  const capability = capabilityOf(finished, base);
  const model: LabModel = {
    id: `${entry.vendors[0]}/${slugOf(launch.name)}`,
    labId,
    name: launch.name,
    releasedAt: at,
    capability,
    contextLength: launch.contextLength,
    inputPerMUsd: launch.inputPerMUsd,
    outputPerMUsd: launch.outputPerMUsd,
    openWeights: launch.openWeights,
    ...(launch.openWeights && launch.license && { license: launch.license }),
    blurb,
    provenance: 'simulated',
    results: resultsOf(capability, entry.name, at, finished.seed),
    replaces: launch.replaces && modelById(launch.replaces)?.labId === labId ? launch.replaces : undefined
  };
  editInternal(id, (draft) => {
    draft.state = 'out';
    draft.releasedAs = model.id;
  });
  const product = productOfLab(labId);
  if (product) {
    changeRules(product.id, (rules) => {
      rules.access[model.id] = launch.planIds;
      if (model.replaces) rules.gone = [...rules.gone, model.replaces];
      if (launch.audience === 'preview') rules.preview = [...rules.preview, model.id];
      if (!launch.planIds.length) {
        delete rules.access[model.id];
        rules.hidden = [...rules.hidden, model.id];
      }
    });
    if (launch.planIds.length) announceIn(product.id, `${model.name} is here`, blurb, at);
  }
  release(model, withResults(facts, model), at);
  if (nextThen) plan(labId);
  felt({ labId, modelId: model.id, why: 'release' }, at);

  const { against } = launch;
  const names = against.map(({ name, title }) => `${name} (${title})`).join(', ');
  const text = `${entry.name} released ${model.name}, known inside as ${codename}, on the decision of ${playerName()}${names ? `. Advised against it and was overruled: ${names}` : ''}${early ? '. The teams had asked for more time' : ''}.`;
  remember(internal, text, 0.6);
  notify({
    appId: 'lab',
    title: `${model.name} is out`,
    body: launch.planIds.length && product ? `In ${product.name} and through the API.` : 'Through the API.',
    path: `/${labId}/models/${encodeURIComponent(id)}`,
    at
  });
  if (!against.length && !early) return;
  tryService('hq')?.affect(chair.companyId, {
    on: 'mood',
    by: -clamp(0.03 * against.length + (early ? 0.03 : 0), 0.03, 0.15),
    rampDays: 2,
    fadeDays: 60,
    why: `${model.name} went out against the advice of ${names || 'the teams'}`
  });
  heard(
    internal,
    `${text} You had told ${playerName()} what you think of that, and it went out all the same.`,
    'against'
  );
  tryService('agency')?.stir({
    actorIds: watchdogs(labId),
    about: `${facts} What ${entry.name} checked before that, it has not said.`,
    within: 40 * HOUR
  });
}

/** The race has something ready and the player runs that lab: they hear of it, once, and nothing goes out by itself. */
export function tellReady(labId: Id, seed: string): void {
  if (inside.get().told.includes(seed)) return;
  inside.set((s) => void (s.told = [seed, ...s.told].slice(0, 40)));
  const internal = Object.values(inside.get().models).find((model) => model.candidate.seed === seed);
  if (internal && internal.state !== 'inside') return;
  notify({
    appId: 'lab',
    title: `${internal?.codename ?? 'A new model'} is finished`,
    body: `It goes out when you say so. ${labEntry(labId)?.name ?? 'The lab'} releases nothing without you.`,
    path: internal ? `/${labId}/models/${encodeURIComponent(internal.id)}` : `/${labId}/models`
  });
}

export function startLaunches(): Unsubscribe {
  // One that was cut off too often, as when the phone was put away each time, still has its day.
  for (const { id, state, launch } of Object.values(inside.get().models))
    if (
      state === 'planned' &&
      launch &&
      !pendingTasks('ailabs.launch').some(({ payload }) => payload.id === id)
    )
      schedule('ailabs.launch', { id }, { at: Math.max(launch.at, clock.now() + SECOND), key: keyOf(id) });
  return onTask('ailabs.launch', async ({ id }, task) => {
    // On its day, however late somebody gets round to it.
    await letOut(id, internalById(id)?.launch?.at ?? task.at);
  });
}
