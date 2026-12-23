import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { publishHeadline } from '@/world/headlines';
import { playerName } from '@/world/player';
import { productOf } from '../chat/rules';
import { labEntry } from '../race/labs';
import { priceTag } from '../race/releases';
import { liveModels, modelById } from '../race/state';
import { once, working } from './cast';
import { carryOutAll } from './change';
import { chairOf } from './lab';
import { planLaunch, productOfLab, suggestion } from './launch';
import { LICENSES } from './open';
import { colleague, staffLines } from './staff';
import { inside, internalById, internalsOf, wantedOf } from './state';
import { lineupKey, say, STAY, table, talkOf } from './table';
import { emptyPlan, putOnLineup, serve, speakUp, startsOf, takeBack } from './wanted';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { OpenLicense } from '@/contracts/race';
import type { InternalModel, Launch, Wanted } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody who knows the plan talks to a reporter. */
    'ailabs.leak': { id: string; day: Ms };
  }
}

export { lineupKey, table, talkOf } from './table';
export type { LineupTalk } from './table';

const SYSTEM = `The head of an AI company sits down with the people who sell, look after and answer for its models and plans what comes out when. The company is played in a game; its inside is invented and nobody here is a real person. You write down what the head decides and let two or three of the people say what they think of it.
plans: one entry for every model the head gives or changes a date, name, price or audience for. codename: which one, exactly as in <models>. name: the public name the head said; if none was said, one that fits the names of this company's models and is not taken. date: YYYY-MM-DD, counted from <today>, never in the past. plans_in_app: which plans of the app get it, by id; empty means only through the API. price_in and price_out: dollars for a million tokens; what the head said, otherwise what is there. replaces: the public model that goes, by its exact name, only if the head said so. preview: true for a small first circle. open_weights: yes when the head wants the weights given away, no when the head takes that back, otherwise not said; licence: the one the head named. stress: what the head wants the public to talk about, copied word for word out of <the_head_says>; empty when nothing was said about that, which is the rule. Never a day, a price, a licence, a test result somebody wishes for, a doubt or a remark of yours or of the staff: the announcement is written from it. What the head did not mention stays as it is in <models>.
call_off: code names whose release the head takes back.
says: two or three people from <staff> (or somebody from further down, invented), each with their own stake: whoever sells it, whoever looks after the model, safety, support, legal. They speak about THIS plan, short, one or two sentences, concretely: two releases too close, a name nobody can tell apart, a customer who was promised something else, a model people love that goes. They disagree with each other where people would. One may simply be content. Nobody flatters. What the head has decided is done as you write it down: people object to it, warn, or say what it costs them, but nobody says that it is not decided, that somebody else decides it, or that they will not carry it out. If the head only asked something, they answer it and plans stays empty. If something the head asked for finds no place in plans, new_models or new_prices, one of them says so. ${STAY}
new_models: a model the head wants that is none of those in <models>: its name, in one sentence what it is for, the day, dollars for a million tokens (what the head said, otherwise those of the size it comes closest to in <sizes>), a preview or not, open_weights, licence and stress as above. Only when the head really asks for a new one; what is in <models> under its name or code name is changed in plans.
new_prices: a model in <out_already> whose price the head changes: its name exactly as it stands there, dollars for a million tokens, 0 for what the head left as it is. It holds from this moment on. For a price from a later day on this stays empty, and one of them says that prices here change on the day the head says it.`;

const licences = Object.keys(LICENSES) as OpenLicense[];
const given = {
  open_weights: z.enum(['yes', 'no', 'not said']),
  licence: z.enum(['not said', ...licences])
};
const Planned = z.object({
  plans: z.array(
    z.object({
      codename: z.string(),
      name: z.string(),
      date: z.string(),
      preview: z.boolean(),
      plans_in_app: z.array(z.string()),
      price_in: z.number(),
      price_out: z.number(),
      replaces: z.string(),
      ...given,
      stress: z.string()
    })
  ),
  call_off: z.array(z.string()),
  new_models: z.array(
    z.object({
      name: z.string(),
      purpose: z.string().describe('one sentence'),
      date: z.string(),
      preview: z.boolean(),
      price_in: z.number(),
      price_out: z.number(),
      ...given,
      stress: z.string()
    })
  ),
  new_prices: z.array(z.object({ model: z.string(), price_in: z.number(), price_out: z.number() })),
  says: z.array(z.object({ name: z.string(), title: z.string(), text: z.string() }))
});

const day = (at: Ms): string => new Date(at).toLocaleDateString('en-CA');
/** Releases happen in the morning where the lab is awake, not at midnight. */
const morning = (date: string, now: Ms): Ms | null => {
  const at = Date.parse(`${date.slice(0, 10)}T09:00:00`);
  return Number.isFinite(at) ? Math.max(at, now) : null;
};

/** Only what the head really said goes into an announcement, never a remark somebody else made about the plan. */
export function theirWords(stress: string, said: string): string {
  const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const known = new Set(words(said));
  const list = words(stress);
  // What a test will say is known when it has been run.
  if (/\d\s*(%|percent)|\b(scores?|benchmarks?)\b/i.test(stress)) return '';
  return list.length && list.filter((word) => known.has(word)).length >= list.length * 0.75
    ? stress.trim()
    : '';
}

type Given = { open_weights?: 'yes' | 'no' | 'not said'; licence?: OpenLicense | 'not said' };
/** Whether the weights are given away, and on what terms, as far as the head said something about it. */
const opened = (
  { open_weights: open, licence }: Given,
  before: Pick<Launch, 'openWeights' | 'license'>
): Pick<Launch, 'openWeights' | 'license'> => {
  const openWeights = open === 'yes' || (open !== 'no' && before.openWeights);
  const license = licence && licence !== 'not said' ? licence : (before.license ?? 'own');
  return { openWeights, license: openWeights ? license : undefined };
};

const describe = (model: InternalModel): string => {
  const { launch } = model;
  const start = launch ?? suggestion(model);
  return `${model.codename}: ${oneLine(launch?.purpose || model.purpose)} ${model.candidate.readyAt > clock.now() + DAY ? `Finished on ${day(model.candidate.readyAt)}.` : 'Finished.'} ${launch ? `Planned as ${launch.name} on ${day(launch.at)}, ` : 'No date. '}${priceTag(start)},${start.openWeights ? ' open weights,' : ''} plans in the app: ${start.planIds.join(', ') || 'none'}. Looked after by ${model.keeper.name}, ${model.keeper.title}.`;
};

/** The plan in the head's own words. Several models at once, with what the people at the table say to it. */
export async function sayLineup(labId: Id, words: string): Promise<void> {
  await once(lineupKey(labId), () => decideTogether(labId, words));
  // Whatever was put on the calendar while they talked gets its turn now.
  if (!working.get().by[lineupKey(labId)]) await speakUp(labId);
}

async function decideTogether(labId: Id, words: string): Promise<void> {
  const text = words.trim().slice(0, 2000);
  const chair = chairOf(labId);
  const lab = labEntry(labId);
  if (!text || !chair || !lab) return;
  const now = clock.now();
  const models = internalsOf(labId);
  const app = productOfLab(labId);
  const mine = liveModels().filter((model) => model.labId === labId);
  // Asked again because no answer came: it stands there already.
  const last = talkOf(labId, table.get().said).at(-1);
  if (last?.who || last?.text !== text) say(labId, null, text);
  const answer = await brain.json({
    task: 'ailabs.inside.lineup',
    lane: 'live',
    system: SYSTEM,
    prompt: [
      `<company>${lab.name}</company>\n<today>${day(now)}, ${new Date(now).toLocaleDateString('en-US', { weekday: 'long' })}</today>`,
      `<models>\n${[...models.map(describe), ...wantedOf(labId).map((plan) => `${oneLine(plan.name)}: ${oneLine(plan.purpose)} Only planned, for ${day(plan.at)}, ${priceTag(plan)}, plans in the app: ${plan.planIds.join(', ') || 'none'}. Nothing is behind it yet.`)].join('\n')}\n</models>`,
      `<out_already>${mine.map((model) => `${oneLine(model.name)} (${priceTag(model)})`).join(', ')}</out_already>`,
      `<sizes>${startsOf(labId)
        .filter(({ word }) => !word)
        .map((one) => `${one.label}: ${one.inputPerMUsd} in, ${one.outputPerMUsd} out`)
        .join('; ')}</sizes>`,
      app &&
        `<plans_of_the_app>${productOf(app.id)
          .plans.map(({ id, name }) => `${id} (${name})`)
          .join(', ')}</plans_of_the_app>`,
      `<staff>\n${staffLines(labId) || 'Not known by name yet: invent them.'}\n</staff>`,
      `<said_before>\n${talkOf(labId, table.get().said)
        .slice(-7, -1)
        .map((one) => `${one.who?.name ?? 'Head'}: ${oneLine(one.text)}`)
        .join('\n')}\n</said_before>`,
      `<the_head_says>\n    ${quoted(text)}\n</the_head_says>`
    ]
      .filter(Boolean)
      .join('\n\n'),
    schema: Planned,
    maxTokens: 1900
  });
  const named = (codename: string): InternalModel | undefined =>
    models.find((one) => one.codename.toLowerCase() === codename.trim().toLowerCase());
  const waiting = (name: string): Wanted | undefined =>
    wantedOf(labId).find((one) => one.name.toLowerCase() === name.trim().toLowerCase());
  for (const codename of answer.call_off) {
    const model = named(codename) ?? waiting(codename);
    if (model) takeBack(model.id);
  }
  const troubles: string[] = [];
  const known = new Set(app?.plans.map(({ id }) => id) ?? []);
  const inApp = (ids: string[]): string[] => ids.filter((id) => known.has(id as never));
  for (const one of (answer.new_models ?? []).slice(0, 4)) {
    const at = morning(one.date, now);
    if (!at || !one.name.trim()) continue;
    const usual = emptyPlan(labId);
    const problem = putOnLineup(labId, {
      ...usual,
      name: one.name,
      purpose: one.purpose,
      at,
      audience: one.preview ? 'preview' : 'all',
      inputPerMUsd: one.price_in > 0 ? one.price_in : usual.inputPerMUsd,
      outputPerMUsd: one.price_out > 0 ? one.price_out : usual.outputPerMUsd,
      ...opened(one, usual),
      stress: theirWords(one.stress, text)
    });
    if (problem) troubles.push(`${one.name}: ${problem}`);
  }
  for (const one of answer.plans) {
    const model = named(one.codename);
    const at = morning(one.date, now);
    const idea = model ? undefined : waiting(one.codename);
    if (idea && at) {
      const { id, labId: _lab, decidedAt: _at, candidate: _candidate, ...plan } = idea;
      const wrong = putOnLineup(
        labId,
        {
          ...plan,
          at,
          name: one.name || plan.name,
          audience: one.preview ? 'preview' : 'all',
          planIds: inApp(one.plans_in_app),
          inputPerMUsd: one.price_in > 0 ? one.price_in : plan.inputPerMUsd,
          outputPerMUsd: one.price_out > 0 ? one.price_out : plan.outputPerMUsd,
          ...opened(one, plan),
          stress: theirWords(one.stress, text) || plan.stress
        },
        id
      );
      if (wrong) troubles.push(`${plan.name}: ${wrong}`);
      continue;
    }
    if (!model || !at) continue;
    const start = model.launch ?? suggestion(model);
    const goes =
      one.replaces.trim() &&
      mine.find(({ name }) => name.toLowerCase() === one.replaces.trim().toLowerCase());
    const problem = planLaunch(model.id, {
      ...start,
      name: one.name,
      at,
      audience: one.preview ? 'preview' : 'all',
      planIds: inApp(one.plans_in_app),
      inputPerMUsd: one.price_in > 0 ? one.price_in : start.inputPerMUsd,
      outputPerMUsd: one.price_out > 0 ? one.price_out : start.outputPerMUsd,
      replaces: goes ? goes.id : start.replaces,
      ...opened(one, start),
      stress: theirWords(one.stress, text) || start.stress
    });
    if (problem) troubles.push(`${model.codename}: ${problem}`);
    else mayLeak(model.id);
  }
  for (const one of answer.says.slice(0, 3))
    if (one.text.trim()) say(labId, colleague(labId, one.name, one.title), oneLine(one.text).slice(0, 420));
  const cheaper = (answer.new_prices ?? []).slice(0, 4).flatMap(({ model, price_in, price_out }) => {
    // Without the price behind it, in case it was written down as it stands in the list.
    const name = model
      .replace(/\s*\(\$.*$/, '')
      .trim()
      .toLowerCase();
    const one = mine.find((other) => other.name.toLowerCase() === name);
    return one
      ? [
          {
            kind: 'model_price' as const,
            modelId: one.id,
            inputPerMUsd: price_in > 0 ? price_in : one.inputPerMUsd,
            outputPerMUsd: price_out > 0 ? price_out : one.outputPerMUsd
          }
        ]
      : [];
  });
  // What is done stands there in plain words, after what people think of it.
  const done = cheaper.length ? carryOutAll(labId, cheaper) : [];
  if (done.length) say(labId, { name: 'Price desk', title: 'keeps the price list' }, done.join(' '));
  if (troubles.length) say(labId, { name: 'Release desk', title: 'keeps the calendar' }, troubles.join(' '));
  serve(labId);
  if (
    !answer.plans.length &&
    !answer.call_off.length &&
    !answer.new_models?.length &&
    !done.length &&
    !answer.says.length
  )
    throw new BrainError('bad_output', 'Nobody at the table said anything.');
}

/** Another day for something that is planned, as when one moves it with a finger. */
export function moveLaunch(id: string, at: Ms): string | null {
  const launch = internalById(id)?.launch;
  if (!launch) return 'It has no date yet.';
  const { decidedAt: _decided, against: _against, ...rest } = launch;
  const problem = planLaunch(id, { ...rest, at });
  if (!problem) mayLeak(id);
  return problem;
}

/** The longer a plan lies around, and the more people were against it, the likelier somebody talks. */
function mayLeak(id: string): void {
  const launch = internalById(id)?.launch;
  if (!launch) return;
  const now = clock.now();
  const days = (launch.at - now) / DAY;
  const r = rng(`leak:${id}:${Math.round(launch.at / DAY)}`);
  if (days < 4 || !r.chance(Math.min(0.7, 0.12 + days * 0.012 + launch.against.length * 0.12))) return;
  schedule(
    'ailabs.leak',
    { id, day: launch.at },
    { at: now + r.float(0.15, 0.7) * days * DAY, key: `ailabs.leak:${id}` }
  );
}

function leak(id: string, planned: Ms, at: Ms): void {
  const model = internalById(id);
  const launch = model?.launch;
  const lab = model && labEntry(model.labId);
  const chair = model && chairOf(model.labId);
  // Called off or moved since: what they knew is no longer true.
  if (!model || !lab || !chair || !launch || model.state !== 'planned' || launch.at !== planned) return;
  const month = new Date(launch.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const going = launch.replaces ? modelById(launch.replaces)?.name : undefined;
  publishHeadline({
    title: `${lab.name} plans to release ${launch.name} around ${month}, according to a person who has seen the plan`,
    facts: `${lab.name} intends to bring out ${launch.name} around ${month}, a person who has seen the plan says. It would cost ${priceTag(launch)}.${going ? ` ${going} would go.` : ''} ${lab.name} had not announced it.`,
    kind: 'other',
    about: 'player',
    actorId: chair.companyId,
    importance: 0.15 + 0.3 * lab.fame,
    tags: ['ai', 'model', 'leak', model.labId],
    at
  });
  tryService('hq')?.affect(chair.companyId, {
    on: 'mood',
    by: -0.02,
    rampDays: 1,
    fadeDays: 14,
    why: `somebody told the press about ${launch.name}`
  });
  say(
    model.labId,
    model.keeper,
    `It is in the news: ${launch.name}, with the date. It was not me, and people are looking at each other.`
  );
}

export const plannedOf = (labId: Id, models = inside.get().models): (InternalModel & { launch: Launch })[] =>
  Object.values(models)
    .filter(
      (one): one is InternalModel & { launch: Launch } =>
        one.labId === labId && one.state === 'planned' && !!one.launch
    )
    .sort((a, b) => a.launch.at - b.launch.at);

export const greeting = (labId: Id): string =>
  `Who gets what, and when? ${playerName()} decides, ${labEntry(labId)?.name ?? 'the lab'} carries it out on the day.`;

export const startLineup = (): Unsubscribe =>
  onTask('ailabs.leak', ({ id, day: planned }, task) => leak(id, planned, task.at));
