import { useEffect } from 'react';
import { openApp } from '@/os/api';
import { SimMark } from '@/ui/sim-mark';
import { includedIn, menuOf, modelFor, shortName } from '../../engine/chat/products';
import { planOf } from '../../engine/chat/plans';
import { rulesOf } from '../../engine/chat/rules';
import { editDesk, setPrefs } from '../../engine/chat/store';
import { castInside, castKey, needsCast, whyNot, working } from '../../engine/inside/cast';
import { useChair } from '../../engine/inside/lab';
import { asModel, inside, internalsOf } from '../../engine/inside/state';
import { race } from '../../engine/race/state';
import { useMoney } from './money';
import { useApp } from './app';
import type { BrainProblem } from '@/brain';
import type { LabModel } from '@/contracts/race';
import type { MenuEntry } from '@/ui/menu';

const PURPOSES = [
  'Fastest for quick answers',
  'Most efficient for everyday tasks',
  'For complex tasks',
  'For your toughest challenges'
];

/** What only the head of the lab finds in the menu. */
interface Inside {
  labId: string;
  maker: string;
  models: LabModel[];
  state: 'busy' | BrainProblem | undefined;
}
export interface Choice {
  models: LabModel[];
  current: LabModel | undefined;
  included: (model: LabModel) => boolean;
  /** Not everything on the menu is in the plan. */
  more: boolean;
  preview: (model: LabModel) => boolean;
  name: (model: LabModel) => string;
  pick: (model: LabModel) => void;
  inside: Inside | null;
}

/** The unreleased models, for whoever runs the lab. The first look at them has them introduced. */
function useInside(): Inside | null {
  const { product, account } = useApp();
  const { labId, maker } = product;
  const chair = useChair(labId);
  const { models } = inside.use((s) => ({ models: s.models }));
  const state = working.use((s) => ({ state: s.by[castKey(labId)] })).state;
  const missing = !!chair && !!account && !state && needsCast(labId);
  useEffect(() => {
    if (missing) void castInside(labId);
  }, [missing, labId]);
  if (!chair || !account) return null;
  return { labId, maker, state, models: internalsOf(labId, models).flatMap((model) => asModel(model) ?? []) };
}

/** The models of this app, the one that answers next, and how many of them the plan includes. */
export function useModels(): Choice {
  const { product, desk, chat, go } = useApp();
  race.use((s) => s);
  useMoney();
  const internals = useInside();
  const plan = planOf(product.id);
  const models = menuOf(product.id);
  const inPlan = includedIn(product.id, plan);
  const { preview } = rulesOf(product.id);
  const included = (model: LabModel): boolean =>
    inPlan.includes(model) || !!internals?.models.includes(model);
  return {
    models,
    included,
    more: inPlan.length < models.length,
    preview: ({ id }) => preview.includes(id),
    current: modelFor(product.id, chat?.modelId ?? desk.prefs.modelId, plan.reach, plan.id),
    name: (model) => shortName(product.id, model.name),
    pick: (model) => {
      if (!included(model)) return go('upgrade');
      setPrefs(desk.key, { modelId: model.id });
      if (chat) editDesk(desk.key, ({ chats }) => void (chats[chat.id].modelId = model.id));
    },
    inside: internals
  };
}

/** One that was planned in this world says what it was made for; the others say where they stand among each other. */
export const purposeOf = (models: LabModel[], model: LabModel): string =>
  Object.values(inside.get().models).find(({ releasedAs }) => releasedAs === model.id)?.launch?.purpose ??
  PURPOSES[
    models.length < 3 ? models.indexOf(model) + 1 : Math.min(models.indexOf(model), PURPOSES.length - 1)
  ];

const row = (
  { name, current }: Choice,
  model: LabModel,
  select: (model: LabModel) => void,
  more: { description: string; hint?: string }
): MenuEntry => ({
  label: (
    <span className='flex items-center gap-1.5'>
      {name(model)} <SimMark provenance={model.provenance} />
    </span>
  ),
  checked: model.id === current?.id,
  onSelect: () => select(model),
  ...more
});

const insideItems = (choice: Choice, select: (model: LabModel) => void): MenuEntry[] => {
  const { inside: list } = choice;
  if (!list) return [];
  const { labId, maker, models, state } = list;
  return [
    'divider',
    {
      label: <span className='font-medium'>Internal</span>,
      description: `Invented by this game. It says nothing about what ${maker} is really working on.`,
      onSelect: () => openApp('lab', `/${labId}/models`)
    },
    ...models.map((model) => row(choice, model, select, { description: model.blurb })),
    state === 'busy' && !models.length
      ? { label: 'Asking the teams what they have…', disabled: true, onSelect: () => {} }
      : state && state !== 'busy' && !models.length
        ? { label: 'Ask the teams again', description: whyNot(state), onSelect: () => void castInside(labId) }
        : null,
    models.length > 0 && {
      label: 'What the teams say, and letting one out',
      onSelect: () => openApp('lab', `/${labId}/models`)
    }
  ];
};

/** Best first, as in all of these menus. What the plan does not include leads to the plans. */
export const modelItems = (choice: Choice, select: (model: LabModel) => void = choice.pick): MenuEntry[] => [
  ...[...choice.models].reverse().map((model) => {
    const open = choice.included(model);
    return row(choice, model, open ? select : choice.pick, {
      description: choice.preview(model) ? 'Preview' : purposeOf(choice.models, model),
      hint: open ? undefined : 'Upgrade'
    });
  }),
  ...insideItems(choice, select)
];
