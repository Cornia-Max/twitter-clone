import { getActor } from '../actors';
import { agreements } from '../agreements';
import { companies } from '../company';
import { ownHost } from '../desks';
import { whoIsCalled } from '../deeds';
import { controls } from '../holdings';
import { findOrg, orgActor, orgOf, ORGS } from '../orgs';
import { getPlayer, playerName } from '../player';
import { tryService } from '@/kernel/services';
import { accountsOf } from '../accounts';
import {
  bondsBetween,
  channelsOf,
  hostsOf,
  partsOf,
  PRODUCTS,
  productsOf,
  sameHouse,
  speaksFor,
  SUPPLIERS,
  TIES
} from './ties';
import type { Id } from '@/contracts/common';
import type {} from '@/contracts/web';
import type { GripId, Target } from './types';
import type { Supplier, Tie } from './ties';

/* What somebody holds, over whom. Everybody has only what follows from what they really are: a bakery has nothing. */

export const ME = 'player';

/** Where somebody is at home on the internet. That is how the table of who depends on whom knows them. */
export function domainOf(id: Id): string | undefined {
  const own = companies.get().items[id];
  if (own) return own.domain?.toLowerCase();
  const actor = getActor(id);
  return (actor && orgOf(actor)?.domain) ?? ownHost(actor?.website ?? '') ?? undefined;
}
export const nameOf = (id: Id): string =>
  id === ME ? playerName() : (companies.get().items[id]?.name ?? getActor(id)?.name ?? 'Somebody');

/** The player decides for them. */
export const isMine = (id: Id): boolean => id === ME || controls(id) || !!companies.get().items[id];

/** The part of a house that decides about a lever, as its notices are signed. */
const ASKED: Partial<Record<GripId, string>> = {
  sign_in: 'google.com',
  store_app: 'google.com',
  search: 'google.com',
  safe_browsing: 'google.com',
  mail: 'google.com',
  video: 'youtube.com',
  ios_app: 'apple.com',
  x_account: 'x.com',
  x_links: 'x.com'
};
/** Whoever owns the thing itself, so that its notices are signed by the right one. */
export const keeperOf = (grip: GripId, by: Id): string => {
  const domain = domainOf(by);
  const parts = domain ? partsOf(domain) : [];
  const keeper = ASKED[grip];
  return keeper && parts.includes(keeper) ? keeper : (domain ?? '');
};

export interface Reach {
  grip: GripId;
  target: Target;
}

/** The account of the player that belongs to one of their suppliers. */
export const accountKey = (id: Id): string => `account:${id}`;
export const supplierOf = (service: string): Supplier | undefined =>
  SUPPLIERS.find((one) => one.service === service);

/** What a company the player founded, or the player alone, really has at `parts`: read from their accounts. */
function atSuppliers(parts: string[], on: Id): Reach[] {
  // Accounts belong to the player and work for the one company they have in front of them.
  const { items, currentId } = companies.get();
  if (on !== (currentId && items[currentId] ? currentId : ME)) return [];
  const out: Reach[] = SUPPLIERS.filter(({ by }) => parts.includes(by)).flatMap((supplier) => {
    const [account] = accountsOf(supplier.service);
    if (!account || (supplier.grip === 'payouts' && !tryService('billing')?.ready())) return [];
    const thing = supplier.thing
      .replace('@', account.username ? `@${account.username}` : '')
      .replace(/ +/g, ' ');
    const keys = [accountKey(account.id)];
    if (supplier.grip === 'x_account' && account.username) keys.push(account.username);
    return [{ grip: supplier.grip, target: { id: on, name: nameOf(on), thing, keys, why: thing } }];
  });
  for (const { name, registrar } of tryService('web')?.domains() ?? []) {
    const seller =
      findOrg(registrar.replace(/,? Inc\.?$/, ''))?.domain ?? `${plain(registrar).split(' ')[0]}.com`;
    if (parts.includes(seller))
      out.push({
        grip: 'domain',
        target: { id: on, name: nameOf(on), thing: name, keys: [name], why: name }
      });
  }
  return out;
}

const named = (thing: string, name: string): Target => ({ id: '', name, thing, keys: [] });

/** 'a, b and c' */
export const list = (words: string[]): string =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** What the places ask by. A site is found by its address, a repository by who keeps it and whose it is. */
function keysOf({ by, grip, on }: Tie, whole: string): string[] {
  if (grip === 'repo') return [`${by}/${on}`, ...(whole !== on ? [`${by}/${whole}`] : [])];
  if (grip === 'site') return hostsOf(on);
  return [on];
}

/** Everything `by` could hold back from one other, found without asking anybody. */
export function reachOver(by: Id, on: Id): Reach[] {
  if (by === on) return [];
  const mine = domainOf(by);
  const parts = mine ? partsOf(mine) : [];
  const name = nameOf(on);
  const theirs = domainOf(on);
  if (mine && theirs && sameHouse(mine, theirs)) return [];
  const out: Reach[] = [];
  const add = (grip: GripId, thing: string, keys: string[], why?: string): void => {
    if (!out.some((one) => one.grip === grip && one.target.thing === thing))
      out.push({
        grip,
        target: { ...named(thing, name), id: on, keys: [...new Set(keys)], ...(why && { why }) }
      });
  };
  const holds = (grip: GripId): boolean => parts.includes(ASKED[grip]!);
  const theirParts = theirs ? partsOf(theirs) : [];
  const sells = theirs ? productsOf(theirs) : [];
  for (const product of sells) {
    if (product.service && holds('sign_in')) add('sign_in', product.name, [product.service, product.host]);
    if (!product.service && holds('sign_in')) add('sign_in', product.name, [product.host]);
    if (holds('store_app')) add('store_app', product.name, [product.app ?? product.host]);
    if (holds('ios_app')) add('ios_app', product.name, [product.app ?? product.host]);
  }
  for (const tie of TIES)
    if (parts.includes(tie.by) && theirParts.includes(tie.on))
      add(tie.grip, tie.thing, keysOf(tie, theirs ?? tie.on), tie.thing);
  if (theirs) {
    const hosts = hostsOf(theirs);
    const said = list(hosts.slice(0, 3));
    if (holds('search')) add('search', said, hosts);
    if (holds('safe_browsing')) add('safe_browsing', said, hosts);
    if (holds('mail')) add('mail', `mail from ${theirs}`, hosts);
    if (holds('x_links')) add('x_links', said, hosts);
    const org = findOrg(theirs);
    if (org?.x && holds('x_account')) add('x_account', `@${org.x}`, [org.x]);
    if (org && holds('video'))
      add('video', org.name, [
        theirs,
        org.name,
        org.name.replace(/\s+/g, ''),
        ...(org.x ? [org.x] : []),
        ...channelsOf(theirs)
      ]);
  }
  if (on === ME || companies.get().items[on])
    for (const { grip, target } of atSuppliers(parts, on)) add(grip, target.thing, target.keys, target.why);
  // Whoever signed something with the player's company waits for what was promised there.
  for (const one of Object.values(agreements.get().items))
    if (
      one.status === 'signed' &&
      ((one.companyId === by && one.counterpartyId === on) ||
        (one.counterpartyId === by && one.companyId === on)) &&
      one.obligations.some(
        (duty) => !duty.metAt && duty.by === (one.companyId === by ? 'player' : 'counterparty')
      )
    )
      add('contract', one.title, [one.id], `the contract "${one.title}"`);
  return out;
}

/** Whether they hold anything at all that somebody else needs. */
export function hasGrip(id: Id): boolean {
  const domain = domainOf(id);
  const parts = domain ? partsOf(domain) : [];
  return (
    Object.values(ASKED).some((owner) => parts.includes(owner)) ||
    TIES.some(({ by }) => parts.includes(by)) ||
    Object.values(agreements.get().items).some(
      (one) =>
        one.status === 'signed' &&
        one.companyId === id &&
        one.obligations.some((duty) => duty.by === 'player' && !duty.metAt)
    )
  );
}

/** Those somebody has the most to do with: named in the table one way or the other. */
export function neighbours(id: Id): Id[] {
  const domain = domainOf(id);
  const own = domain ? partsOf(domain) : [];
  const near = new Set<string>();
  for (const { by, on } of TIES) {
    if (own.includes(by)) near.add(on);
    if (own.includes(on)) near.add(by);
  }
  if (Object.values(ASKED).some((owner) => own.includes(owner)))
    for (const { domain: other } of PRODUCTS) near.add(other);
  else if (domain) for (const owner of ['google.com', 'apple.com', 'x.com']) near.add(owner);
  const ids = [...near].map(speaksFor).flatMap((other) => {
    const org = findOrg(other);
    return org && !(domain && sameHouse(domain, other)) ? [orgActor(org).id] : [];
  });
  for (const one of Object.values(agreements.get().items))
    if (one.status === 'signed') {
      if (one.companyId === id) ids.push(one.counterpartyId);
      if (one.counterpartyId === id && one.companyId) ids.push(one.companyId);
    }
  // Whoever supplies the player's own company knows it as a customer, and the company knows them.
  const founded = companies.get().currentId ?? ME;
  if (id === founded || companies.get().items[id]) {
    for (const { service, by } of SUPPLIERS) {
      const org = accountsOf(service).length ? findOrg(by) : undefined;
      if (org) ids.push(orgActor(org).id);
    }
  } else if (!isMine(id) && reachOver(id, founded).length) ids.push(founded);
  return [...new Set(ids)].filter((other) => other !== id);
}

/** What stands between two of them, one fact a line. */
export const bondsOf = (a: Id, b: Id): string[] => {
  const [x, y] = [domainOf(a), domainOf(b)];
  return x && y ? bondsBetween(x, y) : [];
};

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim();

/** Whoever somebody means: 'claude.ai', 'Claude', 'Anthropic', a company of the player's. The longest name wins. */
export function meantBy(text: string, not?: Id): Id | undefined {
  const said = ` ${plain(text)} `;
  const found: { id: () => Id; length: number }[] = [];
  const look = (name: string | undefined, id: () => Id): void => {
    if (name && name.length > 1 && said.includes(` ${plain(name)} `)) found.push({ id, length: name.length });
  };
  for (const one of PRODUCTS) {
    const org = findOrg(one.domain);
    if (!org) continue;
    look(one.name, () => orgActor(org).id);
    look(one.host, () => orgActor(org).id);
  }
  for (const org of ORGS) {
    look(org.name, () => orgActor(org).id);
    look(org.domain, () => orgActor(org).id);
  }
  for (const company of Object.values(companies.get().items)) look(company.name, () => company.id);
  if (getPlayer()) look(playerName(), () => ME);
  for (const { id } of found.sort((a, b) => b.length - a.length)) if (id() !== not) return id();
  const one = whoIsCalled(text);
  return one && one.id !== not ? one.id : undefined;
}
