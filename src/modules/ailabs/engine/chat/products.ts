import { clock, DAY } from '@/kernel/clock';
import { indexOf } from '../race/capability';
import { lineOf } from '../race/names';
import { allModels, liveModels } from '../race/state';
import { chairOf } from '../inside/lab';
import { asModel, inside, internalById } from '../inside/state';
import { rulesOf } from './rules';
import type { Cents, Id } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';

export type ProductId = 'claude' | 'chatgpt' | 'gemini' | 'grok';

export interface Plan {
  id: string;
  name: string;
  tagline: string;
  monthlyCents: Cents;
  /** A whole year paid at once. */
  yearlyCents?: Cents;
  features: string[];
  /** What answers may cost at list prices within five hours and within a week. Null: no such limit. */
  perWindow: number | null;
  perWeek: number;
  /** How many models of the menu are included, counted from the cheapest. */
  reach: number;
}

export interface Product {
  id: ProductId;
  name: string;
  maker: string;
  labId: Id;
  host: string;
  statusHost: string;
  statusPart: RegExp;
  /** Statement descriptor and sender of receipts. */
  merchant: string;
  mailFrom: string;
  plans: Plan[];
  /** Where the real product has its disclaimer. */
  disclaimer: string;
  simulated: string | null;
  /** What it calls a page with work in it. */
  canvas: string;
  drawsPictures: boolean;
}

const plan = (
  id: string,
  name: string,
  tagline: string,
  monthly: number,
  limits: [perWindow: number | null, perWeek: number, reach: number],
  features: string[],
  yearly?: number
): Plan => ({
  id,
  name,
  tagline,
  monthlyCents: Math.round(monthly * 100),
  yearlyCents: yearly && Math.round(yearly * 100),
  features,
  perWindow: limits[0],
  perWeek: limits[1],
  reach: limits[2]
});

export const PRODUCTS: Record<ProductId, Product> = {
  claude: {
    id: 'claude',
    name: 'Claude',
    maker: 'Anthropic',
    labId: 'anthropic',
    host: 'claude.ai',
    statusHost: 'status.claude.com',
    statusPart: /claude\.ai/,
    merchant: 'Anthropic',
    mailFrom: 'no-reply@mail.anthropic.com',
    disclaimer: 'Claude is AI and can make mistakes. Please double-check responses.',
    simulated: null,
    canvas: 'Artifact',
    drawsPictures: false,
    plans: [
      plan(
        'free',
        'Free',
        'Try Claude',
        0,
        [0.3, 1.6, 2],
        [
          'Chat on web, desktop, and mobile',
          'Search the web, create files, and run code',
          'Create Artifacts',
          'Up to 5 projects'
        ]
      ),
      plan(
        'pro',
        'Pro',
        'For everyday work',
        20,
        [3, 40, 3],
        [
          'More usage than Free',
          'Claude Opus',
          'Unlimited projects to organize chats and documents',
          'Extended thinking for complex work'
        ],
        200
      ),
      plan(
        'max',
        'Max',
        'For all-day work',
        100,
        [15, 200, 99],
        [
          '5x more usage than Pro',
          'All Claude models',
          'Higher output limits for all tasks',
          'Priority access at high traffic times'
        ]
      ),
      plan(
        'ultra',
        'Ultra',
        'For your longest tasks',
        200,
        [null, 400, 99],
        [
          'No five-hour limit',
          '10x more weekly usage than Pro',
          'All Claude models',
          'Early access to advanced Claude features'
        ]
      )
    ]
  },
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    maker: 'OpenAI',
    labId: 'openai',
    host: 'chatgpt.com',
    statusHost: 'status.openai.com',
    statusPart: /ChatGPT/,
    merchant: 'OpenAI *ChatGPT Subscr',
    mailFrom: 'noreply@tm.openai.com',
    disclaimer: 'ChatGPT can make mistakes. Check important info.',
    simulated: 'Simulated by Claude, not a real OpenAI model.',
    canvas: 'Canvas',
    drawsPictures: true,
    plans: [
      plan(
        'free',
        'Free',
        'Intelligence for everyday tasks',
        0,
        [0.25, 2, 2],
        [
          'Text chats with the everyday models',
          'Limited messages with uploads',
          'Limited image creation',
          'Projects'
        ]
      ),
      plan(
        'go',
        'Go',
        'Expanded access',
        8,
        [1, 10, 2],
        ['More messages with uploads', 'More image creation', 'Longer memory and context']
      ),
      plan(
        'plus',
        'Plus',
        'Do more with advanced intelligence',
        20,
        [4, 45, 4],
        [
          'Advanced reasoning models',
          'Expanded messages and uploads',
          'Expanded image creation',
          'Expanded deep research and projects'
        ]
      ),
      plan(
        'pro',
        'Pro',
        'Maximize your productivity',
        100,
        [null, 260, 99],
        [
          '5x more usage than Plus',
          'Every model, at every thinking level',
          'Unlimited messages and uploads',
          'Early access to new features'
        ]
      )
    ]
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    maker: 'Google',
    labId: 'google',
    host: 'gemini.google.com',
    statusHost: 'aistudio.google.com/status',
    statusPart: /Gemini app/,
    merchant: 'Google One',
    mailFrom: 'googleone-noreply@google.com',
    disclaimer: 'Gemini is AI and can make mistakes.',
    simulated: 'Simulated by Claude, not a real Google model.',
    canvas: 'Canvas',
    drawsPictures: true,
    plans: [
      plan(
        'free',
        'Free',
        'Everyday help from Google AI',
        0,
        [0.25, 2, 1],
        ['Chats with the fast model', 'Limited image creation', '15 GB of storage']
      ),
      plan(
        'plus',
        'Google AI Plus',
        'More access to new and powerful features',
        4.99,
        [0.8, 8, 2],
        ['Higher limits in the Gemini app', 'More image creation', '400 GB of storage']
      ),
      plan(
        'pro',
        'Google AI Pro',
        'Higher access to new and powerful features',
        19.99,
        [4, 45, 3],
        ['The Pro models with higher limits', 'Canvas and larger uploads', '5 TB of storage']
      ),
      plan(
        'ultra',
        'Google AI Ultra',
        'The highest access to the best of Google AI',
        99.99,
        [null, 260, 99],
        [
          '5x higher limits than Google AI Pro',
          'Every model, including the most capable one',
          '20 TB of storage'
        ]
      )
    ]
  },
  grok: {
    id: 'grok',
    name: 'Grok',
    maker: 'xAI',
    labId: 'xai',
    host: 'grok.com',
    statusHost: 'status.x.ai',
    statusPart: /Grok/,
    merchant: 'xAI LLC',
    mailFrom: 'noreply@x.ai',
    disclaimer: 'Grok can make mistakes. Verify its outputs.',
    simulated: 'Simulated by Claude, not a real xAI model.',
    canvas: 'Preview',
    drawsPictures: true,
    plans: [
      plan(
        'free',
        'Free',
        'Limited AI usage',
        0,
        [0.2, 1.4, 1],
        ['Limited Chat requests', 'Limited image generation']
      ),
      plan(
        'plus',
        'Plus',
        'Everything in Free, and:',
        8,
        [1, 10, 2],
        ['Grok Chat', 'Image generation', 'Grok API access']
      ),
      plan(
        'premium',
        'Premium',
        'Everything in Plus, and:',
        30,
        [4, 40, 99],
        ['4x more usage compared to Plus', 'Latest Grok models', 'Make stunning AI images']
      ),
      plan(
        'super',
        'Super',
        'Everything in Premium, and:',
        100,
        [15, 150, 99],
        ['15x more usage compared to Plus', 'Higher usage limits', 'Faster responses at peak times']
      ),
      plan(
        'ultra',
        'Ultra',
        'Everything in Super, and:',
        200,
        [null, 500, 99],
        ['50x more usage compared to Plus', 'Highest usage limits', 'Priority access at peak times']
      )
    ]
  }
};
export const PRODUCT_LIST = Object.values(PRODUCTS);

/** Sold under another name, or only to a few customers. */
const NOT_ON_THE_MENU =
  /\b(pro|mythos|codex|chat|oss|open|gemma|mini|nano|lite|flash|fast|build|multi-agent|code|deep research)\b/i;

const cheapestFirst = (a: LabModel, b: LabModel): number =>
  a.outputPerMUsd - b.outputPerMUsd || indexOf(a.capability) - indexOf(b.capability);

/** The newest model of every line its maker has today, cheapest first. New ones appear by themselves. */
function lineup(own: LabModel[]): LabModel[] {
  const recent = own.filter((model) => model.releasedAt > clock.now() - 420 * DAY && !model.openWeights);
  const main = recent.filter((model) => !NOT_ON_THE_MENU.test(model.name));
  const lines = new Map<string, LabModel>();
  for (const model of (main.length ? main : recent).sort((a, b) => b.releasedAt - a.releasedAt)) {
    const { line } = lineOf(model.name);
    if (!lines.has(line)) lines.set(line, model);
  }
  const newest = Math.max(...[...lines.values()].map((model) => model.releasedAt));
  return [...lines.values()]
    .filter((model) => model.releasedAt > newest - 180 * DAY)
    .sort(cheapestFirst)
    .slice(-5);
}

/** The menu of a chat app: its maker's line-up, or what the head of the lab made of it. */
export function menuOf(productId: ProductId, models: LabModel[] = liveModels()): LabModel[] {
  const { labId } = PRODUCTS[productId];
  const { access, hidden } = rulesOf(productId);
  const own = models.filter((model) => model.labId === labId);
  const usual = lineup(own);
  // Whoever runs the lab said who gets these, whatever they are called.
  const chosen = own.filter((model) => access[model.id] && !usual.includes(model));
  return [...usual, ...chosen].filter((model) => !hidden.includes(model.id)).sort(cheapestFirst);
}

/**
 * What a plan includes: so many of the usual line-up from the cheapest up, and whatever was given to it by name. A
 * model the player hid, retired or released keeps or gets no place in that count, or Free would move up by one.
 */
export function includedIn(productId: ProductId, plan: Pick<Plan, 'id' | 'reach'>): LabModel[] {
  const { access, gone } = rulesOf(productId);
  const { labId } = PRODUCTS[productId];
  const released = new Set(Object.values(inside.get().models).flatMap(({ releasedAs }) => releasedAs ?? []));
  const places = lineup(
    allModels().filter(
      (model) =>
        model.labId === labId && !released.has(model.id) && (!model.retiredAt || gone.includes(model.id))
    )
  )
    .slice(0, Math.max(1, plan.reach))
    .map(({ id }) => id);
  return menuOf(productId).filter(({ id }) => access[id]?.includes(plan.id) ?? places.includes(id));
}

/** What a chat was started with may have been retired since: the newest of its line takes over. */
export function modelFor(
  productId: ProductId,
  wanted: string | undefined,
  allowed: number,
  /** With it, what was given to a plan by name counts as well. */
  planId = ''
): LabModel | undefined {
  const internal = internalById(wanted);
  // Only whoever runs the lab, and only until it has gone out: then the chat goes on with the released one.
  if (internal && internal.labId === PRODUCTS[productId].labId && chairOf(internal.labId)) {
    if (internal.state === 'inside' || internal.state === 'planned') return asModel(internal);
    if (internal.releasedAs) return modelFor(productId, internal.releasedAs, allowed, planId);
  }
  const included = includedIn(productId, { id: planId, reach: allowed });
  const same = included.find((model) => model.id === wanted);
  if (same) return same;
  const old = wanted ? allModels().find((model) => model.id === wanted) : undefined;
  return (
    (old && included.find((model) => lineOf(model.name).line === lineOf(old.name).line)) ||
    included.at(productId === 'claude' && allowed < 3 ? 1 : -1) ||
    included[0] ||
    // Nothing left for this plan: an app that answers nobody helps nobody, so they get the smallest one.
    menuOf(productId)[0]
  );
}

/** 'Claude Opus 5.6' is 'Opus 5.6' inside Claude. */
export const shortName = (productId: ProductId, name: string): string =>
  name.replace(
    productId === 'claude'
      ? /^Claude\s+/
      : productId === 'gemini'
        ? /^Gemini\s+/
        : productId === 'chatgpt'
          ? /^GPT-/
          : /^\0/,
    ''
  );
