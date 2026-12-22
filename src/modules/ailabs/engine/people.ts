import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { actorCard, getActor } from '@/world/actors';
import { record, recall } from '@/world/journal';
import { grantPowers } from '@/world/powers';
import { settings } from '@/world/settings';
import { partsOf, splitOrders } from './chat/parse';
import { contextOf, systemOf } from './chat/persona';
import { menuOf, PRODUCT_LIST, PRODUCTS } from './chat/products';
import { emptyDesk } from './chat/store';
import { labEntry } from './race/labs';
import { namedModel } from './race/names';
import { allModels, liveModels, modelById, race } from './race/state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Power } from '@/world/powers';
import type { Activity } from '@/world/settings';
import type { ProductId } from './chat/products';
import type { Chat } from './chat/store';

/* People use the same chat apps as the player. What they get out of them is really written and really runs. */

interface Habit {
  modelId: string;
  since: Ms;
  /** What they found when they last used something else, or this. */
  found: string;
}
/** A chat somebody else has given a public address. */
export interface OthersChat extends Chat {
  productId: ProductId;
  byId: Id;
  by: string;
}
export const others = createSlice(
  'ailabs_others',
  () => ({
    /** Which model somebody opens first. */
    habits: {} as Record<Id, Habit>,
    shared: {} as Record<Id, OthersChat>,
    /** When somebody sat down with one of the apps, newest first. */
    sessions: [] as Ms[]
  }),
  {
    compact: (s) => ({
      ...s,
      habits: Object.fromEntries(
        Object.entries(s.habits)
          .sort(([, a], [, b]) => b.since - a.since)
          .slice(0, 300)
      ),
      shared: Object.fromEntries(
        Object.entries(s.shared)
          .sort(([, a], [, b]) => b.createdAt - a.createdAt)
          .slice(0, 60)
      )
    })
  }
);

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody sits down with a chat app and types this. */
    'ailabs.session': { actorId: Id; modelId: string; ask: string };
  }
}

const SKILLS = ['reasoning', 'coding', 'math', 'writing', 'chat', 'multilingual'] as const;
type Skill = (typeof SKILLS)[number];

/** What an evening with a model shows, against what others offer for that money. */
export function impressionOf(model: LabModel): string {
  const rivals = liveModels().filter(
    (other) => other.labId !== model.labId && other.outputPerMUsd < model.outputPerMUsd * 2
  );
  const against = (key: Skill): number =>
    model.capability[key] - Math.max(0, ...rivals.map(({ capability }) => capability[key]));
  const ranked = [...SKILLS].sort((a, b) => against(b) - against(a));
  const verdict = (key: Skill): string => {
    const gap = against(key);
    return gap > 1.5
      ? 'clearly ahead of everything at its price'
      : gap > -1
        ? 'about as good as the best at its price'
        : gap > -5
          ? 'a step behind the best at its price'
          : 'far behind others at its price';
  };
  const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
  return `${best} is ${verdict(best)}, ${worst} is ${verdict(worst)}`;
}

const productOf = (model: LabModel): ProductId | undefined =>
  PRODUCT_LIST.find(({ id, labId }) => labId === model.labId && menuOf(id).some((m) => m.id === model.id))
    ?.id;

/** All of them together, in a day. Each costs about half a cent. */
const A_DAY: Record<Activity, number> = { calm: 1, normal: 4, busy: 8 };
const roomToday = (): boolean =>
  others.get().sessions.filter((at) => at > clock.now() - DAY).length < A_DAY[settings.get().activity];

function powers(actor: Actor): Power[] {
  if (actor.kind === 'org' || actor.kind === 'service' || actor.traits.techSavvy < 0.4) return [];
  const now = clock.now();
  const { tried } = race.get();
  const mine = tried.filter(({ actorId }) => actorId === actor.id);
  const fresh = allModels()
    .filter(
      (model) =>
        !model.retiredAt &&
        now - model.releasedAt < 12 * DAY &&
        (labEntry(model.labId)?.fame ?? 0) > 0.3 &&
        !mine.some(({ modelId }) => modelId === model.id)
    )
    .slice(0, 5);
  const habit = others.get().habits[actor.id];
  const usual = habit && modelById(habit.modelId);
  const known = PRODUCT_LIST.flatMap(({ id }) => menuOf(id).slice(-2)).filter(
    (model) => !fresh.includes(model)
  );
  const open = [...fresh, ...(roomToday() ? known : [])];
  if (!open.length || mine.some(({ at }) => now - at < DAY)) return [];
  const list = (models: LabModel[]): string => models.map(({ name }) => name).join(', ');
  return [
    {
      id: 'use_ai_model',
      what: `sit down with an AI model and have it do something for you: a small program, game or page you have wanted, a text, a hard question from your work, a decision. text: the model's name, a colon, and exactly the message you type to it, in your own words${fresh.length ? `. New and not tried by you yet: ${list(fresh)}` : ''}${roomToday() ? `. Known: ${list(known)}` : ''}${usual ? `. You usually open ${usual.name}: ${habit.found}` : ''}`,
      when: 'alone',
      weight: 0.25,
      allow: ({ text = '' }) => {
        const found = namedModel(text, open);
        if (!found) return `text has to begin with one of these: ${list(open)}`;
        return found.words.length > 8 ? true : 'after the colon comes what you type to it';
      },
      run: ({ text = '' }, moment) => {
        const found = namedModel(text, open);
        if (!found) return '';
        const { model, words } = found;
        const at = moment?.at ?? clock.now();
        race.set((s) => {
          s.tried = [{ modelId: model.id, actorId: actor.id, at }, ...s.tried];
        });
        if (!productOf(model) || !roomToday())
          return `${actor.name} tried ${model.name} on this: ${words} Their impression: ${impressionOf(model)}.`;
        others.set((s) => {
          s.sessions = [at, ...s.sessions].slice(0, 40);
        });
        schedule(
          'ailabs.session',
          { actorId: actor.id, modelId: model.id, ask: words },
          { at: at + chaos.float(2, 40) * MINUTE }
        );
        // What came of it is written down when it is there.
        return '';
      }
    }
  ];
}

const SYSTEM = `You are one person who has just used an AI app for something of their own. You know what you asked for and see exactly what came back: a page or program in it opens and runs as it is written. The words you say about it are yours, and nobody pays you for them.
You judge it as its user: whether it does what you wanted, what you had to put up with, what it left out, made up or laid on too thick, whether it was worth the time, and whether it beats what you used until now. Most of what comes out of these apps is all right and nothing to write about. Look closely at the result before you say anything about it, and claim nothing about it that is not there.`;
const Verdict = z.object({
  found: z
    .string()
    .describe(
      'what you will remember of it, one plain sentence with the thing that pleased or annoyed you most'
    ),
  opensNext: z.string().describe('name of the model you will open first tomorrow, one of <models>'),
  post: z
    .string()
    .describe(
      'what you write about it on X in your own way of writing, when it is worth telling anybody: the thing you made, a complaint, a comparison. The link to the chat is added below it. "" when you keep it to yourself'
    )
});

const RESULT_ROOM = 9000;

/** Their question goes to the app like one of the player's, and they look at what comes back. */
async function sitDown(
  actor: Actor,
  model: LabModel,
  productId: ProductId,
  ask: string,
  at: Ms
): Promise<void> {
  const chat: OthersChat = {
    id: newId('chat'),
    title: ask.slice(0, 60),
    createdAt: at,
    updatedAt: at,
    modelId: model.id,
    messages: { ask: { id: 'ask', parentId: null, role: 'user', text: ask, at } },
    leaf: 'ask',
    productId,
    byId: actor.id,
    by: actor.name
  };
  const { prefs } = emptyDesk();
  const raw = await brain.text({
    task: 'ailabs.people',
    lane: 'ambient',
    system: '',
    bareSystem: systemOf(productId),
    effort: 'low',
    maxTokens: 9000,
    prompt: `${contextOf(productId, { prefs: { ...prefs, webSearch: false } }, chat, model, undefined)}\n\n${ask}`
  });
  const { title, text } = splitOrders(raw);
  const answer = text.trim();
  if (!answer) return;
  const works = partsOf(answer).flatMap((part) => (part.type === 'artifact' ? [part.artifact] : []));
  if (works.some(({ open }) => open)) return;

  const habit = others.get().habits[actor.id];
  const usual = habit && modelById(habit.modelId);
  const choice = [...new Set([usual, ...PRODUCT_LIST.flatMap(({ id }) => menuOf(id).slice(-2))])].filter(
    (entry): entry is LabModel => !!entry
  );
  const verdict = await brain.json({
    task: 'ailabs.verdict',
    lane: 'ambient',
    effort: 'low',
    system: SYSTEM,
    prompt: [
      `<you>\n${actorCard(actor)}\n</you>`,
      `<you_remember>\n${recall({ actorId: actor.id, about: `${model.name} ${ask}`, limit: 6, at }).join('\n') || 'nothing about it'}\n</you_remember>`,
      `<until_now>${usual ? `You usually open ${usual.name}. ${oneLine(habit.found)}` : 'You have no favourite among them yet.'}</until_now>`,
      `<models>${[model, ...choice.filter(({ id }) => id !== model.id)].map(({ name }) => name).join(', ')}</models>`,
      `<you_typed app="${PRODUCTS[productId].name}" model="${oneLine(model.name)}">\n    ${quoted(ask)}\n</you_typed>`,
      `<it_answered>\n    ${quoted(answer.slice(0, RESULT_ROOM))}${answer.length > RESULT_ROOM ? '\n    [it goes on like this; it is complete]' : ''}\n</it_answered>`,
      `Next to other models at its price: ${impressionOf(model)}.`
    ].join('\n\n'),
    schema: Verdict,
    maxTokens: 1500
  });

  const found = oneLine(verdict.found).slice(0, 300);
  const next = namedModel(verdict.opensNext, [model, ...choice])?.model;
  const post = verdict.post.trim();
  const product = PRODUCTS[productId];
  others.set((s) => {
    if (next) {
      const same = s.habits[actor.id]?.modelId === next.id;
      s.habits[actor.id] = { modelId: next.id, since: same ? s.habits[actor.id].since : at, found };
    }
    if (!post) return;
    s.shared[chat.id] = {
      ...chat,
      title: oneLine(title ?? works[0]?.title ?? chat.title).slice(0, 80),
      sharedAt: at,
      leaf: 'answer',
      messages: {
        ...chat.messages,
        answer: { id: 'answer', parentId: 'ask', role: 'assistant', text: answer, at, modelId: model.id }
      }
    };
  });
  const switched = next && usual && next.id !== usual.id ? ` From now on they open ${next.name} first.` : '';
  record({
    text: `${actor.name} used ${model.name} for "${oneLine(ask).slice(0, 120)}": ${found}${switched}`,
    who: [actor.id],
    public: !!post,
    weight: 0.25,
    at
  });
  if (!post) return;
  const url = `https://${product.host}/share/${chat.id}`;
  tryService('social')?.postAs({
    actorId: actor.id,
    text: post,
    url,
    card: {
      url,
      title: others.get().shared[chat.id].title,
      description: `${product.name}`,
      domain: product.host
    },
    at,
    importance: 0.2
  });
}

export const startPeople = (): Unsubscribe[] => [
  grantPowers('ailabs.people', powers),
  onTask('ailabs.session', async ({ actorId, modelId, ask }, task) => {
    const actor = getActor(actorId);
    const model = modelById(modelId);
    const product = model && productOf(model);
    if (!actor || !product || waitedFor(task) > 2 * DAY) return;
    if (!brainAvailable('ambient')) return { retryIn: 40 * MINUTE };
    try {
      await sitDown(actor, model, product, ask, Math.max(task.at, clock.now() - DAY));
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem !== 'refused') return { retryIn: 40 * MINUTE };
    }
  })
];
