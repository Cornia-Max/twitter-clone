import { bus } from '@/kernel/bus';
import { helpIn } from '@/world/helper';
import { lineOf, sendText } from './texting';
import { setBlocked } from './contacts';
import { threadKey } from './numbers';
import { changeThread, isSuspect, threadOf } from './threads';
import type { Unsubscribe } from '@/contracts/common';

/** Text messages for the player's assistant. `ref` is the number, as threads are kept by it. */
export const startHelping = (): Unsubscribe =>
  helpIn('messages', {
    read: (ref) => {
      const { messages, shown, address, meta, blocked } = threadOf(ref);
      const answered = /\d/.test(address) && !meta.stopped && !blocked;
      return {
        app: 'messages',
        ref: threadKey(ref),
        with: shown.name,
        address,
        // Whoever writes from another number than their own is still the one who rang from it.
        actorId: shown.actorId ?? messages.findLast((m) => m.actorId)?.actorId,
        lines: messages.slice(-60).map((m) => ({
          mine: m.direction === 'out',
          name: shown.name,
          text: lineOf(m).text,
          at: m.at
        })),
        stamp: messages.at(-1)?.id ?? 'new',
        place: 'A text message on the phone: one to three short sentences, no greeting, no name at the end.',
        warning: isSuspect(threadOf(ref))
          ? 'The phone suspects spam here. Do not open links or send codes.'
          : undefined,
        closed: !answered,
        steps: [
          {
            id: 'spam',
            label: 'Block and report',
            what: 'blocks this number and reports it as spam',
            run: () => {
              setBlocked(address, true);
              changeThread(threadKey(ref), (m) => void (m.spam = true));
              return 'Blocked.';
            }
          }
        ]
      };
    },
    send: (ref, text) => {
      sendText(threadOf(ref).address, text);
      return undefined;
    },
    path: (ref) => `/thread/${encodeURIComponent(threadOf(ref).address)}`,
    listen: (arrived) => bus.on('sms.received', ({ thread }) => arrived(threadKey(thread)))
  });
