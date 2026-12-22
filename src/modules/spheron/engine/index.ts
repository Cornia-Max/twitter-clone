import { MINUTE } from '@/kernel/clock';
import { checkAlerts } from './alerts';
import { startApi } from './api/server';
import { openSpheronDesk } from './desk';
import { watchInstances } from './instances';
import { watchInvites } from './invites';
import { startIssuer } from './issuer';
import { startReservations } from './reserve';
import { runPending, watchStartups } from './startup';
import { startSupport } from './support';
import type { ModuleDef } from '@/contracts/module';

export function start(): () => void {
  const stops = [
    watchInstances(),
    watchStartups(),
    ...watchInvites(),
    ...startSupport(),
    ...startApi(),
    ...startIssuer(),
    ...startReservations(),
    openSpheronDesk()
  ];
  return () => stops.forEach((stop) => stop());
}

export const ticks: ModuleDef['ticks'] = [
  { everyMs: MINUTE, run: runPending },
  { everyMs: 10 * MINUTE, run: () => void checkAlerts() }
];
export const catchUp: ModuleDef['catchUp'] = async () => {
  await checkAlerts();
};
