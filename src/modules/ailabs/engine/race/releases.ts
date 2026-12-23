import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { skipping } from '@/kernel/time';
import { worldBrief } from '@/world/brief';
import { actors } from '@/world/actors';
import { publishHeadline } from '@/world/headlines';
import { record, recall } from '@/world/journal';
import { findOrg, orgActor, ORGS } from '@/world/orgs';
import { chairOf } from '../inside/lab';
import { tellReady } from '../inside/launch';
import { indexOf, scoreOn, shifted } from './capability';
import { launchChart } from './chart';
import { labEntry, LABS } from './labs';
import { nameKey, slugOf } from './names';
import { frontierPace, FURTHEST, lineUp, nextCandidate } from './pipeline';
import { dollars } from './price';
import { readRows } from './rows';
import { allModels, inWords, liveModels, modelById, race } from './state';
import type { Actor } from '@/contracts/actors';
import type { Capability, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LabModel, TestResult } from '@/contracts/race';
import type { Headline } from '@/world/headlines';
import type { LabEntry } from './labs';
import type { Candidate } from './pipeline';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A lab has a model ready and decides what to do with it. */
    'ailabs.ready': Candidate;
  }
}

const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
const keyOf = (labId: Id): string => `ailabs.ready:${labId}`;

/** The skills of the finished model. Its flavour is as much a matter of chance as its strength. */
export function capabilityOf(candidate: Candidate, base: LabModel): Capability {
  const dice = rng(`${candidate.seed}:skills`);
  const bent = (): number => dice.gauss(0, 1.3);
  const capability = shifted(base.capability, candidate.gain, {
    coding: bent(),
    math: bent(),
    writing: bent(),
    chat: bent(),
    multilingual: bent()
  });
  return { ...capability, safety: clamp(Math.round(base.capability.safety + dice.gauss(1, 3)), 5, 98) };
}

const SHOWN = ['gpqa-diamond', 'swe-bench-verified', 'arc-agi-2', 'frontiermath-tiers-1-3-v2-private', 'hle'];
/** What a model of this strength gets on the well-known public tests. Whoever measures gets slightly different numbers. */
export function resultsOf(capability: Capability, by: string, at: Ms, seed: string, bias = 0): TestResult[] {
  const dice = rng(`${seed}:${by}`);
  const { curves } = race.get();
  return SHOWN.flatMap((id) => {
    const curve = curves.find((entry) => entry.id === id);
    if (!curve) return [];
    const index = indexOf(capability) + bias + dice.gauss(0, 1.1);
    return [{ test: curve.name, score: scoreOn(curve, index), by, at }];
  });
}

export const priceTag = ({
  inputPerMUsd,
  outputPerMUsd
}: Pick<LabModel, 'inputPerMUsd' | 'outputPerMUsd'>): string =>
  `${dollars(inputPerMUsd)}/${dollars(outputPerMUsd)} per million input/output tokens`;

const described = (model: LabModel): string =>
  `${model.id} · ${oneLine(model.name)} · ${day(model.releasedAt)} · ${priceTag(model)} · ${model.contextLength.toLocaleString('en-US')} context${model.openWeights ? ' · open weights' : ''}${model.unmeasured ? '' : ` · number ${placeOf(model.capability)}`}`;

/** Where it would stand among everything one can use today, 1 is the best. */
const placeOf = (capability: Capability): number =>
  1 + liveModels().filter((other) => indexOf(other.capability) > indexOf(capability)).length;
const howMuch = (gain: number): string =>
  gain < 0.3
    ? 'no better than'
    : gain < 1.5
      ? 'hardly noticeably better than'
      : gain < 4
        ? 'a clear step better than'
        : gain < 7
          ? 'a big step better than'
          : 'a class of its own next to';

const SYSTEM = `You are the leadership of an AI lab. Training of a new model is finished, its results are on the table, and you decide what happens with it.
You are this company with its real habits: how it names things, how often and how loudly it ships, what it charges, whether it gives weights away, whom it competes with. <known> is what is really on your site and in your posts these days and what you did in this world; <own_memory> is what only you remember. Decide what is good for the company now, looking at its line-up, its rivals and what is going on. The model has cost you months and a great deal of money, and in a drawer it earns nothing and gets older every week; outsiders test a model after it is out, never before. So neither a missing outside evaluation nor test settings nobody has published nor a price that is still open is a reason to wait: the price is settled in this answer. A model that is only a little better than its predecessor is an ordinary point release, as most releases are. What stays in the drawer is what would embarrass you, or what your own cheaper models already do. Shipping quietly, shipping cheap, waiting a few days because a rival owns the news, replacing an older model or adding a new size are all possible.
<result> tells you where the new model stands when you compare it yourselves with everything on the market; the world outside only ever sees the test results. Do not overstate what the numbers do not show.
name follows the company's own scheme and is the next logical one in it, never a name that already exists. Never use a real model name that is not in the supplied lists.
replaces is the id of the older model of your own that disappears from the menus because of it, or null.
Prices are US dollars per million tokens, in line with your own prices unless you have a reason.
blurb is one plain sentence for the model list, at most 30 words. facts is what a sober news agency would report about the launch, two to four sentences: what it is good for, who gets it where and from when, name, price, context length, and how far it gets by its own count on one or two of the tests. No adjectives of praise, and nothing about what is missing or unproven: that is for others to say.
When you hold it back, days is how long until you look again (3 to 45) and the other fields describe what you would have shipped.`;

const schema = (ids: [string, ...string[]]) =>
  z.object({
    thinking: z
      .string()
      .describe(
        'who among you wanted what, and what settled it today: one or two sentences, for your own files'
      ),
    decision: z.enum(['ship', 'hold']),
    days: z.number(),
    name: z.string(),
    replaces: z.enum(ids).nullable(),
    inputPerMUsd: z.number(),
    outputPerMUsd: z.number(),
    contextLength: z.number(),
    openWeights: z.boolean(),
    billionParameters: z.number().nullable().describe('only when you publish the number'),
    blurb: z.string(),
    facts: z.string()
  });

/** How much the world cares: who it is, how far it moves the front, whether it moves the lab's own. */
export function importanceOf(model: LabModel, others: LabModel[]): number {
  const entry = labEntry(model.labId);
  const strength = indexOf(model.capability);
  const strongest = (list: LabModel[]): number =>
    Math.max(90, ...list.map((other) => indexOf(other.capability)));
  const ahead = strength - strongest(others.filter((other) => other.id !== model.id));
  const step =
    strength - strongest(others.filter((other) => other.labId === model.labId && other.id !== model.id));
  const front = clamp(0.62 + ahead * 0.045, 0.2, 1);
  return (
    Math.round(clamp((entry?.fame ?? 0.2) * front + clamp(step * 0.02, -0.08, 0.1), 0.04, 0.95) * 100) / 100
  );
}

/** The lab as an actor of the world. */
export function orgOfLab(labId: Id): Actor | undefined {
  const entry = labEntry(labId);
  const org = entry && findOrg(entry.xHandle ?? entry.name);
  return org && orgActor(org);
}

/** Those who test models and those who like to play with them hear of a new one. What they do about it is up to them. */
function invite(model: LabModel, entry: LabEntry | undefined, facts: string, importance: number): void {
  if (!entry) return;
  const known = rng(`${model.id}:testers`);
  const testers = ORGS.filter(
    ({ sector, domain }) =>
      sector === 'evaluator' && (domain === 'artificialanalysis.ai' || known.next() < entry.fame * 0.5)
  );
  const agency = tryService('agency');
  agency?.stir({
    actorIds: testers.map((org) => orgActor(org).id),
    about: `${entry.name} released ${model.name}, and nobody independent has tested it yet. ${facts}`,
    within: 20 * HOUR
  });
  // The curious open it on the day, more of them the more there is to it.
  const curious = Object.values(actors.get().byId)
    .filter(({ kind, traits }) => kind === 'persona' && traits.techSavvy > 0.5)
    .map(({ id, traits }) => ({ id, rank: known.next() * traits.techSavvy }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, Math.round(entry.fame * (1 + importance * 5)));
  agency?.stir({
    actorIds: curious.map(({ id }) => id),
    // They sit in front of it. What a price list says about it is not what is on their mind.
    about: `You have an hour to yourself and ${model.name}, the new AI model by ${entry.name}, open in front of you, with nothing typed yet. ${model.blurb}`,
    within: 30 * HOUR
  });
}

/** Puts a model of this world on the market and lets everybody know. `size`: how much the world cares at least. */
export function bringOut(model: LabModel, facts: string, at: Ms = clock.now(), size = 0): Headline {
  const entry = labEntry(model.labId);
  const before = model.replaces ? modelById(model.replaces) : undefined;
  race.set((s) => {
    s.sims = [...s.sims.filter((other) => other.id !== model.id), model];
    if (before) s.changes = { ...s.changes, [before.id]: { ...s.changes[before.id], retiredAt: at, at } };
  });
  const importance = Math.max(size, importanceOf(model, liveModels()));
  bus.emit('race.release', model);
  const org = orgOfLab(model.labId);
  const chart = launchChart(model);
  const headline = publishHeadline({
    title: `${entry?.name ?? 'A lab'} releases ${model.name}`,
    facts,
    kind: 'model_release',
    about: 'rival',
    actorId: org?.id,
    importance,
    media: chart && [chart],
    at,
    tags: ['ai', 'model', model.labId]
  });
  invite(model, entry, facts, importance);
  return headline;
}
export function release(model: LabModel, facts: string, at?: Ms): LabModel {
  bringOut(model, facts, at);
  return model;
}

const round = (usd: number): number =>
  usd >= 1 ? Math.round(usd * 100) / 100 : Math.round(usd * 1000) / 1000;

/** After a jump in time everybody looks at what came out meanwhile, so that is settled before the small talk. */
const laneAt = (at: Ms): 'react' | 'ambient' => (skipping() || clock.now() - at > HOUR ? 'react' : 'ambient');

/** While weeks pass within a minute, only so many labs can be heard. The others decide right after it. */
const MOST_IN_SKIP = 6;
let inSkip = 0;

/** Asks the lab. Null when nobody could be asked. */
export async function decide(
  candidate: Candidate,
  at: Ms,
  asked = false
): Promise<{ shipped: LabModel } | { held: Ms } | null> {
  const entry = labEntry(candidate.labId);
  const base = modelById(candidate.basedOn);
  if (!entry || !base) return { held: 0 };
  const own = liveModels().filter((model) => model.labId === entry.id);
  const capability = capabilityOf(candidate, base);
  const rivals = liveModels()
    .filter((model) => model.labId !== entry.id && (labEntry(model.labId)?.fame ?? 0) > 0.5)
    .slice(0, 14);
  const claims = resultsOf(capability, entry.name, at, candidate.seed);
  const org = orgOfLab(entry.id);
  const [known, remembered] = [
    org && (await tryService('agency')?.dossier(org.id)),
    org ? recall({ actorId: org.id, limit: 8, at }) : []
  ];
  const answer = await brain.json({
    task: 'ailabs.release',
    lane: laneAt(at),
    effort: 'medium',
    system: SYSTEM,
    prompt: [
      `<company>${entry.name}</company>`,
      `<today>${new Date(at).toUTCString()}</today>`,
      known && `<known>\n${known}\n</known>`,
      remembered.length && `<own_memory>\n${remembered.join('\n')}\n</own_memory>`,
      `<line_up>\n${own.slice(0, 14).map(described).join('\n')}\n</line_up>`,
      `<rivals>\n${rivals.map(described).join('\n')}\n</rivals>`,
      `<result>\nA finished model of yours without a name, built on ${base.name}. It is in none of the lists above, and nobody outside has seen it. It is ${howMuch(candidate.gain)} ${base.name} and would be number ${placeOf(capability)} of all models today, ${base.name} is number ${placeOf(base.capability)}.\nSkills: ${inWords(capability)}. ${base.name}: ${inWords(base.capability)}.${claims.length ? `\nInternal tests: ${claims.map(({ test, score }) => `${test} ${score}%`).join(', ')}.` : ''}\n</result>`,
      `<going_on>\n${worldBrief({ news: 8 })}\n</going_on>`,
      asked ? 'You have decided to ship it. Work out how.' : 'What do you do with it?'
    ]
      .filter(Boolean)
      .join('\n\n'),
    schema: schema(own.map((model) => model.id) as [string, ...string[]]),
    maxTokens: 3000
  });
  // Only the lab itself knows why. It comes back to its people, and now and then somebody talks.
  const remember = (what: string): void =>
    void (
      org &&
      record({ text: `${what} ${oneLine(answer.thinking)}`, who: [org.id], weight: 0.35, at, mine: false })
    );
  if (answer.decision === 'hold' && !asked) {
    remember(`${entry.name} has kept back a finished model it would have called ${oneLine(answer.name)}.`);
    return { held: clamp(answer.days, 3, 45) * DAY };
  }

  const name = oneLine(answer.name).slice(0, 48);
  const taken = allModels().some((model) => nameKey(model.name) === nameKey(name));
  const id = `${entry.vendors[0]}/${slugOf(name)}`;
  if (!name || taken || modelById(id)) return { held: 3 * DAY };
  const input = round(clamp(answer.inputPerMUsd, 0.01, 150));
  const shipped: LabModel = {
    id,
    labId: entry.id,
    name,
    releasedAt: at,
    capability,
    contextLength: clamp(Math.round(answer.contextLength), 8_000, 10_000_000),
    inputPerMUsd: input,
    outputPerMUsd: round(clamp(answer.outputPerMUsd, input, 900)),
    openWeights: answer.openWeights,
    params: answer.billionParameters ? clamp(answer.billionParameters, 0.1, 20_000) * 1e9 : undefined,
    blurb: oneLine(answer.blurb).slice(0, 280),
    provenance: 'simulated',
    results: claims,
    replaces: own.some((model) => model.id === answer.replaces) ? (answer.replaces ?? undefined) : undefined
  };
  remember(`Why ${entry.name} released ${name} that day:`);
  await readRows();
  return { shipped: release(shipped, oneLine(answer.facts), at) };
}

/** Every lab has exactly one next model in training. */
export function plan(labId: Id): void {
  const { startedAt, attempts } = race.get();
  if (!startedAt) return;
  const now = clock.now();
  const models = allModels();
  const attempt = attempts[labId] ?? 0;
  const candidate = nextCandidate(labId, models, {
    from: attempt ? now : startedAt,
    pace: frontierPace(models, now),
    attempt
  });
  if (candidate) schedule('ailabs.ready', candidate, { at: candidate.readyAt, key: keyOf(labId) });
}

/** Plans for labs that have no plan yet, and again for those whose real line-up has moved on. */
export function planAll(): void {
  if (!race.get().startedAt) return;
  const waiting = new Map(pendingTasks('ailabs.ready').map(({ payload }) => [payload.labId, payload]));
  for (const { id } of LABS) {
    const own = liveModels().filter((model) => model.labId === id);
    if (!own.length) continue;
    const planned = waiting.get(id);
    // The seed names the newest model it was planned on. What stands on a line that was given up is planned anew.
    const newest = own.reduce((a, b) => (b.releasedAt > a.releasedAt ? b : a));
    const stands =
      planned &&
      planned.seed.startsWith(`${id}:${newest.id}:`) &&
      planned.gain <= FURTHEST &&
      lineUp(own).some((model) => model.id === planned.basedOn);
    if (stands) continue;
    // A candidate that is being decided right now is not among the waiting ones; it plans the next one itself.
    if (!planned && deciding.has(id)) continue;
    plan(id);
  }
}

const deciding = new Set<Id>();
export const nextUp = (labId: Id): Candidate | undefined =>
  pendingTasks('ailabs.ready').find(({ payload }) => payload.labId === labId)?.payload;

/** This one never goes out; the lab turns to the next. */
export const giveUp = (labId: Id): void => later(labId);

const later = (labId: Id): void => {
  race.set((s) => {
    s.attempts = { ...s.attempts, [labId]: (s.attempts[labId] ?? 0) + 1 };
  });
  plan(labId);
};

export function startReleases(): Unsubscribe {
  const forget = bus.on('world.skipping', () => void (inSkip = 0));
  const stop = onTask('ailabs.ready', async (candidate, task) => {
    if (chairOf(candidate.labId)) {
      tellReady(candidate.labId, candidate.seed);
      return { retryIn: 7 * DAY };
    }
    // However long nobody could be asked: the model is finished, and it does not go away by waiting.
    if (!brainAvailable(laneAt(task.at)) || (skipping() && inSkip >= MOST_IN_SKIP))
      return { retryIn: 5 * HOUR };
    if (skipping()) inSkip += 1;
    deciding.add(candidate.labId);
    try {
      const outcome = await decide(candidate, task.at);
      if (outcome && 'held' in outcome && outcome.held > 0) return { retryIn: outcome.held };
      if (outcome && 'held' in outcome) later(candidate.labId);
      else plan(candidate.labId);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      // The same question would get the same answer.
      if (/^(refused|bad_output)$/.test(error.problem)) return later(candidate.labId);
      return { retryIn: 5 * HOUR };
    } finally {
      deciding.delete(candidate.labId);
    }
  });
  return () => {
    forget();
    stop();
  };
}
