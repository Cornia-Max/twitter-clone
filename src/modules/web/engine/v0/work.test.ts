import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrainError } from '@/brain';
import { clock } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { createAccount } from '@/world/accounts';
import { offerConnection, setAuto, wiring } from '@/world/connect';
import { openDoor } from '@/world/hands/doors';
import { setEsbuild } from '../builder/esbuild';
import { fakeEsbuild } from '../builder/fake-esbuild';
import { createProject } from '../deploy';
import { registerDomain, setDns } from '../domains';
import { handle } from '../handlers';
import { net } from '../net';
import { webService } from '../index';
import { domainConfig } from '../resolve';
import { web } from '../state';
import { mayPay } from './actions/domains';
import { chatForProject, saveVersion } from './project';
import { chatOf, v0 } from './state';
import { ask, goBack, goLive, newChat, setDoAll, stop, take, undo } from './work';
import type { SimRequest } from '@/contracts/web';
import type { Message } from './state';

/** What Claude says next, one answer per question. The questions are kept. */
const answers: (string | (() => string))[] = [];
const questions: string[] = [];
vi.mock('@/brain', async (original) => {
  const real = await original<{ brain: object }>();
  return {
    ...real,
    brain: {
      ...real.brain,
      text: ({ prompt, signal }: { prompt: string; signal?: AbortSignal }) => {
        questions.push(prompt);
        const next = answers.shift();
        if (signal?.aborted) return Promise.reject(new BrainError('aborted', 'Canceled'));
        if (next === undefined) return Promise.reject(new BrainError('budget', 'Used up'));
        try {
          return Promise.resolve(typeof next === 'string' ? next : next());
        } catch (error) {
          return Promise.reject(error as Error);
        }
      }
    }
  };
});
vi.mock('@/mirror', () => ({
  mirror: { domain: (name: string) => Promise.resolve({ registered: name === 'taken.com' }) }
}));
vi.mock('../probe', async (original) => ({
  ...(await original<object>()),
  peek: () =>
    Promise.resolve({
      page: { title: 'Site', text: 'A page with enough words on it to count as a real one.', images: 0 },
      errors: [],
      requests: []
    })
}));

beforeAll(async () => {
  setEsbuild(fakeEsbuild);
  provide('web', webService);
  const real = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (run: () => void, ms = 0, ...args: []) => {
    if (ms > 20 && ms < 20_000) clock.advance(ms);
    return real(run, ms < 20_000 ? 0 : ms, ...args);
  });
  await createAccount({ service: 'vercel', displayName: 'Ada', email: 'ada@example.com' });
});
beforeEach(() => {
  web.set((s) => Object.assign(s, { domains: {}, stale: {}, projects: {}, deployedEnv: {} }));
  v0.set((s) => void (s.chats = {}));
  wiring.set((s) => Object.assign(s, { byProject: {}, auto: true }));
  answers.length = 0;
  questions.length = 0;
});

let count = 0;
async function site(): Promise<string> {
  const volume = `v0test_${++count}`;
  await vfs.write(volume, '/index.html', '<h1>Hello</h1>');
  return createProject({ name: `shop ${count}`, volume }).id;
}
const own = async (name: string): Promise<string> =>
  (await registerDomain(name, { registrar: 'Namecheap', years: 1, autoRenew: false, privacy: true })).id;
const last = (chatId: string): Message => chatOf(chatId)!.messages.at(-1)!;

describe('v0 at work', () => {
  it('repairs a domain with a mess in its records, publishes, and says only what was tested', async () => {
    const projectId = await site();
    const domain = await own('tidemill.com');
    setDns(domain, { type: 'NS', name: 'ns1.vercel-dns.com', value: 'ns1.vercel-dns.com', ttl: 300 });
    webService.addDomain(projectId, 'tidemill.com');
    const chatId = chatForProject(projectId)!;
    answers.push(
      'I’ll put it right.<do action="connect-domain" domain="tidemill.com"/>',
      '<do action="publish" message="First version"/>',
      'tidemill.com shows your site.'
    );
    await ask(chatId, 'my domain doesn’t work, fix it');
    const said = last(chatId);
    expect(said).toMatchObject({ state: 'done', text: 'tidemill.com shows your site.' });
    expect(domainConfig(web.get().projects[projectId], 'tidemill.com').status).toBe('valid');
    expect(said.outcome?.items.every(({ ok }) => ok)).toBe(true);
    expect(web.get().domains[domain].dns.some(({ type }) => type === 'NS')).toBe(false);
    expect(questions[0]).toContain('tidemill.com does NOT work');
  });

  it('puts a key from the conversation into the project, and learns what an address answers', async () => {
    const close = openDoor({
      service: 'huggingface',
      keysIn: (text) =>
        [...text.matchAll(/hf_\w{8,}/g)].map(([secret]) => ({
          secret,
          shown: `hf_…${secret.slice(-4)}`,
          what: 'read token of ada',
          works: true
        })),
      rights: () => []
    });
    const seen: SimRequest[] = [];
    const gone = handle('x1.endpoints.huggingface.cloud', (request) => {
      seen.push(request);
      return Promise.resolve({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: '[{"label":"POSITIVE","score":0.98}]'
      });
    });
    provide('net', net);
    const projectId = await site();
    const chatId = chatForProject(projectId)!;
    answers.push(
      '<do action="call-address" method="POST" url="https://x1.endpoints.huggingface.cloud/" key="hf_…wxyz">{"inputs":"Good"}</do><do action="call-address" url="https://example.com/"/>',
      '<do action="set-value" name="HF_TOKEN" value="hf_…wxyz"/><do action="set-value" name="NEXT_PUBLIC_T" value="hf_…wxyz"/><do action="set-value" name="B" value="hf_…nope"/>',
      'Done.'
    );
    await ask(chatId, 'ask my model, token hf_abcdefghwxyz');
    expect(seen[0]).toMatchObject({ method: 'POST', body: '{"inputs":"Good"}' });
    expect(seen[0].headers.authorization).toBe('Bearer hf_abcdefghwxyz');
    expect(questions[0]).toContain('hf_…wxyz: read token of ada');
    expect(questions[1]).toContain('"score":0.98');
    expect(questions[1]).toContain('Nothing answers at example.com');
    expect(web.get().projects[projectId].env).toEqual({ HF_TOKEN: 'hf_abcdefghwxyz' });
    close();
    gone();
  });

  it('asks with a button when the switch is off, and does it when it is turned on', async () => {
    const projectId = await site();
    setAuto(projectId, false);
    const chatId = chatForProject(projectId)!;
    answers.push('I would put it online now.<do action="publish"/>');
    await ask(chatId, 'publish it');
    expect(web.get().projects[projectId].productionId).toBeUndefined();
    expect(last(chatId).offers).toMatchObject([{ action: 'publish', label: 'Publish', state: 'open' }]);
    answers.push('It is online.');
    await take(chatId, last(chatId).id, last(chatId).offers![0].id);
    expect(web.get().projects[projectId].productionId).toBeDefined();
    answers.push('Next.<do action="set-value" name="NEXT_PUBLIC_NAME" value="Ada"/>');
    await ask(chatId, 'set the name');
    expect(web.get().projects[projectId].env).toEqual({});
    answers.push('Set.');
    setDoAll(chatId, true);
    await vi.waitFor(() => expect(last(chatId)).toMatchObject({ state: 'done', text: 'Set.' }));
    expect(web.get().projects[projectId].env).toEqual({ NEXT_PUBLIC_NAME: 'Ada' });
    const step = last(chatId).steps!.find(({ undo: back }) => back)!;
    await undo(chatId, last(chatId).id, step.id);
    expect(web.get().projects[projectId].env).toEqual({});
  });

  it('goes on in the conversation of the project the wish is about', async () => {
    const projectId = await site();
    const project = web.get().projects[projectId];
    const existing = chatForProject(projectId)!;
    const loose = newChat()!.id;
    answers.push(`<do action="work-on" project="${project.name}"/>`, 'This is your shop.');
    await ask(loose, 'what is my shop about?');
    expect(chatOf(loose)).toMatchObject({ movedTo: existing, messages: [] });
    expect(last(existing)).toMatchObject({ state: 'done', text: 'This is your shop.' });
    expect(questions[1]).toContain('<h1>Hello</h1>');
  });

  it('finds the project by its domain when nobody said which one', async () => {
    const projectId = await site();
    await site();
    await own('gullpoint.com');
    webService.addDomain(projectId, 'gullpoint.com');
    answers.push('<do action="connect-domain" domain="gullpoint.com"/>', 'It works.');
    await ask(newChat()!.id, 'my domain is broken');
    expect(last(chatForProject(projectId)!).steps?.every(({ state }) => state === 'done')).toBe(true);
    expect(last(chatForProject(projectId)!)).toMatchObject({ state: 'done', text: 'It works.' });
  });

  it('keeps what is done when it is stopped or Claude is not there, and money needs their words', async () => {
    const projectId = await site();
    const chatId = chatForProject(projectId)!;
    answers.push(() => {
      stop(chatId);
      return '<do action="publish"/>';
    });
    await ask(chatId, 'publish');
    expect(last(chatId).trouble?.kind).toBe('stopped');
    await ask(chatId, 'publish');
    expect(last(chatId).trouble?.kind).toBe('budget');
    answers.push('Here is one.<do action="buy-domain" domain="wickmoor.studio"/>', 'Tap to buy it.');
    await ask(chatId, 'which name would be nice?');
    expect(last(chatId).offers?.[0].label).toMatch(/^Buy wickmoor\.studio for \$/);
    expect(Object.keys(web.get().domains)).toHaveLength(0);
  });

  it('never lets words pass for work', async () => {
    const projectId = await site();
    const chatId = chatForProject(projectId)!;
    answers.push('I’ll publish it now.', '<do action="publish"/>', 'It is online.<end why="done"/>');
    await ask(chatId, 'publish it');
    expect(questions[1]).toContain('NOTHING HAPPENED');
    expect(last(chatId)).toMatchObject({ state: 'done', text: 'It is online.' });
    expect(last(chatId).trouble).toBeUndefined();
    expect(web.get().projects[projectId].productionId).toBeDefined();

    answers.push('Published.', 'It is live.', 'Everything is live.');
    await ask(chatId, 'change the colour and publish');
    expect(last(chatId).trouble?.kind).toBe('idle');

    answers.push('It costs nothing.<end why="answer"/>');
    await ask(chatId, 'what does it cost?');
    expect(last(chatId)).toMatchObject({ state: 'done', text: 'It costs nothing.' });
    expect(last(chatId).trouble).toBeUndefined();
  });

  it('shows that it was stopped at once, not when Claude has finished', async () => {
    const chatId = chatForProject(await site())!;
    let seen: Message | undefined;
    answers.push(() => {
      stop(chatId);
      seen = structuredClone(last(chatId));
      return 'late';
    });
    await ask(chatId, 'publish');
    expect(seen).toMatchObject({ state: 'failed', trouble: { kind: 'stopped' } });
    expect(last(chatId).text).toBe('');
  });

  it('gives a domain back to the project it was taken from', async () => {
    const [from, to] = [await site(), await site()];
    const domain = await own('ferncove.com');
    const [a, b] = [chatForProject(from)!, chatForProject(to)!];
    answers.push('<do action="publish"/><do action="connect-domain" domain="ferncove.com"/>', 'There.<end/>');
    await ask(a, 'publish it on ferncove.com');
    const records = structuredClone(web.get().domains[domain].dns).map(({ type, value }) => [type, value]);
    const names = web.get().projects[from].domains.map(({ name }) => name);
    expect(names).toEqual(['ferncove.com', 'www.ferncove.com']);

    answers.push('<do action="publish"/><do action="connect-domain" domain="ferncove.com"/>', 'Moved.<end/>');
    await ask(b, 'put it on ferncove.com');
    expect(web.get().projects[from].domains).toEqual([]);
    const moved = last(b).steps!.findLast(({ undo: back }) => back?.do === 'names')!;
    await undo(b, last(b).id, moved.id);
    expect(web.get().projects[from].domains.map(({ name }) => name)).toEqual(names);
    expect(web.get().projects[to].domains).toEqual([]);

    answers.push('<do action="remove-domain" domain="ferncove.com"/>', 'Off.<end/>');
    await ask(a, 'take ferncove.com off');
    expect(web.get().projects[from].domains).toEqual([]);
    const off = last(a).steps!.find(({ undo: back }) => back)!;
    await undo(a, last(a).id, off.id);
    expect(web.get().projects[from].domains.map(({ name }) => name)).toEqual(names);
    expect(web.get().domains[domain].dns.map(({ type, value }) => [type, value])).toEqual(records);
    expect(domainConfig(web.get().projects[from], 'ferncove.com').status).toBe('valid');
    // Claude hears of it with the next question.
    questions.length = 0;
    answers.push('Yes.<end why="done"/>');
    await ask(a, 'is it still online?');
    expect(questions[0]).toContain('the person tapped "Undo"');
  });

  it('keeps a price on offer after the next question', async () => {
    const chatId = chatForProject(await site())!;
    answers.push('Here.<do action="buy-domain" domain="wickmoor.studio"/>', 'Tap to buy it.<end why="ask"/>');
    await ask(chatId, 'which name would be nice?');
    const first = last(chatId);
    answers.push('It means a village.<end why="answer"/>');
    await ask(chatId, 'what does it mean?');
    expect(chatOf(chatId)!.messages.find(({ id }) => id === first.id)!.offers![0].state).toBe('open');
  });

  it('brings an earlier version back for visitors too, without asking Claude', async () => {
    const projectId = await site();
    const { volume } = web.get().projects[projectId];
    const chatId = chatForProject(projectId)!;
    await saveVersion(chatId, 'Hello');
    await vfs.write(volume, '/index.html', '<h1>Goodbye</h1>');
    await saveVersion(chatId, 'Goodbye');
    answers.push('<do action="publish"/>', 'Online.<end why="done"/>');
    await ask(chatId, 'publish it');
    questions.length = 0;

    await goBack(chatId, 1);
    expect(questions).toEqual([]);
    expect(await vfs.readText(volume, '/index.html')).toBe('<h1>Hello</h1>');
    expect(web.get().projects[projectId].deployments[0]).toMatchObject({ message: 'Back to version 1' });
    expect(chatOf(chatId)).toMatchObject({ current: 1, published: 1 });
    expect(last(chatId)).toMatchObject({ state: 'done', outcome: { items: [{ what: 'site', ok: true }] } });

    setAuto(projectId, false);
    await goBack(chatId, 2);
    expect(chatOf(chatId)).toMatchObject({ current: 2, published: 1 });
    expect(last(chatId).offers).toMatchObject([{ label: 'Publish', state: 'open' }]);
  });

  it('tests before it says that all is well, and knows how old a test is', async () => {
    const chatId = chatForProject(await site())!;
    answers.push('<do action="publish"/>', 'Online.<end why="done"/>');
    await ask(chatId, 'publish it');
    clock.advance(5 * 24 * 60 * 60_000);
    questions.length = 0;
    answers.push('<do action="test-site"/>', 'All of it works.<end why="done"/>');
    await ask(chatId, 'does everything work?');
    expect(questions[0]).toContain('Tested 5 days ago, not since,');
    expect(questions[1]).toContain('Tested just now');
    expect(last(chatId).steps!.map(({ label }) => label)).toEqual(['Tested the site']);
    expect(last(chatId).outcome!.items[0]).toMatchObject({ what: 'site', ok: true });
  });

  it('leaves the way to real payments in reach, once, until Stripe has said yes', async () => {
    const withdraw = offerConnection({
      id: 'stripe',
      order: 1,
      reads: () => false,
      wanted: () => false,
      account: () => ({ id: 'a', name: 'Ada' }),
      open: {},
      activate: () =>
        Promise.resolve({ ok: false, text: 'A birthday is missing.', open: 'https://stripe.test' })
    } as never);
    const chatId = chatForProject(await site())!;
    const open = (): number[] =>
      chatOf(chatId)!.messages.flatMap(({ offers }, i) =>
        offers?.some((o) => o.state === 'open') ? [i] : []
      );
    answers.push('<do action="activate-payments"/>', 'One thing is missing.<end why="done"/>');
    await ask(chatId, 'I want real payments');
    expect(last(chatId).steps!.filter(({ state }) => state === 'fail')).toHaveLength(1);
    expect(open()).toEqual([1]);
    answers.push('Blue.<end why="answer"/>');
    await ask(chatId, 'what colour is the button?');
    expect(open()).toEqual([1]);
    answers.push('<do action="activate-payments"/>', 'Still the same.<end why="done"/>');
    await ask(chatId, 'try it again');
    expect(open()).toEqual([5]);
    await goLive();
    expect(open()).toEqual([]);
    withdraw();
  });
});

describe('what may be paid', () => {
  it('understands a limit in other words, and numbers that are none', () => {
    const cases: [asked: string, words: string, dollars: number, may: boolean][] = [
      [
        'Make a site for our club of up to 500 members and buy us a good domain',
        'buy us a good domain',
        499,
        false
      ],
      ['Make a site for a team of up to 5 people and buy tidewell.com', 'buy tidewell.com', 11.28, true],
      ['Buy tidewell.com, I can pay 10 dollars', 'Buy tidewell.com', 49, false],
      [
        'Buy tidewell.com for me but it must not cost more than 10 dollars',
        'buy tidewell.com for me',
        49,
        false
      ],
      ['buy a domain, 10 bucks tops', 'buy a domain', 49, false],
      ['Do not buy a domain yet', 'buy a domain', 11.28, false],
      ["I don't want to buy a domain, just the free address", 'buy a domain', 11.28, false],
      ['How much is it to buy tidewell.com?', 'buy tidewell.com', 11.28, false]
    ];
    for (const [asked, words, dollars, may] of cases)
      expect([asked, mayPay(asked, words, dollars * 100)]).toEqual([asked, may]);
  });

  it('follows the words of the person and never passes a price they named', () => {
    const asked = 'Get me a good domain under $15 and put it there.';
    expect(mayPay(asked, 'Get me a good domain under $15', 1198)).toBe(true);
    expect(mayPay(asked, 'Get me a good domain under $15', 1600)).toBe(false);
    expect(mayPay(asked, 'get me a good domain', 1600)).toBe(false);
    expect(mayPay(asked, 'buy every domain', 1198)).toBe(false);
    expect(mayPay('make a site', undefined, 100)).toBe(false);
  });
});
