import { clock, DAY } from '@/kernel/clock';
import { includedIn, modelFor } from '../chat/products';
import { productOf } from '../chat/rules';
import { labEntry } from '../race/labs';
import { liveModels, modelById } from '../race/state';
import { productOfLab } from './launch';
import { inside } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Plan, Product } from '../chat/products';

/*
 * Where people write to a lab's models. Four labs have a chat app in this phone; the others have one out there under a
 * name of its own, and a lab without one still has a page on which its models can be tried.
 */

/** What the other labs call theirs. */
const APPS: Record<Id, string> = {
  meta: 'Meta AI',
  deepseek: 'DeepSeek',
  mistral: 'Le Chat',
  qwen: 'Qwen Chat',
  moonshot: 'Kimi',
  zai: 'Z.ai',
  perplexity: 'Perplexity',
  tencent: 'Yuanbao',
  bytedance: 'Doubao',
  minimax: 'MiniMax Agent'
};

export interface ChatApp {
  name: string;
  /** What people have there, the free one first. */
  plans: { id: string; name: string; free: boolean; plan?: Plan }[];
  /** Only where the app is one of this phone. */
  product?: Product;
}

export function chatAppOf(labId: Id): ChatApp {
  const own = productOfLab(labId);
  if (own) {
    const product = productOf(own.id);
    return {
      name: product.name,
      plans: product.plans.map((plan) => ({
        id: plan.id,
        name: plan.name,
        free: plan.monthlyCents === 0,
        plan
      })),
      product
    };
  }
  const lab = labEntry(labId)?.name ?? '';
  return APPS[labId]
    ? {
        name: APPS[labId],
        plans: [
          { id: 'free', name: 'Free', free: true },
          { id: 'paid', name: 'Paid', free: false }
        ]
      }
    : {
        name: `the page of ${lab} on which anybody can try its models`,
        plans: [{ id: 'free', name: 'Free', free: true }]
      };
}

/** Models made for one trade: what they are for, and that nobody meets them by chance. */
export const madeForOne = (labId: Id): { model: LabModel; purpose: string }[] => {
  const launches = Object.values(inside.get().models).filter(
    ({ releasedAs, launch }) => releasedAs && launch
  );
  return liveModels()
    .filter((model) => model.labId === labId)
    .flatMap((model) => {
      const purpose = launches.find(({ releasedAs }) => releasedAs === model.id)?.launch?.purpose;
      // A name without a number is one of a kind: 'Claude Law', not the next 'Claude Opus'.
      return purpose && (!/\d/.test(model.name) || /\b(law|med|medicine|edge|phones)$/i.test(model.name))
        ? [{ model, purpose }]
        : [];
    });
};

/** What answered somebody on this plan at that moment, unless they had chosen something special. */
export function everydayModel(labId: Id, planId: string, at: Ms): LabModel | undefined {
  const app = chatAppOf(labId);
  const special = new Set(madeForOne(labId).map(({ model }) => model.id));
  const usual = (model: LabModel): boolean => model.releasedAt <= at && !special.has(model.id);
  const chosen = app.plans.find(({ id }) => id === planId) ?? app.plans[0];
  if (app.product && chosen?.plan) {
    const first = modelFor(app.product.id, undefined, chosen.plan.reach, chosen.plan.id);
    if (first && usual(first)) return first;
    return includedIn(app.product.id, chosen.plan).filter(usual).at(-1) ?? first;
  }
  const own = liveModels()
    .filter((model) => model.labId === labId && usual(model) && model.releasedAt > at - 400 * DAY)
    .sort((a, b) => b.outputPerMUsd - a.outputPerMUsd || b.releasedAt - a.releasedAt);
  // Whoever pays nothing gets one from the lower half.
  return chosen?.free ? (own[Math.ceil(own.length / 2)] ?? own.at(-1)) : own[0];
}

/** Whether somebody on this plan could have opened it at that moment. */
export function hadIt(labId: Id, planId: string, modelId: Id, at: Ms = clock.now()): boolean {
  const model = modelById(modelId);
  if (!model || model.releasedAt > at) return false;
  const app = chatAppOf(labId);
  const plan = app.plans.find(({ id }) => id === planId)?.plan;
  return !app.product || !plan || includedIn(app.product.id, plan).some(({ id }) => id === modelId);
}
