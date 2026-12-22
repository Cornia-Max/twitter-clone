import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { setHolding } from '@/world/holdings';
import { orgActor, ORGS } from '@/world/orgs';
import { perform } from '@/world/deeds';
import { closeTestWorld, openTestWorld } from '@/modules/x/engine/test-world';
import { changed, changeOf } from './changed';
import { startHouse } from './house';
import { youtube } from './videos';
import type { Unsubscribe } from '@/contracts/common';

const org = ORGS.find(({ domain }) => domain === 'anthropic.com')!;
const PATH = '/@anthropic-ai';
const video = (id: string, title: string, days: number, views: string): object => ({
  id,
  title,
  text: '',
  channel: 'Anthropic',
  channelPath: PATH,
  views,
  publishedAt: clock.now() - days * 86_400_000
});
let firm = '';
let stops: Unsubscribe[] = [];
const act = (id: string, text: string): ReturnType<typeof perform> =>
  perform(firm, id, { text }, clock.now(), true);

beforeEach(async () => {
  await openTestWorld();
  changed.set(() => ({ videos: {}, channels: {} }));
  youtube.set((s) => {
    s.videos = Object.fromEntries(
      [
        video('aaaaaaaaaaa', 'Claude for the kitchen', 1, '20K'),
        video('bbbbbbbbbbb', 'What is interpretability?', 90, '1.2M')
      ].map((one) => [(one as { id: string }).id, one])
    ) as never;
    s.about[PATH] = { name: 'Anthropic', latest: ['aaaaaaaaaaa', 'bbbbbbbbbbb'], at: clock.now() };
  });
  stops = startHouse();
  firm = orgActor(org).id;
  setHolding({
    companyId: firm,
    name: org.name,
    domain: org.domain,
    share: 0.8,
    costCents: 1,
    since: clock.now(),
    control: true
  });
});
afterEach(() => {
  for (const stop of stops) stop();
  vi.restoreAllMocks();
  closeTestWorld();
});

it('finds the video that was meant and changes it', async () => {
  await act('yt_video', 'the most watched\ntitle: Inside a model\ncomments: off');
  expect(changeOf('bbbbbbbbbbb')).toMatchObject({ title: 'Inside a model', commentsOff: true });
  await act('yt_video', 'our latest video\nvisibility: unlisted');
  expect(changeOf('aaaaaaaaaaa')?.state).toBe('unlisted');
  await act('yt_video', 'our latest video\nundo: yes');
  expect(changeOf('aaaaaaaaaaa')).toBeUndefined();
});

it('says that a deleted video does not come back', async () => {
  await act('yt_video', 'our latest video\nvisibility: delete');
  await act('yt_video', 'our latest video\nundo: yes');
  expect(changeOf('aaaaaaaaaaa')?.state).toBe('deleted');
});
