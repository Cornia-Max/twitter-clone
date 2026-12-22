import { startBilling } from './billing';
import { startSaving } from './document';
import { startHelpers } from './helpers';
import { startKernels } from './kernel';
import { settleColab, startRuntimes } from './runtimes';
import type { ModuleDef } from '@/contracts/module';
import type { Ms, Unsubscribe } from '@/contracts/common';

export const startColab = (): Unsubscribe[] => [
  ...[startSaving(), startRuntimes(), startKernels(), startHelpers(), startBilling()].flat()
];
/** Ends what has run out of time or units while nobody looks. */
export const colabTicks: NonNullable<ModuleDef['ticks']> = [{ everyMs: 30_000, run: () => settleColab() }];
export const colabCatchUp = (_from: Ms, _to: Ms): void => settleColab();
