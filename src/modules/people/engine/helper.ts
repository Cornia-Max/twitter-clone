import { oneLine } from '@/brain/quote';
import { getActor } from '@/world/actors';
import { helpIn } from '@/world/helper';
import { look } from '@/world/pictures';
import { postById, saidIn } from './feed';
import { nameOf, threads } from './state';
import { readable, send, threadOf } from './threads';
import type { Unsubscribe } from '@/contracts/common';
import type { Talk } from '@/world/helper';

/** Something the player publishes; with somebody else's post when they share that. */
async function postTalk(sharedId: string): Promise<Talk> {
  const shared = sharedId ? postById(sharedId) : undefined;
  if (shared?.media?.length) await look(shared.media);
  return {
    app: 'linkedin',
    ref: `post${sharedId && `:${sharedId}`}`,
    with: 'everybody',
    lines: shared
      ? [{ mine: false, name: nameOf(shared.authorId), text: saidIn(shared), at: shared.at }]
      : [],
    stamp: 'new',
    place: `A LinkedIn post${shared ? ' that shares the one above' : ''}: a few short paragraphs, plain, no hashtags, nothing that sounds like advertising.`,
    maxLength: 3000,
    open: true,
    closed: true
  };
}

/** LinkedIn for the player's assistant. `ref` is whoever is written to, or 'post' for something published. */
export const startHelping = (): Unsubscribe =>
  helpIn('linkedin', {
    read: async (ref) => {
      if (ref.startsWith('post')) return postTalk(ref.slice(5));
      const actor = getActor(ref);
      if (!actor) return undefined;
      const all = await readable(threadOf(ref)?.messages.slice(-40) ?? []);
      return {
        app: 'linkedin',
        ref,
        with: actor.name,
        actorId: ref,
        subject: threadOf(ref)?.subject,
        lines: all.map(({ message: { from, at }, text, files }) => ({
          mine: from === 'player',
          name: actor.name,
          text,
          at,
          files
        })),
        stamp: all.at(-1)?.message.id ?? 'new',
        place:
          'A LinkedIn message: two to four short sentences to somebody one knows from work or not at all, no subject line, no name at the end.',
        facts: actor.headline && `${actor.name} on LinkedIn: ${oneLine(actor.headline)}.`
      };
    },
    send: (ref, text) =>
      send(ref, text).ok ? undefined : 'They are not in your network. A message to them needs Premium.',
    path: (ref) => `/messaging/${ref}`,
    waiting: (since) =>
      Object.values(threads.get().byId)
        .filter((t) => t.messages.at(-1)?.from === 'actor' && t.messages.at(-1)!.at >= since)
        .sort((a, b) => b.messages.at(-1)!.at - a.messages.at(-1)!.at)
        .slice(0, 6)
        .map(({ id }) => id),
    hears: (ref) => !ref.startsWith('post'),
    listen: (arrived) =>
      threads.subscribe(({ byId }, before) => {
        for (const thread of Object.values(byId)) {
          const last = thread.messages.at(-1);
          if (last?.from === 'actor' && before.byId[thread.id]?.messages.at(-1)?.id !== last.id)
            arrived(thread.id);
        }
      })
  });
