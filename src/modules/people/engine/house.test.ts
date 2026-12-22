import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { setHolding } from '@/world/holdings';
import { orgActor, ORGS } from '@/world/orgs';
import { perform } from '@/world/deeds';
import { closeTestWorld, openTestWorld } from '@/modules/x/engine/test-world';
import { startHouse, whichPosts } from './house';
import { layJobs, pageOf, pages, takeOff } from './pages';
import { posts } from './state';
import type { Unsubscribe } from '@/contracts/common';
import type { Post } from './types';

const org = ORGS.find(({ domain }) => domain === 'anthropic.com')!;
let firm = '';
let stops: Unsubscribe[] = [];
const act = (id: string, text: string): ReturnType<typeof perform> =>
  perform(firm, id, { text }, clock.now(), true);
const live = (): Post[] => posts.get().items.filter(({ deleted }) => !deleted);

beforeEach(async () => {
  await openTestWorld();
  posts.set((s) => void (s.items = []));
  pages.set((s) => void (s.byId = {}));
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

it('posts as the company, pins it, changes and deletes it', async () => {
  await act('li_post', 'pin: yes\ntext: We are opening an office in Austin.\n\nCome by.');
  expect(live()).toMatchObject([{ authorId: firm, text: 'We are opening an office in Austin.\n\nCome by.' }]);
  expect(pageOf(firm)?.pinnedId).toBe(live()[0].id);
  await act('li_change', 'the post about Austin\ndo: edit\ntext: The office in Austin opens in May.');
  expect(live()[0].text).toBe('The office in Austin opens in May.');
  await act('li_change', 'our last post\ndo: delete');
  expect(live()).toEqual([]);
});

it('asks back when several posts could be meant', async () => {
  await act('li_post', 'text: The first note about safety');
  await act('li_post', 'text: Another note about safety');
  expect(whichPosts(live(), 'the one about safety')).toContain('not clear');
});

it('takes a real position out of every list and puts it back', async () => {
  const job = {
    id: 'gh-anthropic-1',
    title: 'Research Engineer',
    company: 'Anthropic',
    domain: 'anthropic.com',
    location: '',
    at: 0,
    url: ''
  };
  takeOff(firm, job);
  expect(layJobs([job])).toEqual([]);
  await act('li_job', 'Research Engineer\ndo: back');
  expect(layJobs([job])).toEqual([job]);
});
