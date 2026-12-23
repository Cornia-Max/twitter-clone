import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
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

/** How large it is said to be. A maker who never said so before has to, once everybody can count: dearer means larger. */
const sizeOf = (outputPerMUsd: number): number => Math.round(clamp(outputPerMUsd * 14, 4, 2000)) * 1e9;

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

export function openNow(labId: Id, change: OpenChange): void {
  const model = modelById(change.modelId);
  if (!model || model.openWeights) return;
  if (isLater(change))
    return void schedule(
      'ailabs.open',
      { labId, change: { ...change, at: undefined } },
      { at: change.at!, key: `ailabs.open:${model.id}` }
    );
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
