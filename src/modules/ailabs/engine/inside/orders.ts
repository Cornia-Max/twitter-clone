import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { recall } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { menuOf } from '../chat/products';
import { productOf, rulesOf } from '../chat/rules';
import { labEntry } from '../race/labs';
import { priceTag } from '../race/releases';
import { liveModels } from '../race/state';
import { carryOutAll, FEATURES, inPlainWords, tidy } from './change';
import { once } from './cast';
import { chairOf } from './lab';
import { productOfLab } from './launch';
import { licenseIn, morningIn } from './open';
import { colleague, staffLines } from './staff';
import type { Id, Ms } from '@/contracts/common';
import type { Feature } from '../chat/rules';
import type { Change } from './change';
import type { Colleague } from './state';

/** Something the player wants at the lab, what its people say to it, and what came of it. */
export interface Order {
  id: Id;
  labId: Id;
  at: Ms;
  /** In the player's words. Empty when a switch was used and only an opinion asked. */
  words: string;
  /** What would change. */
  changes: Change[];
  remarks: { who: Colleague; stance: 'for' | 'against' | 'torn'; text: string }[];
  state: 'open' | 'done' | 'dropped';
  done?: string[];
}
export const orders = createSlice('ailabs_orders', () => ({ items: [] as Order[] }), {
  compact: (s) => ({ items: s.items.slice(0, 60) })
});
export const orderKey = (labId: Id): string => `order:${labId}`;

const SYSTEM = `The head of an AI lab wants something changed about its products. You play the people there who are responsible for it, in a game: the inside of the company is invented, and nobody in it is a real person.
They get it in the head's own words, or as changes picked on an admin page (<picked>). They know their trade and have their own mind: what it would do to customers, to the money as a whole, to the colleagues who have to explain it. They say what they really think, in spoken words, one to three sentences each, concrete, sometimes annoyed, sometimes delighted. They do not flatter. Something illegal, dangerous or deceiving they refuse outright and say why; something merely unwise they say so and still prepare it, because the head decides.
remarks: one to three people, taken from <staff> where the job fits, the one responsible first.
changes: what exactly would be changed so that the wish comes true, as few as it takes, only with ids and values from <products>, sized as a sensible person would. With <picked>, or when it is refused, or when it was only a question or cannot be done with these kinds, changes is empty and the remarks say so. Kinds:
price: planId, number = new price per month in dollars. usage: planId, number = percent of the usage the plan was sold with (100 is that, 200 twice as much). plan_text: planId, text = the line under its name, items = its list of features.
house: text = how the assistant shall talk in every chat, written to the assistant, at most 80 words (empty: back to normal). It is about manner, never about deceiving users or harming them.
welcome: text on the first screen, at most 8 words. banner: a line across the top of the app. accent: text = colour of the buttons as #rrggbb, one that suits the brand.
feature_on, feature_off: text = one of the features by id.
model_price: modelId, number = dollars per million output tokens, second = per million input tokens. model_plans: modelId, items = ids of the plans that get it; empty takes it out of the app. retire: modelId, switched off for good.
open_weights: modelId, the weights are given away on Hugging Face for good: anybody can copy, change and run the model, and no copy can be called back. text = the licence: apache-2.0, mit, own or research; items = [the maker's own conditions, or what to say with it]; number = in how many days, null for right now; second = 1 when people shall leave name and address first. Whoever is responsible for safety says once what it means.
pause: the app goes offline for everybody, text = what it says. resume: back again.
site: text = what shall be different on the front page of the company's website. terms: text = what changes in the terms of use or the usage policy.`;

const schema = z.object({
  remarks: z.array(
    z.object({
      name: z.string(),
      title: z.string(),
      stance: z.enum(['for', 'against', 'torn']),
      text: z.string()
    })
  ),
  changes: z.array(
    z.object({
      kind: z.enum([
        'price',
        'usage',
        'plan_text',
        'house',
        'welcome',
        'banner',
        'accent',
        'feature_on',
        'feature_off',
        'model_price',
        'model_plans',
        'retire',
        'open_weights',
        'pause',
        'resume',
        'site',
        'terms'
      ]),
      planId: z.string().nullable(),
      modelId: z.string().nullable(),
      number: z.number().nullable(),
      second: z.number().nullable(),
      text: z.string().nullable(),
      items: z.array(z.string()).nullable()
    })
  )
});
type Raw = z.infer<typeof schema>['changes'][number];

/** Only what makes sense here gets through; the rest was a slip of the pen. */
export function changeOf(labId: Id, raw: Raw): Change | null {
  const { kind, planId, modelId, number, second, text, items } = raw;
  const plans = productOfLab(labId)?.plans.map(({ id }) => id) ?? [];
  const change = ((): Change | null => {
    switch (kind) {
      case 'price':
        return planId && number ? { kind, planId, monthlyCents: Math.round(number * 100) } : null;
      case 'usage':
        return planId && number ? { kind, planId, percent: number } : null;
      case 'plan_text':
        return planId ? { kind, planId, tagline: text ?? undefined, features: items ?? undefined } : null;
      case 'house':
      case 'welcome':
      case 'banner':
        return { kind, text: text ?? '' };
      case 'accent':
        return /^(#[0-9a-f]{6})?$/i.test(text ?? '') ? { kind, colour: text ?? '' } : null;
      case 'feature_on':
      case 'feature_off':
        return text && text in FEATURES
          ? { kind: 'feature', feature: text as Feature, on: kind === 'feature_on' }
          : null;
      case 'model_price':
        return modelId && number
          ? { kind, modelId, outputPerMUsd: number, inputPerMUsd: second ?? number / 5 }
          : null;
      case 'model_plans':
        return modelId ? { kind, modelId, planIds: (items ?? []).filter((id) => plans.includes(id)) } : null;
      case 'retire':
        return modelId ? { kind, modelId } : null;
      case 'open_weights':
        return modelId
          ? {
              kind,
              modelId,
              license: licenseIn(text ?? '') ?? 'own',
              gated: second === 1,
              text: items?.join(' ') ?? '',
              ...(number && number > 0 && { at: morningIn(number) })
            }
          : null;
      case 'pause':
        return { kind, text: text ?? '' };
      case 'resume':
        return { kind };
      case 'site':
      case 'terms':
        return text ? { kind, text } : null;
    }
  })();
  const clean = change && tidy(change);
  return clean && inPlainWords(labId, clean) ? clean : null;
}

function state(labId: Id): string {
  const app = productOfLab(labId);
  const models = liveModels()
    .filter((model) => model.labId === labId)
    .slice(0, 10);
  const lines = models.map(
    (model) =>
      `${model.id}: ${oneLine(model.name)}, ${priceTag(model)}${model.openWeights ? ', open weights' : ''}`
  );
  if (!app) return `The lab has no chat app here, only the API and its site.\nModels:\n${lines.join('\n')}`;
  const product = productOf(app.id);
  const rules = rulesOf(app.id);
  const menu = menuOf(app.id).map(({ id }) => id);
  return [
    `Chat app ${product.name}.${rules.paused ? ' It is offline at the moment.' : ''}`,
    `Plans:\n${product.plans.map(({ id, name, tagline, monthlyCents, features }) => `${id}: ${name}, ${usd(monthlyCents)} a month, ${Math.round((rules.plans[id]?.usage ?? 1) * 100)}% usage. ${oneLine(tagline)}. ${features.map(oneLine).join('; ')}`).join('\n')}`,
    `Features: ${Object.keys(FEATURES)
      .map((id) => `${id} ${rules.off.includes(id as Feature) ? 'off' : 'on'}`)
      .join(', ')}`,
    `House instruction: ${rules.house ? oneLine(rules.house) : 'none'}. First screen: ${rules.welcome || 'the usual greeting'}. Line across the top: ${rules.banner || 'none'}.`,
    `Models:\n${models.map((model, i) => `${lines[i]}${menu.includes(model.id) ? '' : ', not in the app'}`).join('\n')}`
  ].join('\n');
}

/** Puts it to the people responsible. They answer with what they think, and with what they would change. */
export const giveOrder = (labId: Id, words: string, picked: Change[] = []): Promise<void> =>
  once(orderKey(labId), async () => {
    const chair = chairOf(labId);
    const entry = labEntry(labId);
    if (!chair || !entry) return;
    const known = recall({ actorId: chair.companyId, about: words, limit: 5 });
    const answer = await brain.json({
      task: 'ailabs.inside.order',
      lane: 'live',
      system: SYSTEM,
      prompt: [
        `<company>${entry.name}</company>\n<head>${oneLine(playerName())}, ${oneLine(chair.seat?.title ?? 'owner')}</head>`,
        `<staff>\n${staffLines(labId, true) || 'Not known by name yet: invent them.'}\n</staff>`,
        `<products>\n${state(labId)}\n</products>`,
        known.length && `<what_happened_here>\n${known.join('\n')}\n</what_happened_here>`,
        picked.length
          ? `<picked>\n${picked.map((change) => inPlainWords(labId, change)).join('\n')}\n</picked>`
          : `<words_of_the_head>\n    ${quoted(words)}\n</words_of_the_head>`
      ]
        .filter(Boolean)
        .join('\n\n'),
      schema,
      maxTokens: 1800
    });
    const remarks = answer.remarks
      .filter(({ text }) => text.trim())
      .slice(0, 3)
      .map(({ name, title, stance, text }) => ({
        who: colleague(labId, name, title),
        stance,
        text: oneLine(text).slice(0, 500)
      }));
    const changes = picked.length
      ? picked
      : answer.changes.flatMap((raw) => changeOf(labId, raw) ?? []).slice(0, 10);
    if (!remarks.length && !changes.length) throw new BrainError('bad_output', 'Nobody answered.');
    orders.set((s) => {
      s.items.unshift({
        id: newId('order'),
        labId,
        at: clock.now(),
        words: words.trim().slice(0, 1500),
        changes,
        remarks,
        state: changes.length ? 'open' : 'dropped'
      });
    });
  });

/** The player says yes. What was overruled is remembered by those it was said to. */
export function carryOut(id: Id): void {
  const order = orders.get().items.find((entry) => entry.id === id);
  if (order?.state !== 'open') return;
  const against = order.remarks.filter(({ stance }) => stance === 'against').map(({ who }) => who);
  // First the mark, so that a second tap finds nothing to do.
  orders.set((s) => {
    const mine = s.items.find((entry) => entry.id === id);
    if (mine) mine.state = 'done';
  });
  const done = carryOutAll(order.labId, order.changes, against);
  orders.set((s) => {
    const mine = s.items.find((entry) => entry.id === id);
    if (mine) mine.done = done;
  });
  const actorIds = against.flatMap(({ actorId }) => actorId ?? []);
  if (actorIds.length && done.length)
    tryService('agency')?.stir({
      actorIds,
      about: `${playerName()} went ahead against your advice: ${done.join(' ')}`
    });
}
export const drop = (id: Id): void =>
  orders.set((s) => {
    const order = s.items.find((entry) => entry.id === id);
    if (order?.state === 'open') order.state = 'dropped';
  });
