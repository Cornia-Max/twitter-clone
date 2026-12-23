import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { converse, getActor, noteAbout } from '@/world/actors';
import { notify } from '@/world/comms';
import { warnOfKeys } from '@/world/hands';
import { hurried } from '@/world/pace';
import { noticeWallets, openPayRoom } from '@/world/pay';
import { inWords, look, shown } from '@/world/pictures';
import { zoneOfPlace } from '@/world/zones';
import { isInstalled, os } from '@/os/api';
import { mimeOf } from '@/ui/mime';
import { situationOf } from './situation';
import { applicationOf, employeeOf, linkedin, memberOf, threads } from './state';
import { awakeAt } from './worktime';
import type { TranscriptLine } from '@/contracts/actors';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { Message, Thread } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody opens the player's message and decides what to do about it. `cue`: something only they need to know. */
    'people.read': { actorId: Id; cue?: string; mustReply?: boolean };
    'people.say': { actorId: Id; messages: string[]; reaction?: string };
  }
}

const empty = (id: Id): Thread => ({ id, messages: [], readAt: 0 });
export const threadOf = (id: Id): Thread | undefined => threads.get().byId[id];
const edit = (id: Id, recipe: (t: Thread) => void): void =>
  threads.set((s) => recipe((s.byId[id] ??= empty(id))));

export const unreadIn = (t: Thread): number =>
  t.messages.filter(({ from, at }) => from === 'actor' && at > t.readAt).length;

/** A message from the other side has arrived. */
export function receive(actorId: Id, text: string, at: Ms = clock.now(), files?: Message['files']): void {
  const actor = getActor(actorId);
  const body = text.trim();
  if (!actor || (!body && !files?.length)) return;
  const open =
    os.get().front === 'linkedin' &&
    !!os
      .get()
      .tasks.find((t) => t.appId === 'linkedin')
      ?.stack.at(-1)
      ?.startsWith(`/messaging/${actorId}`);
  edit(actorId, (t) => {
    t.messages.push({
      id: newId('lim'),
      from: 'actor',
      text: body,
      at,
      ...(files?.length && { files }),
      provenance: actor.real ? 'simulated' : 'fictional'
    });
    t.archived = false;
    delete t.typingUntil;
    if (open) t.readAt = Math.max(t.readAt, at);
  });
  if (!open && isInstalled('linkedin'))
    notify({
      appId: 'linkedin',
      title: actor.name,
      body: body || `Sent ${files?.[0]?.name ?? 'a file'}`,
      at,
      avatarUrl: actor.avatarUrl,
      path: `/messaging/${actorId}`,
      group: `li:${actorId}`
    });
}

export const markRead = (id: Id): void => {
  const thread = threadOf(id);
  const last = thread?.messages.at(-1);
  if (last && thread && thread.readAt < last.at) edit(id, (t) => void (t.readAt = clock.now()));
};
export const updateThread = (
  id: Id,
  change: Partial<Pick<Thread, 'archived' | 'starred' | 'readAt'>>
): void => edit(id, (t) => void Object.assign(t, change));
export const deleteThread = (id: Id): void => threads.set((s) => void delete s.byId[id]);

/** Who can simply be written to, and who costs an InMail credit. */
export function reachable(actorId: Id): 'free' | 'inmail' | 'premium' {
  const actor = getActor(actorId);
  const { connections, premium } = linkedin.get();
  if (
    connections[actorId] ||
    actor?.kind === 'org' ||
    threadOf(actorId)?.messages.some(({ from }) => from === 'actor') ||
    applicationOf(actorId) ||
    employeeOf(actorId) ||
    memberOf(actorId)?.openToWork
  )
    return 'free';
  return premium && premium.inmails > 0 ? 'inmail' : 'premium';
}

export function send(
  actorId: Id,
  text: string,
  options: { subject?: string; files?: Message['files']; cue?: string; quiet?: boolean } = {}
): { ok: true } | { ok: false; reason: 'premium' } {
  const body = text.trim();
  if (!body && !options.files?.length) return { ok: true };
  const way = reachable(actorId);
  if (way === 'premium') return { ok: false, reason: 'premium' };
  warnOfKeys(body);
  if (way === 'inmail' && !threadOf(actorId)?.inmail)
    linkedin.set((s) => {
      if (s.premium) s.premium.inmails--;
    });
  const at = clock.now();
  edit(actorId, (t) => {
    t.messages.push({
      id: newId('lim'),
      from: 'player',
      text: body,
      at,
      ...(options.files?.length && { files: options.files }),
      provenance: 'player'
    });
    t.readAt = at;
    t.archived = false;
    if (options.subject) t.subject = options.subject;
    if (way === 'inmail') t.inmail = true;
  });
  noticeWallets(body, {
    where: `LinkedIn chat with ${getActor(actorId)?.name ?? 'somebody'}`,
    public: false,
    actorIds: [actorId],
    place: { app: 'linkedin', ref: actorId }
  });
  if (!options.quiet) askToRead(actorId, options.cue);
  bus.emit('linkedin.sent', { actorId, text: body });
  return { ok: true };
}

/** Lets them look at the conversation soon. What is said in quick succession is read together. */
export function askToRead(actorId: Id, cue?: string, mustReply?: boolean, within?: Ms): void {
  const waiting = pendingTasks('people.read').find(({ key }) => key === `read:${actorId}`);
  schedule(
    'people.read',
    { actorId, cue: cue ?? waiting?.payload.cue, mustReply: mustReply ?? waiting?.payload.mustReply },
    { in: within ?? chaos.float(5, 14) * SECOND, key: `read:${actorId}` }
  );
}

/** A file they see at once, without opening anything. */
function pictureIn({ name, url }: { name: string; url: string }): Pick<MediaItem, 'kind' | 'url'> | null {
  const mime = mimeOf(name);
  if (mime === 'image/gif') return { kind: 'gif', url };
  return mime.startsWith('image/') ? { kind: 'image', url } : null;
}
const attached = (file: { name: string; url: string }): string => {
  const picture = pictureIn(file);
  const shows = picture && shown(picture);
  return shows ? `[${picture.kind}: ${shows}]` : `[Attached: ${file.name}]`;
};
/** A message the way one says it on, and the names of what else is attached. The last few pictures are looked at first. */
export async function readable(
  messages: Message[]
): Promise<{ message: Message; text: string; files: string[] }[]> {
  const pictures = messages.slice(-6).flatMap(({ files = [] }) => files.flatMap((f) => pictureIn(f) ?? []));
  if (pictures.length) await look(pictures.slice(-3));
  return messages.map((message) => {
    const files = message.files ?? [];
    return {
      message,
      text: inWords(
        message.text,
        files.flatMap((f) => pictureIn(f) ?? [])
      ),
      files: files.filter((f) => !pictureIn(f)).map(({ name }) => name)
    };
  });
}
export const transcriptOf = (actorId: Id): TranscriptLine[] =>
  (threadOf(actorId)?.messages ?? []).slice(-24).map(({ from, text, at, files = [] }) => ({
    from,
    at,
    text: [text, ...files.map(attached)].filter(Boolean).join('\n')
  }));

export const startThreads = (): Unsubscribe[] => [
  openPayRoom('linkedin', ({ actorId, happened }) => {
    // Two things can happen before they look at it once.
    const cue = pendingTasks('people.read').find(({ key }) => key === `read:${actorId}`)?.payload.cue;
    askToRead(actorId, [cue, happened].filter(Boolean).join('\n'));
  }),
  onTask('people.read', async ({ actorId, cue, mustReply }, task) => {
    const actor = getActor(actorId);
    if (!actor || (!threadOf(actorId) && !cue)) return;
    if (!brainAvailable('react')) return waitedFor(task) > 4 * DAY ? undefined : { retryIn: 20 * MINUTE };
    try {
      const latest = (threadOf(actorId)?.messages ?? []).slice(-6).flatMap(({ files }) => files ?? []);
      const pictures = latest.flatMap((file) => pictureIn(file) ?? []).slice(-3);
      if (pictures.length) await look(pictures);
      const { decision, delayMs, messages, reaction } = await converse({
        actorId,
        channel: 'linkedin',
        place: { app: 'linkedin', ref: actorId },
        transcript: transcriptOf(actorId),
        situation: [situationOf(actor), cue].filter(Boolean).join('\n'),
        // Somebody in the middle of a conversation stays up for it.
        leaves: (ms) =>
          ms < 20 * MINUTE || hurried()
            ? ms
            : awakeAt(clock.now() + ms, zoneOfPlace(actor.location)) - clock.now(),
        mustReply
      });
      if (threadOf(actorId))
        edit(actorId, (t) => {
          t.seenAt = decision === 'ignore' ? t.seenAt : clock.now();
          if (messages.length && delayMs < 3 * MINUTE) t.typingUntil = clock.now() + delayMs;
        });
      if (messages.length)
        schedule('people.say', { actorId, messages, reaction }, { in: delayMs, key: `say:${actorId}` });
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 4 * DAY) return { retryIn: 15 * MINUTE };
      throw error;
    }
  }),
  onTask('people.say', ({ actorId, messages }, task) => {
    messages.forEach((text, i) => receive(actorId, text, task.at + i * 4 * SECOND));
    noteAbout(actorId, null, 0, 1);
  })
];
