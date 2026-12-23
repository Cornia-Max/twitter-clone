import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { mirror, untouched } from '@/mirror';
import { brain } from '@/brain';
import { createAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { saveCompany } from '@/world/company';
import { setHolding } from '@/world/holdings';
import { orgActor, ORGS } from '@/world/orgs';
import { perform } from '@/world/deeds';
import { closeTestWorld, openTestWorld, pass } from '@/modules/x/engine/test-world';
import { gitStore } from '../../git/store';
import { getApi, getRawFile } from '../data/client';
import { changed } from './changes';
import { housePowers, startHouse } from './house';
import { startReal } from './real';
import { textAt } from './desk';
import { findRepo, threads } from './state';
import type { ApiRepo } from '../data/api';
import type { Company } from '@/contracts/company';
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

const issue = (number: number, title: string, created_at: string): object => ({
  number,
  title,
  body: '',
  state: 'open',
  user: { login: 'someone' },
  labels: [],
  comments: 0,
  created_at,
  updated_at: created_at,
  closed_at: null
});
const ISSUES = [
  issue(30, 'Broken link in chapter 2', '2026-02-01T00:00:00Z'),
  issue(12, 'Notebook crashes on Windows', '2025-02-01T00:00:00Z')
];
const withIssues = (url: string): RawResponse => {
  const path = new URL(url).pathname.toLowerCase();
  const num = /claude-cookbooks\/issues\/(\d+)$/.exec(path)?.[1];
  if (path.endsWith('claude-cookbooks/issues')) return ok(ISSUES);
  if (num) return ok(ISSUES.find((one) => (one as { number: number }).number === Number(num)));
  if (/claude-cookbooks\/issues\/\d+\/comments$/.test(path)) return ok([]);
  return answer(url);
};

it('closes the issue that was named by its title, and asks when none is named', async () => {
  vi.spyOn(untouched, 'raw').mockImplementation((url) => Promise.resolve(withIssues(url)));
  expect(
    await act('gh_issues', 'claude-cookbooks issue "Notebook crashes on Windows"\ndo: close')
  ).toMatchObject({
    done: expect.stringContaining('/issues/12')
  });
  expect(threads.get().byId['anthropics/claude-cookbooks#12'].state).toBe('closed');
  expect(threads.get().byId['anthropics/claude-cookbooks#30']).toBeUndefined();
  expect(await act('gh_issues', 'claude-cookbooks\nwhich: the crash\ndo: close')).toMatchObject({
    refused: expect.stringContaining('#30 "Broken link in chapter 2"')
  });
});

it('keeps the settings of two repositories in one order apart and says what is not there', async () => {
  const done = await act(
    'gh_settings',
    'hh-rlhf\narchived: yes\n\nclaude-cookbooks\ndescription: Recipes\n\nold-tool\narchived: yes'
  );
  expect(done).toMatchObject({ done: expect.stringMatching(/Did not work: old-tool \(.*old-tool/) });
  expect((await getApi<ApiRepo>('/repos/anthropics/hh-rlhf')).data?.archived).toBe(true);
  expect((await getApi<ApiRepo>('/repos/anthropics/claude-cookbooks')).data).toMatchObject({
    archived: false,
    description: 'Recipes'
  });
});

it('changes a repository that was opened here like any other', async () => {
  vi.spyOn(brain, 'json').mockResolvedValue({
    description: 'Notes',
    readme: '# quiet-hours\n',
    whole: '# quiet-hours\n\nOpen at night.\n',
    edits: [],
    title: 'Say when it is open',
    summary: 'says when it is open',
    notes: 'First one.',
    tag: 'v0.1.0'
  } as never);
  await act('gh_new', 'quiet-hours');
  const text = async (): Promise<string | null> => textAt('anthropics/quiet-hours', 'README.md');
  expect(await act('gh_file', 'quiet-hours\nsay when it is open')).toHaveProperty('done');
  expect(await text()).toContain('Open at night');
  expect(await act('gh_file', 'quiet-hours\nback: yes')).toHaveProperty('done');
  expect(await text()).toBe('# quiet-hours\n');
  expect(await act('gh_release', 'quiet-hours')).toHaveProperty('done');
  await act('gh_settings', 'quiet-hours\nname: night-hours\narchived: yes');
  expect(findRepo('anthropics/night-hours')).toMatchObject({
    archived: true,
    releases: [{ tag: 'v0.1.0' }]
  });
});

it('works with the account of the player for a company of their own', async () => {
  saveCompany({ id: 'c1', name: 'Harbourline', status: 'active' } as Company);
  await createAccount({
    service: 'github',
    username: 'harbourline',
    displayName: 'Harbourline',
    email: 'team@harbourline.example',
    password: 'x'
  });
  rememberActor({ ...orgActor(org), id: 'co:c1', name: 'Harbourline', real: false, simulatable: true });
  vi.spyOn(brain, 'json').mockResolvedValue({ description: 'Maps', readme: '# maps\n' } as never);
  const own = (id: string, text: string): ReturnType<typeof perform> =>
    perform('co:c1', id, { text }, clock.now(), true);
  expect(await own('gh_new', 'maps')).toMatchObject({ done: expect.stringContaining('harbourline/maps') });
  expect(await own('gh_settings', 'maps\ndescription: Tide maps')).toHaveProperty('done');
  expect(findRepo('harbourline/maps')).toMatchObject({ description: 'Tide maps', owner: 'harbourline' });
  await own('gh_delete', 'maps');
  expect(findRepo('harbourline/maps')).toBeUndefined();
});

it('finds a repository by its exact name when GitHub answers no more questions', async () => {
  vi.spyOn(untouched, 'raw').mockImplementation((url) =>
    Promise.resolve(
      url.startsWith('https://api.github.com')
        ? { status: 403, contentType: 'application/json', body: '{"message":"API rate limit exceeded"}' }
        : url.includes('/skills/')
          ? ok('# Skills')
          : { status: 404, contentType: '', body: '' }
    )
  );
  const other = ORGS.find(({ domain }) => domain === 'openai.com')!;
  const lab = orgActor(other).id;
  setHolding({
    companyId: lab,
    name: other.name,
    domain: other.domain,
    share: 0.8,
    costCents: 1,
    since: clock.now(),
    control: true
  });
  const limited = (id: string, text: string): ReturnType<typeof perform> =>
    perform(lab, id, { text }, clock.now(), true);
  expect(await limited('gh_settings', 'the skills repository\ndescription: What it can learn')).toMatchObject(
    {
      done: expect.stringContaining('github.com/openai/skills')
    }
  );
  expect(await limited('gh_settings', 'the oldest one\narchived: yes')).toMatchObject({
    refused: expect.stringMatching(/questions an hour.*exact name/)
  });
  expect(await limited('gh_release', 'skills\nnotes: what is new')).toMatchObject({
    refused: expect.stringContaining('tag')
  });
});

// Last: GitHub is not asked again for a while after this.
it('shows what the company did when GitHub answers nothing any more', async () => {
  const path = '/repos/anthropics/hh-rlhf/releases?per_page=10';
  await act('gh_release', 'hh-rlhf\ntag: v1.0\ntitle: Spring clean\nnotes: Shorter.');
  vi.spyOn(untouched, 'raw').mockResolvedValue({ status: 403, contentType: 'application/json', body: '{}' });
  const { data, partial } = await getApi<{ tag_name: string }[]>(path, true);
  expect(data?.map(({ tag_name }) => tag_name)).toEqual(['v1.0']);
  expect(partial).toBe(true);
  expect((await getApi('/repos/anthropics/hh-rlhf/branches')).data).toBeNull();
});
