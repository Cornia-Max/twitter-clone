import { clock, DAY } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { player } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { arrears, coming, followLeases, pay, payByItself, published } from './billing';
import { followCompany } from './civic';
import { openDesks } from './desk';
import { settleIn } from './dwelling';
import { catchUpPower, cutOff, followSupply, lookAround, outage } from './power';
import { followContracts } from './property';
import { homeAccount, local, providerOf } from './state';
import { castTown, followNeighbourhood, townPowers } from './town';
import { homeEnergy } from './usage';
import type { Ms, Unsubscribe } from '@/contracts/common';

/** One line about the street, for whoever looks around. */
function brief(): string | undefined {
  const { dwelling, petitions, premises } = local.get();
  if (!dwelling) return undefined;
  const now = clock.now();
  const down = outage();
  const going = petitions.findLast(({ answeredAt, at }) => !answeredAt && now - at < 20 * DAY);
  return [
    down && `There is a power outage in the player's neighbourhood (${down.cause}).`,
    going && `A petition is going round in the player's neighbourhood: ${going.demand}`,
    premises.length > 0 &&
      `The player rents: ${premises.map(({ kind, address }) => `${kind} at ${address}`).join('; ')}.`
  ]
    .filter(Boolean)
    .join(' ');
}

export function startLocal(): Unsubscribe[] {
  provide('local', {
    bills: () =>
      local
        .get()
        .bills.filter(({ replaced }) => !replaced)
        .map(published)
        .sort((a, b) => b.issuedAt - a.issuedAt),
    pay,
    coming: (until) => coming(until),
    arrears: () => arrears(),
    payByItself,
    cutOff,
    outage,
    premises: () => local.get().premises,
    provider: (kind) => {
      const account = homeAccount(kind);
      const company = account && providerOf(account);
      return (
        company && {
          name: company.name,
          website: `https://${company.domain}`,
          phone: company.phone,
          email: company.mail
        }
      );
    },
    homeEnergy
  });
  contributeBrief('local', brief);
  openDesks();
  const accounts = local.subscribe(openDesks);
  return [
    accounts,
    grantPowers('local', townPowers),
    followLeases(),
    followContracts(),
    followSupply(),
    followNeighbourhood(),
    followCompany(),
    player.subscribe((state, before) => void (state.me !== before.me && settleIn()))
  ];
}

export function tick(now: Ms): void {
  if (!local.get().dwelling) void settleIn(now);
  lookAround(now);
  void castTown(now);
}

export { catchUpPower as settle };
