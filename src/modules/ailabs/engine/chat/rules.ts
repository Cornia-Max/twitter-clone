import { createSlice } from '@/kernel/slice';
import { PRODUCTS } from './products';
import type { Cents, Ms } from '@/contracts/common';
import type { Plan, Product, ProductId } from './products';

/** Parts of a chat app its maker can switch off for everybody. */
export type Feature = 'search' | 'artifacts' | 'pictures' | 'thinking' | 'files';

export interface PlanRule {
  monthlyCents?: Cents;
  yearlyCents?: Cents;
  tagline?: string;
  features?: string[];
  /** How much of the usage the plan promised at first: 2 is twice as much. */
  usage?: number;
}

/** What the head of the lab changed about its chat app. Nothing in here means: as it is in reality. */
export interface ProductRules {
  plans: Record<string, PlanRule>;
  /** What the maker tells the assistant before every chat, about tone and manner. */
  house: string;
  /** Instead of the greeting on the first screen. */
  welcome: string;
  /** A line across the top of the app. */
  banner: string;
  /** Colour of buttons and links, '#d97757'. */
  accent: string;
  off: Feature[];
  /** Models that are not offered in the app any more. The API still has them. */
  hidden: string[];
  /** Plans that get a model, where the player said so. Such a model is always on the menu. */
  access: Record<string, string[]>;
  /** Taken out of service by the player. They keep their place in the count of what a plan includes. */
  gone: string[];
  /** Shown as a preview. */
  preview: string[];
  /** Nobody can use the app, and this is what it says. */
  paused: { at: Ms; text: string } | null;
}

export const NO_RULES: ProductRules = {
  plans: {},
  house: '',
  welcome: '',
  banner: '',
  accent: '',
  off: [],
  hidden: [],
  access: {},
  gone: [],
  preview: [],
  paused: null
};

export const products = createSlice('ailabs_products', () => ({
  rules: {} as Partial<Record<ProductId, ProductRules>>
}));

export const rulesOf = (id: ProductId): ProductRules => products.get().rules[id] ?? NO_RULES;
export const useRules = (id: ProductId): ProductRules =>
  products.use((s) => ({ rules: s.rules[id] ?? NO_RULES })).rules;
export const changeRules = (id: ProductId, change: (rules: ProductRules) => void): void =>
  products.set((s) => {
    change((s.rules[id] ??= structuredClone(NO_RULES)));
  });
export const has = (id: ProductId, feature: Feature): boolean => !rulesOf(id).off.includes(feature);

const merged = new Map<ProductId, { rules: ProductRules; product: Product }>();
/** The product as it is in this world: what it is in reality, with what its head changed. */
export function productOf(id: ProductId): Product {
  const rules = rulesOf(id);
  const known = merged.get(id);
  if (known?.rules === rules) return known.product;
  const real = PRODUCTS[id];
  const product: Product = {
    ...real,
    drawsPictures: real.drawsPictures && !rules.off.includes('pictures'),
    plans: real.plans.map((plan): Plan => {
      const { usage = 1, ...rule } = rules.plans[plan.id] ?? {};
      return {
        ...plan,
        ...rule,
        perWindow: plan.perWindow === null ? null : plan.perWindow * usage,
        perWeek: plan.perWeek * usage
      };
    })
  };
  merged.set(id, { rules, product });
  return product;
}
