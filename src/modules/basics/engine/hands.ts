import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { bus } from '@/kernel/bus';
import { getActor } from '@/world/actors';
import { sms } from '@/world/comms';
import { openRoom, parcel, warnOfKeys } from '@/world/hands';
import { threadKey } from './numbers';
import { threadsState } from './threads-state';
import { lineOf, typingTime } from './texting';
import type { Unsubscribe } from '@/contracts/common';
import type { SmsMessage } from '@/contracts/comms';
import type { Room } from '@/contracts/hands';

/* Text messages as a place where people come back with what they did. */

const UPLOADS = 'sms_uploads';

const said = (ref: string, after: number): SmsMessage[] => {
  const key = threadKey(ref);
  return sms.get().messages.filter((m) => m.at > after && threadKey(m.thread) === key);
};

const room: Room = {
  app: 'sms',
  where: () =>
    'text messages, just the two of them, from phone to phone. Pictures and videos go along, no other files: what stands in a file they write out in the message when it is short, put online somewhere, or show as a picture',
  refuses: ({ mime, sizeBytes }) =>
    !/^(image|video)\//.test(mime)
      ? 'text messages carry pictures and videos only'
      : sizeBytes > 100 * 1024 * 1024
        ? 'it is too big for a text message'
        : null,
  say: async ({ actorId, ref, text, files, at }) => {
    if (getActor(actorId)?.relation.blockedPlayer) return false;
    const pictures = await Promise.all(files.map((file) => parcel(file, UPLOADS)));
    // A phone sends the picture by itself and the words before it.
    const parts = text
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean);
    const bodies = parts.length > 3 ? [...parts.slice(0, 2), parts.slice(2).join('\n')] : parts;
    if (!bodies.length && !pictures.length) return false;
    let when = Math.max(at, clock.now() - at > MINUTE ? at : clock.now());
    for (const body of bodies) {
      when += typingTime(body);
      schedule('basics.text.say', { thread: ref, actorId, body }, { at: when });
    }
    for (const media of pictures) {
      when += 3 * SECOND;
      schedule('basics.text.say', { thread: ref, actorId, body: '', media }, { at: when });
    }
    return true;
  },
  heard: ({ ref, after }) => said(ref, after).map(lineOf),
  files: ({ ref, after }) =>
    said(ref, after)
      .filter(({ direction }) => direction === 'out')
      .flatMap(({ id }) => {
        const item = threadsState.get().media[id];
        return item
          ? [{ name: item.name ?? `${id}.${item.kind === 'video' ? 'mp4' : 'jpg'}`, url: item.url }]
          : [];
      })
};

export const startTextHands = (): Unsubscribe[] => [
  openRoom(room),
  bus.on('sms.sent', ({ body }) => warnOfKeys(body))
];
