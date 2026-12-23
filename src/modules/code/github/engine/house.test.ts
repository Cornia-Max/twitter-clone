import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { mirror, untouched } from '@/mirror';
import { brain } from '@/brain';
import { setHolding } from '@/world/holdings';
import { orgActor, ORGS } from '@/world/orgs';
import { perform } from '@/world/deeds';
import { closeTestWorld, openTestWorld, pass } from '@/modules/x/engine/test-world';
import { gitStore } from '../../git/store';
import { getApi, getRawFile } from '../data/client';
import { changed } from './changes';
import { housePowers, startHouse } from './house';
import { startReal } from './real';
import { findRepo } from './state';
import type { ApiRepo } from '../data/api';
import type { Unsubscribe } from '@/contracts/common';
import type { RawResponse } from '@/contracts/mirror';

const repo = (name: string, stars: number, created: string): object => ({
  id: stars,
  name,
  full_name: `anthropics/${name}`,
  owner: { login: 'anthropics', type: 'Organization', avatar_url: '' },
  description: `About ${name}`,
  stargazers_count: stars,
  forks_count: 1,
  open_issues_count: 1,
  topics: [],
  archived: false,
  fork: false,
  created_at: created,
  pushed_at: created,
  updated_at: created,
  default_branch: 'main'
});
const OLD = repo('hh-rlhf', 100, '2022-04-10T00:00:00Z');
const NEW = repo('claude-cookbooks', 900, '2023-08-15T00:00:00Z');
const ok = (value: unknown): RawResponse => ({
  status: 200,
  contentType: 'application/json',
  body: typeof value === 'string' ? value : JSON.stringify(value)
});
/** A small real GitHub. */
function answer(url: string): RawResponse {
  const { hostname, pathname } = new URL(url);
  const path = pathname.toLowerCase();
  if (hostname === 'raw.githubusercontent.com')
    return path.endsWith('/readme.md')
      ? ok('# HH-RLHF\n\nData.\n')
      : { status: 404, contentType: '', body: '' };
  if (/^\/(orgs|users)\/anthropics\/repos/.test(path)) return ok([NEW, OLD]);
  if (path === '/repos/anthropics/hh-rlhf') return ok(OLD);
  if (path === '/repos/anthropics/claude-cookbooks') return ok(NEW);
  if (path === '/orgs/anthropics' || path === '/users/anthropics')
    return ok({ login: 'anthropics', name: 'Anthropic', type: 'Organization', public_repos: 2 });
  return { status: 404, contentType: 'application/json', body: '{"message":"Not Found"}' };
}

const org = ORGS.find(({ domain }) => domain === 'anthropic.com')!;
let firm = '';
let stops: Unsubscribe[] = [];
const act = (id: string, text: string): ReturnType<typeof perform> =>
  perform(firm, id, { text }, clock.now(), true);

beforeEach(async () => {
  await openTestWorld();
  vi.spyOn(untouched, 'raw').mockImplementation((url) => Promise.resolve(answer(url)));
  changed.set(() => ({ repos: {}, orgs: {} }));
  stops = [...startReal(), ...startHouse()];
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
  await pass(1000);
});
afterEach(() => {
  for (const stop of stops) stop();
  vi.restoreAllMocks();
  closeTestWorld();
});

it('archives the old repository everywhere and takes it back', async () => {
  await act('gh_settings', 'the oldest\narchived: yes');
  expect((await getApi<ApiRepo>('/repos/anthropics/hh-rlhf')).data?.archived).toBe(true);
  await act('gh_settings', 'hh-rlhf\narchived: no');
  expect((await getApi<ApiRepo>('/repos/anthropics/hh-rlhf')).data?.archived).toBe(false);
});

it('takes a deleted repository from every answer and brings it back', async () => {
  await act('gh_delete', 'hh-rlhf');
  expect((await getApi('/repos/anthropics/hh-rlhf')).data).toBeNull();
  const raw = await mirror.raw('https://raw.githubusercontent.com/anthropics/hh-rlhf/main/README.md');
  expect(raw?.status).toBe(404);
  await act('gh_restore', 'hh-rlhf');
  expect((await getApi<ApiRepo>('/repos/anthropics/hh-rlhf')).data?.full_name).toBe('anthropics/hh-rlhf');
});

it('commits a README that git and the page both show', async () => {
  vi.spyOn(brain, 'json').mockResolvedValue({
    whole: '# HH-RLHF\n\nData.\n\nNo longer maintained.\n',
    edits: [],
    title: 'Say that it is no longer maintained',
    summary: 'says that it is no longer maintained'
  } as never);
  await act('gh_file', 'hh-rlhf\nsay that it is no longer maintained');
  expect(await getRawFile('anthropics/hh-rlhf', 'main', 'README.md')).toContain('No longer maintained');
});

it('opens a new repository with a README, and takes it off again', async () => {
  vi.spyOn(brain, 'json').mockResolvedValue({
    description: 'Notes for people who work at night',
    readme: '# quiet-hours\n\nNothing but this page yet.\n'
  } as never);
  const done = await act('gh_new', 'quiet-hours\nlicense: MIT\nreadme: what Quiet Hours is');
  expect(done).toMatchObject({ done: expect.stringContaining('github.com/anthropics/quiet-hours') });
  const repo = findRepo('anthropics/quiet-hours')!;
  const tip = await gitStore(repo.volume).ref('refs/heads/main');
  expect(tip).toBeTruthy();
  expect(repo).toMatchObject({ private: false, description: 'Notes for people who work at night' });
  expect(await act('gh_new', 'quiet-hours')).not.toHaveProperty('done');
  await act('gh_new', 'quiet-hours\nback: yes');
  expect(findRepo('anthropics/quiet-hours')).toBeUndefined();
});

it('grants nothing to a company the player does not run', () => {
  setHolding({
    companyId: firm,
    name: org.name,
    domain: org.domain,
    share: 0.1,
    costCents: 1,
    since: clock.now(),
    control: false
  });
  expect(housePowers(orgActor(org))).toEqual([]);
});
