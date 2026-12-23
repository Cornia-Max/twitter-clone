import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { rememberActor } from '@/world/actors';
import { saveCompany } from '@/world/company';
import { setHolding } from '@/world/holdings';
import { orgActor, ORGS } from '@/world/orgs';
import { enact, perform } from '@/world/deeds';
import { recall } from '@/world/journal';
import { closeTestWorld, openTestWorld, world } from '@/modules/x/engine/test-world';
import { startHouse, whichPosts } from './house';
import { savePage } from './network';
import { layJobs, orgAt, pageOf, pages, takeOff } from './pages';
import { PAGE, posts } from './state';
import type { Company } from '@/contracts/company';
import type { Unsubscribe } from '@/contracts/common';
import type { CompanyPage, Post } from './types';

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

const ruling = {
  check: '',
  possible: true,
  outcome: 'Anthropic posted that it is hiring.',
  effects: [{ id: 'li_post', amount: null, text: 'We are hiring.' }],
  public: true,
  importance: 0.3,
  headline: null,
  kind: 'other',
  touches: [],
  later: [],
  towardsPlayer: 0
};

it('looks once more at an order that was turned down on a doubt', async () => {
  const asked: string[] = [];
  world.answer = ({ task, prompt }) => {
    if (task !== 'world.referee') return {};
    asked.push(prompt);
    return asked.length > 1
      ? ruling
      : {
          ...ruling,
          possible: false,
          outcome: 'Nothing is done: the appointment is unverified.',
          effects: []
        };
  };
  const done = await enact(firm, 'Post on LinkedIn that we are hiring', { ordered: true });
  expect(asked).toHaveLength(2);
  expect(asked[1]).toContain('unverified');
  expect(done?.did).toHaveLength(1);
  expect(live()).toHaveLength(1);
});

it('does not remember as done what did not work', async () => {
  world.answer = ({ task }) =>
    task === 'world.referee'
      ? {
          ...ruling,
          outcome: 'The post about penguins is gone.',
          effects: [{ id: 'li_change', amount: null, text: 'penguins\ndo: delete' }]
        }
      : {};
  const done = await enact(firm, 'Delete the post about penguins', { ordered: true });
  expect(done?.failed).toHaveLength(1);
  expect(recall({ actorId: firm, about: 'penguins', limit: 12, at: clock.now() }).join()).not.toContain(
    'is gone'
  );
});

it('finds the page of a company under every address people write', () => {
  for (const slug of ['anthropic', 'anthropicresearch', 'AnthropicAI', 'anthropic.com'])
    expect(orgAt(slug)?.domain).toBe('anthropic.com');
  expect(orgAt('no-such-company-at-all')).toBeUndefined();
});

it('posts on the page of a company the player founded', async () => {
  saveCompany({ id: 'c1', name: 'Harbourline', status: 'active' } as Company);
  rememberActor({ ...orgActor(org), id: 'co:c1', name: 'Harbourline', real: false, simulatable: true });
  const own = (): ReturnType<typeof perform> =>
    perform('co:c1', 'li_post', { text: 'pin: no\n\nThe harbour map is out.' }, clock.now(), true);
  expect(await own()).toHaveProperty('refused');
  savePage({ name: 'Harbourline', slug: 'harbourline', tagline: '', about: '' } as unknown as CompanyPage);
  expect(await own()).toHaveProperty('done');
  expect(live()).toMatchObject([{ authorId: PAGE, text: 'The harbour map is out.' }]);
});
