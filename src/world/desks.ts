import { onTask, schedule } from '@/kernel/scheduler';
import { currentAccount, liftRestriction, restrictAccount } from './accounts';
import { actors, converse, rememberActor, strikesOf } from './actors';
import { ORGS } from './orgs';
import type { Ability, Actor, ConverseRequest, ConverseResult, PlannedAction } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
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
  /** Who they are, how they work, how long they take. */
  role: string;
  /** False for fictional organisations. */
  real?: boolean;
  /** Brand key of the login the player has there. With it, abuse can cost the player that account. */
  service?: string;
  /** What they see about the player in their system right now: plan, balance, limits, invoices, incidents. */
  facts?: () => string;
  /** Built on every answer, because limits and amounts change. */
  abilities?: () => Ability[];
}

export interface DeskAction extends PlannedAction {
  deskId: string;
}

/** Below this many strikes nobody closes an account over bad manners. */
const SUSPENSION_AT = 4;

const desks = new Map<string, Desk>();

export function openDesk(desk: Desk): Unsubscribe {
  desks.set(desk.id, desk);
  return () => void desks.delete(desk.id);
}

/** Exact addresses win over domains, and longer domains over shorter ones. */
export function deskFor(address: string): Desk | undefined {
  const wanted = address.trim().toLowerCase();
  const all = [...desks.values()];
  const exact = all.find((desk) => desk.addresses.some((a) => a.toLowerCase() === wanted));
  if (exact) return exact;
  const host = wanted.split('@').pop() ?? '';
  return all
    .flatMap((desk) =>
      desk.addresses.filter((a) => !a.includes('@')).map((domain) => ({ desk, domain: domain.toLowerCase() }))
    )
    .filter(({ domain }) => host === domain || host.endsWith(`.${domain}`))
    .sort((a, b) => b.domain.length - a.domain.length)[0]?.desk;
}

/** The host of a site that is theirs as a whole. A page on a platform (huggingface.co/tiny-lab) does not make them the platform. */
const ownHost = (url: string): string | undefined =>
  /^(?:https?:\/\/)?(?:www\.)?([^/?#:]+)(?::\d+)?\/?(?:[?#].*)?$/i.exec(url.trim())?.[1].toLowerCase();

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

function actorOf(desk: Desk): Actor {
  const domain = desk.addresses[0].split('@').pop() ?? desk.id;
  return (
    actorOfDomain(domain) ??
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

/** What any company can do about a customer who misbehaves, or who had a point after all. */
function houseRules(desk: Desk, actor: Actor, carryingOut: boolean): Ability[] {
  const account = desk.service ? currentAccount(desk.service) : null;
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

const abilitiesOf = (desk: Desk, actor: Actor, carryingOut = false): Ability[] => [
  ...(desk.abilities?.() ?? []),
  ...houseRules(desk, actor, carryingOut)
];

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
  request: Omit<ConverseRequest, 'actorId' | 'abilities'>,
  lane: Lane = 'react'
): Promise<ConverseResult & { actorId: Id; actions: DeskAction[] }> {
  const actor = actorOf(desk);
  const facts = desk.facts?.();
  const result = await converse(
    {
      ...request,
      actorId: actor.id,
      situation: [
        `The answer comes from this department of ${desk.org}: ${desk.role}`,
        facts && `In their system: ${facts}`,
        request.situation
      ]
        .filter(Boolean)
        .join('\n'),
      abilities: abilitiesOf(desk, actor)
    },
    lane
  );
  const actions = (result.actions ?? []).map((action) => ({ ...action, deskId: desk.id }));
  const silent = actions.length > 0 && !result.messages.length && !request.mustReply;
  if (silent) schedule('desk.act', { actions }, { in: result.delayMs });
  return { ...result, actorId: actor.id, actions: silent ? [] : actions };
}

/** Does what was decided, unless it became impossible in the meantime. Returns a sentence per thing done. */
export async function carryOut(actions: DeskAction[]): Promise<string[]> {
  const done: string[] = [];
  for (const { deskId, abilityId, args } of actions) {
    const desk = desks.get(deskId);
    const ability = desk && abilitiesOf(desk, actorOf(desk), true).find(({ id }) => id === abilityId);
    if (!ability || (ability.allow?.(args) ?? true) !== true) continue;
    done.push(await ability.run(args));
  }
  return done;
}
