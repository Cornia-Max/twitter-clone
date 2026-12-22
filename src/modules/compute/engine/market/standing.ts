import { usd } from '@/world/money';
import { liveMachines } from '../machines';
import { balanceNow } from './billing';
import { disputedCents } from './chargebacks';
import { POLICY, providerOf } from './providers';
import type { CloudProvider, Machine } from '@/contracts/compute';

/** What every cloud's terms forbid, by the name of the program. */
const FORBIDDEN = /\b(xmrig|ethminer|t-rex|nbminer|lolminer|cgminer|masscan|zmap|hashcat|hydra)\b/i;
const forbiddenOn = (machine: Machine): string | undefined =>
  [machine.startCommand ?? '', ...machine.load.map((l) => l.label)]
    .map((text) => FORBIDDEN.exec(text)?.[1])
    .find(Boolean);

/** What a provider holds against this customer, from its own records. */
export function grievances(provider: CloudProvider): string[] {
  const { noun } = POLICY[provider];
  const reversed = disputedCents(provider, 'reversed');
  const open = disputedCents(provider, 'open');
  const owed = balanceNow(provider);
  return [
    reversed && `${usd(reversed)} of card payments were taken back through the customer's bank`,
    open && `the customer disputes ${usd(open)} of card payments at their bank`,
    owed < -100 && `the balance is ${usd(Math.ceil(owed))} and nobody has paid it`,
    ...liveMachines().map((m) => {
      if (providerOf(m) !== provider) return false;
      const program = forbiddenOn(m);
      return program && `${noun} ${m.name} runs ${program}, which the terms of use forbid`;
    })
  ].filter((line): line is string => !!line);
}
