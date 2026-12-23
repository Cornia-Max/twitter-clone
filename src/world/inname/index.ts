/**
 * In whose name the player acts. One question with one answer: it follows from the account that writes, the console they
 * are in or the paper they sign, and is never guessed from what is said. Null means: for themselves, as a private person
 * or for a firm of their own.
 */
import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { accountsState } from '@/world/accounts-state';
import { getActor } from '@/world/actors';
import { mail } from '@/world/comms';
import { hostOf } from '@/world/employers';
import { holdingOf, holdings } from '@/world/holdings';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { activeSeat } from '@/world/seats';
import { groupAt, groupsOf } from './groups';
import { companyIdOf, mailboxIdOf, mailName } from './mailbox';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Email, EmailAddress } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';

export { groupAt, groupsOf } from './groups';
export { companyIdOf, isTooClose, mailboxIdOf, mailName } from './mailbox';

export interface Role {
  companyId: Id;
  /** The organisation, as everybody calls it. */
  name: string;
  domain?: string;
  /** It exists in reality: whatever is said in its name is simulated. */
  real: boolean;
  /** 'Chief Executive Officer', or 'Owner'. */
  title: string;
  since: Ms;
  /** Appointed by its board, which decides above `aloneCents`. Otherwise it belongs to the player. */
  seated: boolean;
  /** What they may promise or pay without asking anybody. Infinity for whoever owns it. */
  aloneCents: Cents;
  /** The company it belongs to, when the player runs it as the head of that one. */
  parent?: string;
}

/** One digit and zeros: a limit somebody wrote into the rules of a board. */
const round = (cents: number): Cents => {
  const step = 10 ** Math.floor(Math.log10(Math.max(cents, 1)));
  return Math.round(cents / step) * step;
};

/** Half a percent of what the company has, never less than a month's rent and never more than a big plant. */
function limitOf(companyId: Id): Cents {
  const cash = tryService('hq')?.cash(companyId);
  const base = cash && cash > 0 ? cash * 0.005 : (activeSeat(companyId)?.salaryCents ?? 0) * 2;
  return round(Math.min(Math.max(base, 2_500_000), 25_000_000_000));
}

/** The player's role in a company they lead or own. Null for one they do not run, and for a start-up of their own. */
export function roleIn(companyId: Id | undefined): Role | null {
  const holding = companyId ? holdingOf(companyId) : undefined;
  if (!companyId || !holding?.control) return null;
  const actor = getActor(companyId);
  const seat = activeSeat(companyId);
  // What belongs to a company is decided on by its head, within the limits they have there.
  const parent =
    holding.parent && holding.parent.companyId !== companyId ? roleIn(holding.parent.companyId) : null;
  const site = actor?.website ? hostOf(actor.website) : undefined;
  return {
    companyId,
    name: holding.name,
    domain: seat?.domain ?? holding.domain ?? site,
    real: actor?.real ?? !holding.business,
    title: seat?.title ?? holding.seat?.title ?? (parent ? `Head for ${parent.name}` : 'Owner'),
    since: holding.seat?.since ?? holding.since,
    seated: !!holding.seat,
    aloneCents: holding.seat ? limitOf(companyId) : (parent?.aloneCents ?? Infinity),
    ...(parent && { parent: parent.name })
  };
}

export const roleOf = (account: SimAccount | null | undefined): Role | null => roleIn(companyIdOf(account));

const googleAt = (address: string): SimAccount | undefined => {
  const wanted = address.toLowerCase();
  return Object.values(accountsState.get().accounts).find(
    (a) =>
      companyIdOf(a) &&
      (a.email?.toLowerCase() === wanted || (a.data?.aliases as string[] | undefined)?.includes(wanted))
  );
};
/** Whoever writes from this address, writes as that. */
export const roleAt = (address: string): Role | null => roleOf(googleAt(address));

/** In whose name a mail is written or was received. */
export function roleInMail({ accountId, from, to }: Pick<Email, 'accountId' | 'from' | 'to'>): Role | null {
  const account = accountId ? accountsState.get().accounts[accountId] : undefined;
  if (account) return roleOf(account);
  return [from, ...to].reduce<Role | null>((found, { email }) => found ?? roleAt(email), null);
}

/** The company a conversation with somebody runs for: the mailbox in which the two of them wrote last. */
export function roleTowards(actorId: Id): Role | null {
  const actor = getActor(actorId);
  const own = actor?.handles.email?.toLowerCase();
  const house =
    actor?.kind === 'org' ? ((actor.website && hostOf(actor.website)) ?? own?.split('@').pop()) : undefined;
  // What the player writes to them names their address and nobody behind it.
  const theirs = ({ email }: EmailAddress): boolean => {
    const address = email.toLowerCase();
    const domain = address.split('@').pop() ?? '';
    return address === own || (!!house && (domain === house || domain.endsWith(`.${house}`)));
  };
  const last = mail
    .get()
    .items.filter(
      (m) =>
        (m.actorId === actorId || (m.provenance === 'player' && m.to.some(theirs))) &&
        m.folder !== 'drafts' &&
        m.folder !== 'spam'
    )
    .reduce<Email | undefined>((latest, m) => (latest && latest.at > m.at ? latest : m), undefined);
  return last ? roleInMail(last) : null;
}

/** Where the player is reached as the head of that company, or one of its groups. Null without a mailbox there. */
export function companyAddress(companyId: Id, box?: string): EmailAddress | null {
  const account = accountsState.get().accounts[mailboxIdOf(companyId)];
  if (!account?.email) return null;
  const [, domain] = account.email.split('@');
  const group = box ? groupsOf(domain).find((one) => one.box === box) : undefined;
  return { name: account.displayName, email: group?.email ?? account.email };
}

/** Every company the player runs, the newest first. */
export const roles = (): Role[] =>
  Object.keys(holdings.get().items)
    .flatMap((id) => roleIn(id) ?? [])
    .sort((a, b) => b.since - a.since);

/** The company a text is about, when the player runs it. */
export const roleNamedIn = (text: string): Role | null => {
  const said = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const plain = (name: string): string =>
    name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  return roles().find(({ name }) => said.includes(` ${plain(name)} `)) ?? null;
};

/** So many mails a day reach a mailbox from people who write by themselves, and none while nobody looks in. */
const A_DAY = 6;
const AWAY = 3 * DAY;
/** The company people from outside can write to right now: its addresses stand on its website. */
export function openDoor(name?: string): Role | null {
  const now = clock.now();
  const all = roles().filter(({ companyId }) => {
    const account = accountsState.get().accounts[mailboxIdOf(companyId)];
    if (!account || now - Number(account.data?.visitedAt ?? 0) > AWAY) return false;
    const today = mail
      .get()
      .items.filter(
        (m) => m.accountId === account.id && m.actorId && m.provenance !== 'player' && now - m.at < DAY
      );
    return today.length < A_DAY;
  });
  return (name ? all.find((role) => role.name.toLowerCase() === name.trim().toLowerCase()) : all[0]) ?? null;
}

/** What stands in the From line: the person, or 'Anthropic Press' for one of the groups. */
export function senderName(account: SimAccount, address: string): string {
  const role = roleOf(account);
  const group = role && groupAt(address);
  return group ? `${role.name} ${group.label}` : account.displayName;
}

export const workAddressOf = ({ domain }: Pick<Role, 'domain'>): string | undefined =>
  domain && `${mailName(playerName())}@${domain}`;

const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

/**
 * One paragraph for whoever hears or reads the player in that role. `own` turns it into words for somebody who writes for
 * the player.
 */
export function roleLine(role: Role, own = false): string {
  const { name, title, since, seated, aloneCents, parent } = role;
  const who = own ? 'You write' : 'The player writes';
  const post = seated
    ? `${playerName()}, ${title} of ${name} since ${day(since)}, appointed by its board`
    : parent
      ? `${playerName()}, who runs ${name} for its owner ${parent} since ${day(since)}`
      : `${playerName()}, who has owned and run ${name} since ${day(since)}`;
  const may = seated
    ? `They may bind ${name} alone up to ${usd(aloneCents, { compact: true })}. Above that its board has to agree first, and a promise beyond that is worth nothing until it has.`
    : `They decide there alone.`;
  return [
    `${who} in the name of ${name}, not as a private person: ${post}. ${may}`,
    own
      ? `Say "we" for ${name}. Nothing about their private life, their own firms, their private accounts or money belongs in here.`
      : `It comes from ${name}'s own verified address with its logo and has the weight of that name. What is promised here ${name} owes and pays, not the player privately. The player's private life and other firms have nothing to do with it; whoever sees the two being mixed notices a conflict of interest.`
  ].join(' ');
}
