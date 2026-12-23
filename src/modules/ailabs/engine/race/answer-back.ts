import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { notify } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { recall } from '@/world/journal';
import { chairOf } from '../inside/lab';
import { colleague, staffLines } from '../inside/staff';
import { indexOf } from './capability';
import { ahead, launchChart, resultsChart } from './chart';
import { labEntry } from './labs';
import { decide, nextUp, orgOfLab, plan, priceTag } from './releases';
import { compared, readRows, resultsFor, rowsCredit } from './rows';
import { changeModel, liveModels, modelById } from './state';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Colleague } from '../inside/state';

/* A rival answers what the player's lab did: in its own manner, some hours or days later. */

/** Something the player's lab did that another one feels. */
export interface Felt {
  labId: Id;
  modelId: string;
  why: 'release' | 'price';
  /** What it cost before. */
  before?: string;
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    'ailabs.answer': Felt & { byLab: Id };
  }
}

export interface Answer {
  id: Id;
  /** The lab of the player. */
  labId: Id;
  byLab: Id;
  at: Ms;
  kind: 'post' | 'price' | 'release';
  /** What they said, or did, in one factual sentence. */
  text: string;
  /** Our model in it. */
  modelId: string;
  /** What they released. */
  theirs?: string;
  chart?: MediaItem;
  postUrl?: string;
  /** What somebody of ours says to it. */
  ours?: { who: Colleague; text: string };
}
/** A chart the player's team made of results that exist. */
export interface OwnChart {
  id: Id;
  labId: Id;
  at: Ms;
  words: string;
  who: Colleague;
  said: string;
  media?: MediaItem;
  text: string;
  postUrl?: string;
}
export const answers = createSlice(
  'ailabs_answers',
  () => ({ items: [] as Answer[], charts: [] as OwnChart[] }),
  { compact: (s) => ({ items: s.items.slice(0, 30), charts: s.charts.slice(0, 12) }) }
);
export const answersTo = (labId: Id, items: Answer[]): Answer[] => items.filter((one) => one.labId === labId);

/** Whose customers look at this model first: famous, of about the same class and price. */
export function whoFeels(model: LabModel): Id | undefined {
  const closest = new Map<Id, number>();
  for (const other of liveModels()) {
    if (other.labId === model.labId || chairOf(other.labId)) continue;
    const fame = labEntry(other.labId)?.fame ?? 0;
    if (fame < 0.45) continue;
    const near =
      Math.exp(-Math.abs(indexOf(other.capability) - indexOf(model.capability)) / 7) *
      Math.exp(-Math.abs(Math.log(other.outputPerMUsd / model.outputPerMUsd)) / 2.2);
    closest.set(other.labId, Math.max(closest.get(other.labId) ?? 0, near * fame));
  }
  const now = clock.now();
  // Whoever has just spoken up leaves the next one to somebody else, more often than not.
  const lately = (labId: Id): number =>
    answers.get().items.filter((one) => one.byLab === labId && now - one.at < 12 * DAY).length;
  const list = [...closest].map(([item, weight]) => ({ item, weight: weight ** 2 * 0.4 ** lately(item) }));
  return list.length ? chaos.weighted(list) : undefined;
}

/** The player's lab brought something out or cut a price: whoever feels it most sits down with it. */
export function felt(what: Felt, at: Ms = clock.now()): void {
  const model = modelById(what.modelId);
  const byLab = model && whoFeels(model);
  if (!byLab) return;
  schedule(
    'ailabs.answer',
    { ...what, byLab },
    // A price is answered within a day, a model after somebody has tried it.
    { at: at + chaos.float(4, what.why === 'price' ? 26 : 60) * HOUR, key: `ailabs.answer:${what.modelId}` }
  );
}

const SYSTEM = `You are an AI lab, and a rival has just done something your customers ask you about. Silence is no choice this time: you decide how you answer it in public, in the way that is yours.
You are this company with its real habits and its real voice on X: some never name a rival and simply ship, some tease, some let a price speak, some publish a dry table without a word about anybody. <known> is what is really on your site and in your posts these days and what you did in this world. Do what this company would do on this day, not what is loudest. <inside> says how your own people took it. Where it says that words alone will not do, does is price or release and not post: the price of the model of yours that is closest to theirs comes down, by a tenth to a half, or what is nearly finished goes out.
does: post (words on your X account; with chart true the one in <the_chart> goes with them, which says more than words where it speaks for you. Nobody posts a chart in which their own model stands lower in every test. With it, the words are about the two models in it and no other); price (you cut the price of one of your models, model and price_out say which and to what); release (what lies in <nearly_finished> goes out now, only when something stands there).
text: the post in the voice of your account, at most 240 characters, no hashtags, without greeting the rival. It is an answer: whoever has just read the news about their model sees at once what you hold against it, for the same people, the same kind of work or the same money, and with a model of yours of that class, not with the largest one you have where theirs is a small one. Nothing you said in <said_before> comes back, neither the thought nor the way the sentence is built. With price it tells customers the new one. Empty for release, which is announced on its own.
Only facts that stand here: no result, number or claim of your own making, not who measured or published a result (that stands under the chart), and nothing about how a model is made.`;

const Said = (models: [string, ...string[]]) =>
  z.object({
    thinking: z.string().describe('for your own files, one sentence'),
    does: z.enum(['post', 'price', 'release']),
    text: z.string(),
    chart: z.boolean(),
    model: z.enum(models).nullable(),
    price_out: z.number().nullable().describe('dollars per million output tokens')
  });

const inNumbers = (model: LabModel): string => {
  const results = resultsFor(model)
    .slice(0, 6)
    .map(({ test, score }) => `${test} ${score}%`)
    .join(', ');
  return `${model.id}: ${oneLine(model.name)}, ${priceTag(model)}${results ? `. Results: ${results}` : ''}`;
};

/** Finished within this time, a lab can bring it forward; the same rule as when it acts by itself. */
const NEARLY = 24 * DAY;

async function answer({ labId, modelId, why, before, byLab }: Felt & { byLab: Id }, at: Ms): Promise<void> {
  const ours = modelById(modelId);
  const lab = labEntry(byLab);
  const org = orgOfLab(byLab);
  const maker = labEntry(labId);
  // It is all in one hand by now, or the model is gone again.
  if (!ours || ours.retiredAt || !lab || !org || !maker || chairOf(byLab) || !chairOf(labId)) return;
  await readRows();
  const own = liveModels()
    .filter((model) => model.labId === byLab)
    .slice(0, 8);
  if (!own.length) return;
  // Their strongest next to ours, on the tests both have a result for.
  const shared = (model: LabModel): string[] =>
    resultsFor(ours).flatMap(({ test }) =>
      resultsFor(model).some((entry) => entry.test === test) ? [test] : []
    );
  // One of the same class: whoever asks about their small model does not want to hear about the largest of ours.
  const close = (model: LabModel): number =>
    Math.min(3, shared(model).length) *
    Math.exp(-Math.abs(Math.log(model.outputPerMUsd / ours.outputPerMUsd)) / 1.2) *
    Math.exp(-Math.abs(indexOf(model.capability) - indexOf(ours.capability)) / 9);
  const [best] = own.filter((model) => shared(model).length).sort((a, b) => close(b) - close(a));
  const pair = best && [compared(best), { ...compared(ours), must: true }];
  // Nobody shows the world that they are behind nearly everywhere.
  const drawn =
    pair && ahead(pair) >= 0.5
      ? resultsChart({ models: pair, brand: lab.brand, credit: rowsCredit() })
      : undefined;
  const earlier = answers.get().items.filter((one) => one.byLab === byLab && one.kind !== 'release');
  const next = nextUp(byLab);
  const ready = next && next.readyAt - at < NEARLY && at - own[0].releasedAt > 4 * DAY ? next : undefined;
  const known = await tryService('agency')?.dossier(org.id);
  const said = await brain.json({
    task: 'ailabs.answer',
    lane: 'react',
    effort: 'medium',
    system: SYSTEM,
    prompt: [
      `<company>${lab.name}</company>\n<today>${new Date(at).toUTCString()}</today>`,
      known && `<known>\n${known}\n</known>`,
      `<what_happened>\n${maker.name} ${why === 'price' ? `cut the price of ${oneLine(ours.name)}${before ? ` from ${before}` : ''} to ${priceTag(ours)}` : `released ${oneLine(ours.name)}`}. ${oneLine(ours.blurb)}\n${inNumbers(ours)}\n</what_happened>`,
      `<your_models>\n${own.map(inNumbers).join('\n')}\n</your_models>`,
      `<the_chart>${drawn ? oneLine(drawn.alt ?? '') : 'There is none that would help you. Say nothing about charts or tests.'}</the_chart>`,
      `<inside>${chaos.chance(0.3) ? 'Customers have called all morning. Words alone will not do today.' : 'Calm. A few people asked about it.'}</inside>`,
      `<nearly_finished>${ready ? `A model built on ${oneLine(modelById(ready.basedOn)?.name ?? 'an older one')}. The teams ${ready.readyAt > at ? `want until ${new Date(ready.readyAt).toDateString()}` : 'are done with it'}.` : 'nothing'}</nearly_finished>`,
      earlier.length &&
        `<said_before>\n${earlier
          .slice(0, 5)
          .map((one) => oneLine(one.text))
          .join('\n')}\n</said_before>`,
      `<what_you_know_about_them>\n${recall({ actorId: org.id, about: `${maker.name} ${ours.name}`, limit: 5, at }).join('\n')}\n</what_you_know_about_them>`
    ]
      .filter(Boolean)
      .join('\n\n'),
    schema: Said(own.map(({ id }) => id) as [string, ...string[]]),
    maxTokens: 900
  });
  const text = said.text.trim().slice(0, 270);
  const keep = (entry: Omit<Answer, 'id' | 'labId' | 'byLab' | 'at' | 'modelId'>): void => {
    const id = newId('answer');
    answers.set((s) => void s.items.unshift({ id, labId, byLab, at, modelId, ...entry }));
    notify({
      appId: 'lab',
      title: entry.chart?.alt?.includes(ours.name)
        ? `${ours.name} stands in a chart of ${lab.name}`
        : `${lab.name} answers ${ours.name}`,
      body: entry.text,
      path: `/${labId}/lineup`,
      at
    });
    schedule('ailabs.answer.ours', { id }, { in: 2000 });
  };
  const post = (media?: MediaItem): string | undefined => {
    const posted =
      text &&
      tryService('social')?.postAs({
        actorId: org.id,
        text,
        at,
        importance: 0.55,
        ...(media && { media: [media] })
      });
    return posted ? `https://x.com/${lab.xHandle}/status/${posted.id}` : undefined;
  };

  if (said.does === 'release' && ready) {
    const outcome = await decide(
      ready.readyAt > at ? { ...ready, seed: `${ready.seed}:early`, gain: ready.gain * 0.85 } : ready,
      at,
      true
    );
    if (outcome && 'shipped' in outcome) {
      plan(byLab);
      const { shipped } = outcome;
      return keep({
        kind: 'release',
        text: `${lab.name} released ${shipped.name} at ${priceTag(shipped)}.`,
        theirs: shipped.id,
        chart: launchChart(shipped),
        postUrl: `https://x.com/${lab.xHandle}`
      });
    }
  }
  const cut = own.find(({ id }) => id === said.model);
  const price = said.price_out ?? 0;
  if (said.does === 'price' && cut && price >= cut.outputPerMUsd * 0.1 && price < cut.outputPerMUsd) {
    const was = priceTag(cut);
    const inputPerMUsd = Math.max(
      0.01,
      Math.round(cut.inputPerMUsd * (price / cut.outputPerMUsd) * 1000) / 1000
    );
    changeModel(cut.id, { inputPerMUsd, outputPerMUsd: price, at });
    const now = priceTag({ inputPerMUsd, outputPerMUsd: price });
    const fact = `${lab.name} cut the API price of ${cut.name} from ${was} to ${now}.`;
    publishHeadline({
      title: `${lab.name} cuts the price of ${cut.name}`,
      facts: `${fact} It comes ${why === 'price' ? 'after a price cut' : 'after the release of'} ${why === 'price' ? `of ${maker.name}` : ours.name}.`,
      kind: 'other',
      about: 'rival',
      actorId: org.id,
      importance: Math.round(lab.fame * 30) / 100,
      at,
      tags: ['ai', 'product', byLab]
    });
    return keep({ kind: 'price', text: text || fact, theirs: cut.id, postUrl: post() });
  }
  if (!text) return;
  const media = said.chart ? drawn : undefined;
  keep({ kind: 'post', text, chart: media, theirs: media && best?.id, postUrl: post(media) });
}

/* ------------------------------------------------------ our side -------------------------------------------------- */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody of ours has seen it. */
    'ailabs.answer.ours': { id: Id };
  }
}

const OURS = `A rival has publicly answered something your company did. You are one person of this company (its inside is invented for a game, nobody is a real person) and you say to the head what you make of it: one or two short spoken sentences, concrete about THIS answer, from your own job: annoyed, amused, respectful, worried about one customer. You speak in the office, to the head alone, as people speak: no press line, nothing for the outside. Keep apart whose model is whose: <our_model> is yours, every other one is not. Only where <their_chart> stands is there a chart; if it leaves something out, say what stands there and what does not. Where there is none, say nothing about charts or tests. Only facts that stand here, no result or number of your own making, no advice on how to make a model.`;

async function oursSay(id: Id): Promise<void> {
  const one = answers.get().items.find((entry) => entry.id === id);
  const lab = one && labEntry(one.byLab);
  const chair = one && chairOf(one.labId);
  if (!one || one.ours || !lab || !chair) return;
  const ours = modelById(one.modelId);
  const theirs = one.theirs ? modelById(one.theirs) : undefined;
  const { name, title, text } = await brain.json({
    task: 'ailabs.answer.ours',
    lane: 'react',
    system: OURS,
    prompt: [
      `<company>${labEntry(one.labId)?.name}</company>`,
      `<staff>\n${staffLines(one.labId) || 'Not known by name yet: invent somebody.'}\n</staff>`,
      ours && `<our_model>${oneLine(ours.name)}, ${priceTag(ours)}. ${oneLine(ours.blurb)}</our_model>`,
      `<what_${one.byLab}_did>\n${lab.name} ${one.kind === 'price' ? 'cut a price' : one.kind === 'release' ? 'brought out a model' : 'wrote on X'}: ${quoted(one.text)}${theirs ? `\nTheir model: ${oneLine(theirs.name)}, ${priceTag(theirs)}` : ''}\n</what_${one.byLab}_did>`,
      one.chart && `<their_chart>${oneLine(one.chart.alt ?? '')}</their_chart>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({ name: z.string(), title: z.string(), text: z.string() }),
    maxTokens: 300
  });
  if (!text.trim()) return;
  const who = colleague(one.labId, name, title);
  answers.set((s) => {
    const mine = s.items.find((entry) => entry.id === id);
    if (mine) mine.ours = { who, text: oneLine(text).slice(0, 420) };
  });
  tryService('slack')?.post({
    companyId: chair.companyId,
    about: 'product releases models competition',
    app: 'Releases',
    text: `${lab.name} answers: ${oneLine(one.text)}`,
    at: clock.now()
  });
}

const CHART = `The head of an AI company tells the team in a sentence what chart they want for the company's X account. You are the one who makes it (invented, from <staff> where the job fits). You only have the results in <results>: choose which models and which tests stand in it, our model first, and write the post that goes with it.
models: ids from <results>, one to four. tests: exact names from <results>, one to four, for which every one of these models has a result. One single gap in the whole chart is the most there may be: rather one model or one test less.
title: what stands above the chart, under 45 characters. text: the post in the voice of the company's account, at most 240 characters, no hashtags. It says what the chart shows and nothing else: not who measured or published a result (that stands under the chart), no notes, methods or pages that are not here.
said: what you say to the head, one spoken sentence: what is in it, and which test had to stay out because the other models have no result there. If they want a result that does not exist or a nicer number, you say that you only draw what was measured, and draw that. Never a number that does not stand in <results>.`;

/** The team draws a chart from the results that exist. It waits for the player before anybody sees it. */
export async function ownChart(labId: Id, words: string): Promise<void> {
  const lab = labEntry(labId);
  if (!lab || !chairOf(labId) || !words.trim()) return;
  await readRows();
  const all = liveModels().filter((model) => resultsFor(model).length);
  const mine = all.filter((model) => model.labId === labId).slice(0, 6);
  const named = all.filter(
    (model) => model.labId !== labId && words.toLowerCase().includes(model.name.toLowerCase())
  );
  const others = all.filter((model) => model.labId !== labId && (labEntry(model.labId)?.fame ?? 0) >= 0.45);
  const list = [...new Set([...mine, ...named, ...others])].slice(0, 16);
  if (!mine.length) throw new BrainError('network', 'No results have arrived yet.');
  const answer = await brain.json({
    task: 'ailabs.chart',
    lane: 'live',
    system: CHART,
    prompt: `<company>${lab.name}</company>\n<staff>\n${staffLines(labId) || 'Not known by name yet: invent somebody.'}\n</staff>\n<results>\n${list
      .map(
        (model) =>
          `${model.id}: ${oneLine(model.name)}: ${resultsFor(model)
            .slice(0, 14)
            .map(({ test, score }) => `${test} ${score}%`)
            .join(', ')}`
      )
      .join('\n')}\n</results>\n<the_head_says>\n    ${quoted(words.trim().slice(0, 600))}\n</the_head_says>`,
    schema: z.object({
      name: z.string(),
      job: z.string(),
      said: z.string(),
      models: z.array(z.enum(list.map(({ id }) => id) as [string, ...string[]])),
      tests: z.array(z.string()),
      title: z.string(),
      text: z.string()
    }),
    maxTokens: 700
  });
  const chosen = [...new Set(answer.models)].flatMap((id) => list.find((model) => model.id === id) ?? []);
  const models = (chosen.some((model) => model.labId === labId) ? chosen : [mine[0], ...chosen])
    .sort((a, b) => Number(b.labId === labId) - Number(a.labId === labId))
    .slice(0, 4);
  const tests = answer.tests
    .filter((test) => models.some((model) => resultsFor(model).some((entry) => entry.test === test)))
    .slice(0, 4);
  answers.set((s) => {
    (s.charts ??= []).unshift({
      id: newId('chart'),
      labId,
      at: clock.now(),
      words: words.trim().slice(0, 600),
      who: colleague(labId, answer.name, answer.job),
      said: oneLine(answer.said).slice(0, 420),
      media: resultsChart({
        models: models.map((model) => ({ ...compared(model), must: true })),
        brand: lab.brand,
        title: oneLine(answer.title).slice(0, 60),
        tests,
        credit: rowsCredit()
      }),
      text: answer.text.trim().slice(0, 270)
    });
  });
}

/** From the company's own account. Returns what X says when it refuses. */
export function postChart(id: Id, text: string): string | null {
  const one = answers.get().charts.find((entry) => entry.id === id);
  const chair = one && chairOf(one.labId);
  const social = tryService('social');
  const account = chair && social?.companyAccount(chair.companyId);
  if (!one?.media || !social || !account)
    return 'The company has no account on X yet. Open X once and pick it.';
  if (one.postUrl) return null;
  try {
    const post = social.createPost({ text: text.trim(), media: [one.media] }, account.id);
    answers.set((s) => {
      const mine = s.charts.find((entry) => entry.id === id);
      if (mine)
        Object.assign(mine, {
          postUrl: `https://x.com/${account.handle}/status/${post.id}`,
          text: text.trim()
        });
    });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'X did not take it.';
  }
}

export const startAnswers = (): Unsubscribe[] => [
  onTask('ailabs.answer', async (what, task) => {
    try {
      await answer(what, task.at);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      // After four days nobody answers any more.
      return waitedFor(task) > 4 * DAY ? undefined : { retryIn: 3 * HOUR };
    }
  }),
  onTask('ailabs.answer.ours', async ({ id }, task) => {
    try {
      await oursSay(id);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      return waitedFor(task) > DAY ? undefined : { retryIn: HOUR };
    }
  })
];
