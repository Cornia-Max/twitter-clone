import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, HOUR } from '@/kernel/clock';
import { brain } from '@/brain';
import { mirror, untouched } from '@/mirror';
import { createAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { saveCompany } from '@/world/company';
import { setHolding } from '@/world/holdings';
import { orgActor, ORGS } from '@/world/orgs';
import { perform } from '@/world/deeds';
import { closeTestWorld, openTestWorld, pass } from '@/modules/x/engine/test-world';
import { getHub, getHubText } from '../data/client';
import { changed, changeOf } from './changes';
import { choose, housePowers, inWords, itemsOf, nameOf, startHouse } from './house';
import { findRepo, threads } from './state';
import { fields } from '@/world/orders';
import { deleteRepo } from './repos';
import { realKey, startReal } from './real';
import { hubService } from './service';
import type { Company } from '@/contracts/company';
import type { Unsubscribe } from '@/contracts/common';
import type { RawResponse } from '@/contracts/mirror';

const CARD = '---\nlicense: mit\ntags:\n- rlhf\n---\n# HH-RLHF\n\nHuman preference data.\n';
const row = (id: string, downloads: number, createdAt: string): object => ({
  id,
  author: id.split('/')[0],
  downloads,
  likes: downloads / 10,
  createdAt,
  lastModified: createdAt,
  private: false,
  gated: false,
  tags: ['license:mit', 'rlhf', 'arxiv:2204.05862']
});
const OLD = row('Anthropic/hh-rlhf', 5000, '2022-12-08T20:11:33.000Z');
const NEW = row('Anthropic/EconomicIndex', 9000, '2025-02-06T00:00:00.000Z');
const ok = (value: unknown, contentType = 'application/json'): RawResponse => ({
  status: 200,
  contentType,
  body: typeof value === 'string' ? value : JSON.stringify(value)
});

/** A small real Hub, as strict as the real one: lists know only the exact spelling, Spaces have no downloads. */
function answer(url: string): RawResponse {
  const { pathname, searchParams } = new URL(url);
  const path = decodeURIComponent(pathname);
  if (path === '/api/datasets') return ok(searchParams.get('author') === 'Anthropic' ? [NEW, OLD] : []);
  if (path === '/api/spaces' && searchParams.getAll('expand[]').includes('downloads'))
    return { status: 400, contentType: 'application/json', body: '{"error":"Invalid option"}' };
  if (path === '/api/models' || path === '/api/spaces' || path === '/api/collections') return ok([]);
  if (path.toLowerCase() === '/api/organizations/anthropic/overview')
    return ok({ name: 'Anthropic', fullname: 'Anthropic', numDatasets: 2, details: 'AI safety' });
  if (path === '/datasets-json') return ok({ datasets: [NEW, OLD], numTotalItems: 2 });
  if (path.toLowerCase() === '/api/datasets/anthropic/hh-rlhf')
    return ok({
      ...OLD,
      sha: 'a'.repeat(40),
      cardData: { license: 'mit', tags: ['rlhf'] },
      siblings: [{ rfilename: 'README.md' }]
    });
  if (/^\/api\/datasets\/Anthropic\/hh-rlhf\/tree/i.test(path))
    return ok([{ type: 'file', path: 'README.md', size: CARD.length, oid: 'b'.repeat(40) }]);
  if (/^\/api\/datasets\/Anthropic\/hh-rlhf\/commits/i.test(path))
    return ok([{ id: 'a'.repeat(40), title: 'First' }]);
  if (/^\/datasets\/Anthropic\/hh-rlhf\/raw\/main\/README.md$/i.test(path)) return ok(CARD, 'text/plain');
  return { status: 404, contentType: 'application/json', body: '{"error":"Repository not found"}' };
}

const org = ORGS.find(({ domain }) => domain === 'anthropic.com')!;
let firm = '';
let stops: Unsubscribe[] = [];
const act = (id: string, text: string): ReturnType<typeof perform> =>
  perform(firm, id, { text }, clock.now(), true);

beforeEach(async () => {
  await openTestWorld();
  vi.spyOn(untouched, 'raw').mockImplementation((url) => Promise.resolve(answer(url)));
  changed.set(() => ({ repos: {}, orgs: {}, collections: {}, articles: [] }));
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

it('finds the repository somebody means', () => {
  const items = itemsOf(['anthropic']);
  const ids = (text: string): unknown => {
    const found = choose(items, text);
    return typeof found === 'string' ? found : found.map(({ id }) => id);
  };
  expect(ids('our oldest dataset')).toEqual(['Anthropic/hh-rlhf']);
  expect(ids('the most downloaded dataset')).toEqual(['Anthropic/EconomicIndex']);
  expect(ids('all from 2022')).toEqual(['Anthropic/hh-rlhf']);
  expect(ids('hh-rlhf')).toEqual(['Anthropic/hh-rlhf']);
  expect(ids('dataset hh-rlhf and EconomicIndex')).toHaveLength(2);
  expect(ids('Claude-Weights')).toContain('no repository there');
});

it('reads settings off one line and off several', () => {
  expect(fields('hh-rlhf; visibility: private; gated: off', ['visibility', 'gated'])).toEqual({
    head: 'hh-rlhf',
    visibility: 'private',
    gated: 'off'
  });
  expect(fields('hh-rlhf\nname: new-one', ['name'])).toEqual({ head: 'hh-rlhf', name: 'new-one' });
});

it('takes a real dataset down for everybody, and Hugging Face brings it back when asked', async () => {
  const done = await act('hf_delete', 'our oldest dataset');
  expect(done).toMatchObject({ done: expect.stringContaining('deleted the dataset Anthropic/hh-rlhf') });
  expect((await getHub('/api/datasets/Anthropic/hh-rlhf')).status).toBe(404);
  expect((await getHubText('/datasets/Anthropic/hh-rlhf/raw/main/README.md')).status).toBe(404);
  expect((await getHub<object[]>('/api/datasets?author=Anthropic')).data).toHaveLength(1);
  expect((await getHub('/datasets-json?author=Anthropic')).data).toMatchObject({ numTotalItems: 1 });
  expect((await getHub('/api/organizations/Anthropic/overview')).data).toMatchObject({ numDatasets: 1 });
  expect(await mirror.hfReadme('datasets', 'Anthropic/hh-rlhf')).toBeNull();
  expect((await mirror.raw('https://huggingface.co/api/datasets/Anthropic/hh-rlhf'))?.status).toBe(404);
  expect(await hubService.repo('Anthropic/hh-rlhf', 'dataset')).toBeNull();
  expect(hubService.changed?.('Anthropic/hh-rlhf', 'dataset')).toMatchObject({ gone: true });

  expect(await act('hf_bring_back', 'hh-rlhf')).toMatchObject({
    done: expect.stringContaining('asked the support')
  });
  expect(await act('hf_bring_back', 'hh-rlhf')).toMatchObject({
    refused: expect.stringContaining('asked already')
  });
  await pass(2 * HOUR);
  expect((await getHub('/api/datasets/Anthropic/hh-rlhf')).status).toBe(200);
});

it('gates, hides and renames, and takes it back', async () => {
  await act('hf_settings', 'hh-rlhf\ngated: manual\nname: helpful-harmless\ndiscussions: off');
  const { data } = await getHub<{ id: string; gated: string }>('/api/datasets/Anthropic/helpful-harmless');
  expect(data).toMatchObject({ id: 'Anthropic/helpful-harmless', gated: 'manual' });
  // The old address leads to the new name.
  expect((await getHub('/api/datasets/Anthropic/hh-rlhf')).data).toMatchObject({
    id: 'Anthropic/helpful-harmless'
  });
  expect((await getHubText('/datasets/Anthropic/helpful-harmless/raw/main/README.md')).text).toBe(CARD);
  expect(
    (await mirror.raw('https://huggingface.co/datasets/Anthropic/helpful-harmless/raw/main/README.md'))
      ?.status
  ).toBe(401);
  expect(hubService.access('Anthropic/helpful-harmless', 'dataset')).toBe('required');

  await act('hf_settings', 'helpful-harmless; gated: off; name: hh-rlhf; visibility: private');
  expect(changeOf('dataset', 'Anthropic/hh-rlhf')).toMatchObject({ private: true });
  expect((await getHub('/api/datasets/Anthropic/hh-rlhf')).status).toBe(404);
  await act('hf_settings', 'hh-rlhf; visibility: public');
  expect((await getHub('/api/datasets/Anthropic/hh-rlhf')).data).toMatchObject({ gated: false });
});

it('changes a card for every reader and takes the change back', async () => {
  vi.spyOn(brain, 'json').mockResolvedValue({
    title: 'Clearer card',
    edits: [
      { find: 'license: mit', replace: 'license: apache-2.0' },
      { find: 'Human preference data.', replace: 'Which of two answers people preferred.' }
    ],
    whole: null,
    summary: 'The card says what is in it.',
    impossible: null
  } as never);
  expect(await act('hf_card', 'hh-rlhf\nmake it clearer')).toMatchObject({
    done: expect.stringContaining('The card says')
  });
  expect(await mirror.hfReadme('datasets', 'Anthropic/hh-rlhf')).toContain('Which of two answers');
  const { data } = await getHub<{ tags: string[]; sha: string }>('/api/datasets/Anthropic/hh-rlhf');
  expect(data?.tags).toContain('license:apache-2.0');
  expect(data?.tags).toContain('arxiv:2204.05862');
  expect(data?.tags).not.toContain('license:mit');
  expect((await getHub<object[]>('/api/datasets/Anthropic/hh-rlhf/commits/main?limit=50')).data).toHaveLength(
    2
  );
  await act('hf_take_back', 'hh-rlhf');
  expect((await getHubText('/datasets/Anthropic/hh-rlhf/raw/main/README.md')).text).toBe(CARD);
});

it('puts a note on the page of the organisation and takes it off again', async () => {
  expect(await act('hf_page', 'note: We took hh-rlhf down.\nbio: Safety first')).toMatchObject({
    done: expect.stringContaining('put a note')
  });
  expect((await getHub('/api/organizations/Anthropic/overview')).data).toMatchObject({
    details: 'Safety first'
  });
  const page = await hubService.repo('Anthropic/README', 'space');
  expect(page).not.toBeNull();
  expect(await act('hf_page', 'note: off')).toMatchObject({
    done: expect.stringContaining('took the note off')
  });
  expect(await act('hf_page', 'note: off')).toMatchObject({ refused: expect.stringContaining('no note') });
});

it('gives nobody the keys of a company the player does not run', () => {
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

it('the same buttons work for the owner by hand', () => {
  const key = realKey('dataset', 'Anthropic/hh-rlhf');
  deleteRepo(key);
  expect(changeOf('dataset', 'Anthropic/hh-rlhf')?.deletedAt).toBeDefined();
});

it('does not call missing what the Hub did not tell', async () => {
  const down = ORGS.find(({ domain }) => domain === 'mistral.ai')!;
  vi.spyOn(untouched, 'raw').mockResolvedValue({ status: 503, contentType: '', body: '' });
  setHolding({
    companyId: orgActor(down).id,
    name: down.name,
    domain: down.domain,
    share: 0.8,
    costCents: 1,
    since: clock.now(),
    control: true
  });
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const asked = perform(
    orgActor(down).id,
    'hf_settings',
    { text: 'Mistral-7B-v0.1\ngated: manual' },
    clock.now(),
    true
  );
  await vi.advanceTimersByTimeAsync(600_000);
  vi.useRealTimers();
  expect(JSON.stringify(await asked)).toContain('does not answer right now');
});

it('understands a setting that was said in a sentence', () => {
  expect(inWords('Manual approval gating on EconomicIndex')).toEqual({ gated: 'manual' });
  expect(inWords('Undo the gating on EconomicIndex')).toEqual({ gated: 'off' });
  expect(inWords('EconomicIndex is no longer gated')).toEqual({ gated: 'off' });
  expect(inWords('make hh-rlhf private')).toEqual({ visibility: 'private' });
  expect(inWords('close the discussions of hh-rlhf')).toEqual({ discussions: 'off' });
  expect(inWords('EconomicIndex')).toEqual({});
});

const THREADS = [
  { num: 31, title: 'Bug in the loader', createdAt: '2026-01-02T00:00:00.000Z' },
  { num: 24, title: 'Request: DOI', createdAt: '2024-01-02T00:00:00.000Z' }
].map((one) => ({ ...one, status: 'open', isPullRequest: false, author: { name: 'someone' }, events: [] }));
const withThreads = (url: string): RawResponse => {
  const num = /\/discussions\/(\d+)$/.exec(url)?.[1];
  if (num) return ok(THREADS.find((one) => one.num === Number(num)));
  return url.endsWith('/discussions') ? ok({ discussions: THREADS, count: 2 }) : answer(url);
};
const writes = (made: object): void => void vi.spyOn(brain, 'json').mockResolvedValue(made as never);

it('closes the discussion that was named by its title, not the newest', async () => {
  vi.spyOn(untouched, 'raw').mockImplementation((url) => Promise.resolve(withThreads(url)));
  expect(await act('hf_discussion', 'hh-rlhf\nwhich: "Request: DOI"\ndo: close')).toMatchObject({
    done: expect.stringContaining('/discussions/24')
  });
  const state = Object.values(threads.get().byId).map(({ num, status }) => [num, status]);
  expect(state).toEqual([[24, 'closed']]);
  expect(await act('hf_discussion', 'hh-rlhf\nwhich: the licence one\ndo: close')).toMatchObject({
    refused: expect.stringContaining('#31 "Bug in the loader"')
  });
});

it('understands how a new repository is called', () => {
  for (const said of [
    'dataset name: claude-help-questions',
    'dataset: claude-help-questions',
    'a new dataset called "claude-help-questions"',
    'type: dataset, Anthropic/claude-help-questions',
    'dataset claude-help-questions'
  ])
    expect(nameOf(said)).toEqual({ type: 'dataset', name: 'claude-help-questions' });
});

it('publishes under the name that was ordered', async () => {
  writes({ title: 'Add data', card: '---\nlicense: mit\n---\n# Questions\n', files: [], impossible: null });
  expect(
    await act('hf_publish', 'type: dataset\nname: claude-help-questions\nabout: a few honest questions')
  ).toMatchObject({ done: expect.stringContaining('/datasets/Anthropic/claude-help-questions') });
});

it('makes no collection out of a sentence, and says which repository is not there', async () => {
  expect(await act('hf_collection', 'Our research data')).toHaveProperty('refused');
  expect(changed.get().collections).toEqual({});
  expect(await act('hf_collection', 'Safety data: our datasets')).toHaveProperty('done');
  expect(Object.values(changed.get().collections)).toMatchObject([{ title: 'Safety data' }]);
  expect(await act('hf_collection', 'title: Research data\nadd: hh-rlhf, red-team-2')).toMatchObject({
    done: expect.stringMatching(/1 entry.*Did not work: red-team-2/s)
  });
});

it('changes an article and does not write its instructions into it', async () => {
  const ask = vi.spyOn(brain, 'json').mockResolvedValue({ title: 'Why we share data', text: 'One' } as never);
  await act('hf_article', 'title: Why we share data\nOne');
  ask.mockResolvedValue({ title: 'Why we share data', text: 'Two' } as never);
  await act('hf_article', 'change: Why we share data\nsay Two');
  expect((ask.mock.lastCall![0] as { prompt: string }).prompt).not.toContain('change:');
  expect(changed.get().articles).toMatchObject([{ text: 'Two' }]);
});

it('lets the tools of whoever runs the company change its real repositories', async () => {
  await createAccount({
    service: 'huggingface',
    username: 'boss',
    displayName: 'Boss',
    email: 'b@example.com',
    password: 'x'
  });
  vi.spyOn(untouched, 'raw').mockImplementation((url) => Promise.resolve(withThreads(url)));
  const at = { repoId: 'Anthropic/hh-rlhf', type: 'dataset' as const };
  expect(hubService.whoami()?.orgs.map((name) => name.toLowerCase())).toContain('anthropic');
  expect(hubService.updateRepo!({ ...at, gated: 'manual' })).toEqual({ ok: true });
  expect(await hubService.comment!({ ...at, num: 24, text: 'We are on it.' })).toEqual({ ok: true });
  expect(await hubService.createBranch!({ ...at, name: 'next' })).toMatchObject({
    ok: false,
    error: expect.stringMatching(/^400/)
  });
  expect(hubService.moveRepo!({ type: 'dataset', from: at.repoId, to: 'Anthropic/hh' })).toEqual({
    ok: true
  });
  expect(hubService.deleteRepo!({ repoId: 'Anthropic/hh', type: 'dataset' })).toEqual({ ok: true });
  expect(hubService.updateRepo!({ repoId: 'Qwen/Qwen3-8B', type: 'model', private: true })).toMatchObject({
    ok: false
  });
});

it('works with the account of the player for a company of their own', async () => {
  saveCompany({ id: 'c1', name: 'Harbourline', status: 'active' } as Company);
  await createAccount({
    service: 'huggingface',
    username: 'harbourline',
    displayName: 'Harbourline',
    email: 'h@example.com',
    password: 'x'
  });
  rememberActor({ ...orgActor(org), id: 'co:c1', name: 'Harbourline', real: false, simulatable: true });
  writes({ title: 'Add data', card: '---\nlicense: mit\n---\n# Tides\n', files: [], impossible: null });
  const own = (id: string, text: string): ReturnType<typeof perform> =>
    perform('co:c1', id, { text }, clock.now(), true);
  expect(await own('hf_publish', 'type: dataset\nname: tides')).toMatchObject({
    done: expect.stringContaining('huggingface.co/datasets/harbourline/tides')
  });
  expect(await own('hf_settings', 'tides\nvisibility: private')).toHaveProperty('done');
  expect(findRepo('dataset', 'harbourline/tides')?.private).toBe(true);
  expect(await own('hf_page', 'bio: Tide tables for small harbours')).toHaveProperty('done');
  expect(await own('hf_delete', 'hh-rlhf')).toHaveProperty('refused');
});
