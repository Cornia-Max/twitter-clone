import { afterEach, beforeEach, expect, it } from 'vitest';
import { clock, HOUR } from '@/kernel/clock';
import { keepSight } from '@/world/pictures/look';
import { placeOf } from '@/world/helper/state';

import { accountOfActor, me } from './accounts';
import { startHelping } from './helper';
import { allPeople } from './population';
import { putPosts, writtenPost } from './posts';
import { createPost } from './publish';
import { xNotifications } from './state';
import { closeTestWorld, openTestWorld } from './test-world';
import type { Unsubscribe } from '@/contracts/common';
import type { StoredPost } from './types';

let stops: Unsubscribe[] = [];
beforeEach(async () => {
  await openTestWorld();
  stops = startHelping();
});
afterEach(async () => {
  stops.forEach((stop) => stop());
  await closeTestWorld();
});

const gif = {
  id: 'g',
  kind: 'gif' as const,
  url: 'https://media.tenor.com/a/patrick.mp4',
  provenance: 'mirrored' as const
};

it('sees that a reply without a word waits for an answer, and what it says', async () => {
  keepSight(gif, { shows: 'A starfish.', says: 'You are an idiot.', tone: 'mocking', from: '' });
  const post = createPost({ text: 'We are hiring in Ohio' });
  const author = accountOfActor(allPeople()[0]);
  const reply = (text: string, media: StoredPost['media']): StoredPost => ({
    ...writtenPost({ author, text, at: clock.now(), replyTo: post as never }),
    media
  });
  const [wordless, tiny] = [reply('', [gif]), reply('ok', [])];
  putPosts([wordless, tiny]);
  xNotifications.set((s) => {
    for (const { id } of [wordless, tiny])
      s.items.unshift({
        id: `n${id}`,
        kind: 'reply',
        postId: id,
        accountId: me()!.id,
        at: clock.now()
      } as never);
  });
  expect(placeOf('x')?.waiting?.(clock.now() - HOUR)).toEqual([wordless.id]);
  const talk = await placeOf('x')!.read(wordless.id);
  expect(talk?.lines.at(-1)?.text).toContain('usually sent to say "You are an idiot."');
});
