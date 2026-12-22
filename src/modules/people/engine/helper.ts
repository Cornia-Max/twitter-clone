import { oneLine } from '@/brain/quote';
import { getActor } from '@/world/actors';
import { helpIn } from '@/world/helper';
import { threads } from './state';
import { send, threadOf } from './threads';
import type { Unsubscribe } from '@/contracts/common';

/** LinkedIn messages for the player's assistant. `ref` is whoever is written to. */
export const startHelping = (): Unsubscribe =>
  helpIn('linkedin', {
    read: (ref) => {
      const actor = getActor(ref);
      if (!actor) return undefined;
      const all = threadOf(ref)?.messages.slice(-40) ?? [];
      return {
        app: 'linkedin',
        ref,
        with: actor.name,
        actorId: ref,
        subject: threadOf(ref)?.subject,
        lines: all.map((m) => ({
          mine: m.from === 'player',
          name: actor.name,
          text: m.text,
          at: m.at,
          files: m.files?.map(({ name }) => name)
        })),
        stamp: all.at(-1)?.id ?? 'new',
        place:
          'A LinkedIn message: two to four short sentences to somebody one knows from work or not at all, no subject line, no name at the end.',
        facts: actor.headline && `${actor.name} on LinkedIn: ${oneLine(actor.headline)}.`
      };
    },
    send: (ref, text) =>
      send(ref, text).ok ? undefined : 'They are not in your network. A message to them needs Premium.',
    path: (ref) => `/messaging/${ref}`,
    listen: (arrived) =>
      threads.subscribe(({ byId }, before) => {
        for (const thread of Object.values(byId)) {
          const last = thread.messages.at(-1);
          if (last?.from === 'actor' && before.byId[thread.id]?.messages.at(-1)?.id !== last.id)
            arrived(thread.id);
        }
      })
  });
