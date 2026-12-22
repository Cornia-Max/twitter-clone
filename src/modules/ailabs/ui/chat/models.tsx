import { SimMark } from '@/ui/sim-mark';
import { menuOf, modelFor, shortName } from '../../engine/chat/products';
import { planOf } from '../../engine/chat/plans';
import { editDesk, setPrefs } from '../../engine/chat/store';
import { race } from '../../engine/race/state';
import { useMoney } from './money';
import { useApp } from './app';
import type { LabModel } from '@/contracts/race';
import type { MenuEntry } from '@/ui/menu';

const PURPOSES = [
  'Fastest for quick answers',
  'Most efficient for everyday tasks',
  'For complex tasks',
  'For your toughest challenges'
];

export interface Choice {
  models: LabModel[];
  current: LabModel | undefined;
  reach: number;
  name: (model: LabModel) => string;
  pick: (model: LabModel) => void;
}
/** The models of this app, the one that answers next, and how many of them the plan includes. */
export function useModels(): Choice {
  const { product, desk, chat, go } = useApp();
  race.use((s) => s);
  useMoney();
  const models = menuOf(product.id);
  const { reach } = planOf(product.id);
  return {
    models,
    reach,
    current: modelFor(product.id, chat?.modelId ?? desk.prefs.modelId, reach),
    name: (model) => shortName(product.id, model.name),
    pick: (model) => {
      if (models.indexOf(model) >= reach) return go('upgrade');
      setPrefs(desk.key, { modelId: model.id });
      if (chat) editDesk(desk.key, ({ chats }) => void (chats[chat.id].modelId = model.id));
    }
  };
}

export const purposeOf = (models: LabModel[], model: LabModel): string =>
  PURPOSES[
    models.length < 3 ? models.indexOf(model) + 1 : Math.min(models.indexOf(model), PURPOSES.length - 1)
  ];

/** Best first, as in all of these menus. What the plan does not include leads to the plans. */
export const modelItems = (
  { models, current, reach, name, pick }: Choice,
  select: (model: LabModel) => void = pick
): MenuEntry[] =>
  [...models].reverse().map((model) => ({
    label: (
      <span className='flex items-center gap-1.5'>
        {name(model)} <SimMark provenance={model.provenance} />
      </span>
    ),
    description: purposeOf(models, model),
    checked: model === current,
    hint: models.indexOf(model) >= reach ? 'Upgrade' : undefined,
    onSelect: () => (models.indexOf(model) >= reach ? pick(model) : select(model))
  }));
