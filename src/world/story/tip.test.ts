import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { runDueTasks, schedule } from '@/kernel/scheduler';
import { rememberActor } from '@/world/actors';
import { headlines } from '@/world/headlines';
import { findOrg, orgActor } from '@/world/orgs';
import { EMPTY, isOut, makeTrue, startStories, stories } from './index';
import { settle } from './who';

const asked = vi.hoisted(() => ({ prompts: [] as string[], answers: [] as Record<string, unknown>[] }));
vi.mock('@/brain', async (original) => ({
  ...(await original<object>()),
  brainAvailable: () => true,
  brain: {
    json: async ({ prompt }: { prompt: string }) => {
      asked.prompts.push(prompt);
      return asked.answers.shift();
    }
  }
}));

startStories();

const drop = {
  covers: 'none',
  answers: [],
  decision: 'drop',
  title: '',
  facts: '',
  letter: 'Nobody else could be found to confirm it.',
  trust: 0
};
const print = {
  covers: 'whole',
  answers: [{ name: 'The White House', says: 'No comment.' }],
  decision: 'print',
  title: 'White House runs its own Claude, documents say',
  facts: 'A log shows it. A second person confirmed it.',
  letter: 'It runs.',
  trust: 2
};

function looks(proven: boolean): void {
  const paper = rememberActor(orgActor(findOrg('nytimes.com')!));
  const storyId = makeTrue(
    { ...EMPTY, text: 'the gov uses its own claude' },
    {
      title: 'The government version of Claude',
      since: clock.now(),
      sinceText: '',
      known: 'involved',
      facts: [{ id: 'a', text: 'The White House uses its own version of Claude.', of: '' }],
      parties: [
        settle({ name: 'The White House', kind: 'organisation', real: true, knows: true, who: '' } as never)
      ],
      witness: { name: 'Dana Whitlock', job: 'records clerk at the White House', city: 'Washington, D.C.' },
      calls: ['white house', 'claude'],
      size: 0.7,
      accuses: true,
      grave: false,
      counted: []
    },
    []
  );
  stories.set(
    (s) =>
      void (s.tips = [
        {
          id: 't',
          at: clock.now(),
          reporterId: paper.id,
          claim: 'A log shows a review of 31 mailboxes.',
          storyId,
          shown: '2026-11-03 22:04:11 INFO review started mailboxes=31',
          ...(proven && { proven: true as const })
        }
      ])
  );
  schedule('story.tip', { tipId: 't' }, { at: clock.now() - 1, key: 'story.tip:t' });
  runDueTasks(clock.now());
}

beforeEach(() => {
  asked.prompts = [];
  stories.set((s) => void Object.assign(s, { items: [], tips: [] }));
  headlines.set((s) => void (s.items = []));
});

it('prints what the paper of the story itself shows, also when the first answer takes it for something else', async () => {
  asked.answers = [drop, print];
  looks(true);
  await vi.waitFor(() => expect(asked.prompts).toHaveLength(2));
  await vi.waitFor(() => expect(headlines.get().items[0]?.title).toBe(print.title));
  expect(asked.prompts[0]).toContain('it comes from exactly this matter');
  expect(isOut(stories.get().items[0])).toBe(true);
});

it('drops a claim about something else that nobody confirms, without asking twice', async () => {
  asked.answers = [drop, print];
  looks(false);
  await vi.waitFor(() => expect(asked.prompts).toHaveLength(1));
  expect(headlines.get().items).toHaveLength(0);
  expect(isOut(stories.get().items[0])).toBe(false);
});

it('a newsroom that says no twice is left its no', async () => {
  asked.answers = [drop, { ...drop, letter: 'It is not a matter for this paper.' }];
  looks(true);
  await vi.waitFor(() => expect(asked.prompts).toHaveLength(2));
  expect(headlines.get().items).toHaveLength(0);
  expect(stories.get().items[0].came[0]?.text).toContain('has not printed it');
});
