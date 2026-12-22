import { BrainError } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { findAcquaintance } from '@/world/acquaintances';
import { converse, getActor, noteAbout } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { bringNews } from '@/world/hands';
import { playerName } from '@/world/player';
import { accountById, accountOfActor } from './accounts';
import { isMine } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/* Others who may post in the name of one of the player's accounts, the way X lets a team share one: without a password. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.delegate.invited': { accountId: Id; actorId: Id };
    'x.delegate.joined': { accountId: Id; actorId: Id };
  }
}

export interface Delegate {
  actorId: Id;
  invitedAt: Ms;
  /** Missing: not accepted yet. */
  since?: Ms;
  /** What they posted in its name, newest first. */
  posts: { id: Id; at: Ms }[];
}
export const delegates = createSlice('x.delegates', () => ({ byAccount: {} as Record<Id, Delegate[]> }));

export const delegatesOf = (accountId: Id | null | undefined): Delegate[] =>
  (accountId && delegates.get().byAccount[accountId]) || [];
/** The accounts of the player somebody may use at this moment. */
export const lentTo = (actorId: Id): Id[] =>
  Object.entries(delegates.get().byAccount)
    .filter(([id, all]) => isMine(id) && all.some((one) => one.actorId === actorId && one.since))
    .map(([id]) => id);

const patch = (accountId: Id, change: (all: Delegate[]) => Delegate[]): void =>
  delegates.set((s) => void (s.byAccount[accountId] = change(s.byAccount[accountId] ?? [])));

/** Null when the invitation is on its way, otherwise why not. */
export function inviteDelegate(accountId: Id, who: string): string | null {
  const actor = findAcquaintance(who, (one) => accountOfActor(one).handle);
  if (!actor) return 'We can’t find this account. Pick somebody you have been in touch with.';
  if (delegatesOf(accountId).some(({ actorId }) => actorId === actor.id))
    return `${actor.name} is on the list already.`;
  patch(accountId, (all) => [...all, { actorId: actor.id, invitedAt: clock.now(), posts: [] }]);
  schedule(
    'x.delegate.invited',
    { accountId, actorId: actor.id },
    { in: 2 * MINUTE, key: `x.delegate:${accountId}:${actor.id}` }
  );
  return null;
}

export function removeDelegate(accountId: Id, actorId: Id): void {
  const had = delegatesOf(accountId).find((one) => one.actorId === actorId)?.since;
  patch(accountId, (all) => all.filter((one) => one.actorId !== actorId));
  if (had)
    noteAbout(
      actorId,
      `${playerName()} took them off the X account @${accountById(accountId)?.handle}: they can no longer post in its name.`,
      -2,
      1
    );
}

export const notePosted = (accountId: Id, actorId: Id, id: Id): void =>
  patch(accountId, (all) =>
    all.map((one) =>
      one.actorId === actorId ? { ...one, posts: [{ id, at: clock.now() }, ...one.posts].slice(0, 30) } : one
    )
  );

export const startDelegates = (): Unsubscribe[] => [
  onTask('x.delegate.invited', async ({ accountId, actorId }, task) => {
    const invitation = delegatesOf(accountId).find((one) => one.actorId === actorId);
    const account = accountById(accountId);
    if (!invitation || invitation.since || !account || !getActor(actorId)) return;
    try {
      const { actions = [], delayMs } = await converse({
        actorId,
        channel: 'x_dm',
        transcript: [
          {
            from: 'player',
            at: invitation.invitedAt,
            text: `[Notice from X] @${account.handle} (${playerName()}) invited you to be a delegate of the account @${account.handle}. As a contributor you can post and reply in its name. Accept or decline.`
          }
        ],
        situation:
          'This is an invitation with two buttons, not a chat message. They accept, decline, or leave it, as they would in their own life with this person. A message is not needed.',
        abilities: [
          {
            id: 'accept_invitation',
            what: `become a delegate of @${account.handle}`,
            run: () => 'Accepted.'
          },
          { id: 'decline_invitation', what: 'press Decline', run: () => 'Declined.' }
        ]
      });
      const did = actions.map(({ abilityId }) => abilityId);
      if (did.includes('accept_invitation'))
        schedule('x.delegate.joined', { accountId, actorId }, { in: Math.max(delayMs, MINUTE) });
      else if (did.includes('decline_invitation'))
        patch(accountId, (all) => all.filter((one) => one.actorId !== actorId));
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 7 * DAY) return { retryIn: 30 * MINUTE };
      throw error;
    }
  }),
  onTask('x.delegate.joined', ({ accountId, actorId }, { at }) => {
    const actor = getActor(actorId);
    const account = accountById(accountId);
    if (!actor || !account || !delegatesOf(accountId).some((one) => one.actorId === actorId)) return;
    patch(accountId, (all) => all.map((one) => (one.actorId === actorId ? { ...one, since: at } : one)));
    noteAbout(
      actorId,
      `Became a delegate of ${playerName()}'s X account @${account.handle}: can post in its name.`,
      1,
      2
    );
    bringNews(actorId, `They are a delegate of @${account.handle} on X now and can post in its name.`);
    deliverEmail({
      from: { name: 'X', email: 'notify@x.com' },
      brand: 'x',
      subject: `${actor.name} is now a delegate of @${account.handle}`,
      text: `${actor.name} accepted your invitation and can now post and reply as @${account.handle}.\n\nYou can take this back at any time: https://x.com/settings/security_and_account_access/delegate`,
      category: 'social',
      provenance: 'system',
      at
    });
  })
];
