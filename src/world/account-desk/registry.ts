import { accountsOf } from '../accounts';
import { customerDesk } from '../desks';
import { orgOf } from '../orgs';
import { homeOf } from './files';
import type { AccountDesk } from '@/contracts/account-desk';
import type { Ability, Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';

const open = new Map<string, AccountDesk>();

/** An app tells what the staff of its company sees about the player's account there and can change in it. */
export function openAccountDesk(desk: AccountDesk): Unsubscribe {
  open.set(desk.service, desk);
  return () => {
    if (open.get(desk.service) === desk) open.delete(desk.service);
  };
}

/** The product of this organisation on the player's phone, if there is one. */
export function productOf(actor: Actor): AccountDesk | undefined {
  const hosts = [homeOf(actor), orgOf(actor)?.domain].filter(Boolean) as string[];
  return [...open.values()].find(({ domains }) =>
    hosts.some((host) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`)))
  );
}
/** Whether bigger orders there go through papers of the product itself instead of a contract the two sides write. */
export const hasOwnPapers = (actor: Actor): boolean => !!productOf(actor)?.instead?.includes('send_contract');
export const productNamed = (service: string): AccountDesk | undefined => open.get(service);

const words = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}@.]+/gu, '');

/** What a desk does when somebody writes: it types the address, the company or the handle into the search field. */
export function findAccount(desk: AccountDesk, hints: string[]): SimAccount | undefined {
  const own = desk.find?.(hints);
  if (own) return own;
  const all = accountsOf(desk.service);
  const wanted = hints.map(words).filter((hint) => hint.length > 2);
  return all.find((account) =>
    [account.email, account.username, account.displayName, account.data?.company]
      .filter((value): value is string => typeof value === 'string' && value.length > 2)
      .some((value) => wanted.some((hint) => hint.includes(words(value))))
  );
}

/** What support can do anyway, for when the company turns to the account by itself. */
export const supportChanges = (actor: Actor): Ability[] => customerDesk(actor)?.abilities ?? [];
