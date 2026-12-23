import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { companyAddress, mailboxIdOf, roleIn } from '@/world/inname';
import { liquidCents } from '@/world/money';
import { officeKnown } from '@/world/offices';
import { orgOf } from '@/world/orgs';
import { getPlayer, playerName } from '@/world/player';
import { activeSeat } from '@/world/seats';
import type { Role } from '@/world/inname';
import type { EmailAddress } from '@/contracts/comms';
import type { Cents } from '@/contracts/common';
import type { Pursuit } from './state';

/** Who buys: the player for themselves, or a company they run, with its money and in its name. */

type Bought = Pick<Pursuit, 'buyer'>;

export const buyerRole = ({ buyer }: Bought): Role | null => roleIn(buyer?.companyId);
export const buyerName = ({ buyer }: Bought): string => buyer?.name ?? playerName();
/** For the other side, which talks with a person: 'Alex Rivera for Anthropic'. */
export const buyerPerson = ({ buyer }: Bought): string =>
  buyer ? `${playerName()} for ${buyer.name}` : playerName();

/** What the buyer can spend today. */
export const purse = ({ buyer }: Bought): Cents =>
  buyer ? Math.max(0, tryService('hq')?.cash(buyer.companyId) ?? 0) : liquidCents();

/** Where letters about the deal go, and from where the player writes them. */
export const buyerMail = ({ buyer }: Bought): EmailAddress | undefined =>
  (buyer && companyAddress(buyer.companyId)) || undefined;
export const buyerSends = (p: Bought): { from?: EmailAddress; accountId?: string } => {
  const from = buyerMail(p);
  return from && p.buyer ? { from, accountId: mailboxIdOf(p.buyer.companyId) } : {};
};

export function buyerCountry({ buyer }: Bought): string {
  const actor = buyer && getActor(buyer.companyId);
  if (!buyer) return getPlayer()?.home.countryCode ?? 'US';
  return officeKnown(buyer.companyId)?.place.countryCode ?? (actor && orgOf(actor)?.country) ?? 'US';
}

/** The board of the buyer has to agree above what its head may decide alone. */
export function ownBoard(p: Bought & Pick<Pursuit, 'agreedCents'>): string | undefined {
  const role = buyerRole(p);
  return role?.seated && (p.agreedCents ?? 0) > role.aloneCents ? `Board of ${role.name}` : undefined;
}

/** What the head has to ask for before this price binds anybody, and whether the board has said yes to it already. */
export const boardNeeded = (p: Bought, cents: Cents): boolean => !!ownBoard({ ...p, agreedCents: cents });
export const boardAgreed = ({ board }: Pick<Pursuit, 'board'>, cents: Cents): boolean =>
  !!board &&
  (board.status === 'approved' || board.status === 'conditions') &&
  cents <= (board.limitCents ?? board.cents);

/** The board as the people it consists of, for the one question whether it agrees. */
export function boardCard(p: Bought): string {
  const seat = p.buyer && activeSeat(p.buyer.companyId);
  if (!seat) return '';
  return [
    `Its members: ${seat.board
      .map(
        ({ id, role, interest, trust, view }) =>
          `${getActor(id)?.name} (${role}), wants ${interest}, trust in the head ${Math.round(trust * 100)} of 100: "${view}"`
      )
      .join('; ')}`,
    `What it expects of the head: ${seat.goals.join('; ')}`,
    `The company from the inside:\n${tryService('hq')?.facts(seat.companyId) ?? ''}`
  ].join('\n');
}
