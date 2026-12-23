import { onTask, schedule } from '@/kernel/scheduler';
import { accountsOf, accountsState, currentAccount, liftRestriction, restrictAccount } from './accounts';
import { actors, converse, rememberActor, strikesOf } from './actors';
import { orgActor, ORGS } from './orgs';
import type { Ability, Actor, ConverseRequest, ConverseResult, PlannedAction } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';
import type { Place, PlaceKind } from '@/contracts/outside';
import type { Lane } from '@/brain';

/**
 * A department that answers for an organisation, by mail, chat or phone, and can really do things: raise a limit, issue a
 * credit, quote a price, send a contract. Every company the player can be a customer of opens one in `start()`.
 */
export interface Desk {
  /** 'runpod.support' */
  id: string;
  org: string;
  /** Exact addresses ('support@runpod.io') or whole domains ('runpod.io'). The first one is where appeals go. */
  addresses: string[];
  /** The number printed on their letters: whoever dials it has this department on the line. */
  phone?: string;
  /** Who they are, how they work, how long they take. */
  role: string;
  /** False for fictional organisations. */
  real?: boolean;
  /** Where the people sit who pick up the phone there ('Kingston, Jamaica'). It decides how they sound. */
  place?: string;
  /** Brand key of the login the player has there. With it, abuse can cost the player that account. */
  service?: string;
  /**
   * What they see about the player in their system right now: plan, balance, limits, invoices, incidents. `account` is the
   * login the case is about, which need not be the one in use.
   */
  facts?: (account?: SimAccount) => string;
  /** Built on every answer, because limits and amounts change. */
  abilities?: (account?: SimAccount) => Ability[];
}

export interface DeskAction extends PlannedAction {
  deskId: string;
  /** The login the case was about. When it is carried out the player may use another one, or none. */
  accountId?: Id;
}

/** Below this many strikes nobody closes an account over bad manners. */
const SUSPENSION_AT = 4;

const desks = new Map<string, Desk>();

export function openDesk(desk: Desk): Unsubscribe {
  desks.set(desk.id, desk);
  return () => void desks.delete(desk.id);
}

/** Mailboxes at a company that do not end up with customer support. */
const NOT_SUPPORT =
  /^(partner(s|ship|ships)?|bd|bizdev|business|alliances?|collab(s|orations?)?|sponsor(s|ship|ships)?|press|media|pr|legal|ceo|founders?|investors?|ir|marketing|events?|jobs|careers|hr)[@._+-]/;

/** Exact addresses win over domains, and longer domains over shorter ones. */
export function deskFor(address: string): Desk | undefined {
  const wanted = address.trim().toLowerCase();
  const all = [...desks.values()];
  const exact = all.find((desk) => desk.addresses.some((a) => a.toLowerCase() === wanted));
  if (exact) return exact;
  const host = wanted.split('@').pop() ?? '';
  if (wanted.includes('@') && NOT_SUPPORT.test(wanted)) return undefined;
  return all
    .flatMap((desk) =>
      desk.addresses.filter((a) => !a.includes('@')).map((domain) => ({ desk, domain: domain.toLowerCase() }))
    )
    .filter(({ domain }) => host === domain || host.endsWith(`.${domain}`))
    .sort((a, b) => b.domain.length - a.domain.length)[0]?.desk;
}

/** The department of the company whose name stands over a door: 'Chase Bank', 'Chase'. */
export const deskNamed = (sign: string): Desk | undefined =>
  [...desks.values()].find(({ org }) => new RegExp(`^${org.replace(/\W/g, '.')}\\b`, 'i').test(sign.trim()));

const counters = new Map<PlaceKind, (sign: string) => Desk>();
/** What the people behind a counter can do at a company that has no department of its own here, by the kind of place. */
export function openCounters(kind: PlaceKind, deskAt: (sign: string) => Desk): Unsubscribe {
  counters.set(kind, deskAt);
  return () => void counters.delete(kind);
}
/** Whoever sits behind the counter of a place one walks into. */
export const deskBehind = ({ name, kind }: Pick<Place, 'name' | 'kind'>): Desk | undefined =>
  deskNamed(name) ?? counters.get(kind)?.(name);

const digits = (number: string): string => number.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

/** The department behind a business line, however the number is written. */
export const deskAtNumber = (number: string): Desk | undefined =>
  [...desks.values()].find(({ phone }) => phone && digits(phone) === digits(number));

/** The host of a site that is theirs as a whole. A page on a platform (huggingface.co/tiny-lab) does not make them the platform. */
export const ownHost = (url: string): string | undefined =>
  /^(?:https?:\/\/)?(?:www\.)?([^/?#:]+)(?::\d+)?\/?(?:[?#].*)?$/i.exec(url.trim())?.[1].toLowerCase();

/** What a company writes under a complaint. It says nothing about how it talks. */
export const isHelpDesk = (text: string): boolean =>
  /\b((send|shoot|drop) us (a|an?y?) ?(few|dm|direct|private|message|more|note)|dm us|direct message|via dm|please (send|reach|contact|share|provide|dm|visit)|sorry (to hear|for|about|that)|apologi[sz]e|happy to help|(guest|customer) (care|support|service)|assist(ance)?|look(ing)? into (this|it|that)|experience we want|let us know|your (ticket|concerns)|ticket number|straightened out|bottom of this|received your (dm|message)|mind sharing)\b/i.test(
    text
  );

/** Profiles often link to a list of links or to a shortened one. Nobody has their mail there. */
export const isLinkService = (host: string): boolean =>
  /^(linktr\.ee|linkin\.bio|lnk\.bio|bio\.link|beacons\.ai|campsite\.bio|solo\.to|carrd\.co|flow\.page|taplink\.\w+|sprout\.link|hyperfollow\.com|onelink\.\w+|[\w-]+\.onelink\.me|[\w-]+\.app\.link|goo\.gl|bit\.ly|tinyurl\.com|smarturl\.it|ffm\.to|[a-z0-9-]{1,5}\.(co|ly|tl|gl|gd|to|st|sh|gg|it|me|link|page|bio))$/i.test(
    host
  );

/** One organisation is one mind: whoever knows Anthropic from X is who answers at anthropic.com. */
export function actorOfDomain(domain: string): Actor | undefined {
  const wanted = domain.toLowerCase();
  const orgs = Object.values(actors.get().byId).filter(({ kind }) => kind === 'org');
  const handle = ORGS.find((org) => org.domain === wanted)?.x?.toLowerCase();
  return (
    orgs.find(({ handles }) => handles.email?.toLowerCase().split('@').pop() === wanted) ??
    orgs.find(({ handles }) => handle && handles.x?.toLowerCase() === handle) ??
    orgs.find(({ website }) => website && ownHost(website) === wanted)
  );
}

/** Whoever stands behind a desk, met or not. */
export const actorAtDesk = (address: string): Actor | undefined => {
  const desk = deskFor(address);
  return desk && actorOf(desk);
};

function actorOf(desk: Desk): Actor {
  const domain = desk.addresses[0].split('@').pop() ?? desk.id;
  // Its service may run on another address than its website: one company all the same, with one memory and one record.
  const listed = desk.real === false ? undefined : ORGS.find(({ name }) => name === desk.org);
  return (
    actorOfDomain(domain) ??
    (listed && orgActor(listed)) ??
    rememberActor({
      id: `org:${domain}`,
      kind: 'org',
      name: desk.org,
      real: desk.real ?? true,
      simulatable: true,
      handles: { email: domain },
      website: `https://${domain}`,
      interests: [],
      voice: 'official and to the point; support agents sign with a first name',
      traits: {
        warmth: 0.5,
        skepticism: 0.6,
        humor: 0.1,
        generosity: 0.3,
        techSavvy: 0.7,
        temper: 0.4,
        activity: 0.8
      },
      reach: 100_000,
      relation: { sentiment: 0, familiarity: 0, notes: [] }
    })
  );
}

/** The login a case is about: the one in use, or else the one that was closed, or else the only one there is. */
function accountOf({ service }: Desk, id?: Id): SimAccount | undefined {
  if (id) return accountsState.get().accounts[id];
  if (!service) return undefined;
  const all = accountsOf(service);
  return (
    currentAccount(service) ??
    all.find(({ restriction }) => restriction) ??
    (all.length === 1 ? all[0] : undefined)
  );
}

/** What the department of this company sees about the player, for when the company turns to them by itself. */
export const customerFile = (actor: Actor): string | undefined => customerDesk(actor)?.facts;

/** The same with what that department can do about it. */
export function customerDesk(
  actor: Actor
): { facts?: string; abilities: Ability[]; account?: SimAccount } | undefined {
  if (actor.kind !== 'org') return undefined;
  const desk = [...desks.values()].find(
    ({ addresses, facts }) => facts && actorOfDomain(addresses[0].split('@').pop() ?? '')?.id === actor.id
  );
  if (!desk) return undefined;
  const account = accountOf(desk);
  return { facts: desk.facts?.(account), abilities: desk.abilities?.(account) ?? [], account };
}

/** What any company can do about a customer who misbehaves, or who had a point after all. */
function houseRules(
  desk: Desk,
  actor: Actor,
  account: SimAccount | undefined,
  carryingOut: boolean
): Ability[] {
  if (!account) return [];
  const { restriction } = account;
  if (restriction)
    return restriction.kind === 'banned'
      ? []
      : [
          {
            id: 'restore_account',
            what: `lift what stands against the player's account (${restriction.kind}: ${restriction.reason}). Only after a credible explanation or when the cause is gone.`,
            run: () => {
              liftRestriction(account.id);
              return `The ${desk.org} account works again.`;
            }
          }
        ];
  if (!carryingOut && strikesOf(actor) < SUSPENSION_AT) return [];
  return [
    {
      id: 'suspend_account',
      what: "suspend the player's account for abusing support or breaking the terms. Real companies do this after repeated or serious abuse, not over one rude mail. text: the reason given to the player, one sentence.",
      allow: ({ text }) => (text ? true : 'a suspension needs a reason'),
      run: ({ text = 'Abuse of our support channels.' }) => {
        restrictAccount(account.id, {
          kind: 'suspended',
          reason: text,
          label: desk.org,
          contact: desk.addresses.find((a) => a.includes('@'))
        });
        return `The ${desk.org} account was suspended: ${text}`;
      }
    }
  ];
}

const abilitiesOf = (
  desk: Desk,
  actor: Actor,
  account: SimAccount | undefined,
  carryingOut = false
): Ability[] => [...(desk.abilities?.(account) ?? []), ...houseRules(desk, actor, account, carryingOut)];

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'desk.act': { actions: DeskAction[] };
  }
}

onTask('desk.act', async ({ actions }) => void (await carryOut(actions)));

/**
 * Lets the desk decide and write its answer. Deliver `messages` after `delayMs`, and only then `carryOut(actions)`:
 *
 *   const answer = await askDesk(desk, { channel: 'email', transcript });
 *   schedule('mail.answer', { …answer }, { in: answer.delayMs });
 *
 * What it does without a word (suspend an account and stay silent) happens by itself, so no `actions` come back then.
 */
export async function askDesk(
  desk: Desk,
  {
    accountId,
    ...request
  }: Omit<ConverseRequest, 'actorId' | 'abilities'> & {
    /** The login it is about, where that is known, like on the page of a closed account. */
    accountId?: Id;
  },
  lane: Lane = 'react',
  /** Who thinks it over: `talk` (src/world/voice) for somebody who is listening. */
  mind: typeof converse = converse
): Promise<ConverseResult & { actorId: Id; actions: DeskAction[] }> {
  const actor = actorOf(desk);
  const account = accountOf(desk, accountId);
  const facts = desk.facts?.(account);
  const result = await mind(
    {
      theirJob: true,
      ...request,
      actorId: actor.id,
      situation: [
        `The answer comes from this department of ${desk.org}: ${desk.role}`,
        facts && `In their system: ${facts}`,
        actor.real && 'Staff there sign with a first name, the team or nothing, never with a full name.',
        request.situation
      ]
        .filter(Boolean)
        .join('\n'),
      abilities: abilitiesOf(desk, actor, account)
    },
    lane
  );
  const actions = (result.actions ?? []).map((action) => ({
    ...action,
    deskId: desk.id,
    ...(account && { accountId: account.id })
  }));
  const silent = actions.length > 0 && !result.messages.length && !request.mustReply;
  if (silent) schedule('desk.act', { actions }, { in: result.delayMs });
  return { ...result, actorId: actor.id, actions: silent ? [] : actions };
}

/** Does what was decided, unless it became impossible in the meantime. Returns a sentence per thing done. */
export async function carryOut(actions: DeskAction[]): Promise<string[]> {
  const done: string[] = [];
  for (const { deskId, abilityId, args, accountId } of actions) {
    const desk = desks.get(deskId);
    const ability =
      desk &&
      abilitiesOf(desk, actorOf(desk), accountOf(desk, accountId), true).find(({ id }) => id === abilityId);
    if (!ability || (ability.allow?.(args) ?? true) !== true) continue;
    done.push(await ability.run(args));
  }
  return done;
}
