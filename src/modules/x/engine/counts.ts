import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { actors, getActor } from '@/world/actors';
import { ownHost } from '@/world/desks';
import { orgOf } from '@/world/orgs';
import { accountById, cleanHandle, isReal, isUnread, realAccountId, saveTop } from './accounts';
import { CATALOGUE } from './catalogue';
import { accounts, dms, life, posts, relations, session, xNotifications } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { StoredAccount } from './types';

/*
 * The numbers of accounts that really exist. They are read when somebody looks at the account, many in one question, and
 * again when they are some hours old. Until then the account has none.
 */

const OLD = 4 * HOUR;
const AT_ONCE = 20;
const waiting = new Set<string>();
/** Handles whose source did not answer lately. */
const tried = new Map<string, Ms>();
let working = false;

const busyKey = (handle: string): string => `counts:${cleanHandle(handle)}`;

const isDue = (account: StoredAccount | undefined, now: Ms): account is StoredAccount => {
  if (!account || !isReal(account) || account.handle.length > 15) return false;
  const handle = realHandle(account);
  if (now - (tried.get(handle) ?? -Infinity) < 5 * MINUTE) return false;
  if (now - (life.get().missing[handle] ?? -Infinity) < 6 * HOUR) return false;
  return now - Math.max(account.mirroredAt ?? 0, account.countedAt ?? 0) > OLD;
};
/** The real X knows a renamed company by its old name. */
const realHandle = ({ id }: StoredAccount): string => id.replace(/^x_/, '');

/** Somebody looks at these accounts: their numbers are read if they are missing or old. */
export function wantCounts(ids: Id[]): void {
  const now = clock.now();
  const due = ids.map((id) => accounts.get().byId[id]).filter((account) => isDue(account, now));
  const fresh = due.map(realHandle).filter((handle) => !waiting.has(handle));
  if (!fresh.length) return;
  for (const handle of fresh) waiting.add(handle);
  session.set((s) => {
    for (const handle of fresh) s.busy[busyKey(handle)] = true;
  });
  if (!working) {
    working = true;
    // A feed that opens brings its authors one after the other.
    setTimeout(() => void readNext(), 350);
  }
}

async function readNext(): Promise<void> {
  try {
    while (waiting.size) {
      const handles = [...waiting].slice(-AT_ONCE);
      const now = clock.now();
      const { profiles, missing } = await mirror.xCounts(handles);
      for (const profile of profiles) saveTop(profile);
      const answered = new Set([...profiles.map(({ handle }) => cleanHandle(handle)), ...missing]);
      for (const handle of handles) {
        waiting.delete(handle);
        if (!answered.has(handle)) tried.set(handle, now);
      }
      session.set((s) => {
        for (const handle of handles) delete s.busy[busyKey(handle)];
      });
      if (missing.length) life.set((s) => missing.forEach((handle) => void (s.missing[handle] = now)));
      for (const handle of missing) void replace(handle);
      if (waiting.size) await new Promise((resolve) => setTimeout(resolve, 1.5 * SECOND));
    }
  } finally {
    working = false;
  }
}

/* ------------------------------------------------- whose account ------------------------------------------------- */

const Guess = z.object({
  handles: z
    .array(z.string())
    .describe('0 to 3 usernames without @, the most likely first; empty when unsure')
});
const seeking = new Map<Id, Promise<StoredAccount | undefined>>();

/** Whether somebody can be on X at all: a real one only with an account that is known to be theirs. */
export const hasAccount = (actor: Actor): boolean => !actor.real || !!actor.handles.x;

/**
 * Finds the X account of a real organisation or public figure from what they say themselves: their website, Wikidata, or
 * what Claude knows, and only when the profile agrees. Undefined: they have none, as far as anybody can tell.
 */
export function seekAccount(actor: Actor): Promise<StoredAccount | undefined> {
  if (!actor.real || !actor.simulatable) return Promise.resolve(undefined);
  const now = clock.now();
  const known = actor.handles.x ? accounts.get().byId[realAccountId(actor.handles.x)] : undefined;
  if (known && !isUnread(known)) return Promise.resolve(known);
  if (now - (life.get().sought[actor.id] ?? -Infinity) < 5 * DAY) return Promise.resolve(undefined);
  let work = seeking.get(actor.id);
  if (!work) {
    work = seek(actor)
      .catch(() => undefined)
      .finally(() => seeking.delete(actor.id));
    seeking.set(actor.id, work);
  }
  return work;
}

async function seek(actor: Actor): Promise<StoredAccount | undefined> {
  const site = actor.website ? ownHost(actor.website) : actor.handles.email?.split('@').pop();
  const { name } = actor;
  const listed = CATALOGUE.filter((entry) => entry.name.toLowerCase() === name.toLowerCase());
  const guesses = [actor.handles.x, orgOf(actor)?.x, ...listed.map(({ handle }) => handle)].filter(
    (handle): handle is string => !!handle
  );
  let answer = await mirror.xFind({ name, site, guesses });
  if (!answer.profile && brainAvailable('ambient'))
    try {
      const { handles } = await brain.json({
        task: 'x.handle',
        lane: 'ambient',
        system:
          'You know which accounts on X (Twitter) belong to which real organisations and public figures. Give the username they use now. Never build one from the name: leave the list empty when you do not know it.',
        prompt: `<who>\n${name}${site ? `, ${site}` : ''}${actor.bio ? `: ${actor.bio.slice(0, 200)}` : ''}\n</who>`,
        schema: Guess,
        maxTokens: 200
      });
      const fresh = handles
        .map(cleanHandle)
        .filter((one) => !guesses.some((old) => cleanHandle(old) === one));
      if (fresh.length) answer = await mirror.xFind({ name, site, guesses: fresh.slice(0, 3) });
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
    }
  const { profile, failed } = answer;
  if (!profile && failed) return undefined;
  life.set((s) => void (s.sought[actor.id] = clock.now()));
  const before = getActor(actor.id)?.handles.x;
  if (!profile) return undefined;
  actors.set((s) => {
    const target = s.byId[actor.id];
    if (target) target.handles.x = profile.handle;
  });
  const account = saveTop(profile, actor.id);
  if (before && cleanHandle(before) !== cleanHandle(profile.handle))
    moveAccount(realAccountId(before), account.id);
  return account;
}

/** The handle somebody real was filed under does not exist: they renamed themselves, or it was never theirs. */
async function replace(handle: string): Promise<void> {
  const actor = Object.values(actors.get().byId).find(
    (one) => one.real && one.handles.x && cleanHandle(one.handles.x) === handle
  );
  if (actor?.kind === 'org') await seekAccount(actor);
}

/** What was posted, followed and written under a handle that was wrong belongs to the right account. */
function moveAccount(from: Id, to: Id): void {
  const old = accounts.get().byId[from];
  if (!old || from === to || !isUnread(old) || old.isPlayer) return;
  posts.set((s) => {
    for (const post of Object.values(s.byId)) if (post.authorId === from) post.authorId = to;
  });
  relations.set((s) => {
    for (const own of Object.values(s.byAccount))
      for (const list of [own.following, own.followers, own.blocked, own.muted, own.alerts])
        if (list[from] !== undefined) {
          list[to] ??= list[from];
          delete list[from];
        }
  });
  const swap = (ids: Id[]): Id[] => [...new Set(ids.map((id) => (id === from ? to : id)))];
  dms.set((s) => {
    for (const talk of Object.values(s.conversations)) {
      if (!talk.memberIds.includes(from)) continue;
      talk.memberIds = swap(talk.memberIds);
      const id = talk.id.endsWith(`_${from}`) ? `${talk.id.slice(0, -from.length)}${to}` : talk.id;
      if (id === talk.id || s.conversations[id]) continue;
      delete s.conversations[talk.id];
      for (const message of s.messages) if (message.conversationId === talk.id) message.conversationId = id;
      s.conversations[id] = { ...talk, id };
    }
    for (const message of s.messages) if (message.fromId === from) message.fromId = to;
  });
  xNotifications.set((s) => {
    for (const item of s.items) if (item.actorIds.includes(from)) item.actorIds = swap(item.actorIds);
  });
  accounts.set((s) => void delete s.byId[from]);
}

/** Runs once the real numbers of an account are known, or at once when they are. */
export async function withCounts(account: StoredAccount, run: (known: StoredAccount) => void): Promise<void> {
  const now = accountById(account.id);
  if (now && !now.unread) return run(now);
  const { profiles } = await mirror.xCounts([realHandle(account)]);
  if (profiles[0]) run(saveTop(profiles[0]));
}
