import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { agreements } from '@/world/agreements';
import { grantPowers } from '@/world/powers';
import { contractAbility } from './ability';
import { startAutopilotContracts } from './autopilot';
import { startClaims } from './claims';
import { startAdverts } from './advert';
import { creditsWaitAt, grantCredits, redeemGrants } from './deliver';
import { onDraft } from './draft';
import { startEnvelopes } from './envelopes';
import { openNvidia } from './nvidia';
import { startOutgoing } from './outgoing';
import { partners, startPartners } from './partners';
import { startPerforming } from './perform';
import { contractPowers } from './powers';
import { startWatching } from './watch';
import type { Unsubscribe } from '@/contracts/common';

/** Public contracts are part of what everybody could know about the player. */
const brief = (): string | null => {
  const open = Object.values(agreements.get().items)
    .filter(
      ({ status, confidential, kind }) => status === 'signed' && !confidential && kind === 'partnership'
    )
    .slice(0, 4);
  return open.length
    ? `Partners of the player: ${open.map(({ counterpartyName, title }) => `${counterpartyName} ("${title}")`).join(', ')}.`
    : null;
};

export function startDeals(): Unsubscribe[] {
  provide('deals', { contractAbility, partners, grantCredits, creditsWaitAt });
  contributeBrief('deals', brief);
  redeemGrants();
  return [
    grantPowers('deals', contractPowers),
    openNvidia(),
    startAutopilotContracts(),
    onDraft(),
    ...startEnvelopes(),
    ...startPartners(),
    ...startClaims(),
    ...startPerforming(),
    ...startWatching(),
    ...startAdverts(),
    ...startOutgoing()
  ];
}
