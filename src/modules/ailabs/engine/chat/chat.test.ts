import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain, BrainError } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { accountsState, createAccount } from '@/world/accounts';
import { issueCard, money, openAccount } from '@/world/money';
import { race } from '../race/state';
import { fileNameOf, partsOf, splitOrders, visible } from './parse';
import { allowance, cancelPlan, choosePlan, planOf } from './plans';
import { menuOf, modelFor, shortName } from './products';
import { again, edit, historyOf, resume, say, startChat, stopByHand } from './send';
import { ageGroup, branch, chats, deskKey, deskOf, editDesk, live, searchChats, versions } from './store';
import type { LabModel } from '@/contracts/race';
import type { Chat, Message } from './store';

const model = (id: string, name: string, price: number, days = 20, labId = 'anthropic'): LabModel => ({
  id,
  labId,
  name,
  releasedAt: Date.now() - days * DAY,
  capability: {
    reasoning: 80,
    coding: 80,
    math: 80,
    knowledge: 80,
    writing: 80,
    chat: 80,
    safety: 80,
    multilingual: 80
  },
  contextLength: 200_000,
  inputPerMUsd: price / 5,
  outputPerMUsd: price,
  openWeights: false,
  blurb: '',
  provenance: 'mirrored'
});

beforeEach(async () => {
  race.set((s) => {
    s.real = [
      model('anthropic/claude-haiku-5.5', 'Claude Haiku 5.5', 0.5, 60),
      model('anthropic/claude-sonnet-5.6', 'Claude Sonnet 5.6', 10),
      model('anthropic/claude-sonnet-5.5', 'Claude Sonnet 5.5', 10, 50),
      model('anthropic/claude-opus-5.6', 'Claude Opus 5.6', 20),
      model('anthropic/claude-fable-5.2', 'Claude Fable 5.2', 40)
    ];
  });
  await createAccount({ service: 'claude', displayName: 'Alex', email: 'alex@gmail.com', via: 'google' });
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const slice of [race, accountsState, chats, live, money]) slice.reset();
});

const chatOf = (id: string): Chat => deskOf(deskKey('claude')).chats[id];
const settled = (id: string): Promise<void> =>
  vi.waitFor(() => expect(live.get().byChat[id]).toBeUndefined());
const answers = (...texts: string[]): ReturnType<typeof vi.spyOn> => {
  const queue = [...texts];
  return vi.spyOn(brain, 'text').mockImplementation(async ({ onDelta }) => {
    const text = queue.shift() ?? 'Done.';
    onDelta?.(text);
    return text;
  });
};

describe('what an answer contains', () => {
  it('separates words from artifacts, also while they arrive', () => {
    const text =
      'Here:\n<artifact id="clock" type="html" title="World clock">\n<h1>Hi</h1>\n</artifact>\nEnjoy.';
    expect(partsOf(text)).toEqual([
      { type: 'text', text: 'Here:' },
      {
        type: 'artifact',
        artifact: {
          id: 'clock',
          kind: 'html',
          language: 'html',
          title: 'World clock',
          body: '<h1>Hi</h1>',
          open: false
        }
      },
      { type: 'text', text: 'Enjoy.' }
    ]);
    const half = partsOf(text.slice(0, 80))[1];
    expect(half).toMatchObject({ artifact: { open: true, body: expect.stringContaining('<h1>') } });
    expect(
      fileNameOf({ id: 'a', kind: 'code', language: 'Python', title: 'Snake Game!', body: '', open: false })
    ).toBe('snake-game.py');
  });

  it('never shows orders or half a tag', () => {
    expect(visible('<title>Trip to Rome')).toBe('');
    expect(visible('<title>Trip to Rome</title>\nSure')).toBe('Sure');
    expect(visible('Look: <arti')).toBe('Look: ');
    expect(visible('Look: <artifact id="x"')).toBe('Look: ');
    expect(visible('a < b')).toBe('a < b');
    expect(splitOrders('<title>News</title><search>fed rate december</search>')).toEqual({
      title: 'News',
      search: 'fed rate december',
      picture: undefined,
      text: ''
    });
  });
});

describe('menus and plans', () => {
  it('offers the newest model of each line, and new ones by themselves', () => {
    expect(menuOf('claude').map(({ name }) => shortName('claude', name))).toEqual([
      'Haiku 5.5',
      'Sonnet 5.6',
      'Opus 5.6',
      'Fable 5.2'
    ]);
    race.set((s) => {
      s.sims = [{ ...model('anthropic/claude-opus-5.7', 'Claude Opus 5.7', 20, 1), provenance: 'simulated' }];
    });
    expect(menuOf('claude').map(({ name }) => name)).toContain('Claude Opus 5.7');
    expect(modelFor('claude', 'anthropic/claude-opus-5.6', 99)?.name).toBe('Claude Opus 5.7');
  });

  it('gives free users Sonnet, not Opus', () => {
    expect(modelFor('claude', undefined, 2)?.name).toBe('Claude Sonnet 5.6');
    expect(modelFor('claude', 'anthropic/claude-opus-5.6', 2)?.name).toBe('Claude Sonnet 5.6');
  });

  it('charges a plan, keeps it until the end after cancelling, and refuses a declined card', () => {
    const account = openAccount({
      institution: 'chase',
      kind: 'checking',
      name: 'Checking',
      balanceCents: 5_000
    });
    const card = issueCard({ accountId: account.id, kind: 'debit', label: 'Debit' });
    expect(planOf('claude').id).toBe('free');
    expect(choosePlan('claude', 'max', { cardId: card.id }).ok).toBe(false);
    expect(planOf('claude').id).toBe('free');
    expect(choosePlan('claude', 'pro', { cardId: card.id })).toEqual({ ok: true });
    expect(planOf('claude').id).toBe('pro');
    cancelPlan('claude');
    expect(planOf('claude').id).toBe('pro');
  });

  it('counts what answers cost against five hours and a week', () => {
    const now = clock.now();
    editDesk(deskKey('claude'), (desk) => void (desk.used = [{ at: now - 2 * HOUR, usd: 0.4 }]));
    const full = allowance('claude');
    expect(full.blocked).toBe(true);
    expect(full.freeAt).toBeCloseTo(now + 3 * HOUR, -4);
    editDesk(deskKey('claude'), (desk) => void (desk.used[0].at = now - 6 * HOUR));
    expect(allowance('claude')).toMatchObject({ blocked: false, window: 0 });
    expect(allowance('claude').week).toBeGreaterThan(0);
  });
});

describe('a conversation', () => {
  it('names itself, answers, and keeps the versions of an edited message', async () => {
    answers('<title>Greeting</title>Hello Alex!', 'Second answer', 'Edited answer');
    const id = startChat('claude', { text: 'hi', files: [] });
    await settled(id);
    expect(chatOf(id).title).toBe('Greeting');
    say('claude', id, { text: 'more', files: [] });
    await settled(id);
    const [, , question] = branch(chatOf(id));
    edit('claude', id, question.id, 'something else');
    await settled(id);
    expect(branch(chatOf(id)).map(({ text }) => text)).toEqual([
      'hi',
      'Hello Alex!',
      'something else',
      'Edited answer'
    ]);
    expect(versions(chatOf(id), question)).toHaveLength(2);
    expect(searchChats(deskOf(deskKey('claude')), 'second ANSWER')[0].chat.id).toBe(id);
  });

  it('looks things up before it answers', async () => {
    const spy = answers('<search>gpu prices</search>', 'They fell [source](https://a.example).');
    vi.spyOn(mirror, 'webSearch').mockResolvedValue([
      { title: 'GPU prices', url: 'https://a.example', site: 'a.example', snippet: 'They fell' }
    ]);
    const id = startChat('claude', { text: 'gpu prices today?', files: [] });
    await settled(id);
    const answer = branch(chatOf(id))[1];
    expect(answer.searched).toMatchObject({ query: 'gpu prices', sources: [{ url: 'https://a.example' }] });
    expect(answer.text).toContain('They fell');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('says honestly when nobody can answer, and tries again on request', async () => {
    vi.spyOn(brain, 'text').mockRejectedValueOnce(new BrainError('no_key', 'no key'));
    const id = startChat('claude', { text: 'hi', files: [] });
    await settled(id);
    expect(branch(chatOf(id))[1]).toMatchObject({ failed: 'no_key', text: '' });
    answers('Now I can.');
    again('claude', id, branch(chatOf(id))[1].id);
    await settled(id);
    expect(branch(chatOf(id)).map(({ text }) => text)).toEqual(['hi', 'Now I can.']);
  });

  it('goes on where a reload cut it off, and only there', async () => {
    const spy = answers('First.', 'After the reload.');
    const id = startChat('claude', { text: 'hi', files: [] });
    await settled(id);
    resume('claude', id);
    expect(spy).toHaveBeenCalledTimes(1);
    editDesk(deskKey('claude'), ({ chats }) => {
      const [question, reply] = branch(chats[id]);
      chats[id].leaf = question.id;
      delete chats[id].messages[reply.id];
    });
    resume('claude', id);
    await settled(id);
    expect(branch(chatOf(id)).map(({ text }) => text)).toEqual(['hi', 'After the reload.']);
  });

  it('does not take a double tap on Send for a stop', async () => {
    answers('Here you are.');
    const id = startChat('claude', { text: 'hi', files: [] });
    stopByHand(id);
    await settled(id);
    expect(branch(chatOf(id))[1]).toMatchObject({ text: 'Here you are.' });
    expect(branch(chatOf(id))[1].failed).toBeUndefined();
  });

  it('hands over turns that alternate and begin with the person', () => {
    const turn = (role: Message['role'], text: string): Message => ({
      id: text,
      parentId: null,
      role,
      text,
      at: 0
    });
    expect(
      historyOf([turn('assistant', 'a'), turn('user', 'b'), turn('user', 'c'), turn('assistant', 'd')])
    ).toEqual([
      { role: 'user', content: 'b\n\nc' },
      { role: 'assistant', content: 'd' }
    ]);
  });

  it('groups by age', () => {
    const noon = new Date(2026, 11, 22, 12).getTime();
    expect(ageGroup(noon - HOUR, noon)).toBe('Today');
    expect(ageGroup(noon - 20 * HOUR, noon)).toBe('Yesterday');
    expect(ageGroup(noon - 5 * DAY, noon)).toBe('Previous 7 days');
    expect(ageGroup(noon - 90 * DAY, noon)).toBe('September 2026');
  });
});
