import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { EMPTY, readStory, stories } from './index';
import type { Draft, Reading } from './index';

const NOW = Date.UTC(2026, 11, 23, 12);
const party = (name: string, knows = true): object => ({
  name,
  kind: 'organisation',
  real: true,
  knows,
  who: 'legal'
});
const claude = (more: object): void =>
  void vi.spyOn(brain, 'json').mockResolvedValue({
    declined: false,
    problem: 'none',
    title: 'A title',
    since: '',
    known: 'involved',
    parties: [],
    maker: null,
    facts: [],
    witness: null,
    calls: [],
    size: 0.6,
    accuses: false,
    grave: false,
    long_known: false,
    counted: [],
    question: null,
    ...more
  } as never);
const read = async (draft: Partial<Draft>): Promise<Reading> => {
  const outcome = await readStory({ ...EMPTY, ...draft });
  if (outcome.kind !== 'reading') throw new Error(JSON.stringify(outcome));
  return outcome.reading;
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  stories.set((s) => void (s.items = []));
});

it('whoever the player names takes part, also when Claude lists only the others', async () => {
  claude({
    parties: [party('The White House'), party('Anthropic')],
    facts: [{ text: 'The White House uses its own Claude.', of: '' }]
  });
  const { parties } = await read({ text: 'the gov and trump is using their own version of claude' });
  expect(parties.map(({ name }) => name)).toEqual(['The White House', 'Anthropic', 'Donald Trump']);
  expect(parties[2]).toMatchObject({ knows: true, kind: 'person' });
});

it('a government that is meant as a whole is the office that acts for it', async () => {
  claude({
    known: 'everybody',
    parties: [party('US government', false), party('Anthropic')],
    facts: [
      { text: 'The federal government has used its own version of Claude since October.', of: '' },
      { text: 'Officials use it for letters, according to the story.', of: 'US government' },
      { text: 'Only those involved know it; the public does not.', of: '' },
      { text: 'Only the people involved know about the letters, and the public does not.', of: '' }
    ]
  });
  const { parties, facts } = await read({ text: 'the gov is using their own version of claude' });
  expect(parties[0]).toMatchObject({ name: 'The White House', handle: 'WhiteHouse' });
  expect(facts).toHaveLength(2);
  expect(facts[1]).toMatchObject({ text: 'Officials use it for letters.', of: 'The White House' });
});

it('names that are also words bring nobody in who was not meant', async () => {
  claude({ parties: [party('Netflix')], facts: [{ text: 'Netflix moves on Friday.', of: '' }] });
  const { parties } = await read({ text: 'Netflix will chase Wright and Greer next Friday' });
  expect(parties.map(({ name }) => name)).toEqual(['Netflix']);
});

it('what the player has written everybody knows, when they say so', async () => {
  claude({
    known: 'everybody',
    parties: [party('Netflix')],
    facts: [
      { text: 'Netflix has been building a large film studio in Kingston since November.', of: 'Netflix' },
      { text: 'Films are due to start shooting there in spring.', of: 'Netflix' },
      { text: 'Its managers fear that the permits will be refused.', of: 'Netflix' }
    ]
  });
  const { facts, sinceText, calls } = await read({
    text: 'Netflix is building a large film studio in Kingston. They start shooting films in spring.',
    since: 'November',
    known: 'everybody'
  });
  expect(facts.map(({ of }) => of)).toEqual(['', '', 'Netflix']);
  expect(sinceText).toBe('November 2026');
  expect(calls).not.toContain('since');
  expect(calls).not.toContain('there');
});

it('a month the player cannot spell does not hide the one Claude has understood', async () => {
  claude({ since: '2026-11', facts: [{ text: 'The harbour is closed.', of: '' }] });
  expect((await read({ text: 'the harbour is closed', since: 'novembr' })).sinceText).toBe('November 2026');
});

it('says that Claude does not want to, and names no reason that is none', async () => {
  const why = async (more: object): Promise<string> => {
    claude(more);
    const outcome = await readStory({ ...EMPTY, text: 'the gov uses its own claude' });
    return outcome.kind === 'no' ? outcome.why : '';
  };
  expect(await why({ declined: true, problem: 'private_person' })).toMatch(/^Claude does not want to/);
  expect(await why({ problem: 'private_person' })).toMatch(/private person/);
});
