import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { service } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { getActor } from '@/world/actors';
import { accountsState } from '@/world/accounts-state';
import { mail, sendEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { powersOf } from '@/world/powers';
import { answerTime, readerCount, interest, interested, noticeIn } from './choose';
import { startStory } from './desk';
import { outletActor, outlets, staff } from './outlets';
import { answerIn, inventedQuotes, without } from './quotes';
import { press } from './state';
import { addressOf, disclaimer } from './write';
import { comment } from './comments';
import { findArticle, openNewsrooms } from './index';
import type { Article } from './state';
import type { Headline } from '@/world/headlines';

const brain = vi.hoisted(() => ({
  key: true,
  calls: [] as { task: string; prompt: string }[],
  answers: {} as Record<string, (prompt: string) => unknown>
}));
vi.mock('@/brain', () => {
  class BrainError extends Error {
    constructor(readonly problem: string) {
      super(problem);
    }
  }
  return {
    BrainError,
    brainAvailable: () => brain.key,
    brain: {
      json: async ({ task, prompt }: { task: string; prompt: string }) => {
        brain.calls.push({ task, prompt });
        const answer = brain.answers[task]?.(prompt);
        if (!answer) throw new BrainError('bad_output');
        return answer;
      }
    }
  };
});

const T0 = Date.UTC(2026, 5, 1, 12);
const event = (patch: Partial<Headline> = {}): Omit<Headline, 'id' | 'at'> => ({
  title: 'Alex Rivera releases Tern-1B',
  facts:
    'Tern-1B has 1.1 billion parameters. It was trained for 9 hours on one H100. The licence is Apache 2.0.',
  kind: 'model_release',
  about: 'player',
  importance: 0.3,
  tags: ['ai', 'open source'],
  url: 'https://huggingface.co/alex/tern-1b',
  ...patch
});

const blank = slices.exportAll();
let stop: () => void;
/** Runs what is due, minute by minute of the given time. */
async function pass(ms: number, step = 5 * MINUTE): Promise<void> {
  for (let left = ms; left > 0; left -= step) {
    vi.setSystemTime(Date.now() + step);
    runDueTasks(clock.now());
    await vi.advanceTimersByTimeAsync(0);
  }
}
const decide =
  (decision: string, more: object = {}) =>
  (prompt: string) => ({
    decisions: [...prompt.matchAll(/^(s\d+): .+ on e\d+$/gm)].map(([, ref], i) => ({
      ref,
      decision: i ? 'skip' : decision,
      angle: 'No eval was published.',
      updates: 'none',
      subject: 'Tern-1B',
      letter: 'Why is there no benchmark in the card?',
      hours: 6,
      slip: { stands: '', read: '' },
      ...more
    })),
    big: /<big>e1/.test(prompt) ? [{ event: 'e1', organisation: 'Reuters', angle: 'What it can do.' }] : []
  });
const piece = (body: string) => () => ({
  title: 'A small model, no evals.',
  dek: 'Dek.',
  body,
  tags: ['ai'],
  post: 'New.'
});

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  slices.importAll(structuredClone(blank));
  accountsState.set((s) => {
    s.accounts.g = {
      id: 'g',
      service: 'google',
      displayName: 'Alex',
      email: 'alex@gmail.com',
      createdAt: T0,
      via: 'password',
      twoFactor: false
    };
    s.current.google = 'g';
  });
  brain.key = true;
  brain.calls = [];
  brain.answers = { 'press.comments': () => ({ comments: [] }), 'world.casting': () => ({ people: [] }) };
  stop = openNewsrooms();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe('who takes an interest', () => {
  const h = (patch: Partial<Headline>): Headline =>
    ({ ...event(patch), id: patch.id ?? 'h', at: T0 }) as Headline;
  it('gives trifles to nobody and sensations to everybody', () => {
    const count = (importance: number): number => {
      let n = 0;
      for (let i = 0; i < 40; i++) n += interested(outlets(), h({ id: `x${i}`, importance })).length;
      return n / 40;
    };
    expect(count(0.01)).toBe(0);
    expect(count(0.05)).toBeLessThanOrEqual(1);
    expect(count(0.9)).toBeGreaterThan(3);
  });
  it('weighs an event by the readers', () => {
    const [business, , ai, local, trade] = outlets();
    const model = h({});
    const outage = h({ kind: 'outage', tags: ['data center'], title: 'Servers go down' });
    expect(interest(ai, model)).toBeGreaterThan(interest(business, model));
    expect(interest(trade, outage)).toBeGreaterThan(interest(trade, model));
    expect(interest(local, h({ about: 'world' }))).toBe(0);
  });
  it('is quicker about big news and never waits for ever', () => {
    expect(noticeIn(0.9)).toBeLessThan(10 * MINUTE);
    expect(noticeIn(0.05)).toBeGreaterThan(4 * HOUR);
    expect(noticeIn(0)).toBeLessThanOrEqual(9 * HOUR);
    expect(answerTime(0.8, 20)).toBe(4 * HOUR);
    expect(answerTime(0.1, 1)).toBe(3 * HOUR);
    expect(readerCount(0)).toBeLessThan(6);
  });
});

describe('quotations', () => {
  it('finds the ones nobody said', () => {
    const said = ['We ran out of money before the evals. It is a small model.'];
    const text =
      'He wrote: “We ran out of money before the evals.”\n\n“This will change everything for us,” he said.\n\nThe "small model" is out.';
    const made = inventedQuotes(text, said);
    expect(made).toEqual(['This will change everything for us,']);
    expect(without(text, made)).not.toContain('change everything');
    expect(inventedQuotes('“We ran out of money ... It is a small model”', said)).toEqual([]);
  });
  it('reads an answer without the mail below it', () => {
    expect(answerIn('Because of money.\n\nOn Mon, Jun 1, 2026 at 2:00 PM Mia <m@x.com> wrote:\n> Why?')).toBe(
      'Because of money.'
    );
  });
});

describe('from headline to article', () => {
  it('asks first, quotes the answer and publishes before the deadline', async () => {
    brain.answers['press.desk'] = decide('ask_first');
    brain.answers['press.write'] = piece(
      'It is out. “We ran out of money before the evals,” the author wrote.'
    );
    publishHeadline(event({ importance: 0.5 }));
    await pass(2 * HOUR);
    const [story] = press.get().stories;
    expect(story.stage).toBe('asked');
    const [letter] = mail.get().items;
    expect(letter.text).toContain('Why is there no benchmark');
    expect(letter.from.email).toMatch(/@/);
    sendEmail({
      to: [letter.from],
      subject: 'Re',
      text: 'We ran out of money before the evals.',
      threadId: letter.threadId
    });
    const published = vi.fn();
    const off = bus.on('press.published', published);
    await pass(90 * MINUTE);
    off();
    const [article] = press.get().articles;
    expect(published).toHaveBeenCalledTimes(1);
    expect(article.publishedAt).toBeLessThan(story.deadline!);
    expect(article.title).toBe('A small model, no evals');
    expect(article.body).toContain('ran out of money');
    expect(findArticle(`${article.url}/?utm=x`)?.id).toBe(article.id);
    expect(getActor(article.authorId!)?.handles.email).toBe(letter.from.email);
  });

  it('what everybody knows is so is in the real papers as well, and a war that is none is not', async () => {
    brain.answers['press.desk'] = decide('skip');
    brain.answers['press.write'] = piece('It is so.');
    const story = { kind: 'other' as const, about: 'world' as const, importance: 0.56, tags: ['story'] };
    publishHeadline(event({ ...story, title: 'The White House uses its own version of Claude' }));
    await pass(6 * HOUR);
    const [asked] = brain.calls.filter(({ task }) => task === 'press.desk');
    expect(asked.prompt).toContain(', settled');
    expect(press.get().articles.map(({ outlet }) => outlet)).toEqual(['Reuters']);
    publishHeadline(event({ ...story, title: 'SIMULATED: War in the north' }));
    await pass(6 * HOUR);
    expect(press.get().articles).toHaveLength(1);
  });

  it('is never older than what it is about, however late the editors sat down', () => {
    const headline = publishHeadline(event({ importance: 0.5 }));
    const story = startStory({
      outlet: outlets()[0].id,
      event: headline,
      angle: 'What it is.',
      kind: 'article',
      at: headline.at - 9 * HOUR
    });
    expect(story.startedAt).toBe(headline.at);
  });

  it('stops writing about what never happened', async () => {
    brain.answers['press.desk'] = decide('article');
    brain.answers['press.write'] = piece('It is out.');
    const { id } = publishHeadline(event({ importance: 0.5 }));
    await pass(20 * MINUTE);
    service('press').drop?.([id]);
    await pass(8 * HOUR);
    expect(press.get().articles).toHaveLength(0);
  });

  it('runs without an answer when the time is up, and drops made-up quotations', async () => {
    brain.answers['press.desk'] = decide('ask_first');
    brain.answers['press.write'] = piece('It is out.\n\n“Our investors are very happy with it,” he said.');
    publishHeadline(event({ importance: 0.5 }));
    await pass(8 * HOUR);
    const writing = brain.calls.filter(({ task }) => task === 'press.write');
    expect(writing).toHaveLength(2);
    expect(writing[0].prompt).toContain('no answer arrived');
    expect(press.get().articles[0].body).toBe('It is out.');
  });

  it('writes from notes with a misread detail, and only the author can be put right about it', async () => {
    const real = event({ importance: 0.5 });
    const stands = real.facts.split(' ').slice(0, 3).join(' ');
    brain.answers['press.desk'] = decide('article', { slip: { stands, read: 'Nine borrowed ferries' } });
    brain.answers['press.write'] = piece('It is out.');
    publishHeadline(real);
    await pass(8 * HOUR);
    const asked = brain.calls.find(({ task }) => task === 'press.write')!;
    expect(asked.prompt).toContain('Nine borrowed ferries');
    expect(JSON.stringify(getActor(press.get().articles[0].authorId!)?.relation.notes)).toContain(
      `it is \\"${stands}`
    );
  });

  it('sits down again for what comes in while the editors still talk, and gives nothing out twice', async () => {
    let settle = (): void => undefined;
    const thinking = new Promise<void>((resolve) => (settle = resolve));
    let sat = 0;
    brain.answers['press.desk'] = (prompt) =>
      sat++ ? decide('article')(prompt) : thinking.then(() => decide('article')(prompt));
    brain.answers['press.write'] = piece('It is out.');
    publishHeadline(event({ importance: 0.5 }));
    await pass(HOUR);
    publishHeadline(event({ importance: 0.5, title: 'Tern-1B is free for schools', facts: 'No fee.' }));
    await pass(HOUR);
    const asked = (): string[] =>
      brain.calls.filter(({ task }) => task === 'press.desk').map(({ prompt }) => prompt);
    expect(asked()).toHaveLength(1);
    settle();
    await pass(10 * MINUTE);
    const [, second] = asked();
    expect(second.split('<events>')[1].split('</events>')[0]).not.toContain('Alex Rivera releases');
    expect(second.split('<in_work>')[1].split('</in_work>')[0]).toContain('Alex Rivera releases Tern-1B');
    await pass(4 * HOUR);
    const given = press.get().stories.map(({ outlet, headlineId }) => `${outlet} ${headlineId}`);
    expect(given.length).toBeGreaterThan(1);
    expect(new Set(given).size).toBe(given.length);
  });

  it('waits for Claude instead of losing the story', async () => {
    brain.key = false;
    publishHeadline(event({ importance: 0.5 }));
    await pass(2 * HOUR);
    expect(press.get().articles).toEqual([]);
    expect(pendingTasks('chrome.press.desk')).toHaveLength(1);
    brain.key = true;
    brain.answers['press.desk'] = decide('brief');
    brain.answers['press.write'] = piece('It is out.');
    await pass(3 * HOUR);
    expect(press.get().articles).toHaveLength(1);
  });

  it('has real newsrooms cover only sensations, and says that they did not', async () => {
    brain.answers['press.desk'] = decide('skip');
    brain.answers['press.write'] = piece('It is out.');
    publishHeadline(event({ importance: 0.8 }));
    await pass(4 * HOUR);
    const [article] = press.get().articles;
    expect(article.provenance).toBe('simulated');
    expect(article.byline).toBe('');
    expect(article.body).toContain(disclaimer(article.outlet));
    expect(article.url).toContain('/mirrorworld/');
  });
});

describe('what the press can do on its own', () => {
  it('lets reporters write, correct and follow up', async () => {
    brain.answers['press.write'] = piece('It is out.');
    const outlet = outlets()[2];
    const [reporter] = staff(outlet);
    // Below what any desk looks at, but this reporter noticed.
    publishHeadline(event({ importance: 0.021, tags: [] }));
    const ids = (): string[] => powersOf(reporter).map(({ id }) => id);
    expect(ids()).toEqual(['ask_for_comment', 'publish_story', 'write_up_tip']);
    await powersOf(reporter)
      .find(({ id }) => id === 'publish_story')!
      .run({ text: 'Tiny and open.' });
    await pass(3 * HOUR);
    expect(ids()).toEqual(['correct_story', 'follow_up']);
    const said = await powersOf(outletActor(outlet))
      .find(({ id }) => id === 'correct_story')!
      .run({ text: 'The model has 1.1 billion parameters, not 11.' });
    expect(said).toContain('correction');
    brain.answers['press.correct'] = () => ({
      article: 'a1',
      passages: [{ from: 'is out', to: 'is nearly out' }]
    });
    await pass(MINUTE);
    expect(press.get().articles[0].corrections).toHaveLength(1);
    expect(press.get().articles[0].body).toBe('It is nearly out.');
    expect(powersOf(getActor(reporter.id)!, 'alone').some(({ id }) => id === 'correct_story')).toBe(false);
  });

  it('keeps addresses apart', () => {
    const url = addressOf('ai', 'Tern', T0);
    const article = { id: 'a', url, comments: [], publishedAt: T0, title: 'Tern' } as unknown as Article;
    press.set((s) => void s.articles.push(article));
    expect(addressOf('ai', 'Tern', T0)).toBe(`${url}-2`);
    comment('a', 'Hello');
    expect(press.get().articles[0].comments[0].text).toBe('Hello');
  });
});
