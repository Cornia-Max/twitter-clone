import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { changeModel, modelById } from '../race/state';
import { chairOf } from './lab';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { OpenLicense } from '@/contracts/race';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The day has come on which a lab gives the weights of a model away. */
    'ailabs.open': { labId: Id; change: OpenChange };
  }
}

/** The head of a lab gives the weights of a model away that so far only runs with the lab. */
export interface OpenChange {
  kind: 'open_weights';
  modelId: string;
  license: OpenLicense;
  /** Whoever wants them leaves name and address first. */
  gated: boolean;
  /** The lab's own conditions, or what shall be said with it. */
  text: string;
  /** Later than now: planned for that day. */
  at?: Ms;
}

export const LICENSES: Record<OpenLicense, { name: string; means: string }> = {
  'apache-2.0': { name: 'Apache 2.0', means: 'Anybody may use, change and sell it, companies included.' },
  mit: { name: 'MIT', means: 'Anybody may do anything with it. The shortest licence there is.' },
  own: { name: 'Own terms', means: 'Free to use under conditions you write.' },
  research: { name: 'Research only', means: 'For study and tests. Nobody may earn money with it.' }
};

/** 'apache', 'MIT', 'only for research, no companies' … as people say it. */
export function licenseIn(text: string): OpenLicense | undefined {
  if (/apache/i.test(text)) return 'apache-2.0';
  if (/\bmit\b/i.test(text)) return 'mit';
  if (/research|non.?commercial|academic/i.test(text)) return 'research';
  if (/own (terms|licen)|condition|custom|communit/i.test(text)) return 'own';
  return undefined;
}

/** Files need a size, and the maker of a closed model never told it: dearer means larger. It is marked as made up. */
const sizeOf = (outputPerMUsd: number): number => Math.round(clamp(outputPerMUsd * 14, 4, 2000)) * 1e9;

/** Nine in the morning, that many days from now: when releases go out. */
export function morningIn(days: number): Ms {
  const day = new Date(clock.now() + Math.max(1, Math.round(days)) * DAY);
  return day.setHours(9, 0, 0, 0);
}

export const isLater = (change: OpenChange): boolean => (change.at ?? 0) > clock.now() + MINUTE;

export function openWords({ modelId, license, gated, text, at }: OpenChange): string {
  const model = modelById(modelId);
  if (!model || model.openWeights) return '';
  const terms =
    license === 'own'
      ? 'under terms of its maker'
      : license === 'research'
        ? 'for research only'
        : `under ${LICENSES[license].name}`;
  const day =
    at && isLater({ at } as OpenChange)
      ? `On ${new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' })} the`
      : 'The';
  const said = license === 'own' && text ? ` The conditions: ${text}` : '';
  return `${day} weights of ${model.name} are given away ${terms}: anybody can download them from Hugging Face and run the model without ${gated ? 'paying its maker, after leaving a name and an address' : 'asking its maker'}.${said} Copies cannot be called back.`;
}

const planKey = (modelId: string): string => `ailabs.open:${modelId}`;

/** The day that was set for a model, and on what terms. */
export function plannedOpening(modelId: string): { at: Ms; change: OpenChange } | undefined {
  const task = pendingTasks('ailabs.open').find(({ payload }) => payload.change.modelId === modelId);
  return task && { at: task.at, change: task.payload.change };
}

/** Until the day has come it can be called off. */
export function callOffOpening(labId: Id, modelId: string): boolean {
  const model = modelById(modelId);
  if (!model || !plannedOpening(modelId)) return false;
  cancelTask(planKey(modelId));
  const companyId = chairOf(labId)?.companyId;
  record({
    text: `${playerName()} called it off: the weights of ${model.name} are not given away on the day that was set.`,
    who: companyId ? [companyId] : [],
    weight: 0.3
  });
  return true;
}

export function openNow(labId: Id, change: OpenChange): void {
  const model = modelById(change.modelId);
  if (!model || model.openWeights) return;
  if (isLater(change))
    return void schedule(
      'ailabs.open',
      { labId, change: { ...change, at: undefined } },
      { at: change.at!, key: planKey(model.id) }
    );
  // Done before the day that was set for it.
  cancelTask(planKey(model.id));
  changeModel(model.id, {
    openWeights: true,
    license: change.license,
    ...(!model.params && { params: sizeOf(model.outputPerMUsd) }),
    at: clock.now()
  });
  const opened = modelById(model.id);
  if (opened)
    bus.emit('race.opened', {
      model: opened,
      license: change.license,
      gated: change.gated,
      text: change.text
    });
}

export const startOpening = (carry: (labId: Id, changes: OpenChange[]) => void): Unsubscribe =>
  onTask('ailabs.open', ({ labId, change }) => {
    if (chairOf(labId)) carry(labId, [change]);
  });
