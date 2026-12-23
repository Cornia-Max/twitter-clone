import { autopilot, dayKey, spentOn, sumOf } from '@/world/autopilot';
import { clock } from '@/kernel/clock';
import { usd } from '@/world/money';

/** One line about it, for the row that leads there. */
export function useAutopilotLine(companyId: string): string {
  return autopilot.use((s) => {
    const pilot = s.pilots[companyId];
    if (!pilot?.on) return pilot?.parting ? 'Stopped' : 'Off. Turn it on and it answers and decides for you';
    const open = s.asks.filter((a) => a.companyId === companyId && a.status === 'open').length;
    if (open) return `On. ${open} ${open === 1 ? 'question waits' : 'questions wait'} for you`;
    if (pilot.quiet) return 'On, but waiting';
    const { decided } = sumOf(companyId, dayKey(clock.now()), s);
    return `On. ${decided} decided today, ${usd(spentOn(companyId, undefined, s.log))} spent`;
  });
}
