import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { vfs } from '@/kernel/vfs';
import { signOut } from '@/world/accounts';
import { accountsState } from '@/world/accounts-state';
import { noteAbout } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import {
  accountById,
  deletePost,
  meet,
  myId,
  patchAccount,
  postsBy,
  systemNote,
  updateXSettings,
  useMyId
} from '../../engine';
import { setFollower } from '../../engine/consequences';
import { accounts, dms, relations, relationsOf } from '../../engine/state';
import { leave } from './premium';
import type { StoredAccount } from '../../engine';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.erase': { accountId: Id };
  }
}

/** Only people who were let in see what the account posts from now on. */
export function setProtected(on: boolean, accountId = myId()): void {
  if (!accountId) return;
  patchAccount(accountId, (a) => {
    if (on) a.protected = true;
    else delete a.protected;
  });
  updateXSettings({ protectedPosts: on });
  // Opening up lets everybody in who was still waiting.
  if (!on)
    for (const id of Object.keys(relationsOf(accountId).requests ?? {})) answerRequest(id, true, accountId);
}

export function useFollowRequests(): StoredAccount[] {
  const id = useMyId();
  const waiting = relations.use((s) => ({ r: id ? s.byAccount[id]?.requests : undefined })).r;
  const byId = accounts.use((s) => s.byId);
  return Object.entries(waiting ?? {})
    .sort(([, a], [, b]) => b - a)
    .flatMap(([who]) => (byId[who] ? [byId[who]] : []));
}
export function answerRequest(byId: Id, accept: boolean, accountId = myId()): void {
  if (!accountId || !relationsOf(accountId).requests?.[byId]) return;
  relations.set((s) => void delete s.byAccount[accountId].requests?.[byId]);
  if (accept) setFollower(accountId, byId, clock.now());
  const account = accountById(byId);
  const actor = account && meet(account);
  if (actor)
    noteAbout(
      actor.id,
      accept
        ? 'was let into the player’s protected X account'
        : 'the player declined their follow request on X',
      accept ? 3 : -4,
      1
    );
}

const KEEP_DAYS = 30;
/** Closes the account. Logging in again within thirty days brings everything back. */
export function deactivate(accountId = myId()): void {
  const account = accountById(accountId);
  if (!accountId || !account) return;
  const now = clock.now();
  leave(accountId);
  patchAccount(accountId, (a) => void (a.deactivatedAt = now));
  schedule('x.erase', { accountId }, { at: now + KEEP_DAYS * DAY, key: `x.erase:${accountId}` });
  deliverEmail({
    from: { name: 'X', email: 'info@x.com' },
    brand: 'x',
    subject: 'Your X account has been deactivated',
    text: `@${account.handle} is no longer visible.\n\nChanged your mind? Log in before ${new Date(now + KEEP_DAYS * DAY).toLocaleDateString('en-US', { dateStyle: 'long' })} to get everything back. After that the account and its posts are deleted for good.`,
    category: 'updates'
  });
  signOut('x');
}
function comeBack(accountId: Id): void {
  if (!accounts.get().byId[accountId]?.deactivatedAt) return;
  cancelTask(`x.erase:${accountId}`);
  patchAccount(accountId, (a) => void delete a.deactivatedAt);
  systemNote(accountId, 'system', 'Welcome back! Your account has been reactivated.');
}
function erase(accountId: Id): void {
  if (!accounts.get().byId[accountId]?.deactivatedAt) return;
  for (const { id } of postsBy(accountId)) deletePost(id);
  accountsState.set((s) => {
    delete s.accounts[accountId];
    if (s.current.x === accountId) delete s.current.x;
  });
  accounts.set((s) => void delete s.byId[accountId]);
}

/** "Your archive is ready": everything X has on the account, as a file on the phone. */
export async function downloadArchive(accountId = myId()): Promise<string | null> {
  const account = accountById(accountId);
  if (!accountId || !account) return null;
  const own = relationsOf(accountId);
  const handles = (list: Record<Id, Ms>): string[] =>
    Object.keys(list).map((id) => accountById(id)?.handle ?? id);
  const day = new Date(clock.now()).toLocaleDateString('en-CA');
  const path = `/Download/x-archive-${account.handle}-${day}.json`;
  await vfs.write(
    'phone',
    path,
    JSON.stringify(
      {
        account: {
          handle: account.handle,
          name: account.name,
          bio: account.bio,
          joined: new Date(account.joinedAt)
        },
        posts: postsBy(accountId).map(({ id, text, createdAt, metrics }) => ({
          id,
          text,
          at: new Date(createdAt),
          ...metrics
        })),
        following: handles(own.following),
        followers: handles(own.followers),
        blocked: handles(own.blocked),
        muted: handles(own.muted),
        messages: dms
          .get()
          .messages.filter((m) => dms.get().conversations[m.conversationId]?.accountId === accountId)
          .map(({ fromId, text, at }) => ({ from: accountById(fromId)?.handle, text, at: new Date(at) }))
      },
      null,
      2
    )
  );
  return path;
}

export const startPrivacy = (): Unsubscribe[] => [
  bus.on('account.signedIn', ({ id, service }) => {
    if (service === 'x') comeBack(id);
  }),
  onTask('x.erase', ({ accountId }) => erase(accountId))
];
