import { beforeEach, describe, expect, it, vi } from 'vitest';
import { brain, BrainError } from '@/brain';
import { clock } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { offerFront } from '@/world/console-sections';
import { holdings } from '@/world/holdings';
import { front, sayFront, settleFront, startFront, takeBackFront } from './front';
import { hq } from './state';
import type { Firm } from './state';

const ID = 'org:acme.dev';
let welcome = '';
const change = vi.fn();
const plan = (more: object): object => ({
  jobs: [],
  instead: false,
  undo: false,
  question: '',
  ...more
});
const job = (where: string, what: string): object => ({ where, path: '', what });
const say = async (words: string, answer: object): Promise<void> => {
  vi.spyOn(brain, 'json').mockResolvedValueOnce(plan(answer) as never);
  await sayFront(ID, words);
};
const states = (): string[] => front.get().items.map(({ state }) => state);

describe('changing the public face by saying so', () => {
  beforeEach(() => {
    for (const slice of [hq, front, holdings]) slice.reset();
    welcome = 'Hello';
    change.mockReset().mockImplementation(({ brief }: { brief: string }) => ({ id: `change:${brief}` }));
    provide('sites', { change, announce: vi.fn() } as never);
    offerFront('test', () => [
      {
        id: 'welcome',
        label: 'Greeting',
        what: 'the greeting',
        now: welcome,
        rule: 'short',
        put: (text) => void (welcome = text)
      }
    ]);
    holdings.set((s) => {
      s.items[ID] = {
        companyId: ID,
        name: 'Acme',
        domain: 'acme.dev',
        share: 1,
        costCents: 0,
        since: 1,
        control: true
      };
    });
    hq.set((s) => {
      s.firms[ID] = {
        id: ID,
        kind: 'held',
        name: 'Acme',
        domain: 'acme.dev',
        about: { description: '', products: [] },
        log: []
      } as unknown as Firm;
    });
  });

  it('does it on the site and in the app, and takes all of it back', async () => {
    await say('orange, and say hi', {
      jobs: [job('website', 'Make the main button orange'), job('welcome', 'Hi')]
    });
    expect(states()).toEqual(['done']);
    expect(change).toHaveBeenCalledWith(expect.objectContaining({ host: 'acme.dev', byId: ID }));
    expect(welcome).toBe('Hi');
    takeBackFront(front.get().items[0].id);
    expect(welcome).toBe('Hello');
    expect(states()).toEqual(['undone']);
  });

  it('works on what stands there now, one step back at a time, and keeps it when something fails', async () => {
    await say('greet them', { jobs: [job('welcome', 'Hi')] });
    await say('no, longer', { instead: true, jobs: [job('welcome', 'Hi there, you')] });
    expect(welcome).toBe('Hi there, you');
    expect(states()).toEqual(['done', 'done']);
    change.mockResolvedValueOnce(null);
    await say('no, a dragon', { instead: true, jobs: [job('website', 'Draw a dragon at the top')] });
    expect(states()).toEqual(['failed', 'done', 'done']);
    expect(welcome).toBe('Hi there, you');
    takeBackFront(front.get().items[1].id);
    expect(welcome).toBe('Hi');
  });

  it('takes the last one back on a word, says why something did not work, and forgets what was cut off', async () => {
    await say('greet them', { jobs: [job('welcome', 'Hi')] });
    await say('take that back', { undo: true });
    expect(welcome).toBe('Hello');
    expect(states()).toEqual(['undone']);
    vi.spyOn(brain, 'json').mockRejectedValueOnce(new BrainError('budget', 'used up'));
    await sayFront(ID, 'again');
    expect(front.get().items[0].note).toContain('budget');
    front.set((s) => void Object.assign(s.items[0], { state: 'busy', resumed: 3 }));
    settleFront();
    expect(states()[0]).toBe('failed');
  });

  it('goes on after the phone was closed in the middle, does nothing twice and can still take it back', async () => {
    const both = { jobs: [job('website', 'Make the main button orange'), job('welcome', 'Hi')] };
    let close = (): void => {};
    change.mockImplementationOnce(() => new Promise((_, stop) => (close = () => stop(new Error('closed')))));
    const cut = say('orange, and say hi', both).catch(() => {});
    await vi.waitFor(() => expect(change).toHaveBeenCalled());
    expect(welcome).toBe('Hi');
    const saved = structuredClone(front.get().items);
    close();
    await cut;
    front.set((s) => void (s.items = saved));
    const stop = startFront();
    expect(pendingTasks('hq.front')).toHaveLength(1);
    vi.spyOn(brain, 'json').mockResolvedValueOnce(
      plan({ jobs: [job('website', 'Make the main button orange'), job('welcome', 'Hi again')] }) as never
    );
    runDueTasks(clock.now() + 1000);
    await vi.waitFor(() => expect(states()).toEqual(['done']));
    expect(welcome).toBe('Hi');
    takeBackFront(front.get().items[0].id);
    expect(welcome).toBe('Hello');
    for (const end of stop) end();
  });

  it('leaves alone what stands there already when only something else was meant', async () => {
    await say('orange, and say hi', {
      jobs: [job('website', 'Make the main button orange'), job('welcome', 'Hi')]
    });
    await say('now blue', {
      instead: true,
      jobs: [job('website', 'Make the main button blue'), job('welcome', 'Hi')]
    });
    expect(front.get().items[0].pieces.map(({ kind }) => kind)).toEqual(['site']);
    takeBackFront(front.get().items[0].id);
    expect(welcome).toBe('Hi');
    await say('say hi', { jobs: [job('welcome', 'Hi')] });
    expect(front.get().items[0]).toMatchObject({
      state: 'failed',
      note: 'It stands there like that already.'
    });
  });

  it('does nothing at a place that was only written down as a label', async () => {
    await say('a line in the app', {
      jobs: [job('website', 'Claude app'), job('new_page', 'banner'), job('welcome', 'Happy holidays')]
    });
    expect(welcome).toBe('Happy holidays');
    expect(change).not.toHaveBeenCalled();
    expect(states()).toEqual(['done']);
  });

  it('asks, and takes what is said next as the answer to that', async () => {
    await say('put on our page that it is slow', { question: 'Which page?' });
    expect(states()).toEqual(['asked']);
    await say('the greeting', { jobs: [job('welcome', 'It is slow today')] });
    expect(states()).toEqual(['done']);
    expect(front.get().items[0].words).toContain('put on our page that it is slow');
    const { prompt } = vi.mocked(brain.json).mock.lastCall![0];
    expect(prompt).toContain('Which page?');
  });

  it('keeps the newer words when the older order is taken back', async () => {
    await say('greet them', { jobs: [job('welcome', 'Hi')] });
    await say('another greeting', { jobs: [job('welcome', 'Good evening')] });
    takeBackFront(front.get().items[1].id);
    expect(welcome).toBe('Good evening');
    takeBackFront(front.get().items[0].id);
    expect(welcome).toBe('Hello');
  });
});
